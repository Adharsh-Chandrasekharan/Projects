/// <reference types="vite/client" />
/* eslint-disable @typescript-eslint/no-explicit-any -- The Electron/browser IPC bridge returns dynamically shaped payloads per channel. */

export {};

declare global {
  interface Window {
    ipcRenderer: {
      invoke: (channel: string, ...args: unknown[]) => Promise<any>;
      on?: (channel: string, listener: (...args: any[]) => void) => () => void;
    };
  }
}

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}
