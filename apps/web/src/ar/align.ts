/**
 * Lines the AR world up with the map.
 *
 * At the start of an AR session the phone's tracking origin is arbitrary. The visitor tells us where
 * they stand on the plan (`start`) and which way they face (`heading`, viewer yaw: 0 looks along -Z,
 * positive turns left). We read where the phone is (`arStart`) and which way it faces (`arYaw`) at that
 * moment. From then on the phone's own tracking moves them across the map.
 */
export interface Alignment {
  start: [number, number];
  heading: number;
  arStart: [number, number];
  arYaw: number;
}

/** Rotation about +Y in the same convention as the pipeline: increases yaw by `t`. */
function rotate(x: number, z: number, t: number): [number, number] {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [c * x + s * z, -s * x + c * z];
}

export function mapToAr(a: Alignment, p: [number, number]): [number, number] {
  const [x, z] = rotate(p[0] - a.start[0], p[1] - a.start[1], a.arYaw - a.heading);
  return [a.arStart[0] + x, a.arStart[1] + z];
}

export function arToMap(a: Alignment, p: [number, number]): [number, number] {
  const [x, z] = rotate(p[0] - a.arStart[0], p[1] - a.arStart[1], a.heading - a.arYaw);
  return [a.start[0] + x, a.start[1] + z];
}

/** Map yaw for an AR yaw (and back): headings differ by the same constant rotation. */
export const arYawToMap = (a: Alignment, yaw: number) => yaw + a.heading - a.arYaw;

/** Viewer yaw of the direction from one floor point to another. */
export const yawBetween = (from: [number, number], to: [number, number]) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));

/** Yaw of a camera from its forward vector (x, z components). */
export const yawFromForward = (fx: number, fz: number) => Math.atan2(-fx, -fz);
