import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FiLogOut } from 'react-icons/fi';
import Header from '../components/Header';
import Spinner from '../components/Spinner';
import { usePlaystations } from '../hooks/usePlaystations';
import { IPC } from '../../common/constants';

type UserRole = 'owner' | 'partner';

interface AdminProps {
  role: UserRole;
}

const inputClass =
  'min-h-12 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2.5 text-base text-white outline-none focus:border-sky-500 sm:text-sm';

const actionButtonClass =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg py-2.5 font-semibold transition disabled:cursor-wait disabled:opacity-60';

const Admin: React.FC<AdminProps> = ({ role }) => {
  const { playstations, hasLoaded, getAllPlaystations } = usePlaystations();

  const [selectedConsole, setSelectedConsole] = useState('');
  const [busyAction, setBusyAction] = useState<'delete' | 'reset' | null>(null);
  const busyRef = useRef(false);

  const [partnerUsername, setPartnerUsername] = useState('');
  const [partnerPassword, setPartnerPassword] = useState('');
  const [creatingPartner, setCreatingPartner] = useState(false);
  const creatingRef = useRef(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const changingRef = useRef(false);

  const initialFetchAttempted = useRef(false);

  useEffect(() => {
    if (!hasLoaded && !initialFetchAttempted.current) {
      initialFetchAttempted.current = true;
      void getAllPlaystations();
    }
  }, [hasLoaded, getAllPlaystations]);

  const deleteConsole = async () => {
    if (busyRef.current) return;

    if (!selectedConsole) {
      toast.error('Select a console to delete.');
      return;
    }

    const selected = playstations.find(
      (item) => item.PlayStationID === Number(selectedConsole),
    );

    if (!selected) {
      toast.error('The selected console could not be found.');
      return;
    }

    if (!selected.IsAvailable) {
      toast.error('End the active session before deleting this console.');
      return;
    }

    const confirmed = window.confirm(
      `Delete ${selected.PlayStationName}? Historical session and billing records will be retained.`,
    );

    if (!confirmed) return;

    busyRef.current = true;
    setBusyAction('delete');

    try {
      const response = await window.ipcRenderer.invoke(IPC.Delete, {
        PlayStationID: Number(selectedConsole),
      });

      if (response.code !== 1) {
        toast.error(response.msg || 'Could not delete console.');
        return;
      }

      toast.success('Console removed. Historical billing records are retained.');
      setSelectedConsole('');
      await getAllPlaystations();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not delete console.',
      );
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  };

  const resetDatabase = async () => {
    if (busyRef.current) return;

    // Extra frontend protection. The API also enforces owner permissions.
    if (role !== 'owner') {
      toast.error('Only the owner can reset all data.');
      return;
    }

    const confirmation = window.prompt(
      'This permanently deletes all consoles, pricing, add-ons, sessions and billing records. Type RESET ALL DATA to continue.',
    );

    if (confirmation !== 'RESET ALL DATA') {
      if (confirmation !== null) {
        toast.error('Confirmation text did not match.');
      }
      return;
    }

    busyRef.current = true;
    setBusyAction('reset');

    try {
      const response = await window.ipcRenderer.invoke(IPC.Reset, {
        confirmation: 'RESET ALL DATA',
      });

      if (response.code !== 1) {
        toast.error(response.msg || 'Could not reset database.');
        return;
      }

      toast.success('All PlayStation Manager records were deleted.');
      setSelectedConsole('');
      await getAllPlaystations();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not reset database.',
      );
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  };

  const signOut = async () => {
    try {
      await window.ipcRenderer.invoke(IPC.Logout);
    } finally {
      window.location.reload();
    }
  };

  const createPartner = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creatingRef.current) return;

    if (role !== 'owner') {
      toast.error('Only the owner can create partner accounts.');
      return;
    }

    const username = partnerUsername.trim();

    if (!/^[A-Za-z0-9._-]{3,50}$/.test(username)) {
      toast.error(
        'Username must be 3–50 characters using letters, numbers, dots, underscores or hyphens.',
      );
      return;
    }

    if (partnerPassword.length < 12) {
      toast.error('Password must contain at least 12 characters.');
      return;
    }

    creatingRef.current = true;
    setCreatingPartner(true);

    try {
      const response = await window.ipcRenderer.invoke(IPC.CreateUser, {
        username,
        password: partnerPassword,
      });

      if (response.code !== 1) {
        toast.error(response.msg || 'Could not create partner account.');
        return;
      }

      toast.success(`Partner account "${username}" created.`);
      setPartnerUsername('');
      setPartnerPassword('');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not create partner account.',
      );
    } finally {
      creatingRef.current = false;
      setCreatingPartner(false);
    }
  };

  const changePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (changingRef.current) return;

    if (!currentPassword) {
      toast.error('Enter your current password.');
      return;
    }

    if (newPassword.length < 12) {
      toast.error('New password must contain at least 12 characters.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }

    changingRef.current = true;
    setChangingPassword(true);

    try {
      const response = await window.ipcRenderer.invoke(IPC.ChangePassword, {
        currentPassword,
        newPassword,
      });

      if (response.code !== 1) {
        toast.error(response.msg || 'Could not change password.');
        return;
      }

      toast.success('Password updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Could not change password.',
      );
    } finally {
      changingRef.current = false;
      setChangingPassword(false);
    }
  };

  return (
    <main className="h-full min-h-0 min-w-0 flex-1 overflow-y-auto bg-black p-2 pb-6 text-white sm:p-3 sm:pr-4">
      <Header className="rounded-2xl">
        <div className="px-1 py-1 pr-12 sm:px-2 sm:py-2 md:pr-2">
          <h1 className="text-xl font-bold sm:text-2xl">Admin settings</h1>
          <p className="mt-1 text-xs text-neutral-300 sm:text-sm">
            Manage console inventory and account settings.
          </p>
        </div>
      </Header>

      <div className="mx-auto mt-4 grid max-w-5xl grid-cols-1 gap-4 sm:mt-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Delete a console</h2>
          <p className="mt-1 text-sm text-neutral-500">
            Only available consoles can be removed. Historical session and billing
            records remain in Supabase PostgreSQL.
          </p>

          <label
            className="mb-1.5 mt-5 block text-sm text-neutral-400"
            htmlFor="delete-console"
          >
            Console
          </label>
          <select
            id="delete-console"
            className={inputClass}
            value={selectedConsole}
            onChange={(event) => setSelectedConsole(event.target.value)}
          >
            <option value="">Select console</option>
            {playstations.map((ps) => (
              <option key={ps.PlayStationID} value={ps.PlayStationID}>
                {ps.PlayStationName} ({ps.PlayStationType})
                {!ps.IsAvailable ? ' — In session' : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void deleteConsole()}
            disabled={busyAction !== null}
            className={`mt-4 ${actionButtonClass} bg-rose-700 hover:bg-rose-600`}
          >
            {busyAction === 'delete' ? (
              <>
                <Spinner />
                Deleting console…
              </>
            ) : (
              'Delete console'
            )}
          </button>
        </section>

        <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Account information</h2>
          <p className="mt-2 text-sm leading-6 text-neutral-400">
            User accounts are managed securely by the GRINDxGAMING API and stored
            in Supabase PostgreSQL. Passwords are stored as secure hashes rather
            than plain text.
          </p>

          <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-900 p-3">
            <p className="text-xs text-neutral-500">Current account role</p>
            <p className="mt-1 text-sm font-semibold capitalize text-white">
              {role}
            </p>
          </div>

          <p className="mt-4 rounded-lg border border-neutral-800 bg-neutral-900 p-3 text-xs text-neutral-500">
            Your authentication token expires after 8 hours. Sign in again when
            your session expires.
          </p>

          <button
            type="button"
            onClick={() => void signOut()}
            className={`mt-4 ${actionButtonClass} border border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-red-800 hover:bg-red-950/40 hover:text-white`}
          >
            <FiLogOut size={18} />
            Sign out
          </button>
        </section>

        <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Change your password</h2>
          <p className="mt-1 text-sm text-neutral-500">
            Enter your current password and choose a new one of at least 12
            characters.
          </p>

          <form onSubmit={changePassword} className="mt-4 space-y-3">
            <div>
              <label
                className="mb-1.5 block text-sm text-neutral-400"
                htmlFor="current-password"
              >
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                className={inputClass}
                required
              />
            </div>

            <div>
              <label
                className="mb-1.5 block text-sm text-neutral-400"
                htmlFor="new-password"
              >
                New password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className={inputClass}
                required
              />
            </div>

            <div>
              <label
                className="mb-1.5 block text-sm text-neutral-400"
                htmlFor="confirm-new-password"
              >
                Confirm new password
              </label>
              <input
                id="confirm-new-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={confirmNewPassword}
                onChange={(event) => setConfirmNewPassword(event.target.value)}
                className={inputClass}
                required
              />
            </div>

            <button
              type="submit"
              disabled={changingPassword}
              className={`${actionButtonClass} bg-sky-700 hover:bg-sky-600`}
            >
              {changingPassword ? (
                <>
                  <Spinner />
                  Updating password…
                </>
              ) : (
                'Update password'
              )}
            </button>
          </form>
        </section>

        {role === 'owner' && (
          <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 sm:p-5">
            <h2 className="text-lg font-semibold">Create partner account</h2>
            <p className="mt-1 text-sm text-neutral-500">
              Partners can manage consoles, sessions and the ledger, but cannot
              reset data or create accounts.
            </p>

            <form onSubmit={createPartner} className="mt-4 space-y-3">
              <div>
                <label
                  className="mb-1.5 block text-sm text-neutral-400"
                  htmlFor="partner-username"
                >
                  Username
                </label>
                <input
                  id="partner-username"
                  type="text"
                  autoComplete="off"
                  pattern="[A-Za-z0-9._-]{3,50}"
                  value={partnerUsername}
                  onChange={(event) => setPartnerUsername(event.target.value)}
                  className={inputClass}
                  placeholder="e.g. counter.staff"
                  required
                />
              </div>

              <div>
                <label
                  className="mb-1.5 block text-sm text-neutral-400"
                  htmlFor="partner-password"
                >
                  Password
                </label>
                <input
                  id="partner-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  value={partnerPassword}
                  onChange={(event) => setPartnerPassword(event.target.value)}
                  className={inputClass}
                  placeholder="At least 12 characters"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={creatingPartner}
                className={`${actionButtonClass} bg-emerald-700 hover:bg-emerald-600`}
              >
                {creatingPartner ? (
                  <>
                    <Spinner />
                    Creating partner…
                  </>
                ) : (
                  'Create partner account'
                )}
              </button>
            </form>
          </section>
        )}

        {role === 'owner' && (
          <section className="rounded-2xl border border-rose-950 bg-rose-950/10 p-4 sm:p-5 lg:col-span-2">
            <h2 className="text-lg font-semibold text-rose-300">Reset all data</h2>
            <p className="mt-1 text-sm text-neutral-500">
              This permanently clears consoles, pricing, add-ons, active sessions and
              billing history from PlayStationManager.
            </p>

            <button
              type="button"
              onClick={() => void resetDatabase()}
              disabled={busyAction !== null}
              className={`mt-4 ${actionButtonClass} bg-rose-800 hover:bg-rose-700 sm:w-auto sm:px-6`}
            >
              {busyAction === 'reset' ? (
                <>
                  <Spinner />
                  Resetting all data…
                </>
              ) : (
                'Reset database'
              )}
            </button>
          </section>
        )}
      </div>
    </main>
  );
};

export default Admin;
