import { describe, expect, it } from 'vitest';
import {
  mergeSegmentsAtDivider,
  moveDividerToTime,
  splitSegmentAtTime,
} from '../../src/lib/segments';
import type { SuggestedSegment } from '../../src/types';

const baseSegments: SuggestedSegment[] = [
  {
    id: 'segment-1-500',
    label: 'S01 - 00:00.500',
    startSec: 0.5,
    endSec: 1.9,
    confidence: 0.8,
  },
  {
    id: 'segment-2-2400',
    label: 'S02 - 00:02.400',
    startSec: 2.4,
    endSec: 4.2,
    confidence: 0.74,
  },
];

describe('segment editing helpers', () => {
  it('splits a segment into two relabeled sections', () => {
    const result = splitSegmentAtTime(baseSegments, 3.2);

    expect(result).not.toBeNull();
    expect(result?.dividerIndex).toBe(2);
    expect(result?.segments).toHaveLength(3);
    expect(result?.segments[1]?.startSec).toBe(2.4);
    expect(result?.segments[1]?.endSec).toBe(3.2);
    expect(result?.segments[2]?.startSec).toBe(3.2);
    expect(result?.segments[2]?.label).toBe('S03 - 00:03.200');
  });

  it('merges neighboring segments when a divider is removed', () => {
    const result = mergeSegmentsAtDivider(baseSegments, 1);

    expect(result).not.toBeNull();
    expect(result?.dividerIndex).toBeNull();
    expect(result?.segments).toHaveLength(1);
    expect(result?.segments[0]?.startSec).toBe(0.5);
    expect(result?.segments[0]?.endSec).toBe(4.2);
  });

  it('moves a divider and keeps both adjacent sections valid', () => {
    const result = moveDividerToTime(baseSegments, 1, 2.8);

    expect(result).not.toBeNull();
    expect(result?.dividerIndex).toBe(1);
    expect(result?.segments[0]?.endSec).toBe(2.8);
    expect(result?.segments[1]?.startSec).toBe(2.8);
  });
});
