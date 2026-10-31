import { describe, expect, it } from 'vitest';
import { findPath, lineOfSight, pathLength, tourOrder } from '@namma/core';
import { buildNavGrid } from '../src/analysis/navgrid.ts';
import { SoupBuilder } from './synthetic.ts';

const NAV = { cellSize: 0.1, agentRadius: 0.2, stepHeight: 0.25, headroom: 1.9 };

/** 8 m x 4 m room split by a wall at x = 0 with a 1 m doorway near z = +1.5. */
function twoRooms() {
  return new SoupBuilder()
    .room(8, 4, 2.8)
    .box([-0.1, 0, -2], [0.1, 2.8, 1])
    .build();
}

describe('findPath', () => {
  const { grid } = buildNavGrid(twoRooms(), NAV);

  it('routes through the doorway instead of through the wall', () => {
    const path = findPath(grid, [-2, -1], [2, -1])!;
    expect(path).not.toBeNull();
    // The straight line is 4 m; going round through the doorway is clearly longer.
    expect(pathLength(path)).toBeGreaterThan(6);
    expect(path.some(([x, z]) => Math.abs(x) < 0.6 && z > 1)).toBe(true);
    for (let i = 1; i < path.length; i++) {
      expect(lineOfSight(grid, path[i - 1]!, path[i]!)).toBe(true);
    }
  });

  it('is a straight line when nothing is in the way', () => {
    const path = findPath(grid, [-3, -1], [-1, -1])!;
    expect(path).toHaveLength(2);
    expect(pathLength(path)).toBeCloseTo(2, 0);
  });

  it('snaps destinations that sit on furniture or walls to the nearest floor', () => {
    const path = findPath(grid, [-2, 0], [0, -1])!;
    expect(path).not.toBeNull();
    expect(Math.abs(path[path.length - 1]![0])).toBeGreaterThan(0.2);
  });

  it('returns null when the target is sealed off', () => {
    const sealed = new SoupBuilder().room(8, 4, 2.8).box([-0.1, 0, -2], [0.1, 2.8, 2]).build();
    const g = buildNavGrid(sealed, NAV).grid;
    expect(findPath(g, [-2, 0], [2, 0])).toBeNull();
  });
});

describe('tourOrder', () => {
  const pois = [
    { id: 'far', position: [10, 0] as [number, number] },
    { id: 'here', position: [0.5, 0] as [number, number] },
    { id: 'near', position: [3, 0] as [number, number] },
  ];

  it('visits nearest first and saves the place you start at for last', () => {
    expect(tourOrder(pois, 0, 0)).toEqual(['near', 'far', 'here']);
  });
});
