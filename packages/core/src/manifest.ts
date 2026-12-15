import { z } from 'zod';

/** Bumped whenever the manifest shape changes in a way the viewer must know about. */
export const MANIFEST_SCHEMA_VERSION = 1;

const Vec3 = z.tuple([z.number(), z.number(), z.number()]);

export const PoiSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string().default('Place'),
  description: z.string().default(''),
  /** Floor position in normalised space coordinates (metres, x and z). */
  position: z.tuple([z.number(), z.number()]),
  /** Who placed it: named in space.json, found from the geometry, or spotted by Claude in the scan. */
  source: z.enum(['config', 'auto', 'claude']).default('config'),
  /** Where the thing itself is (x, height, z), when it is not on the floor, e.g. a sign on a wall. */
  anchor: Vec3.nullable().default(null),
});
export type Poi = z.infer<typeof PoiSchema>;

/** A room or area of the floor, found automatically by splitting the walkable floor at doorways. */
export const ZoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string().default('Room'),
  /** Floor area in square metres. */
  area: z.number(),
  /** Where to put the zone's name tag and where routes to the zone lead: its most open point. */
  position: z.tuple([z.number(), z.number()]),
  /** One sentence for visitors, written by Claude from photos of the room. */
  description: z.string().default(''),
  /** File name of a photo of the room rendered from the scan, or empty. */
  photo: z.string().default(''),
});
export type Zone = z.infer<typeof ZoneSchema>;

export const SpaceManifestSchema = z.object({
  schemaVersion: z.literal(MANIFEST_SCHEMA_VERSION),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  description: z.string().default(''),
  location: z.string().default(''),
  /** Attribution for third party models; empty for spaces we captured ourselves. */
  credit: z.string().default(''),
  /** How the viewer should light the scene: baked scans render unlit, modelled interiors get lights. */
  lighting: z.enum(['baked', 'lit']).default('baked'),
  capture: z.object({
    device: z.string().default(''),
    app: z.string().default(''),
    mode: z.string().default(''),
    capturedAt: z.string().default(''),
  }),
  processedAt: z.string(),
  pipelineVersion: z.string(),
  /** File names relative to the space folder. */
  assets: z.object({
    scene: z.string(),
    /** Photographic top down render with the ceiling removed. */
    plan: z.string(),
    /** Schematic walkability map rendered from the navigation grid. */
    floorplan: z.string(),
    navGrid: z.string(),
    /** First person view from the start point, used for cards and link previews. */
    cover: z.string().default(''),
  }),
  /** World rectangle covered by the plan image: x left to right, z top to bottom. */
  planBounds: z.object({ minX: z.number(), maxX: z.number(), minZ: z.number(), maxZ: z.number() }),
  /** Axis aligned bounds in metres after normalisation. The floor sits at y = 0. */
  bounds: z.object({ min: Vec3, max: Vec3 }),
  floor: z.object({
    ceilingHeight: z.number().nullable(),
    walkableArea: z.number(),
    footprintArea: z.number(),
  }),
  spawn: z.object({ position: Vec3, yaw: z.number() }),
  /** Named places users can search for, click and be guided to. */
  pois: z.array(PoiSchema).default([]),
  /** Rooms and areas; the nav grid's zone layer maps every floor cell to one of these. */
  zones: z.array(ZoneSchema).default([]),
  /** Room names read from signs by an AI model, with the photos it was shown. Null when not run. */
  signReading: z
    .object({
      model: z.string(),
      views: z.array(z.object({ file: z.string(), caption: z.string() })),
      rooms: z.array(
        z.object({
          zoneId: z.string(),
          name: z.string(),
          kind: z.string(),
          evidence: z.string(),
          confidence: z.enum(['high', 'medium', 'low']),
          applied: z.boolean(),
          description: z.string().default(''),
        }),
      ),
      /** How many places Claude spotted and placed. */
      spotted: z.number().int().default(0),
    })
    .nullable()
    .default(null),
  /** POI ids in guided tour order, starting from the spawn point. */
  tour: z.array(z.string()).default([]),
  /** Transform applied to the raw capture: rotate about Y, then translate. */
  alignment: z.object({
    rotationDeg: z.number(),
    translation: Vec3,
  }),
  agent: z.object({
    eyeHeight: z.number(),
    radius: z.number(),
    stepHeight: z.number(),
  }),
  stats: z.object({
    parts: z.number().int(),
    triangles: z.number().int(),
    vertices: z.number().int(),
    textures: z.number().int(),
    inputBytes: z.number().int(),
    outputBytes: z.number().int(),
  }),
  timings: z.array(z.object({ stage: z.string(), ms: z.number() })),
});

export type SpaceManifest = z.infer<typeof SpaceManifestSchema>;

export const SpaceIndexSchema = z.object({
  spaces: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      location: z.string(),
      processedAt: z.string(),
      walkableArea: z.number(),
      triangles: z.number().int(),
      cover: z.string().default(''),
      rooms: z.number().int().default(0),
      places: z.number().int().default(0),
      aiPlaces: z.number().int().default(0),
      credit: z.string().default(''),
    }),
  ),
});

export type SpaceIndex = z.infer<typeof SpaceIndexSchema>;
export type SpaceSummary = SpaceIndex['spaces'][number];

export function summarize(m: SpaceManifest): SpaceSummary {
  return {
    id: m.id,
    name: m.name,
    description: m.description,
    location: m.location,
    processedAt: m.processedAt,
    walkableArea: m.floor.walkableArea,
    triangles: m.stats.triangles,
    cover: m.assets.cover,
    rooms: m.zones.length,
    places: m.pois.length,
    aiPlaces: m.pois.filter((p) => p.source === 'claude').length,
    credit: m.credit,
  };
}

/** A room as a place: routes to a room lead to its most open point. */
export function zoneToPoi(z: Zone): Poi {
  return { id: z.id, name: z.name, category: z.category, description: z.description || `${Math.round(z.area)} m²`, position: z.position, source: 'auto', anchor: null };
}
