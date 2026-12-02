import { useEffect } from 'react';
import { AlertCircle, ArrowRight, CloudOff, LogOut, User, X } from 'lucide-react';
import type { AuthUser } from '../services/authService';

export interface AuthModalProps {
  readonly isOpen: boolean;
  readonly isFirebaseConfigured: boolean;
  readonly firebaseConfigError: string | null;
  readonly missingEnvKeys: readonly string[];
  readonly user: AuthUser | null;
  readonly authBusy: boolean;
  readonly authError: string | null;
  readonly onClose: () => void;
  readonly onSignInWithGoogle: () => Promise<void>;
  readonly onSignOut: () => Promise<void>;
  readonly onProceedToSlots: () => void;
  readonly onClearError: () => void;
}

export function AuthModal({
  isOpen,
  isFirebaseConfigured,
  firebaseConfigError,
  missingEnvKeys,
  user,
  authBusy,
  authError,
  onClose,
  onSignInWithGoogle,
  onSignOut,
  onProceedToSlots,
  onClearError,
}: AuthModalProps) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const displayName = user?.displayName ?? user?.email ?? 'Google Account';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-semibold tracking-tight text-zinc-900">
              {user ? 'Google Account Connected' : 'Sign In to Continue'}
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              {user
                ? 'Active session is used to save and load your 3 personal Save Slots.'
                : 'Use your Google account (Gmail) to safely sync your 70-race progress to the cloud.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication dialog"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-500 transition-all duration-150 ease-out hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!isFirebaseConfigured ? (
          <div className="mt-5 space-y-3 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] p-4">
            <div className="flex items-start gap-2.5 text-sm text-zinc-800">
              <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{firebaseConfigError}</span>
            </div>
            <ul className="grid grid-cols-1 gap-1.5 font-mono text-xs text-zinc-700">
              {missingEnvKeys.map((key) => (
                <li key={key} className="rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5">
                  {key}
                </li>
              ))}
            </ul>
          </div>
        ) : user ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] p-4">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-full border border-zinc-200 object-cover"
                />
              ) : (
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-100 text-red-700">
                  <User className="h-5 w-5" aria-hidden="true" />
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-zinc-900">{displayName}</p>
                {user.email && <p className="truncate text-xs text-zinc-600">{user.email}</p>}
                <p className="truncate font-mono text-[11px] text-zinc-500">UID: {user.uid}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onProceedToSlots}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98]"
              >
                <span>Select Save Slot</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void onSignOut()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-medium text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-50"
              >
                <LogOut className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                <span>Logout</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {authError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={authBusy}
              onClick={() => {
                onClearError();
                void onSignInWithGoogle();
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
            >
              <span>{authBusy ? 'Connecting to Google...' : 'Sign in with Google (Gmail)'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
