export interface SearchItem {
  id: string;
  name: string;
  category: string;
  /** Name of the room the item is in, so "classroom" also finds places inside the classroom. */
  zone?: string;
}

export interface SearchHit<T extends SearchItem> {
  item: T;
  score: number;
}

/**
 * Ranks places for a query. Every query word must match something (name, type or room), and words can be
 * prefixes ("corr"), inside a word ("room" in "classroom") or carry a typo ("clasroom"). Name matches
 * outrank type and room matches, and a name that starts with the whole query wins outright.
 */
export function searchPlaces<T extends SearchItem>(items: T[], query: string): SearchHit<T>[] {
  const q = words(query);
  if (q.length === 0) return items.map((item) => ({ item, score: 0 }));
  const hits: SearchHit<T>[] = [];
  const full = normalise(query);
  for (const item of items) {
    const fields: [string[], number][] = [
      [words(item.name), 1],
      [words(item.category), 0.6],
      [words(item.zone ?? ''), 0.5],
    ];
    let total = 0;
    let matched = true;
    for (const qw of q) {
      let best = 0;
      for (const [ws, weight] of fields) for (const w of ws) best = Math.max(best, wordScore(qw, w) * weight);
      if (best === 0) {
        matched = false;
        break;
      }
      total += best;
    }
    if (!matched) continue;
    let score = total / q.length;
    const name = normalise(item.name);
    if (name === full) score += 0.8;
    else if (name.startsWith(full)) score += 0.5;
    hits.push({ item, score });
  }
  // Ties go to the shorter, more specific name ("Classroom" before "Classroom entrance").
  return hits.sort((a, b) => b.score - a.score || a.item.name.length - b.item.name.length);
}

function wordScore(q: string, w: string): number {
  if (w === q) return 1.2;
  if (w.startsWith(q)) return 1;
  if (q.length >= 3 && w.includes(q)) return 0.75;
  if (q.length >= 4) {
    // One typo, allowing for the word still being typed: compare against a prefix of the same length too.
    const tolerance = q.length >= 7 ? 2 : 1;
    if (editDistance(q, w) <= tolerance || editDistance(q, w.slice(0, q.length)) <= tolerance) return 0.6;
  }
  if (q.length >= 3 && isSubsequence(q, w)) return 0.35;
  return 0;
}

export function normalise(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function words(s: string): string[] {
  const n = normalise(s);
  return n ? n.split(' ') : [];
}

function isSubsequence(q: string, w: string): boolean {
  let i = 0;
  for (const c of w) if (c === q[i]) i++;
  return i === q.length;
}

export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}
