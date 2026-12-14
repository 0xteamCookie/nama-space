import { z } from 'zod';

/**
 * A top down occupancy grid over the floor. Each cell is one byte:
 * outside the captured floor, walkable, too close to an obstacle for the agent, or an obstacle.
 * The grid is what the minimap, spawn selection and (in later rounds) path planning run on.
 */
export const Cell = {
  Empty: 0,
  Walkable: 1,
  Clearance: 2,
  Obstacle: 3,
} as const;
export type CellValue = (typeof Cell)[keyof typeof Cell];

export const NavGridFileSchema = z.object({
  cellSize: z.number(),
  originX: z.number(),
  originZ: z.number(),
  width: z.number().int(),
  depth: z.number().int(),
  /** Base64 encoded Uint8Array of width * depth cells, row major by z. */
  cells: z.string(),
  /** Optional zone layer, same layout: 0 means no zone, n means manifest.zones[n - 1]. */
  zones: z.string().optional(),
  /** Optional standing height per cell in centimetres (Int16, base64), for tiers, steps and ramps. */
  heights: z.string().optional(),
  /** Largest height change (metres) a person steps up or down between neighbouring cells. */
  maxStep: z.number().optional(),
});
export type NavGridFile = z.infer<typeof NavGridFileSchema>;

export class NavGrid {
  constructor(
    readonly cellSize: number,
    readonly originX: number,
    readonly originZ: number,
    readonly width: number,
    readonly depth: number,
    readonly cells: Uint8Array = new Uint8Array(width * depth),
    /** Zone index + 1 per cell (0 = no zone). A constant time spatial index for "which room is this point in". */
    public zones: Uint8Array | null = null,
    /** Standing height per cell (metres). Null means everything is at floor level. */
    public heights: Float32Array | null = null,
    public maxStep = 0.3,
  ) {
    if (cells.length !== width * depth) throw new Error('NavGrid: cell buffer size mismatch');
    if (zones && zones.length !== width * depth) throw new Error('NavGrid: zone buffer size mismatch');
  }

  static fromFile(file: NavGridFile): NavGrid {
    const parsed = NavGridFileSchema.parse(file);
    return new NavGrid(
      parsed.cellSize,
      parsed.originX,
      parsed.originZ,
      parsed.width,
      parsed.depth,
      base64ToBytes(parsed.cells),
      parsed.zones ? base64ToBytes(parsed.zones) : null,
      parsed.heights ? decodeHeights(parsed.heights, parsed.width * parsed.depth) : null,
      parsed.maxStep ?? 0.3,
    );
  }

  /** Standing height at a cell (metres); 0 when the grid has no height layer. */
  heightAt(ix: number, iz: number): number {
    return this.heights && this.inBounds(ix, iz) ? this.heights[this.index(ix, iz)]! : 0;
  }

  /** Whether a person can step directly between two cell indices (height change within maxStep). */
  canStep(a: number, b: number): boolean {
    if (!this.heights) return true;
    return Math.abs(this.heights[a]! - this.heights[b]!) <= this.maxStep;
  }

  toFile(): NavGridFile {
    return {
      cellSize: this.cellSize,
      originX: this.originX,
      originZ: this.originZ,
      width: this.width,
      depth: this.depth,
      cells: bytesToBase64(this.cells),
      ...(this.zones ? { zones: bytesToBase64(this.zones) } : {}),
      ...(this.heights ? { heights: encodeHeights(this.heights), maxStep: this.maxStep } : {}),
    };
  }

  /** Zone index (into manifest.zones) at a world point, or -1. Looks a few cells around for points on walls or furniture. */
  zoneAt(x: number, z: number, searchCells = 4): number {
    if (!this.zones) return -1;
    const [cx, cz] = this.worldToCell(x, z);
    for (let r = 0; r <= searchCells; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r || !this.inBounds(cx + dx, cz + dz)) continue;
          const v = this.zones[this.index(cx + dx, cz + dz)]!;
          if (v) return v - 1;
        }
      }
    }
    return -1;
  }

  index(ix: number, iz: number): number {
    return iz * this.width + ix;
  }

  inBounds(ix: number, iz: number): boolean {
    return ix >= 0 && iz >= 0 && ix < this.width && iz < this.depth;
  }

  get(ix: number, iz: number): CellValue {
    if (!this.inBounds(ix, iz)) return Cell.Empty;
    return this.cells[this.index(ix, iz)] as CellValue;
  }

  set(ix: number, iz: number, v: CellValue): void {
    if (this.inBounds(ix, iz)) this.cells[this.index(ix, iz)] = v;
  }

  worldToCell(x: number, z: number): [number, number] {
    return [Math.floor((x - this.originX) / this.cellSize), Math.floor((z - this.originZ) / this.cellSize)];
  }

  /** Centre of a cell in world coordinates. */
  cellToWorld(ix: number, iz: number): [number, number] {
    return [this.originX + (ix + 0.5) * this.cellSize, this.originZ + (iz + 0.5) * this.cellSize];
  }

  count(v: CellValue): number {
    let n = 0;
    for (const c of this.cells) if (c === v) n++;
    return n;
  }

  /** Closest walkable cell to a world point, searched in growing rings. Null if the grid has none. */
  nearestWalkable(x: number, z: number, maxRadiusCells = Math.max(this.width, this.depth)): [number, number] | null {
    const [cx, cz] = this.worldToCell(x, z);
    if (this.get(cx, cz) === Cell.Walkable) return [cx, cz];
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let r = 1; r <= maxRadiusCells; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (this.get(cx + dx, cz + dz) !== Cell.Walkable) continue;
          const d = dx * dx + dz * dz;
          if (d < bestD) {
            bestD = d;
            best = [cx + dx, cz + dz];
          }
        }
      }
      // A ring at radius r can still hold a closer cell than one found at r - 1, so finish the ring first.
      if (best && Math.sqrt(bestD) <= r) return best;
    }
    return best;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function encodeHeights(h: Float32Array): string {
  const cm = new Int16Array(h.length);
  for (let i = 0; i < h.length; i++) cm[i] = Math.round(h[i]! * 100);
  return bytesToBase64(new Uint8Array(cm.buffer));
}

function decodeHeights(b64: string, n: number): Float32Array {
  const bytes = base64ToBytes(b64);
  const cm = new Int16Array(bytes.buffer, bytes.byteOffset, n);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = cm[i]! / 100;
  return out;
}
