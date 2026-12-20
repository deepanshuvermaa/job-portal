import type { FirebaseOptions } from 'firebase/app';
import type { Auth } from 'firebase/auth';

/**
 * Firebase web config. These values are public by design (they ship to every browser);
 * deployments override them with VITE_FIREBASE_* variables. Restrict the API key to
 * the production domains in Google Cloud (APIs & Services, Credentials).
 */
const env = import.meta.env;

export const firebaseConfig: FirebaseOptions = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyAJkQB9oT5bRAzLh3EktcqXSjgtQSGqYKk',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'local-job-portal-2369c.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'local-job-portal-2369c',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'local-job-portal-2369c.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '802779299342',
  appId: env.VITE_FIREBASE_APP_ID || '1:802779299342:web:9ffb98cc4af3bcd086465f',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || 'G-37QX25KN7P',
};

interface EmulatorEnv {
  PROD?: boolean;
  VITE_FIREBASE_AUTH_EMULATOR_HOST?: string;
}

/**
 * Auth emulator host for local end-to-end tests (CONTRACTS §6 A13), e.g. "127.0.0.1:9099".
 * Never active in a production build, whatever the env says.
 */
export function authEmulatorHost(e: EmulatorEnv): string | null {
  if (e.PROD) return null;
  const host = e.VITE_FIREBASE_AUTH_EMULATOR_HOST?.trim();
  return host ? host : null;
}

let authPromise: Promise<Auth> | null = null;

/**
 * Lazily loads the Firebase app + auth SDK (kept out of the entry chunk) and returns the
 * singleton Auth instance. A failed load (e.g. offline) is not cached, so it can be retried.
 */
export function getFirebaseAuth(): Promise<Auth> {
  if (!authPromise) {
    authPromise = Promise.all([import('firebase/app'), import('firebase/auth')])
      .then(([appSdk, authSdk]) => {
        const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(firebaseConfig);
        const auth = authSdk.getAuth(app);
        const emulator = authEmulatorHost(env);
        if (emulator && !auth.emulatorConfig) {
          authSdk.connectAuthEmulator(auth, `http://${emulator}`, { disableWarnings: true });
          auth.settings.appVerificationDisabledForTesting = true;
        }
        return auth;
      })
      .catch((err: unknown) => {
        authPromise = null;
        throw err;
      });
  }
  return authPromise;
}
