import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  RepeatWrapping,
  RingGeometry,
  SRGBColorSpace,
  DoubleSide,
} from 'three';
import type { Point2 } from '@namma/core';

const WIDTH = 0.42;
const LIFT = 0.04;
const CHEVRON_SPACING = 0.55; // metres per chevron

/**
 * The route drawn on the floor: an animated chevron ribbon that follows the real floor height,
 * plus a beacon at the destination. A faint copy renders through furniture so the route is never
 * lost behind a desk, video game style.
 */
export class RouteRibbon {
  readonly group = new Group();
  private texture: CanvasTexture;
  private solid: Mesh;
  private ghost: Mesh;
  private beacon: Group;

  /**
   * `standHeight` gives the expected floor height from the walkability grid (tiers, steps); `surfaceAt`
   * refines it against real geometry when there is any (the scan in the viewer, nothing in AR).
   */
  constructor(
    private surfaceAt: (x: number, z: number, fromY: number) => number | null,
    private standHeight: (x: number, z: number) => number | null = () => null,
  ) {
    this.texture = chevronTexture();
    const solidMat = new MeshBasicMaterial({ map: this.texture, color: '#2952ff', transparent: true, depthWrite: false, side: DoubleSide });
    const ghostMat = new MeshBasicMaterial({ map: this.texture, color: '#2952ff', transparent: true, opacity: 0.3, depthTest: false, depthWrite: false, side: DoubleSide });
    this.solid = new Mesh(new BufferGeometry(), solidMat);
    this.ghost = new Mesh(this.solid.geometry, ghostMat);
    this.solid.renderOrder = 6;
    this.ghost.renderOrder = 5;
    this.beacon = makeBeacon();
    this.group.add(this.ghost, this.solid, this.beacon);
    this.group.visible = false;
  }

  set(path: Point2[] | null): void {
    if (!path || path.length < 2) {
      this.group.visible = false;
      return;
    }
    const pts = densify(path, 0.4).map(([x, z]) => {
      const level = this.standHeight(x, z);
      // Ray down from just above the expected level, so the ribbon sits on the actual scanned surface.
      const y = this.surfaceAt(x, z, (level ?? 0) + 0.5) ?? level ?? 0;
      return [x, (level === null ? Math.min(Math.max(y, -0.3), 0.3) : y) + LIFT, z] as const;
    });
    const n = pts.length;
    const pos = new Float32Array(n * 2 * 3);
    const uv = new Float32Array(n * 2 * 2);
    let dist = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i]!;
      const prev = pts[Math.max(0, i - 1)]!;
      const next = pts[Math.min(n - 1, i + 1)]!;
      let dx = next[0] - prev[0];
      let dz = next[2] - prev[2];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      // Perpendicular on the floor plane.
      const px = -dz * (WIDTH / 2);
      const pz = dx * (WIDTH / 2);
      if (i > 0) dist += Math.hypot(p[0] - pts[i - 1]![0], p[2] - pts[i - 1]![2]);
      pos.set([p[0] + px, p[1], p[2] + pz, p[0] - px, p[1], p[2] - pz], i * 6);
      const u = dist / CHEVRON_SPACING;
      uv.set([u, 0, u, 1], i * 4);
    }
    const index: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('uv', new BufferAttribute(uv, 2));
    geo.setIndex(index);
    this.solid.geometry.dispose();
    this.solid.geometry = geo;
    this.ghost.geometry = geo;

    const end = pts[n - 1]!;
    this.beacon.position.set(end[0], end[1] - LIFT, end[2]);
    this.group.visible = true;
  }

  update(dt: number, time: number): void {
    if (!this.group.visible) return;
    this.texture.offset.x -= dt * 1.6;
    const pulse = (Math.sin(time * 3) + 1) / 2;
    this.beacon.children[1]!.scale.setScalar(1 + pulse * 0.25);
  }

  dispose(): void {
    this.solid.geometry.dispose();
    this.texture.dispose();
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as MeshBasicMaterial).dispose();
      }
    });
  }
}

function densify(path: Point2[], step: number): Point2[] {
  const out: Point2[] = [path[0]!];
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1]!;
    const [bx, bz] = path[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

function chevronTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(20, 14);
  g.lineTo(42, 32);
  g.lineTo(20, 50);
  g.stroke();
  const t = new CanvasTexture(c);
  t.wrapS = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function makeBeacon(): Group {
  const g = new Group();
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,106,26,0)');
  grad.addColorStop(1, 'rgba(255,106,26,0.75)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 128);
  const tex = new CanvasTexture(c);
  const column = new Mesh(
    new CylinderGeometry(0.32, 0.32, 2.6, 32, 1, true),
    new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: DoubleSide }),
  );
  column.position.y = 1.3;
  const ring = new Mesh(
    new RingGeometry(0.34, 0.5, 48),
    new MeshBasicMaterial({ color: '#ff6a1a', transparent: true, opacity: 0.9, depthWrite: false, side: DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  g.add(column, ring);
  g.renderOrder = 7;
  return g;
}
