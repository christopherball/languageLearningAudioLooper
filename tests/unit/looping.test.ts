import { describe, expect, it } from 'vitest';
import {
  clampLoopRegion,
  createEnabledLoopRegion,
  shouldLoopWrap,
} from '../../src/lib/looping';

describe('loop helpers', () => {
  it('clamps loop bounds to the decoded duration', () => {
    expect(
      clampLoopRegion(
        {
          startSec: 9.8,
          endSec: 14,
          enabled: true,
        },
        10,
      ),
    ).toEqual({
      startSec: 9.8,
      endSec: 10,
      enabled: true,
    });
  });

  it('creates a valid enabled loop region', () => {
    expect(createEnabledLoopRegion(1.2, 3.4, 5)).toEqual({
      startSec: 1.2,
      endSec: 3.4,
      enabled: true,
    });
  });

  it('wraps near the loop end', () => {
    expect(
      shouldLoopWrap(4.97, {
        startSec: 1,
        endSec: 5,
        enabled: true,
      }),
    ).toBe(true);
  });
});
