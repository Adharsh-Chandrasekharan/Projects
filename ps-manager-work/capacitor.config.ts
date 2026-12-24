import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.grindxgaming.psmanager',
  appName: 'GRINDxGAMING Manager',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
};

export default config;
