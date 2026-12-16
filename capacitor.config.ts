import type { CapacitorConfig } from '@capacitor/cli';

// Android app only. The website and the Hostinger build do not use this file.
const config: CapacitorConfig = {
  appId: 'com.mediumminds.brittianbite',
  appName: 'Brittian Bite POS',
  // Built by `npm run build:android` (never by the normal web build).
  webDir: 'dist/android',
  android: {
    // App pages are served from https://localhost (this origin is allowed by the server's CORS list).
    // The API is called on https://pos.mediumminds.com with the login token in the Authorization header.
    allowMixedContent: false,
  },
  plugins: {
    SystemBars: { insetsHandling: 'native' },
  },
};

export default config;
