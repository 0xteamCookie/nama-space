import type { Poi } from '@namma/core';

const QUESTION_START = /^(where|how|what|which|who|when|why|is|are|can|could|do|does|any|i need|i want|i'm|im|take me|show me|find me|nearest|closest|near)\b/i;

/** Whether a query reads like a question for Claude rather than a name to look up. */
export function looksLikeQuestion(q: string): boolean {
  const t = q.trim();
  if (!t) return false;
  if (t.endsWith('?')) return true;
  if (QUESTION_START.test(t)) return true;
  return t.split(/\s+/).length >= 4;
}

/**
 * Example questions for the empty ask bar, picked from what this space actually has, so every
 * suggestion leads somewhere real.
 */
export function suggestQuestions(entries: { poi: Poi; kind: string }[]): string[] {
  const cats = new Set(entries.map((e) => e.poi.category));
  const out: string[] = [];
  if (cats.has('Exit') || cats.has('Open end') || cats.has('Doorway')) out.push('Where is the nearest exit?');
  if (cats.has('Fire safety')) out.push('Is there a fire extinguisher nearby?');
  if (cats.has('Water')) out.push('Where can I fill my water bottle?');
  if (cats.has('Washroom')) out.push('Where is the washroom?');
  if (cats.has('Power')) out.push('Where can I charge my laptop?');
  if (cats.has('Whiteboard') || cats.has('Screen')) out.push('Which room has a projector screen?');
  if (cats.has('Kitchen')) out.push('Where can I make tea?');
  if (cats.has('Bed')) out.push('Where can I lie down?');
  const room = entries.find((e) => e.kind === 'room' && e.poi.category !== 'Corridor');
  if (room) out.push(`How do I get to ${room.poi.name}?`);
  out.push('What is in this building?');
  return out.slice(0, 4);
}
