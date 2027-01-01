import { useEffect, useState } from 'react';
import { formatClock, getSessionTiming } from '../functions/time';

interface RemainingTimerProps {
  startTime?: string | null;
  durationMinutes?: number | null;
  compact?: boolean;
  large?: boolean;
  className?: string;
}

const RemainingTimer: React.FC<RemainingTimerProps> = ({
  startTime,
  durationMinutes,
  compact = false,
  large = false,
  className = '',
}) => {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const timing = getSessionTiming(startTime, durationMinutes, now);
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

  const expired = timing.remainingMs <= 0;
  const warning = !expired && timing.remainingMs <= 5 * 60_000;
  const elapsedClock = formatClock(timing.elapsedMs);
  const remainingClock = formatClock(timing.remainingMs);
  const remainingColor = expired
    ? 'text-rose-400'
    : warning
      ? 'text-amber-300'
      : 'text-neutral-400';

  return (
    <span className={`inline-flex flex-col items-start leading-tight ${className}`}>
      <span
        role="timer"
        aria-label={`Elapsed time ${elapsedClock}`}
        title="Elapsed session time"
        className={`font-mono font-semibold tabular-nums ${elapsedSize} text-white`}
      >
        {elapsedClock}
      </span>
      <span
        aria-label={
          expired ? 'Session time is up' : `Remaining time ${remainingClock}`
        }
        title={expired ? 'Booked time has ended' : 'Remaining session time'}
        className={`mt-0.5 font-mono tabular-nums ${remainingSize} ${remainingColor}`}
      >
        Remaining {remainingClock}
      </span>
    </span>
  );
};

export default RemainingTimer;
