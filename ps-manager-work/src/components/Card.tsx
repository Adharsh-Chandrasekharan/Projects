import { KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { BsPeopleFill } from 'react-icons/bs';
import { Playstation } from '../types';
import RemainingTimer from './RemainingTimer';
import { getConsoleImage } from '../functions/consoleImages';
import { currency } from '../functions/rates';
import { formatDurationLabel } from '../functions/time';

interface CardProps {
  ps: Playstation;
}

const Card: React.FC<CardProps> = ({ ps }) => {
  const navigate = useNavigate();
  const available = ps.IsAvailable;
  const paused = !available && Boolean(ps.IsPaused);
  const openConsole = () => navigate(`/console/${ps.PlayStationID}`);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openConsole();
    }
  };

  const onePlayerRate = ps.rates?.find((rate) => rate.PlayersNumber === 1);
  const activePlayers = Number(ps.ActivePlayersNumber || 0);
  const activeDuration = Number(ps.ActiveDurationMinutes || 0);

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`${ps.PlayStationName} ${available ? 'available' : paused ? 'paused' : 'active session'} — open console`}
      onClick={openConsole}
      onKeyDown={handleKeyDown}
      className={`group relative flex min-h-[250px] cursor-pointer flex-col overflow-hidden rounded-2xl border p-3 transition focus:outline-none focus:ring-2 focus:ring-sky-400 ${
        available
          ? 'border-emerald-900/70 bg-emerald-950/20 hover:border-emerald-600'
          : paused
            ? 'border-amber-600/80 bg-amber-950/30 hover:border-amber-400'
            : 'border-rose-900/70 bg-rose-950/20 hover:border-rose-600'
      }`}
    >
      <div className="relative h-36 shrink-0 overflow-hidden rounded-xl bg-neutral-900 sm:h-40">
        <img
          src={getConsoleImage(ps.PlayStationType)}
          alt={`${ps.PlayStationType} console`}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
        <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
          available
            ? 'bg-emerald-500/20 text-emerald-200'
            : paused
              ? 'bg-amber-500/90 text-black shadow-lg'
              : 'bg-rose-500/25 text-rose-100'
        }`}>
          {available ? 'Available' : paused ? 'Paused' : 'Active'}
        </span>
        {paused && (
          <span className="absolute bottom-2 left-2 rounded-lg bg-amber-500/90 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-black backdrop-blur">
            Timer frozen
          </span>
        )}
        <span className="absolute bottom-2 right-2 rounded-lg bg-black/60 px-2 py-1 text-[11px] font-bold tracking-wider text-white backdrop-blur">
          {ps.PlayStationType}
        </span>
      </div>

      <div className="flex flex-auto flex-col px-1 pt-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-semibold text-white">{ps.PlayStationName}</h3>
            <p className="mt-0.5 text-xs text-neutral-500">Console #{ps.PlayStationID}</p>
          </div>
          {available && (
            <span className="shrink-0 rounded-lg bg-neutral-800 px-2 py-1 text-[11px] font-medium text-neutral-300">
              {onePlayerRate ? `${currency(onePlayerRate.HourlyAmount)}/hr · 1P` : 'Set rates'}
            </span>
          )}
        </div>

        {available ? (
          <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-900/40 bg-black/25 px-3 py-2.5 text-xs text-neutral-300">
            <span>{ps.rates?.length || 0} player tiers</span>
            <span className="font-semibold text-emerald-300">Reserve now</span>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            <div className={`flex items-center justify-between gap-3 rounded-xl border bg-black/30 px-3 py-2.5 ${
              paused ? 'border-amber-700/70' : 'border-rose-900/50'
            }`}>
              <div className="min-w-0">
                <p className={`text-[10px] font-semibold uppercase tracking-wider ${
                  paused ? 'text-amber-300' : 'text-neutral-400'
                }`}>
                  {paused ? 'Paused · Remaining frozen' : 'Elapsed'}
                </p>
                <RemainingTimer
                  startTime={ps.StartTime}
                  durationMinutes={ps.ActiveDurationMinutes}
                  isPaused={paused}
                  remainingSeconds={ps.RemainingSeconds}
                  totalPausedSeconds={ps.TotalPausedSeconds}
                  className="mt-0.5"
                />
              </div>
              <div className="shrink-0 text-right">
                <p className="flex items-center justify-end gap-1 text-xs text-neutral-400">
                  <BsPeopleFill size={12} />
                  Players
                </p>
                <p className="mt-0.5 text-2xl font-bold text-white">
                  {activePlayers}<span className="text-sm text-neutral-500">/4</span>
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-neutral-400">
              <span>Booked {formatDurationLabel(activeDuration)}</span>
              <span className="text-right">
                <span className="block font-semibold text-white">
                  {currency(
                    Number(ps.ActiveTotalAmount || 0) + Number(ps.ActiveAddonsAmount || 0),
                  )}
                </span>
                {Number(ps.ActiveAddonsAmount || 0) > 0 && (
                  <span className="block text-[10px] text-neutral-500">
                    incl. {currency(Number(ps.ActiveAddonsAmount || 0))} add-ons
                  </span>
                )}
              </span>
            </div>
          </div>
        )}

        <div className={`mt-auto flex items-center justify-between pt-3 text-sm font-semibold ${
          paused ? 'text-amber-300' : 'text-sky-300'
        }`}>
          <span className="transition group-hover:brightness-125">
            {paused ? 'Open to resume session' : 'Manage console'}
          </span>
          <span aria-hidden="true" className="transition group-hover:translate-x-0.5">→</span>
        </div>
      </div>
    </article>
  );
};

export default Card;
