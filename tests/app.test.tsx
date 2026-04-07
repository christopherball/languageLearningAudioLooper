import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type ForwardedRef,
} from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type {
  DetectionSettings,
  DetectionWorkerRequest,
  DetectionWorkerResponse,
  SectionSource,
  SuggestedSegment,
} from '../src/types';

class MockWorker {
  onmessage: ((event: MessageEvent<DetectionWorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;

  postMessage(message: DetectionWorkerRequest): void {
    if (message.type === 'load-source' || message.type === 'reanalyze') {
      const suggestions = buildSuggestions(message.settings);
      queueMicrotask(() => {
        this.onmessage?.({
          data: {
            type: 'analysis-complete',
            requestId: message.requestId,
            fileKey: message.fileKey,
            suggestions,
          },
        } as MessageEvent<DetectionWorkerResponse>);
      });
    }
  }

  terminate(): void {}
}

vi.mock('../src/lib/workerClient', () => ({
  createDetectionWorker: () => {
    return new MockWorker() as unknown as Worker;
  },
}));

vi.mock('../src/components/WaveformPanel', () => {
  const MockWaveformPanel = forwardRef(function MockWaveformPanel(
    props: {
      audioFile: File | null;
      fileUrl: string | null;
      suggestions: SuggestedSegment[];
      sectionSource: SectionSource;
      selectedSegmentId: string | null;
      selectedDividerIndex: number | null;
      onDurationChange: (duration: number) => void;
      onReady: (decodedData: AudioBuffer | null) => void;
      onTimeUpdate: (time: number) => void;
      onLoopRegionChange: (loopRegion: {
        startSec: number;
        endSec: number;
        enabled: boolean;
      }) => void;
      onAddDivider: (timeSec: number) => void;
      onDividerMove: (dividerIndex: number, timeSec: number) => void;
      onDividerSelect: (dividerIndex: number | null) => void;
      onSuggestionSelect: (segmentId: string) => void;
      onPlaybackChange: (isPlaying: boolean) => void;
    },
    ref: ForwardedRef<{
      playPause: () => Promise<void>;
      pause: () => void;
      seek: (time: number) => void;
      skip: (seconds: number) => void;
      getCurrentTime: () => number;
      isPlaying: () => boolean;
    }>,
  ) {
    const currentTimeRef = useRef(1.5);
    const playingRef = useRef(false);
    const activeSegment =
      props.suggestions.find((segment) => segment.id === props.selectedSegmentId) ?? null;

    useEffect(() => {
      if (!props.audioFile) {
        return;
      }

      props.onDurationChange(18);
      props.onReady(createAudioBufferMock());
      props.onTimeUpdate(currentTimeRef.current);
      props.onPlaybackChange(false);
    }, [props.audioFile, props.fileUrl]);

    useImperativeHandle(
      ref,
      () => ({
        playPause: async () => {
          playingRef.current = !playingRef.current;
          props.onPlaybackChange(playingRef.current);
        },
        pause: () => {
          playingRef.current = false;
          props.onPlaybackChange(false);
        },
        seek: (time: number) => {
          currentTimeRef.current = time;
          props.onTimeUpdate(time);
        },
        skip: (seconds: number) => {
          currentTimeRef.current += seconds;
          props.onTimeUpdate(currentTimeRef.current);
        },
        getCurrentTime: () => currentTimeRef.current,
        isPlaying: () => playingRef.current,
      }),
      [props],
    );

    return (
      <div>
        <div data-testid="mock-waveform">mock waveform</div>
        <div data-testid="mock-suggestion-count">{props.suggestions.length}</div>
        <div data-testid="mock-section-source">{props.sectionSource}</div>
        <div data-testid="mock-selected-segment">
          {props.selectedSegmentId ?? 'none'}
        </div>
        <div data-testid="mock-selected-divider">
          {props.selectedDividerIndex ?? 'none'}
        </div>
        <div data-testid="mock-selected-segment-range">
          {activeSegment
            ? `${activeSegment.startSec.toFixed(3)}-${activeSegment.endSec.toFixed(3)}`
            : 'none'}
        </div>
        <button
          type="button"
          onClick={() => {
            currentTimeRef.current = 3.2;
            props.onTimeUpdate(3.2);
          }}
        >
          Mock Set Playhead
        </button>
        <button
          type="button"
          onClick={() =>
            props.onLoopRegionChange({ startSec: 4, endSec: 6, enabled: true })
          }
        >
          Mock Drag Loop
        </button>
        <button type="button" onClick={() => props.onSuggestionSelect('segment-a')}>
          Mock Overlay Select
        </button>
        <button type="button" onClick={() => props.onAddDivider(3.2)}>
          Mock Waveform Split
        </button>
        <button type="button" onClick={() => props.onDividerSelect(1)}>
          Mock Select Divider
        </button>
        <button type="button" onClick={() => props.onDividerMove(1, 2.8)}>
          Mock Move Divider
        </button>
      </div>
    );
  });

  return {
    __esModule: true,
    default: MockWaveformPanel,
  };
});

describe('Language Learning Audio Looper app', () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
  });

  it('auto-seeds the first detected section into the AB loop on a fresh file load', async () => {
    render(<App />);

    uploadAudioFile(createAudioFile('fresh.mp3'));

    await screen.findByRole('button', { name: /Section 1/i });
    await waitFor(() => {
      expect(screen.getByTestId('loop-start-value')).toHaveTextContent('00:00.500');
    });

    expect(screen.getByTestId('loop-end-value')).toHaveTextContent('00:01.900');
    expect(screen.getByTestId('mock-selected-segment')).toHaveTextContent('segment-a');
    expect(screen.getByTestId('mock-selected-segment-range')).toHaveTextContent(
      '0.500-1.900',
    );
  });

  it('loads a file and syncs loop timestamps from waveform drags', async () => {
    render(<App />);
    const user = userEvent.setup();

    uploadAudioFile(createAudioFile('lesson.mp3'));

    await waitFor(() => {
      expect(screen.getByTestId('mock-suggestion-count')).toHaveTextContent('2');
    });

    await user.click(screen.getByRole('button', { name: 'Mock Drag Loop' }));

    expect(screen.getByTestId('loop-start-value')).toHaveTextContent('00:04.000');
    expect(screen.getByTestId('loop-end-value')).toHaveTextContent('00:06.000');
  });

  it('clicking a suggested segment sets the AB markers and seeks to the segment start', async () => {
    render(<App />);
    const user = userEvent.setup();

    uploadAudioFile(createAudioFile('dialog.mp3'));

    const segmentButton = await screen.findByRole('button', {
      name: /Section 1/i,
    });

    await user.click(segmentButton);

    expect(screen.getByTestId('loop-start-value')).toHaveTextContent('00:00.500');
    expect(screen.getByTestId('loop-end-value')).toHaveTextContent('00:01.900');
    expect(screen.getByTestId('mock-selected-segment')).toHaveTextContent('segment-a');
    expect(screen.getByTestId('mock-selected-segment-range')).toHaveTextContent(
      '0.500-1.900',
    );
  });

  it('consolidates section mode and count into the suggestions header', async () => {
    render(<App />);
    const user = userEvent.setup();

    uploadAudioFile(createAudioFile('header.mp3'));

    await screen.findByRole('button', { name: /Section 1/i });

    expect(
      screen.getByRole('heading', { name: 'Detected - 2 Sections' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/suggestions ready for looping/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mock Set Playhead' }));
    await user.click(screen.getByRole('button', { name: 'Split Playhead' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Custom - 3 Sections' }),
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByText(/Custom sections are active\. Re-detect when you want to rebuild from audio\./i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Custom sections active/i)).not.toBeInTheDocument();
  });

  it('uses the space bar as a global play pause shortcut', async () => {
    render(<App />);

    uploadAudioFile(createAudioFile('shortcut.mp3'));

    await screen.findByRole('button', { name: /Section 1/i });

    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('uses the left and right arrow keys to skip backward and forward by two seconds', async () => {
    render(<App />);

    uploadAudioFile(createAudioFile('arrows.mp3'));

    await screen.findByRole('button', { name: /Section 1/i });
    await waitFor(() => {
      expect(screen.getByTestId('current-time-value')).toHaveTextContent('00:00.500');
    });

    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(screen.getByTestId('current-time-value')).toHaveTextContent('00:02.500');

    fireEvent.keyDown(window, { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(screen.getByTestId('current-time-value')).toHaveTextContent('00:00.500');
  });

  it('re-enabling loop while playback is in another section snaps to the nearest detected segment', async () => {
    render(<App />);
    const user = userEvent.setup();

    uploadAudioFile(createAudioFile('listen.mp3'));

    await screen.findByRole('button', { name: /Section 1/i });
    await waitFor(() => {
      expect(screen.getByTestId('loop-start-value')).toHaveTextContent('00:00.500');
    });

    const loopToggle = screen.getByRole('button', { name: 'Disable Loop' });
    await user.click(loopToggle);
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await user.click(screen.getByRole('button', { name: 'Mock Set Playhead' }));
    await user.click(screen.getByRole('button', { name: 'Enable Loop' }));

    await waitFor(() => {
      expect(screen.getByTestId('loop-start-value')).toHaveTextContent('00:02.400');
    });

    expect(screen.getByTestId('loop-end-value')).toHaveTextContent('00:04.200');
    expect(screen.getByTestId('mock-selected-segment')).toHaveTextContent('segment-b');
    expect(screen.getByTestId('mock-selected-segment-range')).toHaveTextContent(
      '2.400-4.200',
    );
    expect(screen.getByRole('button', { name: /Section 2/i })).toHaveClass(
      'segment-card--active',
    );
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it('adds hover help to the sentence detection sliders', () => {
    render(<App />);

    expect(screen.getByLabelText('Controls help')).toHaveAttribute(
      'data-tooltip',
      expect.stringContaining('Use the waveform directly'),
    );
    expect(screen.getByLabelText('Suggestions help')).toHaveAttribute(
      'data-tooltip',
      expect.stringContaining('Double-click the waveform'),
    );
    expect(screen.getByLabelText(/Silence threshold/i)).toHaveAttribute(
      'title',
      expect.stringContaining('How quiet the waveform must get'),
    );
    expect(screen.getByLabelText(/Minimum silence/i)).toHaveAttribute(
      'title',
      expect.stringContaining('How long a quiet gap must last'),
    );
    expect(screen.getByLabelText(/Minimum segment/i)).toHaveAttribute(
      'title',
      expect.stringContaining('The shortest detected section allowed'),
    );
    expect(screen.getByLabelText(/Padding/i)).toHaveAttribute(
      'title',
      expect.stringContaining('Adds a little time before and after'),
    );
    expect(screen.getByLabelText(/Merge gap/i)).toHaveAttribute(
      'title',
      expect.stringContaining('If two speech chunks are separated'),
    );
  });

  it('creates custom sections from a manual split and keeps them until re-detect is requested', async () => {
    render(<App />);
    const user = userEvent.setup();

    uploadAudioFile(createAudioFile('customize.mp3'));

    await screen.findByRole('button', { name: /Section 1/i });
    await user.click(screen.getByRole('button', { name: 'Mock Set Playhead' }));
    await user.click(screen.getByRole('button', { name: 'Split Playhead' }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(3);
    });

    expect(screen.getByTestId('mock-section-source')).toHaveTextContent('custom');
    expect(screen.getByTestId('mock-selected-divider')).toHaveTextContent('2');
    expect(screen.getByRole('button', { name: /Section 3/i })).toBeInTheDocument();

    const minimumSilenceSlider = screen.getByLabelText(/Minimum silence/i);
    fireEvent.change(minimumSilenceSlider, {
      target: { value: '600' },
    });
    fireEvent.pointerUp(minimumSilenceSlider);

    await waitFor(() => {
      expect(screen.getByTestId('mock-section-source')).toHaveTextContent('custom');
    });
    expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Re-detect' }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(1);
    });

    expect(screen.getByTestId('mock-section-source')).toHaveTextContent('detected');
  });

  it('deletes a selected divider to merge neighboring custom sections', async () => {
    render(<App />);
    const user = userEvent.setup();

    uploadAudioFile(createAudioFile('merge.mp3'));

    await screen.findByRole('button', { name: /Section 1/i });
    await user.click(screen.getByRole('button', { name: 'Mock Set Playhead' }));
    await user.click(screen.getByRole('button', { name: 'Split Playhead' }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(3);
    });

    await user.click(screen.getByRole('button', { name: 'Delete Divider' }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(2);
    });

    expect(screen.getByTestId('mock-section-source')).toHaveTextContent('custom');
    expect(screen.getByTestId('mock-selected-divider')).toHaveTextContent('none');
  });

  it('re-runs detection when sensitivity controls are committed', async () => {
    render(<App />);
    const user = userEvent.setup();

    uploadAudioFile(createAudioFile('practice.mp3'));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(2);
    });

    const minimumSilenceSlider = screen.getByLabelText(/Minimum silence/i);

    fireEvent.change(minimumSilenceSlider, {
      target: { value: '600' },
    });

    expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(2);

    fireEvent.pointerUp(minimumSilenceSlider);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(1);
    });

    await user.click(screen.getByRole('button', { name: /Section 1/i }));

    expect(screen.getByTestId('loop-end-value')).toHaveTextContent('00:03.400');
    expect(screen.getByTestId('mock-selected-segment-range')).toHaveTextContent(
      '0.500-3.400',
    );
  });

  it('restores persisted markers and settings when the same file is opened again', async () => {
    render(<App />);
    const user = userEvent.setup();

    const file = createAudioFile('repeat.mp3');
    uploadAudioFile(file);
    await screen.findByRole('button', { name: /Section 1/i });

    await user.click(screen.getByRole('button', { name: 'Mock Drag Loop' }));

    await user.click(screen.getByRole('button', { name: '0.75x' }));

    const zoomSlider = screen.getByRole('slider', { name: /Waveform zoom/i });
    fireEvent.change(zoomSlider, { target: { value: '140' } });

    await waitFor(() => {
      expect(window.localStorage.length).toBeGreaterThan(0);
    });

    uploadAudioFile(file);
    await screen.findByRole('button', { name: /Section 1/i });

    expect(screen.getByTestId('loop-start-value')).toHaveTextContent('00:04.000');
    expect(screen.getByTestId('loop-end-value')).toHaveTextContent('00:06.000');
    expect(screen.getByRole('button', { name: '0.75x' })).toHaveClass(
      'preset-chip--active',
    );
    expect(zoomSlider).toHaveValue('140');
  });

  it('resets playback, zoom, and detection sliders back to defaults', async () => {
    render(<App />);
    const user = userEvent.setup();

    uploadAudioFile(createAudioFile('resettable.mp3'));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(2);
    });

    await user.click(screen.getByRole('button', { name: '0.75x' }));

    const zoomSlider = screen.getByRole('slider', { name: /Waveform zoom/i });
    fireEvent.change(zoomSlider, { target: { value: '140' } });

    const minimumSilenceSlider = screen.getByLabelText(/Minimum silence/i);
    fireEvent.change(minimumSilenceSlider, {
      target: { value: '600' },
    });
    fireEvent.pointerUp(minimumSilenceSlider);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(1);
    });

    await user.click(screen.getByRole('button', { name: 'Reset Sliders' }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(2);
    });

    expect(screen.getByRole('button', { name: '1x' })).toHaveClass('preset-chip--active');
    expect(zoomSlider).toHaveValue('80');
    expect(minimumSilenceSlider).toHaveValue('300');
  });

  it('restores custom sections for the same file after reopening it', async () => {
    render(<App />);
    const user = userEvent.setup();

    const file = createAudioFile('edited.mp3');
    uploadAudioFile(file);
    await screen.findByRole('button', { name: /Section 1/i });

    await user.click(screen.getByRole('button', { name: 'Mock Set Playhead' }));
    await user.click(screen.getByRole('button', { name: 'Split Playhead' }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(3);
    });

    uploadAudioFile(file);

    await screen.findByRole('button', { name: /Section 3/i });

    expect(screen.getAllByRole('button', { name: /Section /i })).toHaveLength(3);
    expect(screen.getByTestId('mock-section-source')).toHaveTextContent('custom');
  });
});

function createAudioFile(name: string): File {
  return new File(['pretend audio bytes'], name, {
    type: 'audio/mp3',
    lastModified: 1700000000000,
  });
}

function uploadAudioFile(file: File) {
  const input = document.querySelector('input[type="file"]');

  if (!(input instanceof HTMLInputElement)) {
    throw new Error('Expected hidden file input to exist.');
  }

  const files = {
    0: file,
    length: 1,
    item: (index: number) => (index === 0 ? file : null),
  } as unknown as FileList;

  fireEvent.change(input, {
    target: {
      files,
    },
  });
}

function createAudioBufferMock(): AudioBuffer {
  const samples = new Float32Array(8000);

  for (let index = 800; index < 2000; index += 1) {
    samples[index] = Math.sin(index / 13) * 0.65;
  }

  for (let index = 2800; index < 4400; index += 1) {
    samples[index] = Math.sin(index / 11) * 0.72;
  }

  return {
    duration: 1,
    sampleRate: 8000,
    numberOfChannels: 1,
    getChannelData: () => samples,
  } as unknown as AudioBuffer;
}

function buildSuggestions(settings: DetectionSettings): SuggestedSegment[] {
  if (settings.minSilenceMs >= 500) {
    return [
      {
        id: 'segment-a',
        label: 'S01 - 00:00.500',
        startSec: 0.5,
        endSec: 3.4,
        confidence: 0.82,
      },
    ];
  }

  return [
    {
      id: 'segment-a',
      label: 'S01 - 00:00.500',
      startSec: 0.5,
      endSec: 1.9,
      confidence: 0.8,
    },
    {
      id: 'segment-b',
      label: 'S02 - 00:02.400',
      startSec: 2.4,
      endSec: 4.2,
      confidence: 0.74,
    },
  ];
}
