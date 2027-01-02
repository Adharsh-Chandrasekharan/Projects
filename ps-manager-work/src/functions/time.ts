export function parseTimestamp(value?: string | null): number {
  if (!value) return NaN;
  return new Date(value.includes('T') ? value : value.replace(' ', 'T')).getTime();
}

export interface SessionTimingOptions {
  now?: number;
  isPaused?: boolean | null;
  remainingSeconds?: number | null;
  totalPausedSeconds?: number | null;
}

export interface SessionTiming {
  startMs: number;
  endMs: number;
  remainingMs: number;
  elapsedMs: number;
  isPaused: boolean;
}

export function getSessionTiming(
  startTime?: string | null,
  durationMinutes?: number | null,
  options: SessionTimingOptions = {},
): SessionTiming | null {
  const startMs = parseTimestamp(startTime);
  const duration = Number(durationMinutes);
  const now = options.now ?? Date.now();

  if (!Number.isFinite(startMs) || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }

  const durationMs = duration * 60_000;
  const pausedMs = Math.max(0, Number(options.totalPausedSeconds) || 0) * 1000;
  const paused = Boolean(options.isPaused);
  const endMs = startMs + durationMs + pausedMs;

  if (paused) {
    const storedRemaining = Number(options.remainingSeconds);
    const remainingMs = Number.isFinite(storedRemaining)
      ? Math.max(0, storedRemaining * 1000)
      : Math.max(0, endMs - now);

    return {
      startMs,
      endMs,
      remainingMs,
      elapsedMs: Math.max(0, durationMs - remainingMs),
      isPaused: true,
    };
  }

  return {
    startMs,
    endMs,
    remainingMs: Math.max(0, endMs - now),
    elapsedMs: Math.max(0, now - startMs - pausedMs),
    isPaused: false,
  };
}

function resolveDisplayTimestamp(value?: string | number | Date | null): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return parseTimestamp(value);
}

export function formatTime12Hour(
  value?: string | number | Date | null,
  includeSeconds = false,
): string {
  const timestamp = resolveDisplayTimestamp(value);
  if (!Number.isFinite(timestamp)) return '--:--';

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' as const } : {}),
    hour12: true,
  }).format(new Date(timestamp));
}

export function formatDateTime12Hour(
  value?: string | number | Date | null,
  includeSeconds = false,
): string {
  const timestamp = resolveDisplayTimestamp(value);
  if (!Number.isFinite(timestamp)) return '--';

  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' as const } : {}),
    hour12: true,
  }).format(new Date(timestamp));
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

export function formatDurationSeconds(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  if (hours > 0) {
    const parts = [`${hours}h`];
    if (minutes > 0) parts.push(`${minutes}m`);
    if (seconds > 0) parts.push(`${seconds}s`);
    return parts.join(' ');
  }

  if (minutes > 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }

  return `${seconds}s`;
}

export function formatDurationLabel(minutes: number): string {
  const safeMinutes = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(safeMinutes / 60);
  const mins = safeMinutes % 60;

  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}
