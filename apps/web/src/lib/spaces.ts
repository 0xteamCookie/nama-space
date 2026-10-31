import 'server-only';
import fs from 'node:fs/promises';
import path from 'node:path';
import { cache } from 'react';
import { SpaceIndexSchema, SpaceManifestSchema, type SpaceIndex, type SpaceManifest } from '@namma/core';

/** Processed spaces live in public/ so the CDN serves their heavy assets directly. */
const SPACES_DIR = path.join(process.cwd(), 'public', 'spaces');
const ID = /^[a-z0-9][a-z0-9-]*$/;

export const spaceBaseUrl = (id: string) => `/spaces/${id}/`;

export const listSpaces = cache(async (): Promise<SpaceIndex['spaces']> => {
  try {
    const raw = await fs.readFile(path.join(SPACES_DIR, 'index.json'), 'utf8');
    return SpaceIndexSchema.parse(JSON.parse(raw)).spaces;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
});

export const getManifest = cache(async (id: string): Promise<SpaceManifest | null> => {
  if (!ID.test(id)) return null;
  try {
    const raw = await fs.readFile(path.join(SPACES_DIR, id, 'manifest.json'), 'utf8');
    return SpaceManifestSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
});
