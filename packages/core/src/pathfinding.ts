import { Cell, type NavGrid } from './nav-grid.ts';

export type Point2 = [number, number];

/** Extra cost for routing through cells close to obstacles, so routes keep to the middle of aisles and doorways. */
const CLEARANCE_COST = 4;
const SQRT2 = Math.SQRT2;

function passable(c: number): boolean {
  return c === Cell.Walkable || c === Cell.Clearance;
}

/**
 * Closest cell a route can use (walkable preferred, then clearance) to a world point.
 * Destinations are often placed on furniture or beside walls, so endpoints are snapped.
 */
export function nearestPassable(grid: NavGrid, x: number, z: number, maxRadiusCells = 40): [number, number] | null {
  const walkable = grid.nearestWalkable(x, z, Math.min(maxRadiusCells, 12));
  if (walkable) return walkable;
  const [cx, cz] = grid.worldToCell(x, z);
  for (let r = 0; r <= maxRadiusCells; r++) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (!passable(grid.get(cx + dx, cz + dz))) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = [cx + dx, cz + dz];
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * A* over the walkability grid with 8 way moves (no corner cutting), then string pulled with
 * line of sight checks into a short list of world space waypoints. Returns null if unreachable.
 */
export function findPath(grid: NavGrid, from: Point2, to: Point2): Point2[] | null {
  const start = nearestPassable(grid, from[0], from[1]);
  const goal = nearestPassable(grid, to[0], to[1]);
  if (!start || !goal) return null;
  const w = grid.width;
  const n = w * grid.depth;
  const s = start[1] * w + start[0];
  const g = goal[1] * w + goal[0];

  const gScore = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heap = new MinHeap(n);
  const gx = goal[0];
  const gz = goal[1];
  const h = (i: number) => {
    const dx = Math.abs((i % w) - gx);
    const dz = Math.abs(Math.floor(i / w) - gz);
    return Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz);
  };

  gScore[s] = 0;
  heap.push(s, h(s));
  while (heap.size) {
    const cur = heap.pop();
    if (cur === g) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const x = cur % w;
    const z = (cur - x) / w;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx;
        const nz = z + dz;
        const c = grid.get(nx, nz);
        if (!passable(c)) continue;
        // No squeezing diagonally between two blocked cells.
        if (dx && dz && (!passable(grid.get(x + dx, z)) || !passable(grid.get(x, z + dz)))) continue;
        const ni = nz * w + nx;
        if (closed[ni]) continue;
        // Tiers and steps: only moves within one step of height are walkable.
        if (!grid.canStep(cur, ni)) continue;
        const step = (dx && dz ? SQRT2 : 1) * (c === Cell.Clearance ? CLEARANCE_COST : 1);
        const tentative = gScore[cur]! + step;
        if (tentative < gScore[ni]!) {
          gScore[ni] = tentative;
          came[ni] = cur;
          heap.push(ni, tentative + h(ni));
        }
      }
    }
  }
  if (s !== g && came[g] === -1) return null;

  const cells: number[] = [];
  for (let i = g; i !== -1; i = came[i]!) {
    cells.push(i);
    if (i === s) break;
  }
  cells.reverse();

  // String pulling: keep a waypoint only when the straight line to the next one would leave open floor.
  const pts = cells.map((i) => grid.cellToWorld(i % w, Math.floor(i / w)));
  const out: Point2[] = [pts[0]!];
  let anchor = 0;
  for (let i = 2; i < pts.length; i++) {
    if (!lineOfSight(grid, pts[anchor]!, pts[i]!)) {
      anchor = i - 1;
      out.push(pts[anchor]!);
    }
  }
  if (pts.length > 1) out.push(pts[pts.length - 1]!);
  return out;
}

/** True if the segment stays on walkable cells (sampled every quarter cell). Clearance cells break sight so smoothed routes do not hug walls. */
export function lineOfSight(grid: NavGrid, a: Point2, b: Point2): boolean {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.max(1, Math.ceil(len / (grid.cellSize * 0.25)));
  let prev = -1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [cx, cz] = grid.worldToCell(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
    const c = grid.get(cx, cz);
    if (c !== Cell.Walkable && !(c === Cell.Clearance && (i === 0 || i === steps))) return false;
    const idx = grid.index(cx, cz);
    if (prev >= 0 && idx !== prev && !grid.canStep(prev, idx)) return false;
    prev = idx;
  }
  return true;
}

export function pathLength(path: Point2[]): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
  return d;
}

class MinHeap {
  private ids: Int32Array;
  private keys: Float32Array;
  size = 0;

  constructor(capacity: number) {
    this.ids = new Int32Array(capacity * 2 + 16);
    this.keys = new Float32Array(capacity * 2 + 16);
  }

  push(id: number, key: number): void {
    if (this.size === this.ids.length) this.grow();
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p]! <= key) break;
      this.ids[i] = this.ids[p]!;
      this.keys[i] = this.keys[p]!;
      i = p;
    }
    this.ids[i] = id;
    this.keys[i] = key;
  }

  pop(): number {
    const top = this.ids[0]!;
    const lastId = this.ids[--this.size]!;
    const lastKey = this.keys[this.size]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && this.keys[c + 1]! < this.keys[c]!) c++;
      if (this.keys[c]! >= lastKey) break;
      this.ids[i] = this.ids[c]!;
      this.keys[i] = this.keys[c]!;
      i = c;
    }
    this.ids[i] = lastId;
    this.keys[i] = lastKey;
    return top;
  }

  private grow() {
    const ids = new Int32Array(this.ids.length * 2);
    const keys = new Float32Array(this.keys.length * 2);
    ids.set(this.ids);
    keys.set(this.keys);
    this.ids = ids;
    this.keys = keys;
  }
}
