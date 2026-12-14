import { describe, expect, it } from 'vitest';
import { buildNavGrid } from '../src/analysis/navgrid.ts';
import { detectZones, nameZones } from '../src/analysis/zones.ts';
import { findLandmarks } from '../src/analysis/landmarks.ts';
import { SoupBuilder } from './synthetic.ts';

const NAV = { cellSize: 0.1, agentRadius: 0.2, stepHeight: 0.25, headroom: 1.9 };

function analyse(soup: Float32Array, names: { name: string; at: [number, number] }[] = []) {
  const { grid } = buildNavGrid(soup, NAV);
  const z = detectZones(grid);
  grid.zones = z.labels;
  const zones = nameZones(grid, z.zones, names);
  return { grid, zones, landmarks: findLandmarks(grid, zones) };
}

describe('findLandmarks', () => {
  it('puts a door where two rooms meet', () => {
    const b = new SoupBuilder().room(14, 5, 2.8);
    b.box([2.9, 0, -2.5], [3.1, 2.8, -0.45]).box([2.9, 0, 0.45], [3.1, 2.8, 2.5]);
    const { landmarks } = analyse(b.build(), [{ name: 'Lab', at: [-2, 0] }, { name: 'Office', at: [5, 0] }]);
    const door = landmarks.find((l) => l.category === 'Doorway');
    expect(door?.name).toBe('Door between Lab and Office');
    expect(Math.abs(door!.position[0] - 3)).toBeLessThan(0.6);
    expect(Math.abs(door!.position[1])).toBeLessThan(0.6);
  });

  it('calls a room with rising tiers a lecture hall', () => {
    const b = new SoupBuilder().room(10, 12, 4);
    for (let t = 0; t < 5; t++) {
      const z0 = -2 + t * 1.2;
      const top = 0.18 * (t + 1);
      b.box([-5, 0, z0], [5, top, t === 4 ? 6 : z0 + 1.2]);
      b.box([-4.8, top, z0 + 0.7], [-0.7, top + 0.75, z0 + 1.1]).box([0.7, top, z0 + 0.7], [4.8, top + 0.75, z0 + 1.1]);
    }
    const { zones } = analyse(b.build());
    expect(zones.some((z) => z.category === 'Lecture hall')).toBe(true);
  });

  it('finds a flight of stairs', () => {
    // Eight 17 cm steps, 30 cm deep, up to a 2 m landing.
    const b = new SoupBuilder().room(8, 6, 4);
    for (let k = 0; k < 8; k++) b.box([1, 0, -1 + k * 0.3], [2.2, 0.17 * (k + 1), -1 + (k + 1) * 0.3]);
    b.box([1, 0, 1.4], [3.5, 1.36, 3]);
    const { landmarks } = analyse(b.build());
    const stairs = landmarks.find((l) => l.category === 'Stairs');
    expect(stairs).toBeDefined();
    expect(stairs!.name).toMatch(/up 1\.[0-9] m/);
  });

  it('adds nothing spurious in a plain closed room', () => {
    const { landmarks } = analyse(new SoupBuilder().room(6, 5, 2.8).build());
    expect(landmarks.map((l) => l.name)).toEqual([]);
  });
});
