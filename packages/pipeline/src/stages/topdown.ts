import sharp from 'sharp';
import { Primitive, type Document, type Node } from '@gltf-transform/core';

export interface TopDownOptions {
  /** Rotation about Y and translation applied to the raw scan (same as the normalisation node). */
  angle: number;
  translation: [number, number, number];
  /** Geometry above this height (normalised metres) is cut away so we look under the ceiling. */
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
 * Software renders a photographic, north up plan of the space: an orthographic view from above
 * with the ceiling removed, textured from the scan itself. Runs on the CPU so the pipeline needs
 * no GPU, and the result is used as the space's thumbnail and floor plan.
 */
export async function renderTopDown(doc: Document, opts: TopDownOptions): Promise<TopDownResult> {
  const textures = new Map<object, { data: Buffer; w: number; h: number }>();
  type Tex = { data: Buffer; w: number; h: number };
  const tris: { pos: Float32Array; uv: Float32Array | null; tex: Tex | null; color: [number, number, number] }[] = [];
  const c = Math.cos(opts.angle);
  const s = Math.sin(opts.angle);
  const [tx, ty, tz] = opts.translation;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;

  const scene = doc.getRoot().getDefaultScene();
  const nodes: Node[] = [];
  scene?.traverse((n) => void nodes.push(n));
  const p = [0, 0, 0];
  const t = [0, 0];

  for (const node of nodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== Primitive.Mode.TRIANGLES) continue;
      const pos = prim.getAttribute('POSITION');
      const material = prim.getMaterial();
      const image = material?.getBaseColorTexture();
      const bytes = image?.getImage();
      const uvSource = bytes ? prim.getAttribute('TEXCOORD_0') : null;
      if (!pos) continue;
      if (material?.getAlphaMode() === 'BLEND' && material.getAlpha() < 0.5) continue; // glass
      // Untextured (modelled) materials fall back to their base colour factor, converted to sRGB.
      const f = material?.getBaseColorFactor() ?? [0.8, 0.8, 0.8, 1];
      const color = [f[0], f[1], f[2]].map((c) => Math.round(255 * Math.min(1, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))) as [number, number, number];
      let tex: Tex | null = null;
      if (image && bytes && uvSource) {
        tex = textures.get(image) ?? null;
        if (!tex) {
          const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          tex = { data, w: info.width, h: info.height };
          textures.set(image, tex);
        }
      }
      const uvs = tex ? uvSource : null;
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : pos.getCount();
      const out = new Float32Array(count * 3);
      const uvOut = uvs ? new Float32Array(count * 2) : null;
      for (let i = 0; i < count; i++) {
        const vi = idx ? idx.getScalar(i) : i;
        pos.getElement(vi, p);
        const wx = m[0] * p[0]! + m[4] * p[1]! + m[8] * p[2]! + m[12];
        const wy = m[1] * p[0]! + m[5] * p[1]! + m[9] * p[2]! + m[13];
        const wz = m[2] * p[0]! + m[6] * p[1]! + m[10] * p[2]! + m[14];
        const x = c * wx + s * wz + tx;
        const z = -s * wx + c * wz + tz;
        out[i * 3] = x;
        out[i * 3 + 1] = wy + ty;
        out[i * 3 + 2] = z;
        if (uvs && uvOut) {
          uvs.getElement(vi, t);
          uvOut[i * 2] = t[0]!;
          uvOut[i * 2 + 1] = t[1]!;
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      tris.push({ pos: out, uv: uvOut, tex, color });
    }
  }

  const pad = 0.15;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const scale = opts.size / Math.max(maxX - minX, maxZ - minZ);
  const W = Math.max(1, Math.round((maxX - minX) * scale));
  const H = Math.max(1, Math.round((maxZ - minZ) * scale));
  const depth = new Float32Array(W * H).fill(-Infinity);
  const rgba = Buffer.alloc(W * H * 4);

  for (const { pos, uv, tex, color } of tris) {
    for (let i = 0; i < pos.length / 3; i += 3) {
      const a = i * 3, b = a + 3, d = a + 6;
      if (pos[a + 1]! > opts.cutHeight || pos[b + 1]! > opts.cutHeight || pos[d + 1]! > opts.cutHeight) continue;
      const x0 = (pos[a]! - minX) * scale, y0 = (pos[a + 2]! - minZ) * scale;
      const x1 = (pos[b]! - minX) * scale, y1 = (pos[b + 2]! - minZ) * scale;
      const x2 = (pos[d]! - minX) * scale, y2 = (pos[d + 2]! - minZ) * scale;
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(area) < 1e-9) continue;
      const bx0 = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const bx1 = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
      const by0 = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const by1 = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
      const ua = i * 2;
      // Flat shading for untextured surfaces: faces pointing up are brightest.
      const ex1 = pos[b]! - pos[a]!, ey1 = pos[b + 1]! - pos[a + 1]!, ez1 = pos[b + 2]! - pos[a + 2]!;
      const ex2 = pos[d]! - pos[a]!, ey2 = pos[d + 1]! - pos[a + 1]!, ez2 = pos[d + 2]! - pos[a + 2]!;
      const nx = ey1 * ez2 - ez1 * ey2, ny = ez1 * ex2 - ex1 * ez2, nz = ex1 * ey2 - ey1 * ex2;
      const shade = 0.55 + 0.45 * Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1);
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
          if (tex && uv) {
            const u = w0 * uv[ua]! + w1 * uv[ua + 2]! + w2 * uv[ua + 4]!;
            const v = w0 * uv[ua + 1]! + w1 * uv[ua + 3]! + w2 * uv[ua + 5]!;
            const tx2 = Math.min(tex.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * tex.w)));
            const ty2 = Math.min(tex.h - 1, Math.max(0, Math.floor((v - Math.floor(v)) * tex.h)));
            const o = (ty2 * tex.w + tx2) * 3;
            rgba[k * 4] = tex.data[o]!;
            rgba[k * 4 + 1] = tex.data[o + 1]!;
            rgba[k * 4 + 2] = tex.data[o + 2]!;
          } else {
            rgba[k * 4] = color[0] * shade;
            rgba[k * 4 + 1] = color[1] * shade;
            rgba[k * 4 + 2] = color[2] * shade;
          }
          rgba[k * 4 + 3] = 255;
        }
      }
    }
  }

  const png = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 86, alphaQuality: 90 }).toBuffer();
  return { png, bounds: { minX, maxX, minZ, maxZ } };
}
