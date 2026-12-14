import { findPath, pathLength, type NavGrid, type Poi, type Point2 } from '@namma/core';

export type Turn = 'straight' | 'left' | 'right' | 'around' | 'arrive';

export interface RouteState {
  poi: Poi;
  /** Remaining walking distance in metres. */
  distance: number;
  /** What to do next, and how far away that is. */
  turn: Turn;
  turnDistance: number;
  autopilot: boolean;
  path: Point2[];
}

const REPLAN_INTERVAL = 0.35; // seconds
const ARRIVE_RADIUS = 1.1; // metres

/**
 * Keeps an obstacle aware route from the walker to a destination up to date as they move,
 * and turns it into simple instructions ("turn left in 4 m"). Replanning from the live position
 * means wrong turns are corrected automatically, like walking directions on a phone.
 */
export class Navigator {
  state: RouteState | null = null;
  private timer = 0;
  private lastFrom: Point2 = [Infinity, Infinity];

  constructor(private grid: NavGrid) {}

  start(poi: Poi, from: Point2, yaw: number, autopilot = false): RouteState | null {
    const path = findPath(this.grid, from, poi.position);
    if (!path) {
      this.state = null;
      return null;
    }
    this.state = { poi, path, autopilot, distance: 0, turn: 'straight', turnDistance: 0 };
    this.describe(from, yaw);
    this.timer = 0;
    this.lastFrom = from;
    return this.state;
  }

  stop(): void {
    this.state = null;
  }

  /** Returns 'arrived' on the frame the walker reaches the destination, 'changed' when the path was replanned. */
  update(dt: number, from: Point2, yaw: number): 'arrived' | 'changed' | null {
    const s = this.state;
    if (!s) return null;
    if (Math.hypot(from[0] - s.poi.position[0], from[1] - s.poi.position[1]) < ARRIVE_RADIUS) {
      this.state = null;
      return 'arrived';
    }
    this.timer += dt;
    let changed = false;
    const moved = Math.hypot(from[0] - this.lastFrom[0], from[1] - this.lastFrom[1]);
    if (this.timer >= REPLAN_INTERVAL && moved > 0.05) {
      this.timer = 0;
      this.lastFrom = from;
      const path = findPath(this.grid, from, s.poi.position);
      if (path) {
        s.path = path;
        changed = true;
      }
    }
    this.describe(from, yaw);
    return changed ? 'changed' : null;
  }

  /** Point a little way along the route, for the autopilot to steer at. */
  lookAhead(from: Point2, distance = 1.2): Point2 | null {
    const p = this.state?.path;
    if (!p || p.length < 2) return null;
    let remaining = distance;
    let prev = from;
    for (let i = 1; i < p.length; i++) {
      const cur = p[i]!;
      const d = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      if (d >= remaining) {
        const t = remaining / d;
        return [prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t];
      }
      remaining -= d;
      prev = cur;
    }
    return p[p.length - 1]!;
  }

  private describe(from: Point2, yaw: number): void {
    const s = this.state;
    if (!s) return;
    const path = s.path;
    s.distance = pathLength([from, ...path.slice(1)]);
    // The next waypoint at least 0.6 m away decides the instruction.
    let i = 1;
    while (i < path.length - 1 && Math.hypot(path[i]![0] - from[0], path[i]![1] - from[1]) < 0.6) i++;
    const target = path[i] ?? path[path.length - 1]!;
    const toTarget = Math.hypot(target[0] - from[0], target[1] - from[1]);
    const isLast = i >= path.length - 1;
    const angle = headingDelta(yaw, target[0] - from[0], target[1] - from[1]);
    if (Math.abs(angle) < 0.45) {
      // Facing the right way: describe the turn after this leg, or the arrival.
      if (isLast) {
        s.turn = 'arrive';
        s.turnDistance = toTarget;
      } else {
        const after = path[i + 1]!;
        const legYaw = Math.atan2(-(target[0] - from[0]), -(target[1] - from[1]));
        const turnAngle = headingDelta(legYaw, after[0] - target[0], after[1] - target[1]);
        s.turn = Math.abs(turnAngle) < 0.45 ? 'straight' : turnAngle > 0 ? 'left' : 'right';
        s.turnDistance = toTarget;
      }
    } else {
      s.turn = Math.abs(angle) > 2.3 ? 'around' : angle > 0 ? 'left' : 'right';
      s.turnDistance = 0;
    }
  }
}

/** Signed angle (radians, positive = turn left) from a viewer yaw to a direction on the floor. */
export function headingDelta(yaw: number, dx: number, dz: number): number {
  const target = Math.atan2(-dx, -dz);
  let d = target - yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** One line of turn by turn guidance, e.g. "In 7 m, turn left". */
export function describeTurn(r: RouteState): string {
  const m = Math.max(1, Math.round(r.turnDistance));
  switch (r.turn) {
    case 'arrive':
      return m <= 1 ? `${r.poi.name} is right here` : `${r.poi.name} is ${m} m ahead`;
    case 'straight':
      return `Go straight for ${m} m`;
    case 'around':
      return 'Turn around';
    default: {
      const dir = r.turn === 'left' ? 'left' : 'right';
      return r.turnDistance > 1 ? `In ${m} m, turn ${dir}` : `Turn ${dir}`;
    }
  }
}
