import { describe, expect, it } from 'vitest';
import { mergeMaps, planMap, register } from '../src/analysis/register.ts';
import { transformSoup } from '../src/analysis/triangles.ts';
import { SoupBuilder } from './synthetic.ts';

/** Splits big triangles until every edge is under `max` metres, so the soup can be cropped like a real scan. */
function subdivide(soup: Float32Array, max = 0.4): Float32Array {
  const out: number[] = [];
  const stack: number[][] = [];
  for (let i = 0; i < soup.length; i += 9) stack.push(Array.from(soup.subarray(i, i + 9)));
  while (stack.length) {
    const t = stack.pop()!;
    const d = (a: number, b: number) => Math.hypot(t[a * 3]! - t[b * 3]!, t[a * 3 + 1]! - t[b * 3 + 1]!, t[a * 3 + 2]! - t[b * 3 + 2]!);
    const e = [d(0, 1), d(1, 2), d(2, 0)];
    const m = Math.max(...e);
    if (m <= max) {
      out.push(...t);
      continue;
    }
    const k = e.indexOf(m);
    const [p, q, r] = [k, (k + 1) % 3, (k + 2) % 3];
    const mid = [0, 1, 2].map((c) => (t[p * 3 + c]! + t[q * 3 + c]!) / 2);
    const P = t.slice(p * 3, p * 3 + 3), Q = t.slice(q * 3, q * 3 + 3), R = t.slice(r * 3, r * 3 + 3);
    stack.push([...P, ...mid, ...R], [...mid, ...Q, ...R]);
  }
  return new Float32Array(out);
}

function crop(soup: Float32Array, keep: (x: number) => boolean): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < soup.length; i += 9) {
    const cx = (soup[i]! + soup[i + 3]! + soup[i + 6]!) / 3;
    if (keep(cx)) out.push(...soup.subarray(i, i + 9));
  }
  return new Float32Array(out);
}

/** A 14 x 6 m building: a wall at x = 0 with a 1 m doorway, and furniture that is clearly not symmetric. */
function building(): Float32Array {
  const b = new SoupBuilder().room(14, 6, 2.8);
  b.box([-0.1, 0, -3], [0.1, 2.8, 0.5]).box([-0.1, 0, 1.5], [0.1, 2.8, 3]);
  // Left room: a shelf along the end wall and a low table. Right room: a pillar, a cabinet and a bench.
  b.box([-6.9, 0, -1], [-6.4, 1.9, 2]).box([-4, 0, -1], [-3, 0.8, 0.5]);
  b.box([3.4, 0, -0.6], [4, 2.8, 0]).box([6.2, 0, 1.8], [6.9, 1.6, 2.9]).box([1, 0, -2.9], [2.5, 0.6, -2.4]);
  return subdivide(b.build());
}

describe('register', () => {
  const full = building();
  // Two scans sharing a 3 m overlap around the doorway, as the SOP asks.
  const left = crop(full, (x) => x < 1.5);
  const right = crop(full, (x) => x > -1.5);

  it('recovers a quarter turn and a shift between overlapping scans', () => {
    const moved = right.slice();
    transformSoup(moved, Math.PI / 2, [3.2, 0, -1.7]);
    const p = register(planMap(left), planMap(moved))!;
    expect(p).not.toBeNull();
    // Applying the found placement must undo the move: check a known point (the doorway centre).
    const c = Math.cos(Math.PI / 2), s = Math.sin(Math.PI / 2);
    const door = [0, 1]; // x, z of the doorway centre in the original frame
    const mx = c * door[0]! + s * door[1]! + 3.2, mz = -s * door[0]! + c * door[1]! - 1.7;
    const ca = Math.cos(p.angle), sa = Math.sin(p.angle);
    const back = [ca * mx + sa * mz + p.dx, -sa * mx + ca * mz + p.dz];
    expect(Math.hypot(back[0]! - door[0]!, back[1]! - door[1]!)).toBeLessThan(0.15);
    expect(p.conflict).toBeLessThan(0.05);
  });

  it('refuses to join a scan of a different room', () => {
    // A small 4 x 3 m office with a desk in one corner: nothing in it matches the building.
    const office = subdivide(new SoupBuilder().room(4, 3, 2.6).box([0.8, 0, 0.4], [1.9, 0.75, 1.4]).build());
    transformSoup(office, 0, [20, 0, 20]);
    expect(register(planMap(left), planMap(office))).toBeNull();
  });

  it('accumulates placed scans into one map', () => {
    const a = planMap(left);
    const merged = mergeMaps(a, planMap(right), { angle: 0, dx: 0, dz: 0, agreement: 1, conflict: 0 });
    expect(merged.walls.length).toBeGreaterThan(a.walls.length);
    expect(merged.free.size).toBeGreaterThan(a.free.size);
  });
});
