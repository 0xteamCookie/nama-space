import { describe, expect, it } from 'vitest';
import { findPath } from '@namma/core';
import { buildNavGrid } from '../src/analysis/navgrid.ts';
import { autoWaypoints } from '../src/analysis/waypoints.ts';
import { SoupBuilder } from './synthetic.ts';

const NAV = { cellSize: 0.1, agentRadius: 0.2, stepHeight: 0.25, headroom: 1.9 };

describe('autoWaypoints', () => {
  // A 2 m wide, 16 m long corridor running north to south.
  const nav = buildNavGrid(new SoupBuilder().room(2, 16, 2.8).build(), NAV);
  const auto = autoWaypoints(nav.grid, [nav.spawn.x, nav.spawn.z], nav.walkableArea)!;

  it('puts points at both ends of a corridor and spreads the rest between them', () => {
    expect(auto.points.length).toBeGreaterThanOrEqual(3);
    const zs = auto.points.map((p) => p.position[1]).sort((a, b) => a - b);
    expect(zs[0]).toBeLessThan(-6.5);
    expect(zs[zs.length - 1]).toBeGreaterThan(6.5);
    for (let i = 1; i < zs.length; i++) expect(zs[i]! - zs[i - 1]!).toBeGreaterThan(2.5);
  });

  it('starts at an end and names points by compass direction', () => {
    expect(Math.abs(auto.start[1])).toBeGreaterThan(6.5);
    const names = auto.points.map((p) => p.name);
    expect(names).toContain('North end');
    expect(names).toContain('South end');
    expect(new Set(names).size).toBe(names.length);
  });

  it('only places points that can be walked to', () => {
    for (const p of auto.points) expect(findPath(nav.grid, auto.start, p.position)).not.toBeNull();
  });
});
