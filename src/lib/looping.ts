import {
  LOOP_EPSILON_SEC,
  MIN_LOOP_GAP_SEC,
} from '../constants';
import type { LoopRegion } from '../types';

export function clampLoopRegion(
  loopRegion: LoopRegion,
  duration: number,
  minimumGap = MIN_LOOP_GAP_SEC,
): LoopRegion {
  const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  const start = clampNumber(loopRegion.startSec, 0, safeDuration);
  const minimumEnd = Math.min(safeDuration, start + minimumGap);
  const end = clampNumber(
    Math.max(loopRegion.endSec, minimumEnd),
    minimumEnd,
    safeDuration,
  );

  return {
    startSec: start,
    endSec: safeDuration === 0 ? 0 : end,
    enabled: loopRegion.enabled && safeDuration > 0 && end - start >= minimumGap,
  };
}

export function createEnabledLoopRegion(
  startSec: number,
  endSec: number,
  duration: number,
): LoopRegion {
  return clampLoopRegion(
    {
      startSec,
      endSec,
      enabled: true,
    },
    duration,
  );
}

export function isLoopReady(loopRegion: LoopRegion): boolean {
  return loopRegion.enabled && loopRegion.endSec - loopRegion.startSec >= MIN_LOOP_GAP_SEC;
}

export function shouldLoopWrap(currentTime: number, loopRegion: LoopRegion): boolean {
  return isLoopReady(loopRegion) && currentTime >= loopRegion.endSec - LOOP_EPSILON_SEC;
}

function clampNumber(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
