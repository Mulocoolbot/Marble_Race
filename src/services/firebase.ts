import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';

export const REQUIRED_FIREBASE_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

export type RequiredFirebaseEnvKey = (typeof REQUIRED_FIREBASE_ENV_KEYS)[number];

export interface FirebaseConfig {
  readonly apiKey: string;
  readonly authDomain: string;
  readonly projectId: string;
  readonly storageBucket: string;
  readonly messagingSenderId: string;
  readonly appId: string;
  readonly measurementId?: string;
}

export type FirebaseEnvResult =
  | {
      readonly configured: true;
      readonly config: FirebaseConfig;
      readonly useEmulators: boolean;
    }
  | {
      readonly configured: false;
      readonly missingKeys: readonly string[];
    };

function readNonEmptyEnv(value: string | boolean | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function parseFirebaseEnv(
  env: Readonly<Record<string, string | boolean | undefined>>,
): FirebaseEnvResult {
  const missingKeys: string[] = [];
  for (const key of REQUIRED_FIREBASE_ENV_KEYS) {
    if (readNonEmptyEnv(env[key]) === null) {
      missingKeys.push(key);
    }
  }

  if (missingKeys.length > 0) {
    return {
      configured: false,
      missingKeys,
    };
  }

  const measurementId = readNonEmptyEnv(env.VITE_FIREBASE_MEASUREMENT_ID);
  const useEmulatorsRaw = readNonEmptyEnv(env.VITE_FIREBASE_USE_EMULATORS);

  return {
    configured: true,
    config: {
      apiKey: readNonEmptyEnv(env.VITE_FIREBASE_API_KEY)!,
      authDomain: readNonEmptyEnv(env.VITE_FIREBASE_AUTH_DOMAIN)!,
      projectId: readNonEmptyEnv(env.VITE_FIREBASE_PROJECT_ID)!,
      storageBucket: readNonEmptyEnv(env.VITE_FIREBASE_STORAGE_BUCKET)!,
      messagingSenderId: readNonEmptyEnv(env.VITE_FIREBASE_MESSAGING_SENDER_ID)!,
      appId: readNonEmptyEnv(env.VITE_FIREBASE_APP_ID)!,
      ...(measurementId ? { measurementId } : {}),
    },
    useEmulators: useEmulatorsRaw === 'true',
  };
}

export function buildMissingFirebaseEnvMessage(missingKeys: readonly string[]): string {
  return `Konfigurasi Firebase belum lengkap di .env.local. Variabel yang belum diisi: ${missingKeys.join(', ')}.`;
}

export const firebaseEnv: FirebaseEnvResult = parseFirebaseEnv(import.meta.env);
export const isFirebaseConfigured: boolean = firebaseEnv.configured;
export const missingFirebaseEnvKeys: readonly string[] = firebaseEnv.configured
  ? []
  : firebaseEnv.missingKeys;
export const firebaseConfigError: string | null = firebaseEnv.configured
  ? null
  : buildMissingFirebaseEnvMessage(firebaseEnv.missingKeys);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

function initFirestoreSafely(firebaseApp: FirebaseApp): Firestore {
  try {
    return initializeFirestore(firebaseApp, {
      ignoreUndefinedProperties: true,
    });
  } catch {
    return getFirestore(firebaseApp);
  }
}

let initializedApp: FirebaseApp | null = null;
let initializedAuth: Auth | null = null;
let initializedDb: Firestore | null = null;

if (firebaseEnv.configured) {
  initializedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseEnv.config);
  initializedAuth = getAuth(initializedApp);
  initializedDb = initFirestoreSafely(initializedApp);

  if (firebaseEnv.useEmulators) {
    connectAuthEmulator(initializedAuth, 'http://127.0.0.1:9099', {
      disableWarnings: true,
    });
    connectFirestoreEmulator(initializedDb, '127.0.0.1', 8080);
  }
}

export const app: FirebaseApp | null = initializedApp;
export const auth: Auth | null = initializedAuth;
export const db: Firestore | null = initializedDb;

export function requireFirebaseAuth(): Auth {
  if (!auth) {
    throw new Error(
      firebaseConfigError ??
        'Firebase Auth belum diinisialisasi. Periksa environment variables VITE_FIREBASE_*.',
    );
  }
  return auth;
}

export function requireFirebaseDb(): Firestore {
  if (!db) {
    throw new Error(
      firebaseConfigError ??
        'Cloud Firestore belum diinisialisasi. Periksa environment variables VITE_FIREBASE_*.',
    );
  }
  return db;
}
