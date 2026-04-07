import {
  forwardRef,
  memo,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
} from 'react';
import WaveSurfer from 'wavesurfer.js';
import RegionsPlugin, { type Region } from 'wavesurfer.js/dist/plugins/regions.js';
import TimelinePlugin from 'wavesurfer.js/dist/plugins/timeline.js';
import {
  DIVIDER_REGION_PREFIX,
  LOOP_REGION_ID,
  SEGMENT_REGION_PREFIX,
} from '../constants';
import { shouldLoopWrap } from '../lib/looping';
import { normalizePlaybackRate } from '../lib/playback';
import { patchWaveSurferTiming } from '../lib/wavesurferDuration';
import type { LoopRegion, SectionSource, SuggestedSegment } from '../types';

export type WaveformPanelHandle = {
  playPause: () => Promise<void>;
  pause: () => void;
  seek: (time: number) => void;
  skip: (seconds: number) => void;
  getCurrentTime: () => number;
  isPlaying: () => boolean;
};

type WaveformPanelProps = {
  audioFile: File | null;
  fileUrl: string | null;
  loopRegion: LoopRegion;
  suggestions: SuggestedSegment[];
  sectionSource: SectionSource;
  selectedSegmentId: string | null;
  selectedDividerIndex: number | null;
  playbackRate: number;
  zoom: number;
  onTimeUpdate: (time: number) => void;
  onDurationChange: (duration: number) => void;
  onReady: (decodedData: AudioBuffer | null) => void;
  onError: (message: string) => void;
  onLoopRegionChange: (loopRegion: LoopRegion) => void;
  onAddDivider: (timeSec: number) => void;
  onDividerMove: (dividerIndex: number, timeSec: number) => void;
  onDividerSelect: (dividerIndex: number | null) => void;
  onSuggestionSelect: (segmentId: string) => void;
  onPlaybackChange: (isPlaying: boolean) => void;
};

const LOOP_REGION_COLOR = 'rgba(255, 126, 95, 0.18)';
const WAVEFORM_PROGRESS_COLOR = '#79d9d1';
const DETECTED_DIVIDER_COLOR = 'rgba(255, 233, 168, 0.9)';
const CUSTOM_DIVIDER_COLOR = 'rgba(255, 181, 138, 0.92)';
const SELECTED_DIVIDER_COLOR = 'rgba(255, 106, 132, 0.98)';

const WaveformPanel = memo(
  forwardRef<WaveformPanelHandle, WaveformPanelProps>(
    (
      {
        audioFile,
        fileUrl,
        loopRegion,
        suggestions,
        sectionSource,
        selectedSegmentId,
        selectedDividerIndex,
        playbackRate,
        zoom,
        onTimeUpdate,
        onDurationChange,
        onReady,
        onError,
        onLoopRegionChange,
        onAddDivider,
        onDividerMove,
        onDividerSelect,
        onSuggestionSelect,
        onPlaybackChange,
      },
      ref,
    ) => {
    const waveformContainerRef = useRef<HTMLDivElement | null>(null);
    const wavesurferRef = useRef<WaveSurfer | null>(null);
    const regionsPluginRef = useRef<RegionsPlugin | null>(null);
    const loopRegionRef = useRef<Region | null>(null);
    const dividerRegionsRef = useRef<Map<string, Region>>(new Map());
    const liveLoopRegionRef = useRef(loopRegion);
    const livePlaybackRateRef = useRef(normalizePlaybackRate(playbackRate));
    const liveSuggestionsRef = useRef(suggestions);

    const emitTimeUpdate = useEffectEvent(onTimeUpdate);
    const emitDurationChange = useEffectEvent(onDurationChange);
    const emitReady = useEffectEvent(onReady);
    const emitError = useEffectEvent(onError);
    const emitLoopRegionChange = useEffectEvent(onLoopRegionChange);
    const emitAddDivider = useEffectEvent(onAddDivider);
    const emitDividerMove = useEffectEvent(onDividerMove);
    const emitDividerSelect = useEffectEvent(onDividerSelect);
    const emitSuggestionSelect = useEffectEvent(onSuggestionSelect);
    const emitPlaybackChange = useEffectEvent(onPlaybackChange);
    const hasAudioSource = Boolean(audioFile ?? fileUrl);

    useEffect(() => {
      liveLoopRegionRef.current = loopRegion;
    }, [loopRegion]);

    useEffect(() => {
      livePlaybackRateRef.current = normalizePlaybackRate(playbackRate);
    }, [playbackRate]);

    useEffect(() => {
      liveSuggestionsRef.current = suggestions;
    }, [suggestions]);

    useImperativeHandle(
      ref,
      () => ({
        playPause: async () => {
          const wavesurfer = wavesurferRef.current;
          const activeLoop = liveLoopRegionRef.current;

          if (!wavesurfer) {
            return;
          }

          if (
            activeLoop.enabled &&
            (wavesurfer.getCurrentTime() < activeLoop.startSec ||
              wavesurfer.getCurrentTime() > activeLoop.endSec)
          ) {
            wavesurfer.setTime(activeLoop.startSec);
          }

          await wavesurfer.playPause();
        },
        pause: () => {
          wavesurferRef.current?.pause();
        },
        seek: (time: number) => {
          wavesurferRef.current?.setTime(time);
        },
        skip: (seconds: number) => {
          wavesurferRef.current?.skip(seconds);
        },
        getCurrentTime: () => wavesurferRef.current?.getCurrentTime() ?? 0,
        isPlaying: () => wavesurferRef.current?.isPlaying() ?? false,
      }),
      [],
    );

    useEffect(() => {
      if (!waveformContainerRef.current) {
        return;
      }

      const regionsPlugin = RegionsPlugin.create();
      const timelinePlugin = TimelinePlugin.create({
        height: 28,
        style: {
          color: '#c5d4d9',
          fontSize: '12px',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
        },
      });

      const wavesurfer = WaveSurfer.create({
        container: waveformContainerRef.current,
        height: 280,
        waveColor: '#57bfb6',
        progressColor: WAVEFORM_PROGRESS_COLOR,
        cursorColor: '#fef2d8',
        cursorWidth: 2,
        barWidth: 2,
        barGap: 1,
        barRadius: 3,
        barMinHeight: 1,
        minPxPerSec: zoom,
        autoScroll: true,
        autoCenter: true,
        dragToSeek: true,
        normalize: true,
        sampleRate: 12000,
        backend: 'MediaElement',
        hideScrollbar: false,
        plugins: [regionsPlugin, timelinePlugin],
      });
      const restoreDurationPatch = patchWaveSurferTiming(wavesurfer);

      enablePitchPreservation(wavesurfer.getMediaElement());

      wavesurferRef.current = wavesurfer;
      regionsPluginRef.current = regionsPlugin;

      const subscriptions = [
        wavesurfer.on('ready', (duration) => {
          applyPlaybackRate(wavesurfer, livePlaybackRateRef.current);
          emitDurationChange(duration);
          emitTimeUpdate(wavesurfer.getCurrentTime());
          emitReady(wavesurfer.getDecodedData());
        }),
        wavesurfer.on('decode', (duration) => {
          emitDurationChange(duration);
        }),
        wavesurfer.on('click', () => {
          emitDividerSelect(null);
        }),
        wavesurfer.on('dblclick', (relativePosition) => {
          emitAddDivider(relativePosition * wavesurfer.getDuration());
        }),
        wavesurfer.on('timeupdate', (time) => {
          emitTimeUpdate(time);
          if (shouldLoopWrap(time, liveLoopRegionRef.current)) {
            wavesurfer.setTime(liveLoopRegionRef.current.startSec);
          }
        }),
        wavesurfer.on('play', () => {
          emitPlaybackChange(true);
        }),
        wavesurfer.on('pause', () => {
          emitPlaybackChange(false);
        }),
        wavesurfer.on('finish', () => {
          emitPlaybackChange(false);
        }),
        wavesurfer.on('error', (error) => {
          if (error.name === 'AbortError') {
            return;
          }
          emitError(error.message);
        }),
        regionsPlugin.on('region-updated', (region) => {
          if (region.id !== LOOP_REGION_ID) {
            if (!region.id.startsWith(DIVIDER_REGION_PREFIX)) {
              return;
            }

            const dividerIndex = getDividerIndexFromRegionId(
              region.id,
              liveSuggestionsRef.current,
            );

            if (dividerIndex !== null) {
              emitDividerMove(dividerIndex, region.start);
            }
            return;
          }

          emitLoopRegionChange({
            startSec: region.start,
            endSec: region.end,
            enabled: true,
          });
        }),
        regionsPlugin.on('region-clicked', (region, event) => {
          event.stopPropagation();

          if (region.id.startsWith(DIVIDER_REGION_PREFIX)) {
            emitDividerSelect(
              getDividerIndexFromRegionId(region.id, liveSuggestionsRef.current),
            );
            return;
          }

          if (!region.id.startsWith(SEGMENT_REGION_PREFIX)) {
            return;
          }

          emitSuggestionSelect(region.id.replace(SEGMENT_REGION_PREFIX, ''));
        }),
      ];

      return () => {
        subscriptions.forEach((unsubscribe) => unsubscribe());
        dividerRegionsRef.current.forEach((region) => region.remove());
        dividerRegionsRef.current.clear();
        loopRegionRef.current?.remove();
        loopRegionRef.current = null;
        regionsPluginRef.current = null;
        wavesurferRef.current = null;
        restoreDurationPatch();
        wavesurfer.destroy();
      };
    }, []);

    useEffect(() => {
      const wavesurfer = wavesurferRef.current;

      if (!wavesurfer) {
        return;
      }

      applyPlaybackRate(wavesurfer, playbackRate);
    }, [playbackRate]);

    useEffect(() => {
      const wavesurfer = wavesurferRef.current;

      if (!wavesurfer || wavesurfer.getDuration() <= 0) {
        return;
      }

      wavesurfer.zoom(zoom);
    }, [zoom]);

    useEffect(() => {
      const wavesurfer = wavesurferRef.current;

      if (!wavesurfer) {
        return;
      }

      if (!audioFile && !fileUrl) {
        emitPlaybackChange(false);
        return;
      }

      const loadPromise = audioFile ? wavesurfer.loadBlob(audioFile) : wavesurfer.load(fileUrl!);

      void loadPromise.catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') {
          return;
        }
        emitError(error instanceof Error ? error.message : 'Unable to load audio');
      });
    }, [audioFile, fileUrl]);

    useEffect(() => {
      const regionsPlugin = regionsPluginRef.current;

      if (!regionsPlugin) {
        return;
      }

      if (!loopRegion.enabled || loopRegion.endSec <= loopRegion.startSec) {
        loopRegionRef.current?.remove();
        loopRegionRef.current = null;
        return;
      }

      if (!loopRegionRef.current) {
        loopRegionRef.current = regionsPlugin.addRegion({
          id: LOOP_REGION_ID,
          start: loopRegion.startSec,
          end: loopRegion.endSec,
          drag: true,
          resize: true,
          resizeStart: true,
          resizeEnd: true,
          minLength: 0.05,
          color: LOOP_REGION_COLOR,
        });
        return;
      }

      loopRegionRef.current.setOptions({
        start: loopRegion.startSec,
        end: loopRegion.endSec,
        color: LOOP_REGION_COLOR,
        drag: true,
        resize: true,
        resizeStart: true,
        resizeEnd: true,
      });
    }, [loopRegion]);

    useEffect(() => {
      const regionsPlugin = regionsPluginRef.current;

      if (!regionsPlugin) {
        return;
      }

      const regionMap = dividerRegionsRef.current;
      const nextDividerIds = new Set(
        suggestions.slice(1).map((segment) => `${DIVIDER_REGION_PREFIX}${segment.id}`),
      );

      for (const [regionId, region] of regionMap.entries()) {
        if (!nextDividerIds.has(regionId)) {
          region.remove();
          regionMap.delete(regionId);
        }
      }

      for (let dividerIndex = 1; dividerIndex < suggestions.length; dividerIndex += 1) {
        const segment = suggestions[dividerIndex];

        if (!segment) {
          continue;
        }

        const regionId = `${DIVIDER_REGION_PREFIX}${segment.id}`;
        const existingRegion = regionMap.get(regionId);
        const dividerColor =
          selectedDividerIndex === dividerIndex
            ? SELECTED_DIVIDER_COLOR
            : sectionSource === 'custom'
              ? CUSTOM_DIVIDER_COLOR
              : DETECTED_DIVIDER_COLOR;

        if (!existingRegion) {
          const region = regionsPlugin.addRegion({
            id: regionId,
            start: segment.startSec,
            end: segment.startSec,
            drag: true,
            resize: false,
            resizeStart: false,
            resizeEnd: false,
            color: dividerColor,
          });
          regionMap.set(regionId, region);
          continue;
        }

        existingRegion.setOptions({
          start: segment.startSec,
          end: segment.startSec,
          color: dividerColor,
          drag: true,
          resize: false,
          resizeStart: false,
          resizeEnd: false,
        });
      }
    }, [sectionSource, selectedDividerIndex, selectedSegmentId, suggestions]);

    return (
      <div className="waveform-surface">
        <div
          className={`waveform-stage ${hasAudioSource ? '' : 'waveform-stage--empty'}`.trim()}
        >
          {!hasAudioSource ? (
            <div className="waveform-stage__placeholder">
              <p>Drop an audio file here or use the open button.</p>
              <p>MP3, WAV, OGG, M4A, and AAC work when the browser can decode them.</p>
            </div>
          ) : null}
          <div ref={waveformContainerRef} className="waveform-stage__canvas" />
        </div>
      </div>
    );
    },
  ),
);

WaveformPanel.displayName = 'WaveformPanel';

export default WaveformPanel;

type PitchPreservingMedia = HTMLMediaElement & {
  preservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
};

function enablePitchPreservation(mediaElement: HTMLMediaElement): void {
  const pitchPreservingMedia = mediaElement as PitchPreservingMedia;

  pitchPreservingMedia.preservesPitch = true;
  pitchPreservingMedia.webkitPreservesPitch = true;
  pitchPreservingMedia.mozPreservesPitch = true;
}

function applyPlaybackRate(wavesurfer: WaveSurfer, playbackRate: number): void {
  const mediaElement = wavesurfer.getMediaElement();
  const normalizedRate = normalizePlaybackRate(playbackRate);

  enablePitchPreservation(mediaElement);
  mediaElement.defaultPlaybackRate = normalizedRate;
  mediaElement.playbackRate = normalizedRate;
  wavesurfer.setPlaybackRate(normalizedRate, true);
}

function getDividerIndexFromRegionId(
  regionId: string,
  suggestions: SuggestedSegment[],
): number | null {
  const segmentId = regionId.replace(DIVIDER_REGION_PREFIX, '');
  const dividerIndex = suggestions.findIndex((segment) => segment.id === segmentId);

  return dividerIndex > 0 ? dividerIndex : null;
}
