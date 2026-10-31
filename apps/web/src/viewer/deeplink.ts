export interface Pose {
  x: number;
  z: number;
  /** Radians, 0 looks down -Z. */
  yaw: number;
}

/** Encodes a standing position into a URL hash such as `#at=1.20,-0.45,90` (yaw in degrees). */
export function formatPoseHash(p: Pose): string {
  const deg = Math.round(((((p.yaw * 180) / Math.PI) % 360) + 360) % 360);
  return `#at=${p.x.toFixed(2)},${p.z.toFixed(2)},${deg}`;
}

export function parsePoseHash(hash: string): Pose | null {
  const m = /(?:^#|&)at=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(-?\d+(?:\.\d+)?))?/.exec(hash);
  if (!m) return null;
  const x = Number(m[1]);
  const z = Number(m[2]);
  const yaw = m[3] === undefined ? 0 : (Number(m[3]) * Math.PI) / 180;
  if (![x, z, yaw].every(Number.isFinite)) return null;
  return { x, z, yaw };
}
