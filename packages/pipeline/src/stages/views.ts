import sharp from 'sharp';
import { sampleColour, type Surface } from './surfaces.ts';

export interface ViewCamera {
  eye: [number, number, number];
  target: [number, number, number];
  fovDeg: number;
  width: number;
  height: number;
}

const NEAR = 0.05;

/**
 * Software perspective render of the textured scan from any viewpoint, with a depth buffer and
 * perspective correct texture lookup. Used to "stand" inside a room and photograph its doors and
 * walls, so signs can be read without a GPU on the processing machine.
 */
export async function renderView(surfaces: Surface[], cam: ViewCamera): Promise<Buffer> {
  const { width: W, height: H } = cam;
  const [ex, ey, ez] = cam.eye;
  let fx = cam.target[0] - ex, fy = cam.target[1] - ey, fz = cam.target[2] - ez;
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl; fy /= fl; fz /= fl;
  // right = forward x up(0,1,0); up' = right x forward
  let rx = -fz, rz = fx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl; rz /= rl;
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
  const focal = W / 2 / Math.tan(((cam.fovDeg * Math.PI) / 180) / 2);

  const invDepth = new Float32Array(W * H);
  const rgb = Buffer.alloc(W * H * 3, 0);
  for (let i = 0; i < W * H; i++) rgb.set([214, 219, 228], i * 3);
  const px = new Float32Array(3), py = new Float32Array(3), pz = new Float32Array(3);

  for (const s of surfaces) {
    const pos = s.pos;
    for (let t = 0; t < pos.length / 9; t++) {
      let behind = false;
      for (let k = 0; k < 3; k++) {
        const o = t * 9 + k * 3;
        const dx = pos[o]! - ex, dy = pos[o + 1]! - ey, dz = pos[o + 2]! - ez;
        const zc = dx * fx + dy * fy + dz * fz;
        if (zc < NEAR) {
          behind = true;
          break;
        }
        const xc = dx * rx + dz * rz;
        const yc = dx * ux + dy * uy + dz * uz;
        px[k] = W / 2 + (xc / zc) * focal;
        py[k] = H / 2 - (yc / zc) * focal;
        pz[k] = zc;
      }
      if (behind) continue;
      const area = (px[1]! - px[0]!) * (py[2]! - py[0]!) - (px[2]! - px[0]!) * (py[1]! - py[0]!);
      if (Math.abs(area) < 1e-6) continue;
      const bx0 = Math.max(0, Math.floor(Math.min(px[0]!, px[1]!, px[2]!)));
      const bx1 = Math.min(W - 1, Math.ceil(Math.max(px[0]!, px[1]!, px[2]!)));
      const by0 = Math.max(0, Math.floor(Math.min(py[0]!, py[1]!, py[2]!)));
      const by1 = Math.min(H - 1, Math.ceil(Math.max(py[0]!, py[1]!, py[2]!)));
      if (bx0 > bx1 || by0 > by1) continue;
      const iz0 = 1 / pz[0]!, iz1 = 1 / pz[1]!, iz2 = 1 / pz[2]!;
      for (let y = by0; y <= by1; y++) {
        for (let x = bx0; x <= bx1; x++) {
          const cx = x + 0.5, cy = y + 0.5;
          const w0 = ((px[1]! - cx) * (py[2]! - cy) - (px[2]! - cx) * (py[1]! - cy)) / area;
          const w1 = ((px[2]! - cx) * (py[0]! - cy) - (px[0]! - cx) * (py[2]! - cy)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const id = w0 * iz0 + w1 * iz1 + w2 * iz2;
          const k = y * W + x;
          if (id <= invDepth[k]!) continue;
          invDepth[k] = id;
          // Perspective correct weights.
          const c0 = (w0 * iz0) / id, c1 = (w1 * iz1) / id, c2 = (w2 * iz2) / id;
          sampleColour(s, t, c0, c1, c2, 0.85, rgb, k * 3);
        }
      }
    }
  }
  return sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 88 }).toBuffer();
}
