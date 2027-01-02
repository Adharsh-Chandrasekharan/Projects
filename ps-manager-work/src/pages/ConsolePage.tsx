import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { SESSION_DURATIONS } from '../../common/constants';
import { Addon, ConsoleRate } from '../types';
import { useAddons } from '../hooks/useAddons';
import { usePlaystations } from '../hooks/usePlaystations';
import { calculateClientQuote, currency } from '../functions/rates';
import { getConsoleImage } from '../functions/consoleImages';
import {
  formatDurationLabel,
  formatDurationSeconds,
  formatTime12Hour,
  getSessionTiming,
} from '../functions/time';
import RemainingTimer from '../components/RemainingTimer';
import RateEditor from '../components/RateEditor';
import RefreshButton from '../components/RefreshButton';
import Spinner from '../components/Spinner';
import Modal from '../components/Modal/Modal';

const labelClass = 'mb-1.5 block text-sm text-neutral-400';
const fieldClass =
  'w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2.5 text-base text-white outline-none focus:border-sky-500 sm:text-sm';

const ConsolePage: React.FC = () => {
  const { id } = useParams();
  const consoleId = Number(id);
  const navigate = useNavigate();
  const {
    playstations,
    hasLoaded,
    getAllPlaystations,
    reserveSession,
    modifySession,
    addSessionAddon,
    removeSessionAddon,
    pauseSession,
    resumeSession,
    endSession,
    updateRates,
  } = usePlaystations();
  const {
    addons: availableAddons,
    hasLoaded: addonsLoaded,
    loading: addonsLoading,
    getAddons,
  } = useAddons();

  const consoleData = playstations.find((item) => item.PlayStationID === consoleId);
  const active = Boolean(consoleData && !consoleData.IsAvailable);
  const activePlayers = Number(consoleData?.ActivePlayersNumber || 0);
  const activeDuration = Number(consoleData?.ActiveDurationMinutes || 0);
  const activeDiscount = Number(consoleData?.ActiveDiscountPercent || 0);
  const isPaused = Boolean(consoleData?.IsPaused);
  const totalPausedSeconds = Math.max(0, Number(consoleData?.TotalPausedSeconds) || 0);
  const remainingSeconds =
    consoleData?.RemainingSeconds == null
      ? null
      : Math.max(0, Number(consoleData.RemainingSeconds) || 0);
  const activeAddons = consoleData?.ActiveAddons || [];
  const activeAddonsAmount = Number(consoleData?.ActiveAddonsAmount || 0);
  const activeBaseTotal = Number(consoleData?.ActiveTotalAmount || 0);
  const activeGrandTotal =
    Math.round((activeBaseTotal + activeAddonsAmount + Number.EPSILON) * 100) / 100;
  const activeGrandPerPerson =
    activePlayers > 0
      ? Math.round((activeGrandTotal / activePlayers + Number.EPSILON) * 100) / 100
      : 0;

  const [players, setPlayers] = useState(2);
  const [duration, setDuration] = useState(60);
  const [discount, setDiscount] = useState(0);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const [editingRates, setEditingRates] = useState(false);
  const [draftRates, setDraftRates] = useState<ConsoleRate[]>([]);
  const [draftPlayers, setDraftPlayers] = useState(1);
  const [draftDuration, setDraftDuration] = useState(60);
  const [endModalOpen, setEndModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'UPI' | 'Both'>('Cash');
  const [cashAmountInput, setCashAmountInput] = useState('');
  const [upiAmountInput, setUpiAmountInput] = useState('');
  const [pauseModalOpen, setPauseModalOpen] = useState(false);
  const [pauseReasonChoice, setPauseReasonChoice] = useState('');
  const [pauseReasonOther, setPauseReasonOther] = useState('');
  const initialFetchAttempted = useRef(false);
  const addonsFetchAttempted = useRef(false);
  const [fetchFailed, setFetchFailed] = useState(false);

  useEffect(() => {
    if (!hasLoaded && !initialFetchAttempted.current) {
      initialFetchAttempted.current = true;

      void getAllPlaystations().then((result) => {
        if (!result.success) {
          setFetchFailed(true);
        }
      });
    }
  }, [hasLoaded, getAllPlaystations]);

  useEffect(() => {
    if (!addonsLoaded && !addonsFetchAttempted.current) {
      addonsFetchAttempted.current = true;
      void getAddons().then((result) => {
        if (!result.success) {
          toast.error(result.message || 'Could not load add-ons.');
        }
      });
    }
  }, [addonsLoaded, getAddons]);

  useEffect(() => {
    const refreshAddons = () => {
      void getAddons().then((result) => {
        if (!result.success) {
          toast.error(result.message || 'Could not refresh add-ons.');
        }
      });
    };
    window.addEventListener('app:refresh-addons', refreshAddons);
    return () => window.removeEventListener('app:refresh-addons', refreshAddons);
  }, [getAddons]);

  useEffect(() => {
    if (activePlayers >= 1) setDraftPlayers(activePlayers);
    if (activeDuration >= 30) setDraftDuration(activeDuration);
  }, [activePlayers, activeDuration]);

  useEffect(() => {
    setEditingRates(false);
    setPauseModalOpen(false);
  }, [consoleId]);

  useEffect(() => {
    if (!active || isPaused) setPauseModalOpen(false);
  }, [active, isPaused]);

  const selectedRate = useMemo(
    () => consoleData?.rates?.find((rate) => rate.PlayersNumber === players),
    [consoleData?.rates, players],
  );
  const quote = selectedRate
    ? calculateClientQuote(selectedRate, duration, Math.min(100, Math.max(0, discount)))
    : null;
  const missingRequiredRate = Boolean(
    selectedRate &&
      ((duration >= 60 && selectedRate.HourlyAmount <= 0) ||
        (duration % 60 === 30 && selectedRate.HalfHourAmount <= 0)),
  );

  const anyPending = pendingAction !== null;
  const showError = (message?: string) =>
    toast.error(message || 'Something went wrong. Please try again.');

  const runAction = async <T,>(
    action: string,
    task: () => Promise<T>,
  ): Promise<T | undefined> => {
    if (pendingRef.current) return undefined;

    pendingRef.current = action;
    setPendingAction(action);

    try {
      return await task();
    } finally {
      pendingRef.current = null;
      setPendingAction(null);
    }
  };

  const handleReserve = async () => {
    if (!consoleData || !selectedRate) return;
    if (missingRequiredRate) {
      showError('Set the required rate for this player count and duration before reserving.');
      return;
    }

    const result = await runAction('reserve', () =>
      reserveSession(consoleData.PlayStationID, players, duration, discount),
    );

    if (!result) return;
    if (!result.success) {
      showError(result.message);
      return;
    }
    toast.success(`${consoleData.PlayStationName} reserved successfully.`);
  };

  const handleAddAddon = async (addon: Addon) => {
    if (!consoleData || !active) return;

    const result = await runAction(`add-addon-${addon.AddonID}`, () =>
      addSessionAddon(consoleData.PlayStationID, addon.AddonID),
    );

    if (!result) return;
    if (!result.success) {
      showError(result.message);
      return;
    }
    toast.success(`${addon.AddonName} added to the session.`);
  };

  const handleRemoveAddon = async (sessionAddonId: number, addonName: string) => {
    if (!consoleData || !active) return;

    const result = await runAction(`remove-addon-${sessionAddonId}`, () =>
      removeSessionAddon(consoleData.PlayStationID, sessionAddonId),
    );

    if (!result) return;
    if (!result.success) {
      showError(result.message);
      return;
    }
    toast.success(`${addonName} removed from the session.`);
  };

  const roundMoney = (value: number) =>
    Math.round((value + Number.EPSILON) * 100) / 100;

  const parseAmountInput = (value: string): number | null => {
    if (value.trim() === '') return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return roundMoney(parsed);
  };

  const openEndModal = () => {
    if (!consoleData || !active) return;
    setPaymentMethod('Cash');
    setCashAmountInput(activeGrandTotal.toFixed(2));
    setUpiAmountInput('0.00');
    setEndModalOpen(true);
  };

  const openPauseModal = () => {
    if (!consoleData || !active || isPaused) return;
    setPauseReasonChoice('');
    setPauseReasonOther('');
    setPauseModalOpen(true);
  };

  const handlePause = async () => {
    if (!consoleData || !active || isPaused) return;
    const reason =
      pauseReasonChoice === 'Other'
        ? pauseReasonOther.trim()
        : pauseReasonChoice.trim();

    if (reason.length > 100) {
      showError('Pause reason must be 100 characters or fewer.');
      return;
    }

    const result = await runAction('pause', () =>
      pauseSession(consoleData.PlayStationID, reason),
    );

    if (!result) return;
    if (!result.success) {
      showError(result.message);
      return;
    }
    setPauseModalOpen(false);
    toast.success('Session paused. The timer is frozen until resumed.');
  };

  const handleResume = async () => {
    if (!consoleData || !active || !isPaused) return;

    const result = await runAction('resume', () =>
      resumeSession(consoleData.PlayStationID),
    );

    if (!result) return;
    if (!result.success) {
      showError(result.message);
      return;
    }
    toast.success('Session resumed. The countdown has restarted.');
  };

  const selectPaymentMethod = (method: 'Cash' | 'UPI' | 'Both') => {
    setPaymentMethod(method);
    if (method === 'Cash') {
      setCashAmountInput(activeGrandTotal.toFixed(2));
      setUpiAmountInput('0.00');
    } else if (method === 'UPI') {
      setCashAmountInput('0.00');
      setUpiAmountInput(activeGrandTotal.toFixed(2));
    } else {
      setCashAmountInput('');
      setUpiAmountInput('');
    }
  };

  const cashAmountValue = parseAmountInput(cashAmountInput) ?? 0;
  const upiAmountValue = parseAmountInput(upiAmountInput) ?? 0;
  const totalReceivedValue = roundMoney(cashAmountValue + upiAmountValue);
  const payableAmount = roundMoney(activeGrandTotal);
  const paymentMatchesTotal = totalReceivedValue === payableAmount;
  const hasValidPaymentAmounts =
    parseAmountInput(cashAmountInput) !== null && parseAmountInput(upiAmountInput) !== null;
  const canConfirmEnd =
    hasValidPaymentAmounts &&
    paymentMatchesTotal &&
    ((paymentMethod === 'Cash' && cashAmountValue > 0 && upiAmountValue === 0) ||
      (paymentMethod === 'UPI' && upiAmountValue > 0 && cashAmountValue === 0) ||
      (paymentMethod === 'Both' && cashAmountValue > 0 && upiAmountValue > 0));

  const handleEnd = async () => {
    if (!consoleData || !active) return;
    if (!canConfirmEnd) {
      toast.error('Enter a valid payment split that matches the total payable amount.');
      return;
    }

    const result = await runAction('end', () =>
      endSession(consoleData.PlayStationID, {
        PaymentMethod: paymentMethod,
        CashAmount: cashAmountValue,
        UpiAmount: upiAmountValue,
      }),
    );

    if (!result) return;
    if (!result.success) {
      showError(result.message);
      return;
    }
    const savedTotal = Number(
      (result.data as { GrandTotalAmount?: number } | undefined)?.GrandTotalAmount ??
        activeGrandTotal,
    );
    setEndModalOpen(false);
    toast.success(`Session ended. Billing recorded: ${currency(savedTotal)}.`);
  };

  const applySessionChange = async (
    action: string,
    nextPlayers: number,
    nextDuration: number,
    successMessage: string,
  ) => {
    if (!consoleData) return;

    const result = await runAction(action, () =>
      modifySession(consoleData.PlayStationID, nextPlayers, nextDuration),
    );

    if (!result) return;
    if (!result.success) {
      showError(result.message);
      return;
    }
    toast.success(successMessage);
  };

  const hasUsableRate = (playerCount: number, minutes: number) => {
    const rate = consoleData?.rates?.find(
      (item) => item.PlayersNumber === playerCount,
    );
    if (!rate) return false;
    if (minutes >= 60 && Number(rate.HourlyAmount) <= 0) return false;
    if (minutes % 60 === 30 && Number(rate.HalfHourAmount) <= 0) return false;
    return true;
  };

  const handleSetPlayers = async (nextPlayers: number, action: string) => {
    if (!consoleData || !active) return;
    if (nextPlayers < 1 || nextPlayers > 4 || nextPlayers === activePlayers) return;
    if (!hasUsableRate(nextPlayers, activeDuration)) {
      showError(
        `No usable rate is configured for ${nextPlayers} ${
          nextPlayers === 1 ? 'player' : 'players'
        }. Update the console rates in setup first.`,
      );
      return;
    }

    await applySessionChange(
      action,
      nextPlayers,
      activeDuration,
      nextPlayers > activePlayers
        ? 'Player added and session amount recalculated.'
        : 'Player removed and session amount recalculated.',
    );
  };

  const handleSetDuration = async (nextDuration: number, action: string) => {
    if (!consoleData || !active) return;
    if (nextDuration < 30 || nextDuration % 30 !== 0 || nextDuration === activeDuration) return;
    if (!hasUsableRate(activePlayers, nextDuration)) {
      showError(
        `No usable rate is configured for ${activePlayers} ${
          activePlayers === 1 ? 'player' : 'players'
        } at ${formatDurationLabel(nextDuration)}. Update the console rates in setup first.`,
      );
      return;
    }

    await applySessionChange(
      action,
      activePlayers,
      nextDuration,
      nextDuration > activeDuration
        ? 'Session extended and amount recalculated.'
        : 'Session time reduced and amount recalculated.',
    );
  };

  const handleApplyBoth = async () => {
    if (!consoleData || !active) return;
    if (draftPlayers < 1 || draftPlayers > 4) {
      showError('Player count must be between 1 and 4.');
      return;
    }
    if (draftDuration < 30 || draftDuration % 30 !== 0) {
      showError('Session duration must be a positive 30-minute increment.');
      return;
    }
    if (draftPlayers === activePlayers && draftDuration === activeDuration) {
      showError('Choose a different player count or duration.');
      return;
    }

    await applySessionChange(
      'modify',
      draftPlayers,
      draftDuration,
      `Session updated to ${draftPlayers} ${draftPlayers === 1 ? 'player' : 'players'} for ${formatDurationLabel(draftDuration)}.`,
    );
  };

  const handleSaveRates = async () => {
    if (!consoleData) return;

    const result = await runAction('save-rates', () =>
      updateRates(consoleData.PlayStationID, draftRates),
    );

    if (!result) return;
    if (!result.success) {
      showError(result.message);
      return;
    }
    setEditingRates(false);
    toast.success('Console rates updated.');
  };

  const draftRate = consoleData?.rates?.find(
    (rate) => rate.PlayersNumber === draftPlayers,
  );
  const draftQuote = draftRate
    ? calculateClientQuote(draftRate, draftDuration, activeDiscount)
    : null;
  const draftRateMissing = Boolean(
    !draftRate ||
      (draftDuration >= 60 && draftRate.HourlyAmount <= 0) ||
      (draftDuration % 60 === 30 && draftRate.HalfHourAmount <= 0),
  );
  const draftRemainingSeconds = isPaused
    ? Math.max(0, (remainingSeconds ?? 0) + (draftDuration - activeDuration) * 60)
    : null;
  const draftTiming = consoleData
    ? getSessionTiming(consoleData.StartTime, draftDuration, {
        isPaused,
        remainingSeconds: draftRemainingSeconds,
        totalPausedSeconds,
      })
    : null;
  const draftEndLabel = isPaused
    ? `${formatDurationSeconds(draftRemainingSeconds ?? 0)} remaining`
    : draftTiming
      ? formatTime12Hour(draftTiming.endMs)
      : '—';
  const draftEnded = !isPaused && draftTiming ? draftTiming.endMs <= Date.now() : false;

  const durationOptions = useMemo(() => {
    const maxDuration = Math.max(
      360,
      Math.ceil(Math.max(activeDuration, 30) / 30) * 30 + 60,
    );
    return Array.from(
      { length: Math.floor(maxDuration / 30) },
      (_, index) => (index + 1) * 30,
    );
  }, [activeDuration]);

  if (!Number.isInteger(consoleId) || consoleId <= 0) {
    return (
      <div className="flex-1 p-8 text-white">
        Invalid console.{' '}
        <button type="button" onClick={() => navigate('/')} className="text-sky-400">
          Go home
        </button>
      </div>
    );
  }

  if (!consoleData && !hasLoaded && !fetchFailed) {
    return (
      <main className="flex min-h-full flex-1 items-center justify-center bg-black p-8 text-center text-neutral-400">
        Loading console...
      </main>
    );
  }

  if (!consoleData) {
    return (
      <main className="flex min-h-full flex-1 items-center justify-center bg-black p-8 text-center text-white">
        <div>
          <p className="text-xl font-semibold">Console not found</p>
          <p className="mt-2 text-sm text-neutral-500">
            It may have been removed or the database is not connected.
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="mt-5 min-h-12 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold"
          >
            Back to home
          </button>
        </div>
      </main>
    );
  }

  const startTimeLabel = formatTime12Hour(consoleData.StartTime);
  const activeTiming = getSessionTiming(consoleData.StartTime, activeDuration, {
    isPaused,
    remainingSeconds,
    totalPausedSeconds,
  });
  const endTimeLabel = activeTiming ? formatTime12Hour(activeTiming.endMs) : '—';
  const pausedAtLabel = formatTime12Hour(consoleData.PausedAt);

  return (
    <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-black p-2 text-white sm:p-3 sm:pr-4">
      <div className="mx-auto max-w-5xl pb-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-800 bg-neutral-950 p-3 sm:mb-5 sm:p-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <img
              src={getConsoleImage(consoleData.PlayStationType)}
              alt={`${consoleData.PlayStationType} console`}
              className="h-12 w-16 shrink-0 rounded-lg object-cover sm:h-14 sm:w-20"
            />
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="mb-1 inline-flex min-h-6 items-center text-xs text-neutral-400 transition hover:text-white"
              >
                ← All consoles
              </button>
              <h1 className="truncate text-lg font-bold sm:text-2xl">
                {consoleData.PlayStationName}
              </h1>
              <p className="mt-0.5 truncate text-xs text-neutral-500 sm:text-sm">
                {consoleData.PlayStationType} · Console #{consoleData.PlayStationID}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <RefreshButton />
            <span
              className={`rounded-full px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider sm:px-3 sm:text-xs ${
                active && isPaused
                  ? 'bg-amber-500/20 text-amber-300'
                  : active
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-neutral-700/70 text-neutral-200'
              }`}
            >
              {active ? (isPaused ? 'Paused' : 'Active') : 'Available'}
            </span>
          </div>
        </div>

        {active ? (
          <div className="grid gap-4 lg:grid-cols-[1.15fr_.85fr]">
            <section className={`rounded-2xl border bg-gradient-to-br to-neutral-950 p-4 sm:p-5 ${
              isPaused
                ? 'border-amber-600/70 from-amber-950/30'
                : 'border-emerald-900/50 from-emerald-950/25'
            }`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className={`text-xs font-semibold uppercase tracking-[.2em] ${
                    isPaused ? 'text-amber-300' : 'text-neutral-400'
                  }`}>
                    {isPaused ? 'Session paused' : 'Elapsed time'}
                  </p>
                  <RemainingTimer
                    startTime={consoleData.StartTime}
                    durationMinutes={activeDuration}
                    isPaused={isPaused}
                    remainingSeconds={remainingSeconds}
                    totalPausedSeconds={totalPausedSeconds}
                    large
                    className="mt-2"
                  />
                  <p className="mt-1 text-xs text-neutral-500">
                    {isPaused
                      ? `Booked ${formatDurationLabel(activeDuration)} · Paused at ${pausedAtLabel} · ${formatDurationSeconds(remainingSeconds ?? 0)} left`
                      : `Booked ${formatDurationLabel(activeDuration)} · Ends ${endTimeLabel}`}
                  </p>
                </div>
                <div className="shrink-0 rounded-xl bg-black/30 px-3 py-2.5 text-right sm:px-4 sm:py-3">
                  <p className="text-xs text-neutral-500">Players</p>
                  <p className="mt-1 text-2xl font-bold">
                    {activePlayers}
                    <span className="text-sm text-neutral-500"> / 4</span>
                  </p>
                </div>
              </div>

              {isPaused && (
                <div className="mt-4 rounded-xl border border-amber-600/60 bg-amber-950/30 p-3 text-sm text-amber-100">
                  <p className="font-semibold">PAUSED · Timer frozen</p>
                  <p className="mt-1 text-xs text-amber-200/80">
                    The countdown and expiry alerts are paused. Resume the session to
                    continue from {formatDurationSeconds(remainingSeconds ?? 0)} remaining.
                  </p>
                  <p className="mt-1 text-xs text-amber-200/70">
                    Paused since {pausedAtLabel} · Total paused {formatDurationSeconds(totalPausedSeconds)}
                  </p>
                </div>
              )}

              <div className="mt-5 grid grid-cols-2 gap-2.5 sm:gap-3">
                <InfoTile label="Booked duration" value={formatDurationLabel(activeDuration)} />
                <InfoTile label="Start time" value={startTimeLabel} />
                <InfoTile label="Subtotal" value={currency(Number(consoleData.ActiveGrossAmount || 0))} />
                <InfoTile
                  label={`Discount (${Number(consoleData.ActiveDiscountPercent || 0)}%)`}
                  value={`−${currency(Number(consoleData.ActiveDiscountAmount || 0))}`}
                />
                <InfoTile label="Add-ons" value={currency(activeAddonsAmount)} />
                <InfoTile label="Total paused" value={formatDurationSeconds(totalPausedSeconds)} />
              </div>

              <div className={`mt-4 flex items-end justify-between rounded-xl border bg-black/30 p-4 ${
                isPaused ? 'border-amber-800/50' : 'border-emerald-900/50'
              }`}>
                <div>
                  <p className="text-sm text-neutral-400">Final session amount</p>
                  <p className="mt-1 text-3xl font-bold text-white">
                    {currency(activeGrandTotal)}
                  </p>
                  <p className="mt-1 text-xs text-neutral-500">
                    {currency(activeBaseTotal)} PlayStation + {currency(activeAddonsAmount)} add-ons
                  </p>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    {currency(activeGrandPerPerson)} per person (including add-ons)
                  </p>
                </div>
                <span className="text-xs text-neutral-500">INR</span>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {isPaused ? (
                  <button
                    type="button"
                    disabled={anyPending}
                    onClick={() => void handleResume()}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {pendingAction === 'resume' ? (
                      <>
                        <Spinner />
                        Resuming…
                      </>
                    ) : (
                      'RESUME SESSION'
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={anyPending}
                    onClick={openPauseModal}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-amber-600 bg-amber-950/40 px-4 py-3 font-semibold text-amber-200 transition hover:bg-amber-900/50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {pendingAction === 'pause' ? (
                      <>
                        <Spinner />
                        Pausing…
                      </>
                    ) : (
                      'PAUSE SESSION'
                    )}
                  </button>
                )}
                <button
                  type="button"
                  disabled={anyPending}
                  onClick={openEndModal}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 py-3 font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  END SESSION
                </button>
              </div>
            </section>

            <section className="space-y-4">
              <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
                <h2 className="text-lg font-semibold">Manage session</h2>
                <p className="mt-1 text-sm text-neutral-500">
                  Add or remove players, adjust the booked time, or change both together.
                  The quote is recalculated automatically.
                </p>

                <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  Players
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={anyPending || activePlayers <= 1}
                    onClick={() => void handleSetPlayers(activePlayers - 1, 'remove-player')}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-rose-900 bg-rose-950/30 px-3 py-2.5 text-sm font-semibold text-rose-200 transition hover:bg-rose-900/40 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pendingAction === 'remove-player' ? (
                      <>
                        <Spinner />
                        Updating…
                      </>
                    ) : (
                      '− Remove player'
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={anyPending || activePlayers >= 4}
                    onClick={() => void handleSetPlayers(activePlayers + 1, 'add-player')}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-emerald-800 bg-emerald-950/40 px-3 py-2.5 text-sm font-semibold text-emerald-300 transition hover:bg-emerald-900/50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pendingAction === 'add-player' ? (
                      <>
                        <Spinner />
                        Updating…
                      </>
                    ) : (
                      '+ Add player'
                    )}
                  </button>
                </div>

                <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  Booked time
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={anyPending || activeDuration <= 30}
                    onClick={() => void handleSetDuration(activeDuration - 30, 'reduce-30')}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2.5 text-sm font-semibold text-neutral-200 transition hover:border-rose-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pendingAction === 'reduce-30' ? (
                      <>
                        <Spinner />
                        Updating…
                      </>
                    ) : (
                      '− 30 min'
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={anyPending}
                    onClick={() => void handleSetDuration(activeDuration + 30, 'extend-30')}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2.5 text-sm font-semibold text-neutral-200 transition hover:border-sky-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pendingAction === 'extend-30' ? (
                      <>
                        <Spinner />
                        Updating…
                      </>
                    ) : (
                      '+ 30 min'
                    )}
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[
                    { minutes: 60, label: '+ 1 hr' },
                    { minutes: 90, label: '+ 1.5 hr' },
                    { minutes: 120, label: '+ 2 hr' },
                  ].map(({ minutes, label }) => (
                    <button
                      key={minutes}
                      type="button"
                      disabled={anyPending}
                      onClick={() =>
                        void handleSetDuration(activeDuration + minutes, `extend-${minutes}`)
                      }
                      className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 px-2 py-2.5 text-xs font-semibold text-neutral-200 transition hover:border-sky-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 sm:text-sm"
                    >
                      {pendingAction === `extend-${minutes}` ? (
                        <>
                          <Spinner className="h-3.5 w-3.5" />
                          Wait…
                        </>
                      ) : (
                        label
                      )}
                    </button>
                  ))}
                </div>

                <div className="mt-5 rounded-xl border border-neutral-800 bg-black/30 p-3 sm:p-4">
                  <p className="text-sm font-semibold text-white">
                    Adjust players and time together
                  </p>
                  <p className="mt-1 text-xs text-neutral-500">
                    Set the new total values and apply both at once. The original start
                    time is kept.
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1.5 block text-xs text-neutral-400" htmlFor="modify-players">
                        Players
                      </label>
                      <select
                        id="modify-players"
                        className={`${fieldClass} min-h-12`}
                        value={draftPlayers}
                        disabled={anyPending}
                        onChange={(event) => setDraftPlayers(Number(event.target.value))}
                      >
                        {[1, 2, 3, 4].map((count) => (
                          <option key={count} value={count}>
                            {count}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs text-neutral-400" htmlFor="modify-duration">
                        Booked time
                      </label>
                      <select
                        id="modify-duration"
                        className={`${fieldClass} min-h-12`}
                        value={draftDuration}
                        disabled={anyPending}
                        onChange={(event) => setDraftDuration(Number(event.target.value))}
                      >
                        {durationOptions.map((minutes) => (
                          <option key={minutes} value={minutes}>
                            {formatDurationLabel(minutes)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {draftRateMissing ? (
                    <p className="mt-3 rounded-lg bg-amber-950/40 p-2.5 text-xs text-amber-300">
                      No usable rate is configured for {draftPlayers}{' '}
                      {draftPlayers === 1 ? 'player' : 'players'}. Update the console
                      rates before changing the session.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-1 rounded-lg bg-neutral-950/60 p-2.5 text-xs text-neutral-400">
                      <p>
                        Estimated new PlayStation total:{' '}
                        <span className="font-semibold text-white">
                          {currency(draftQuote?.totalAmount || 0)}
                        </span>{' '}
                        ({currency(draftQuote?.perPersonAmount || 0)} per person)
                      </p>
                      <p>
                        Add-ons (unchanged):{' '}
                        <span className="font-semibold text-white">
                          {currency(activeAddonsAmount)}
                        </span>
                      </p>
                      <p>
                        Estimated combined total:{' '}
                        <span className="font-semibold text-white">
                          {currency(
                            Math.round(
                              ((draftQuote?.totalAmount || 0) + activeAddonsAmount + Number.EPSILON) *
                                100,
                            ) / 100,
                          )}
                        </span>
                      </p>
                      <p>
                        {isPaused ? 'New remaining time while paused:' : 'New end time:'}{' '}
                        <span className="font-semibold text-white">{draftEndLabel}</span>
                      </p>
                      {draftEnded && (
                        <p className="text-amber-300">
                          This end time is already in the past — the session will show as
                          time up. End the session when the customer leaves.
                        </p>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      anyPending ||
                      draftRateMissing ||
                      (draftPlayers === activePlayers && draftDuration === activeDuration)
                    }
                    onClick={() => void handleApplyBoth()}
                    className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-sky-700 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {pendingAction === 'modify' ? (
                      <>
                        <Spinner />
                        Updating session…
                      </>
                    ) : (
                      'Apply changes'
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Session add-ons</h2>
                    <p className="mt-1 text-sm text-neutral-500">
                      Tap an add-on to add one entry to this session.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-lg bg-neutral-900 px-2.5 py-1.5 text-sm font-semibold text-emerald-300">
                    {currency(activeAddonsAmount)}
                  </span>
                </div>

                <div className="mt-4 rounded-xl border border-neutral-800 bg-black/30 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                    Added to this session
                  </p>
                  {activeAddons.length === 0 ? (
                    <p className="mt-2 text-xs text-neutral-500">No add-ons added yet.</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {activeAddons.map((item) => {
                        const itemTotal = Number(item.Amount || 0) * Number(item.Quantity || 1);
                        const isRemoving = pendingAction === `remove-addon-${item.SessionAddonID}`;
                        return (
                          <li
                            key={item.SessionAddonID}
                            className="flex items-center justify-between gap-2 rounded-lg bg-neutral-900/70 px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-white">
                                {item.AddonName}
                                {Number(item.Quantity || 1) > 1 ? ` × ${item.Quantity}` : ''}
                              </p>
                              <p className="text-xs text-neutral-400">
                                {currency(Number(item.Amount || 0))} each
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="text-sm font-semibold text-emerald-300">
                                {currency(itemTotal)}
                              </span>
                              <button
                                type="button"
                                disabled={anyPending}
                                onClick={() =>
                                  void handleRemoveAddon(item.SessionAddonID, item.AddonName)
                                }
                                aria-label={`Remove ${item.AddonName} from session`}
                                className="inline-flex min-h-10 items-center justify-center rounded-lg border border-red-900 px-2.5 py-1.5 text-xs font-semibold text-red-300 transition hover:bg-red-950 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                {isRemoving ? <Spinner className="h-3.5 w-3.5" /> : 'Remove'}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-neutral-400">
                  Available add-ons
                </p>
                {addonsLoading && !addonsLoaded ? (
                  <div className="mt-2 flex items-center gap-2 text-xs text-neutral-400">
                    <Spinner className="h-4 w-4" />
                    Loading add-ons…
                  </div>
                ) : availableAddons.length === 0 ? (
                  <p className="mt-2 rounded-lg border border-dashed border-neutral-800 p-3 text-xs text-neutral-500">
                    No add-ons configured yet. Open the Add-ons page to create items such as
                    Chips.
                  </p>
                ) : (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {availableAddons.map((addon) => {
                      const isAdding = pendingAction === `add-addon-${addon.AddonID}`;
                      return (
                        <button
                          key={addon.AddonID}
                          type="button"
                          disabled={anyPending}
                          onClick={() => void handleAddAddon(addon)}
                          className="inline-flex min-h-12 items-center justify-between gap-2 rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2.5 text-left text-sm font-semibold text-white transition hover:border-sky-600 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isAdding ? (
                            <>
                              <Spinner className="h-4 w-4" />
                              Adding…
                            </>
                          ) : (
                            <>
                              <span className="truncate">{addon.AddonName}</span>
                              <span className="shrink-0 text-xs font-medium text-emerald-300">
                                + {currency(addon.Amount)}
                              </span>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                <p className="mt-3 text-xs text-neutral-600">
                  Add-on prices are saved on the session when added. Later changes to the
                  Add-ons setup do not change this session or its billing.
                </p>
              </div>

              <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
                <h2 className="text-sm font-semibold text-neutral-200">
                  Current rate snapshot
                </h2>
                <p className="mt-3 text-xs text-neutral-500">
                  1 hour total:{' '}
                  <span className="font-semibold text-white">
                    {currency(
                      Number(
                        (consoleData.rates || []).find(
                          (rate) => rate.PlayersNumber === activePlayers,
                        )?.HourlyAmount || 0,
                      ),
                    )}
                  </span>
                </p>
                <p className="mt-1 text-xs text-neutral-500">
                  30 minutes total:{' '}
                  <span className="font-semibold text-white">
                    {currency(
                      Number(
                        (consoleData.rates || []).find(
                          (rate) => rate.PlayersNumber === activePlayers,
                        )?.HalfHourAmount || 0,
                      ),
                    )}
                  </span>
                </p>
              </div>
            </section>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
            <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
              <div className="mb-5">
                <h2 className="text-xl font-semibold">Reserve console</h2>
                <p className="mt-1 text-sm text-neutral-500">
                  Choose the player count and booking duration. Rates are taken from this
                  console&apos;s setup.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={labelClass} htmlFor="reserve-players">
                    Number of players
                  </label>
                  <select
                    id="reserve-players"
                    className={`${fieldClass} min-h-12`}
                    value={players}
                    onChange={(event) => setPlayers(Number(event.target.value))}
                  >
                    {[1, 2, 3, 4].map((count) => (
                      <option key={count} value={count}>
                        {count} {count === 1 ? 'player' : 'players'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass} htmlFor="reserve-duration">
                    Session duration
                  </label>
                  <select
                    id="reserve-duration"
                    className={`${fieldClass} min-h-12`}
                    value={duration}
                    onChange={(event) => setDuration(Number(event.target.value))}
                  >
                    {SESSION_DURATIONS.map((item) => (
                      <option key={item.minutes} value={item.minutes}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="mt-5">
                <label className={labelClass} htmlFor="reserve-discount">
                  Discount (%)
                </label>
                <div className="relative">
                  <input
                    id="reserve-discount"
                    className={`${fieldClass} min-h-12 pr-10`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="100"
                    step="1"
                    value={discount}
                    onChange={(event) =>
                      setDiscount(
                        Math.min(100, Math.max(0, Number(event.target.value) || 0)),
                      )
                    }
                  />
                  <span className="absolute right-3 top-3 text-neutral-500">%</span>
                </div>
                <p className="mt-1 text-xs text-neutral-600">
                  Enter 0 for no discount. Maximum discount is 100%.
                </p>
              </div>
              <button
                type="button"
                disabled={anyPending || !quote || missingRequiredRate}
                onClick={handleReserve}
                className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-700 to-fuchsia-700 py-3 font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {pendingAction === 'reserve' ? (
                  <>
                    <Spinner />
                    Reserving…
                  </>
                ) : (
                  'RESERVE CONSOLE'
                )}
              </button>
            </section>

            <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
              <h2 className="text-lg font-semibold">Price estimate</h2>
              <p className="mt-1 text-xs text-neutral-500">
                {players} {players === 1 ? 'player' : 'players'} ·{' '}
                {SESSION_DURATIONS.find((item) => item.minutes === duration)?.label}
              </p>
              {selectedRate ? (
                <>
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <InfoTile label="1 hour rate" value={currency(selectedRate.HourlyAmount)} />
                    <InfoTile
                      label="30 minute rate"
                      value={currency(selectedRate.HalfHourAmount)}
                    />
                  </div>
                  <div className="mt-5 space-y-3 border-t border-neutral-800 pt-4 text-sm">
                    <PriceRow label="Subtotal" value={currency(quote?.grossAmount || 0)} />
                    <PriceRow
                      label={`Discount (${discount || 0}%)`}
                      value={`−${currency(quote?.discountAmount || 0)}`}
                      accent="text-emerald-300"
                    />
                    <div className="border-t border-neutral-800 pt-3">
                      <PriceRow
                        label="Total amount"
                        value={currency(quote?.totalAmount || 0)}
                        strong
                      />
                    </div>
                  </div>
                  <p className="mt-4 text-right text-xs text-neutral-500">
                    {currency(quote?.perPersonAmount || 0)} per person
                  </p>
                  {missingRequiredRate && (
                    <p className="mt-4 rounded-lg bg-amber-950/40 p-3 text-xs text-amber-300">
                      A required rate is missing for this duration. Edit the rates below
                      before reserving.
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-4 text-sm text-neutral-500">
                  No rate exists for this player count. Update the console rates below.
                </p>
              )}

              <div className="mt-7 border-t border-neutral-800 pt-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">Console pricing</p>
                    <p className="mt-1 text-xs text-neutral-500">
                      Set the 1-hour and 30-minute total for each group size.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!editingRates) {
                        setDraftRates(consoleData.rates.map((rate) => ({ ...rate })));
                      }
                      setEditingRates((value) => !value);
                    }}
                    className="min-h-11 shrink-0 rounded-lg border border-neutral-700 px-3 py-2 text-xs font-semibold text-neutral-200 hover:border-sky-600"
                  >
                    {editingRates ? 'Cancel' : 'Edit rates'}
                  </button>
                </div>
                {editingRates && (
                  <div className="mt-4 space-y-3">
                    <RateEditor rates={draftRates} onChange={setDraftRates} />
                    <button
                      type="button"
                      disabled={anyPending}
                      onClick={handleSaveRates}
                      className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-sky-700 py-2.5 text-sm font-semibold hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {pendingAction === 'save-rates' ? (
                        <>
                          <Spinner />
                          Saving…
                        </>
                      ) : (
                        'Save rates'
                      )}
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      <Modal
        title="Complete session"
        description="Review the session summary, record payment, and confirm to save the billing record."
        isOpen={endModalOpen && !!consoleData && active}
        onChange={(open) => {
          if (!open && pendingAction !== 'end') setEndModalOpen(false);
        }}
      >
        {consoleData && active && (
          <div className="space-y-4">
            <div className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-[.18em] text-neutral-500">Session summary</p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div><p className="text-xs text-neutral-500">Console</p><p className="font-semibold text-white">{consoleData.PlayStationName}</p></div>
                <div><p className="text-xs text-neutral-500">Type</p><p className="font-semibold text-white">{consoleData.PlayStationType}</p></div>
                <div><p className="text-xs text-neutral-500">Session #</p><p className="font-semibold text-white">#{consoleData.ActiveSessionID ?? '—'}</p></div>
                <div><p className="text-xs text-neutral-500">Players</p><p className="font-semibold text-white">{activePlayers}</p></div>
                <div><p className="text-xs text-neutral-500">Duration</p><p className="font-semibold text-white">{formatDurationLabel(activeDuration)}</p></div>
                <div><p className="text-xs text-neutral-500">Start</p><p className="font-semibold text-white">{startTimeLabel}</p></div>
              </div>

              {isPaused && (
                <p className="mt-3 rounded-lg border border-amber-700/60 bg-amber-950/30 p-2.5 text-xs text-amber-200">
                  This session is paused. Ending now records the current pause in session
                  history; paused time is excluded from actual playing time.
                </p>
              )}

              <div className="mt-4 space-y-2 border-t border-neutral-800 pt-3 text-sm">
                <div className="flex items-center justify-between gap-3"><span className="text-neutral-400">PlayStation subtotal</span><span className="text-white">{currency(Number(consoleData.ActiveGrossAmount || 0))}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-neutral-400">Discount ({Number(consoleData.ActiveDiscountPercent || 0)}%)</span><span className="text-emerald-300">−{currency(Number(consoleData.ActiveDiscountAmount || 0))}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-neutral-400">PlayStation charges</span><span className="font-semibold text-white">{currency(activeBaseTotal)}</span></div>
              </div>

              <div className="mt-3 border-t border-neutral-800 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Add-ons</p>
                {activeAddons.length === 0 ? (
                  <p className="mt-2 text-sm text-neutral-500">No add-ons added.</p>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {activeAddons.map((addon) => {
                      const qty = Number(addon.Quantity || 1);
                      const lineTotal = roundMoney(Number(addon.Amount || 0) * qty);
                      return (
                        <div key={addon.SessionAddonID} className="flex items-center justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate text-neutral-300">
                            {addon.AddonName}{qty > 1 ? ` × ${qty}` : ''}
                          </span>
                          <span className="shrink-0 text-white">{currency(lineTotal)}</span>
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between gap-3 border-t border-neutral-800 pt-2 text-sm">
                      <span className="text-neutral-400">Add-ons total</span>
                      <span className="font-semibold text-white">{currency(activeAddonsAmount)}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between gap-3 border-t border-neutral-800 pt-3">
                <span className="text-base font-semibold text-white">Total payable</span>
                <span className="text-xl font-bold text-emerald-400">{currency(payableAmount)}</span>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-4">
              <p className="text-sm font-semibold text-white">Payment method</p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {(['Cash', 'UPI', 'Both'] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    disabled={pendingAction === 'end'}
                    onClick={() => selectPaymentMethod(method)}
                    className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                      paymentMethod === method
                        ? 'border-sky-500 bg-sky-500/15 text-sky-200'
                        : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
                    } disabled:opacity-50`}
                  >
                    {method === 'Both' ? 'Both' : method}
                  </button>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(paymentMethod === 'Cash' || paymentMethod === 'Both') && (
                  <label className="block text-xs text-neutral-400">
                    Cash amount
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={cashAmountInput}
                      disabled={pendingAction === 'end'}
                      onChange={(e) => setCashAmountInput(e.target.value)}
                      className={`mt-1 ${fieldClass}`}
                    />
                  </label>
                )}
                {(paymentMethod === 'UPI' || paymentMethod === 'Both') && (
                  <label className="block text-xs text-neutral-400">
                    UPI amount
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={upiAmountInput}
                      disabled={pendingAction === 'end'}
                      onChange={(e) => setUpiAmountInput(e.target.value)}
                      className={`mt-1 ${fieldClass}`}
                    />
                  </label>
                )}
              </div>

              {paymentMethod === 'Both' && (
                <p className="mt-2 text-xs text-neutral-500">
                  Enter the amount received in each method. Combined total must equal the payable amount.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-neutral-800 bg-black/30 p-4">
              <p className="text-sm font-semibold text-white">Payment summary</p>
              <div className="mt-3 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-3"><span className="text-neutral-400">Total payable</span><span className="font-semibold text-white">{currency(payableAmount)}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-neutral-400">Cash amount</span><span className="text-white">{currency(cashAmountValue)}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-neutral-400">UPI amount</span><span className="text-white">{currency(upiAmountValue)}</span></div>
                <div className="flex items-center justify-between gap-3 border-t border-neutral-800 pt-2">
                  <span className="text-neutral-400">Total received</span>
                  <span className={`font-semibold ${paymentMatchesTotal ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {currency(totalReceivedValue)}
                  </span>
                </div>
              </div>
              {!paymentMatchesTotal && hasValidPaymentAmounts && (
                <p className="mt-3 rounded-lg bg-amber-950/40 px-3 py-2 text-xs text-amber-300">
                  Total received must equal the payable amount ({currency(payableAmount)}).
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pendingAction === 'end'}
                onClick={() => setEndModalOpen(false)}
                className="min-h-12 rounded-xl border border-neutral-700 px-4 py-2.5 text-sm font-semibold text-neutral-200 hover:bg-neutral-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pendingAction === 'end' || !canConfirmEnd}
                onClick={() => void handleEnd()}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pendingAction === 'end' ? (
                  <>
                    <Spinner />
                    Completing…
                  </>
                ) : (
                  'Confirm & Complete Session'
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        title="Pause session"
        description="The countdown and expiry alert will be frozen until the session is resumed."
        isOpen={pauseModalOpen && !!consoleData && active && !isPaused}
        onChange={(open) => {
          if (!open && pendingAction === 'pause') return;
          setPauseModalOpen(open);
        }}
      >
        {consoleData && active && (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-700/60 bg-amber-950/25 p-3 text-sm text-amber-100">
              <p className="font-semibold">Timer will freeze at the current remaining time.</p>
              <p className="mt-1 text-xs text-amber-200/75">
                Billing amounts, add-ons, and player count stay exactly as they are.
              </p>
            </div>

            <div>
              <p className="text-sm font-semibold text-white">Pause reason (optional)</p>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { value: '', label: 'No reason' },
                  { value: 'Customer Break', label: 'Customer Break' },
                  { value: 'Technical Issue', label: 'Technical Issue' },
                  { value: 'Other', label: 'Other' },
                ].map((option) => (
                  <button
                    key={option.value || 'none'}
                    type="button"
                    disabled={pendingAction === 'pause'}
                    onClick={() => setPauseReasonChoice(option.value)}
                    className={`min-h-11 rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                      pauseReasonChoice === option.value
                        ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                        : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
                    } disabled:opacity-50`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {pauseReasonChoice === 'Other' && (
              <label className="block text-xs text-neutral-400">
                Describe the reason
                <input
                  value={pauseReasonOther}
                  disabled={pendingAction === 'pause'}
                  onChange={(event) => setPauseReasonOther(event.target.value)}
                  maxLength={100}
                  placeholder="Optional note (maximum 100 characters)"
                  className={`mt-1 ${fieldClass}`}
                />
              </label>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pendingAction === 'pause'}
                onClick={() => setPauseModalOpen(false)}
                className="min-h-12 rounded-xl border border-neutral-700 px-4 py-2.5 text-sm font-semibold text-neutral-200 hover:bg-neutral-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pendingAction === 'pause'}
                onClick={() => void handlePause()}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-wait disabled:opacity-60"
              >
                {pendingAction === 'pause' ? (
                  <>
                    <Spinner />
                    Pausing…
                  </>
                ) : (
                  'Confirm Pause'
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </main>
  );
};

const InfoTile: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-xl border border-neutral-800 bg-black/20 px-3 py-2.5 sm:px-4 sm:py-3">
    <p className="text-xs text-neutral-500">{label}</p>
    <p className="mt-1 font-semibold text-white">{value}</p>
  </div>
);

const PriceRow: React.FC<{
  label: string;
  value: string;
  accent?: string;
  strong?: boolean;
}> = ({ label, value, accent = 'text-white', strong = false }) => (
  <div className="flex items-center justify-between gap-4">
    <span className={strong ? 'font-semibold text-white' : 'text-neutral-400'}>
      {label}
    </span>
    <span className={`${strong ? 'text-xl font-bold' : 'font-medium'} ${accent}`}>
      {value}
    </span>
  </div>
);

export default ConsolePage;
