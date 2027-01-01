import { useEffect, useState } from 'react';
import { AiOutlinePlus } from 'react-icons/ai';
import Header from '../components/Header';
import Content from '../components/PageContent';
import Modal from '../components/Modal/Modal';
import AddModal from '../components/Modal/AddModal';
import { usePlaystations } from '../hooks/usePlaystations';
import { IPC, lables } from '../../common/constants';
import imagePath from '../assets/logo.png';

const dateOnly = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const money = (value: number) => `₹${Number(value || 0).toFixed(2)}`;

const MainPage = () => {
  const { playstations } = usePlaystations();
  const [addOpen, setAddOpen] = useState(false);
  const [paymentStats, setPaymentStats] = useState({ CashCollected: 0, UpiCollected: 0, TotalCollected: 0 });

  const availableCount = playstations.filter((item) => item.IsAvailable).length;
  const busyCount = playstations.length - availableCount;

  useEffect(() => {
    let mounted = true;
    const loadStats = async () => {
      const today = dateOnly(new Date());
      try {
        const result = await window.ipcRenderer.invoke(IPC.GetPaymentStats, { from: today, to: today });
        if (!mounted) return;
        if (result?.code === 1 && result.msg) {
          setPaymentStats({
            CashCollected: Number(result.msg.CashCollected || 0),
            UpiCollected: Number(result.msg.UpiCollected || 0),
            TotalCollected: Number(result.msg.TotalCollected || 0),
          });
        }
      } catch {
        // Stats are optional; dashboard should still work.
      }
    };
    void loadStats();
    window.addEventListener('app:refresh-ledger', loadStats);
    return () => {
      mounted = false;
      window.removeEventListener('app:refresh-ledger', loadStats);
    };
  }, [playstations]);

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden bg-black p-2 sm:gap-4 sm:p-3 sm:pr-4">
      <Header className="rounded-2xl">
        <div className="flex items-center gap-3 pr-12 sm:gap-4 md:pr-0">
          <img
            className="h-10 w-10 shrink-0 rounded-xl object-cover sm:h-14 sm:w-14"
            src={imagePath}
            alt="PlayStation Manager logo"
          />
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-white sm:text-lg">
              PlayStation Manager
            </p>
            <p className="text-[11px] text-neutral-200 sm:text-sm">
              Console availability and live session control
            </p>
          </div>
        </div>
      </Header>

      <div className="grid grid-cols-3 gap-2">
        <SummaryStat label="Consoles" value={String(playstations.length)} />
        <SummaryStat label="Available" value={String(availableCount)} tone="emerald" />
        <SummaryStat label="In session" value={String(busyCount)} tone="rose" />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <SummaryStat label="Cash today" value={money(paymentStats.CashCollected)} tone="emerald" />
        <SummaryStat label="UPI today" value={money(paymentStats.UpiCollected)} />
        <SummaryStat label="Total today" value={money(paymentStats.TotalCollected)} tone="violet" />
      </div>

      <div className="flex items-end justify-between gap-3 px-1">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-white sm:text-2xl">
            {lables.AllPlayStations}
          </h1>
          <p className="mt-0.5 hidden text-xs text-neutral-500 sm:block sm:text-sm">
            Select any console to reserve or manage its session.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-600 md:hidden"
        >
          <AiOutlinePlus size={16} />
          Add console
        </button>
      </div>

      <Content onAdd={() => setAddOpen(true)} />

      <Modal
        title="Add a PlayStation"
        description="Name the console and set its rates for each player count."
        isOpen={addOpen}
        onChange={setAddOpen}
      >
        <AddModal closeModal={() => setAddOpen(false)} />
      </Modal>
    </main>
  );
};

const SummaryStat: React.FC<{
  label: string;
  value: string;
  tone?: 'emerald' | 'rose' | 'violet';
}> = ({ label, value, tone }) => (
  <div className="rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2">
    <p className="truncate text-[10px] font-medium uppercase tracking-wide text-neutral-500 sm:text-xs">
      {label}
    </p>
    <p
      className={`mt-0.5 truncate text-base font-bold sm:text-2xl ${
        tone === 'emerald'
          ? 'text-emerald-300'
          : tone === 'rose'
            ? 'text-rose-300'
            : tone === 'violet'
              ? 'text-violet-300'
              : 'text-white'
      }`}
    >
      {value}
    </p>
  </div>
);

export default MainPage;
