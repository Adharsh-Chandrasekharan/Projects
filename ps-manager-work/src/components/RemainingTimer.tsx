import { useEffect, useState } from 'react';
import { formatClock, getSessionTiming } from '../functions/time';

interface RemainingTimerProps {
  startTime?: string | null;
  durationMinutes?: number | null;
  isPaused?: boolean | null;
  remainingSeconds?: number | null;
  totalPausedSeconds?: number | null;
  compact?: boolean;
  large?: boolean;
  className?: string;
}

const RemainingTimer: React.FC<RemainingTimerProps> = ({
  startTime,
  durationMinutes,
  isPaused = false,
  remainingSeconds,
  totalPausedSeconds,
  compact = false,
  large = false,
  className = '',
}) => {
  const [now, setNow] = useState(Date.now());
  const paused = Boolean(isPaused);

  useEffect(() => {
    setNow(Date.now());

    if (paused) return undefined;

    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [paused, startTime, durationMinutes, remainingSeconds, totalPausedSeconds]);

  const timing = getSessionTiming(startTime, durationMinutes, {
    now,
    isPaused: paused,
    remainingSeconds,
    totalPausedSeconds,
  });
  const elapsedSize = compact
    ? 'text-sm'
    : large
      ? 'text-4xl sm:text-5xl'
      : 'text-2xl sm:text-3xl';
  const remainingSize = compact
    ? 'text-[10px]'
    : large
      ? 'text-xs sm:text-sm'
      : 'text-[11px] sm:text-xs';

  if (!timing) {
    return (
      <span className={`inline-flex flex-col items-start leading-tight ${className}`}>
        <span
          role="timer"
          className={`font-mono font-semibold tabular-nums ${elapsedSize} text-neutral-400`}
        >
          --:--:--
        </span>
        <span
          className={`mt-0.5 font-mono tabular-nums ${remainingSize} text-neutral-500`}
        >
          Remaining --:--:--
        </span>
      </span>
    );
  }

  const expired = !paused && timing.remainingMs <= 0;
  const warning = !paused && !expired && timing.remainingMs <= 5 * 60_000;
  const elapsedClock = formatClock(timing.elapsedMs);
  const remainingClock = formatClock(timing.remainingMs);
  const remainingColor = paused
    ? 'text-amber-300'
    : expired
      ? 'text-rose-400'
      : warning
        ? 'text-amber-300'
        : 'text-neutral-400';
  const primaryClock = paused ? remainingClock : elapsedClock;

  return (
    <span className={`inline-flex flex-col items-start leading-tight ${className}`}>
      <span
        role="timer"
        aria-label={
          paused
            ? `Session paused. Remaining time frozen at ${remainingClock}`
            : `Elapsed time ${elapsedClock}`
        }
        title={paused ? 'Session paused — timer frozen' : 'Elapsed session time'}
        className={`font-mono font-semibold tabular-nums ${elapsedSize} ${
          paused ? 'text-amber-300' : 'text-white'
        }`}
      >
        {primaryClock}
      </span>
      <span
        aria-label={
          paused
            ? 'Timer frozen while session is paused'
            : expired
              ? 'Session time is up'
              : `Remaining time ${remainingClock}`
        }
        title={
          paused
            ? 'Resume the session to continue the countdown'
            : expired
              ? 'Booked time has ended'
              : 'Remaining session time'
        }
        className={`mt-0.5 font-mono tabular-nums ${remainingSize} ${remainingColor}`}
      >
        {paused ? 'Paused · Timer frozen' : `Remaining ${remainingClock}`}
      </span>
    </span>
  );
};

export default RemainingTimer;
