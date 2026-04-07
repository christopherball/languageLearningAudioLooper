import { buildSegmentLabel } from './audio';
import type { DetectionSettings, SuggestedSegment } from '../types';

type WindowFrame = {
  startSec: number;
  endSec: number;
  rmsDb: number;
};

type TimeSpan = {
  startSec: number;
  endSec: number;
};

const RMS_WINDOW_MS = 20;

export function detectSuggestedSegments(
  samples: Float32Array,
  sampleRate: number,
  duration: number,
  settings: DetectionSettings,
): SuggestedSegment[] {
  if (samples.length === 0 || sampleRate <= 0 || duration <= 0) {
    return [];
  }

  const frames = buildFrames(samples, sampleRate, duration);
  const silenceSpans = buildSilenceSpans(frames, settings);
  const speechSpans = buildSpeechSpans(silenceSpans, duration);
  const mergedSpans = mergeNearbySpans(speechSpans, settings.mergeGapMs / 1000);
  const consolidatedSpans = mergeShortSpans(
    mergedSpans,
    settings.minSegmentMs / 1000,
  );
  const paddedSpans = applyPadding(
    consolidatedSpans,
    duration,
    settings.paddingMs / 1000,
  );
  const finalSpans = mergeNearbySpans(paddedSpans, 0.02).filter(
    (span) => span.endSec - span.startSec >= 0.2,
  );

  return finalSpans.map((span, index) => ({
    id: `segment-${index + 1}-${Math.round(span.startSec * 1000)}`,
    startSec: roundTime(span.startSec),
    endSec: roundTime(span.endSec),
    label: buildSegmentLabel(index, span.startSec),
    confidence: calculateConfidence(frames, span, settings),
  }));
}

function buildFrames(
  samples: Float32Array,
  sampleRate: number,
  duration: number,
): WindowFrame[] {
  const windowSize = Math.max(1, Math.floor((sampleRate * RMS_WINDOW_MS) / 1000));
  const frames: WindowFrame[] = [];

  for (let startIndex = 0; startIndex < samples.length; startIndex += windowSize) {
    const endIndex = Math.min(startIndex + windowSize, samples.length);
    let sumSquares = 0;

    for (let index = startIndex; index < endIndex; index += 1) {
      const sample = samples[index] ?? 0;
      sumSquares += sample * sample;
    }

    const rms = Math.sqrt(sumSquares / Math.max(1, endIndex - startIndex));
    const rmsDb = 20 * Math.log10(Math.max(rms, 1e-6));
    frames.push({
      startSec: startIndex / sampleRate,
      endSec: Math.min(duration, endIndex / sampleRate),
      rmsDb,
    });
  }

  return frames;
}

function buildSilenceSpans(
  frames: WindowFrame[],
  settings: DetectionSettings,
): TimeSpan[] {
  const silenceSpans: TimeSpan[] = [];
  let activeSpan: TimeSpan | null = null;

  for (const frame of frames) {
    const isSilent = frame.rmsDb <= settings.silenceThresholdDb;

    if (isSilent) {
      if (!activeSpan) {
        activeSpan = {
          startSec: frame.startSec,
          endSec: frame.endSec,
        };
      } else {
        activeSpan.endSec = frame.endSec;
      }
      continue;
    }

    if (activeSpan) {
      if (activeSpan.endSec - activeSpan.startSec >= settings.minSilenceMs / 1000) {
        silenceSpans.push(activeSpan);
      }
      activeSpan = null;
    }
  }

  if (
    activeSpan &&
    activeSpan.endSec - activeSpan.startSec >= settings.minSilenceMs / 1000
  ) {
    silenceSpans.push(activeSpan);
  }

  return silenceSpans;
}

function buildSpeechSpans(silenceSpans: TimeSpan[], duration: number): TimeSpan[] {
  if (silenceSpans.length === 0) {
    return [{ startSec: 0, endSec: duration }];
  }

  const spans: TimeSpan[] = [];
  let cursor = 0;

  for (const silenceSpan of silenceSpans) {
    if (silenceSpan.startSec > cursor) {
      spans.push({
        startSec: cursor,
        endSec: silenceSpan.startSec,
      });
    }
    cursor = silenceSpan.endSec;
  }

  if (cursor < duration) {
    spans.push({
      startSec: cursor,
      endSec: duration,
    });
  }

  return spans;
}

function mergeNearbySpans(spans: TimeSpan[], mergeGapSec: number): TimeSpan[] {
  if (spans.length <= 1) {
    return spans;
  }

  const mergedSpans: TimeSpan[] = [{ ...spans[0] }];

  for (let index = 1; index < spans.length; index += 1) {
    const currentSpan = spans[index];
    const previousSpan = mergedSpans[mergedSpans.length - 1];

    if (!previousSpan) {
      mergedSpans.push({ ...currentSpan });
      continue;
    }

    if (currentSpan.startSec - previousSpan.endSec <= mergeGapSec) {
      previousSpan.endSec = Math.max(previousSpan.endSec, currentSpan.endSec);
      continue;
    }

    mergedSpans.push({ ...currentSpan });
  }

  return mergedSpans;
}

function mergeShortSpans(
  spans: TimeSpan[],
  minimumDurationSec: number,
): TimeSpan[] {
  if (spans.length <= 1 || minimumDurationSec <= 0) {
    return spans.map((span) => ({ ...span }));
  }

  const mergedSpans = spans.map((span) => ({ ...span }));
  let mergedShortSpan = true;

  while (mergedShortSpan && mergedSpans.length > 1) {
    mergedShortSpan = false;

    for (let index = 0; index < mergedSpans.length; index += 1) {
      const currentSpan = mergedSpans[index];

      if (!currentSpan || currentSpan.endSec - currentSpan.startSec >= minimumDurationSec) {
        continue;
      }

      if (index === 0) {
        const nextSpan = mergedSpans[index + 1];

        if (nextSpan) {
          nextSpan.startSec = currentSpan.startSec;
          mergedSpans.splice(index, 1);
          mergedShortSpan = true;
        }
        break;
      }

      if (index === mergedSpans.length - 1) {
        const previousSpan = mergedSpans[index - 1];

        if (previousSpan) {
          previousSpan.endSec = currentSpan.endSec;
          mergedSpans.splice(index, 1);
          mergedShortSpan = true;
        }
        break;
      }

      const previousSpan = mergedSpans[index - 1];
      const nextSpan = mergedSpans[index + 1];

      if (!previousSpan || !nextSpan) {
        continue;
      }

      const leftGap = Math.max(0, currentSpan.startSec - previousSpan.endSec);
      const rightGap = Math.max(0, nextSpan.startSec - currentSpan.endSec);

      if (leftGap <= rightGap) {
        previousSpan.endSec = currentSpan.endSec;
      } else {
        nextSpan.startSec = currentSpan.startSec;
      }

      mergedSpans.splice(index, 1);
      mergedShortSpan = true;
      break;
    }
  }

  return mergedSpans;
}

function applyPadding(
  spans: TimeSpan[],
  duration: number,
  paddingSec: number,
): TimeSpan[] {
  return spans.map((span) => ({
    startSec: Math.max(0, span.startSec - paddingSec),
    endSec: Math.min(duration, span.endSec + paddingSec),
  }));
}

function calculateConfidence(
  frames: WindowFrame[],
  span: TimeSpan,
  settings: DetectionSettings,
): number {
  const relevantFrames = frames.filter(
    (frame) => frame.endSec > span.startSec && frame.startSec < span.endSec,
  );

  if (relevantFrames.length === 0) {
    return 0.35;
  }

  const averageDb =
    relevantFrames.reduce((sum, frame) => sum + frame.rmsDb, 0) / relevantFrames.length;
  const thresholdDistance = averageDb - settings.silenceThresholdDb;
  const normalizedDistance = Math.max(0, Math.min(1, thresholdDistance / 22));
  return Number((0.35 + normalizedDistance * 0.64).toFixed(2));
}

function roundTime(value: number): number {
  return Number(value.toFixed(3));
}
