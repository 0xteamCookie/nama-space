import { triangleCount, triangleInfo, type TriangleSoup } from './triangles.ts';

/**
 * Automatic stitching of separately captured rooms.
 *
 * Every scan is first levelled (floor at y = 0) and squared (walls on the axes), so two scans can only
 * differ by a quarter turn and a shift on the floor. Each scan is reduced to a top down map: wall
 * samples (anything between knee and head height) and open floor. For each of the four quarter turns,
 * pairs of wall points vote for the shift that would bring them together; the strongest few shifts are
 * scored by how many walls land on walls (good) versus inside the other room's open floor (impossible),
 * and the winner is refined with a small local search over shift and angle.
 */

export interface PlanMap {
  /** Wall and furniture samples on the floor plane, deduplicated to a 5 cm lattice. */
  walls: Float32Array; // x, z pairs
  /** Cells (10 cm) that are open floor, with a margin away from walls. */
  free: Set<number>;
  /** The same open floor cells as (ix, iz) pairs, for iterating. */
  freeCells: Int32Array;
  /** Cells (10 cm) with a wall sample within about 15 cm. */
  near: Set<number>;
}

export interface Placement {
  /** Extra rotation about +Y (radians) applied after levelling and squaring. */
  angle: number;
  /** Shift on the floor plane (metres). */
  dx: number;
  dz: number;
  /** Share of this scan's wall samples that landed on already placed walls. */
  agreement: number;
  /** Share that landed inside already placed open floor (should be near zero). */
  conflict: number;
}

const CELL = 0.1;
const key = (ix: number, iz: number) => ix * 100003 + iz;
const cellOf = (v: number) => Math.floor(v / CELL);

/** Builds the top down map of a levelled scan (floor at y = 0). */
export function planMap(soup: TriangleSoup): PlanMap {
  const lattice = new Set<number>();
  const pts: number[] = [];
  const floor = new Map<number, [number, number]>();
  const info = { nx: 0, ny: 0, nz: 0, area: 0 };
  const n = triangleCount(soup);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    triangleInfo(soup, t, info);
    if (info.area === 0) continue;
    const isFloor = info.ny > 0.8;
    const edge = Math.max(
      Math.hypot(soup[o + 3]! - soup[o]!, soup[o + 5]! - soup[o + 2]!, soup[o + 4]! - soup[o + 1]!),
      Math.hypot(soup[o + 6]! - soup[o]!, soup[o + 8]! - soup[o + 2]!, soup[o + 7]! - soup[o + 1]!),
    );
    const k = Math.max(1, Math.ceil(edge / 0.05));
    for (let i = 0; i <= k; i++) {
      for (let j = 0; j <= k - i; j++) {
        const u = i / k;
        const v = j / k;
        const x = soup[o]! + (soup[o + 3]! - soup[o]!) * u + (soup[o + 6]! - soup[o]!) * v;
        const y = soup[o + 1]! + (soup[o + 4]! - soup[o + 1]!) * u + (soup[o + 7]! - soup[o + 1]!) * v;
        const z = soup[o + 2]! + (soup[o + 5]! - soup[o + 2]!) * u + (soup[o + 8]! - soup[o + 2]!) * v;
        if (isFloor && Math.abs(y) < 0.12) {
          const fx = cellOf(x);
          const fz = cellOf(z);
          floor.set(key(fx, fz), [fx, fz]);
        } else if (y > 0.4 && y < 1.8) {
          const lk = Math.floor(x / 0.05) * 100003 + Math.floor(z / 0.05);
          if (!lattice.has(lk)) {
            lattice.add(lk);
            pts.push(x, z);
          }
        }
      }
    }
  }
  const walls = new Float32Array(pts);
  const near = new Set<number>();
  for (let i = 0; i < walls.length; i += 2) {
    const cx = cellOf(walls[i]!);
    const cz = cellOf(walls[i + 1]!);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) near.add(key(cx + dx, cz + dz));
  }
  // Open floor, kept 30 cm clear of walls so a slightly misaligned wall is not counted as a conflict.
  const free = new Set<number>();
  const cells: number[] = [];
  for (const [f, [cx, cz]] of floor) {
    let clear = true;
    for (let dz = -3; dz <= 3 && clear; dz++) for (let dx = -3; dx <= 3 && clear; dx++) if (near.has(key(cx + dx, cz + dz))) clear = false;
    if (clear) {
      free.add(f);
      cells.push(cx, cz);
    }
  }
  return { walls, free, freeCells: new Int32Array(cells), near };
}

/** Merges a placed scan into the accumulated map. */
export function mergeMaps(into: PlanMap, add: PlanMap, p: Placement): PlanMap {
  const moved = transformPoints(add.walls, p.angle, p.dx, p.dz);
  const walls = new Float32Array(into.walls.length + moved.length);
  walls.set(into.walls);
  walls.set(moved, into.walls.length);
  const near = new Set(into.near);
  for (let i = 0; i < moved.length; i += 2) {
    const cx = cellOf(moved[i]!);
    const cz = cellOf(moved[i + 1]!);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) near.add(key(cx + dx, cz + dz));
  }
  const free = new Set(into.free);
  const cells: number[] = Array.from(into.freeCells);
  const c = Math.cos(p.angle);
  const s = Math.sin(p.angle);
  for (let i = 0; i < add.freeCells.length; i += 2) {
    const x = (add.freeCells[i]! + 0.5) * CELL;
    const z = (add.freeCells[i + 1]! + 0.5) * CELL;
    const fx = cellOf(c * x + s * z + p.dx);
    const fz = cellOf(-s * x + c * z + p.dz);
    const k = key(fx, fz);
    if (!near.has(k) && !free.has(k)) {
      free.add(k);
      cells.push(fx, fz);
    }
  }
  return { walls, free, freeCells: new Int32Array(cells), near };
}

/** Same rotation convention as transformSoup: rotate about +Y by `angle`, then shift. */
export function transformPoints(pts: Float32Array, angle: number, dx: number, dz: number): Float32Array {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const out = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i]!;
    const z = pts[i + 1]!;
    out[i] = c * x + s * z + dx;
    out[i + 1] = -s * x + c * z + dz;
  }
  return out;
}

/**
 * How well `scan` fits `base` under a placement. Agreement counts the scan's walls landing on base
 * walls. Conflicts are checked both ways: scan walls inside base open floor, and base walls inside scan
 * open floor (mapped back into the scan's frame). The two way check is what stops long straight walls
 * from letting one scan slide along the other.
 */
export function score(
  base: PlanMap,
  scan: PlanMap,
  aPts: Float32Array,
  bPts: Float32Array,
  angle: number,
  dx: number,
  dz: number,
): { value: number; agree: number; conflict: number } {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let agree = 0;
  let conflict = 0;
  for (let i = 0; i < bPts.length; i += 2) {
    const x = c * bPts[i]! + s * bPts[i + 1]! + dx;
    const z = -s * bPts[i]! + c * bPts[i + 1]! + dz;
    const k = key(cellOf(x), cellOf(z));
    if (base.near.has(k)) agree++;
    else if (base.free.has(k)) conflict++;
  }
  let reverse = 0;
  for (let i = 0; i < aPts.length; i += 2) {
    // Inverse placement: undo the shift, then rotate by -angle.
    const x = aPts[i]! - dx;
    const z = aPts[i + 1]! - dz;
    const k = key(cellOf(c * x - s * z), cellOf(s * x + c * z));
    if (scan.free.has(k) && !scan.near.has(k)) reverse++;
  }
  const n = bPts.length / 2;
  const conflictShare = (conflict + reverse) / n;
  // A wall inside open floor is physically impossible, so it costs ten agreeing samples.
  return { value: agree - 10 * (conflict + reverse), agree: agree / n, conflict: conflictShare };
}

export function subsample(pts: Float32Array, max: number, seed: number): Float32Array {
  const n = pts.length / 2;
  if (n <= max) return pts;
  const out = new Float32Array(max * 2);
  let r = seed;
  for (let i = 0; i < max; i++) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    const j = r % n;
    out[i * 2] = pts[j * 2]!;
    out[i * 2 + 1] = pts[j * 2 + 1]!;
  }
  return out;
}

/**
 * Finds where `scan` sits relative to `base`. Returns null when no placement has enough agreeing
 * walls, which means the scans do not overlap (the SOP asks for each doorway in both scans).
 */
export function register(base: PlanMap, scan: PlanMap): Placement | null {
  const a = subsample(base.walls, 4000, 7);
  const b = subsample(scan.walls, 1500, 11);
  const bAll = subsample(scan.walls, 8000, 13);
  const aAll = subsample(base.walls, 8000, 17);
  if (a.length < 40 || b.length < 40) return null;

  let ax0 = Infinity, ax1 = -Infinity, az0 = Infinity, az1 = -Infinity;
  for (let i = 0; i < a.length; i += 2) {
    ax0 = Math.min(ax0, a[i]!); ax1 = Math.max(ax1, a[i]!);
    az0 = Math.min(az0, a[i + 1]!); az1 = Math.max(az1, a[i + 1]!);
  }

  type Cand = { angle: number; dx: number; dz: number };
  const candidates: Cand[] = [];
  for (let q = 0; q < 4; q++) {
    const angle = (q * Math.PI) / 2;
    const rb = transformPoints(b, angle, 0, 0);
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    for (let i = 0; i < rb.length; i += 2) {
      bx0 = Math.min(bx0, rb[i]!); bx1 = Math.max(bx1, rb[i]!);
      bz0 = Math.min(bz0, rb[i + 1]!); bz1 = Math.max(bz1, rb[i + 1]!);
    }
    // Every shift that maps some wall point of the scan onto some wall point of the base gets a vote.
    const ox = ax0 - bx1 - 0.5;
    const oz = az0 - bz1 - 0.5;
    const w = Math.ceil((ax1 - bx0 - ox + 0.5) / CELL) + 1;
    const h = Math.ceil((az1 - bz0 - oz + 0.5) / CELL) + 1;
    if (w * h > 8_000_000) continue;
    const votes = new Uint16Array(w * h);
    for (let i = 0; i < a.length; i += 2) {
      for (let j = 0; j < rb.length; j += 2) {
        const ix = Math.floor((a[i]! - rb[j]! - ox) / CELL);
        const iz = Math.floor((a[i + 1]! - rb[j + 1]! - oz) / CELL);
        const idx = iz * w + ix;
        if (votes[idx]! < 65535) votes[idx]!++;
      }
    }
    // Strongest few local peaks for this rotation.
    const peaks: [number, number][] = [];
    for (let iz = 1; iz < h - 1; iz++) {
      for (let ix = 1; ix < w - 1; ix++) {
        const v = votes[iz * w + ix]!;
        if (v < 8) continue;
        if (v < votes[iz * w + ix - 1]! || v < votes[iz * w + ix + 1]! || v < votes[(iz - 1) * w + ix]! || v < votes[(iz + 1) * w + ix]!) continue;
        peaks.push([v, iz * w + ix]);
      }
    }
    peaks.sort((p, r) => r[0] - p[0]);
    // Long straight walls make ridges of near equal votes, so keep many peaks; scoring them is cheap.
    for (const [, idx] of peaks.slice(0, 60)) {
      candidates.push({ angle, dx: ox + ((idx % w) + 0.5) * CELL, dz: oz + (Math.floor(idx / w) + 0.5) * CELL });
    }
  }
  if (!candidates.length) return null;

  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const s = score(base, scan, aAll, bAll, c.angle, c.dx, c.dz).value;
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }

  // Local refinement: shift in 2.5 cm steps, angle in 0.5 degree steps, until nothing improves.
  let { angle, dx, dz } = best;
  let current = bestScore;
  for (const [step, turn] of [[0.1, 0.0087], [0.05, 0.0044], [0.025, 0.0022], [0.0125, 0.0011]] as const) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const [ddx, ddz, da] of [
        [step, 0, 0], [-step, 0, 0], [0, step, 0], [0, -step, 0],
        [0, 0, turn], [0, 0, -turn],
      ] as const) {
        const s = score(base, scan, aAll, bAll, angle + da, dx + ddx, dz + ddz).value;
        if (s > current) {
          current = s;
          angle += da;
          dx += ddx;
          dz += ddz;
          improved = true;
        }
      }
    }
  }
  // Precise final alignment: iterative closest point on wall samples, solved in closed form each round.
  ({ angle, dx, dz } = icp(aAll, bAll, angle, dx, dz));
  const final = score(base, scan, aAll, bAll, angle, dx, dz);
  // Overlapping scans saw the same floor. Scans that only touch along a wall share none.
  if (sharedFloor(base, scan, angle, dx, dz) < 150) return null;
  // Accept only a placement with at least about 6 m of matching wall and almost no conflicts.
  const agreeing = final.agree * (bAll.length / 2);
  if (agreeing < 120 || final.agree < 0.05 || final.conflict > 0.04) return null;
  return { angle, dx, dz, agreement: final.agree, conflict: final.conflict };
}

/** Open floor cells of the scan that land on open floor of the base (10 cm cells). */
export function sharedFloor(base: PlanMap, scan: PlanMap, angle: number, dx: number, dz: number): number {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let n = 0;
  for (let i = 0; i < scan.freeCells.length; i += 2) {
    const x = (scan.freeCells[i]! + 0.5) * CELL;
    const z = (scan.freeCells[i + 1]! + 0.5) * CELL;
    if (base.free.has(key(cellOf(c * x + s * z + dx), cellOf(-s * x + c * z + dz)))) n++;
  }
  return n;
}

/**
 * 2D iterative closest point: pair each moved scan point with the nearest base point within 25 cm,
 * then solve the best rigid motion for those pairs (the 2D Procrustes solution) and repeat.
 */
function icp(a: Float32Array, b: Float32Array, angle: number, dx: number, dz: number): { angle: number; dx: number; dz: number } {
  const G = 0.25;
  const grid = new Map<number, number[]>();
  for (let i = 0; i < a.length; i += 2) {
    const k = Math.floor(a[i]! / G) * 100003 + Math.floor(a[i + 1]! / G);
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(i);
  }
  for (let iter = 0; iter < 20; iter++) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const P: number[] = [];
    const Q: number[] = [];
    for (let j = 0; j < b.length; j += 2) {
      // Original scan point (p) and where the current placement puts it (m).
      const px = b[j]!;
      const pz = b[j + 1]!;
      const mx = c * px + s * pz + dx;
      const mz = -s * px + c * pz + dz;
      const gx = Math.floor(mx / G);
      const gz = Math.floor(mz / G);
      let best = -1;
      let bestD = G * G;
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (const i of grid.get((gx + ox) * 100003 + gz + oz) ?? []) {
            const d = (a[i]! - mx) ** 2 + (a[i + 1]! - mz) ** 2;
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          }
        }
      }
      if (best >= 0) {
        P.push(px, pz);
        Q.push(a[best]!, a[best + 1]!);
      }
    }
    const n = P.length / 2;
    if (n < 30) break;
    let pcx = 0, pcz = 0, qcx = 0, qcz = 0;
    for (let i = 0; i < P.length; i += 2) {
      pcx += P[i]!; pcz += P[i + 1]!; qcx += Q[i]!; qcz += Q[i + 1]!;
    }
    pcx /= n; pcz /= n; qcx /= n; qcz /= n;
    // Best rotation maximises sum of q . R p. With R(t) = [[cos t, sin t], [-sin t, cos t]] that gives
    // t = atan2(sum(px qx + pz qz)... ) in this convention: tan t = sum(pz qx - px qz) / sum(px qx + pz qz).
    let sxx = 0, sxz = 0;
    for (let i = 0; i < P.length; i += 2) {
      const ux = P[i]! - pcx, uz = P[i + 1]! - pcz, vx = Q[i]! - qcx, vz = Q[i + 1]! - qcz;
      sxx += ux * vx + uz * vz;
      sxz += uz * vx - ux * vz;
    }
    const next = Math.atan2(sxz, sxx);
    const nc = Math.cos(next);
    const ns = Math.sin(next);
    const ndx = qcx - (nc * pcx + ns * pcz);
    const ndz = qcz - (-ns * pcx + nc * pcz);
    const moved = Math.abs(next - angle) + Math.hypot(ndx - dx, ndz - dz);
    angle = next;
    dx = ndx;
    dz = ndz;
    if (moved < 1e-4) break;
  }
  return { angle, dx, dz };
}
