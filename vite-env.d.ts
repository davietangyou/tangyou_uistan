/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_SHELL?: string;
  readonly VITE_APP_VERSION?: string;
  /** iOS Google OAuth Client ID (public). Required for native Google Sign-In on iOS. */
  readonly VITE_GOOGLE_IOS_CLIENT_ID?: string;
  /** Web Google OAuth Client ID (public). Optional iOSServerClientId for native Google. */
  readonly VITE_GOOGLE_WEB_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
