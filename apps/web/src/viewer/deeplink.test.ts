import { describe, expect, it } from 'vitest';
import { formatPoseHash, parsePoseHash } from './deeplink.ts';

describe('pose deep links', () => {
  it('round trips a pose', () => {
    const hash = formatPoseHash({ x: 1.234, z: -0.5, yaw: Math.PI / 2 });
    expect(hash).toBe('#at=1.23,-0.50,90');
    const p = parsePoseHash(hash)!;
    expect(p.x).toBeCloseTo(1.23);
    expect(p.z).toBeCloseTo(-0.5);
    expect(p.yaw).toBeCloseTo(Math.PI / 2);
  });

  it('normalises negative yaw into 0..359 degrees', () => {
    expect(formatPoseHash({ x: 0, z: 0, yaw: -Math.PI / 2 })).toBe('#at=0.00,0.00,270');
  });

  it('accepts a missing yaw and rejects junk', () => {
    expect(parsePoseHash('#at=2,3')).toEqual({ x: 2, z: 3, yaw: 0 });
    expect(parsePoseHash('#foo')).toBeNull();
    expect(parsePoseHash('')).toBeNull();
  });
});
