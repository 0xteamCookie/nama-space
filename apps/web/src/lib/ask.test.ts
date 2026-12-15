import { describe, expect, it } from 'vitest';
import { looksLikeQuestion } from './ask';

describe('looksLikeQuestion', () => {
  it('treats names as search and sentences as questions', () => {
    expect(looksLikeQuestion('classroom')).toBe(false);
    expect(looksLikeQuestion('room 920')).toBe(false);
    expect(looksLikeQuestion('where is the exit')).toBe(true);
    expect(looksLikeQuestion('fire extinguisher?')).toBe(true);
    expect(looksLikeQuestion('I need to charge my phone')).toBe(true);
    expect(looksLikeQuestion('nearest washroom')).toBe(true);
  });
});
