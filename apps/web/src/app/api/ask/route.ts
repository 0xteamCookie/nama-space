import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { SpaceManifestSchema, type SpaceManifest } from '@namma/core';

export const ASK_MODEL = 'claude-opus-5-5';

const Body = z.object({
  spaceId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  question: z.string().trim().min(2).max(300),
  /** Id of the room the visitor is standing in. */
  here: z.string().max(80).nullable().optional(),
  /** Walking distance in metres from the visitor to each place, measured by the viewer. */
  distances: z.record(z.string().max(80), z.number().nonnegative().max(10000).nullable()).optional(),
});

const Answer = z.object({
  answer: z.string(),
  destination_id: z.string().nullable(),
  related_ids: z.array(z.string()),
});

export interface AskResponse {
  answer: string;
  destination: string | null;
  related: string[];
}

// Best effort per instance limit, so a public page cannot run up the bill.
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 12;
}

const manifests = new Map<string, SpaceManifest>();
async function loadManifest(origin: string, id: string): Promise<SpaceManifest | null> {
  const cached = manifests.get(id);
  if (cached) return cached;
  // Spaces are static files on the CDN, so read them over HTTP rather than from the function's disk.
  const res = await fetch(new URL(`/spaces/${id}/manifest.json`, origin));
  if (!res.ok) return null;
  const m = SpaceManifestSchema.parse(await res.json());
  manifests.set(id, m);
  return m;
}

/**
 * "Ask" in the viewer: a visitor's question in their own words ("where can I fill my bottle?",
 * "is there a fire extinguisher near me?") is answered by Claude from this space's rooms and places,
 * including what Claude itself spotted in the scan, and walking distances from where the visitor stands.
 * The answer names one place to go, which the viewer turns into a route.
 */
export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    return Response.json({ error: 'Ask is not configured on this deployment' }, { status: 503 });
  }
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (limited(ip)) return Response.json({ error: 'Too many questions, wait a minute' }, { status: 429 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Bad request' }, { status: 400 });
  const { spaceId, question, here, distances = {} } = parsed.data;

  const m = await loadManifest(new URL(request.url).origin, spaceId).catch(() => null);
  if (!m) return Response.json({ error: 'Unknown space' }, { status: 404 });

  const roomOf = (id: string) => m.zones.find((z) => z.id === id)?.name;
  const dist = (id: string) => {
    const d = distances[id];
    return d === undefined ? 'distance unknown' : d === null ? 'no walkable route' : `${Math.round(d)} m walk`;
  };
  const zoneAt = (p: [number, number]) =>
    m.zones.reduce<{ name: string; d: number } | null>((best, z) => {
      const d = Math.hypot(z.position[0] - p[0], z.position[1] - p[1]);
      return !best || d < best.d ? { name: z.name, d } : best;
    }, null)?.name;
  const context = [
    `Space: ${m.name}${m.location ? `, ${m.location}` : ''}.`,
    `The visitor is standing in: ${here ? roomOf(here) ?? 'unknown' : 'unknown'}.`,
    '',
    'Rooms (id | name | type | floor area | walking distance | description):',
    ...m.zones.map((z) => `${z.id} | ${z.name} | ${z.category} | ${Math.round(z.area)} m2 | ${dist(z.id)} | ${z.description || 'no description'}`),
    '',
    'Places (id | name | type | room | walking distance | note):',
    ...m.pois.map((p) => `${p.id} | ${p.name} | ${p.category} | ${zoneAt(p.position) ?? '?'} | ${dist(p.id)} | ${p.description || ''}`),
  ].join('\n');

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: ASK_MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(Answer) },
      system: [
        'You are the guide inside a 3D walkthrough of a real indoor space. Answer the visitor using only the rooms and places listed; never invent places that are not listed.',
        'Reply in one or two short plain sentences, as a helpful person standing next to them would. Mention the walking distance when it helps.',
        'Set destination_id to the single best room or place id to walk to, or null if nothing listed fits. When several fit, pick the nearest by walking distance.',
        'Put up to three other relevant ids in related_ids. If nothing fits, say so plainly and suggest the closest useful alternative.',
      ].join(' '),
      messages: [{ role: 'user', content: `${context}\n\nVisitor: ${question}` }],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return Response.json({ error: 'No answer for that question' }, { status: 422 });
    }
    const ids = new Set([...m.zones.map((z) => z.id), ...m.pois.map((p) => p.id)]);
    const out = response.parsed_output;
    const body: AskResponse = {
      answer: out.answer.trim(),
      destination: out.destination_id && ids.has(out.destination_id) ? out.destination_id : null,
      related: out.related_ids.filter((id) => ids.has(id) && id !== out.destination_id).slice(0, 3),
    };
    return Response.json(body);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return Response.json({ error: 'Busy, try again in a moment' }, { status: 429 });
    if (err instanceof Anthropic.APIError) return Response.json({ error: 'Ask is unavailable right now' }, { status: 502 });
    return Response.json({ error: 'Ask is unavailable right now' }, { status: 502 });
  }
}
