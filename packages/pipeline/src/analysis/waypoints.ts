import { Cell, type NavGrid } from '@namma/core';

export interface AutoWaypoints {
  /** One extreme end of the walkable floor: an entrance, corridor end or far corner. Tours start here. */
  start: [number, number];
  points: { name: string; category: string; description: string; position: [number, number] }[];
}

const MIN_SPACING = 3; // metres of walking between waypoints

/**
 * Places waypoints automatically when a capture has no named places, so every space gets search,
 * routing and a guided tour without manual setup.
 *
 * Farthest point sampling on walking distance: the first point is the floor cell farthest (by
 * walking) from the most open spot, which lands at a corridor end or far corner. Each next point is
 * the cell farthest from all points chosen so far. The result spreads evenly along the walkable
 * floor and naturally follows corridors instead of cutting through walls.
 */
export function autoWaypoints(grid: NavGrid, from: [number, number], walkableArea: number): AutoWaypoints | null {
  const seed = grid.nearestWalkable(from[0], from[1], 20);
  if (!seed) return null;
  const count = Math.max(3, Math.min(7, Math.round(walkableArea / 15)));
  const minSteps = MIN_SPACING / grid.cellSize;

  const fromSeed = walkDistance(grid, [grid.index(seed[0], seed[1])]);
  const first = argMax(fromSeed);
  if (first < 0) return null;
  const chosen = [first];
  const nearest = walkDistance(grid, [first]);
  while (chosen.length < count) {
    const next = argMax(nearest);
    if (next < 0 || nearest[next]! < minSteps) break;
    chosen.push(next);
    const d = walkDistance(grid, [next]);
    for (let i = 0; i < nearest.length; i++) if (d[i]! < nearest[i]!) nearest[i] = d[i]!;
  }

  const pts = chosen.map((i) => grid.cellToWorld(i % grid.width, Math.floor(i / grid.width)));
  const names = compassNames(pts);
  return {
    start: pts[0]!,
    points: pts.map((p, k) => ({ name: names[k]!, category: 'Waypoint', description: 'Placed automatically by the pipeline.', position: p })),
  };
}

/** Breadth first walking distance (in cells, 8 way) over walkable cells. Unreachable cells are Infinity. */
function walkDistance(grid: NavGrid, sources: number[]): Float32Array {
  const { width: w, depth: d, cells } = grid;
  const dist = new Float32Array(w * d).fill(Infinity);
  const queue = new Int32Array(w * d);
  let head = 0;
  let tail = 0;
  for (const s of sources) {
    dist[s] = 0;
    queue[tail++] = s;
  }
  while (head < tail) {
    const i = queue[head++]!;
    const x = i % w;
    const z = (i - x) / w;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= d) continue;
        const j = nz * w + nx;
        if (cells[j] !== Cell.Walkable || dist[j] !== Infinity || !grid.canStep(i, j)) continue;
        dist[j] = dist[i]! + 1;
        queue[tail++] = j;
      }
    }
  }
  return dist;
}

function argMax(a: Float32Array): number {
  let best = -1;
  let bestV = -1;
  for (let i = 0; i < a.length; i++) {
    const v = a[i]!;
    if (v !== Infinity && v > bestV) {
      bestV = v;
      best = i;
    }
  }
  return best;
}

const COMPASS = ['East', 'South-east', 'South', 'South-west', 'West', 'North-west', 'North', 'North-east'];

/** Names like "North end", "West side" or "Middle" relative to the centre of the points (north is -Z, up on the minimap). */
function compassNames(pts: [number, number][]): string[] {
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const reach = Math.max(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cz)), 1e-6);
  const used = new Map<string, number>();
  return pts.map(([x, z]) => {
    const r = Math.hypot(x - cx, z - cz);
    let name: string;
    if (r < reach * 0.3) name = 'Middle';
    else {
      // Screen angle with +X east and +Z south, in 45 degree sectors.
      const sector = (Math.round(Math.atan2(z - cz, x - cx) / (Math.PI / 4)) + 8) % 8;
      const dir = COMPASS[sector]!;
      name = dir.includes('-') ? `${dir} corner` : r > reach * 0.75 ? `${dir} end` : `${dir} side`;
    }
    const n = (used.get(name) ?? 0) + 1;
    used.set(name, n);
    return n > 1 ? `${name} ${n}` : name;
  });
}
