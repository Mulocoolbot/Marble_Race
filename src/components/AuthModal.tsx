import { useEffect } from 'react';
import { AlertCircle, ArrowRight, CloudOff, LogOut, User, X } from 'lucide-react';
import type { AuthUser } from '../services/authService';
import { MarbleGpLogo } from './brand/MarbleGpLogo';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A0C10]/80 p-4 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-[#2C3342] bg-[#11141B] p-6 shadow-[0_16px_48px_rgba(0,0,0,0.6)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#E10600]"
        />
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2">
            <MarbleGpLogo variant="compact" size="sm" decorative />
            <div>
              <h2 id="auth-modal-title" className="text-lg font-extrabold italic tracking-tight text-[#F4F6FA]">
                {user ? 'Google Account Connected' : 'Sign In to Continue'}
              </h2>
              <p className="mt-1 text-sm text-[#9BA5B7]">
                {user
                  ? 'Active session is used to save and load your 3 personal Save Slots.'
                  : 'Use your Google account (Gmail) to safely sync your 70-race progress to the cloud.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication dialog"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#9BA5B7] transition-all duration-150 ease-out hover:bg-[#171B24] hover:text-[#F4F6FA]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!isFirebaseConfigured ? (
          <div className="mt-5 space-y-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-4">
            <div className="flex items-start gap-2.5 text-sm text-[#F4F6FA]">
              <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-[#E10600]" aria-hidden="true" />
              <span>{firebaseConfigError}</span>
            </div>
            <ul className="grid grid-cols-1 gap-1.5 font-mono text-xs text-[#9BA5B7]">
              {missingEnvKeys.map((key) => (
                <li key={key} className="rounded-lg border border-[#242A36] bg-[#11141B] px-2.5 py-1.5">
                  {key}
                </li>
              ))}
            </ul>
          </div>
        ) : user ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-4">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-full border border-[#343D4E] object-cover"
                />
              ) : (
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E10600]/20 text-[#E10600]">
                  <User className="h-5 w-5" aria-hidden="true" />
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#F4F6FA]">{displayName}</p>
                {user.email && <p className="truncate text-xs text-[#9BA5B7]">{user.email}</p>}
                <p className="truncate font-mono text-[11px] text-[#6E788B]">UID: {user.uid}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onProceedToSlots}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E10600] px-4 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98]"
              >
                <span>Select Save Slot</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void onSignOut()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50"
              >
                <LogOut className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
                <span>Logout</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {authError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#E10600]/60 bg-[#E10600]/10 px-4 py-3 text-sm text-[#FFD4D2]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E10600]" aria-hidden="true" />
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
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#E10600] px-4 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] focus-visible:ring-offset-2 focus-visible:ring-offset-[#11141B]"
            >
              <span>{authBusy ? 'Connecting to Google...' : 'Sign in with Google (Gmail)'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
