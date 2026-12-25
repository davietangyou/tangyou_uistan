import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor shell for 糖友導航 (iOS first).
 * Web assets come from Vite dist/ after VITE_APP_SHELL=capacitor build.
 * Bundle ID matches App ID already registered for Sign in with Apple.
 */
const config: CapacitorConfig = {
  appId: 'hk.billincon.tangyou',
  appName: '糖友導航',
  webDir: 'dist',
  server: {
    // Keep Capacitor default origins that production CORS already allows.
    iosScheme: 'capacitor',
    androidScheme: 'https',
  },
  ios: {
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
    // Scheme/name stay on App ID hk.billincon.tangyou; no Android project in this stage.
  },
};

export default config;
