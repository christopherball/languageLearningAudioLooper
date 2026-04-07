export type AudioFileKey = string;

export type LoopRegion = {
  startSec: number;
  endSec: number;
  enabled: boolean;
};

export type DetectionSettings = {
  silenceThresholdDb: number;
  minSilenceMs: number;
  minSegmentMs: number;
  paddingMs: number;
  mergeGapMs: number;
};

export type SuggestedSegment = {
  id: string;
  startSec: number;
  endSec: number;
  label: string;
  confidence: number;
};

export type SectionSource = 'detected' | 'custom';

export type PersistedFileState = {
  fileKey: AudioFileKey;
  loopRegion: LoopRegion;
  playbackRate: number;
  zoom: number;
  detectionSettings: DetectionSettings;
  selectedSegmentId: string | null;
  sectionSource: SectionSource;
  customSegments: SuggestedSegment[] | null;
};

export type AnalysisSource = {
  fileKey: AudioFileKey;
  samples: Float32Array;
  sampleRate: number;
  duration: number;
};

export type DetectionWorkerRequest =
  | ({
      type: 'load-source';
    } & AnalysisSource & {
      requestId: number;
      settings: DetectionSettings;
    })
  | {
      type: 'reanalyze';
      requestId: number;
      fileKey: AudioFileKey;
      settings: DetectionSettings;
    };

export type DetectionWorkerResponse =
  | {
      type: 'analysis-complete';
      requestId: number;
      fileKey: AudioFileKey;
      suggestions: SuggestedSegment[];
    }
  | {
      type: 'analysis-error';
      requestId: number;
      fileKey: AudioFileKey;
      message: string;
    };
