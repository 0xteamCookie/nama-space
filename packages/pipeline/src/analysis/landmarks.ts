import { Cell, nearestPassable, type NavGrid, type Zone } from '@namma/core';

export interface Landmark {
  name: string;
  category: 'Doorway' | 'Open end' | 'Stairs';
  description: string;
  position: [number, number];
  /** For doors: the names of the two rooms it connects. */
  between?: [string, string];
}

/**
 * Finds the places people ask for in any building, with no manual tagging:
 *
 * - Doors: wherever two detected rooms meet, the middle of their shared edge.
 * - Open ends: where walkable floor runs off the captured area into unscanned space (a corridor that
 *   continues, an open entrance). Holes inside the scan are not counted; only floor edges at least
 *   2 m long that open onto the outside of the capture, and only the two longest.
 * - Stairs: connected step edges that climb at least 45 cm through three or more distinct levels,
 *   which separates real flights and tiers from bumpy LiDAR floor.
 */
export function findLandmarks(grid: NavGrid, zones: Zone[]): Landmark[] {
  const out: Landmark[] = [];
  const { width: w, depth: d, cells } = grid;
  const n = w * d;
  const floor = (i: number) => cells[i] === Cell.Walkable || cells[i] === Cell.Clearance;
  const neighbours4 = (i: number) => {
    const x = i % w;
    return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w < 0 ? -1 : i - w, i + w >= n ? -1 : i + w];
  };
  const cellPos = (i: number) => grid.cellToWorld(i % w, Math.floor(i / w));
  const snap = (x: number, z: number): [number, number] => {
    const c = nearestPassable(grid, x, z, 10);
    return c ? grid.cellToWorld(c[0], c[1]) : [x, z];
  };

  // Doors between rooms.
  if (grid.zones && zones.length > 1) {
    const zl = grid.zones;
    const edges = new Map<string, number[]>();
    for (let i = 0; i < n; i++) {
      const a = zl[i]!;
      if (!a || !floor(i)) continue;
      for (const j of neighbours4(i)) {
        if (j < 0) continue;
        const b = zl[j]!;
        if (b && b !== a && floor(j) && grid.canStep(i, j)) {
          const key = a < b ? `${a}-${b}` : `${b}-${a}`;
          let list = edges.get(key);
          if (!list) edges.set(key, (list = []));
          list.push(i);
        }
      }
    }
    for (const [key, list] of edges) {
      const [a, b] = key.split('-').map(Number) as [number, number];
      const found = cluster(list, w, 2).filter((c) => c.length >= 4);
      found.sort((p, q) => q.length - p.length);
      // Gaps between seat rows or furniture along one boundary are one way through, not several doors:
      // keep the largest gap and drop any smaller one within 2.5 m of a kept one.
      const kept: { c: number[]; at: [number, number] }[] = [];
      for (const c of found) {
        const at = centroid(c, cellPos);
        if (!kept.some((k) => Math.hypot(k.at[0] - at[0], k.at[1] - at[1]) < 2.5)) kept.push({ c, at });
      }
      const clusters = kept.map((k) => k.c);
      clusters.forEach((c, k) => {
        const [x, z] = centroid(c, cellPos);
        const za = zones[a - 1]!;
        const zb = zones[b - 1]!;
        out.push({
          name: `Door between ${za.name} and ${zb.name}${clusters.length > 1 ? ` ${k + 1}` : ''}`,
          category: 'Doorway',
          description: `Connects ${za.name} and ${zb.name}.`,
          position: snap(x, z),
          between: [za.name, zb.name],
        });
      });
    }
  }

  // Ways out: empty cells reachable from the border of the grid are "outside the capture".
  const outside = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const seed = (i: number) => {
    if (!outside[i] && cells[i] === Cell.Empty) {
      outside[i] = 1;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((d - 1) * w + x);
  }
  for (let z = 0; z < d; z++) {
    seed(z * w);
    seed(z * w + w - 1);
  }
  while (head < tail) {
    const i = queue[head++]!;
    for (const j of neighbours4(i)) if (j >= 0) seed(j);
  }
  // Open edge: floor that directly borders the outside (no wall in between). The walkable band sits a
  // body radius further in, so walkable cells within 3 cells of an open edge form the rim.
  // Connected floor regions, so a sliver of floor bleeding past a wall does not count as an opening.
  const comp = new Int32Array(n).fill(-1);
  let nComp = 0;
  for (let s0 = 0; s0 < n; s0++) {
    if (!floor(s0) || comp[s0] !== -1) continue;
    head = 0;
    tail = 0;
    queue[tail++] = s0;
    comp[s0] = nComp;
    while (head < tail) {
      const i = queue[head++]!;
      for (const j of neighbours4(i)) {
        if (j >= 0 && floor(j) && comp[j] === -1 && grid.canStep(i, j)) {
          comp[j] = nComp;
          queue[tail++] = j;
        }
      }
    }
    nComp++;
  }
  const edge = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!floor(i)) continue;
    for (const j of neighbours4(i)) if (j >= 0 && outside[j]) edge[i] = 1;
  }
  const rim: number[] = [];
  for (let i = 0; i < n; i++) {
    if (cells[i] !== Cell.Walkable) continue;
    const x = i % w;
    const z = Math.floor(i / w);
    let touches = false;
    for (let dz = -3; dz <= 3 && !touches; dz++) {
      for (let dx = -3; dx <= 3 && !touches; dx++) {
        const xx = x + dx;
        const zz = z + dz;
        if (xx >= 0 && zz >= 0 && xx < w && zz < d && edge[zz * w + xx] && comp[zz * w + xx] === comp[i]) touches = true;
      }
    }
    if (touches) rim.push(i);
  }
  const openings = cluster(rim, w, 2).filter((c) => c.length >= 20);
  openings.sort((p, q) => q.length - p.length);
  const centre = zonesCentre(zones);
  const usedDirs = new Map<string, number>();
  for (const c of openings.slice(0, 2)) {
    const [x, z] = centroid(c, cellPos);
    const dir = compass(x - centre[0], z - centre[1]);
    const k = (usedDirs.get(dir) ?? 0) + 1;
    usedDirs.set(dir, k);
    const zone = grid.zones ? zones[grid.zoneAt(x, z) ] : undefined;
    out.push({
      name: `Open end, ${dir}${k > 1 ? ` ${k}` : ''}`,
      category: 'Open end',
      description: `Floor continues beyond the captured area${zone ? ` from ${zone.name}` : ''}.`,
      position: snap(x, z),
    });
  }

  // Stairs: step edges grouped together, climbing at least 30 cm in total.
  if (grid.heights) {
    const h = grid.heights;
    const stepEdges: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!floor(i)) continue;
      for (const j of neighbours4(i)) {
        if (j < 0 || !floor(j)) continue;
        const dh = Math.abs(h[j]! - h[i]!);
        if (dh >= 0.08 && dh <= grid.maxStep) {
          stepEdges.push(i);
          break;
        }
      }
    }
    for (const c of cluster(stepEdges, w, 3)) {
      let lo = Infinity;
      let hi = -Infinity;
      let loCell = c[0]!;
      for (const i of c) {
        if (h[i]! < lo) {
          lo = h[i]!;
          loCell = i;
        }
        hi = Math.max(hi, h[i]!);
      }
      if (hi - lo < 0.45 || c.length < 15) continue;
      // Count distinct levels (10 cm bands, each with a few cells): real stairs have several.
      const bands = new Map<number, number>();
      for (const i of c) bands.set(Math.round(h[i]! / 0.1), (bands.get(Math.round(h[i]! / 0.1)) ?? 0) + 1);
      if ([...bands.values()].filter((v) => v >= 3).length < 3) continue;
      const [x, z] = cellPos(loCell);
      const zone = grid.zones ? zones[grid.zoneAt(x, z)] : undefined;
      out.push({
        name: `Stairs${zone ? ` in ${zone.name}` : ''}, up ${(hi - lo).toFixed(1)} m`,
        category: 'Stairs',
        description: `About ${Math.round((hi - lo) / 0.17)} steps.`,
        position: snap(x, z),
      });
    }
  }

  // Never two landmarks on top of each other.
  const kept: Landmark[] = [];
  for (const l of out) {
    if (kept.some((k) => Math.hypot(k.position[0] - l.position[0], k.position[1] - l.position[1]) < 0.8)) continue;
    kept.push(l);
  }
  return kept;
}

/** Groups cell indices whose cells are within `gap` cells of each other. */
function cluster(list: number[], w: number, gap: number): number[][] {
  const set = new Set(list);
  const seen = new Set<number>();
  const groups: number[][] = [];
  for (const start of list) {
    if (seen.has(start)) continue;
    const group: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const i = stack.pop()!;
      group.push(i);
      const x = i % w;
      const z = Math.floor(i / w);
      for (let dz = -gap; dz <= gap; dz++) {
        for (let dx = -gap; dx <= gap; dx++) {
          const j = (z + dz) * w + (x + dx);
          if (x + dx < 0 || x + dx >= w) continue;
          if (set.has(j) && !seen.has(j)) {
            seen.add(j);
            stack.push(j);
          }
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

function centroid(cells: number[], pos: (i: number) => [number, number]): [number, number] {
  let x = 0;
  let z = 0;
  for (const i of cells) {
    const [a, b] = pos(i);
    x += a;
    z += b;
  }
  return [x / cells.length, z / cells.length];
}

function zonesCentre(zones: Zone[]): [number, number] {
  if (!zones.length) return [0, 0];
  let x = 0;
  let z = 0;
  let a = 0;
  for (const zn of zones) {
    x += zn.position[0] * zn.area;
    z += zn.position[1] * zn.area;
    a += zn.area;
  }
  return [x / a, z / a];
}

const DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];

/** Compass direction on the plan, with north up (-Z) as on the minimap. */
function compass(dx: number, dz: number): string {
  return DIRS[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8]!;
}
