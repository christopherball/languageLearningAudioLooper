import { describe, expect, it } from 'vitest';
import { normalizePlaybackRate } from '../../src/lib/playback';

describe('playback helpers', () => {
  it('snaps near-1 playback rates back to an exact 1x', () => {
    expect(normalizePlaybackRate(1)).toBe(1);
    expect(normalizePlaybackRate(1.0000001)).toBe(1);
    expect(normalizePlaybackRate(0.9999999)).toBe(1);
  });

  it('clamps playback rates into the supported slider range', () => {
    expect(normalizePlaybackRate(0.1)).toBe(0.5);
    expect(normalizePlaybackRate(1.8)).toBe(1.5);
  });

  it('rounds playback rates to stable two-decimal values', () => {
    expect(normalizePlaybackRate(0.7549999)).toBe(0.75);
    expect(normalizePlaybackRate(1.2499999)).toBe(1.25);
  });
});
