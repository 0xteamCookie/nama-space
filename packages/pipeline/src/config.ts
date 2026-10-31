import fs from 'node:fs/promises';
import path from 'node:path';
import { SpaceConfigSchema, type SpaceConfig, type SpaceConfigInput } from '@namma/core';

export const CONFIG_FILE = 'space.json';

/**
 * Reads `space.json` from a capture folder. Without one, every .glb / .gltf in the folder is
 * treated as a single part and the folder name becomes the id, so a fresh export just works.
 */
export async function loadSpaceConfig(inputDir: string): Promise<SpaceConfig> {
  const file = path.join(inputDir, CONFIG_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`Could not read ${file}: ${(err as Error).message}`);
    raw = await inferConfig(inputDir);
  }
  const parsed = SpaceConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
    throw new Error(`Invalid ${CONFIG_FILE} in ${inputDir}:\n${issues}`);
  }
  return parsed.data;
}

export async function inferConfig(inputDir: string): Promise<SpaceConfigInput> {
  const scans = await findScans(inputDir);
  if (scans.length === 0) throw new Error(`No .glb or .gltf scans found in ${inputDir}`);
  if (scans.length > 1) {
    throw new Error(
      `Found ${scans.length} scans in ${inputDir} but no ${CONFIG_FILE}. Run "npm run pipeline -- init ${inputDir}" and set each part's position.`,
    );
  }
  const id = slug(path.basename(path.resolve(inputDir)));
  return { id, name: titleCase(id), parts: [{ file: scans[0]! }] };
}

export async function findScans(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir);
  return entries.filter((f) => /\.(glb|gltf)$/i.test(f)).sort();
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'space';
}

function titleCase(id: string): string {
  return id.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
