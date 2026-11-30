import { describe, expect, it } from 'vitest';
import { editDistance, searchPlaces, type SearchItem } from './search.ts';

const items: SearchItem[] = [
  { id: 'a', name: 'Corridor, west end', category: 'Corridor', zone: 'Corridor' },
  { id: 'b', name: 'Corridor, east end', category: 'Corridor', zone: 'Corridor' },
  { id: 'c', name: 'Classroom entrance', category: 'Doorway', zone: 'Classroom' },
  { id: 'd', name: 'Front of classroom', category: 'Room', zone: 'Classroom' },
  { id: 'e', name: 'Classroom', category: 'Room' },
];
const ids = (q: string) => searchPlaces(items, q).map((h) => h.item.id);

describe('searchPlaces', () => {
  it('matches prefixes and multiple words', () => {
    expect(ids('corr west')[0]).toBe('a');
    expect(ids('east')).toEqual(['b']);
  });

  it('ranks the place whose name starts with the query first', () => {
    expect(ids('classroom')[0]).toBe('e');
    expect(ids('classroom')).toContain('d');
  });

  it('forgives typos', () => {
    expect(ids('clasroom')[0]).toBe('e');
    expect(ids('entrnce')).toContain('c');
  });

  it('finds places by type and by the room they are in', () => {
    expect(ids('doorway')).toEqual(['c']);
    expect(ids('front classroom')[0]).toBe('d');
  });

  it('returns nothing for unrelated words and everything for an empty query', () => {
    expect(ids('kitchen')).toEqual([]);
    expect(ids('  ')).toHaveLength(items.length);
  });

  it('computes edit distance', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('', 'abc')).toBe(3);
  });
});
