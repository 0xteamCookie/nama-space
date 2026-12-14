import { describe, expect, it } from 'vitest';
import { arToMap, arYawToMap, mapToAr, yawBetween, type Alignment } from './align.ts';

describe('AR alignment', () => {
  // Visitor stands at (2, 3) on the map facing a door straight "east" (+X); the phone's tracking says
  // it is at (0.5, -0.2) facing its own -Z.
  const a: Alignment = { start: [2, 3], heading: yawBetween([2, 3], [5, 3]), arStart: [0.5, -0.2], arYaw: 0 };

  it('puts the start at the phone and the facing direction straight ahead', () => {
    expect(mapToAr(a, [2, 3])).toEqual([0.5, -0.2]);
    const ahead = mapToAr(a, [3, 3]); // one metre east on the map
    expect(ahead[0]).toBeCloseTo(0.5);
    expect(ahead[1]).toBeCloseTo(-1.2); // one metre along the phone's -Z
  });

  it('round trips points and headings', () => {
    for (const p of [[0, 0], [7, -4], [2.5, 3.5]] as [number, number][]) {
      const back = arToMap(a, mapToAr(a, p));
      expect(back[0]).toBeCloseTo(p[0]);
      expect(back[1]).toBeCloseTo(p[1]);
    }
    expect(arYawToMap(a, a.arYaw)).toBeCloseTo(a.heading);
  });

  it('keeps distances (a rigid motion)', () => {
    const p = mapToAr(a, [6, -1]);
    const q = mapToAr(a, [2, 3]);
    expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeCloseTo(Math.hypot(4, 4));
  });
});
