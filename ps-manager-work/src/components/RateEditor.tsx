import { ConsoleRate } from '../types';

interface RateEditorProps {
  rates: ConsoleRate[];
  onChange: (rates: ConsoleRate[]) => void;
}

const inputClass =
  'min-h-11 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-right text-base text-white outline-none focus:border-sky-500 sm:text-sm';

const RateEditor: React.FC<RateEditorProps> = ({ rates, onChange }) => {
  const update = (
    players: number,
    field: 'HourlyAmount' | 'HalfHourAmount',
    value: string,
  ) => {
    const parsed = value === '' ? 0 : Math.max(0, Number(value));
    onChange(
      rates.map((rate) =>
        rate.PlayersNumber === players ? { ...rate, [field]: parsed } : rate,
      ),
    );
  };

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-2.5 sm:p-3">
      <div className="hidden grid-cols-[90px_1fr_1fr] gap-2 px-1 pb-2 text-xs font-medium text-neutral-400 sm:grid">
        <span>Players</span>
        <span>1 hour total (₹)</span>
        <span>30 min total (₹)</span>
      </div>

      <div className="space-y-2 sm:space-y-0">
        {[1, 2, 3, 4].map((players) => {
          const rate = rates.find((item) => item.PlayersNumber === players) || {
            PlayersNumber: players,
            HourlyAmount: 0,
            HalfHourAmount: 0,
          };

          return (
            <div
              key={players}
              className="grid grid-cols-2 gap-2 rounded-lg border border-neutral-800 p-2 sm:grid-cols-[90px_1fr_1fr] sm:items-center sm:border-0 sm:border-t sm:border-neutral-800 sm:p-0 sm:py-2"
            >
              <span className="col-span-2 text-sm font-medium text-white sm:col-span-1">
                {players} {players === 1 ? 'player' : 'players'}
              </span>

              <div className="min-w-0">
                <label className="mb-1 block text-[11px] text-neutral-500 sm:hidden">
                  1 hour (₹)
                </label>
                <input
                  aria-label={`${players} player hourly rate`}
                  className={inputClass}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="1"
                  value={rate.HourlyAmount}
                  onChange={(event) =>
                    update(players, 'HourlyAmount', event.target.value)
                  }
                />
              </div>

              <div className="min-w-0">
                <label className="mb-1 block text-[11px] text-neutral-500 sm:hidden">
                  30 min (₹)
                </label>
                <input
                  aria-label={`${players} player half-hour rate`}
                  className={inputClass}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="1"
                  value={rate.HalfHourAmount}
                  onChange={(event) =>
                    update(players, 'HalfHourAmount', event.target.value)
                  }
                />
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-2 px-1 text-xs text-neutral-500">
        Enter the total charge for the whole group, not the per-person rate.
      </p>
    </div>
  );
};

export default RateEditor;
