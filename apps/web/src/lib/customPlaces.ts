import type { Poi } from '@namma/core';

/**
 * Places tagged by a visitor in the browser. Kept in localStorage per space so they survive reloads
 * without a server; "Export" turns them into the JSON the pipeline reads from space.json, which is how a
 * tag becomes permanent for everyone.
 */
const key = (spaceId: string) => `namma-space:places:${spaceId}`;

export const CUSTOM_PREFIX = 'custom-';

export function loadCustomPlaces(spaceId: string): Poi[] {
  try {
    const raw = localStorage.getItem(key(spaceId));
    const list = raw ? (JSON.parse(raw) as Poi[]) : [];
    return list
      .filter((p) => p && typeof p.name === 'string' && Array.isArray(p.position) && p.id.startsWith(CUSTOM_PREFIX))
      .map((p) => ({ ...p, source: 'config' as const, anchor: null }));
  } catch {
    return [];
  }
}

export function saveCustomPlaces(spaceId: string, places: Poi[]): void {
  try {
    localStorage.setItem(key(spaceId), JSON.stringify(places));
  } catch {
    // Storage full or blocked: the tag still works for this session.
  }
}

export function makeCustomPlace(name: string, category: string, position: [number, number]): Poi {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'place';
  return {
    id: `${CUSTOM_PREFIX}${slug}-${Date.now().toString(36)}`,
    name: name.trim(),
    category,
    description: 'Tagged by you',
    position: [Math.round(position[0] * 100) / 100, Math.round(position[1] * 100) / 100],
    source: 'config',
    anchor: null,
  };
}

/** The `pois` entries to paste into space.json so the pipeline publishes these places for everyone. */
export function exportForSpaceJson(places: Poi[]): string {
  return JSON.stringify(
    places.map((p) => ({ name: p.name, category: p.category, position: p.position })),
    null,
    2,
  );
}

export const TAG_CATEGORIES = ['Room', 'Desk', 'Entrance', 'Exit', 'Stairs', 'Lift', 'Washroom', 'Facility', 'Other'];
