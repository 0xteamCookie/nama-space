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

/** Floor samples within this distance of y = 0 count as floor. Absorbs LiDAR noise. */
const FLOOR_TOLERANCE = 0.12;
/** Walkable regions smaller than this (m2) are treated as noise. */
const MIN_REGION_AREA = 0.25;

/**
 * Builds the walkability grid for a normalised scan (floor at y = 0).
 *
 * 1. Rasterise: sample every triangle densely and mark cells that contain floor (upward faces near
 *    y = 0) or obstacles (anything between step height and head height).
 * 2. Close small holes in the floor that LiDAR leaves under furniture edges and in dark patches.
 * 3. Erode by the agent radius using a distance transform so the camera never clips into walls.
 * 4. Drop tiny walkable specks (noise between furniture legs). Separate rooms or regions split by
 *    a narrow gap are kept; connectivity is the path planner's job, not the grid's.
 */
export function buildNavGrid(soup: TriangleSoup, opts: NavGridOptions): NavGridResult {
  const cs = opts.cellSize;
  const b = soupBounds(soup);
  const originX = b.min[0] - cs;
  const originZ = b.min[2] - cs;
  const width = Math.ceil((b.max[0] - b.min[0]) / cs) + 3;
  const depth = Math.ceil((b.max[2] - b.min[2]) / cs) + 3;
  const size = width * depth;

  const floor = new Uint8Array(size);
  const obstacle = new Uint8Array(size);
  const obstacleHeight = new Float32Array(size);
  const info = { nx: 0, ny: 0, nz: 0, area: 0 };
  const step = cs * 0.5;
  const n = triangleCount(soup);

  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = soup[o]!, ay = soup[o + 1]!, az = soup[o + 2]!;
    const bx = soup[o + 3]!, by = soup[o + 4]!, bz = soup[o + 5]!;
    const cx = soup[o + 6]!, cy = soup[o + 7]!, cz = soup[o + 8]!;
    const loY = Math.min(ay, by, cy);
    const hiY = Math.max(ay, by, cy);
    // Skip triangles that cannot touch either band.
    if (hiY < -FLOOR_TOLERANCE || loY > opts.headroom) continue;
    if (loY > FLOOR_TOLERANCE && hiY < opts.stepHeight) continue;

    triangleInfo(soup, t, info);
    if (info.area === 0) continue;
    const isFloorFacing = info.ny > 0.7;
    const edge = Math.max(Math.hypot(bx - ax, bz - az, by - ay), Math.hypot(cx - ax, cz - az, cy - ay), Math.hypot(cx - bx, cz - bz, cy - by));
    const k = Math.max(1, Math.ceil(edge / step));

    for (let i = 0; i <= k; i++) {
      for (let j = 0; j <= k - i; j++) {
        const u = i / k;
        const v = j / k;
        const x = ax + (bx - ax) * u + (cx - ax) * v;
        const y = ay + (by - ay) * u + (cy - ay) * v;
        const z = az + (bz - az) * u + (cz - az) * v;
        const ix = Math.floor((x - originX) / cs);
        const iz = Math.floor((z - originZ) / cs);
        const idx = iz * width + ix;
        if (isFloorFacing && Math.abs(y) <= FLOOR_TOLERANCE) {
          floor[idx] = 1;
        } else if (y > opts.stepHeight && y < opts.headroom) {
          obstacle[idx] = 1;
          if (y > obstacleHeight[idx]!) obstacleHeight[idx] = y;
        }
      }
    }
  }

  const closedFloor = close(floor, width, depth, 2);
  // Blocked: no floor under it, or something in the way.
  const blocked = new Uint8Array(size);
  for (let i = 0; i < size; i++) blocked[i] = !closedFloor[i] || obstacle[i] ? 1 : 0;
  const dist = distanceTransform(blocked, width, depth); // in cells
  const radiusCells = opts.agentRadius / cs;

  const grid = new NavGrid(cs, originX, originZ, width, depth);
  for (let i = 0; i < size; i++) {
    if (obstacle[i]) grid.cells[i] = Cell.Obstacle;
    else if (!closedFloor[i]) grid.cells[i] = Cell.Empty;
    else grid.cells[i] = dist[i]! >= radiusCells ? Cell.Walkable : Cell.Clearance;
  }

  const { label, sizes } = labelComponents(grid);
  const minCells = MIN_REGION_AREA / (cs * cs);
  for (let i = 0; i < size; i++) {
    if (grid.cells[i] === Cell.Walkable && sizes[label[i]!]! < minCells) grid.cells[i] = Cell.Clearance;
  }

  // Spawn at the most open walkable spot, facing the longest clear view.
  let best = -1;
  let bestIdx = -1;
  for (let i = 0; i < size; i++) {
    if (grid.cells[i] === Cell.Walkable && dist[i]! > best) {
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
        if (j >= 0 && cells[j] === Cell.Walkable && label[j] === -1) {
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
