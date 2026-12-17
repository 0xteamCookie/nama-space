import type { Poi, Point2, Zone } from '@namma/core';
import {
  OrthographicCamera,
  SRGBColorSpace,
  Vector3,
  WebGLRenderTarget,
  type Plane,
  type Scene,
  type WebGLRenderer,
} from 'three';

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const ACCENT = '#2fb873';

/**
 * A north up minimap made from a real orthographic render of the scan with the ceiling cut away,
 * so it reads like a photographic floor plan. Rendered once at load; only the marker redraws.
 */
export class Minimap {
  private image: HTMLCanvasElement;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private abort: AbortController | null = null;
  /** Where the map image sits inside the canvas, in CSS pixels. */
  private fit = { x: 0, y: 0, w: 1, h: 1 };

  onPick: (x: number, z: number) => void = () => {};

  constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    readonly bounds: MapBounds,
    cut: Plane,
    resolution = 768,
  ) {
    const w = bounds.maxX - bounds.minX;
    const d = bounds.maxZ - bounds.minZ;
    const scale = resolution / Math.max(w, d);
    const pw = Math.max(1, Math.round(w * scale));
    const ph = Math.max(1, Math.round(d * scale));

    const cam = new OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 0.01, 100);
    cam.up.set(0, 0, -1);
    cam.position.set((bounds.minX + bounds.maxX) / 2, cut.constant + 20, (bounds.minZ + bounds.maxZ) / 2);
    cam.lookAt(new Vector3(cam.position.x, 0, cam.position.z));
    cam.updateMatrixWorld();

    const rt = new WebGLRenderTarget(pw, ph, { samples: 4 });
    rt.texture.colorSpace = SRGBColorSpace;
    const prevTarget = renderer.getRenderTarget();
    const prevPlanes = renderer.clippingPlanes;
    const prevBackground = scene.background;
    scene.background = null;
    renderer.setRenderTarget(rt);
    renderer.clippingPlanes = [cut];
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    const pixels = new Uint8Array(pw * ph * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, pw, ph, pixels);
    renderer.setRenderTarget(prevTarget);
    renderer.clippingPlanes = prevPlanes;
    scene.background = prevBackground;
    rt.dispose();

    this.image = document.createElement('canvas');
    this.image.width = pw;
    this.image.height = ph;
    const ictx = this.image.getContext('2d')!;
    const data = ictx.createImageData(pw, ph);
    // WebGL rows run bottom to top.
    for (let y = 0; y < ph; y++) {
      data.data.set(pixels.subarray((ph - 1 - y) * pw * 4, (ph - y) * pw * 4), y * pw * 4);
    }
    ictx.putImageData(data, 0, 0);
  }

  /** The rendered floor plan, for download or display elsewhere. */
  get floorplan(): HTMLCanvasElement {
    return this.image;
  }

  attach(canvas: HTMLCanvasElement | null): void {
    this.abort?.abort();
    this.canvas = canvas;
    this.ctx = canvas?.getContext('2d') ?? null;
    if (!canvas) return;
    this.abort = new AbortController();
    canvas.addEventListener(
      'click',
      (e) => {
        const r = canvas.getBoundingClientRect();
        const u = (e.clientX - r.left - this.fit.x) / this.fit.w;
        const v = (e.clientY - r.top - this.fit.y) / this.fit.h;
        if (u < 0 || u > 1 || v < 0 || v > 1) return;
        const b = this.bounds;
        this.onPick(b.minX + u * (b.maxX - b.minX), b.minZ + v * (b.maxZ - b.minZ));
      },
      { signal: this.abort.signal },
    );
  }

  draw(x: number, z: number, yaw: number, fovDeg: number, extra?: { pois: Poi[]; zones?: Zone[]; path: Point2[] | null; goalId: string | null }): void {
    const canvas = this.canvas;
    const ctx = this.ctx;
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const pad = 8;
    const s = Math.min((cw - pad * 2) / this.image.width, (ch - pad * 2) / this.image.height);
    const w = this.image.width * s;
    const h = this.image.height * s;
    this.fit = { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.image, this.fit.x, this.fit.y, w, h);

    const b = this.bounds;
    const toX = (wx: number) => this.fit.x + ((wx - b.minX) / (b.maxX - b.minX)) * w;
    const toY = (wz: number) => this.fit.y + ((wz - b.minZ) / (b.maxZ - b.minZ)) * h;

    // Room names, small and quiet, under everything else.
    if (extra?.zones?.length) {
      ctx.font = '600 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.fillStyle = '#0e1422';
      for (const z of extra.zones) {
        ctx.strokeText(z.name, toX(z.position[0]), toY(z.position[1]));
        ctx.fillText(z.name, toX(z.position[0]), toY(z.position[1]));
      }
    }

    if (extra?.path && extra.path.length > 1) {
      ctx.beginPath();
      ctx.moveTo(toX(x), toY(z));
      for (const p of extra.path.slice(1)) ctx.lineTo(toX(p[0]), toY(p[1]));
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ACCENT;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const poi of extra?.pois ?? []) {
      const goal = poi.id === extra?.goalId;
      ctx.beginPath();
      ctx.arc(toX(poi.position[0]), toY(poi.position[1]), goal ? 5.5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = goal ? '#ff6a1a' : '#0e1422';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    const px = this.fit.x + ((x - b.minX) / (b.maxX - b.minX)) * w;
    const py = this.fit.y + ((z - b.minZ) / (b.maxZ - b.minZ)) * h;
    // Screen angle of the view direction. Forward is (-sin yaw, -cos yaw) in (x, z); z points down.
    const angle = Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
    const half = ((fovDeg * Math.PI) / 180) * 0.6;
    const reach = Math.max(28, Math.min(w, h) * 0.22);

    const grad = ctx.createRadialGradient(px, py, 0, px, py, reach);
    grad.addColorStop(0, 'rgba(47, 184, 115, 0.45)');
    grad.addColorStop(1, 'rgba(47, 184, 115, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, reach, angle - half, angle + half);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  dispose(): void {
    this.abort?.abort();
    this.canvas = null;
    this.ctx = null;
  }
}
