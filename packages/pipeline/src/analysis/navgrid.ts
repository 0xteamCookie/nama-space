import { Cell, NavGrid } from '@namma/core';
import { soupBounds, triangleCount, triangleInfo, type TriangleSoup } from './triangles.ts';

export interface NavGridOptions {
  cellSize: number;
  agentRadius: number;
  stepHeight: number;
  headroom: number;
}

export interface NavGridResult {
  grid: NavGrid;
  /** Tallest obstacle sample per cell in metres, used to shade the floor plan. */
  obstacleHeight: Float32Array;
  spawn: { x: number; z: number; yaw: number };
  walkableArea: number;
  footprintArea: number;
}

/** Walkable regions smaller than this (m2) are treated as noise. */
const MIN_REGION_AREA = 0.25;
/** Standing surfaces considered, relative to the main floor (metres). Covers tiers and mezzanine steps. */
const MIN_SURFACE = -1.0;
const MAX_SURFACE = 3.5;
/** Up to this many distinct standing surfaces are tracked per cell (floor, tier, table top...). */
const SLOTS = 6;
/** Surfaces closer than this are the same surface (LiDAR noise). */
const MERGE = 0.08;
/** A region counts as reachable only if it includes cells this close to the main floor. */
const FLOOR_LEVEL = 0.15;

/**
 * Builds the walkability grid for a normalised scan (main floor at y = 0) as a height map, so tiered
 * lecture halls, steps and ramps are walkable, not just a flat floor.
 *
 * 1. Rasterise every triangle densely. Upward facing samples are candidate standing surfaces; each
 *    cell keeps up to six distinct surface heights.
 * 2. A surface is standable if nothing in that cell lies between step height and head height above
 *    it. Each cell stands on its lowest standable surface (the floor, a tier, a stair tread).
 * 3. Close small holes in the standing surface that LiDAR leaves near furniture edges.
 * 4. Neighbouring cells connect only when their heights differ by at most one step. Regions not
 *    connected to the main floor (table tops, window sills, shelves) are discarded.
 * 5. Cliffs (height jumps above one step) count as walls; a distance transform keeps the body radius
 *    away from walls, obstacles and cliffs alike.
 */
export function buildNavGrid(soup: TriangleSoup, opts: NavGridOptions): NavGridResult {
  const cs = opts.cellSize;
  const b = soupBounds(soup);
  const originX = b.min[0] - cs;
  const originZ = b.min[2] - cs;
  const width = Math.ceil((b.max[0] - b.min[0]) / cs) + 3;
  const depth = Math.ceil((b.max[2] - b.min[2]) / cs) + 3;
  const size = width * depth;
  const step = opts.stepHeight;

  // Pass 1: candidate standing surfaces per cell, kept sorted ascending.
  const surf = new Float32Array(size * SLOTS);
  const count = new Uint8Array(size);
  const info = { nx: 0, ny: 0, nz: 0, area: 0 };
  const sample = (fn: (x: number, y: number, z: number, idx: number, up: boolean) => void) => {
    const n = triangleCount(soup);
    const spacing = cs * 0.5;
    for (let t = 0; t < n; t++) {
      const o = t * 9;
      const ax = soup[o]!, ay = soup[o + 1]!, az = soup[o + 2]!;
      const bx = soup[o + 3]!, by = soup[o + 4]!, bz = soup[o + 5]!;
      const cx = soup[o + 6]!, cy = soup[o + 7]!, cz = soup[o + 8]!;
      if (Math.max(ay, by, cy) < MIN_SURFACE - 0.1 || Math.min(ay, by, cy) > MAX_SURFACE + opts.headroom) continue;
      triangleInfo(soup, t, info);
      if (info.area === 0) continue;
      const up = info.ny > 0.7;
      const edge = Math.max(Math.hypot(bx - ax, bz - az, by - ay), Math.hypot(cx - ax, cz - az, cy - ay), Math.hypot(cx - bx, cz - bz, cy - by));
      const k = Math.max(1, Math.ceil(edge / spacing));
      for (let i = 0; i <= k; i++) {
        for (let j = 0; j <= k - i; j++) {
          const u = i / k;
          const v = j / k;
          const x = ax + (bx - ax) * u + (cx - ax) * v;
          const y = ay + (by - ay) * u + (cy - ay) * v;
          const z = az + (bz - az) * u + (cz - az) * v;
          fn(x, y, z, Math.floor((z - originZ) / cs) * width + Math.floor((x - originX) / cs), up);
        }
      }
    }
  };
  sample((_x, y, _z, idx, up) => {
    if (!up || y < MIN_SURFACE || y > MAX_SURFACE) return;
    const base = idx * SLOTS;
    const n = count[idx]!;
    for (let s = 0; s < n; s++) {
      if (Math.abs(surf[base + s]! - y) < MERGE) {
        // Same surface: keep the lower estimate so noise does not lift the floor.
        if (y < surf[base + s]!) surf[base + s] = y;
        return;
      }
    }
    if (n < SLOTS) {
      let s = n;
      while (s > 0 && surf[base + s - 1]! > y) {
        surf[base + s] = surf[base + s - 1]!;
        s--;
      }
      surf[base + s] = y;
      count[idx] = n + 1;
    } else if (y < surf[base + SLOTS - 1]!) {
      let s = SLOTS - 1;
      while (s > 0 && surf[base + s - 1]! > y) {
        surf[base + s] = surf[base + s - 1]!;
        s--;
      }
      surf[base + s] = y;
    }
  });

  // Pass 2: a surface is blocked by anything between step height and head height above it.
  const blockedBits = new Uint8Array(size);
  const anyObstacle = new Uint8Array(size);
  const topAbove = new Float32Array(size * SLOTS);
  sample((_x, y, _z, idx) => {
    const base = idx * SLOTS;
    const n = count[idx]!;
    if (n === 0) {
      if (y > step && y < opts.headroom) anyObstacle[idx] = 1;
      return;
    }
    for (let s = 0; s < n; s++) {
      const rel = y - surf[base + s]!;
      if (rel > step && rel < opts.headroom) {
        blockedBits[idx]! |= 1 << s;
        if (rel > topAbove[base + s]!) topAbove[base + s] = rel;
      }
    }
  });

  const height = new Float32Array(size);
  const stand = new Uint8Array(size);
  const obstacle = new Uint8Array(size);
  const obstacleHeight = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const n = count[i]!;
    let chosen = -1;
    for (let s = 0; s < n; s++) {
      if (!(blockedBits[i]! & (1 << s))) {
        chosen = s;
        break;
      }
    }
    if (chosen >= 0) {
      stand[i] = 1;
      height[i] = surf[i * SLOTS + chosen]!;
    } else if (n > 0 || anyObstacle[i]) {
      obstacle[i] = 1;
      obstacleHeight[i] = n > 0 ? topAbove[i * SLOTS]! + Math.max(0, surf[i * SLOTS]!) : opts.headroom * 0.6;
    }
  }

  // Pass 3: close small holes in the standing surface; filled cells take their neighbours' height.
  const closed = close(stand, width, depth, 2);
  for (let i = 0; i < size; i++) {
    if (!closed[i] || stand[i] || obstacle[i]) continue;
    const x = i % width;
    const z = (i - x) / width;
    let sum = 0;
    let n = 0;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx;
        const zz = z + dz;
        if (xx < 0 || zz < 0 || xx >= width || zz >= depth) continue;
        const j = zz * width + xx;
        if (stand[j]) {
          sum += height[j]!;
          n++;
        }
      }
    }
    if (n) height[i] = sum / n;
  }
  for (let i = 0; i < size; i++) if (closed[i] && !obstacle[i]) stand[i] = 1;

  // Pass 4: keep only standing regions connected to the main floor through step sized moves.
  const reach = new Uint8Array(size);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < size; i++) {
    if (stand[i] && Math.abs(height[i]!) <= FLOOR_LEVEL) {
      reach[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++]!;
    const x = i % width;
    for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= size || reach[j] || !stand[j]) continue;
      if (Math.abs(height[j]! - height[i]!) > step) continue;
      reach[j] = 1;
      queue[tail++] = j;
    }
  }
  for (let i = 0; i < size; i++) {
    if (stand[i] && !reach[i]) {
      // A raised surface nobody can step onto (table top, sill): it is furniture.
      stand[i] = 0;
      obstacle[i] = 1;
      obstacleHeight[i] = Math.max(obstacleHeight[i]!, height[i]!);
    }
  }

  // Pass 5: walls, obstacles, the edge of the scan and cliffs all keep the body radius away.
  const blocked = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    if (!stand[i]) {
      blocked[i] = 1;
      continue;
    }
    const x = i % width;
    for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j >= 0 && j < size && stand[j] && Math.abs(height[j]! - height[i]!) > step) blocked[i] = 1;
    }
  }
  const dist = distanceTransform(blocked, width, depth); // in cells
  const radiusCells = opts.agentRadius / cs;

  const grid = new NavGrid(cs, originX, originZ, width, depth);
  grid.heights = height;
  grid.maxStep = step;
  for (let i = 0; i < size; i++) {
    if (obstacle[i]) grid.cells[i] = Cell.Obstacle;
    else if (!stand[i]) grid.cells[i] = Cell.Empty;
    else grid.cells[i] = dist[i]! >= radiusCells ? Cell.Walkable : Cell.Clearance;
  }

  const { label, sizes } = labelComponents(grid);
  const minCells = MIN_REGION_AREA / (cs * cs);
  for (let i = 0; i < size; i++) {
    if (grid.cells[i] === Cell.Walkable && sizes[label[i]!]! < minCells) grid.cells[i] = Cell.Clearance;
  }

  // Spawn at the most open walkable spot on the main floor, facing the longest clear view.
  let best = -1;
  let bestIdx = -1;
  for (let i = 0; i < size; i++) {
    if (grid.cells[i] === Cell.Walkable && Math.abs(height[i]!) <= FLOOR_LEVEL && dist[i]! > best) {
      best = dist[i]!;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) {
    throw new Error(
      'buildNavGrid: no walkable floor found. Check that the scan includes the floor and that agentRadius is not larger than the room.',
    );
  }
  const sx = bestIdx % width;
  const sz = Math.floor(bestIdx / width);
  const [spawnX, spawnZ] = grid.cellToWorld(sx, sz);
  const yaw = longestView(grid, sx, sz);

  let walkable = 0;
  let footprint = 0;
  for (const c of grid.cells) {
    if (c === Cell.Walkable) walkable++;
    if (c !== Cell.Empty) footprint++;
  }

  return {
    grid,
    obstacleHeight,
    spawn: { x: spawnX, z: spawnZ, yaw },
    walkableArea: walkable * cs * cs,
    footprintArea: footprint * cs * cs,
  };
}

/** Morphological closing (dilate then erode) with a square kernel of the given radius. */
export function close(mask: Uint8Array, w: number, d: number, r: number): Uint8Array {
  return morph(morph(mask, w, d, r, 'dilate'), w, d, r, 'erode');
}

function morph(mask: Uint8Array, w: number, d: number, r: number, op: 'dilate' | 'erode'): Uint8Array {
  const out = new Uint8Array(mask.length);
  const want = op === 'dilate' ? 1 : 0;
  for (let z = 0; z < d; z++) {
    for (let x = 0; x < w; x++) {
      let hit = false;
      for (let dz = -r; dz <= r && !hit; dz++) {
        for (let dx = -r; dx <= r && !hit; dx++) {
          const xx = x + dx;
          const zz = z + dz;
          const v = xx < 0 || zz < 0 || xx >= w || zz >= d ? 0 : mask[zz * w + xx]!;
          if (v === want) hit = true;
        }
      }
      out[z * w + x] = op === 'dilate' ? (hit ? 1 : 0) : hit ? 0 : 1;
    }
  }
  return out;
}

/**
 * Two pass chamfer (3-4) distance transform: distance in cells from each cell to the nearest
 * blocked cell. Within about 8% of true Euclidean distance, which is plenty at 10 cm cells.
 */
export function distanceTransform(blocked: Uint8Array, w: number, d: number): Float32Array {
  const INF = 1e9;
  const dist = new Float32Array(w * d);
  for (let i = 0; i < dist.length; i++) dist[i] = blocked[i] ? 0 : INF;
  const at = (x: number, z: number) => (x < 0 || z < 0 || x >= w || z >= d ? 0 : dist[z * w + x]!);
  for (let z = 0; z < d; z++) {
    for (let x = 0; x < w; x++) {
      const i = z * w + x;
      if (dist[i] === 0) continue;
      dist[i] = Math.min(dist[i]!, at(x - 1, z) + 3, at(x, z - 1) + 3, at(x - 1, z - 1) + 4, at(x + 1, z - 1) + 4);
    }
  }
  for (let z = d - 1; z >= 0; z--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = z * w + x;
      if (dist[i] === 0) continue;
      dist[i] = Math.min(dist[i]!, at(x + 1, z) + 3, at(x, z + 1) + 3, at(x + 1, z + 1) + 4, at(x - 1, z + 1) + 4);
    }
  }
  for (let i = 0; i < dist.length; i++) dist[i] = dist[i]! / 3;
  return dist;
}

/** 4-connected labelling of walkable cells. Non walkable cells keep label -1. */
export function labelComponents(grid: NavGrid): { label: Int32Array; sizes: number[] } {
  const { width: w, depth: d, cells } = grid;
  const label = new Int32Array(w * d).fill(-1);
  const queue = new Int32Array(w * d);
  const sizes: number[] = [];
  let next = 0;
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] !== Cell.Walkable || label[start] !== -1) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    label[start] = next;
    while (head < tail) {
      const i = queue[head++]!;
      const x = i % w;
      const z = (i - x) / w;
      const neighbours = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, z > 0 ? i - w : -1, z < d - 1 ? i + w : -1];
      for (const j of neighbours) {
        if (j >= 0 && cells[j] === Cell.Walkable && label[j] === -1 && grid.canStep(i, j)) {
          label[j] = next;
          queue[tail++] = j;
        }
      }
    }
    sizes.push(tail);
    next++;
  }
  return { label, sizes };
}

/**
 * Heading (viewer yaw, 0 looks down -Z, positive turns left) of the longest straight line of
 * floor visible from a cell. Starting a walkthrough looking into the room rather than at a wall.
 */
function longestView(grid: NavGrid, sx: number, sz: number): number {
  let bestYaw = 0;
  let bestLen = -1;
  const rays = 64;
  for (let r = 0; r < rays; r++) {
    const a = (r / rays) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let len = 0;
    for (let s = 0.5; ; s += 0.5) {
      const c = grid.get(Math.floor(sx + 0.5 + dx * s), Math.floor(sz + 0.5 + dz * s));
      if (c === Cell.Empty || c === Cell.Obstacle) break;
      len = s;
    }
    if (len > bestLen) {
      bestLen = len;
      bestYaw = Math.atan2(-dx, -dz);
    }
  }
  return bestYaw;
}
