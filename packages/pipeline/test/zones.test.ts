import { describe, expect, it } from 'vitest';
import { buildNavGrid } from '../src/analysis/navgrid.ts';
import { detectZones, nameZones } from '../src/analysis/zones.ts';
import { SoupBuilder } from './synthetic.ts';

const NAV = { cellSize: 0.1, agentRadius: 0.2, stepHeight: 0.25, headroom: 1.9 };

/** A 14 x 5 m building split by a wall at x = 3 into a 10 m room and a 4 m room, joined by a doorway of the given width. */
function roomAndCorridor(door: number) {
  const b = new SoupBuilder().room(14, 5, 2.8);
  // The wall has one opening centred on z = 0.
  b.box([2.9, 0, -2.5], [3.1, 2.8, -door / 2]).box([2.9, 0, door / 2], [3.1, 2.8, 2.5]);
  return buildNavGrid(b.build(), NAV).grid;
}

describe('detectZones', () => {
  it('splits a room from the space beyond a doorway', () => {
    const grid = roomAndCorridor(0.9);
    const { labels, zones } = detectZones(grid);
    grid.zones = labels;
    expect(zones).toHaveLength(2);
    const left = grid.zoneAt(-2, 0);
    const right = grid.zoneAt(5, 0);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeGreaterThanOrEqual(0);
    expect(left).not.toBe(right);
    // The big room is 10 x 5 m of floor.
    expect(zones[left]!.area).toBeGreaterThan(40);
    expect(zones[right]!.area).toBeLessThan(zones[left]!.area);
  });

  it('treats a wide archway as one room', () => {
    const grid = roomAndCorridor(3.2);
    expect(detectZones(grid).zones).toHaveLength(1);
  });

  it('names zones from the config and by shape otherwise', () => {
    const grid = roomAndCorridor(0.9);
    const { labels, zones } = detectZones(grid);
    grid.zones = labels;
    const named = nameZones(grid, zones, [{ name: 'Lab', at: [-2, 0] }]);
    const lab = named[grid.zoneAt(-2, 0)]!;
    expect(lab.name).toBe('Lab');
    expect(lab.id).toBe('zone-lab');
    expect(named[grid.zoneAt(5, 0)]!.name).toMatch(/Room|Corridor/);
  });
});
