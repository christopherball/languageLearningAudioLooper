import { formatTimestamp } from './time';
import type { SuggestedSegment } from '../types';

type AudioBufferLike = Pick<AudioBuffer, 'duration' | 'sampleRate' | 'numberOfChannels' | 'getChannelData'>;

export function toMonoSamples(audioBuffer: AudioBufferLike): Float32Array {
  if (audioBuffer.numberOfChannels === 1) {
    return Float32Array.from(audioBuffer.getChannelData(0));
  }

  const sampleLength = audioBuffer.getChannelData(0).length;
  const monoSamples = new Float32Array(sampleLength);

  for (let channelIndex = 0; channelIndex < audioBuffer.numberOfChannels; channelIndex += 1) {
    const channelData = audioBuffer.getChannelData(channelIndex);

    for (let sampleIndex = 0; sampleIndex < sampleLength; sampleIndex += 1) {
      monoSamples[sampleIndex] += channelData[sampleIndex] / audioBuffer.numberOfChannels;
    }
  }

  return monoSamples;
}

export function buildSegmentLabel(index: number, startSec: number): string {
  return `S${String(index + 1).padStart(2, '0')} - ${formatTimestamp(startSec)}`;
}

export function pickSegmentById(
  suggestions: SuggestedSegment[],
  selectedSegmentId: string | null,
): SuggestedSegment | null {
  if (!selectedSegmentId) {
    return null;
  }

  return suggestions.find((segment) => segment.id === selectedSegmentId) ?? null;
}

export function pickSegmentAtOrNearestTime(
  suggestions: SuggestedSegment[],
  timeSec: number,
): SuggestedSegment | null {
  if (suggestions.length === 0) {
    return null;
  }

  const containingSegment = suggestions.find(
    (segment) => timeSec >= segment.startSec && timeSec <= segment.endSec,
  );

  if (containingSegment) {
    return containingSegment;
  }

  let nearestSegment = suggestions[0];
  let nearestDistance = distanceToSegment(nearestSegment, timeSec);

  for (let index = 1; index < suggestions.length; index += 1) {
    const segment = suggestions[index];
    const distance = distanceToSegment(segment, timeSec);

    if (distance < nearestDistance) {
      nearestSegment = segment;
      nearestDistance = distance;
    }
  }

  return nearestSegment;
}

function distanceToSegment(segment: SuggestedSegment, timeSec: number): number {
  if (timeSec < segment.startSec) {
    return segment.startSec - timeSec;
  }

  if (timeSec > segment.endSec) {
    return timeSec - segment.endSec;
  }

  return 0;
}
