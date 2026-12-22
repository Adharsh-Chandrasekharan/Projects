import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.grindxgaming.psmanager',
  appName: 'PS Manager',
  webDir: 'dist',
  server: {
    url: 'https://ps-manager-work.vercel.app',
    cleartext: false,
  },
};

export default config;