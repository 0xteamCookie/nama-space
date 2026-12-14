import { PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import type { NavGrid, Poi, Point2 } from '@namma/core';
import { Emitter } from '@/viewer/emitter';
import { Navigator, type RouteState } from '@/viewer/Navigator';
import { RouteRibbon } from '@/viewer/RouteRibbon';
import { arToMap, arYawToMap, mapToAr, yawFromForward, type Alignment } from './align';

export type ArEvents = {
  route: RouteState | null;
  arrived: Poi;
  ended: null;
  error: Error;
};

/**
 * WebXR navigation on the phone: the same obstacle aware route as the desktop viewer, drawn on the
 * real floor through the camera. The visitor's tap on the plan fixes where the AR world sits on the
 * map; after that, the phone's own six degree tracking moves them across the map, the route is
 * replanned from their live position, and arrival is detected.
 */
export class ArScene {
  readonly events = new Emitter<ArEvents>();
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera();
  private session: XRSession | null = null;
  private navigator: Navigator;
  private ribbon: RouteRibbon;
  private align: Alignment | null = null;
  private pending: { start: Point2; heading: number } | null = null;
  private startHeight = 0;
  private last = 0;
  private emitTimer = 0;

  static async supported(): Promise<boolean> {
    try {
      return !!(await navigator.xr?.isSessionSupported('immersive-ar'));
    } catch {
      return false;
    }
  }

  constructor(private grid: NavGrid) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.renderer.domElement.style.display = 'none';
    document.body.appendChild(this.renderer.domElement);
    this.navigator = new Navigator(grid);
    // Heights in AR are relative to where the visitor started (local-floor puts their floor at 0).
    this.ribbon = new RouteRibbon(
      () => null,
      (x, z) => {
        if (!this.align) return 0;
        const [mx, mz] = arToMap(this.align, [x, z]);
        return (grid.heights ? grid.heightAt(...grid.worldToCell(mx, mz)) : 0) - this.startHeight;
      },
    );
    this.scene.add(this.ribbon.group);
  }

  /** Starts an AR session guiding to `destination` from `start`, facing `heading` (map yaw). */
  async start(destination: Poi, start: Point2, heading: number, overlay: HTMLElement): Promise<void> {
    const session = await navigator.xr!.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: overlay },
    });
    this.session = session;
    session.addEventListener('end', () => {
      this.session = null;
      this.renderer.setAnimationLoop(null);
      this.events.emit('ended', null);
    });
    await this.renderer.xr.setSession(session);
    this.startHeight = this.grid.heights ? this.grid.heightAt(...this.grid.worldToCell(start[0], start[1])) : 0;
    this.pending = { start, heading };
    this.navigator.start(destination, start, heading, false);
    this.last = performance.now();
    this.renderer.setAnimationLoop(this.frame);
  }

  /** Re-anchor after drift: the visitor taps where they really are and what they face. */
  recenter(start: Point2, heading: number): void {
    this.pending = { start, heading };
  }

  end(): void {
    void this.session?.end();
  }

  private pose(): { pos: Point2; yaw: number } {
    const cam = this.renderer.xr.getCamera();
    const p = new Vector3().setFromMatrixPosition(cam.matrixWorld);
    const q = new Quaternion().setFromRotationMatrix(cam.matrixWorld);
    const f = new Vector3(0, 0, -1).applyQuaternion(q);
    return { pos: [p.x, p.z], yaw: yawFromForward(f.x, f.z) };
  }

  private frame = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const { pos, yaw } = this.pose();
    if (this.pending) {
      // Anchor: the phone's current pose is the visitor's tapped spot and heading.
      this.align = { start: this.pending.start, heading: this.pending.heading, arStart: pos, arYaw: yaw };
      this.pending = null;
      this.redraw();
    }
    if (this.align && this.navigator.state) {
      const here = arToMap(this.align, pos);
      const goal = this.navigator.state.poi;
      const result = this.navigator.update(dt, here, arYawToMap(this.align, yaw));
      if (result === 'arrived') {
        this.ribbon.set(null);
        this.events.emit('route', null);
        this.events.emit('arrived', goal);
      } else {
        if (result === 'changed') this.redraw();
        this.emitTimer += dt;
        if (this.emitTimer > 0.2 && this.navigator.state) {
          this.emitTimer = 0;
          this.events.emit('route', { ...this.navigator.state });
        }
      }
    }
    this.ribbon.update(dt, now / 1000);
    this.renderer.render(this.scene, this.camera);
  };

  private redraw(): void {
    const a = this.align;
    const path = this.navigator.state?.path;
    this.ribbon.set(a && path ? path.map((p) => mapToAr(a, p)) : null);
  }

  dispose(): void {
    this.end();
    this.renderer.setAnimationLoop(null);
    this.ribbon.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.events.clear();
  }
}
