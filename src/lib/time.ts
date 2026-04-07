export function formatTimestamp(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const wholeMinutes = Math.floor(safeSeconds / 60);
  const secondPortion = safeSeconds - wholeMinutes * 60;
  const wholeSeconds = Math.floor(secondPortion);
  const milliseconds = Math.round((secondPortion - wholeSeconds) * 1000);

  if (milliseconds === 1000) {
    return formatTimestamp(safeSeconds + 0.001);
  }

  return `${String(wholeMinutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
}

export function formatClock(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const wholeHours = Math.floor(safeSeconds / 3600);
  const wholeMinutes = Math.floor((safeSeconds % 3600) / 60);
  const wholeSeconds = Math.floor(safeSeconds % 60);

  if (wholeHours > 0) {
    return `${String(wholeHours).padStart(2, '0')}:${String(wholeMinutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}`;
  }

  return `${String(wholeMinutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}`;
}

export function parseTimestampInput(value: string): number | null {
  const normalized = value.trim();

  if (!normalized) {
    return null;
  }

  const parts = normalized.split(':');

  if (parts.length > 3) {
    return null;
  }

  const parsed = parts.map((part) => Number(part));

  if (parsed.some((part) => Number.isNaN(part) || part < 0)) {
    return null;
  }

  if (parts.length === 1) {
    return parsed[0] ?? null;
  }

  if (parts.length === 2) {
    return (parsed[0] ?? 0) * 60 + (parsed[1] ?? 0);
  }

  return (parsed[0] ?? 0) * 3600 + (parsed[1] ?? 0) * 60 + (parsed[2] ?? 0);
}
