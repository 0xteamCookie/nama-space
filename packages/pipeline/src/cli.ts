#!/usr/bin/env -S npx tsx
import fs from 'node:fs/promises';
import path from 'node:path';
import { Command } from 'commander';
import type { SpaceConfigInput } from '@namma/core';
import { CONFIG_FILE, findScans, slug } from './config.ts';
import { loadSpaceConfig, readIndex, runPipeline, PIPELINE_VERSION } from './index.ts';
import { bold, consoleLogger, dim, formatBytes, green, red } from './log.ts';

// npm workspaces run scripts from the package folder; resolve user paths against where they typed.
const cwd = process.env.INIT_CWD ?? process.cwd();
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const defaultOut = path.join(repoRoot, 'apps/web/public/spaces');
const resolve = (p: string) => path.resolve(cwd, p);

const program = new Command()
  .name('namma')
  .description('Namma Space reconstruction pipeline')
  .version(PIPELINE_VERSION);

program
  .command('process')
  .description('Reconstruct one or more capture folders into walkable web spaces')
  .argument('<captures...>', 'capture folders, each holding scan exports and an optional space.json')
  .option('-o, --out <dir>', 'output root (one folder per space plus index.json)', defaultOut)
  .action(async (captures: string[], o: { out: string }) => {
    const outRoot = resolve(o.out);
    await fs.mkdir(outRoot, { recursive: true });
    let failed = 0;
    for (const capture of captures) {
      const inputDir = resolve(capture);
      try {
        const config = await loadSpaceConfig(inputDir);
        console.log(`\n${bold(config.name)} ${dim(`(${config.id})`)}`);
        const t0 = performance.now();
        const { manifest } = await runPipeline({ inputDir, outRoot, config, logger: consoleLogger() });
        const s = manifest.stats;
        console.log(
          `\n  ${green('Done')} in ${((performance.now() - t0) / 1000).toFixed(1)} s. ` +
            `${s.triangles.toLocaleString()} triangles, ${formatBytes(s.inputBytes)} -> ${formatBytes(s.outputBytes)}, ` +
            `${manifest.floor.walkableArea} m2 walkable.`,
        );
        console.log(dim(`  View it: npm run dev, then open http://localhost:3000/spaces/${manifest.id}\n`));
      } catch (err) {
        failed++;
        console.error(`\n  ${red('Failed')} ${capture}: ${(err as Error).message}\n`);
      }
    }
    process.exitCode = failed ? 1 : 0;
  });

program
  .command('init')
  .description(`Write a ${CONFIG_FILE} template for a capture folder`)
  .argument('<capture>', 'capture folder containing exported scans')
  .option('-n, --name <name>', 'display name')
  .option('-f, --force', `overwrite an existing ${CONFIG_FILE}`)
  .action(async (capture: string, o: { name?: string; force?: boolean }) => {
    const dir = resolve(capture);
    const scans = await findScans(dir);
    if (scans.length === 0) throw new Error(`No .glb or .gltf files in ${dir}`);
    const id = slug(o.name ?? path.basename(dir));
    const config: SpaceConfigInput = {
      id,
      name: o.name ?? id,
      description: '',
      location: '',
      capture: { device: 'iPhone (LiDAR)', app: 'Polycam', mode: 'Space', capturedAt: new Date().toISOString().slice(0, 10) },
      // The first part anchors the space; the others have no position, so the pipeline stitches them
      // automatically from where their walls overlap. Add position / rotationY to override.
      parts: scans.map((file, i) => (i === 0 ? { file, position: [0, 0, 0] as [number, number, number], rotationY: 0 } : { file })),
      options: {},
    };
    const file = path.join(dir, CONFIG_FILE);
    await fs.writeFile(file, JSON.stringify(config, null, 2) + '\n', { flag: o.force ? 'w' : 'wx' }).catch((err) => {
      if (err.code === 'EEXIST') throw new Error(`${file} exists, pass --force to overwrite`);
      throw err;
    });
    console.log(`Wrote ${path.relative(cwd, file)} with ${scans.length} part(s).`);
  });

program
  .command('list')
  .description('List processed spaces')
  .option('-o, --out <dir>', 'output root', defaultOut)
  .action(async (o: { out: string }) => {
    const { spaces } = await readIndex(resolve(o.out));
    if (spaces.length === 0) return console.log('No spaces yet. Run: npm run pipeline -- process <capture-folder>');
    for (const s of spaces) {
      console.log(`${s.id.padEnd(24)} ${s.name.padEnd(32)} ${String(s.walkableArea).padStart(7)} m2  ${dim(s.processedAt)}`);
    }
  });

program.parseAsync().catch((err) => {
  console.error(red(err.message));
  process.exit(1);
});
