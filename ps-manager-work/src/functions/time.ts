export function parseTimestamp(value?: string | null): number {
  if (!value) return NaN;
  return new Date(value.includes('T') ? value : value.replace(' ', 'T')).getTime();
}

export function getSessionTiming(
  startTime?: string | null,
  durationMinutes?: number | null,
  now = Date.now(),
): { startMs: number; endMs: number; remainingMs: number; elapsedMs: number } | null {
  const startMs = parseTimestamp(startTime);
  const duration = Number(durationMinutes);

  if (!Number.isFinite(startMs) || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }

  const durationMs = duration * 60_000;
  const endMs = startMs + durationMs;

  return {
    startMs,
    endMs,
    remainingMs: Math.max(0, endMs - now),
    elapsedMs: Math.max(0, now - startMs),
  };
}

export function formatClock(totalMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(totalMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

export function formatDurationLabel(minutes: number): string {
  const safeMinutes = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(safeMinutes / 60);
  const mins = safeMinutes % 60;

  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}
