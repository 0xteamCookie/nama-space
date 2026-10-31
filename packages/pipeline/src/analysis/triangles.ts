/**
 * Geometry analysis works on a flat "triangle soup": 9 floats per triangle (ax ay az bx by bz cx cy cz),
 * already in world space. Keeping it as plain typed arrays makes the analysis independent of glTF
 * and easy to unit test with synthetic rooms.
 */
export type TriangleSoup = Float32Array;

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export function triangleCount(soup: TriangleSoup): number {
  return soup.length / 9;
}

/** Unit normal and area of triangle i. Degenerate triangles report area 0. */
export function triangleInfo(soup: TriangleSoup, i: number, out: { nx: number; ny: number; nz: number; area: number }) {
  const o = i * 9;
  const ux = soup[o + 3]! - soup[o]!;
  const uy = soup[o + 4]! - soup[o + 1]!;
  const uz = soup[o + 5]! - soup[o + 2]!;
  const vx = soup[o + 6]! - soup[o]!;
  const vy = soup[o + 7]! - soup[o + 1]!;
  const vz = soup[o + 8]! - soup[o + 2]!;
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  const len = Math.hypot(cx, cy, cz);
  out.area = len / 2;
  if (len === 0) {
    out.nx = out.ny = out.nz = 0;
  } else {
    out.nx = cx / len;
    out.ny = cy / len;
    out.nz = cz / len;
  }
  return out;
}

export function soupBounds(soup: TriangleSoup): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < soup.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = soup[i + k]!;
      if (v < min[k]!) min[k] = v;
      if (v > max[k]!) max[k] = v;
    }
  }
  return { min, max };
}

/** In place: rotate about +Y by `angle` radians, then translate. Matches glTF node TRS order. */
export function transformSoup(soup: TriangleSoup, angle: number, t: [number, number, number]): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  for (let i = 0; i < soup.length; i += 3) {
    const x = soup[i]!;
    const z = soup[i + 2]!;
    soup[i] = c * x + s * z + t[0];
    soup[i + 1] = soup[i + 1]! + t[1];
    soup[i + 2] = -s * x + c * z + t[2];
  }
}

/**
 * Robust bounds that ignore stray fragments: the per axis quantiles of area weighted vertices.
 * LiDAR scans often contain a few floating triangles far outside the room (seen through windows).
 */
export function robustBounds(soup: TriangleSoup, lo = 0.002, hi = 0.998): Bounds {
  const n = soup.length / 3;
  const min: [number, number, number] = [0, 0, 0];
  const max: [number, number, number] = [0, 0, 0];
  const vals = new Float32Array(n);
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < n; i++) vals[i] = soup[i * 3 + k]!;
    vals.sort();
    min[k] = vals[Math.floor(lo * (n - 1))]!;
    max[k] = vals[Math.ceil(hi * (n - 1))]!;
  }
  return { min, max };
}
