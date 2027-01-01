import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import Button from '../Button';
import PasswordInput from '../PasswordInput';
import RateEditor from '../RateEditor';
import Spinner from '../Spinner';
import { PlaystationType } from '../../types';
import { usePlaystations } from '../../hooks/usePlaystations';
import { confirmPassword } from '../../functions/confirmByPass';
import { DEFAULT_RATES } from '../../functions/rates';
import { getConsoleImage } from '../../functions/consoleImages';

interface AddModalProps {
  closeModal: () => void;
}

const fieldClass =
  'min-h-12 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2.5 text-base text-white outline-none focus:border-sky-500 sm:text-sm';

const AddModal: React.FC<AddModalProps> = ({ closeModal }) => {
  const [name, setName] = useState('');
  const [selectedType, setSelectedType] = useState<PlaystationType>('PS5');
  const [rates, setRates] = useState(DEFAULT_RATES.PS5);
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const { createPlaystation } = usePlaystations();

  useEffect(
    () => setRates(DEFAULT_RATES[selectedType].map((rate) => ({ ...rate }))),
    [selectedType],
  );

  const handleCreate = async () => {
    if (savingRef.current) return;

    if (!name.trim()) {
      toast.error('Enter a name for this console.');
      return;
    }

    savingRef.current = true;
    setSaving(true);

    try {
      if (!(await confirmPassword(password))) {
        toast.error('Invalid account password.');
        return;
      }

      const result = await createPlaystation({
        PlayStationName: name.trim(),
        PlayStationType: selectedType,
        rates,
      });

      if (!result.success) {
        toast.error(result.message || 'Could not add console.');
        return;
      }

      toast.success(`${name.trim()} added successfully.`);
      closeModal();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 text-white">
      <div>
        <label className="mb-1.5 block text-sm text-neutral-300" htmlFor="add-console-name">
          Console name
        </label>
        <input
          id="add-console-name"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Example: PS5 - TV 1"
          maxLength={100}
          className={fieldClass}
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm text-neutral-300" htmlFor="add-console-type">
          PlayStation type
        </label>
        <select
          id="add-console-type"
          value={selectedType}
          onChange={(event) => setSelectedType(event.target.value as PlaystationType)}
          className={fieldClass}
        >
          <option value="PS3">PlayStation 3</option>
          <option value="PS4">PlayStation 4</option>
          <option value="PS5">PlayStation 5</option>
        </select>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
        <img
          src={getConsoleImage(selectedType)}
          alt={`${selectedType} console`}
          className="h-32 w-full object-cover sm:h-36"
        />
        <span className="absolute bottom-2 right-2 rounded-md bg-black/60 px-2 py-1 text-[11px] font-bold tracking-wider text-white backdrop-blur">
          {selectedType}
        </span>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <label className="text-sm font-medium text-neutral-200">Pricing setup</label>
          <span className="text-xs text-neutral-500">₹ INR · group total</span>
        </div>
        <RateEditor rates={rates} onChange={setRates} />
      </div>

      <div>
        <label
          className="mb-1.5 block text-sm text-neutral-300"
          htmlFor="add-console-password"
        >
          Confirm your account password
        </label>
        <PasswordInput
          id="add-console-password"
          label="Confirm your account password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="border border-neutral-700 bg-neutral-950"
        />
      </div>

      {selectedType === 'PS3' && (
        <p className="rounded-lg bg-amber-950/40 p-3 text-xs text-amber-300">
          No PS3 price was shown in the supplied rate card. Please enter the PS3 rates
          above before saving.
        </p>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 -mb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-neutral-800 bg-neutral-900 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-4">
        <Button
          type="button"
          disabled={saving}
          onClick={() => void handleCreate()}
          className="inline-flex min-h-12 items-center justify-center gap-2 bg-gradient-to-r from-sky-700 to-fuchsia-700 disabled:opacity-60"
        >
          {saving ? (
            <>
              <Spinner />
              Adding console…
            </>
          ) : (
            'Add console'
          )}
        </Button>
      </div>
    </div>
  );
};

export default AddModal;
