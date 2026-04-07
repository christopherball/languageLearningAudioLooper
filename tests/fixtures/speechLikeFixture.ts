const SAMPLE_RATE = 8000;
const WINDOW = 0.02;

type SegmentShape = {
  durationSec: number;
  amplitude: number;
  carrierHz: number;
};

const SPEECH_SEGMENTS: SegmentShape[] = [
  { durationSec: 0.42, amplitude: 0.72, carrierHz: 170 },
  { durationSec: 0.36, amplitude: 0.66, carrierHz: 210 },
  { durationSec: 0.48, amplitude: 0.74, carrierHz: 195 },
];

const SILENCE_GAPS = [0.24, 0.32, 0.28];

export const speechLikeFixture = buildFixture();

function buildFixture(): {
  samples: Float32Array;
  sampleRate: number;
  duration: number;
} {
  const totalDuration =
    SILENCE_GAPS.reduce((sum, gap) => sum + gap, 0) +
    SPEECH_SEGMENTS.reduce((sum, segment) => sum + segment.durationSec, 0);
  const totalSamples = Math.floor(totalDuration * SAMPLE_RATE);
  const samples = new Float32Array(totalSamples);
  let cursor = 0;

  for (let index = 0; index < SPEECH_SEGMENTS.length; index += 1) {
    cursor += writeSilence(samples, cursor, SILENCE_GAPS[index] ?? 0);
    cursor += writeSpeech(samples, cursor, SPEECH_SEGMENTS[index]);
  }

  return {
    samples,
    sampleRate: SAMPLE_RATE,
    duration: samples.length / SAMPLE_RATE,
  };
}

function writeSilence(
  output: Float32Array,
  sampleOffset: number,
  durationSec: number,
): number {
  return Math.floor(durationSec * SAMPLE_RATE);
}

function writeSpeech(
  output: Float32Array,
  sampleOffset: number,
  segment: SegmentShape,
): number {
  const segmentSamples = Math.floor(segment.durationSec * SAMPLE_RATE);
  const syllableLength = Math.max(1, Math.floor(WINDOW * SAMPLE_RATE));

  for (let index = 0; index < segmentSamples; index += 1) {
    const absoluteIndex = sampleOffset + index;
    const time = index / SAMPLE_RATE;
    const carrier = Math.sin(2 * Math.PI * segment.carrierHz * time);
    const pulseIndex = Math.floor(index / syllableLength);
    const pulsePhase = (index % syllableLength) / syllableLength;
    const envelope = pulseIndex % 2 === 0 ? Math.sin(Math.PI * pulsePhase) ** 2 : 0.25;
    output[absoluteIndex] = carrier * envelope * segment.amplitude;
  }

  return segmentSamples;
}
