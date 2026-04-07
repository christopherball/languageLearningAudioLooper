import {
  DEFAULT_PLAYBACK_RATE,
  PLAYBACK_RATE_MAX,
  PLAYBACK_RATE_MIN,
} from '../constants';

const PLAYBACK_RATE_PRECISION = 100;
const PLAYBACK_RATE_EPSILON = 0.001;

export function normalizePlaybackRate(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_PLAYBACK_RATE;
  }

  const clampedValue = Math.min(PLAYBACK_RATE_MAX, Math.max(PLAYBACK_RATE_MIN, value));
  const roundedValue =
    Math.round(clampedValue * PLAYBACK_RATE_PRECISION) / PLAYBACK_RATE_PRECISION;

  if (Math.abs(roundedValue - DEFAULT_PLAYBACK_RATE) <= PLAYBACK_RATE_EPSILON) {
    return DEFAULT_PLAYBACK_RATE;
  }

  return roundedValue;
}
