import { useEffect, useRef, useState } from 'react';
import { AiOutlinePlus } from 'react-icons/ai';
import { usePlaystations } from '../hooks/usePlaystations';
import Card from './Card';
import Spinner from './Spinner';

interface ContentProps {
  onAdd?: () => void;
}

const Content: React.FC<ContentProps> = ({ onAdd }) => {
  const { playstations, hasLoaded, getAllPlaystations } = usePlaystations();
  const [databaseError, setDatabaseError] = useState('');
  const [loading, setLoading] = useState(!hasLoaded);
  const initialFetchAttempted = useRef(false);

  useEffect(() => {
    if (hasLoaded || initialFetchAttempted.current) return;

    initialFetchAttempted.current = true;
    setLoading(true);

    void getAllPlaystations().then((result) => {
      setDatabaseError(
        result.success
          ? ''
          : result.message || 'Could not connect to the API or Supabase PostgreSQL.',
      );
      setLoading(false);
    });
  }, [hasLoaded, getAllPlaystations]);

  if (loading && playstations.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-2xl border border-neutral-800 bg-neutral-950/50 p-8 text-center">
        <div className="flex items-center gap-3 text-sm text-neutral-400">
          <Spinner className="h-5 w-5" />
          Loading consoles…
        </div>
      </div>
    );
  }

  if (databaseError && playstations.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-2xl border border-amber-900/60 bg-amber-950/20 p-5 text-center sm:p-8">
        <div className="max-w-xl">
          <p className="text-lg font-semibold text-amber-200">
            Database connection required
          </p>
          <p className="mt-2 break-words text-sm text-neutral-400">{databaseError}</p>
          <p className="mt-3 text-xs text-neutral-500">
            Check that the Express API is deployed and that SUPABASE_URL and
            SUPABASE_SECRET_KEY are configured on the API host. For the Vercel website,
            leave VITE_API_BASE_URL unset so requests use the same domain, then refresh
            the page.
          </p>
        </div>
      </div>
    );
  }

  if (playstations.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-2xl border border-dashed border-neutral-800 bg-neutral-950/50 p-6 text-center sm:p-10">
        <div>
          <p className="text-lg font-semibold text-white">No PlayStations yet</p>
          <p className="mt-2 text-sm text-neutral-500">
            Add your first console and set its rates to start reserving sessions.
          </p>
          {onAdd && (
            <button
              type="button"
              onClick={onAdd}
              className="mt-4 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-600"
            >
              <AiOutlinePlus size={18} />
              Add console
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 content-start gap-3 overflow-y-auto pb-4 sm:gap-4 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {playstations.map((playstation) => (
        <Card key={playstation.PlayStationID} ps={playstation} />
      ))}
    </div>
  );
};

export default Content;
