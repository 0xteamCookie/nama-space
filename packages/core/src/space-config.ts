import { z } from 'zod';

const Vec3 = z.tuple([z.number(), z.number(), z.number()]);

/**
 * One captured scan. Multi room spaces are stitched by listing several parts,
 * each placed with a position (metres) and a rotation about the vertical axis (degrees).
 */
export const ScanPartSchema = z.object({
  file: z.string(),
  /** Where the part sits (metres). Leave out on every part but the first to have the pipeline stitch it automatically. */
  position: Vec3.optional(),
  rotationY: z.number().default(0),
  /** Uniform scale to metres, for models authored in other units (centimetres = 0.01). Scans are already metric. */
  scale: z.number().positive().default(1),
});

export const PipelineOptionsSchema = z.object({
  /** Longest texture edge in the output. Large atlases are the main cost on mobile GPUs. */
  maxTextureSize: z.number().int().min(256).max(8192).default(4096),
  textureQuality: z.number().int().min(1).max(100).default(85),
  /** Fraction of triangles to keep, 1 keeps everything. */
  simplifyRatio: z.number().min(0.05).max(1).default(1),
  /** Rotate the scan so its dominant walls line up with the X and Z axes. */
  autoAlign: z.boolean().default(true),
  /**
   * "baked" for phone scans, whose textures already hold the real lighting (rendered unlit).
   * "lit" for modelled interiors with PBR materials, which the viewer lights itself.
   */
  lighting: z.enum(['baked', 'lit']).default('baked'),
  /** Navigation grid resolution in metres. */
  cellSize: z.number().min(0.02).max(0.5).default(0.1),
  eyeHeight: z.number().default(1.6),
  agentRadius: z.number().default(0.2),
  /** Anything below this height above the floor can be walked over. */
  stepHeight: z.number().default(0.25),
  /** When no POIs are configured, place waypoints automatically (corridor ends, far corners, middle). */
  autoWaypoints: z.boolean().default(true),
  /** Add doors between rooms, ways out of the captured area and stairs as searchable places. */
  autoLandmarks: z.boolean().default(true),
  /** Photograph each room inside the scan and ask Claude to read signs and name rooms (needs ANTHROPIC_API_KEY). */
  readSigns: z.boolean().default(true),
  /** Anything above this height does not block walking (lamps, ceiling fans). */
  headroom: z.number().default(1.9),
});

export const SpaceConfigSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'id must be lowercase letters, digits and hyphens'),
  name: z.string().min(1),
  description: z.string().default(''),
  location: z.string().default(''),
  /** Attribution for third party models, shown wherever the space is listed. Empty for our own captures. */
  credit: z.string().default(''),
  capture: z
    .object({
      device: z.string().default(''),
      app: z.string().default(''),
      mode: z.string().default(''),
      capturedAt: z.string().default(''),
    })
    .default({ device: '', app: '', mode: '', capturedAt: '' }),
  parts: z.array(ScanPartSchema).min(1),
  /**
   * Where visitors start, in processed space coordinates (metres). Use the spot the capture began,
   * an entrance or a corner. Without a yaw (degrees, 0 looks along -Z) the start faces the first tour
   * leg. Without a start the most open spot is used.
   */
  /**
   * Names for automatically detected rooms: the zone containing each `at` point (x, z in metres) gets
   * that name. Zones without a name are called "Room 1", "Corridor 1" and so on from their shape.
   */
  zones: z
    .array(z.object({ name: z.string().min(1), category: z.string().optional(), at: z.tuple([z.number(), z.number()]) }))
    .default([]),
  start: z
    .object({
      position: z.tuple([z.number(), z.number()]),
      yaw: z.number().optional(),
    })
    .optional(),
  /**
   * Named places. Positions are in the processed space's coordinates (metres, floor plane x and z),
   * which the viewer shows in its info panel and at the bottom of the screen in debug mode.
   */
  pois: z
    .array(
      z.object({
        name: z.string().min(1),
        category: z.string().default('Place'),
        description: z.string().default(''),
        position: z.tuple([z.number(), z.number()]),
      }),
    )
    .default([]),
  /**
   * Automatic places to leave out: any found place (door, stairs, open end, or something Claude spotted)
   * whose name contains one of these strings, ignoring case. For fixing a venue quickly on the day.
   */
  excludePlaces: z.array(z.string().min(1)).default([]),
  options: PipelineOptionsSchema.default(PipelineOptionsSchema.parse({})),
});

export type ScanPart = z.infer<typeof ScanPartSchema>;
export type PipelineOptions = z.infer<typeof PipelineOptionsSchema>;
export type SpaceConfig = z.infer<typeof SpaceConfigSchema>;
export type SpaceConfigInput = z.input<typeof SpaceConfigSchema>;
