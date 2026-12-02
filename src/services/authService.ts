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
      return 'Sign-in was cancelled because the Google window was closed. Click the button again to continue.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This app domain has not been added to Authorized Domains in the Firebase Console.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled in the Firebase Authentication Console.';
    case 'auth/network-request-failed':
      return 'Network connection failed. Check your internet connection and try again.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Failed to sign in with Google. Please try again.';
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
