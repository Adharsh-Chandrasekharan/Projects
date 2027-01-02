import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FiBookOpen, FiCalendar, FiChevronDown, FiEdit2, FiTrash2, FiClock } from 'react-icons/fi';
import toast from 'react-hot-toast';
import RefreshButton from '../components/RefreshButton';
import Modal from '../components/Modal/Modal';
import Spinner from '../components/Spinner';
import { IPC } from '../../common/constants';
import {
  formatDateTime12Hour,
  formatDurationSeconds,
} from '../functions/time';

type LedgerAddon = {
  BillingAddonID: number;
  AddonID: number;
  AddonName: string;
  Amount: number;
  Quantity: number;
};

type PaymentMethod = 'Cash' | 'UPI' | 'Both';

type Entry = {
  BillingID: number;
  SessionID: number;
  PlayStationID: number;
  PlayStationName: string;
  PlayStationType?: string;
  StartTime: string;
  EndTime: string;
  PlayersNumber: number;
  DurationMinutes: number;
  GrossAmount: number;
  DiscountPercent: number;
  DiscountAmount: number;
  TotalAmount: number;
  PerPersonAmount: number;
  CreatedAt: string;
  AddonsAmount?: number;
  Addons?: LedgerAddon[];
  GrandTotalAmount?: number;
  PaymentMethod?: PaymentMethod | null;
  CashAmount?: number | null;
  UpiAmount?: number | null;
  TotalReceived?: number | null;
  PaidAt?: string | null;
  ActualPlayingSeconds?: number | null;
  TotalPausedSeconds?: number | null;
};

type BillingEdit = Pick<
  Entry,
  | 'PlayersNumber'
  | 'DurationMinutes'
  | 'GrossAmount'
  | 'DiscountPercent'
  | 'DiscountAmount'
  | 'TotalAmount'
  | 'PerPersonAmount'
> & { EditReason: string };

type PauseHistoryEvent = {
  PauseID: number;
  EventType: 'Started' | 'Paused' | 'Resumed' | 'Completed';
  EventTime: string;
  Reason?: string | null;
  RemainingSeconds?: number | null;
};

type BillingHistoryEntry = {
  BillingID: number;
  SessionID: number;
  PlayersNumber: number;
  DurationMinutes: number;
  GrossAmount: number;
  DiscountPercent: number;
  DiscountAmount: number;
  TotalAmount: number;
  PerPersonAmount: number;
  CreatedAt: string;
  IsDeleted: boolean;
  ReplacesBillingID?: number | null;
  EditReason?: string | null;
  AddonsAmount?: number;
  Addons?: LedgerAddon[];
  PaymentMethod?: PaymentMethod | null;
  CashAmount?: number | null;
  UpiAmount?: number | null;
  TotalReceived?: number | null;
  PaidAt?: string | null;
  SessionStartTime?: string | null;
  SessionEndTime?: string | null;
  TotalPausedSeconds?: number | null;
  ActualPlayingSeconds?: number | null;
  PauseHistory?: PauseHistoryEvent[];
};

const actualPlayingSeconds = (entry: {
  ActualPlayingSeconds?: number | null;
  DurationMinutes?: number | null;
}): number => {
  if (
    entry.ActualPlayingSeconds !== null &&
    entry.ActualPlayingSeconds !== undefined &&
    Number.isFinite(Number(entry.ActualPlayingSeconds))
  ) {
    return Math.max(0, Number(entry.ActualPlayingSeconds));
  }
  return Math.max(0, Number(entry.DurationMinutes || 0) * 60);
};

const pauseEventTone = (eventType: PauseHistoryEvent['EventType']) => {
  if (eventType === 'Paused') {
    return 'border-amber-700/70 bg-amber-500/15 text-amber-300';
  }
  if (eventType === 'Resumed' || eventType === 'Started') {
    return 'border-emerald-700/70 bg-emerald-500/15 text-emerald-300';
  }
  return 'border-neutral-700 bg-neutral-800 text-neutral-300';
};

const money = (value: number) => `₹${Number(value || 0).toFixed(2)}`;
const roundMoney = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;
const dateOnly = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
const formatDateShort = (value: string) => {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}-${month}-${year}` : value;
};
const shift = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const fieldClass =
  'min-h-12 w-full rounded-lg border border-neutral-700 bg-black px-3 py-2.5 text-base text-white outline-none focus:border-violet-500 sm:text-sm';

const paymentLabel = (method?: string | null) => {
  if (method === 'Cash' || method === 'UPI' || method === 'Both') return method;
  return 'Not Recorded';
};

const PaymentBadge: React.FC<{ method?: string | null; compact?: boolean }> = ({ method, compact = false }) => {
  const label = paymentLabel(method);
  const tone =
    label === 'Cash'
      ? 'border-emerald-800/60 bg-emerald-500/15 text-emerald-300'
      : label === 'UPI'
        ? 'border-sky-800/60 bg-sky-500/15 text-sky-300'
        : label === 'Both'
          ? 'border-violet-800/60 bg-violet-500/15 text-violet-300'
          : 'border-neutral-700 bg-neutral-800 text-neutral-400';
  return (
    <span className={`inline-flex items-center rounded-full border font-semibold ${tone} ${compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'}`}>
      {label}
    </span>
  );
};

const deriveEdit = (form: BillingEdit): BillingEdit => {
  const gross = Math.max(0, Number.isFinite(form.GrossAmount) ? form.GrossAmount : 0);
  const discountPercent = Math.min(
    100,
    Math.max(0, Number.isFinite(form.DiscountPercent) ? form.DiscountPercent : 0),
  );
  const players = Math.min(
    4,
    Math.max(1, Math.floor(Number.isFinite(form.PlayersNumber) ? form.PlayersNumber : 1)),
  );
  const duration = Math.max(
    1,
    Math.floor(Number.isFinite(form.DurationMinutes) ? form.DurationMinutes : 1),
  );
  const discountAmount = roundMoney((gross * discountPercent) / 100);
  const totalAmount = roundMoney(gross - discountAmount);
  const perPersonAmount = roundMoney(totalAmount / players);

  return {
    ...form,
    PlayersNumber: players,
    DurationMinutes: duration,
    GrossAmount: roundMoney(gross),
    DiscountPercent: roundMoney(discountPercent),
    DiscountAmount: discountAmount,
    TotalAmount: totalAmount,
    PerPersonAmount: perPersonAmount,
  };
};

export default function Ledger() {
  const today = new Date();
  const [preset, setPreset] = useState('today');
  const [from, setFrom] = useState(dateOnly(today));
  const [to, setTo] = useState(dateOnly(today));
  const [rows, setRows] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showPlaystation, setShowPlaystation] = useState(true);
  const [showAddons, setShowAddons] = useState(true);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [form, setForm] = useState<BillingEdit | null>(null);
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod | ''>('');
  const [editCashAmount, setEditCashAmount] = useState('');
  const [editUpiAmount, setEditUpiAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const deletingRef = useRef(false);
  const [historyTarget, setHistoryTarget] = useState<Entry | null>(null);
  const [history, setHistory] = useState<BillingHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [expandedBillingId, setExpandedBillingId] = useState<number | null>(null);
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError('');

    try {
      const result = await window.ipcRenderer.invoke(IPC.GetLedger, { from, to });
      if (seq !== requestSeq.current) return;

      if (result.code === 1) {
        setRows(Array.isArray(result.msg) ? (result.msg as Entry[]) : []);
      } else {
        setError(String(result.msg || 'Unable to load ledger.'));
      }
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load ledger.');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const refreshLedger = () => {
      void load();
    };
    window.addEventListener('app:refresh-ledger', refreshLedger);
    return () => window.removeEventListener('app:refresh-ledger', refreshLedger);
  }, [load]);

  const choosePreset = (value: string) => {
    const now = new Date();
    setPreset(value);
    if (value === 'today') {
      setFrom(dateOnly(now));
      setTo(dateOnly(now));
    }
    if (value === 'yesterday') {
      const day = shift(now, -1);
      setFrom(dateOnly(day));
      setTo(dateOnly(day));
    }
    if (value === 'week') {
      const day = (now.getDay() + 6) % 7;
      setFrom(dateOnly(shift(now, -day)));
      setTo(dateOnly(now));
    }
    if (value === 'month') {
      setFrom(dateOnly(new Date(now.getFullYear(), now.getMonth(), 1)));
      setTo(dateOnly(now));
    }
  };

  const applyFilters = () => {
    void load();
    setMobileFiltersOpen(false);
  };

  const totals = useMemo(
    () =>
      rows.reduce(
        (accumulator, row) => {
          const rowPlaystationNet = Number(row.TotalAmount || 0);
          const rowAddons = Number(row.AddonsAmount || 0);
          return {
            gross: accumulator.gross + (showPlaystation ? Number(row.GrossAmount || 0) : 0),
            discount: accumulator.discount + (showPlaystation ? Number(row.DiscountAmount || 0) : 0),
            addons: accumulator.addons + (showAddons ? rowAddons : 0),
            net:
              accumulator.net +
              (showPlaystation ? rowPlaystationNet : 0) +
              (showAddons ? rowAddons : 0),
            cash: accumulator.cash + Number(row.CashAmount || 0),
            upi: accumulator.upi + Number(row.UpiAmount || 0),
            count: accumulator.count + 1,
          };
        },
        { gross: 0, discount: 0, addons: 0, net: 0, cash: 0, upi: 0, count: 0 },
      ),
    [rows, showPlaystation, showAddons],
  );

  const sessionSummaryCards = [
    { label: 'Entries', value: String(totals.count) },
    ...(showPlaystation
      ? [
          { label: 'Gross', value: money(totals.gross) },
          { label: 'Discounts', value: money(totals.discount) },
        ]
      : []),
    ...(showAddons ? [{ label: 'Add-ons', value: money(totals.addons) }] : []),
  ];

  const paymentSummaryCards = [
    { label: 'Cash collected', value: money(totals.cash) },
    { label: 'UPI collected', value: money(totals.upi) },
    {
      label:
        showPlaystation && showAddons
          ? 'Combined total'
          : showAddons
            ? 'Add-ons revenue'
            : 'Net revenue',
      value: money(totals.net),
    },
  ];

  const sessionSummaryColumns =
    sessionSummaryCards.length >= 4
      ? 'sm:grid-cols-4'
      : sessionSummaryCards.length === 3
        ? 'sm:grid-cols-3'
        : sessionSummaryCards.length === 2
          ? 'sm:grid-cols-2'
          : 'sm:grid-cols-1';

  const editingAddonsAmount = Number(editing?.AddonsAmount || 0);

  const startEdit = (row: Entry) => {
    setEditing(row);
    setForm(
      deriveEdit({
        PlayersNumber: row.PlayersNumber,
        DurationMinutes: row.DurationMinutes,
        GrossAmount: Number(row.GrossAmount),
        DiscountPercent: Number(row.DiscountPercent),
        DiscountAmount: Number(row.DiscountAmount),
        TotalAmount: Number(row.TotalAmount),
        PerPersonAmount: Number(row.PerPersonAmount),
        EditReason: '',
      }),
    );
    const method = row.PaymentMethod;
    if (method === 'Cash' || method === 'UPI' || method === 'Both') {
      setEditPaymentMethod(method);
      setEditCashAmount(String(Number(row.CashAmount ?? (method === 'UPI' ? 0 : row.GrandTotalAmount ?? row.TotalAmount ?? 0))));
      setEditUpiAmount(String(Number(row.UpiAmount ?? (method === 'Cash' ? 0 : 0))));
      // normalize defaults
      if (method === 'Cash') {
        setEditCashAmount(String(Number(row.CashAmount ?? row.GrandTotalAmount ?? row.TotalAmount ?? 0)));
        setEditUpiAmount('0');
      } else if (method === 'UPI') {
        setEditCashAmount('0');
        setEditUpiAmount(String(Number(row.UpiAmount ?? row.GrandTotalAmount ?? row.TotalAmount ?? 0)));
      } else {
        setEditCashAmount(String(Number(row.CashAmount ?? 0)));
        setEditUpiAmount(String(Number(row.UpiAmount ?? 0)));
      }
    } else {
      setEditPaymentMethod('');
      setEditCashAmount('');
      setEditUpiAmount('');
    }
  };

  const closeEdit = () => {
    if (savingRef.current) return;
    setEditing(null);
    setForm(null);
    setEditPaymentMethod('');
    setEditCashAmount('');
    setEditUpiAmount('');
  };

  const setNumber = (key: keyof BillingEdit, value: string) => {
    if (!form) return;
    const numeric = value === '' ? 0 : Number(value);
    if (!Number.isFinite(numeric)) return;
    setForm(deriveEdit({ ...form, [key]: numeric }));
  };

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || !form || savingRef.current) return;

    if (
      !Number.isInteger(form.PlayersNumber) ||
      form.PlayersNumber < 1 ||
      form.PlayersNumber > 4
    ) {
      toast.error('Players must be between 1 and 4.');
      return;
    }
    if (!Number.isInteger(form.DurationMinutes) || form.DurationMinutes < 1) {
      toast.error('Duration must be a positive number of minutes.');
      return;
    }
    if (!Number.isFinite(form.GrossAmount) || form.GrossAmount < 0) {
      toast.error('Gross amount must be zero or more.');
      return;
    }

    const derived = deriveEdit(form);
    const addonsAmount = Number(editing.AddonsAmount || 0);
    const payable = roundMoney(derived.TotalAmount + addonsAmount);

    let paymentPayload: Record<string, unknown> = {};
    if (editPaymentMethod) {
      const cash = Number(editCashAmount);
      const upi = Number(editUpiAmount);
      if (!Number.isFinite(cash) || !Number.isFinite(upi) || cash < 0 || upi < 0) {
        toast.error('Payment amounts cannot be negative.');
        return;
      }
      const cashRounded = roundMoney(cash);
      const upiRounded = roundMoney(upi);
      const received = roundMoney(cashRounded + upiRounded);
      if (editPaymentMethod === 'Cash' && (cashRounded <= 0 || upiRounded !== 0)) {
        toast.error('Cash payments must include a cash amount and no UPI amount.');
        return;
      }
      if (editPaymentMethod === 'UPI' && (upiRounded <= 0 || cashRounded !== 0)) {
        toast.error('UPI payments must include a UPI amount and no cash amount.');
        return;
      }
      if (editPaymentMethod === 'Both' && (cashRounded <= 0 || upiRounded <= 0)) {
        toast.error('Enter both cash and UPI amounts for a split payment.');
        return;
      }
      if (received !== payable) {
        toast.error(`Payment total must match the payable amount (${money(payable)}).`);
        return;
      }
      paymentPayload = {
        PaymentMethod: editPaymentMethod,
        CashAmount: cashRounded,
        UpiAmount: upiRounded,
      };
    }

    savingRef.current = true;
    setSaving(true);

    try {
      const result = await window.ipcRenderer.invoke(IPC.EditBilling, {
        BillingID: editing.BillingID,
        ...derived,
        ...paymentPayload,
      });

      if (result.code !== 1) {
        toast.error(String(result.msg || 'Could not update billing entry.'));
        return;
      }

      toast.success('New billing version saved.');
      setEditing(null);
      setForm(null);
      setEditPaymentMethod('');
      setEditCashAmount('');
      setEditUpiAmount('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update billing entry.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const deleteEntry = async (row: Entry) => {
    if (deletingRef.current) return;
    if (
      !window.confirm(
        `Delete billing entry #${row.BillingID}? This action cannot be undone.`,
      )
    ) {
      return;
    }

    deletingRef.current = true;
    setDeletingId(row.BillingID);

    try {
      const result = await window.ipcRenderer.invoke(IPC.DeleteBilling, {
        BillingID: row.BillingID,
        reason: 'Deleted from ledger',
      });

      if (result.code !== 1) {
        toast.error(String(result.msg || 'Could not delete billing entry.'));
        return;
      }

      toast.success('Billing entry deleted.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete billing entry.');
    } finally {
      deletingRef.current = false;
      setDeletingId(null);
    }
  };

  const showHistory = async (row: Entry) => {
    setHistoryTarget(row);
    setHistory([]);
    setHistoryError('');
    setHistoryLoading(true);

    try {
      const result = await window.ipcRenderer.invoke(IPC.GetBillingHistory, {
        SessionID: row.SessionID,
      });

      if (result.code === 1) {
        setHistory(Array.isArray(result.msg) ? (result.msg as BillingHistoryEntry[]) : []);
      } else {
        setHistoryError(String(result.msg || 'Could not load billing history.'));
      }
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : 'Could not load billing history.',
      );
    } finally {
      setHistoryLoading(false);
    }
  };

  const closeHistory = () => {
    setHistoryTarget(null);
    setHistory([]);
    setHistoryError('');
    setHistoryLoading(false);
  };

  const actionsBusy = deletingId !== null || saving;
  const historySession = history[0];
  const pauseHistoryEntries =
    history.find((entry) => (entry.PauseHistory?.length ?? 0) > 0)?.PauseHistory ?? [];
  const historyActualPlayingSeconds = historySession
    ? actualPlayingSeconds(historySession)
    : actualPlayingSeconds({
        DurationMinutes: historyTarget?.DurationMinutes,
      });
  const historyTotalPausedSeconds = Number(
    historySession?.TotalPausedSeconds ?? historyTarget?.TotalPausedSeconds ?? 0,
  ) || 0;
  const historyBookedMinutes = Number(
    historyTarget?.DurationMinutes ?? historySession?.DurationMinutes ?? 0,
  ) || 0;

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden bg-black p-2 text-white sm:gap-4 sm:p-3 sm:pr-4">
      <header className="flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-neutral-800 bg-neutral-950 p-2.5 sm:p-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <FiBookOpen className="shrink-0 text-2xl text-violet-400" />
          <div className="min-w-0">
            <h1 className="text-lg font-bold leading-tight sm:text-xl">Ledger</h1>
            <p className="hidden text-xs text-neutral-500 sm:block">
              Session billing and historical corrections
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <RefreshButton />
        </div>
      </header>

      <section className="shrink-0 rounded-2xl border border-neutral-800 bg-neutral-950 p-2.5 sm:p-3">
        <div className="mb-2 flex flex-nowrap gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mb-3 sm:flex-wrap sm:overflow-visible sm:pb-0">
          {[
            ['today', 'Today'],
            ['yesterday', 'Yesterday'],
            ['week', 'This Week'],
            ['month', 'This Month'],
            ['custom', 'Custom'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                if (value === 'custom') {
                  setPreset('custom');
                  setMobileFiltersOpen(true);
                } else {
                  choosePreset(value);
                }
              }}
              className={`min-h-10 shrink-0 rounded-lg px-3.5 py-2 text-sm font-medium transition sm:min-h-11 sm:px-3 ${
                preset === value
                  ? 'bg-violet-600 text-white'
                  : 'bg-neutral-900 text-neutral-400 hover:bg-neutral-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setMobileFiltersOpen((open) => !open)}
          aria-expanded={mobileFiltersOpen}
          className="inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-3 text-sm font-semibold text-neutral-200 md:hidden"
        >
          <span className="flex min-w-0 items-center gap-2">
            <FiCalendar className="shrink-0 text-violet-400" />
            <span className="truncate">
              {formatDateShort(from)} – {formatDateShort(to)}
            </span>
          </span>
          <FiChevronDown
            className={`shrink-0 transition-transform ${mobileFiltersOpen ? 'rotate-180' : ''}`}
          />
        </button>

        <div
          className={`${
            mobileFiltersOpen ? 'mt-2 block' : 'hidden'
          } md:mt-0 md:block`}
        >
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end sm:gap-3">
            <label className="min-w-0 text-xs text-neutral-400">
              From date
              <input
                type="date"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value);
                  setPreset('custom');
                }}
                className={`mt-1 ${fieldClass}`}
              />
            </label>
            <label className="min-w-0 text-xs text-neutral-400">
              To date
              <input
                type="date"
                value={to}
                min={from}
                onChange={(event) => {
                  setTo(event.target.value);
                  setPreset('custom');
                }}
                className={`mt-1 ${fieldClass}`}
              />
            </label>
            <button
              type="button"
              disabled={loading || !from || !to}
              onClick={applyFilters}
              className="col-span-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:cursor-wait disabled:opacity-60 sm:col-auto"
            >
              {loading ? (
                <>
                  <Spinner />
                  Loading…
                </>
              ) : (
                <>
                  <FiCalendar />
                  Apply filter
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-neutral-800 pt-2 sm:mt-3 sm:gap-2 sm:pt-3">
          <span className="mr-1 hidden text-xs font-semibold uppercase tracking-wider text-neutral-500 sm:inline">
            Show amounts
          </span>
          <label className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-200 sm:min-h-11 sm:flex-none sm:justify-start">
            <input
              type="checkbox"
              checked={showPlaystation}
              disabled={showPlaystation && !showAddons}
              onChange={(event) => setShowPlaystation(event.target.checked)}
              className="h-4 w-4 shrink-0 rounded border-neutral-600 bg-neutral-950 accent-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
            />
            PlayStation
          </label>
          <label className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-3 text-sm text-neutral-200 sm:min-h-11 sm:flex-none sm:justify-start">
            <input
              type="checkbox"
              checked={showAddons}
              disabled={showAddons && !showPlaystation}
              onChange={(event) => setShowAddons(event.target.checked)}
              className="h-4 w-4 shrink-0 rounded border-neutral-600 bg-neutral-950 accent-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
            />
            Add-ons
          </label>
          <span className="hidden text-xs text-neutral-500 lg:inline">
            Totals and entries follow the selected checkboxes.
          </span>
        </div>
      </section>

      <section className="space-y-1.5 sm:space-y-2">
        <div className={`grid grid-cols-4 gap-1.5 sm:gap-2 ${sessionSummaryColumns}`}>
          {sessionSummaryCards.map((card) => (
            <div
              key={card.label}
              className="min-w-0 rounded-lg border border-neutral-800 bg-neutral-950 px-1.5 py-1.5 sm:rounded-xl sm:px-3 sm:py-2.5"
            >
              <p className="truncate text-[10px] leading-tight text-neutral-500 sm:text-xs">
                {card.label}
              </p>
              <p className="mt-0.5 truncate text-[13px] font-bold leading-tight text-white sm:text-lg">
                {card.value}
              </p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          {paymentSummaryCards.map((card) => (
            <div
              key={card.label}
              className="min-w-0 rounded-lg border border-neutral-800 bg-neutral-950 px-1.5 py-1.5 sm:rounded-xl sm:px-3 sm:py-2.5"
            >
              <p className="truncate text-[10px] leading-tight text-neutral-500 sm:text-xs">
                {card.label}
              </p>
              <p className="mt-0.5 truncate text-[13px] font-bold leading-tight text-white sm:text-lg">
                {card.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm text-red-300"
        >
          <span className="break-words">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-red-200 hover:bg-red-900/50"
          >
            Dismiss
          </button>
        </div>
      )}

      <section className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950">
        {loading && rows.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-3 p-8 text-sm text-neutral-400">
            <Spinner className="h-5 w-5" />
            Loading ledger…
          </div>
        ) : rows.length === 0 ? (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-neutral-500">
            No billing entries for this date range.
          </div>
        ) : (
          <>
            {/* Mobile and tablet cards: compact by default, tap to expand one at a time. */}
            <div className="h-full space-y-2.5 overflow-y-auto overscroll-contain p-2 sm:space-y-3 sm:p-3 md:hidden">
              {rows.map((row, index) => {
                const rowAddons = row.Addons || [];
                const rowAddonsAmount = Number(row.AddonsAmount || 0);
                const rowPlaystationNet = Number(row.TotalAmount || 0);
                const rowSelectedTotal =
                  (showPlaystation ? rowPlaystationNet : 0) +
                  (showAddons ? rowAddonsAmount : 0);
                const expanded = expandedBillingId === row.BillingID;
                const rowPlayingSeconds = actualPlayingSeconds(row);
                const rowPausedSeconds = Math.max(
                  0,
                  Number(row.TotalPausedSeconds) || 0,
                );

                return (
                  <article
                    key={row.BillingID}
                    className={`rounded-xl border border-neutral-800 ${
                      index % 2 === 0 ? 'bg-neutral-900/70' : 'bg-neutral-900/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedBillingId((current) =>
                          current === row.BillingID ? null : row.BillingID,
                        )
                      }
                      aria-expanded={expanded}
                      className="w-full p-2.5 text-left sm:p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h2 className="truncate text-base font-semibold text-white">
                              {row.PlayStationName}
                            </h2>
                            <PaymentBadge method={row.PaymentMethod} compact />
                          </div>
                          <p className="mt-0.5 text-xs text-neutral-500">
                            {formatDateTime12Hour(row.EndTime)}
                          </p>
                          <p className="mt-1 text-xs text-neutral-400">
                            {row.PlayersNumber} {row.PlayersNumber === 1 ? 'player' : 'players'} · Played {formatDurationSeconds(rowPlayingSeconds)}
                          </p>
                          {rowPausedSeconds > 0 && (
                            <p className="mt-0.5 text-[11px] text-amber-300/80">
                              Paused {formatDurationSeconds(rowPausedSeconds)} · Booked {row.DurationMinutes} min
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-[10px] uppercase tracking-wide text-neutral-500">Combined total</p>
                          <p className="text-lg font-bold text-emerald-400">{money(rowSelectedTotal)}</p>
                          <p className="mt-1 text-[11px] text-neutral-500">{expanded ? 'Tap to collapse' : 'Tap for details'}</p>
                        </div>
                      </div>
                    </button>

                    {expanded && (
                      <div className="border-t border-neutral-800 px-2.5 pb-2.5 pt-2 sm:px-3 sm:pb-3">
                        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 rounded-lg bg-black/40 p-2 text-xs">
                          <MetaPair label="Session" value={`#${row.SessionID}`} />
                          <MetaPair label="Console" value={`${row.PlayStationName}${row.PlayStationType ? ` (${row.PlayStationType})` : ''}`} />
                          <MetaPair label="Players" value={String(row.PlayersNumber)} />
                          <MetaPair label="Actual playing time" value={formatDurationSeconds(rowPlayingSeconds)} />
                          <MetaPair label="Booked duration" value={`${row.DurationMinutes} min`} />
                          <MetaPair label="Total paused" value={formatDurationSeconds(rowPausedSeconds)} />
                          <MetaPair label="Session start" value={formatDateTime12Hour(row.StartTime, true)} />
                          <MetaPair label="Session end" value={formatDateTime12Hour(row.EndTime, true)} />
                          <MetaPair label="Gross" value={money(row.GrossAmount)} />
                          <MetaPair label={`Discount (${row.DiscountPercent}%)`} value={money(row.DiscountAmount)} />
                          <MetaPair label="PlayStation total" value={money(row.TotalAmount)} />
                          <MetaPair label="Add-ons" value={money(rowAddonsAmount)} />
                          <MetaPair label="Cash amount" value={row.PaymentMethod ? money(Number(row.CashAmount || 0)) : 'Not recorded'} />
                          <MetaPair label="UPI amount" value={row.PaymentMethod ? money(Number(row.UpiAmount || 0)) : 'Not recorded'} />
                          <MetaPair label="Payment method" value={paymentLabel(row.PaymentMethod)} />
                          <MetaPair label="Combined total" value={money(rowPlaystationNet + rowAddonsAmount)} />
                        </div>

                        <div className="mt-2 rounded-lg bg-black/40 p-2 text-xs">
                          <p className="font-semibold uppercase tracking-wide text-neutral-500">Add-on items</p>
                          {rowAddons.length === 0 ? (
                            <p className="mt-1 text-neutral-600">No add-ons on this bill.</p>
                          ) : (
                            <div className="mt-1.5 space-y-1">
                              {rowAddons.map((addon) => {
                                const quantity = Number(addon.Quantity || 1);
                                return (
                                  <div key={addon.BillingAddonID} className="flex items-start justify-between gap-2">
                                    <span className="min-w-0 break-words text-neutral-300">
                                      {addon.AddonName}{quantity > 1 ? ` × ${quantity}` : ''}
                                    </span>
                                    <span className="shrink-0 font-medium text-neutral-100">
                                      {money(Number(addon.Amount || 0) * quantity)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="mt-2.5 grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); startEdit(row); }}
                            disabled={actionsBusy}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-neutral-700 px-2 py-2 text-xs font-semibold text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <FiEdit2 size={14} />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); void showHistory(row); }}
                            disabled={actionsBusy}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-neutral-700 px-2 py-2 text-xs font-semibold text-neutral-200 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <FiClock size={14} />
                            History
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); void deleteEntry(row); }}
                            disabled={actionsBusy}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-red-900 px-2 py-2 text-xs font-semibold text-red-300 hover:bg-red-950 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {deletingId === row.BillingID ? (
                              <Spinner className="h-3.5 w-3.5" />
                            ) : (
                              <FiTrash2 size={14} />
                            )}
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden h-full overflow-auto md:block">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-neutral-900 text-xs uppercase text-neutral-400">
                  <tr>
                    {[
                      'Session date',
                      'Console',
                      'Session',
                      'Players',
                      'Playing time',
                    ].map((heading) => (
                      <th key={heading} className="px-3 py-3">
                        {heading}
                      </th>
                    ))}
                    {showPlaystation && (
                      <>
                        <th className="px-3 py-3">Gross</th>
                        <th className="px-3 py-3">Discount</th>
                        <th className="px-3 py-3">
                          {showAddons ? 'PlayStation total' : 'Net amount'}
                        </th>
                      </>
                    )}
                    {showAddons && (
                      <th className="px-3 py-3">
                        {showPlaystation ? 'Add-ons' : 'Add-ons total'}
                      </th>
                    )}
                    {showPlaystation && showAddons && (
                      <th className="px-3 py-3">Combined total</th>
                    )}
                    <th className="px-3 py-3">Payment</th>
                    <th className="px-3 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const rowAddons = row.Addons || [];
                    const rowAddonsAmount = Number(row.AddonsAmount || 0);
                    const rowPlaystationNet = Number(row.TotalAmount || 0);
                    const rowPlayingSeconds = actualPlayingSeconds(row);
                    const rowPausedSeconds = Math.max(
                      0,
                      Number(row.TotalPausedSeconds) || 0,
                    );
                    const rowCombined =
                      Math.round(
                        (rowPlaystationNet + rowAddonsAmount + Number.EPSILON) * 100,
                      ) / 100;

                    return (
                      <tr
                        key={row.BillingID}
                        className={`border-t border-neutral-800 text-neutral-300 hover:bg-neutral-800/60 ${
                          index % 2 === 0 ? 'bg-neutral-900/40' : 'bg-neutral-950'
                        }`}
                      >
                        <td className="whitespace-nowrap px-3 py-3">
                          {formatDateTime12Hour(row.EndTime)}
                        </td>
                        <td className="px-3 py-3 font-semibold text-white">
                          {row.PlayStationName}
                        </td>
                        <td className="px-3 py-3">#{row.SessionID}</td>
                        <td className="px-3 py-3">{row.PlayersNumber}</td>
                        <td className="px-3 py-3">
                          <span className="block font-medium text-white">
                            {formatDurationSeconds(rowPlayingSeconds)}
                          </span>
                          <span className="block text-xs text-neutral-500">
                            {rowPausedSeconds > 0
                              ? `Booked ${row.DurationMinutes} min · Paused ${formatDurationSeconds(rowPausedSeconds)}`
                              : `Booked ${row.DurationMinutes} min`}
                          </span>
                        </td>
                        {showPlaystation && (
                          <>
                            <td className="px-3 py-3">{money(row.GrossAmount)}</td>
                            <td className="px-3 py-3">
                              {money(row.DiscountAmount)} ({row.DiscountPercent}%)
                            </td>
                            <td
                              className={`px-3 py-3 ${
                                showAddons ? '' : 'font-bold text-emerald-400'
                              }`}
                            >
                              {money(rowPlaystationNet)}
                            </td>
                          </>
                        )}
                        {showAddons && (
                          <td className="px-3 py-3">
                            <span
                              className={`font-semibold ${
                                showPlaystation ? 'text-white' : 'text-emerald-400'
                              }`}
                            >
                              {money(rowAddonsAmount)}
                            </span>
                            {rowAddons.length > 0 && (
                              <div className="mt-1 space-y-0.5 text-xs text-neutral-400">
                                {rowAddons.map((addon) => {
                                  const quantity = Number(addon.Quantity || 1);
                                  return (
                                    <div key={addon.BillingAddonID}>
                                      {addon.AddonName}
                                      {quantity > 1 ? ` × ${quantity}` : ''} ·{' '}
                                      {money(Number(addon.Amount || 0) * quantity)}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        )}
                        {showPlaystation && showAddons && (
                          <td className="px-3 py-3 font-bold text-emerald-400">
                            {money(rowCombined)}
                          </td>
                        )}
                        <td className="px-3 py-3">
                          <PaymentBadge method={row.PaymentMethod} />
                          {row.PaymentMethod === 'Both' && (
                            <div className="mt-1 text-[11px] text-neutral-400">
                              Cash {money(Number(row.CashAmount || 0))} · UPI {money(Number(row.UpiAmount || 0))}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => startEdit(row)}
                              disabled={actionsBusy}
                              title="Edit"
                              aria-label={`Edit billing entry ${row.BillingID}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-neutral-700 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <FiEdit2 />
                            </button>
                            <button
                              type="button"
                              onClick={() => void showHistory(row)}
                              disabled={actionsBusy}
                              title="History"
                              aria-label={`View history for session ${row.SessionID}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-neutral-700 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <FiClock />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteEntry(row)}
                              disabled={actionsBusy}
                              title="Delete"
                              aria-label={`Delete billing entry ${row.BillingID}`}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-red-900 text-red-400 hover:bg-red-950 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {deletingId === row.BillingID ? (
                                <Spinner className="h-4 w-4" />
                              ) : (
                                <FiTrash2 />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <Modal
        title={`Edit billing · Session #${editing?.SessionID ?? ''}`}
        description="A new billing version will be created. PlayStation totals are recalculated; add-ons are copied unchanged."
        isOpen={Boolean(editing && form)}
        onChange={(open) => {
          if (!open) closeEdit();
        }}
      >
        {editing && form && (
          <form onSubmit={saveEdit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="min-w-0 text-xs text-neutral-400">
                Players
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="4"
                  step="1"
                  value={form.PlayersNumber}
                  onChange={(event) => setNumber('PlayersNumber', event.target.value)}
                  className={`mt-1 ${fieldClass}`}
                />
              </label>
              <label className="min-w-0 text-xs text-neutral-400">
                Booked duration (minutes)
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={form.DurationMinutes}
                  onChange={(event) => setNumber('DurationMinutes', event.target.value)}
                  className={`mt-1 ${fieldClass}`}
                />
              </label>
              <label className="min-w-0 text-xs text-neutral-400">
                Gross amount (₹)
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={form.GrossAmount}
                  onChange={(event) => setNumber('GrossAmount', event.target.value)}
                  className={`mt-1 ${fieldClass}`}
                />
              </label>
              <label className="min-w-0 text-xs text-neutral-400">
                Discount (%)
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="0.01"
                  value={form.DiscountPercent}
                  onChange={(event) => setNumber('DiscountPercent', event.target.value)}
                  className={`mt-1 ${fieldClass}`}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl border border-neutral-800 bg-neutral-900/60 p-3 text-center sm:grid-cols-4">
              <div>
                <p className="text-[11px] text-neutral-500">Discount</p>
                <p className="mt-1 text-sm font-semibold text-white">
                  {money(form.DiscountAmount)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-neutral-500">PlayStation net</p>
                <p className="mt-1 text-sm font-semibold text-white">
                  {money(form.TotalAmount)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-neutral-500">Add-ons</p>
                <p className="mt-1 text-sm font-semibold text-emerald-300">
                  {money(editingAddonsAmount)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-neutral-500">Combined total</p>
                <p className="mt-1 text-sm font-semibold text-emerald-400">
                  {money(
                    Math.round(
                      (form.TotalAmount + editingAddonsAmount + Number.EPSILON) * 100,
                    ) / 100,
                  )}
                </p>
              </div>
            </div>
            <p className="text-xs text-neutral-500">
              PlayStation per person: {money(form.PerPersonAmount)}. Add-ons are split
              separately from the PlayStation discount.
            </p>

            {editing?.Addons && editing.Addons.length > 0 && (
              <div className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-3 text-xs">
                <p className="font-semibold uppercase tracking-wide text-neutral-500">
                  Add-ons kept on this bill
                </p>
                <div className="mt-2 space-y-1">
                  {editing.Addons.map((addon) => {
                    const quantity = Number(addon.Quantity || 1);
                    return (
                      <div
                        key={addon.BillingAddonID}
                        className="flex items-start justify-between gap-2 text-neutral-300"
                      >
                        <span className="min-w-0 break-words">
                          {addon.AddonName}
                          {quantity > 1 ? ` × ${quantity}` : ''}
                        </span>
                        <span className="shrink-0 font-medium text-neutral-100">
                          {money(Number(addon.Amount || 0) * quantity)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-3">
              <p className="text-sm font-semibold text-white">Payment</p>
              <p className="mt-1 text-xs text-neutral-500">Payment total must match the combined payable amount ({money(roundMoney(form.TotalAmount + editingAddonsAmount))}).</p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(['', 'Cash', 'UPI', 'Both'] as const).map((method) => (
                  <button
                    key={method || 'not-recorded'}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setEditPaymentMethod(method);
                      const payable = roundMoney(form.TotalAmount + editingAddonsAmount);
                      if (method === 'Cash') { setEditCashAmount(String(payable)); setEditUpiAmount('0'); }
                      else if (method === 'UPI') { setEditCashAmount('0'); setEditUpiAmount(String(payable)); }
                      else if (method === 'Both') { setEditCashAmount(''); setEditUpiAmount(''); }
                      else { setEditCashAmount(''); setEditUpiAmount(''); }
                    }}
                    className={`min-h-11 rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                      editPaymentMethod === method
                        ? 'border-violet-500 bg-violet-500/15 text-violet-200'
                        : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
                    } disabled:opacity-50`}
                  >
                    {method || 'Not Recorded'}
                  </button>
                ))}
              </div>
              {editPaymentMethod && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(editPaymentMethod === 'Cash' || editPaymentMethod === 'Both') && (
                    <label className="block text-xs text-neutral-400">
                      Cash amount
                      <input type="number" min="0" step="0.01" inputMode="decimal" value={editCashAmount} disabled={saving} onChange={(e) => setEditCashAmount(e.target.value)} className={`mt-1 ${fieldClass}`} />
                    </label>
                  )}
                  {(editPaymentMethod === 'UPI' || editPaymentMethod === 'Both') && (
                    <label className="block text-xs text-neutral-400">
                      UPI amount
                      <input type="number" min="0" step="0.01" inputMode="decimal" value={editUpiAmount} disabled={saving} onChange={(e) => setEditUpiAmount(e.target.value)} className={`mt-1 ${fieldClass}`} />
                    </label>
                  )}
                </div>
              )}
              {editPaymentMethod && (
                <p className="mt-2 text-xs text-neutral-500">
                  Received: {money(roundMoney((Number(editCashAmount) || 0) + (Number(editUpiAmount) || 0)))} / Payable: {money(roundMoney(form.TotalAmount + editingAddonsAmount))}
                </p>
              )}
            </div>

            <label className="block text-xs text-neutral-400">
              Reason for edit
              <input
                value={form.EditReason}
                onChange={(event) =>
                  setForm({ ...form, EditReason: event.target.value })
                }
                placeholder="Optional reason"
                maxLength={500}
                className={`mt-1 ${fieldClass}`}
              />
            </label>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-[max(1.25rem,env(safe-area-inset-bottom))] grid grid-cols-2 gap-2 border-t border-neutral-800 bg-neutral-900 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-6 sm:-mb-6 sm:px-6">
              <button
                type="button"
                disabled={saving}
                onClick={closeEdit}
                className="min-h-12 rounded-lg border border-neutral-700 px-4 py-2.5 text-sm font-semibold text-neutral-300 transition hover:bg-neutral-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:cursor-wait disabled:opacity-60"
              >
                {saving ? (
                  <>
                    <Spinner />
                    Saving…
                  </>
                ) : (
                  'Save new version'
                )}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        title={`Billing history · Session #${historyTarget?.SessionID ?? ''}`}
        description="Every billing revision for this session, newest first."
        isOpen={Boolean(historyTarget)}
        onChange={(open) => {
          if (!open) closeHistory();
        }}
      >
        {historyLoading ? (
          <div className="flex items-center justify-center gap-3 py-8 text-sm text-neutral-400">
            <Spinner className="h-5 w-5" />
            Loading history…
          </div>
        ) : historyError ? (
          <p
            role="alert"
            className="rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm text-red-300"
          >
            {historyError}
          </p>
        ) : history.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-500">
            No billing history found for this session.
          </p>
        ) : (
          <div className="space-y-3">
            <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-white">Session timeline</p>
                <span className="rounded-full border border-neutral-700 bg-neutral-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-300">
                  Completed
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg bg-black/30 p-2.5 text-xs sm:grid-cols-2">
                <MetaPair
                  label="Session start"
                  value={formatDateTime12Hour(
                    historySession?.SessionStartTime ?? historyTarget?.StartTime,
                    true,
                  )}
                />
                <MetaPair
                  label="Completed"
                  value={formatDateTime12Hour(
                    historySession?.SessionEndTime ?? historyTarget?.EndTime,
                    true,
                  )}
                />
                <MetaPair
                  label="Actual playing duration"
                  value={formatDurationSeconds(historyActualPlayingSeconds)}
                />
                <MetaPair
                  label="Total paused duration"
                  value={formatDurationSeconds(historyTotalPausedSeconds)}
                />
                <MetaPair
                  label="Booked duration"
                  value={`${historyBookedMinutes} min`}
                />
                <MetaPair
                  label="Players"
                  value={String(
                    historyTarget?.PlayersNumber ?? historySession?.PlayersNumber ?? 0,
                  )}
                />
              </div>

              <div className="mt-3 border-t border-neutral-800 pt-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  Pause / resume timeline
                </p>
                {pauseHistoryEntries.length === 0 ? (
                  <p className="mt-1.5 text-xs text-neutral-500">
                    No pause or resume events recorded for this session.
                  </p>
                ) : (
                  <ol className="mt-2 space-y-2">
                    {pauseHistoryEntries.map((event) => (
                      <li
                        key={`${event.PauseID}-${event.EventType}-${event.EventTime}`}
                        className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-black/30 px-2.5 py-2 text-xs"
                      >
                        <span
                          className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${pauseEventTone(event.EventType)}`}
                        >
                          {event.EventType}
                        </span>
                        <span className="font-medium text-neutral-200">
                          {formatDateTime12Hour(event.EventTime, true)}
                        </span>
                        {event.Reason && (
                          <span className="text-neutral-400">· {event.Reason}</span>
                        )}
                        {event.EventType === 'Paused' && event.RemainingSeconds != null && (
                          <span className="w-full text-[11px] text-amber-300/80 sm:w-auto">
                            · {formatDurationSeconds(Number(event.RemainingSeconds))} remaining
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>

            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Billing versions
            </p>

            <div className="space-y-2">
            {history.map((entry) => (
              <article
                key={entry.BillingID}
                className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="font-semibold text-white">
                    Billing #{entry.BillingID}
                  </span>
                  <span
                    className={`shrink-0 text-xs font-semibold ${
                      entry.IsDeleted ? 'text-red-400' : 'text-emerald-400'
                    }`}
                  >
                    {entry.IsDeleted ? 'Superseded / deleted' : 'Current'}
                  </span>
                </div>
                <p className="mt-2 text-sm text-neutral-300">
                  {money(
                    Math.round(
                      (Number(entry.TotalAmount || 0) +
                        Number(entry.AddonsAmount || 0) +
                        Number.EPSILON) *
                        100,
                    ) / 100,
                  )}{' '}
                  total
                  {Number(entry.AddonsAmount || 0) > 0
                    ? ` (${money(entry.TotalAmount)} PlayStation + ${money(Number(entry.AddonsAmount || 0))} add-ons)`
                    : ''}{' '}
                  · {entry.PlayersNumber}{' '}
                  {entry.PlayersNumber === 1 ? 'player' : 'players'} ·{' '}
                  {entry.DurationMinutes} min
                </p>
                <p className="mt-1 text-xs text-neutral-400">
                  Payment: {paymentLabel(entry.PaymentMethod)}
                  {entry.PaymentMethod === 'Both'
                    ? ` (Cash ${money(Number(entry.CashAmount || 0))} · UPI ${money(Number(entry.UpiAmount || 0))})`
                    : entry.PaymentMethod === 'Cash'
                      ? ` (${money(Number(entry.CashAmount || 0))})`
                      : entry.PaymentMethod === 'UPI'
                        ? ` (${money(Number(entry.UpiAmount || 0))})`
                        : ''}
                </p>
                {entry.Addons && entry.Addons.length > 0 && (
                  <p className="mt-1 break-words text-xs text-neutral-400">
                    {entry.Addons.map((addon) => {
                      const quantity = Number(addon.Quantity || 1);
                      return `${addon.AddonName}${quantity > 1 ? ` × ${quantity}` : ''}`;
                    }).join(' · ')}
                  </p>
                )}
                <p className="mt-1 text-xs text-neutral-500">
                  {formatDateTime12Hour(entry.CreatedAt)}
                  {entry.ReplacesBillingID
                    ? ` · Replaces billing #${entry.ReplacesBillingID}`
                    : ''}
                  {entry.EditReason ? ` · ${entry.EditReason}` : ''}
                </p>
              </article>
            ))}
            </div>
          </div>
        )}
      </Modal>
    </main>
  );
}

const MetaPair: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="min-w-0">
    <p className="truncate text-neutral-500">{label}</p>
    <p className="mt-0.5 truncate font-medium text-neutral-200">{value}</p>
  </div>
);
