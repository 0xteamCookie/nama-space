import sharp from 'sharp';
import type { Document } from '@gltf-transform/core';
import { collectSurfaces, sampleColour } from './surfaces.ts';

export interface TopDownOptions {
  /** Geometry above this height (metres) is cut away so we look under the ceiling. */
  cutHeight: number;
  /** Longest edge of the output image in pixels. */
  size: number;
}

export interface TopDownResult {
  /** WebP encoded image. */
  png: Buffer;
  /** World rectangle covered by the image: x from minX to maxX left to right, z from minZ to maxZ top to bottom. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/**
 * Software renders a photographic, north up plan of the normalised space: an orthographic view from
 * above with the ceiling removed, textured from the scan itself. Runs on the CPU so the pipeline needs
 * no GPU, and the result is used as the space's thumbnail and floor plan.
 */
export async function renderTopDown(doc: Document, opts: TopDownOptions): Promise<TopDownResult> {
  const surfaces = await collectSurfaces(doc);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of surfaces) {
    for (let i = 0; i < s.pos.length; i += 3) {
      minX = Math.min(minX, s.pos[i]!);
      maxX = Math.max(maxX, s.pos[i]!);
      minZ = Math.min(minZ, s.pos[i + 2]!);
      maxZ = Math.max(maxZ, s.pos[i + 2]!);
    }
  }
  const pad = 0.15;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const scale = opts.size / Math.max(maxX - minX, maxZ - minZ);
  const W = Math.max(1, Math.round((maxX - minX) * scale));
  const H = Math.max(1, Math.round((maxZ - minZ) * scale));
  const depth = new Float32Array(W * H).fill(-Infinity);
  const rgba = Buffer.alloc(W * H * 4);
  const rgb = new Uint8Array(3);

  for (const s of surfaces) {
    const pos = s.pos;
    for (let t = 0; t < pos.length / 9; t++) {
      const a = t * 9, b = a + 3, d = a + 6;
      if (pos[a + 1]! > opts.cutHeight || pos[b + 1]! > opts.cutHeight || pos[d + 1]! > opts.cutHeight) continue;
      const x0 = (pos[a]! - minX) * scale, y0 = (pos[a + 2]! - minZ) * scale;
      const x1 = (pos[b]! - minX) * scale, y1 = (pos[b + 2]! - minZ) * scale;
      const x2 = (pos[d]! - minX) * scale, y2 = (pos[d + 2]! - minZ) * scale;
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(area) < 1e-9) continue;
      // Flat shading for untextured surfaces: faces pointing up are brightest.
      const ex1 = pos[b]! - pos[a]!, ey1 = pos[b + 1]! - pos[a + 1]!, ez1 = pos[b + 2]! - pos[a + 2]!;
      const ex2 = pos[d]! - pos[a]!, ey2 = pos[d + 1]! - pos[a + 1]!, ez2 = pos[d + 2]! - pos[a + 2]!;
      const nx = ey1 * ez2 - ez1 * ey2, ny = ez1 * ex2 - ex1 * ez2, nz = ex1 * ey2 - ey1 * ex2;
      const shade = 0.55 + (0.45 * Math.abs(ny)) / (Math.hypot(nx, ny, nz) || 1);
      const bx0 = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const bx1 = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
      const by0 = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const by1 = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let py = by0; py <= by1; py++) {
        for (let px = bx0; px <= bx1; px++) {
          const cx = px + 0.5, cy = py + 0.5;
          const w0 = ((x1 - cx) * (y2 - cy) - (x2 - cx) * (y1 - cy)) / area;
          const w1 = ((x2 - cx) * (y0 - cy) - (x0 - cx) * (y2 - cy)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const h = w0 * pos[a + 1]! + w1 * pos[b + 1]! + w2 * pos[d + 1]!;
          const k = py * W + px;
          if (h <= depth[k]!) continue;
          depth[k] = h;
          sampleColour(s, t, w0, w1, w2, shade, rgb, 0);
          rgba[k * 4] = rgb[0]!;
          rgba[k * 4 + 1] = rgb[1]!;
          rgba[k * 4 + 2] = rgb[2]!;
          rgba[k * 4 + 3] = 255;
        }
      }
    }
  }

  const png = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 86, alphaQuality: 90 }).toBuffer();
  return { png, bounds: { minX, maxX, minZ, maxZ } };
}
