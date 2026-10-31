import { triangleCount, triangleInfo, type TriangleSoup } from './triangles.ts';

export interface FloorResult {
  floorY: number;
  /** Absolute Y of the ceiling, or null when the capture has no usable ceiling. */
  ceilingY: number | null;
}

const BIN = 0.02; // metres
const UP = 0.85; // |normal.y| above this counts as horizontal

/**
 * Finds the floor and ceiling planes of a gravity aligned scan.
 *
 * Builds area weighted height histograms of upward and downward facing surfaces. Furniture tops
 * also face up, so the floor is the lowest strong peak rather than the biggest one; the ceiling is
 * the highest strong peak of downward faces. Peaks are refined to the weighted mean height nearby.
 */
export function detectFloor(soup: TriangleSoup): FloorResult {
  const n = triangleCount(soup);
  if (n === 0) throw new Error('detectFloor: empty geometry');

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < soup.length; i += 3) {
    const y = soup[i]!;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const bins = Math.max(1, Math.ceil((maxY - minY) / BIN) + 1);
  const up = new Float64Array(bins);
  const down = new Float64Array(bins);
  const upY = new Float64Array(bins);
  const downY = new Float64Array(bins);
  const info = { nx: 0, ny: 0, nz: 0, area: 0 };

  for (let i = 0; i < n; i++) {
    triangleInfo(soup, i, info);
    if (info.area === 0) continue;
    const o = i * 9;
    const y = (soup[o + 1]! + soup[o + 4]! + soup[o + 7]!) / 3;
    const b = Math.min(bins - 1, Math.floor((y - minY) / BIN));
    if (info.ny > UP) {
      up[b]! += info.area;
      upY[b]! += info.area * y;
    } else if (info.ny < -UP) {
      down[b]! += info.area;
      downY[b]! += info.area * y;
    }
  }

  const floorBin = pickPeak(smooth(up), 'lowest');
  if (floorBin === null) throw new Error('detectFloor: no horizontal upward surfaces found, is the scan Y up?');
  const floorY = refine(up, upY, floorBin);

  const ceilBin = pickPeak(smooth(down), 'highest');
  let ceilingY: number | null = null;
  if (ceilBin !== null) {
    const y = refine(down, downY, ceilBin);
    // Anything lower than a normal door frame is a table underside, not a ceiling.
    if (y - floorY > 2.0) ceilingY = y;
  }
  return { floorY, ceilingY };
}

function smooth(h: Float64Array): Float64Array {
  const out = new Float64Array(h.length);
  for (let i = 0; i < h.length; i++) {
    out[i] = (h[i - 1] ?? 0) * 0.25 + h[i]! * 0.5 + (h[i + 1] ?? 0) * 0.25;
  }
  return out;
}

/** Local maxima carrying at least 30% of the strongest peak; returns the lowest or highest one. */
function pickPeak(h: Float64Array, which: 'lowest' | 'highest'): number | null {
  let max = 0;
  for (const v of h) if (v > max) max = v;
  if (max === 0) return null;
  const threshold = max * 0.3;
  const peaks: number[] = [];
  for (let i = 0; i < h.length; i++) {
    const v = h[i]!;
    if (v >= threshold && v >= (h[i - 1] ?? 0) && v >= (h[i + 1] ?? 0)) peaks.push(i);
  }
  if (peaks.length === 0) return null;
  return which === 'lowest' ? peaks[0]! : peaks[peaks.length - 1]!;
}

function refine(weight: Float64Array, weightedY: Float64Array, bin: number): number {
  let w = 0;
  let wy = 0;
  for (let i = bin - 2; i <= bin + 2; i++) {
    w += weight[i] ?? 0;
    wy += weightedY[i] ?? 0;
  }
  return wy / w;
}
