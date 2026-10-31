import sharp from 'sharp';
import { Cell, type NavGrid } from '@namma/core';

/** Floor plan palette: RGBA. */
const WALKABLE = [255, 255, 255, 255];
const CLEARANCE = [232, 236, 243, 255];
const GRID_LINE = [214, 220, 230, 255];
const LOW = [176, 186, 202]; // knee high furniture
const HIGH = [43, 49, 64]; // walls

/**
 * Renders the navigation grid as a clean architectural floor plan: walkable floor in white,
 * obstacles shaded by height (low furniture light, full height walls dark), 1 m grid lines.
 */
export async function renderFloorplan(grid: NavGrid, obstacleHeight: Float32Array, headroom: number): Promise<Buffer> {
  const scale = Math.max(2, Math.min(16, Math.floor(1024 / Math.max(grid.width, grid.depth))));
  const W = grid.width * scale;
  const D = grid.depth * scale;
  const px = Buffer.alloc(W * D * 4);
  const pxPerMetre = scale / grid.cellSize;

  for (let iz = 0; iz < grid.depth; iz++) {
    for (let ix = 0; ix < grid.width; ix++) {
      const c = grid.get(ix, iz);
      let rgba: number[] | null = null;
      if (c === Cell.Walkable) rgba = WALKABLE;
      else if (c === Cell.Clearance) rgba = CLEARANCE;
      else if (c === Cell.Obstacle) {
        const t = Math.min(1, Math.max(0, obstacleHeight[grid.index(ix, iz)]! / headroom));
        rgba = [lerp(LOW[0]!, HIGH[0]!, t), lerp(LOW[1]!, HIGH[1]!, t), lerp(LOW[2]!, HIGH[2]!, t), 255];
      }
      if (!rgba) continue;
      for (let y = 0; y < scale; y++) {
        for (let x = 0; x < scale; x++) {
          const gx = ix * scale + x;
          const gz = iz * scale + y;
          let col = rgba;
          // 1 m grid lines over open floor only.
          if (c !== Cell.Obstacle) {
            const wx = grid.originX + gx / pxPerMetre;
            const wz = grid.originZ + gz / pxPerMetre;
            if (onLine(wx, pxPerMetre) || onLine(wz, pxPerMetre)) col = GRID_LINE;
          }
          const o = (gz * W + gx) * 4;
          px[o] = col[0]!;
          px[o + 1] = col[1]!;
          px[o + 2] = col[2]!;
          px[o + 3] = col[3]!;
        }
      }
    }
  }
  return sharp(px, { raw: { width: W, height: D, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
}

/** True if a coordinate in metres falls within one pixel after a whole metre. */
function onLine(m: number, pxPerMetre: number): boolean {
  return (m - Math.floor(m)) * pxPerMetre < 1;
}

function lerp(a: number, b: number, t: number) {
  return Math.round(a + (b - a) * t);
}
