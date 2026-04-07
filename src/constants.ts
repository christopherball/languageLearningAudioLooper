import type { DetectionSettings, LoopRegion } from './types';

export const APP_STORAGE_PREFIX = 'ab-looper:v1';
export const AUDIO_ACCEPT = '.mp3,.wav,.ogg,.m4a,.aac,audio/*';
export const DEFAULT_PLAYBACK_RATE = 1;
export const DEFAULT_ZOOM = 80;
export const PLAYBACK_RATE_PRESETS = [0.5, 0.75, 1, 1.25, 1.5];
export const PLAYBACK_RATE_MIN = 0.5;
export const PLAYBACK_RATE_MAX = 1.5;
export const PLAYBACK_RATE_STEP = 0.05;
export const ZOOM_MIN = 20;
export const ZOOM_MAX = 220;
export const ZOOM_STEP = 10;
export const MIN_LOOP_GAP_SEC = 0.05;
export const LOOP_EPSILON_SEC = 0.04;
export const LOOP_REGION_ID = 'loop-region';
export const SEGMENT_REGION_PREFIX = 'segment:';
export const DIVIDER_REGION_PREFIX = 'divider:';

export const DEFAULT_LOOP_REGION: LoopRegion = {
  startSec: 0,
  endSec: 3,
  enabled: false,
};

export const DEFAULT_DETECTION_SETTINGS: DetectionSettings = {
  silenceThresholdDb: -42,
  minSilenceMs: 300,
  minSegmentMs: 950,
  paddingMs: 140,
  mergeGapMs: 260,
};
