import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  findPath,
  MANIFEST_SCHEMA_VERSION,
  isTourStop,
  nearestPassable,
  tourOrder,
  SpaceIndexSchema,
  SpaceManifestSchema,
  summarize,
  type SpaceConfig,
  type SpaceIndex,
  type SpaceManifest,
} from '@namma/core';
import { detectWallAlignment } from './analysis/align.ts';
import { detectFloor } from './analysis/floor.ts';
import { buildNavGrid } from './analysis/navgrid.ts';
import { autoWaypoints } from './analysis/waypoints.ts';
import { mergeMaps, planMap, register, type PlanMap } from './analysis/register.ts';
import { detectZones, nameZones } from './analysis/zones.ts';
import { findLandmarks } from './analysis/landmarks.ts';
import { robustBounds, transformSoup } from './analysis/triangles.ts';
import { renderFloorplan } from './stages/floorplan.ts';
import { renderTopDown } from './stages/topdown.ts';
import { removeStrayGeometry } from './stages/cleanup.ts';
import { canReadSigns, readSigns, SIGN_MODEL, type SignResult } from './stages/signs.ts';
import { collectSurfaces } from './stages/surfaces.ts';
import { renderView, renderViewWithDepth } from './stages/views.ts';
import { applyNormalisation, documentStats, extractTriangles, getIO, loadParts, markUnlit, optimise } from './stages/gltf.ts';
import { formatBytes, silentLogger, type Logger } from './log.ts';
import { slug } from './config.ts';

export const PIPELINE_VERSION = '0.1.0';

export interface RunOptions {
  inputDir: string;
  /** Root folder that holds one sub folder per space plus index.json. */
  outRoot: string;
  config: SpaceConfig;
  logger?: Logger;
}

export interface RunResult {
  manifest: SpaceManifest;
  outDir: string;
}

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

export async function runPipeline({ inputDir, outRoot, config, logger = silentLogger }: RunOptions): Promise<RunResult> {
  const opts = config.options;
  const timings: SpaceManifest['timings'] = [];
  const timed = async <T>(stage: string, fn: () => Promise<T> | T, detail?: (r: T) => string): Promise<T> => {
    logger.stage(stage);
    const t0 = performance.now();
    const r = await fn();
    timings.push({ stage, ms: round(performance.now() - t0, 1) });
    logger.done(detail?.(r));
    return r;
  };

  const inputBytes = (
    await Promise.all(config.parts.map((p) => fs.stat(path.resolve(inputDir, p.file)).then((s) => s.size)))
  ).reduce((a, b) => a + b, 0);

  // 1. Ingest and stitch.
  // Several scans with no positions given: work out where each one sits from the geometry itself.
  const needsStitch = config.parts.length > 1 && config.parts.slice(1).some((p) => !p.position);
  const parts = needsStitch
    ? await timed('Stitch scans automatically', () => autoStitch(inputDir, config.parts, logger), (r) => r.summary)
        .then((r) => r.parts)
    : config.parts;
  const doc = await timed('Load and stitch scans', () => loadParts(inputDir, parts), () => `${parts.length} part(s), ${formatBytes(inputBytes)}`);
  const soup = await timed('Extract geometry', () => extractTriangles(doc), (s) => `${(s.length / 9).toLocaleString()} triangles`);

  // 2. Understand the space: floor, ceiling, orientation, extent.
  const floor = await timed('Detect floor and ceiling', () => detectFloor(soup), (f) =>
    `floor y=${f.floorY.toFixed(3)}  ceiling ${f.ceilingY === null ? 'not captured' : `${(f.ceilingY - f.floorY).toFixed(2)} m`}`,
  );
  const align = await timed('Align walls to axes', () => (opts.autoAlign ? detectWallAlignment(soup) : { angle: 0, confidence: 0 }), (a) =>
    `rotate ${((a.angle * 180) / Math.PI).toFixed(1)} deg, confidence ${(a.confidence * 100).toFixed(0)}%`,
  );
  // Weak orientation evidence (round rooms, sparse walls) is safer left unrotated.
  const angle = align.confidence >= 0.15 ? align.angle : 0;

  transformSoup(soup, angle, [0, 0, 0]);
  const rb = robustBounds(soup);
  const translation: [number, number, number] = [
    -(rb.min[0] + rb.max[0]) / 2,
    -floor.floorY,
    -(rb.min[2] + rb.max[2]) / 2,
  ];
  transformSoup(soup, 0, translation);

  // 3. Walkability.
  const nav = await timed('Build walkability grid', () => buildNavGrid(soup, opts), (n) =>
    `${n.grid.width}x${n.grid.depth} cells, ${n.walkableArea.toFixed(1)} m2 walkable of ${n.footprintArea.toFixed(1)} m2`,
  );

  // Rooms and corridors, found by splitting the floor at doorways. The per cell labels ship inside the
  // nav grid file and act as a constant time spatial index ("which room is this point in?").
  const zones = await timed('Detect rooms and corridors', () => {
    const z = detectZones(nav.grid);
    nav.grid.zones = z.labels;
    return nameZones(nav.grid, z.zones, config.zones);
  }, (list) => list.map((z) => `${z.name} ${Math.round(z.area)} m2`).join(', '));

  // No named places in the config: place waypoints automatically so search and the tour still work.
  type PoiInput = { name: string; category: string; description: string; position: [number, number]; source?: 'config' | 'auto' | 'claude' };
  let poiInputs: PoiInput[] = config.pois.map((p) => ({ ...p, source: 'config' as const }));
  let autoStart: [number, number] | null = null;
  // With several rooms the rooms themselves are the tour; waypoints help single open spaces.
  if (poiInputs.length === 0 && opts.autoWaypoints && zones.length < 2) {
    const auto = await timed('Place waypoints automatically', () => autoWaypoints(nav.grid, [nav.spawn.x, nav.spawn.z], nav.walkableArea), (a) =>
      a ? a.points.map((p) => p.name).join(', ') : 'not enough open floor',
    );
    if (auto && auto.points.length >= 2) {
      poiInputs = auto.points.map((p) => ({ ...p, source: 'auto' as const }));
      autoStart = auto.start;
    }
  }

  let doors: { position: [number, number]; between: [string, string] }[] = [];
  if (opts.autoLandmarks) {
    const landmarks = await timed('Find doors, ways out, stairs', () => findLandmarks(nav.grid, zones), (l) =>
      l.length ? `${l.length}: ${l.map((x) => x.name).slice(0, 4).join(', ')}${l.length > 4 ? ', ...' : ''}` : 'none',
    );
    const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.8;
    // Only landmarks you can actually walk to from the main floor.
    const reachable = landmarks.filter((l) => findPath(nav.grid, [nav.spawn.x, nav.spawn.z], l.position));
    doors = reachable.filter((l) => l.between).map((l) => ({ position: l.position, between: l.between! }));
    poiInputs = [...poiInputs, ...reachable.filter((l) => !poiInputs.some((p) => near(p.position, l.position))).map((l) => ({ ...l, source: 'auto' as const }))];
  }

  // Start point: the configured spot (snapped onto open floor) or the most open spot found by the grid.
  let start = { x: nav.spawn.x, z: nav.spawn.z, yaw: nav.spawn.yaw };
  if (autoStart) start = { x: autoStart[0], z: autoStart[1], yaw: start.yaw };
  if (config.start) {
    const cell = nearestPassable(nav.grid, config.start.position[0], config.start.position[1]);
    if (cell) {
      const [x, z] = nav.grid.cellToWorld(cell[0], cell[1]);
      start = { x, z, yaw: config.start.yaw === undefined ? start.yaw : (config.start.yaw * Math.PI) / 180 };
    } else {
      logger.warn('Configured start is not near any floor; using the most open spot instead');
    }
  }

  const excluded = (name: string) => config.excludePlaces.some((x) => name.toLowerCase().includes(x.toLowerCase()));
  poiInputs = poiInputs.filter((p) => p.source === 'config' || !excluded(p.name));

  // Places of interest: snap each onto reachable floor and check a route exists from the start point.
  const pois = await timed('Place points of interest', () => {
    const used = new Set<string>();
    return poiInputs.map((p) => {
      let id = slug(p.name);
      for (let k = 2; used.has(id); k++) id = `${slug(p.name)}-${k}`;
      used.add(id);
      const cell = nearestPassable(nav.grid, p.position[0], p.position[1]);
      if (!cell) {
        logger.warn(`POI "${p.name}" is not near any floor; kept where it was placed`);
        return { id, ...p, source: p.source ?? 'config', anchor: null };
      }
      const [x, z] = nav.grid.cellToWorld(cell[0], cell[1]);
      if (Math.hypot(x - p.position[0], z - p.position[1]) > 1.5) logger.warn(`POI "${p.name}" moved more than 1.5 m to reach open floor`);
      if (!findPath(nav.grid, [start.x, start.z], [x, z])) logger.warn(`POI "${p.name}" cannot be reached from the start point`);
      return { id, ...p, source: p.source ?? 'config', anchor: null, position: [round(x), round(z)] as [number, number] };
    });
  }, (list) => `${list.length} place(s)`);

  // Guided tour from the start. Unless a heading was configured, face along the first leg so the
  // tour opens by walking forward rather than spinning round.
  // Tour stops: named places (not doors or stairs); with fewer than two of those, the rooms themselves.
  const placeStops = pois.filter(isTourStop);
  const stops = placeStops.length >= 2 ? placeStops : zones.map((z) => ({ id: z.id, position: z.position }));
  const tour = tourOrder(stops, start.x, start.z);
  const firstStop = stops.find((p) => p.id === tour[0]);
  if (firstStop && config.start?.yaw === undefined) {
    const leg = findPath(nav.grid, [start.x, start.z], firstStop.position);
    const next = leg?.[1];
    if (next && Math.hypot(next[0] - start.x, next[1] - start.z) > 0.05) start.yaw = Math.atan2(-(next[0] - start.x), -(next[1] - start.z));
  }

  // 4. Produce web assets.
  // Cut below ceiling fans and lights, but never lower than door height.
  const ceiling = floor.ceilingY === null ? robustBounds(soup).max[1] : floor.ceilingY - floor.floorY;
  const cutHeight = Math.max(2.1, Math.min(ceiling - 0.25, 2.4));
  await timed('Normalise scene', () => {
    applyNormalisation(doc, angle, translation);
    if (opts.lighting === 'baked') markUnlit(doc);
  });
  await timed('Remove floating junk', () => removeStrayGeometry(doc, nav.grid), (c) =>
    c.pieces ? `${c.pieces} piece(s), ${c.triangles.toLocaleString()} triangles` : 'none found',
  );
  const surfaces = await collectSurfaces(doc);
  // A first person view from the start point, for the space's card and link previews.
  const cover = await timed('Render cover view', async () => {
    const h = nav.grid.heightAt(...nav.grid.worldToCell(start.x, start.z)) + opts.eyeHeight;
    // Try eight headings from the start and keep the most open one, so the card shows the room, not a wall.
    let bestYaw = start.yaw;
    let bestDepth = -1;
    for (let k = 0; k < 8; k++) {
      const yaw = start.yaw + (k * Math.PI) / 4;
      const probe = await renderViewWithDepth(surfaces, { eye: [start.x, h, start.z], target: [start.x - Math.sin(yaw) * 4, h - 0.35, start.z - Math.cos(yaw) * 4], fovDeg: 78, width: 96, height: 60 });
      let sum = 0;
      for (let y = 10; y < 50; y += 4) for (let x = 6; x < 90; x += 6) {
        const pt = probe.pick(x, y);
        sum += pt ? Math.min(12, Math.hypot(pt[0] - start.x, pt[2] - start.z)) : 2;
      }
      if (sum > bestDepth + 1e-6) {
        bestDepth = sum;
        bestYaw = yaw;
      }
    }
    const fx = -Math.sin(bestYaw), fz = -Math.cos(bestYaw);
    const jpg = await renderView(surfaces, { eye: [start.x, h, start.z], target: [start.x + fx * 4, h - 0.35, start.z + fz * 4], fovDeg: 78, width: 1280, height: 800 });
    return (await import('sharp')).default(jpg).webp({ quality: 80 }).toBuffer();
  }, (b) => formatBytes(b.byteLength));

  // Claude looks around the cleaned scan: reads signs to name rooms, describes each room, and spots
  // useful things (exits, fire extinguishers, boards, water) which become places you can search for.
  let signs: SignResult | null = null;
  const applied = new Set<string>();
  let spotted = 0;
  if (opts.readSigns && zones.length) {
    if (!canReadSigns()) {
      logger.info('No ANTHROPIC_API_KEY set, so room names come from geometry. Set it to let Claude look around.');
    } else {
      signs = await timed(
        'Claude looks around',
        () => readSigns(surfaces, nav.grid, zones, doors).catch((err: Error) => {
          logger.warn(`Claude skipped: ${err.message}. Room names come from geometry.`);
          return null;
        }),
        (r) => (r ? `${r.rooms.map((x) => `${x.name || x.kind} (${x.confidence})`).join(', ')}; spotted ${r.features.length}` : 'skipped'),
      );
      if (signs) {
        renameFromSigns(signs, zones, pois, config, nav.grid, applied);
        for (const reading of signs.rooms) {
          const zone = zones.find((zn) => zn.id === reading.zoneId);
          if (zone && reading.description) zone.description = reading.description;
        }
        spotted = await timed('Place what Claude spotted', () => placeSpotted(signs!, pois, zones, nav.grid, [start.x, start.z], config.excludePlaces), (n) => `${n} place(s)`);
      }
    }
  }

  // Rendered after cleanup and normalisation, so the plan shows the cleaned scan in its final frame.
  const plan = await timed('Render top down plan', () => renderTopDown(doc, { cutHeight, size: 1400 }), (p) =>
    formatBytes(p.png.byteLength),
  );
  await timed('Optimise for web', () => optimise(doc, opts));
  const io = await getIO();
  const glb = await timed('Encode GLB', () => io.writeBinary(doc), (b) => formatBytes(b.byteLength));
  const floorplan = await timed('Render floor plan', () => renderFloorplan(nav.grid, nav.obstacleHeight, opts.headroom));

  // 5. Write output. Asset names carry a content hash so they can be cached forever.
  const outDir = path.resolve(outRoot, config.id);
  const navJson = JSON.stringify(nav.grid.toFile());
  const viewFiles = (signs?.views ?? []).map((v) => ({ file: hashed('view', '.webp', v.image), caption: v.caption, image: v.image }));
  for (const [zoneId, index] of Object.entries(signs?.photos ?? {})) {
    const zone = zones.find((zn) => zn.id === zoneId);
    if (zone && viewFiles[index]) zone.photo = viewFiles[index].file;
  }
  const assets = {
    cover: hashed('cover', '.webp', cover),
    scene: hashed('scene', '.glb', glb),
    plan: hashed('plan', '.webp', plan.png),
    floorplan: hashed('floorplan', '.png', floorplan),
    navGrid: hashed('nav', '.json', navJson),
  };
  const stats = documentStats(doc);
  const ceilingHeight = floor.ceilingY === null ? null : round(floor.ceilingY - floor.floorY);
  const b = robustBounds(soup, 0, 1);

  const manifest: SpaceManifest = SpaceManifestSchema.parse({
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: config.id,
    name: config.name,
    description: config.description,
    credit: config.credit,
    lighting: opts.lighting,
    location: config.location,
    capture: config.capture,
    processedAt: new Date().toISOString(),
    pipelineVersion: PIPELINE_VERSION,
    assets,
    planBounds: Object.fromEntries(Object.entries(plan.bounds).map(([k, v]) => [k, round(v)])),
    bounds: { min: b.min.map((v) => round(v)), max: b.max.map((v) => round(v)) },
    floor: { ceilingHeight, walkableArea: round(nav.walkableArea, 2), footprintArea: round(nav.footprintArea, 2) },
    spawn: { position: [round(start.x), 0, round(start.z)], yaw: round(start.yaw, 4) },
    pois,
    zones,
    signReading: signs
      ? {
          model: SIGN_MODEL,
          views: viewFiles.map(({ file, caption }) => ({ file, caption })),
          rooms: signs.rooms.map((x) => ({ ...x, applied: applied.has(x.zoneId) })),
          spotted,
        }
      : null,
    tour,
    alignment: { rotationDeg: round((angle * 180) / Math.PI, 2), translation: translation.map((v) => round(v, 4)) },
    agent: { eyeHeight: opts.eyeHeight, radius: opts.agentRadius, stepHeight: opts.stepHeight },
    stats: { parts: config.parts.length, ...stats, inputBytes, outputBytes: glb.byteLength },
    timings,
  });

  await timed('Write space', async () => {
    await safeReset(outRoot, outDir);
    await Promise.all([
      fs.writeFile(path.join(outDir, assets.scene), glb),
      fs.writeFile(path.join(outDir, assets.floorplan), floorplan),
      fs.writeFile(path.join(outDir, assets.plan), plan.png),
      fs.writeFile(path.join(outDir, assets.cover), cover),
      ...viewFiles.map((v) => fs.writeFile(path.join(outDir, v.file), v.image)),
      fs.writeFile(path.join(outDir, assets.navGrid), navJson),
      fs.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n'),
    ]);
    await upsertIndex(outRoot, manifest);
  }, () => path.relative(process.env.INIT_CWD ?? process.cwd(), outDir));

  return { manifest, outDir };
}

function hashed(name: string, ext: string, data: Uint8Array | string): string {
  return `${name}.${createHash('sha256').update(data).digest('hex').slice(0, 10)}${ext}`;
}

/** Empties a space's output folder, refusing to touch anything outside the output root. */
async function safeReset(outRoot: string, outDir: string) {
  const rel = path.relative(path.resolve(outRoot), outDir);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Refusing to write outside ${outRoot}`);
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });
}

export async function readIndex(outRoot: string): Promise<SpaceIndex> {
  try {
    return SpaceIndexSchema.parse(JSON.parse(await fs.readFile(path.join(outRoot, 'index.json'), 'utf8')));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { spaces: [] };
    throw err;
  }
}

async function upsertIndex(outRoot: string, manifest: SpaceManifest) {
  const index = await readIndex(outRoot);
  const spaces = index.spaces.filter((s) => s.id !== manifest.id);
  spaces.push(summarize(manifest));
  spaces.sort((a, b) => a.name.localeCompare(b.name));
  await fs.writeFile(path.join(outRoot, 'index.json'), JSON.stringify({ spaces }, null, 2) + '\n');
}

/**
 * Levels and squares every scan on its own, then registers each one against everything placed so far
 * (see analysis/register.ts). Returns the parts with positions and headings filled in. A part that
 * cannot be matched is set beside the others with a warning, so the run still finishes.
 */
async function autoStitch(inputDir: string, input: SpaceConfig['parts'], logger: Logger) {
  const levelled: { part: SpaceConfig['parts'][number]; angle: number; floorY: number; map: PlanMap }[] = [];
  for (const part of input) {
    const single = await loadParts(inputDir, [{ ...part, position: [0, 0, 0], rotationY: 0 }]);
    const soup = extractTriangles(single);
    const floor = detectFloor(soup);
    const align = detectWallAlignment(soup);
    const angle = align.confidence >= 0.15 ? align.angle : 0;
    transformSoup(soup, angle, [0, -floor.floorY, 0]);
    levelled.push({ part, angle, floorY: floor.floorY, map: planMap(soup) });
  }
  const first = levelled[0]!;
  let base = first.map;
  const out = [{ ...first.part, position: [0, -first.floorY, 0] as [number, number, number], rotationY: (first.angle * 180) / Math.PI }];
  const notes: string[] = [];
  let spill = 0;
  for (const l of levelled.slice(1)) {
    const p = register(base, l.map);
    if (!p) {
      logger.warn(`Could not find where ${l.part.file} overlaps the others; placed it beside them. Rescan with the shared doorway, or set its position in space.json.`);
      spill += 1;
      let maxX = -Infinity;
      for (let i = 0; i < base.walls.length; i += 2) maxX = Math.max(maxX, base.walls[i]!);
      const shift = { angle: 0, dx: maxX + 2 + spill, dz: 0, agreement: 0, conflict: 0 };
      base = mergeMaps(base, l.map, shift);
      out.push({ ...l.part, position: [shift.dx, -l.floorY, 0], rotationY: (l.angle * 180) / Math.PI });
      notes.push(`${l.part.file} not matched`);
      continue;
    }
    base = mergeMaps(base, l.map, p);
    out.push({ ...l.part, position: [p.dx, -l.floorY, p.dz], rotationY: ((l.angle + p.angle) * 180) / Math.PI });
    notes.push(`${l.part.file} ${Math.round(p.agreement * 100)}% walls agree`);
  }
  return { parts: out, summary: notes.join(', ') };
}

/**
 * Turns what Claude spotted into places: each goes on the nearest open floor in its room, as long as a
 * route reaches it from the start and nothing with the same name is already within 1.5 m.
 */
function placeSpotted(
  signs: SignResult,
  pois: SpaceManifest['pois'],
  zones: SpaceManifest['zones'],
  grid: import('@namma/core').NavGrid,
  from: [number, number],
  excluded: string[],
): number {
  const ids = new Set(pois.map((p) => p.id));
  let added = 0;
  for (const f of signs.features) {
    const zone = zones.find((zn) => zn.id === f.zoneId);
    const cell = nearestPassable(grid, f.point[0], f.point[2]);
    if (!zone || !cell) continue;
    const [x, z] = grid.cellToWorld(cell[0], cell[1]);
    if (Math.hypot(x - f.point[0], z - f.point[2]) > 2.5) continue;
    if (excluded.some((x) => f.label.toLowerCase().includes(x.toLowerCase()))) continue;
    if (pois.some((p) => p.name.toLowerCase() === f.label.toLowerCase() && Math.hypot(p.position[0] - x, p.position[1] - z) < 1.5)) continue;
    if (!findPath(grid, from, [x, z])) continue;
    let id = slug(f.label) || 'place';
    for (let k = 2; ids.has(id); k++) id = `${slug(f.label)}-${k}`;
    ids.add(id);
    pois.push({
      id,
      name: f.label,
      category: f.category,
      description: `Spotted by Claude in ${zone.name}`,
      position: [round(x), round(z)],
      source: 'claude',
      anchor: [round(f.point[0]), round(f.point[1]), round(f.point[2])],
    });
    added++;
  }
  return added;
}

const GENERIC = /^(Room|Corridor|Hall|Lecture hall)( \d+)?$/;

/**
 * Applies sign readings: a legible name (medium or high confidence) renames the room; otherwise a
 * confident room type replaces a generic shape based name. Rooms named in space.json are never touched.
 * Door and place names that mention a renamed room are updated to match.
 */
function renameFromSigns(
  signs: SignResult,
  zones: SpaceManifest['zones'],
  pois: { name: string; description: string }[],
  config: SpaceConfig,
  grid: import('@namma/core').NavGrid,
  applied: Set<string>,
) {
  const fixed = new Set(config.zones.map((z) => zones[grid.zoneAt(z.at[0], z.at[1], 10)]?.id).filter(Boolean));
  const taken = new Set(zones.map((z) => z.name));
  for (const reading of signs.rooms) {
    const zone = zones.find((z) => z.id === reading.zoneId);
    if (!zone || fixed.has(zone.id) || reading.confidence === 'low') continue;
    // Without a legible name, a room type only replaces a generic name when it says more than "Room".
    let next = reading.name || (GENERIC.test(zone.name) && reading.kind && reading.kind !== 'Room' ? reading.kind : '');
    if (!next || next === zone.name) {
      if (reading.kind && reading.kind !== 'Room') zone.category = reading.kind;
      continue;
    }
    for (let k = 2; taken.has(next) && next !== zone.name; k++) next = `${reading.name || reading.kind} ${k}`;
    const old = zone.name;
    const pattern = new RegExp(`\\b${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    for (const p of pois) {
      p.name = p.name.replace(pattern, next);
      p.description = p.description.replace(pattern, next);
    }
    taken.delete(old);
    taken.add(next);
    zone.name = next;
    if (reading.kind) zone.category = reading.kind;
    applied.add(zone.id);
  }
}
