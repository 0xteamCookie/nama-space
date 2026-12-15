import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import sharp from 'sharp';
import type { Document } from '@gltf-transform/core';
import type { NavGrid, Zone } from '@namma/core';
import type { Surface } from './surfaces.ts';
import { renderViewWithDepth, type RenderedView } from './views.ts';

export const SIGN_MODEL = 'claude-opus-5-5';

export interface SignView {
  caption: string;
  image: Buffer; // WebP for publishing
}

export interface RoomReading {
  zoneId: string;
  name: string;
  kind: string;
  evidence: string;
  confidence: 'high' | 'medium' | 'low';
  /** One sentence for a visitor: what the room is and what is in it. */
  description: string;
}

/** Something useful Claude spotted, placed in the room through the depth of the photo it was seen in. */
export interface SpottedFeature {
  label: string;
  category: FeatureCategory;
  zoneId: string;
  /** Where it is: world x, y (height) and z. */
  point: [number, number, number];
  image: number;
}

export interface SignResult {
  views: SignView[];
  rooms: RoomReading[];
  features: SpottedFeature[];
  /** For each room, the index into views of the photo that shows it best. */
  photos: Record<string, number>;
}

export const FEATURE_CATEGORIES = [
  'Exit',
  'Fire safety',
  'Whiteboard',
  'Screen',
  'Water',
  'Washroom',
  'Stairs',
  'Lift',
  'Notice board',
  'Seating',
  'Desk',
  'Computer',
  'Power',
  'Bed',
  'Kitchen',
  'Other',
] as const;
export type FeatureCategory = (typeof FEATURE_CATEGORIES)[number];

const Reading = z.object({
  rooms: z.array(
    z.object({
      zone_id: z.string(),
      name: z.string(),
      kind: z.string(),
      evidence: z.string(),
      confidence: z.enum(['high', 'medium', 'low']),
      description: z.string(),
      best_image: z.number().int(),
    }),
  ),
  features: z.array(
    z.object({
      label: z.string(),
      category: z.enum(FEATURE_CATEGORIES),
      zone_id: z.string(),
      image: z.number().int(),
      x: z.number(),
      y: z.number(),
    }),
  ),
});

/** Whether the pipeline can call the Claude API on this machine. */
export function canReadSigns(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/**
 * Claude looks around the scan. For every room the pipeline photographs the scan from inside: from each
 * doorway (looking at the door from both sides, where room plates usually are) and four looks around
 * from the room's most open point. All photos go to Claude in one request with a caption saying where
 * each was taken. It returns, for each room, a name, a type, the sign text it read and how sure it is,
 * plus a one line description; and a list of things a visitor would look for (exits, fire extinguishers,
 * boards, water), each as a pixel in one photo. The depth buffer of that photo turns the pixel into a
 * point in the room, so every object becomes a searchable, routable place.
 */
export async function readSigns(
  surfaces: Surface[],
  grid: NavGrid,
  zones: Zone[],
  doors: { position: [number, number]; between: [string, string] }[],
): Promise<SignResult> {
  const eye = 1.55;
  const floorAt = (x: number, zz: number) => grid.heightAt(...grid.worldToCell(x, zz));
  const shots: { caption: string; view: RenderedView }[] = [];
  const shoot = async (caption: string, cam: Parameters<typeof renderViewWithDepth>[1]) => {
    shots.push({ caption, view: await renderViewWithDepth(surfaces, cam) });
  };

  // Room interiors first: they carry most objects, and the cap below cuts from the end.
  const dirs: [string, number, number][] = [['north', 0, -1], ['east', 1, 0], ['south', 0, 1], ['west', -1, 0]];
  for (const zone of zones.slice(0, 6)) {
    const [x, zz] = zone.position;
    const h = floorAt(x, zz);
    for (const [label, dx, dz] of dirs) {
      await shoot(`standing in the middle of the room currently called "${zone.name}" (${zone.id}), looking ${label}`, {
        eye: [x, h + eye, zz], target: [x + dx * 3, h + 1.4, zz + dz * 3], fovDeg: 90, width: 1024, height: 768,
      });
    }
  }
  for (const door of doors.slice(0, 3)) {
    for (const zoneName of door.between) {
      const zone = zones.find((zn) => zn.name === zoneName);
      if (!zone) continue;
      const other = door.between.find((n) => n !== zoneName)!;
      let dx = zone.position[0] - door.position[0];
      let dz = zone.position[1] - door.position[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      // Close enough to read a door plate: 1.3 m back, straight on, then angled up for plates above doors.
      const x = door.position[0] + dx * 1.3;
      const zz = door.position[1] + dz * 1.3;
      const h = floorAt(x, zz);
      await shoot(`standing in ${zoneName} (${zone.id}) close to the doorway into ${other}, looking at the door and the wall beside it`, {
        eye: [x, h + eye, zz], target: [door.position[0], h + 1.5, door.position[1]], fovDeg: 80, width: 1280, height: 960,
      });
      await shoot(`same spot in ${zoneName} (${zone.id}), looking up at the area above and beside the doorway into ${other}`, {
        eye: [x, h + eye, zz], target: [door.position[0], h + 2.2, door.position[1]], fovDeg: 95, width: 1280, height: 960,
      });
      // Scans often hold a ghost (the person scanning) right in front of a door; angled views see past it.
      for (const turn of [0.7, -0.7]) {
        const c = Math.cos(turn);
        const sn = Math.sin(turn);
        const ox = door.position[0] + (c * dx + sn * dz) * 2.2;
        const oz = door.position[1] + (-sn * dx + c * dz) * 2.2;
        await shoot(`standing in ${zoneName} (${zone.id}) off to the ${turn > 0 ? 'left' : 'right'} of the doorway into ${other}, angled view of the door and the plates around it`, {
          eye: [ox, floorAt(ox, oz) + eye, oz], target: [door.position[0], h + 1.9, door.position[1]], fovDeg: 75, width: 1280, height: 960,
        });
      }
    }
  }
  const used = shots.slice(0, 36);

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  used.forEach((s, i) => {
    content.push({ type: 'text', text: `Image ${i}: ${s.caption}.` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.view.jpg.toString('base64') } });
  });
  content.push({
    type: 'text',
    text: [
      'Rooms (zone_id: current name, type guessed from shape, floor area):',
      ...zones.map((zn) => `- ${zn.id}: ${zn.name}, ${zn.category}, ${Math.round(zn.area)} m2`),
      '',
      'Task 1, rooms. For each room give the name a visitor would use to find it. Prefer text you can actually read on signs, door plates or room numbers.',
      'A plate beside or above a door, seen from a corridor, usually names the room behind that door.',
      'If nothing is legible, leave name empty and choose kind from what the room contains: rows of desks is a Classroom, tiered seating a Lecture hall, long and narrow a Corridor, sinks or toilets a Washroom, benches with equipment a Lab, open space at an entrance a Lobby, otherwise Room.',
      'Quote any sign text exactly in evidence, and say which image it is in. Use high confidence only for clearly legible text.',
      'Write description as one plain sentence for a visitor, under 20 words, saying what the room is and what is in it (for example: "Classroom with about 40 desks facing a whiteboard and projector screen."). Count things only if you can.',
      'Set best_image to the image number that shows the room best.',
      '',
      'Task 2, features. List things a visitor might look for, each once: exits and exit signs, fire extinguishers and alarms, whiteboards, projector screens and TVs, water coolers, washroom signs, stairs, lifts, notice boards, power sockets, and notable furniture (desks, sofas, beds, kitchen counters).',
      'For each, give the image number it is clearest in and the pixel x and y of its centre in that image (pixels from the top left; images are 1024x768 or 1280x960 as sent). Point at the object itself, not at empty floor in front of it.',
      'Only list what you can actually see. Skip blurry blobs you cannot identify. At most 4 per room and 24 in total. Use short labels like "Fire extinguisher" or "Projector screen".',
    ].join('\n'),
  });

  const client = new Anthropic();
  const response = await client.beta.messages.parse({
    model: SIGN_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: betaZodOutputFormat(Reading) },
    system:
      'You look around 3D reconstructions of real buildings to name rooms and find useful things in them. The images are rendered from inside a phone scan, so some surfaces are blurry, stretched or missing. Report only what is actually visible; never invent room numbers or objects.',
    messages: [{ role: 'user', content }],
  });
  if (response.stop_reason === 'refusal' || !response.parsed_output) {
    throw new Error(`look around returned no result (stop reason ${response.stop_reason})`);
  }
  const out = response.parsed_output;
  const known = new Set(zones.map((zn) => zn.id));

  const features: SpottedFeature[] = [];
  for (const f of out.features) {
    const shot = used[f.image];
    if (!shot) continue;
    const point = shot.view.pick(f.x, f.y);
    if (!point) continue;
    // The room is wherever the point actually is; Claude's guess only fills in when the point is off the floor plan.
    const zi = grid.zoneAt(point[0], point[2], 12);
    const zoneId = zones[zi]?.id ?? (known.has(f.zone_id) ? f.zone_id : '');
    if (!zoneId) continue;
    features.push({ label: f.label.trim(), category: f.category, zoneId, point, image: f.image });
  }

  // Publish each room's best photo, then the first few others, at web size.
  const rooms = out.rooms.filter((r) => known.has(r.zone_id));
  const order: number[] = [];
  for (const r of rooms) if (used[r.best_image] && !order.includes(r.best_image)) order.push(r.best_image);
  for (let i = 0; i < used.length && order.length < 14; i++) if (!order.includes(i)) order.push(i);
  const views = await Promise.all(
    order.map(async (i) => ({ caption: used[i]!.caption, image: await sharp(used[i]!.view.jpg).resize(720).webp({ quality: 80 }).toBuffer() })),
  );
  const photos: Record<string, number> = {};
  for (const r of rooms) if (order.includes(r.best_image)) photos[r.zone_id] = order.indexOf(r.best_image);

  return {
    views,
    photos,
    features,
    rooms: rooms.map((r) => ({
      zoneId: r.zone_id,
      name: r.name.trim(),
      kind: r.kind.trim(),
      evidence: r.evidence.trim(),
      confidence: r.confidence,
      description: r.description.trim(),
    })),
  };
}
