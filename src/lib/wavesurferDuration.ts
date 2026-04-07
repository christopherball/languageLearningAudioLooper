type WaveSurferTimingLike = {
  getDuration: () => number;
  getDecodedData: () => AudioBuffer | null;
  getCurrentTime: () => number;
  setTime: (time: number) => void;
  getMediaElement: () => HTMLMediaElement;
};

export function getPreferredWaveformDuration(
  wavesurfer: Pick<
    WaveSurferTimingLike,
    'getDuration' | 'getDecodedData' | 'getMediaElement'
  >,
): number {
  const decodedDuration = getDecodedDuration(wavesurfer);

  if (decodedDuration > 0) {
    return decodedDuration;
  }

  const mediaDuration = getMediaDuration(wavesurfer);

  if (mediaDuration > 0) {
    return mediaDuration;
  }

  return wavesurfer.getDuration();
}

export function mapMediaTimeToWaveformTime(
  wavesurfer: Pick<
    WaveSurferTimingLike,
    'getDuration' | 'getDecodedData' | 'getMediaElement'
  >,
  mediaTime: number,
): number {
  const decodedDuration = getDecodedDuration(wavesurfer);
  const mediaDuration = getMediaDuration(wavesurfer);

  if (decodedDuration > 0 && mediaDuration > 0) {
    return clampTime((mediaTime * decodedDuration) / mediaDuration, decodedDuration);
  }

  return clampTime(mediaTime, getPreferredWaveformDuration(wavesurfer));
}

export function mapWaveformTimeToMediaTime(
  wavesurfer: Pick<
    WaveSurferTimingLike,
    'getDuration' | 'getDecodedData' | 'getMediaElement'
  >,
  waveformTime: number,
): number {
  const decodedDuration = getDecodedDuration(wavesurfer);
  const mediaDuration = getMediaDuration(wavesurfer);

  if (decodedDuration > 0 && mediaDuration > 0) {
    return clampTime((waveformTime * mediaDuration) / decodedDuration, mediaDuration);
  }

  return clampTime(waveformTime, getPreferredWaveformDuration(wavesurfer));
}

export function patchWaveSurferTiming(
  wavesurfer: WaveSurferTimingLike,
): () => void {
  const originalGetDuration = wavesurfer.getDuration.bind(wavesurfer);
  const originalGetCurrentTime = wavesurfer.getCurrentTime.bind(wavesurfer);
  const originalSetTime = wavesurfer.setTime.bind(wavesurfer);

  wavesurfer.getDuration = () => {
    const decodedDuration = getDecodedDuration(wavesurfer);

    if (decodedDuration > 0) {
      return decodedDuration;
    }

    const mediaDuration = getMediaDuration(wavesurfer);

    if (mediaDuration > 0) {
      return mediaDuration;
    }

    return originalGetDuration();
  };

  wavesurfer.getCurrentTime = () =>
    mapMediaTimeToWaveformTime(wavesurfer, originalGetCurrentTime());

  wavesurfer.setTime = (time: number) => {
    originalSetTime(mapWaveformTimeToMediaTime(wavesurfer, time));
  };

  return () => {
    wavesurfer.getDuration = originalGetDuration;
    wavesurfer.getCurrentTime = originalGetCurrentTime;
    wavesurfer.setTime = originalSetTime;
  };
}

function getDecodedDuration(
  wavesurfer: Pick<WaveSurferTimingLike, 'getDecodedData'>,
): number {
  return wavesurfer.getDecodedData()?.duration ?? 0;
}

function getMediaDuration(
  wavesurfer: Pick<WaveSurferTimingLike, 'getMediaElement'>,
): number {
  const duration = wavesurfer.getMediaElement().duration;

  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function clampTime(time: number, duration: number): number {
  return Math.max(0, Math.min(time, duration));
}
