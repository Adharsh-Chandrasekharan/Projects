
import {
  contextBridge,
  ipcRenderer,
  IpcRendererEvent,
} from 'electron';

import { IPC } from '../common/constants';

const allowedInvokeChannels = new Set<string>(
  [
    IPC.AuthStatus,
    IPC.Login,
    IPC.Logout,
    IPC.VerifyPassword,
    IPC.CreateUser,
    IPC.ChangePassword,
    IPC.getAllPlaystations,
    IPC.createPlaystation,
    IPC.getSession,
    IPC.Reserve,
    IPC.Pause,
    IPC.Resume,
    IPC.End,
    IPC.AddPlayers,
    IPC.ExtendTime,
    IPC.ModifySession,
    IPC.AddSessionAddon,
    IPC.RemoveSessionAddon,
    IPC.GetAddons,
    IPC.AddAddon,
    IPC.UpdateAddon,
    IPC.DeleteAddon,
    IPC.UpdateRates,
    IPC.Delete,
    IPC.GetLedger,
    IPC.GetBillingHistory,
    IPC.EditBilling,
    IPC.DeleteBilling,
    IPC.GetPaymentStats,
    IPC.Reset,
  ]
);

contextBridge.exposeInMainWorld('ipcRenderer', {
  invoke: (channel: string, ...args: unknown[]) => {
    if (!allowedInvokeChannels.has(channel)) {
      return Promise.reject(
        new Error(`IPC channel not allowed: ${channel}`)
      );
    }

    return ipcRenderer.invoke(channel, ...args);
  },

  on: (
    channel: string,
    listener: (...args: unknown[]) => void
  ) => {
    if (channel !== IPC.AuthExpired) {
      throw new Error(`IPC event not allowed: ${channel}`);
    }

    const wrapped = (
      _event: IpcRendererEvent,
      ...args: unknown[]
    ) => listener(...args);

    ipcRenderer.on(channel, wrapped);

    return () => {
      ipcRenderer.removeListener(channel, wrapped);
    };
  },
});
