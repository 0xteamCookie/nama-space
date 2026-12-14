import { Primitive, type Document, type Node } from '@gltf-transform/core';
import { Cell, type NavGrid } from '@namma/core';

export interface CleanupResult {
  pieces: number;
  triangles: number;
}

/**
 * Removes floating junk from a normalised scan: tiny specks anywhere, and small pieces that hang more
 * than a metre outside the captured floor (things seen through windows, fragments where the phone
 * swept past an open door). The main structure is one large connected surface and is never touched.
 */
export function removeStrayGeometry(doc: Document, grid: NavGrid): CleanupResult {
  let pieces = 0;
  let triangles = 0;
  const scene = doc.getRoot().getDefaultScene();
  if (!scene) return { pieces, triangles };
  const outsideFootprint = footprintDistance(grid);

  scene.traverse((node: Node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== Primitive.Mode.TRIANGLES) continue;
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      if (!pos || !idx) continue;
      const nv = pos.getCount();
      const nt = Math.floor(idx.getCount() / 3);

      // World positions, and vertices welded by position (1 mm) so seams do not split surfaces.
      const world = new Float32Array(nv * 3);
      const v = [0, 0, 0];
      const weldKey = new Map<string, number>();
      const weld = new Int32Array(nv);
      for (let i = 0; i < nv; i++) {
        pos.getElement(i, v);
        const x = m[0] * v[0]! + m[4] * v[1]! + m[8] * v[2]! + m[12];
        const y = m[1] * v[0]! + m[5] * v[1]! + m[9] * v[2]! + m[13];
        const z = m[2] * v[0]! + m[6] * v[1]! + m[10] * v[2]! + m[14];
        world.set([x, y, z], i * 3);
        const k = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
        let w = weldKey.get(k);
        if (w === undefined) weldKey.set(k, (w = i));
        weld[i] = w;
      }

      // Union find over triangles sharing a welded vertex.
      const parent = new Int32Array(nv);
      for (let i = 0; i < nv; i++) parent[i] = i;
      const find = (a: number): number => {
        while (parent[a] !== a) {
          parent[a] = parent[parent[a]!]!;
          a = parent[a]!;
        }
        return a;
      };
      const tri = new Uint32Array(nt * 3);
      for (let t = 0; t < nt * 3; t++) tri[t] = weld[idx.getScalar(t)]!;
      for (let t = 0; t < nt; t++) {
        const a = find(tri[t * 3]!);
        const b = find(tri[t * 3 + 1]!);
        const c = find(tri[t * 3 + 2]!);
        parent[b] = a;
        parent[find(c)] = a;
      }

      // Area and centre per piece.
      const area = new Map<number, number>();
      const cx = new Map<number, number>();
      const cz = new Map<number, number>();
      for (let t = 0; t < nt; t++) {
        const r = find(tri[t * 3]!);
        const p = tri[t * 3]! * 3, q = tri[t * 3 + 1]! * 3, s = tri[t * 3 + 2]! * 3;
        const ux = world[q]! - world[p]!, uy = world[q + 1]! - world[p + 1]!, uz = world[q + 2]! - world[p + 2]!;
        const wx = world[s]! - world[p]!, wy = world[s + 1]! - world[p + 1]!, wz = world[s + 2]! - world[p + 2]!;
        const a = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
        area.set(r, (area.get(r) ?? 0) + a);
        cx.set(r, (cx.get(r) ?? 0) + a * (world[p]! + world[q]! + world[s]!) / 3);
        cz.set(r, (cz.get(r) ?? 0) + a * (world[p + 2]! + world[q + 2]! + world[s + 2]!) / 3);
      }
      const drop = new Set<number>();
      for (const [r, a] of area) {
        if (a < 0.01) {
          drop.add(r);
          continue;
        }
        if (a < 2) {
          const x = cx.get(r)! / a;
          const z = cz.get(r)! / a;
          if (outsideFootprint(x, z) > 1.0) drop.add(r);
        }
      }
      if (!drop.size) continue;

      const keep: number[] = [];
      for (let t = 0; t < nt; t++) {
        if (drop.has(find(tri[t * 3]!))) {
          triangles++;
          continue;
        }
        keep.push(idx.getScalar(t * 3), idx.getScalar(t * 3 + 1), idx.getScalar(t * 3 + 2));
      }
      pieces += drop.size;
      const IndexArray = nv > 65535 ? Uint32Array : Uint16Array;
      idx.setArray(new IndexArray(keep));
    }
  });
  return { pieces, triangles };
}

/** Distance in metres from a floor point to the nearest captured (non empty) grid cell, searched up to 3 m. */
function footprintDistance(grid: NavGrid): (x: number, z: number) => number {
  return (x, z) => {
    const [ix, iz] = grid.worldToCell(x, z);
    const max = Math.ceil(3 / grid.cellSize);
    for (let r = 0; r <= max; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (grid.get(ix + dx, iz + dz) !== Cell.Empty) return r * grid.cellSize;
        }
      }
    }
    return Infinity;
  };
}
