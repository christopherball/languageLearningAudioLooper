import { buildSegmentLabel } from './audio';
import type { SuggestedSegment } from '../types';

const MIN_CUSTOM_SEGMENT_DURATION_SEC = 0.2;

type SegmentDraft = {
  startSec: number;
  endSec: number;
  confidence: number;
};

export type SegmentEditResult = {
  segments: SuggestedSegment[];
  dividerIndex: number | null;
};

export function splitSegmentAtTime(
  segments: SuggestedSegment[],
  timeSec: number,
): SegmentEditResult | null {
  const segmentIndex = segments.findIndex(
    (segment) =>
      timeSec > segment.startSec + MIN_CUSTOM_SEGMENT_DURATION_SEC &&
      timeSec < segment.endSec - MIN_CUSTOM_SEGMENT_DURATION_SEC,
  );

  if (segmentIndex < 0) {
    return null;
  }

  const segment = segments[segmentIndex];

  if (!segment) {
    return null;
  }

  const nextSegments = segmentsToDrafts(segments);
  nextSegments.splice(
    segmentIndex,
    1,
    {
      startSec: segment.startSec,
      endSec: timeSec,
      confidence: segment.confidence,
    },
    {
      startSec: timeSec,
      endSec: segment.endSec,
      confidence: segment.confidence,
    },
  );

  return {
    segments: draftToSegments(nextSegments),
    dividerIndex: segmentIndex + 1,
  };
}

export function mergeSegmentsAtDivider(
  segments: SuggestedSegment[],
  dividerIndex: number,
): SegmentEditResult | null {
  if (dividerIndex <= 0 || dividerIndex >= segments.length) {
    return null;
  }

  const leftSegment = segments[dividerIndex - 1];
  const rightSegment = segments[dividerIndex];

  if (!leftSegment || !rightSegment) {
    return null;
  }

  const mergedSegment = {
    startSec: leftSegment.startSec,
    endSec: rightSegment.endSec,
    confidence: mergeConfidence(leftSegment, rightSegment),
  };
  const nextSegments = segmentsToDrafts(segments);

  nextSegments.splice(dividerIndex - 1, 2, mergedSegment);

  return {
    segments: draftToSegments(nextSegments),
    dividerIndex: null,
  };
}

export function moveDividerToTime(
  segments: SuggestedSegment[],
  dividerIndex: number,
  timeSec: number,
): SegmentEditResult | null {
  if (dividerIndex <= 0 || dividerIndex >= segments.length) {
    return null;
  }

  const leftSegment = segments[dividerIndex - 1];
  const rightSegment = segments[dividerIndex];

  if (!leftSegment || !rightSegment) {
    return null;
  }

  const clampedTime = clamp(
    timeSec,
    leftSegment.startSec + MIN_CUSTOM_SEGMENT_DURATION_SEC,
    rightSegment.endSec - MIN_CUSTOM_SEGMENT_DURATION_SEC,
  );
  const nextSegments = segmentsToDrafts(segments);
  const previousDraft = nextSegments[dividerIndex - 1];
  const nextDraft = nextSegments[dividerIndex];

  if (!previousDraft || !nextDraft) {
    return null;
  }

  previousDraft.endSec = clampedTime;
  nextDraft.startSec = clampedTime;

  return {
    segments: draftToSegments(nextSegments),
    dividerIndex,
  };
}

export function getDividerTime(
  segments: SuggestedSegment[],
  dividerIndex: number,
): number | null {
  const segment = segments[dividerIndex];
  return segment ? segment.startSec : null;
}

export function findDividerIndexBySegmentId(
  segments: SuggestedSegment[],
  segmentId: string,
): number | null {
  const dividerIndex = segments.findIndex((segment) => segment.id === segmentId);
  return dividerIndex > 0 ? dividerIndex : null;
}

export function buildCustomSegments(
  segments: SuggestedSegment[],
): SuggestedSegment[] {
  return draftToSegments(segmentsToDrafts(segments));
}

function draftToSegments(drafts: SegmentDraft[]): SuggestedSegment[] {
  return drafts
    .filter((draft) => draft.endSec - draft.startSec >= MIN_CUSTOM_SEGMENT_DURATION_SEC)
    .sort((left, right) => left.startSec - right.startSec)
    .map((draft, index) => ({
      id: `segment-${index + 1}-${Math.round(draft.startSec * 1000)}`,
      startSec: roundTime(draft.startSec),
      endSec: roundTime(draft.endSec),
      label: buildSegmentLabel(index, draft.startSec),
      confidence: clamp(roundConfidence(draft.confidence), 0, 1),
    }));
}

function segmentsToDrafts(segments: SuggestedSegment[]): SegmentDraft[] {
  return segments.map((segment) => ({
    startSec: segment.startSec,
    endSec: segment.endSec,
    confidence: segment.confidence,
  }));
}

function mergeConfidence(left: SuggestedSegment, right: SuggestedSegment): number {
  const leftDuration = Math.max(0, left.endSec - left.startSec);
  const rightDuration = Math.max(0, right.endSec - right.startSec);
  const totalDuration = leftDuration + rightDuration;

  if (totalDuration <= 0) {
    return Math.max(left.confidence, right.confidence);
  }

  return (
    (left.confidence * leftDuration + right.confidence * rightDuration) / totalDuration
  );
}

function roundConfidence(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundTime(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
