#!/usr/bin/env -S npx tsx
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Command } from 'commander';
import type { SpaceConfigInput } from '@namma/core';
import { CONFIG_FILE, findScans, slug } from './config.ts';
import { loadSpaceConfig, readIndex, runPipeline, PIPELINE_VERSION } from './index.ts';
import { bold, consoleLogger, dim, formatBytes, green, red } from './log.ts';

/** Runs a command, streaming its output (or hiding it when quiet). Resolves to the exit code. */
function run(cmd: string, args: string[], cwd: string, quiet = false): Promise<number> {
  return new Promise((done) => {
    const child = spawn(cmd, args, { cwd, stdio: quiet ? 'ignore' : 'inherit', shell: process.platform === 'win32' });
    child.on('error', () => done(127));
    child.on('close', (code) => done(code ?? 1));
  });
}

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
  .command('venue')
  .description('Day of the event: unzip exports, stitch, process, build the site and optionally deploy, in one go')
  .argument('<folder>', 'folder with Polycam exports (.zip, .glb or .gltf), one per room')
  .option('-n, --name <name>', 'display name for the space')
  .option('--deploy', 'publish to Vercel after building (needs the Vercel CLI logged in)')
  .action(async (folder: string, o: { name?: string; deploy?: boolean }) => {
    const dir = resolve(folder);
    const t0 = performance.now();
    const step = (label: string) => console.log(`\n${bold(label)} ${dim(`(${((performance.now() - t0) / 1000).toFixed(0)} s)`)}`);

    step('1. Unpack exports');
    for (const zip of (await fs.readdir(dir)).filter((f) => f.toLowerCase().endsWith('.zip'))) {
      const out = path.join(dir, path.basename(zip, path.extname(zip)));
      await fs.mkdir(out, { recursive: true });
      // unzip on macOS and Linux, tar (bsdtar) on Windows 10 and later.
      const ok = (await run('unzip', ['-o', '-q', path.join(dir, zip), '-d', out], dir, true)) === 0 || (await run('tar', ['-xf', path.join(dir, zip), '-C', out], dir, true)) === 0;
      if (!ok) throw new Error(`Could not unpack ${zip}`);
      // Lift the scan out next to the others, named after the zip so each room keeps its own name.
      for (const f of await findScans(out)) await fs.rename(path.join(out, f), path.join(dir, `${path.basename(zip, path.extname(zip))}${path.extname(f)}`));
      await fs.rm(out, { recursive: true, force: true });
      await fs.rename(path.join(dir, zip), path.join(dir, `${zip}.done`));
      console.log(`  ${zip}`);
    }
    const scans = await findScans(dir);
    if (!scans.length) throw new Error(`No scans in ${dir}`);
    console.log(`  ${scans.length} scan(s): ${scans.join(', ')}`);

    step('2. Configure');
    const configFile = path.join(dir, CONFIG_FILE);
    const exists = await fs.stat(configFile).then(() => true, () => false);
    if (!exists) {
      const id = slug(o.name ?? path.basename(dir));
      const config: SpaceConfigInput = {
        id,
        name: o.name ?? id,
        capture: { device: 'Phone LiDAR', app: 'Polycam', mode: 'Space', capturedAt: new Date().toISOString().slice(0, 10) },
        parts: scans.map((file, i) => (i === 0 ? { file, position: [0, 0, 0] as [number, number, number], rotationY: 0 } : { file })),
      };
      await fs.writeFile(configFile, JSON.stringify(config, null, 2) + '\n');
      console.log(`  wrote ${CONFIG_FILE}: first scan anchors, the rest are stitched automatically`);
    } else {
      console.log(`  using existing ${CONFIG_FILE}`);
    }

    step('3. Reconstruct');
    const config = await loadSpaceConfig(dir);
    const { manifest } = await runPipeline({ inputDir: dir, outRoot: defaultOut, config, logger: consoleLogger() });

    step('4. Build the site');
    if ((await run('npm', ['run', 'build', '-w', '@namma/web'], repoRoot)) !== 0) throw new Error('Site build failed');

    if (o.deploy) {
      step('5. Deploy');
      if ((await run('npx', ['vercel', '--prod', '--yes'], repoRoot)) !== 0) throw new Error('Deploy failed; the site is built, run npm start to serve it locally');
    }

    console.log(`\n${green('Ready')} in ${((performance.now() - t0) / 1000).toFixed(0)} s: ${manifest.zones.length} room(s), ${manifest.pois.length} place(s), ${manifest.floor.walkableArea} m2 walkable.`);
    console.log(`  Local: npm start, then http://localhost:3000/spaces/${manifest.id}`);
    if (o.deploy) console.log(`  Live:  https://<your-vercel-domain>/spaces/${manifest.id}`);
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
