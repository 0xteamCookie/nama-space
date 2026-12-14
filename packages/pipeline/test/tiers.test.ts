import { describe, expect, it } from 'vitest';
import { Cell, findPath, pathLength } from '@namma/core';
import { buildNavGrid } from '../src/analysis/navgrid.ts';
import { SoupBuilder } from './synthetic.ts';

const NAV = { cellSize: 0.1, agentRadius: 0.2, stepHeight: 0.25, headroom: 1.9 };

/**
 * A 10 x 12 m lecture hall: a flat front (z from -6 to -2) with a 2 x 1 m table, then five tiers
 * rising 0.18 m each, 1.2 m deep. Every tier carries a long desk, except for a 1.4 m aisle at x = 0.
 */
function lectureHall() {
  const b = new SoupBuilder().room(10, 12, 4);
  b.box([-1, 0, -4.5], [1, 0.75, -3.5]); // lecturer's table
  for (let t = 0; t < 5; t++) {
    const z0 = -2 + t * 1.2;
    const top = 0.18 * (t + 1);
    b.box([-5, 0, z0], [5, top, t === 4 ? 6 : z0 + 1.2]); // tier block: its top is the standing surface
    // Desks on the tier, either side of the aisle.
    b.box([-4.8, top, z0 + 0.7], [-0.7, top + 0.75, z0 + 1.1]);
    b.box([0.7, top, z0 + 0.7], [4.8, top + 0.75, z0 + 1.1]);
  }
  return b.build();
}

describe('tiered lecture hall', () => {
  const { grid } = buildNavGrid(lectureHall(), NAV);
  const at = (x: number, z: number) => grid.get(...grid.worldToCell(x, z));
  const h = (x: number, z: number) => grid.heightAt(...grid.worldToCell(x, z));

  it('stands on each tier at its own height', () => {
    expect(h(0, -0.2)).toBeCloseTo(0.18 * 2, 1); // second tier aisle (z from -0.8 to 0.4)
    expect(h(0, 5.5)).toBeCloseTo(0.9, 1); // back row aisle
    expect(at(0, 5.5)).toBe(Cell.Walkable);
  });

  it('routes from the front up the aisle to the back row', () => {
    const path = findPath(grid, [3, -5], [3.5, 5.6]);
    expect(path).not.toBeNull();
    // It has to detour through the aisle around the desks, so it is longer than the straight line.
    expect(pathLength(path!)).toBeGreaterThan(10.6);
    for (const [x] of path!.slice(1, -1)) expect(Math.abs(x)).toBeLessThan(4);
  });

  it('does not treat the table top as floor', () => {
    expect(at(0, -4)).toBe(Cell.Obstacle);
  });
});
