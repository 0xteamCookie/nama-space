import sharp from 'sharp';
import { Primitive, type Document, type Node } from '@gltf-transform/core';

export interface Texture {
  data: Buffer; // RGB
  w: number;
  h: number;
}

/** Triangles of one primitive in world space, with what is needed to colour them. */
export interface Surface {
  /** 9 floats per triangle. */
  pos: Float32Array;
  /** 6 floats per triangle, or null when untextured. */
  uv: Float32Array | null;
  tex: Texture | null;
  /** sRGB base colour for untextured surfaces. */
  color: [number, number, number];
}

/**
 * Collects every triangle of the scene in world space with its texture or base colour, decoding each
 * texture once. Shared by the top down plan and the perspective views used for reading signs.
 */
export async function collectSurfaces(doc: Document): Promise<Surface[]> {
  const textures = new Map<object, Texture>();
  const out: Surface[] = [];
  const nodes: Node[] = [];
  doc.getRoot().getDefaultScene()?.traverse((n) => void nodes.push(n));
  const p = [0, 0, 0];
  const t = [0, 0];
  for (const node of nodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== Primitive.Mode.TRIANGLES) continue;
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const material = prim.getMaterial();
      if (material?.getAlphaMode() === 'BLEND' && material.getAlpha() < 0.5) continue; // glass
      const image = material?.getBaseColorTexture();
      const bytes = image?.getImage();
      const uvs = bytes ? prim.getAttribute('TEXCOORD_0') : null;
      const f = material?.getBaseColorFactor() ?? [0.8, 0.8, 0.8, 1];
      const color = [f[0], f[1], f[2]].map((c) => Math.round(255 * Math.min(1, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))) as [number, number, number];
      let tex: Texture | null = null;
      if (image && bytes && uvs) {
        tex = textures.get(image) ?? null;
        if (!tex) {
          const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          tex = { data, w: info.width, h: info.height };
          textures.set(image, tex);
        }
      }
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : pos.getCount();
      const world = new Float32Array(count * 3);
      const uv = tex && uvs ? new Float32Array(count * 2) : null;
      for (let i = 0; i < count; i++) {
        const vi = idx ? idx.getScalar(i) : i;
        pos.getElement(vi, p);
        world[i * 3] = m[0] * p[0]! + m[4] * p[1]! + m[8] * p[2]! + m[12];
        world[i * 3 + 1] = m[1] * p[0]! + m[5] * p[1]! + m[9] * p[2]! + m[13];
        world[i * 3 + 2] = m[2] * p[0]! + m[6] * p[1]! + m[10] * p[2]! + m[14];
        if (uv && uvs) {
          uvs.getElement(vi, t);
          uv[i * 2] = t[0]!;
          uv[i * 2 + 1] = t[1]!;
        }
      }
      out.push({ pos: world, uv, tex, color });
    }
  }
  return out;
}

/** Colour of a point on a triangle from barycentric weights: texture sample, or base colour shaded by `shade`. */
export function sampleColour(s: Surface, tri: number, w0: number, w1: number, w2: number, shade: number, out: Uint8Array | Buffer, o: number): void {
  if (s.tex && s.uv) {
    const ua = tri * 6;
    const u = w0 * s.uv[ua]! + w1 * s.uv[ua + 2]! + w2 * s.uv[ua + 4]!;
    const v = w0 * s.uv[ua + 1]! + w1 * s.uv[ua + 3]! + w2 * s.uv[ua + 5]!;
    const tx = Math.min(s.tex.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * s.tex.w)));
    const ty = Math.min(s.tex.h - 1, Math.max(0, Math.floor((v - Math.floor(v)) * s.tex.h)));
    const k = (ty * s.tex.w + tx) * 3;
    out[o] = s.tex.data[k]!;
    out[o + 1] = s.tex.data[k + 1]!;
    out[o + 2] = s.tex.data[k + 2]!;
  } else {
    out[o] = s.color[0] * shade;
    out[o + 1] = s.color[1] * shade;
    out[o + 2] = s.color[2] * shade;
  }
}
