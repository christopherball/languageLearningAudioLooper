import {
  startTransition,
  type CSSProperties,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import WaveformPanel, {
  type WaveformPanelHandle,
} from './components/WaveformPanel';
import {
  AUDIO_ACCEPT,
  DEFAULT_DETECTION_SETTINGS,
  DEFAULT_LOOP_REGION,
  DEFAULT_PLAYBACK_RATE,
  DEFAULT_ZOOM,
  PLAYBACK_RATE_PRESETS,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
} from './constants';
import {
  pickSegmentAtOrNearestTime,
  pickSegmentById,
  toMonoSamples,
} from './lib/audio';
import {
  clampLoopRegion,
  createEnabledLoopRegion,
  isLoopReady,
} from './lib/looping';
import { normalizePlaybackRate } from './lib/playback';
import {
  buildCustomSegments,
  getDividerTime,
  mergeSegmentsAtDivider,
  moveDividerToTime,
  splitSegmentAtTime,
} from './lib/segments';
import {
  createAudioFileKey,
  createDefaultPersistedState,
  loadPersistedState,
  normalizePersistedState,
  savePersistedState,
} from './lib/storage';
import { formatClock, formatTimestamp } from './lib/time';
import { createDetectionWorker } from './lib/workerClient';
import type {
  AnalysisSource,
  DetectionSettings,
  DetectionWorkerResponse,
  LoopRegion,
  SectionSource,
  SuggestedSegment,
} from './types';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';
type AnalysisState = 'idle' | 'pending' | 'done' | 'error';

const DETECTION_CONTROL_TOOLTIPS: Record<keyof DetectionSettings, string> = {
  silenceThresholdDb:
    'How quiet the waveform must get before the detector treats that span as silence. Lower values keep more soft audio inside a sentence.',
  minSilenceMs:
    'How long a quiet gap must last before it can split one sentence suggestion from the next.',
  minSegmentMs:
    'The shortest detected section allowed. Raising this merges tiny phrase fragments into longer practice chunks.',
  paddingMs:
    'Adds a little time before and after each detected section so sentences do not feel clipped at the edges.',
  mergeGapMs:
    'If two speech chunks are separated by a very short gap, this merges them back into a single detected section.',
};

const DIVIDER_HELP_TEXT =
  'Double-click the waveform to split at that point. Click a divider to select it, drag it to retime the boundary, or press Delete to merge the neighboring sections.';
const CONTROLS_HELP_TEXT =
  'Use the waveform directly to drag the A/B loop, split sections, and refine dividers. Press left and right arrow keys to skip 2 seconds.';
const SUGGESTIONS_HELP_TEXT =
  'Double-click the waveform to split at that point. Click a divider to select it, drag it to retime the boundary, or press Delete to merge the neighboring sections. Custom sections stay in place while you tweak detection sliders. Use Re-detect when you want to rebuild from audio.';

function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const waveformRef = useRef<WaveformPanelHandle | null>(null);
  const controlsCardRef = useRef<HTMLElement | null>(null);
  const analysisWorkerRef = useRef<Worker | null>(null);
  const analysisRequestIdRef = useRef(0);
  const workerSourceKeyRef = useRef<string | null>(null);
  const lastSettingsSignatureRef = useRef('');
  const dragDepthRef = useRef(0);
  const currentTimeRef = useRef(0);
  const displayedTimeRef = useRef(0);
  const shouldAutoSeedLoopRef = useRef(false);
  const segmentButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const liveLoopRegionRef = useRef<LoopRegion>({ ...DEFAULT_LOOP_REGION });
  const liveSuggestedSegmentsRef = useRef<SuggestedSegment[]>([]);
  const liveSelectedSegmentIdRef = useRef<string | null>(null);
  const pendingAnalysisModeRef = useRef<'auto' | 'manual'>('auto');
  const lastManualRedetectTokenRef = useRef(0);

  const [fileName, setFileName] = useState('');
  const [fileKey, setFileKey] = useState<string | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('idle');
  const [analysisState, setAnalysisState] = useState<AnalysisState>('idle');
  const [audioError, setAudioError] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [uiNotice, setUiNotice] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [displayCurrentTime, setDisplayCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [zoom, setZoom] = useState(80);
  const [loopRegion, setLoopRegion] = useState<LoopRegion>({ ...DEFAULT_LOOP_REGION });
  const [detectionSettings, setDetectionSettings] = useState<DetectionSettings>(
    createDefaultPersistedState('preview').detectionSettings,
  );
  const [draftDetectionSettings, setDraftDetectionSettings] = useState<DetectionSettings>(
    createDefaultPersistedState('preview').detectionSettings,
  );
  const [analysisSource, setAnalysisSource] = useState<AnalysisSource | null>(null);
  const [suggestedSegments, setSuggestedSegments] = useState<SuggestedSegment[]>([]);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  const [sectionSource, setSectionSource] = useState<SectionSource>('detected');
  const [selectedDividerIndex, setSelectedDividerIndex] = useState<number | null>(null);
  const [manualRedetectToken, setManualRedetectToken] = useState(0);
  const [hasPendingCustomRedetect, setHasPendingCustomRedetect] = useState(false);
  const [controlsCardHeight, setControlsCardHeight] = useState<number | null>(null);

  const selectedSegment = pickSegmentById(suggestedSegments, selectedSegmentId);
  const loopReady = duration > 0 && isLoopReady(loopRegion);
  const selectedDividerTime =
    selectedDividerIndex === null
      ? null
      : getDividerTime(suggestedSegments, selectedDividerIndex);

  useEffect(() => {
    liveLoopRegionRef.current = loopRegion;
  }, [loopRegion]);

  useEffect(() => {
    liveSuggestedSegmentsRef.current = suggestedSegments;
  }, [suggestedSegments]);

  useEffect(() => {
    liveSelectedSegmentIdRef.current = selectedSegmentId;
  }, [selectedSegmentId]);

  const commitDisplayCurrentTime = useEffectEvent((time: number, force = false) => {
    currentTimeRef.current = time;

    if (force || Math.abs(time - displayedTimeRef.current) >= 0.12) {
      displayedTimeRef.current = time;
      setDisplayCurrentTime(time);
    }
  });

  const handleWorkerMessage = useEffectEvent(
    (event: MessageEvent<DetectionWorkerResponse>) => {
      const response = event.data;

      if (
        response.requestId !== analysisRequestIdRef.current ||
        response.fileKey !== fileKey
      ) {
        return;
      }

      if (response.type === 'analysis-error') {
        setAnalysisState('error');
        setAnalysisError(response.message);
        return;
      }

      const previousSelectedSegment = pickSegmentById(
        liveSuggestedSegmentsRef.current,
        liveSelectedSegmentIdRef.current,
      );
      const shouldSyncLoopToSuggestion =
        liveLoopRegionRef.current.enabled &&
        previousSelectedSegment !== null &&
        doesLoopMatchSegment(liveLoopRegionRef.current, previousSelectedSegment);
      const anchorTime = liveLoopRegionRef.current.enabled
        ? liveLoopRegionRef.current.startSec
        : previousSelectedSegment?.startSec ?? null;
      const anchoredSegment =
        anchorTime === null
          ? null
          : pickSegmentAtOrNearestTime(response.suggestions, anchorTime);
      const shouldAdoptDetectedSections = pendingAnalysisModeRef.current === 'manual';

      startTransition(() => {
        setSuggestedSegments(response.suggestions);
        setSelectedDividerIndex(null);
        setSelectedSegmentId((currentSegmentId) => {
          if (response.suggestions.some((segment) => segment.id === currentSegmentId)) {
            return currentSegmentId;
          }

          return anchoredSegment?.id ?? null;
        });
        if (shouldAdoptDetectedSections) {
          setSectionSource('detected');
          setHasPendingCustomRedetect(false);
        }
        setAnalysisState('done');
        setAnalysisError(null);
      });

      if (anchoredSegment && shouldSyncLoopToSuggestion) {
        syncSegmentSelection(anchoredSegment, {
          seek: false,
          notice: shouldAdoptDetectedSections ? 'Rebuilt sections from audio.' : null,
        });
        return;
      }

      if (shouldAdoptDetectedSections) {
        setUiNotice('Rebuilt sections from audio.');
      }
    },
  );

  const handleWorkerFailure = useEffectEvent((event: ErrorEvent) => {
    setAnalysisState('error');
    setAnalysisError(event.message || 'Sentence suggestion worker failed.');
  });

  const handleWaveTimeUpdate = useEffectEvent((time: number) => {
    commitDisplayCurrentTime(time);
  });

  const syncSegmentSelection = useEffectEvent(
    (
      segment: SuggestedSegment,
      options?: {
        seek?: boolean;
        notice?: string | null;
        enableLoop?: boolean;
      },
    ) => {
      const nextLoopRegion = createEnabledLoopRegion(
        segment.startSec,
        segment.endSec,
        duration,
      );

      setLoopRegion({
        ...nextLoopRegion,
        enabled: options?.enableLoop ?? true,
      });
      setSelectedSegmentId(segment.id);

      if (options?.seek ?? true) {
        commitDisplayCurrentTime(segment.startSec, true);
        waveformRef.current?.seek(segment.startSec);
      }

      if (options?.notice !== undefined) {
        setUiNotice(options.notice);
      }
    },
  );

  const applySegmentSelection = useEffectEvent((segment: SuggestedSegment) => {
    syncSegmentSelection(segment, {
      seek: true,
      notice: `Jumped to ${segment.label}`,
    });
  });

  const applyCustomSegmentEdit = useEffectEvent(
    (
      nextSegments: SuggestedSegment[],
      options: {
        anchorTime: number;
        dividerIndex: number | null;
        notice: string;
      },
    ) => {
      const matchedSegment = pickSegmentAtOrNearestTime(nextSegments, options.anchorTime);

      setSuggestedSegments(nextSegments);
      setSectionSource('custom');
      setSelectedDividerIndex(options.dividerIndex);
      setHasPendingCustomRedetect(false);

      if (!matchedSegment) {
        setSelectedSegmentId(null);
        setUiNotice(options.notice);
        return;
      }

      syncSegmentSelection(matchedSegment, {
        seek: false,
        notice: options.notice,
        enableLoop: liveLoopRegionRef.current.enabled,
      });
    },
  );

  useEffect(() => {
    const worker = createDetectionWorker();
    analysisWorkerRef.current = worker;
    worker.onmessage = (event) =>
      handleWorkerMessage(event as MessageEvent<DetectionWorkerResponse>);
    worker.onerror = (event) => handleWorkerFailure(event as ErrorEvent);

    return () => {
      worker.terminate();
      analysisWorkerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!fileUrl) {
      return;
    }

    return () => {
      URL.revokeObjectURL(fileUrl);
    };
  }, [fileUrl]);

  useEffect(() => {
    const element = controlsCardRef.current;

    if (!element) {
      setControlsCardHeight(null);
      return;
    }

    const measure = () => {
      setControlsCardHeight(element.offsetHeight);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const resizeObserver = new ResizeObserver(() => {
      measure();
    });

    resizeObserver.observe(element);

    return () => {
      resizeObserver.disconnect();
    };
  }, [
    draftDetectionSettings,
    fileUrl,
    hasPendingCustomRedetect,
    playbackRate,
    sectionSource,
    zoom,
  ]);

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent): void {
      if (!fileUrl || event.defaultPrevented || event.isComposing) {
        return;
      }

      if (
        event.key === 'Delete' ||
        event.key === 'Backspace'
      ) {
        if (selectedDividerIndex === null || isEditableTarget(event.target)) {
          return;
        }

        event.preventDefault();
        deleteSelectedDivider();
        return;
      }

      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      ) {
        if (isDirectionalShortcutBlockedTarget(event.target)) {
          return;
        }

        event.preventDefault();
        waveformRef.current?.skip(event.key === 'ArrowLeft' ? -2 : 2);
        return;
      }

      if (
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !(event.key === ' ' || event.code === 'Space' || event.key === 'Spacebar')
      ) {
        return;
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      event.preventDefault();
      void waveformRef.current?.playPause();
    }

    window.addEventListener('keydown', handleGlobalKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [fileUrl, selectedDividerIndex]);

  useEffect(() => {
    setDraftDetectionSettings(detectionSettings);
  }, [detectionSettings]);

  useEffect(() => {
    if (
      !shouldAutoSeedLoopRef.current ||
      duration <= 0 ||
      suggestedSegments.length === 0
    ) {
      return;
    }

    const firstSegment = suggestedSegments[0];

    shouldAutoSeedLoopRef.current = false;
    syncSegmentSelection(firstSegment, {
      seek: true,
      notice: null,
    });
  }, [duration, suggestedSegments]);

  useEffect(() => {
    if (!selectedSegmentId) {
      return;
    }

    const segmentButton = segmentButtonRefs.current.get(selectedSegmentId);
    segmentButton?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    });
  }, [selectedSegmentId]);

  useEffect(() => {
    if (
      selectedDividerIndex === null ||
      (selectedDividerIndex > 0 && selectedDividerIndex < suggestedSegments.length)
    ) {
      return;
    }

    setSelectedDividerIndex(null);
  }, [selectedDividerIndex, suggestedSegments.length]);

  useEffect(() => {
    if (!fileKey) {
      return;
    }

    savePersistedState({
      fileKey,
      loopRegion,
      playbackRate,
      zoom,
      detectionSettings,
      selectedSegmentId,
      sectionSource,
      customSegments: sectionSource === 'custom' ? suggestedSegments : null,
    });
  }, [
    detectionSettings,
    fileKey,
    loopRegion,
    playbackRate,
    sectionSource,
    selectedSegmentId,
    suggestedSegments,
    zoom,
  ]);

  useEffect(() => {
    if (duration <= 0) {
      return;
    }

    setLoopRegion((currentLoopRegion) => clampLoopRegion(currentLoopRegion, duration));
  }, [duration]);

  useEffect(() => {
    if (!analysisWorkerRef.current || !analysisSource) {
      return;
    }

    const settingsSignature = JSON.stringify(detectionSettings);
    const sourceChanged = workerSourceKeyRef.current !== analysisSource.fileKey;
    const settingsChanged = lastSettingsSignatureRef.current !== settingsSignature;
    const manualRedetectRequested =
      manualRedetectToken !== lastManualRedetectTokenRef.current;

    if (sectionSource === 'custom' && !manualRedetectRequested) {
      return;
    }

    if (!sourceChanged && !settingsChanged && !manualRedetectRequested) {
      return;
    }

    const requestId = analysisRequestIdRef.current + 1;
    analysisRequestIdRef.current = requestId;
    lastSettingsSignatureRef.current = settingsSignature;
    pendingAnalysisModeRef.current = manualRedetectRequested ? 'manual' : 'auto';
    if (manualRedetectRequested) {
      lastManualRedetectTokenRef.current = manualRedetectToken;
    }
    setAnalysisState('pending');
    setAnalysisError(null);

    if (sourceChanged) {
      workerSourceKeyRef.current = analysisSource.fileKey;
      analysisWorkerRef.current.postMessage({
        type: 'load-source',
        requestId,
        fileKey: analysisSource.fileKey,
        samples: analysisSource.samples,
        sampleRate: analysisSource.sampleRate,
        duration: analysisSource.duration,
        settings: detectionSettings,
      });
      return;
    }

    analysisWorkerRef.current.postMessage({
      type: 'reanalyze',
      requestId,
      fileKey: analysisSource.fileKey,
      settings: detectionSettings,
    });
  }, [analysisSource, detectionSettings, manualRedetectToken, sectionSource]);

  function openFilePicker(): void {
    fileInputRef.current?.click();
  }

  function handleIncomingFile(file: File): void {
    const appearsSupported =
      file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/i.test(file.name);

    if (!appearsSupported) {
      setAudioError('Choose an MP3, WAV, OGG, M4A, or AAC file from disk.');
      setAnalysisError(null);
      setUiNotice(null);
      return;
    }

    const nextFileKey = createAudioFileKey(file);
    const persistedState = normalizePersistedState(
      nextFileKey,
      loadPersistedState(nextFileKey) ?? createDefaultPersistedState(nextFileKey),
    );
    const restoredSectionSource =
      persistedState.sectionSource === 'custom' && persistedState.customSegments
        ? 'custom'
        : 'detected';

    setFileName(file.name);
    setFileKey(nextFileKey);
    setAudioFile(file);
    setFileUrl((currentUrl) => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }
      return URL.createObjectURL(file);
    });
    setLoadState('loading');
    setAnalysisState('idle');
    setAudioError(null);
    setAnalysisError(null);
    setUiNotice(null);
    setDuration(0);
    currentTimeRef.current = 0;
    displayedTimeRef.current = 0;
    setDisplayCurrentTime(0);
    setIsPlaying(false);
    setAnalysisSource(null);
    setSuggestedSegments(
      restoredSectionSource === 'custom'
        ? buildCustomSegments(persistedState.customSegments ?? [])
        : [],
    );
    setSelectedSegmentId(persistedState.selectedSegmentId);
    setSectionSource(restoredSectionSource);
    setSelectedDividerIndex(null);
    setHasPendingCustomRedetect(false);
    setManualRedetectToken(0);
    setLoopRegion(persistedState.loopRegion);
    setPlaybackRate(normalizePlaybackRate(persistedState.playbackRate));
    setZoom(persistedState.zoom);
    setDetectionSettings(persistedState.detectionSettings);
    setDraftDetectionSettings(persistedState.detectionSettings);
    shouldAutoSeedLoopRef.current =
      !persistedState.loopRegion.enabled && persistedState.selectedSegmentId === null;
    workerSourceKeyRef.current = null;
    lastSettingsSignatureRef.current = '';
    pendingAnalysisModeRef.current = 'auto';
    lastManualRedetectTokenRef.current = 0;
  }

  function clearLoopRegion(): void {
    setLoopRegion({
      startSec: 0,
      endSec: duration > 0 ? Math.min(duration, 3) : DEFAULT_LOOP_REGION.endSec,
      enabled: false,
    });
    setSelectedSegmentId(null);
    setUiNotice('Loop markers cleared.');
  }

  function toggleLoop(): void {
    if (duration <= 0) {
      return;
    }

    if (loopRegion.enabled) {
      setLoopRegion((currentLoopRegion) => ({
        ...clampLoopRegion(currentLoopRegion, duration),
        enabled: false,
      }));
      return;
    }

    const playhead = waveformRef.current?.getCurrentTime() ?? currentTimeRef.current;
    const matchedSegment = pickSegmentAtOrNearestTime(suggestedSegments, playhead);

    if (matchedSegment) {
      syncSegmentSelection(matchedSegment, {
        seek: false,
        notice: `Looping ${matchedSegment.label}`,
      });
      return;
    }

    setLoopRegion((currentLoopRegion) => ({
      ...clampLoopRegion(currentLoopRegion, duration),
      enabled: true,
    }));
  }

  function handleDetectionSettingDraftChange(
    field: keyof DetectionSettings,
    value: number,
  ): void {
    setDraftDetectionSettings((currentSettings) => ({
      ...currentSettings,
      [field]: value,
    }));
  }

  function commitDraftDetectionSettings(): void {
    const detectionSettingsChanged = !areDetectionSettingsEqual(
      detectionSettings,
      draftDetectionSettings,
    );

    setDetectionSettings((currentSettings) =>
      detectionSettingsChanged ? draftDetectionSettings : currentSettings,
    );

    if (sectionSource === 'custom' && detectionSettingsChanged) {
      setHasPendingCustomRedetect(true);
      setUiNotice('Detection settings updated. Re-detect to replace custom sections.');
    }
  }

  function resetSliderDefaults(): void {
    const nextDetectionSettings = { ...DEFAULT_DETECTION_SETTINGS };
    const detectionSettingsChanged = !areDetectionSettingsEqual(
      detectionSettings,
      nextDetectionSettings,
    );

    setPlaybackRate(DEFAULT_PLAYBACK_RATE);
    setZoom(DEFAULT_ZOOM);
    setDraftDetectionSettings(nextDetectionSettings);
    setDetectionSettings((currentSettings) =>
      areDetectionSettingsEqual(currentSettings, nextDetectionSettings)
        ? currentSettings
        : nextDetectionSettings,
    );

    if (sectionSource === 'custom' && detectionSettingsChanged) {
      setHasPendingCustomRedetect(true);
      setUiNotice('Slider defaults restored. Re-detect to replace custom sections.');
      return;
    }

    setUiNotice('Playback, zoom, and detection sliders reset.');
  }

  function splitCurrentSectionAtTime(timeSec: number, noticePrefix: string): void {
    const result = splitSegmentAtTime(suggestedSegments, timeSec);

    if (!result) {
      setUiNotice('Pick a point inside an existing section to split it.');
      return;
    }

    applyCustomSegmentEdit(result.segments, {
      anchorTime: timeSec,
      dividerIndex: result.dividerIndex,
      notice: `${noticePrefix} ${formatTimestamp(timeSec)}.`,
    });
  }

  function splitSectionAtPlayhead(): void {
    if (suggestedSegments.length === 0) {
      return;
    }

    const playhead = waveformRef.current?.getCurrentTime() ?? currentTimeRef.current;
    splitCurrentSectionAtTime(playhead, 'Split section at');
  }

  function deleteSelectedDivider(): void {
    if (selectedDividerIndex === null) {
      return;
    }

    const result = mergeSegmentsAtDivider(suggestedSegments, selectedDividerIndex);

    if (!result) {
      setUiNotice('Select a divider before trying to merge sections.');
      return;
    }

    const dividerTime =
      getDividerTime(suggestedSegments, selectedDividerIndex) ??
      (waveformRef.current?.getCurrentTime() ?? currentTimeRef.current);

    applyCustomSegmentEdit(result.segments, {
      anchorTime: dividerTime,
      dividerIndex: result.dividerIndex,
      notice: 'Merged the neighboring sections.',
    });
  }

  function rebuildSectionsFromAudio(): void {
    if (!analysisSource) {
      return;
    }

    shouldAutoSeedLoopRef.current = !loopRegion.enabled && selectedSegmentId === null;
    setHasPendingCustomRedetect(false);
    setUiNotice('Re-detecting sections from the waveform...');
    setManualRedetectToken((currentToken) => currentToken + 1);
  }

  const handleWaveReady = useEffectEvent((decodedData: AudioBuffer | null) => {
    setLoadState('ready');
    setAudioError(null);

    if (!decodedData || !fileKey) {
      setAnalysisSource(null);
      return;
    }

    setAnalysisSource({
      fileKey,
      samples: toMonoSamples(decodedData),
      sampleRate: decodedData.sampleRate,
      duration: decodedData.duration,
    });
  });

  const handleWaveError = useEffectEvent((message: string) => {
    setLoadState('error');
    setAudioError(message || 'The browser could not decode that file.');
    setIsPlaying(false);
  });

  const handleLoopRegionChange = useEffectEvent((nextLoopRegion: LoopRegion) => {
    const clampedLoopRegion = clampLoopRegion(
      nextLoopRegion,
      duration || nextLoopRegion.endSec,
    );
    const matchedSelectedSegment = pickSegmentById(suggestedSegments, selectedSegmentId);

    setLoopRegion(clampedLoopRegion);

    if (
      !clampedLoopRegion.enabled ||
      !matchedSelectedSegment ||
      !doesLoopMatchSegment(clampedLoopRegion, matchedSelectedSegment)
    ) {
      setSelectedSegmentId(null);
    }
  });

  const handleWaveAddDivider = useEffectEvent((timeSec: number) => {
    splitCurrentSectionAtTime(timeSec, 'Split section at');
  });

  const handleWaveDividerMove = useEffectEvent((dividerIndex: number, timeSec: number) => {
    const result = moveDividerToTime(suggestedSegments, dividerIndex, timeSec);

    if (!result) {
      return;
    }

    applyCustomSegmentEdit(result.segments, {
      anchorTime: timeSec,
      dividerIndex: result.dividerIndex,
      notice: `Moved divider to ${formatTimestamp(timeSec)}.`,
    });
  });

  const handleWaveDividerSelect = useEffectEvent((dividerIndex: number | null) => {
    setSelectedDividerIndex(dividerIndex);

    if (dividerIndex === null) {
      return;
    }

    const dividerTime = getDividerTime(suggestedSegments, dividerIndex);

    if (dividerTime === null) {
      return;
    }

    setUiNotice(`Divider selected at ${formatTimestamp(dividerTime)}.`);
  });

  const handleWaveSuggestionSelect = useEffectEvent((segmentId: string) => {
    const matchedSegment = suggestedSegments.find((segment) => segment.id === segmentId);

    if (matchedSegment) {
      setSelectedDividerIndex(null);
      applySegmentSelection(matchedSegment);
    }
  });

  const statusMessage = getStatusMessage({
    fileName,
    loadState,
    analysisState,
    audioError,
    analysisError,
    uiNotice,
  });

  return (
    <div
      className="app-shell"
    >
      <div className="app-shell__glow app-shell__glow--left" />
      <div className="app-shell__glow app-shell__glow--right" />

      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept={AUDIO_ACCEPT}
        onChange={(event) => {
          const pickedFile = event.target.files?.item(0);

          if (pickedFile) {
            handleIncomingFile(pickedFile);
          }

          event.target.value = '';
        }}
      />

      <main className="layout-grid">
        <section
          className={`panel-card panel-card--waveform ${isDraggingFile ? 'panel-card--dragging' : ''}`.trim()}
          onDragEnter={(event) => {
            event.preventDefault();
            dragDepthRef.current += 1;
            setIsDraggingFile(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);

            if (dragDepthRef.current === 0) {
              setIsDraggingFile(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            dragDepthRef.current = 0;
            setIsDraggingFile(false);
            const droppedFile = event.dataTransfer.files.item(0);

            if (droppedFile) {
              handleIncomingFile(droppedFile);
            }
          }}
        >
          <div className="panel-card__header">
            <div>
              <p className="eyebrow">Waveform</p>
              <h2>{fileName || 'No file loaded yet'}</h2>
            </div>
            <div className="panel-card__header-stack panel-card__header-stack--wide">
              <span className="status-pill">{statusMessage}</span>
            </div>
          </div>

          <WaveformPanel
            ref={waveformRef}
            audioFile={audioFile}
            fileUrl={fileUrl}
            loopRegion={loopRegion}
            suggestions={suggestedSegments}
            sectionSource={sectionSource}
            selectedSegmentId={selectedSegmentId}
            selectedDividerIndex={selectedDividerIndex}
            playbackRate={playbackRate}
            zoom={zoom}
            onTimeUpdate={handleWaveTimeUpdate}
            onDurationChange={setDuration}
            onReady={handleWaveReady}
            onError={handleWaveError}
            onLoopRegionChange={handleLoopRegionChange}
            onAddDivider={handleWaveAddDivider}
            onDividerMove={handleWaveDividerMove}
            onDividerSelect={handleWaveDividerSelect}
            onSuggestionSelect={handleWaveSuggestionSelect}
            onPlaybackChange={setIsPlaying}
          />

          <div className="control-stack control-stack--compact control-stack--waveform">
            <div className="button-row button-row--transport">
              <button
                type="button"
                className="button button--primary"
                onClick={openFilePicker}
              >
                Open Audio
              </button>
              <button
                type="button"
                className="button"
                onClick={() => void waveformRef.current?.playPause()}
                disabled={!fileUrl}
              >
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                className="button"
                onClick={toggleLoop}
                disabled={!fileUrl}
              >
                {loopRegion.enabled ? 'Disable Loop' : 'Enable Loop'}
              </button>
              <button
                type="button"
                className="button"
                onClick={clearLoopRegion}
                disabled={!fileUrl}
              >
                Clear Loop
              </button>

              <div className="transport-metrics">
                <div className="transport-metric">
                  <span className="metric-label">Current</span>
                  <strong data-testid="current-time-value">
                    {formatTimestamp(displayCurrentTime)}
                  </strong>
                </div>
                <div className="transport-metric">
                  <span className="metric-label">Duration</span>
                  <strong data-testid="duration-value">{formatTimestamp(duration)}</strong>
                </div>
                <div className="transport-metric">
                  <span className="metric-label">Loop Start</span>
                  <strong data-testid="loop-start-value">
                    {formatTimestamp(loopRegion.startSec)}
                  </strong>
                </div>
                <div className="transport-metric">
                  <span className="metric-label">Loop End</span>
                  <strong data-testid="loop-end-value">
                    {formatTimestamp(loopRegion.endSec)}
                  </strong>
                </div>
                <div
                  className="transport-metric"
                  title={
                    selectedSegment
                      ? `${selectedSegment.label} selected`
                      : `${suggestedSegments.length} suggestion${suggestedSegments.length === 1 ? '' : 's'}`
                  }
                >
                  <span className="metric-label">Loop</span>
                  <strong data-testid="loop-length-value">
                    {loopReady ? formatClock(loopRegion.endSec - loopRegion.startSec) : 'Off'}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="layout-grid__bottom">
        <aside ref={controlsCardRef} className="panel-card panel-card--controls">
          <div className="panel-card__header">
            <div>
              <p className="eyebrow">Controls</p>
              <h2>Playback and detection</h2>
            </div>
            <div className="panel-card__header-actions">
              <span
                className="helper-icon"
                aria-label="Controls help"
                data-tooltip={CONTROLS_HELP_TEXT}
                tabIndex={0}
              >
                ?
              </span>
              <button type="button" className="button" onClick={resetSliderDefaults}>
                Reset Sliders
              </button>
            </div>
          </div>

          <div className="control-stack control-stack--dense">
            <div className="slider-field">
              <span>Playback rate</span>
              <div className="preset-row">
                {PLAYBACK_RATE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`preset-chip ${Math.abs(playbackRate - preset) < 0.001 ? 'preset-chip--active' : ''}`.trim()}
                    onClick={() => setPlaybackRate(normalizePlaybackRate(preset))}
                    disabled={!fileUrl}
                  >
                    {preset.toFixed(2).replace(/\.00$/, '')}x
                  </button>
                ))}
              </div>
            </div>

            <label className="slider-field" htmlFor="wave-zoom">
              <span>Waveform zoom: {zoom}px/sec</span>
              <input
                id="wave-zoom"
                type="range"
                min={ZOOM_MIN}
                max={ZOOM_MAX}
                step={ZOOM_STEP}
                value={zoom}
                onChange={(event) => setZoom(Number(event.target.value))}
                disabled={!fileUrl}
              />
            </label>

            <label
              className="slider-field"
              title={DETECTION_CONTROL_TOOLTIPS.silenceThresholdDb}
            >
              <span>Silence threshold: {draftDetectionSettings.silenceThresholdDb} dB</span>
              <input
                type="range"
                min={-60}
                max={-16}
                step={1}
                title={DETECTION_CONTROL_TOOLTIPS.silenceThresholdDb}
                value={draftDetectionSettings.silenceThresholdDb}
                onChange={(event) =>
                  handleDetectionSettingDraftChange(
                    'silenceThresholdDb',
                    Number(event.target.value),
                  )
                }
                onPointerUp={commitDraftDetectionSettings}
                onBlur={commitDraftDetectionSettings}
                onKeyUp={(event) => {
                  if (isSliderCommitKey(event.key)) {
                    commitDraftDetectionSettings();
                  }
                }}
                disabled={!fileUrl}
              />
            </label>

            <label
              className="slider-field"
              title={DETECTION_CONTROL_TOOLTIPS.minSilenceMs}
            >
              <span>Minimum silence: {draftDetectionSettings.minSilenceMs} ms</span>
              <input
                type="range"
                min={80}
                max={800}
                step={10}
                title={DETECTION_CONTROL_TOOLTIPS.minSilenceMs}
                value={draftDetectionSettings.minSilenceMs}
                onChange={(event) =>
                  handleDetectionSettingDraftChange(
                    'minSilenceMs',
                    Number(event.target.value),
                  )
                }
                onPointerUp={commitDraftDetectionSettings}
                onBlur={commitDraftDetectionSettings}
                onKeyUp={(event) => {
                  if (isSliderCommitKey(event.key)) {
                    commitDraftDetectionSettings();
                  }
                }}
                disabled={!fileUrl}
              />
            </label>

            <label
              className="slider-field"
              title={DETECTION_CONTROL_TOOLTIPS.minSegmentMs}
            >
              <span>Minimum segment: {draftDetectionSettings.minSegmentMs} ms</span>
              <input
                type="range"
                min={200}
                max={1800}
                step={20}
                title={DETECTION_CONTROL_TOOLTIPS.minSegmentMs}
                value={draftDetectionSettings.minSegmentMs}
                onChange={(event) =>
                  handleDetectionSettingDraftChange(
                    'minSegmentMs',
                    Number(event.target.value),
                  )
                }
                onPointerUp={commitDraftDetectionSettings}
                onBlur={commitDraftDetectionSettings}
                onKeyUp={(event) => {
                  if (isSliderCommitKey(event.key)) {
                    commitDraftDetectionSettings();
                  }
                }}
                disabled={!fileUrl}
              />
            </label>

            <label
              className="slider-field"
              title={DETECTION_CONTROL_TOOLTIPS.paddingMs}
            >
              <span>Padding: {draftDetectionSettings.paddingMs} ms</span>
              <input
                type="range"
                min={0}
                max={500}
                step={10}
                title={DETECTION_CONTROL_TOOLTIPS.paddingMs}
                value={draftDetectionSettings.paddingMs}
                onChange={(event) =>
                  handleDetectionSettingDraftChange('paddingMs', Number(event.target.value))
                }
                onPointerUp={commitDraftDetectionSettings}
                onBlur={commitDraftDetectionSettings}
                onKeyUp={(event) => {
                  if (isSliderCommitKey(event.key)) {
                    commitDraftDetectionSettings();
                  }
                }}
                disabled={!fileUrl}
              />
            </label>

            <label
              className="slider-field"
              title={DETECTION_CONTROL_TOOLTIPS.mergeGapMs}
            >
              <span>Merge gap: {draftDetectionSettings.mergeGapMs} ms</span>
              <input
                type="range"
                min={40}
                max={600}
                step={10}
                title={DETECTION_CONTROL_TOOLTIPS.mergeGapMs}
                value={draftDetectionSettings.mergeGapMs}
                onChange={(event) =>
                  handleDetectionSettingDraftChange('mergeGapMs', Number(event.target.value))
                }
                onPointerUp={commitDraftDetectionSettings}
                onBlur={commitDraftDetectionSettings}
                onKeyUp={(event) => {
                  if (isSliderCommitKey(event.key)) {
                    commitDraftDetectionSettings();
                  }
                }}
                disabled={!fileUrl}
              />
            </label>
          </div>
        </aside>

        <aside
          className="panel-card panel-card--suggestions"
          style={
            controlsCardHeight
              ? ({
                  '--controls-card-height': `${controlsCardHeight}px`,
                } as CSSProperties)
              : undefined
          }
        >
          <div className="panel-card__header">
            <div>
              <p className="eyebrow">Suggestions</p>
              <h2>{formatSectionsHeading(sectionSource, suggestedSegments.length)}</h2>
            </div>
            <div className="panel-card__header-actions">
              <span
                className="helper-icon"
                aria-label="Suggestions help"
                data-tooltip={SUGGESTIONS_HELP_TEXT}
                tabIndex={0}
              >
                ?
              </span>
            </div>
          </div>

          <div className="control-stack control-stack--compact">
            <div className="button-row">
              <button
                type="button"
                className="button"
                onClick={splitSectionAtPlayhead}
                disabled={!fileUrl || suggestedSegments.length === 0}
              >
                Split Playhead
              </button>
              <button
                type="button"
                className="button"
                onClick={deleteSelectedDivider}
                disabled={!fileUrl || selectedDividerIndex === null}
              >
                Delete Divider
              </button>
              <button
                type="button"
                className={`button ${sectionSource === 'custom' || hasPendingCustomRedetect ? 'button--primary' : ''}`.trim()}
                onClick={rebuildSectionsFromAudio}
                disabled={!fileUrl || !analysisSource || analysisState === 'pending'}
              >
                Re-detect
              </button>
            </div>

            {selectedDividerTime !== null || hasPendingCustomRedetect ? (
              <div className="status-chip-row">
                {selectedDividerTime !== null ? (
                  <span className="status-chip">
                    Divider {formatTimestamp(selectedDividerTime)}
                  </span>
                ) : null}
                {hasPendingCustomRedetect ? (
                  <span className="status-chip">
                    Re-detect pending
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="segment-list" role="list">
            {suggestedSegments.length === 0 ? (
              <div className="empty-state">
                <p>
                  {analysisState === 'pending'
                    ? 'Scanning the waveform for likely sentence gaps...'
                    : 'Load a file to generate clickable AB suggestions.'}
                </p>
              </div>
            ) : (
              suggestedSegments.map((segment, index) => (
                <button
                  key={segment.id}
                  ref={(element) => {
                    if (element) {
                      segmentButtonRefs.current.set(segment.id, element);
                      return;
                    }

                    segmentButtonRefs.current.delete(segment.id);
                  }}
                  type="button"
                  className={`segment-card ${selectedSegmentId === segment.id ? 'segment-card--active' : ''}`.trim()}
                  onClick={() => applySegmentSelection(segment)}
                >
                  <span className="segment-card__label">
                    {formatSectionSummary(segment, index + 1)}
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>
        </div>
      </main>
    </div>
  );
}

type StatusMessageParams = {
  fileName: string;
  loadState: LoadState;
  analysisState: AnalysisState;
  audioError: string | null;
  analysisError: string | null;
  uiNotice: string | null;
};

function getStatusMessage({
  fileName,
  loadState,
  analysisState,
  audioError,
  analysisError,
  uiNotice,
}: StatusMessageParams): string {
  if (audioError) {
    return audioError;
  }

  if (analysisError) {
    return `Analysis error: ${analysisError}`;
  }

  if (!fileName) {
    return 'Pick or drop a local audio file to start building loops.';
  }

  if (loadState === 'loading') {
    return `Loading ${fileName}...`;
  }

  if (analysisState === 'pending') {
    return `Analyzing ${fileName} for likely sentence breaks...`;
  }

  if (uiNotice) {
    return uiNotice;
  }

  return `${fileName} is ready.`;
}

function formatSectionsHeading(
  sectionSource: SectionSource,
  sectionCount: number,
): string {
  const sectionLabel = sectionCount === 1 ? 'Section' : 'Sections';
  const sourceLabel = sectionSource === 'custom' ? 'Custom' : 'Detected';

  return `${sourceLabel} - ${sectionCount} ${sectionLabel}`;
}

function areDetectionSettingsEqual(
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

function isSliderCommitKey(key: string): boolean {
  return (
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'Home' ||
    key === 'End' ||
    key === 'PageUp' ||
    key === 'PageDown'
  );
}

function doesLoopMatchSegment(loopRegion: LoopRegion, segment: SuggestedSegment): boolean {
  return (
    Math.abs(loopRegion.startSec - segment.startSec) <= 0.06 &&
    Math.abs(loopRegion.endSec - segment.endSec) <= 0.06
  );
}

function formatSectionSummary(segment: SuggestedSegment, index: number): string {
  return `Section ${index} (${formatClock(segment.startSec)} - ${formatClock(segment.endSec)}, Duration ${formatClock(segment.endSec - segment.startSec)})`;
}

function isDirectionalShortcutBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable) {
    return true;
  }

  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }

  if (!(target instanceof HTMLInputElement)) {
    return false;
  }

  return target.type !== 'button';
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable) {
    return true;
  }

  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }

  if (!(target instanceof HTMLInputElement)) {
    return false;
  }

  return !['button', 'checkbox', 'file', 'radio', 'range', 'submit'].includes(target.type);
}

export default App;
