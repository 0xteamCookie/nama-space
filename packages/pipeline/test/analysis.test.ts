import { describe, expect, it } from 'vitest';
import { Cell, NavGrid } from '@namma/core';
import { detectWallAlignment } from '../src/analysis/align.ts';
import { detectFloor } from '../src/analysis/floor.ts';
import { buildNavGrid } from '../src/analysis/navgrid.ts';
import { transformSoup } from '../src/analysis/triangles.ts';
import { SoupBuilder } from './synthetic.ts';

const NAV = { cellSize: 0.1, agentRadius: 0.2, stepHeight: 0.25, headroom: 1.9 };

/** 5 m x 4 m room, 2.8 m ceiling, with a 1 m table in one corner. */
function room() {
  return new SoupBuilder().room(5, 4, 2.8).box([1, 0, 0.5], [2, 0.75, 1.5]).build();
}

describe('detectFloor', () => {
  it('finds floor and ceiling even when the scan is offset', () => {
    const soup = room();
    transformSoup(soup, 0, [0, -1.2, 0]);
    const f = detectFloor(soup);
    expect(f.floorY).toBeCloseTo(-1.2, 1);
    expect(f.ceilingY).not.toBeNull();
    expect(f.ceilingY! - f.floorY).toBeCloseTo(2.8, 1);
  });

  it('picks the floor, not a large table top above it', () => {
    const soup = new SoupBuilder().room(3, 3, 2.6).box([-1.4, 0, -1.4], [1.4, 0.75, 0.5]).build();
    expect(detectFloor(soup).floorY).toBeCloseTo(0, 1);
  });

  it('reports no ceiling when only the floor was captured', () => {
    const soup = new SoupBuilder().quad([-2, 0, -2], [2, 0, -2], [2, 0, 2], [-2, 0, 2], [0, 1, 0]).build();
    expect(detectFloor(soup).ceilingY).toBeNull();
  });
});

describe('detectWallAlignment', () => {
  it('squares up a rotated room', () => {
    for (const deg of [0, 12, -30, 40]) {
      const soup = room();
      transformSoup(soup, (deg * Math.PI) / 180, [0, 0, 0]);
      const a = detectWallAlignment(soup);
      expect(a.confidence).toBeGreaterThan(0.5);
      // Applying the detected rotation, as the pipeline does, must leave the walls on the axes.
      transformSoup(soup, a.angle, [0, 0, 0]);
      const residual = (detectWallAlignment(soup).angle * 180) / Math.PI;
      expect(Math.abs(residual)).toBeLessThan(1);
    }
  });
});

describe('buildNavGrid', () => {
  const nav = buildNavGrid(room(), NAV);
  const { grid } = nav;

  it('marks open floor walkable and furniture as obstacle', () => {
    expect(grid.get(...grid.worldToCell(-1, -1))).toBe(Cell.Walkable);
    expect(grid.get(...grid.worldToCell(1.5, 1))).toBe(Cell.Obstacle);
  });

  it('keeps a clearance band along walls', () => {
    expect(grid.get(...grid.worldToCell(-2.45, 0))).not.toBe(Cell.Walkable);
  });

  it('spawns in open space, away from the table and walls', () => {
    const { x, z } = nav.spawn;
    expect(Math.abs(x)).toBeLessThan(2.3);
    expect(Math.abs(z)).toBeLessThan(1.8);
    expect(grid.get(...grid.worldToCell(x, z))).toBe(Cell.Walkable);
  });

  it('measures the areas', () => {
    expect(nav.footprintArea).toBeGreaterThan(19);
    expect(nav.footprintArea).toBeLessThan(22);
    // 20 m2 minus the table and a 0.2 m band along walls and around the table.
    expect(nav.walkableArea).toBeGreaterThan(14);
    expect(nav.walkableArea).toBeLessThan(18.5);
  });

  it('round trips through the file format', () => {
    const copy = NavGrid.fromFile(JSON.parse(JSON.stringify(grid.toFile())));
    expect(copy.cells).toEqual(grid.cells);
    expect(copy.nearestWalkable(1.5, 1)).not.toBeNull();
    const [ix, iz] = copy.nearestWalkable(1.5, 1)!;
    expect(copy.get(ix, iz)).toBe(Cell.Walkable);
  });
});
