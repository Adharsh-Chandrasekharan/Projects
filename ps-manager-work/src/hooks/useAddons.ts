import { useCallback, useState } from 'react';
import { IPC } from '../../common/constants';
import { Addon } from '../types';

interface ActionResult<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
}

export const useAddons = () => {
  const [addons, setAddons] = useState<Addon[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(false);

  const getAddons = useCallback(async (): Promise<ActionResult<Addon[]>> => {
    setLoading(true);
    try {
      const response = await window.ipcRenderer.invoke(IPC.GetAddons);
      if (response.code !== 1) {
        return { success: false, message: response.msg || 'Could not load add-ons.' };
      }
      const list = Array.isArray(response.msg) ? (response.msg as Addon[]) : [];
      setAddons(list);
      setHasLoaded(true);
      return { success: true, data: list };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('Could not load add-ons:', error);
      return { success: false, message };
    } finally {
      setLoading(false);
    }
  }, []);

  const addAddon = useCallback(async (input: {
    AddonName: string;
    Amount: number;
  }): Promise<ActionResult> => {
    try {
      const response = await window.ipcRenderer.invoke(IPC.AddAddon, input);
      if (response.code !== 1) return { success: false, message: response.msg || 'Could not add add-on.' };
      await getAddons();
      return { success: true, data: response.msg };
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : String(error) };
    }
  }, [getAddons]);

  const updateAddon = useCallback(async (
    AddonID: number,
    input: { AddonName: string; Amount: number },
  ): Promise<ActionResult> => {
    try {
      const response = await window.ipcRenderer.invoke(IPC.UpdateAddon, { AddonID, ...input });
      if (response.code !== 1) return { success: false, message: response.msg || 'Could not update add-on.' };
      await getAddons();
      return { success: true };
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : String(error) };
    }
  }, [getAddons]);

  const deleteAddon = useCallback(async (AddonID: number): Promise<ActionResult> => {
    try {
      const response = await window.ipcRenderer.invoke(IPC.DeleteAddon, { AddonID });
      if (response.code !== 1) return { success: false, message: response.msg || 'Could not delete add-on.' };
      await getAddons();
      return { success: true };
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : String(error) };
    }
  }, [getAddons]);

  return { addons, hasLoaded, loading, getAddons, addAddon, updateAddon, deleteAddon };
};
