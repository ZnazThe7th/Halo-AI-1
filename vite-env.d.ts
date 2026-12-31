/// <reference types="vite/client" />

/** Everything here is public: Vite writes these values into files anyone can read. Never add a secret. */
interface ImportMetaEnv {
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_EMAIL_API_URL?: string;
}
