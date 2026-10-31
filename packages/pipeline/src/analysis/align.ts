import { triangleCount, triangleInfo, type TriangleSoup } from './triangles.ts';

export interface AlignResult {
  /** Rotation about +Y (radians, within [-45deg, 45deg)) that brings the dominant walls onto the X/Z axes. */
  angle: number;
  /** Share of wall area that agrees with the chosen orientation, 0..1. */
  confidence: number;
}

const BINS = 180; // 0.5 degree bins over a 90 degree period

/**
 * Manhattan alignment. Most interiors are built from perpendicular walls, so wall normals cluster
 * around four directions 90 degrees apart. Folding every wall normal's heading into [0, 90) and
 * taking the area weighted mode gives the room's orientation.
 */
export function detectWallAlignment(soup: TriangleSoup): AlignResult {
  const hist = new Float64Array(BINS);
  const info = { nx: 0, ny: 0, nz: 0, area: 0 };
  let total = 0;
  const n = triangleCount(soup);
  for (let i = 0; i < n; i++) {
    triangleInfo(soup, i, info);
    if (info.area === 0 || Math.abs(info.ny) > 0.3) continue;
    const heading = Math.atan2(info.nz, info.nx);
    let folded = heading % (Math.PI / 2);
    if (folded < 0) folded += Math.PI / 2;
    const b = Math.min(BINS - 1, Math.floor((folded / (Math.PI / 2)) * BINS));
    hist[b]! += info.area;
    total += info.area;
  }
  if (total === 0) return { angle: 0, confidence: 0 };

  // Circular smoothing over +-2 degrees.
  const W = 4;
  let bestBin = 0;
  let best = -1;
  for (let i = 0; i < BINS; i++) {
    let s = 0;
    for (let k = -W; k <= W; k++) s += hist[(i + k + BINS) % BINS]!;
    if (s > best) {
      best = s;
      bestBin = i;
    }
  }
  let angle = ((bestBin + 0.5) / BINS) * (Math.PI / 2);
  if (angle >= Math.PI / 4) angle -= Math.PI / 2;
  return { angle, confidence: best / total };
}
