import { useNavigate } from 'react-router-dom';
import { Playstation } from '../../types';
import RemainingTimer from '../RemainingTimer';
import { getConsoleImage } from '../../functions/consoleImages';

interface PsListItemProps {
  ps: Playstation;
}

const PsListItem: React.FC<PsListItemProps> = ({ ps }) => {
  const navigate = useNavigate();
  const busy = !ps.IsAvailable;
  const paused = busy && Boolean(ps.IsPaused);

  return (
    <button
      type="button"
      onClick={() => navigate(`/console/${ps.PlayStationID}`)}
      className="flex w-full items-center gap-3 rounded-xl border border-transparent p-2 text-left transition hover:border-neutral-700 hover:bg-neutral-800/70 focus:outline-none focus:ring-2 focus:ring-sky-500"
      title={`Manage ${ps.PlayStationName}`}
    >
      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-neutral-800">
        <img src={getConsoleImage(ps.PlayStationType)} alt={`${ps.PlayStationType} console`} className="h-full w-full object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-white">{ps.PlayStationName}</p>
        <p className="truncate text-xs text-neutral-500">{ps.PlayStationType} · Console #{ps.PlayStationID}</p>
        {busy && (
          <span className="mt-1 block">
            <RemainingTimer
              startTime={ps.StartTime}
              durationMinutes={ps.ActiveDurationMinutes}
              isPaused={paused}
              remainingSeconds={ps.RemainingSeconds}
              totalPausedSeconds={ps.TotalPausedSeconds}
              compact
            />
          </span>
        )}
      </div>
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${
        paused
          ? 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,.65)]'
          : busy
            ? 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,.6)]'
            : 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,.55)]'
      }`} />
    </button>
  );
};

export default PsListItem;
