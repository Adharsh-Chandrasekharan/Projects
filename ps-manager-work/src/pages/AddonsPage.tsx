import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FiEdit2, FiGift, FiPlus, FiTrash2, FiX } from 'react-icons/fi';
import Header from '../components/Header';
import Spinner from '../components/Spinner';
import { currency } from '../functions/rates';
import { useAddons } from '../hooks/useAddons';
import { Addon } from '../types';

const inputClass =
  'min-h-12 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2.5 text-base text-white outline-none focus:border-sky-500 sm:text-sm';

const AddonsPage = () => {
  const { addons, hasLoaded, loading, getAddons, addAddon, updateAddon, deleteAddon } = useAddons();

  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const savingRef = useRef(false);

  const [deletingId, setDeletingId] = useState<number | null>(null);
  const deletingRef = useRef(false);
  const [loadError, setLoadError] = useState('');

  const initialFetchAttempted = useRef(false);

  const reloadAddons = useCallback(async () => {
    const result = await getAddons();
    if (!result.success) {
      const message = result.message || 'Could not load add-ons.';
      setLoadError(message);
      toast.error(message);
    } else {
      setLoadError('');
    }
  }, [getAddons]);

  useEffect(() => {
    if (!hasLoaded && !initialFetchAttempted.current) {
      initialFetchAttempted.current = true;
      void reloadAddons();
    }
  }, [hasLoaded, reloadAddons]);

  useEffect(() => {
    const refreshAddons = () => {
      void reloadAddons();
    };
    window.addEventListener('app:refresh-addons', refreshAddons);
    return () => window.removeEventListener('app:refresh-addons', refreshAddons);
  }, [reloadAddons]);

  const parseAmount = (value: string): number | null => {
    if (value.trim() === '') return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.round((parsed + Number.EPSILON) * 100) / 100;
  };

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creatingRef.current) return;

    const trimmedName = name.trim();
    const parsedAmount = parseAmount(amount);

    if (!trimmedName) {
      toast.error('Enter an add-on name.');
      return;
    }
    if (parsedAmount === null) {
      toast.error('Enter a valid amount of zero or more.');
      return;
    }

    creatingRef.current = true;
    setCreating(true);

    try {
      const result = await addAddon({ AddonName: trimmedName, Amount: parsedAmount });
      if (!result.success) {
        toast.error(result.message || 'Could not add add-on.');
        return;
      }
      toast.success(`Add-on "${trimmedName}" added.`);
      setName('');
      setAmount('');
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const startEdit = (addon: Addon) => {
    setEditingId(addon.AddonID);
    setEditName(addon.AddonName);
    setEditAmount(String(Number(addon.Amount || 0)));
  };

  const cancelEdit = () => {
    if (savingRef.current) return;
    setEditingId(null);
    setEditName('');
    setEditAmount('');
  };

  const saveEdit = async (addon: Addon) => {
    if (savingRef.current) return;

    const trimmedName = editName.trim();
    const parsedAmount = parseAmount(editAmount);

    if (!trimmedName) {
      toast.error('Enter an add-on name.');
      return;
    }
    if (parsedAmount === null) {
      toast.error('Enter a valid amount of zero or more.');
      return;
    }

    savingRef.current = true;
    setSavingEdit(true);

    try {
      const result = await updateAddon(addon.AddonID, {
        AddonName: trimmedName,
        Amount: parsedAmount,
      });
      if (!result.success) {
        toast.error(result.message || 'Could not update add-on.');
        return;
      }
      toast.success('Add-on updated. Existing sessions and bills keep their saved price.');
      setEditingId(null);
      setEditName('');
      setEditAmount('');
    } finally {
      savingRef.current = false;
      setSavingEdit(false);
    }
  };

  const handleDelete = async (addon: Addon) => {
    if (deletingRef.current) return;
    if (!window.confirm(`Delete add-on "${addon.AddonName}"? Existing sessions and billing history will be kept.`)) {
      return;
    }

    deletingRef.current = true;
    setDeletingId(addon.AddonID);

    try {
      const result = await deleteAddon(addon.AddonID);
      if (!result.success) {
        toast.error(result.message || 'Could not delete add-on.');
        return;
      }
      toast.success('Add-on deleted.');
      if (editingId === addon.AddonID) {
        setEditingId(null);
        setEditName('');
        setEditAmount('');
      }
    } finally {
      deletingRef.current = false;
      setDeletingId(null);
    }
  };

  const actionsBusy = creating || savingEdit || deletingId !== null;

  return (
    <main className="h-full min-h-0 min-w-0 flex-1 overflow-y-auto bg-black p-2 pb-6 text-white sm:p-3 sm:pr-4">
      <Header className="rounded-2xl">
        <div className="px-1 py-1 pr-12 sm:px-2 sm:py-2 md:pr-2">
          <h1 className="text-xl font-bold sm:text-2xl">Add-ons</h1>
          <p className="mt-1 text-xs text-neutral-300 sm:text-sm">
            Manage extra items that can be added to a running session.
          </p>
        </div>
      </Header>

      <div className="mx-auto mt-4 grid max-w-5xl grid-cols-1 gap-4 sm:mt-5 lg:grid-cols-[.9fr_1.1fr]">
        <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <FiPlus className="text-sky-400" size={18} />
            <h2 className="text-lg font-semibold">New add-on</h2>
          </div>
          <p className="mt-1 text-sm text-neutral-500">
            Add a name and price, for example Chips for ₹10. Add-ons are selected while a
            session is running.
          </p>

          <form onSubmit={handleCreate} className="mt-4 space-y-3">
            <div>
              <label className="mb-1.5 block text-sm text-neutral-400" htmlFor="addon-name">
                Add-on name
              </label>
              <input
                id="addon-name"
                type="text"
                maxLength={100}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className={inputClass}
                placeholder="e.g. Chips"
                disabled={creating}
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm text-neutral-400" htmlFor="addon-amount">
                Amount (₹)
              </label>
              <input
                id="addon-amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className={inputClass}
                placeholder="e.g. 10"
                disabled={creating}
                required
              />
            </div>

            <button
              type="submit"
              disabled={actionsBusy}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-sky-700 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {creating ? (
                <>
                  <Spinner />
                  Adding…
                </>
              ) : (
                <>
                  <FiPlus size={17} />
                  Add add-on
                </>
              )}
            </button>
          </form>
        </section>

        <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FiGift className="text-violet-400" size={18} />
              <h2 className="text-lg font-semibold">Available add-ons</h2>
            </div>
            <span className="rounded-full bg-neutral-900 px-2.5 py-1 text-xs font-semibold text-neutral-400">
              {addons.length}
            </span>
          </div>
          <p className="mt-1 text-sm text-neutral-500">
            Editing or deleting an add-on does not change prices already saved on active
            sessions or past bills.
          </p>

          {loading && !hasLoaded ? (
            <div className="flex items-center justify-center gap-3 py-10 text-sm text-neutral-400">
              <Spinner className="h-5 w-5" />
              Loading add-ons…
            </div>
          ) : loadError && !hasLoaded ? (
            <div className="mt-4 rounded-xl border border-amber-900/60 bg-amber-950/20 p-4 text-sm text-amber-200">
              <p className="break-words">{loadError}</p>
              <button
                type="button"
                onClick={() => void reloadAddons()}
                disabled={loading}
                className="mt-3 min-h-11 rounded-lg border border-amber-800 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-950/50 disabled:opacity-50"
              >
                {loading ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          ) : addons.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-neutral-800 p-6 text-center text-sm text-neutral-500">
              No add-ons yet. Add your first item on the left.
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              {addons.map((addon) => {
                const isEditing = editingId === addon.AddonID;
                const isDeleting = deletingId === addon.AddonID;

                return (
                  <article
                    key={addon.AddonID}
                    className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-3"
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_9rem]">
                          <div>
                            <label
                              className="mb-1 block text-xs text-neutral-400"
                              htmlFor={`edit-addon-name-${addon.AddonID}`}
                            >
                              Name
                            </label>
                            <input
                              id={`edit-addon-name-${addon.AddonID}`}
                              type="text"
                              maxLength={100}
                              value={editName}
                              onChange={(event) => setEditName(event.target.value)}
                              className={inputClass}
                              disabled={savingEdit}
                            />
                          </div>
                          <div>
                            <label
                              className="mb-1 block text-xs text-neutral-400"
                              htmlFor={`edit-addon-amount-${addon.AddonID}`}
                            >
                              Amount (₹)
                            </label>
                            <input
                              id={`edit-addon-amount-${addon.AddonID}`}
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              value={editAmount}
                              onChange={(event) => setEditAmount(event.target.value)}
                              className={inputClass}
                              disabled={savingEdit}
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={cancelEdit}
                            disabled={savingEdit}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-neutral-700 px-3 py-2 text-sm font-semibold text-neutral-300 transition hover:bg-neutral-800 disabled:opacity-50"
                          >
                            <FiX size={15} />
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void saveEdit(addon)}
                            disabled={savingEdit || deletingId !== null}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white transition hover:bg-sky-600 disabled:cursor-wait disabled:opacity-50"
                          >
                            {savingEdit ? (
                              <>
                                <Spinner />
                                Saving…
                              </>
                            ) : (
                              'Save'
                            )}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">{addon.AddonName}</p>
                          <p className="mt-0.5 text-sm font-semibold text-emerald-400">
                            {currency(addon.Amount)}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            onClick={() => startEdit(addon)}
                            disabled={actionsBusy || isEditing}
                            aria-label={`Edit ${addon.AddonName}`}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-neutral-700 text-neutral-200 transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <FiEdit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(addon)}
                            disabled={actionsBusy}
                            aria-label={`Delete ${addon.AddonName}`}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-red-900 text-red-300 transition hover:bg-red-950 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isDeleting ? <Spinner className="h-4 w-4" /> : <FiTrash2 size={16} />}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
};

export default AddonsPage;
