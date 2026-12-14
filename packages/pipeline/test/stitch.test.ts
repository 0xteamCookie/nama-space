import fs from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Document } from '@gltf-transform/core';
import { findPath, NavGrid, SpaceManifestSchema, type SpaceManifest } from '@namma/core';
import { getIO } from '../src/stages/gltf.ts';
import { loadSpaceConfig, runPipeline } from '../src/index.ts';
import { transformSoup } from '../src/analysis/triangles.ts';
import { SoupBuilder } from './synthetic.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const dir = path.join(root, '.tmp/stitch-test/capture');
const out = path.join(root, '.tmp/stitch-test/out');

function subdivide(soup: Float32Array, max = 0.4): Float32Array {
  const res: number[] = [];
  const stack: number[][] = [];
  for (let i = 0; i < soup.length; i += 9) stack.push(Array.from(soup.subarray(i, i + 9)));
  while (stack.length) {
    const t = stack.pop()!;
    const d = (a: number, b: number) => Math.hypot(t[a * 3]! - t[b * 3]!, t[a * 3 + 1]! - t[b * 3 + 1]!, t[a * 3 + 2]! - t[b * 3 + 2]!);
    const e = [d(0, 1), d(1, 2), d(2, 0)];
    const m = Math.max(...e);
    if (m <= max) {
      res.push(...t);
      continue;
    }
    const k = e.indexOf(m);
    const [p, q, r] = [k, (k + 1) % 3, (k + 2) % 3];
    const mid = [0, 1, 2].map((c) => (t[p * 3 + c]! + t[q * 3 + c]!) / 2);
    stack.push([...t.slice(p * 3, p * 3 + 3), ...mid, ...t.slice(r * 3, r * 3 + 3)], [...mid, ...t.slice(q * 3, q * 3 + 3), ...t.slice(r * 3, r * 3 + 3)]);
  }
  return new Float32Array(res);
}

const crop = (s: Float32Array, keep: (x: number) => boolean) => {
  const o: number[] = [];
  for (let i = 0; i < s.length; i += 9) if (keep((s[i]! + s[i + 3]! + s[i + 6]!) / 3)) o.push(...s.subarray(i, i + 9));
  return new Float32Array(o);
};

/** Writes a triangle soup as a minimal GLB, standing in for a phone export. */
async function writeGlb(file: string, soup: Float32Array) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const pos = doc.createAccessor().setType('VEC3').setArray(soup).setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute('POSITION', pos);
  const mesh = doc.createMesh().addPrimitive(prim);
  const scene = doc.createScene();
  scene.addChild(doc.createNode().setMesh(mesh));
  doc.getRoot().setDefaultScene(scene);
  await fs.writeFile(file, await (await getIO()).writeBinary(doc));
}

describe('automatic stitching through the whole pipeline', () => {
  let manifest: SpaceManifest;
  let grid: NavGrid;

  beforeAll(async () => {
    await fs.rm(path.join(root, '.tmp/stitch-test'), { recursive: true, force: true });
    await fs.mkdir(dir, { recursive: true });
    const b = new SoupBuilder().room(14, 6, 2.8);
    b.box([-0.1, 0, -3], [0.1, 2.8, 0.5]).box([-0.1, 0, 1.5], [0.1, 2.8, 3]);
    b.box([-6.9, 0, -1], [-6.4, 1.9, 2]).box([-4, 0, -1], [-3, 0.8, 0.5]);
    b.box([3.4, 0, -0.6], [4, 2.8, 0]).box([6.2, 0, 1.8], [6.9, 1.6, 2.9]).box([1, 0, -2.9], [2.5, 0.6, -2.4]);
    const full = subdivide(b.build());
    const left = crop(full, (x) => x < 1.5);
    const right = crop(full, (x) => x > -1.5);
    // The second "scan" was taken facing another way, from somewhere else, with the floor lower down.
    transformSoup(right, 1.9, [5, -0.8, -3]);
    await writeGlb(path.join(dir, 'room-a.glb'), left);
    await writeGlb(path.join(dir, 'room-b.glb'), right);
    await fs.writeFile(path.join(dir, 'space.json'), JSON.stringify({ id: 'stitch', name: 'Stitch', parts: [{ file: 'room-a.glb' }, { file: 'room-b.glb' }] }));
    ({ manifest } = await runPipeline({ inputDir: dir, outRoot: out, config: await loadSpaceConfig(dir) }));
    manifest = SpaceManifestSchema.parse(manifest);
    grid = NavGrid.fromFile(JSON.parse(await fs.readFile(path.join(out, 'stitch', manifest.assets.navGrid), 'utf8')));
  });

  it('rebuilds one building of the right size', () => {
    const w = manifest.bounds.max[0] - manifest.bounds.min[0];
    const d = manifest.bounds.max[2] - manifest.bounds.min[2];
    expect(Math.max(w, d)).toBeGreaterThan(13);
    expect(Math.max(w, d)).toBeLessThan(15);
    expect(Math.min(w, d)).toBeLessThan(7);
  });

  it('finds both rooms and a walkable route through the doorway', () => {
    expect(manifest.zones.length).toBe(2);
    const [a, b] = manifest.zones;
    expect(findPath(grid, a!.position, b!.position)).not.toBeNull();
  });
});
