import { describe, expect, it } from 'vitest';
import { formatTimestamp, parseTimestampInput } from '../../src/lib/time';

describe('time formatting', () => {
  it('formats seconds into mm:ss.SSS', () => {
    expect(formatTimestamp(61.234)).toBe('01:01.234');
    expect(formatTimestamp(3723.8)).toBe('62:03.800');
  });

  it('parses flexible timestamp inputs', () => {
    expect(parseTimestampInput('75.5')).toBe(75.5);
    expect(parseTimestampInput('01:15.500')).toBe(75.5);
    expect(parseTimestampInput('01:02:03.250')).toBe(3723.25);
    expect(parseTimestampInput('')).toBeNull();
    expect(parseTimestampInput('nope')).toBeNull();
  });
});
