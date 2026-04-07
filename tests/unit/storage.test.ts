import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_DETECTION_SETTINGS } from '../../src/constants';
import {
  createAudioFileKey,
  loadPersistedState,
  savePersistedState,
} from '../../src/lib/storage';

describe('storage helpers', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('creates a stable file fingerprint key', () => {
    expect(
      createAudioFileKey({
        name: 'lesson.mp3',
        size: 2048,
        lastModified: 1700000000000,
      }),
    ).toBe('lesson.mp3:2048:1700000000000');
  });

  it('saves and restores per-file state', () => {
    savePersistedState({
      fileKey: 'lesson.mp3:12:13',
      loopRegion: { startSec: 1, endSec: 3, enabled: true },
      playbackRate: 0.85,
      zoom: 120,
      detectionSettings: {
        silenceThresholdDb: -42,
        minSilenceMs: 260,
        minSegmentMs: 420,
        paddingMs: 100,
        mergeGapMs: 200,
      },
      selectedSegmentId: 'segment-2-1100',
      sectionSource: 'custom',
      customSegments: [
        {
          id: 'segment-1-500',
          label: 'S01 - 00:00.500',
          startSec: 0.5,
          endSec: 1.9,
          confidence: 0.82,
        },
      ],
    });

    expect(loadPersistedState('lesson.mp3:12:13')).toEqual({
      fileKey: 'lesson.mp3:12:13',
      loopRegion: { startSec: 1, endSec: 3, enabled: true },
      playbackRate: 0.85,
      zoom: 120,
      detectionSettings: {
        silenceThresholdDb: -42,
        minSilenceMs: 260,
        minSegmentMs: 420,
        paddingMs: 100,
        mergeGapMs: 200,
      },
      selectedSegmentId: 'segment-2-1100',
      sectionSource: 'custom',
      customSegments: [
        {
          id: 'segment-1-500',
          label: 'S01 - 00:00.500',
          startSec: 0.5,
          endSec: 1.9,
          confidence: 0.82,
        },
      ],
    });
  });

  it('migrates untouched legacy detection defaults to the newer sentence-oriented defaults', () => {
    window.localStorage.setItem(
      'ab-looper:v1:lesson.mp3:12:13',
      JSON.stringify({
        fileKey: 'lesson.mp3:12:13',
        loopRegion: { startSec: 0, endSec: 3, enabled: false },
        playbackRate: 1,
        zoom: 80,
        detectionSettings: {
          silenceThresholdDb: -38,
          minSilenceMs: 220,
          minSegmentMs: 320,
          paddingMs: 110,
          mergeGapMs: 180,
        },
        selectedSegmentId: null,
        sectionSource: 'detected',
        customSegments: null,
      }),
    );

    expect(loadPersistedState('lesson.mp3:12:13')?.detectionSettings).toEqual(
      DEFAULT_DETECTION_SETTINGS,
    );
  });
});
