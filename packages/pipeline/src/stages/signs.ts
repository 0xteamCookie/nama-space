import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import sharp from 'sharp';
import type { Document } from '@gltf-transform/core';
import type { NavGrid, Zone } from '@namma/core';
import { collectSurfaces } from './surfaces.ts';
import { renderView } from './views.ts';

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
}

export interface SignResult {
  views: SignView[];
  rooms: RoomReading[];
}

const Reading = z.object({
  rooms: z.array(
    z.object({
      zone_id: z.string(),
      name: z.string(),
      kind: z.string(),
      evidence: z.string(),
      confidence: z.enum(['high', 'medium', 'low']),
    }),
  ),
});

/** Whether the pipeline can call the Claude API on this machine. */
export function canReadSigns(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/**
 * Names rooms from what is written on their walls and doors. For every room the pipeline photographs
 * the scan from inside: from each doorway (looking at the door from both sides, where room plates
 * usually are) and four looks around from the room's most open point. All photos go to Claude in one
 * request with a caption saying where each was taken, and it returns a name, a room type, the exact
 * text it read, and how sure it is.
 */
export async function readSigns(doc: Document, grid: NavGrid, zones: Zone[], doors: { position: [number, number]; between: [string, string] }[]): Promise<SignResult> {
  const surfaces = await collectSurfaces(doc);
  const eye = 1.55;
  const floorAt = (x: number, zz: number) => grid.heightAt(...grid.worldToCell(x, zz));
  const shots: { caption: string; jpg: Buffer }[] = [];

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
      shots.push({
        caption: `standing in ${zoneName} close to the doorway into ${other}, looking at the door and the wall beside it`,
        jpg: await renderView(surfaces, { eye: [x, h + eye, zz], target: [door.position[0], h + 1.5, door.position[1]], fovDeg: 80, width: 1280, height: 960 }),
      });
      shots.push({
        caption: `same spot in ${zoneName}, looking up at the area above and beside the doorway into ${other}`,
        jpg: await renderView(surfaces, { eye: [x, h + eye, zz], target: [door.position[0], h + 2.2, door.position[1]], fovDeg: 95, width: 1280, height: 960 }),
      });
      const fx = door.position[0] + dx * 2.6;
      const fz = door.position[1] + dz * 2.6;
      shots.push({
        caption: `standing in ${zoneName} a few steps back from the doorway into ${other}, wider view`,
        jpg: await renderView(surfaces, { eye: [fx, floorAt(fx, fz) + eye, fz], target: [door.position[0], h + 1.8, door.position[1]], fovDeg: 75, width: 1280, height: 960 }),
      });
      // Scans often hold a ghost (the person scanning) right in front of a door; angled views see past it.
      for (const turn of [0.7, -0.7]) {
        const c = Math.cos(turn);
        const sn = Math.sin(turn);
        const ox = door.position[0] + (c * dx + sn * dz) * 2.2;
        const oz = door.position[1] + (-sn * dx + c * dz) * 2.2;
        shots.push({
          caption: `standing in ${zoneName} off to the ${turn > 0 ? 'left' : 'right'} of the doorway into ${other}, angled view of the door and the plates around it`,
          jpg: await renderView(surfaces, { eye: [ox, floorAt(ox, oz) + eye, oz], target: [door.position[0], h + 1.9, door.position[1]], fovDeg: 75, width: 1280, height: 960 }),
        });
      }
    }
  }
  const dirs: [string, number, number][] = [['north', 0, -1], ['east', 1, 0], ['south', 0, 1], ['west', -1, 0]];
  for (const zone of zones.slice(0, 8)) {
    const [x, zz] = zone.position;
    const h = floorAt(x, zz);
    for (const [label, dx, dz] of dirs) {
      shots.push({
        caption: `standing in the middle of the room currently called "${zone.name}", looking ${label}`,
        jpg: await renderView(surfaces, { eye: [x, h + eye, zz], target: [x + dx * 3, h + 1.5, zz + dz * 3], fovDeg: 85, width: 960, height: 720 }),
      });
    }
  }
  const used = shots.slice(0, 32);

  const content: Anthropic.ContentBlockParam[] = [];
  used.forEach((s, i) => {
    content.push({ type: 'text', text: `Image ${i + 1}: ${s.caption}.` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.jpg.toString('base64') } });
  });
  content.push({
    type: 'text',
    text: [
      'Rooms to name (zone_id: current name, type guessed from shape, floor area):',
      ...zones.map((zn) => `- ${zn.id}: ${zn.name}, ${zn.category}, ${Math.round(zn.area)} m2`),
      '',
      'For each room, give the name a visitor would use to find it. Prefer text you can actually read on signs, door plates or room numbers.',
      'A plate beside or above a door, seen from a corridor, usually names the room behind that door.',
      'If nothing is legible, leave name empty and choose kind from what the room contains: rows of desks is a Classroom, tiered seating a Lecture hall, long and narrow a Corridor, sinks or toilets a Washroom, benches with equipment a Lab, open space at an entrance a Lobby, otherwise Room.',
      'Quote any sign text exactly in evidence, and say which image it is in. Use high confidence only for clearly legible text.',
    ].join('\n'),
  });

  const client = new Anthropic();
  const response = await client.messages.parse({
    model: SIGN_MODEL,
    max_tokens: 16000,
    output_config: { effort: 'medium', format: zodOutputFormat(Reading) },
    system:
      'You name rooms in 3D reconstructions of real buildings. The images are rendered from inside a phone scan, so some surfaces are blurry, stretched or missing. Report only text that is actually legible; never invent room numbers.',
    messages: [{ role: 'user', content }],
  });
  if (response.stop_reason === 'refusal' || !response.parsed_output) {
    throw new Error(`sign reading returned no result (stop reason ${response.stop_reason})`);
  }

  const views = await Promise.all(
    used.slice(0, 12).map(async (s) => ({ caption: s.caption, image: await sharp(s.jpg).resize(640).webp({ quality: 80 }).toBuffer() })),
  );
  const known = new Set(zones.map((zn) => zn.id));
  return {
    views,
    rooms: response.parsed_output.rooms
      .filter((r) => known.has(r.zone_id))
      .map((r) => ({ zoneId: r.zone_id, name: r.name.trim(), kind: r.kind.trim(), evidence: r.evidence.trim(), confidence: r.confidence })),
  };
}
