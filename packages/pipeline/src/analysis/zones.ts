import { Cell, type NavGrid, type Zone } from '@namma/core';
import { distanceTransform } from './navgrid.ts';
import { slug } from '../config.ts';

export interface ZoneOptions {
  /** Floor further than this from any wall is "room interior". Doorways and narrow gaps fall below it, so they split rooms. */
  coreClearance: number;
  /** Zones smaller than this (m²) are merged into their neighbour. */
  minArea: number;
  /** Two zones joined by an opening wider than this (m) are one room with an archway, not two rooms with a door. */
  maxDoorWidth: number;
}

export const DEFAULT_ZONE_OPTIONS: ZoneOptions = { coreClearance: 0.55, minArea: 4, maxDoorWidth: 2.4 };

export interface ZoneResult {
  /** Zone index + 1 per grid cell, 0 where there is no floor. */
  labels: Uint8Array;
  zones: Omit<Zone, 'name' | 'id' | 'description' | 'photo'>[];
}

const floorCell = (c: number) => c === Cell.Walkable || c === Cell.Clearance;

/**
 * Splits the walkable floor into rooms and corridors, with no manual input.
 *
 * 1. Distance transform of the floor: how far each floor cell is from the nearest wall or obstacle.
 * 2. Room cores: connected regions where that distance exceeds the core clearance. A doorway is about
 *    0.9 m wide, so its centre is under 0.55 m from a wall and the core of each room stays separate.
 * 3. Grow each core back over the rest of the floor by walking distance (multi source BFS), so every
 *    floor cell belongs to the room you would walk into first.
 * 4. Merge slivers under the minimum area, and merge zones joined by an opening wider than a door.
 * 5. Classify by shape: long and narrow is a corridor, otherwise a room.
 */
export function detectZones(grid: NavGrid, opts: ZoneOptions = DEFAULT_ZONE_OPTIONS): ZoneResult {
  const { width: w, depth: d, cells, cellSize: cs } = grid;
  const n = w * d;
  const blocked = new Uint8Array(n);
  for (let i = 0; i < n; i++) blocked[i] = floorCell(cells[i]!) ? 0 : 1;
  const dist = distanceTransform(blocked, w, d);
  const coreCells = opts.coreClearance / cs;

  // 2. Label cores (8 connected).
  const label = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let zones = 0;
  const minCore = 1 / (cs * cs); // 1 m²
  for (let s = 0; s < n; s++) {
    if (label[s] !== -1 || blocked[s] || dist[s]! < coreCells) continue;
    const members: number[] = [];
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    label[s] = zones;
    while (head < tail) {
      const i = queue[head++]!;
      members.push(i);
      forNeighbours(i, w, d, (j) => {
        if (label[j] === -1 && !blocked[j] && dist[j]! >= coreCells) {
          label[j] = zones;
          queue[tail++] = j;
        }
      });
    }
    if (members.length < minCore) for (const i of members) label[i] = -1;
    else zones++;
  }

  // 3. Grow cores over the remaining floor by walking distance.
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n; i++) if (label[i]! >= 0) queue[tail++] = i;
  while (head < tail) {
    const i = queue[head++]!;
    forNeighbours(i, w, d, (j) => {
      if (label[j] === -1 && !blocked[j]) {
        label[j] = label[i]!;
        queue[tail++] = j;
      }
    });
  }
  // Floor not reachable from any core: a small room with no open interior becomes its own zone,
  // while scraps (floor seen through a doorway, bits between furniture) are left without a zone.
  const minCells = opts.minArea / (cs * cs);
  const hasCores = zones > 0;
  for (let s = 0; s < n; s++) {
    if (label[s] !== -1 || blocked[s]) continue;
    head = 0;
    tail = 0;
    queue[tail++] = s;
    label[s] = zones;
    while (head < tail) {
      const i = queue[head++]!;
      forNeighbours(i, w, d, (j) => {
        if (label[j] === -1 && !blocked[j]) {
          label[j] = zones;
          queue[tail++] = j;
        }
      });
    }
    if (hasCores && tail < minCells) for (let k = 0; k < tail; k++) label[queue[k]!] = -2;
    else zones++;
  }
  // A space with no open floor at all (a cluttered small room) is still one zone.
  if (!hasCores) {
    let biggest = -1;
    const sizes = new Map<number, number>();
    for (let i = 0; i < n; i++) if (label[i]! >= 0) sizes.set(label[i]!, (sizes.get(label[i]!) ?? 0) + 1);
    for (const [k, v] of sizes) if (biggest < 0 || v > sizes.get(biggest)!) biggest = k;
    for (let i = 0; i < n; i++) if (label[i]! >= 0) label[i] = biggest;
  }
  for (let i = 0; i < n; i++) if (label[i] === -2) label[i] = -1;

  // 4. Merge slivers and archways until stable.
  const maxDoorCells = opts.maxDoorWidth / cs;
  for (let pass = 0; pass < 50; pass++) {
    const size = new Map<number, number>();
    const border = new Map<string, number>();
    for (let i = 0; i < n; i++) {
      const a = label[i]!;
      if (a < 0) continue;
      size.set(a, (size.get(a) ?? 0) + 1);
      // Count each boundary cell once per neighbouring zone (4 connected).
      const x = i % w;
      const seen = new Set<number>();
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n) continue;
        const b = label[j]!;
        if (b >= 0 && b !== a && !seen.has(b)) {
          seen.add(b);
          const key = `${a},${b}`;
          border.set(key, (border.get(key) ?? 0) + 1);
        }
      }
    }
    let merge: [number, number] | null = null;
    // Smallest sliver first: fold it into the neighbour it shares the longest border with.
    const smalls = [...size.entries()].filter(([, s]) => s < minCells).sort((a, b) => a[1] - b[1]);
    for (const [zone] of smalls) {
      let best = -1;
      let bestLen = 0;
      for (const [key, len] of border) {
        const [a, b] = key.split(',').map(Number) as [number, number];
        if (a === zone && len > bestLen) {
          bestLen = len;
          best = b;
        }
      }
      if (best >= 0) {
        merge = [zone, best];
        break;
      }
    }
    if (!merge) {
      for (const [key, len] of border) {
        if (len > maxDoorCells) {
          const [a, b] = key.split(',').map(Number) as [number, number];
          merge = [a, b];
          break;
        }
      }
    }
    if (!merge) break;
    const [from, to] = merge;
    for (let i = 0; i < n; i++) if (label[i] === from) label[i] = to;
  }

  // 5. Compact indices, measure and classify.
  const remap = new Map<number, number>();
  const out = new Uint8Array(n);
  const stats: { cells: number; best: number; bestD: number; lo: number; hi: number; heights: number[] }[] = [];
  for (let i = 0; i < n; i++) {
    const a = label[i]!;
    if (a < 0) continue;
    let k = remap.get(a);
    if (k === undefined) {
      if (remap.size >= 254) continue;
      k = remap.size;
      remap.set(a, k);
      stats.push({ cells: 0, best: i, bestD: -1, lo: Infinity, hi: -Infinity, heights: [] });
    }
    out[i] = k + 1;
    const st = stats[k]!;
    st.cells++;
    if (grid.heights) {
      st.lo = Math.min(st.lo, grid.heights[i]!);
      st.hi = Math.max(st.hi, grid.heights[i]!);
      st.heights.push(grid.heights[i]!);
    }
    // Label position: the most open walkable cell, so the name tag sits in the middle and routes can reach it.
    const score = dist[i]! + (cells[i] === Cell.Walkable ? 1000 : 0);
    if (score > st.bestD) {
      st.bestD = score;
      st.best = i;
    }
  }

  return {
    labels: out,
    zones: stats.map((st) => {
      const area = st.cells * cs * cs;
      const halfWidth = (st.bestD % 1000) * cs;
      const elongation = area / Math.max(0.01, (2 * halfWidth) ** 2);
      const [x, z] = grid.cellToWorld(st.best % w, Math.floor(st.best / w));
      // Room type from geometry. Tiered seating raises a large share of the floor, unlike a single
      // heap of debris or a platform: at least a quarter of the floor 30 cm or more above the room's
      // low level, with the middle 80% of heights spanning 40 cm or more.
      const hs = st.heights.sort((p, q) => p - q);
      const pct = (f: number) => hs[Math.min(hs.length - 1, Math.floor(f * hs.length))] ?? 0;
      const base = pct(0.05);
      const raised = hs.filter((v) => v > base + 0.3).length / Math.max(1, hs.length);
      const tiered = hs.length > 0 && raised >= 0.25 && pct(0.9) - pct(0.1) >= 0.4;
      const category = tiered ? 'Lecture hall' : elongation > 2.5 ? 'Corridor' : area > 80 ? 'Hall' : 'Room';
      return {
        category,
        area: Math.round(area * 10) / 10,
        position: [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000] as [number, number],
      };
    }),
  };
}

/**
 * Names zones: a configured name wins for the zone containing its point; the rest are called
 * "Room" or "Corridor", numbered by size when there are several.
 */
export function nameZones(
  grid: NavGrid,
  zones: Omit<Zone, 'name' | 'id' | 'description' | 'photo'>[],
  named: { name: string; category?: string; at: [number, number] }[],
): Zone[] {
  const names = new Map<number, { name: string; category?: string }>();
  for (const z of named) {
    const k = grid.zoneAt(z.at[0], z.at[1], 10);
    if (k >= 0) names.set(k, z);
  }
  const counts = new Map<string, number>();
  for (const [k, z] of zones.entries()) if (!names.has(k)) counts.set(z.category, (counts.get(z.category) ?? 0) + 1);
  const order = [...zones.keys()].sort((a, b) => zones[b]!.area - zones[a]!.area);
  const seq = new Map<string, number>();
  const result: Zone[] = new Array(zones.length);
  const used = new Set<string>();
  for (const k of order) {
    const z = zones[k]!;
    const given = names.get(k);
    let name: string;
    let category = given?.category ?? z.category;
    if (given) name = given.name;
    else {
      const i = (seq.get(z.category) ?? 0) + 1;
      seq.set(z.category, i);
      name = (counts.get(z.category) ?? 0) > 1 ? `${z.category} ${i}` : z.category;
      category = z.category;
    }
    let id = `zone-${slug(name)}`;
    for (let j = 2; used.has(id); j++) id = `zone-${slug(name)}-${j}`;
    used.add(id);
    result[k] = { id, name, category, area: z.area, position: z.position, description: '', photo: '' };
  }
  return result;
}

function forNeighbours(i: number, w: number, d: number, fn: (j: number) => void): void {
  const x = i % w;
  const z = (i - x) / w;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = x + dx;
      const nz = z + dz;
      if (nx >= 0 && nz >= 0 && nx < w && nz < d) fn(nz * w + nx);
    }
  }
}
