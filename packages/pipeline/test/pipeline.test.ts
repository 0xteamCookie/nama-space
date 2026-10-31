import fs from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { NavGrid, SpaceIndexSchema, SpaceManifestSchema, type SpaceManifest } from '@namma/core';
import { loadSpaceConfig, runPipeline } from '../src/index.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const sample = path.join(root, 'test/sample-data/room-01');
const out = path.join(root, '.tmp/pipeline-test');

describe('pipeline on the sample capture', () => {
  let manifest: SpaceManifest;

  beforeAll(async () => {
    await fs.rm(out, { recursive: true, force: true });
    const config = await loadSpaceConfig(sample);
    ({ manifest } = await runPipeline({ inputDir: sample, outRoot: out, config }));
  });

  it('writes a valid manifest and every asset it references', async () => {
    const onDisk = SpaceManifestSchema.parse(JSON.parse(await fs.readFile(path.join(out, 'room-01/manifest.json'), 'utf8')));
    expect(onDisk.id).toBe('room-01');
    for (const file of Object.values(onDisk.assets)) {
      const stat = await fs.stat(path.join(out, 'room-01', file));
      expect(stat.size).toBeGreaterThan(0);
    }
  });

  it('normalises the scan: floor at zero, centred, plausible ceiling', () => {
    expect(manifest.bounds.min[1]).toBeGreaterThan(-0.3);
    expect(manifest.bounds.min[1]).toBeLessThan(0.05);
    expect(Math.abs((manifest.bounds.min[0] + manifest.bounds.max[0]) / 2)).toBeLessThan(0.5);
    expect(manifest.floor.ceilingHeight).toBeGreaterThan(2.4);
    expect(manifest.floor.ceilingHeight).toBeLessThan(4.5);
  });

  it('compresses the scan for the web', () => {
    expect(manifest.stats.outputBytes).toBeLessThan(manifest.stats.inputBytes * 0.6);
    expect(manifest.stats.triangles).toBeGreaterThan(100_000);
  });

  it('spawns on a walkable cell', async () => {
    const nav = NavGrid.fromFile(JSON.parse(await fs.readFile(path.join(out, 'room-01', manifest.assets.navGrid), 'utf8')));
    const [ix, iz] = nav.worldToCell(manifest.spawn.position[0], manifest.spawn.position[2]);
    expect(nav.get(ix, iz)).toBe(1);
  });

  it('registers the space in the index', async () => {
    const index = SpaceIndexSchema.parse(JSON.parse(await fs.readFile(path.join(out, 'index.json'), 'utf8')));
    expect(index.spaces.map((s) => s.id)).toContain('room-01');
  });
});
