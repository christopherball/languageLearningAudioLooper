import {
  APP_STORAGE_PREFIX,
  DEFAULT_DETECTION_SETTINGS,
  DEFAULT_LOOP_REGION,
  DEFAULT_PLAYBACK_RATE,
  DEFAULT_ZOOM,
} from '../constants';
import { normalizePlaybackRate } from './playback';
import type {
  AudioFileKey,
  DetectionSettings,
  LoopRegion,
  PersistedFileState,
  SectionSource,
  SuggestedSegment,
} from '../types';

const LEGACY_DETECTION_SETTINGS: DetectionSettings = {
  silenceThresholdDb: -38,
  minSilenceMs: 220,
  minSegmentMs: 320,
  paddingMs: 110,
  mergeGapMs: 180,
};

type FileFingerprint = {
  name: string;
  size: number;
  lastModified: number;
};

export function createAudioFileKey(file: FileFingerprint): AudioFileKey {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export function createDefaultPersistedState(fileKey: AudioFileKey): PersistedFileState {
  return {
    fileKey,
    loopRegion: { ...DEFAULT_LOOP_REGION },
    playbackRate: DEFAULT_PLAYBACK_RATE,
    zoom: DEFAULT_ZOOM,
    detectionSettings: { ...DEFAULT_DETECTION_SETTINGS },
    selectedSegmentId: null,
    sectionSource: 'detected',
    customSegments: null,
  };
}

export function loadPersistedState(fileKey: AudioFileKey): PersistedFileState | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const rawValue = window.localStorage.getItem(getStorageKey(fileKey));

  if (!rawValue) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawValue) as Partial<PersistedFileState>;
    return normalizePersistedState(fileKey, parsed);
  } catch {
    return null;
  }
}

export function savePersistedState(state: PersistedFileState): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(getStorageKey(state.fileKey), JSON.stringify(state));
}

export function normalizePersistedState(
  fileKey: AudioFileKey,
  partialState: Partial<PersistedFileState> | null | undefined,
): PersistedFileState {
  const baseState = createDefaultPersistedState(fileKey);

  return {
    fileKey,
    loopRegion: normalizeLoopRegion(partialState?.loopRegion, baseState.loopRegion),
    playbackRate: normalizePlaybackRate(
      normalizeNumber(partialState?.playbackRate, baseState.playbackRate),
    ),
    zoom: normalizeNumber(partialState?.zoom, baseState.zoom),
    detectionSettings: normalizeDetectionSettings(
      partialState?.detectionSettings,
      baseState.detectionSettings,
    ),
    selectedSegmentId:
      typeof partialState?.selectedSegmentId === 'string'
        ? partialState.selectedSegmentId
        : null,
    sectionSource: normalizeSectionSource(partialState?.sectionSource),
    customSegments: normalizeSuggestedSegments(partialState?.customSegments),
  };
}

function getStorageKey(fileKey: AudioFileKey): string {
  return `${APP_STORAGE_PREFIX}:${fileKey}`;
}

function normalizeLoopRegion(
  loopRegion: Partial<LoopRegion> | undefined,
  fallback: LoopRegion,
): LoopRegion {
  return {
    startSec: normalizeNumber(loopRegion?.startSec, fallback.startSec),
    endSec: normalizeNumber(loopRegion?.endSec, fallback.endSec),
    enabled:
      typeof loopRegion?.enabled === 'boolean' ? loopRegion.enabled : fallback.enabled,
  };
}

function normalizeDetectionSettings(
  detectionSettings: Partial<DetectionSettings> | undefined,
  fallback: DetectionSettings,
): DetectionSettings {
  const normalizedSettings = {
    silenceThresholdDb: normalizeNumber(
      detectionSettings?.silenceThresholdDb,
      fallback.silenceThresholdDb,
    ),
    minSilenceMs: normalizeNumber(detectionSettings?.minSilenceMs, fallback.minSilenceMs),
    minSegmentMs: normalizeNumber(detectionSettings?.minSegmentMs, fallback.minSegmentMs),
    paddingMs: normalizeNumber(detectionSettings?.paddingMs, fallback.paddingMs),
    mergeGapMs: normalizeNumber(detectionSettings?.mergeGapMs, fallback.mergeGapMs),
  };

  if (matchesDetectionSettings(normalizedSettings, LEGACY_DETECTION_SETTINGS)) {
    return { ...DEFAULT_DETECTION_SETTINGS };
  }

  return normalizedSettings;
}

function matchesDetectionSettings(
  left: DetectionSettings,
  right: DetectionSettings,
): boolean {
  return (
    left.silenceThresholdDb === right.silenceThresholdDb &&
    left.minSilenceMs === right.minSilenceMs &&
    left.minSegmentMs === right.minSegmentMs &&
    left.paddingMs === right.paddingMs &&
    left.mergeGapMs === right.mergeGapMs
  );
}

function normalizeNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeSectionSource(value: unknown): SectionSource {
  return value === 'custom' ? 'custom' : 'detected';
}

function normalizeSuggestedSegments(value: unknown): SuggestedSegment[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const normalizedSegments = value
    .map((segment) => normalizeSuggestedSegment(segment))
    .filter((segment): segment is SuggestedSegment => segment !== null);

  return normalizedSegments.length > 0 ? normalizedSegments : null;
}

function normalizeSuggestedSegment(value: unknown): SuggestedSegment | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const segment = value as Partial<SuggestedSegment>;
  const startSec = normalizeNumber(segment.startSec, NaN);
  const endSec = normalizeNumber(segment.endSec, NaN);
  const confidence = normalizeNumber(segment.confidence, 1);

  if (
    !Number.isFinite(startSec) ||
    !Number.isFinite(endSec) ||
    endSec <= startSec ||
    typeof segment.id !== 'string' ||
    typeof segment.label !== 'string'
  ) {
    return null;
  }

  return {
    id: segment.id,
    label: segment.label,
    startSec,
    endSec,
    confidence,
  };
}
