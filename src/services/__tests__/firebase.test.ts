import { describe, expect, it } from 'vitest';
import {
  buildMissingFirebaseEnvMessage,
  parseFirebaseEnv,
  REQUIRED_FIREBASE_ENV_KEYS,
} from '../firebase';

describe('firebase env configuration parser', () => {
  it('returns missingKeys and a clear fail-fast message when env variables are absent', () => {
    const result = parseFirebaseEnv({
      VITE_FIREBASE_API_KEY: 'key-123',
      VITE_FIREBASE_AUTH_DOMAIN: '   ',
    });

    expect(result.configured).toBe(false);
    if (!result.configured) {
      expect(result.missingKeys).toHaveLength(REQUIRED_FIREBASE_ENV_KEYS.length - 1);
      expect(result.missingKeys).toContain('VITE_FIREBASE_AUTH_DOMAIN');
      expect(result.missingKeys).toContain('VITE_FIREBASE_PROJECT_ID');
      const message = buildMissingFirebaseEnvMessage(result.missingKeys);
      expect(message).toContain('.env.local');
      expect(message).toContain('VITE_FIREBASE_PROJECT_ID');
    }
  });

  it('parses complete Firebase env vars and optional fields cleanly', () => {
    const result = parseFirebaseEnv({
      VITE_FIREBASE_API_KEY: 'AIzaTestKey',
      VITE_FIREBASE_AUTH_DOMAIN: 'marble-race.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'marble-race',
      VITE_FIREBASE_STORAGE_BUCKET: 'marble-race.firebasestorage.app',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '1234567890',
      VITE_FIREBASE_APP_ID: '1:1234567890:web:abc123',
      VITE_FIREBASE_MEASUREMENT_ID: 'G-TEST1234',
      VITE_FIREBASE_USE_EMULATORS: 'true',
    });

    expect(result).toEqual({
      configured: true,
      config: {
        apiKey: 'AIzaTestKey',
        authDomain: 'marble-race.firebaseapp.com',
        projectId: 'marble-race',
        storageBucket: 'marble-race.firebasestorage.app',
        messagingSenderId: '1234567890',
        appId: '1:1234567890:web:abc123',
        measurementId: 'G-TEST1234',
      },
      useEmulators: true,
    });
  });
});
