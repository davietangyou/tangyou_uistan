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
  plugins: {
    // Stage 03: WebView fetch to production uses credentials:include, but Worker CORS
    // does not send Access-Control-Allow-Credentials. Patching fetch through native HTTP
    // avoids CORS rejection without changing production CORS. Web builds ignore this.
    CapacitorHttp: {
      enabled: true,
    },
    // Stage 04: only Google + Apple; omit Facebook/Twitter/etc. to keep the iOS binary lean.
    // Stage 05: iOS left-edge swipe emits edgeGesture; nativeBootstrap closes the top sub-page via dispatchBack.
    App: {
      enableEdgeGestureHandler: true,
    },
    SocialLogin: {
      providers: {
        google: true,
        apple: true,
        facebook: false,
        twitter: false,
      },
    },
  },
};

export default config;
