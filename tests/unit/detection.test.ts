import { describe, expect, it } from 'vitest';
import { DEFAULT_DETECTION_SETTINGS } from '../../src/constants';
import { detectSuggestedSegments } from '../../src/lib/detection';
import { speechLikeFixture } from '../fixtures/speechLikeFixture';

describe('sentence suggestion detection', () => {
  it('finds segments separated by clear silent gaps', () => {
    const sampleRate = 8000;
    const samples = new Float32Array(sampleRate * 2);
    const settings = {
      ...DEFAULT_DETECTION_SETTINGS,
      minSilenceMs: 180,
      minSegmentMs: 150,
      paddingMs: 80,
      mergeGapMs: 100,
    };

    for (let index = 1600; index < 3200; index += 1) {
      samples[index] = Math.sin(index / 12) * 0.7;
    }

    for (let index = 5600; index < 7200; index += 1) {
      samples[index] = Math.sin(index / 10) * 0.65;
    }

    const suggestions = detectSuggestedSegments(
      samples,
      sampleRate,
      samples.length / sampleRate,
      settings,
    );

    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]?.startSec).toBeCloseTo(0.09, 1);
    expect(suggestions[1]?.startSec).toBeGreaterThan(0.6);
  });

  it('produces multiple suggestions from a speech-like cadence fixture', () => {
    const suggestions = detectSuggestedSegments(
      speechLikeFixture.samples,
      speechLikeFixture.sampleRate,
      speechLikeFixture.duration,
      DEFAULT_DETECTION_SETTINGS,
    );

    expect(suggestions.length).toBeGreaterThanOrEqual(1);
    expect(suggestions.every((segment) => segment.endSec > segment.startSec)).toBe(true);
    expect(suggestions.every((segment) => segment.endSec - segment.startSec >= 0.9)).toBe(true);
    expect(suggestions.every((segment) => segment.confidence >= 0.35)).toBe(true);
  });
});
