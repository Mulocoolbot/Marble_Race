import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  googleProvider,
  isFirebaseConfigured,
  requireFirebaseAuth,
} from './firebase';

export interface AuthUser {
  readonly uid: string;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly photoURL: string | null;
}

function toAuthUser(firebaseUser: User): AuthUser {
  return {
    uid: firebaseUser.uid,
    displayName: firebaseUser.displayName,
    email: firebaseUser.email,
    photoURL: firebaseUser.photoURL,
  };
}

function readFirebaseErrorCode(error: unknown): string | null {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return null;
}

export function isPopupClosedError(error: unknown): boolean {
  const code = readFirebaseErrorCode(error);
  return code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
}

export function mapAuthErrorMessage(error: unknown): string {
  const code = readFirebaseErrorCode(error);
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Login dibatalkan karena jendela Google ditutup. Klik tombol lagi jika ingin masuk.';
    case 'auth/popup-blocked':
      return 'Popup login diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.';
    case 'auth/unauthorized-domain':
      return 'Domain aplikasi belum ditambahkan ke Authorized Domains di Firebase Console.';
    case 'auth/operation-not-allowed':
      return 'Login Google belum diaktifkan di Firebase Authentication Console.';
    case 'auth/network-request-failed':
      return 'Koneksi jaringan bermasalah. Periksa koneksi internet Anda lalu coba lagi.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Gagal masuk dengan akun Google. Silakan coba lagi.';
  }
}

export async function signInWithGoogle(): Promise<AuthUser> {
  const firebaseAuth = requireFirebaseAuth();
  const credential = await signInWithPopup(firebaseAuth, googleProvider);
  return toAuthUser(credential.user);
}

export async function signOutUser(): Promise<void> {
  const firebaseAuth = requireFirebaseAuth();
  await signOut(firebaseAuth);
}

export function subscribeAuthState(
  callback: (user: AuthUser | null) => void,
): () => void {
  if (!isFirebaseConfigured) {
    callback(null);
    return () => {};
  }

  const firebaseAuth = requireFirebaseAuth();
  return onAuthStateChanged(firebaseAuth, (firebaseUser) => {
    callback(firebaseUser ? toAuthUser(firebaseUser) : null);
  });
}
