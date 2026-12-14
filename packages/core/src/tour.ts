import type { Poi } from './manifest.ts';

/** Doors, ways out and stairs are useful to search for, but a tour visiting each one would drag. */
export const LANDMARK_CATEGORIES = ['Doorway', 'Open end', 'Stairs'];
export const isTourStop = (p: Pick<Poi, 'category'>) => !LANDMARK_CATEGORIES.includes(p.category);

/**
 * Visiting order for a guided tour from (x, z): always the nearest place not yet visited.
 * A place you are already standing at (within 2 m) is moved to the end, so the tour begins by walking
 * and finishes back where it started.
 */
export function tourOrder(pois: Pick<Poi, 'id' | 'position'>[], x: number, z: number): string[] {
  if (pois.length === 0) return [];
  const dist = (p: Pick<Poi, 'position'>, ax: number, az: number) => Math.hypot(p.position[0] - ax, p.position[1] - az);
  const left = [...pois];
  const first = left.reduce((b, p) => (dist(p, x, z) < dist(b, x, z) ? p : b));
  const trailing = dist(first, x, z) < 2 ? left.splice(left.indexOf(first), 1) : [];
  const order: string[] = [];
  let cx = x;
  let cz = z;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++) if (dist(left[i]!, cx, cz) < dist(left[best]!, cx, cz)) best = i;
    const [p] = left.splice(best, 1);
    order.push(p!.id);
    [cx, cz] = p!.position;
  }
  return [...order, ...trailing.map((p) => p.id)];
}
