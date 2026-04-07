import { describe, expect, it } from 'vitest';
import {
  getPreferredWaveformDuration,
  mapMediaTimeToWaveformTime,
  mapWaveformTimeToMediaTime,
  patchWaveSurferTiming,
} from '../../src/lib/wavesurferDuration';

describe('wavesurfer duration helpers', () => {
  function createWaveSurferStub() {
    let mediaTime = 0;

    return {
      getDuration: () => 17.12,
      getDecodedData: () => ({ duration: 16.84 } as AudioBuffer),
      getMediaElement: () => ({ duration: 17.12 } as HTMLMediaElement),
      getCurrentTime: () => mediaTime,
      setTime: (time: number) => {
        mediaTime = time;
      },
    };
  }

  it('prefers the decoded buffer duration when it is available', () => {
    expect(
      getPreferredWaveformDuration({
        getDuration: () => 17.12,
        getDecodedData: () => ({ duration: 16.84 } as AudioBuffer),
        getMediaElement: () => ({ duration: 17.12 } as HTMLMediaElement),
      }),
    ).toBe(16.84);
  });

  it('falls back to the media duration when decoded data is unavailable', () => {
    expect(
      getPreferredWaveformDuration({
        getDuration: () => 18.5,
        getDecodedData: () => null,
        getMediaElement: () => ({ duration: 17.12 } as HTMLMediaElement),
      }),
    ).toBe(17.12);
  });

  it('maps media playback time onto the decoded waveform timeline', () => {
    const wavesurfer = createWaveSurferStub();

    expect(mapMediaTimeToWaveformTime(wavesurfer, 8.56)).toBeCloseTo(8.42, 2);
    expect(mapWaveformTimeToMediaTime(wavesurfer, 8.42)).toBeCloseTo(8.56, 2);
  });

  it('patches waveform timing so playback and visuals share the same clock', () => {
    const wavesurfer = createWaveSurferStub();
    const restore = patchWaveSurferTiming(wavesurfer);

    expect(wavesurfer.getDuration()).toBe(16.84);

    wavesurfer.setTime(8.42);
    expect(wavesurfer.getCurrentTime()).toBeCloseTo(8.42, 2);

    restore();

    expect(wavesurfer.getDuration()).toBe(17.12);
  });
});
