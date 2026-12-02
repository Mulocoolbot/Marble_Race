import { LogOut, User } from 'lucide-react';
import type { AuthUser } from '../services/authService';

export interface AppHeaderProps {
  readonly user: AuthUser | null;
  readonly authLoading: boolean;
  readonly authBusy: boolean;
  readonly onGoHome: () => void;
  readonly onOpenAuthModal: () => void;
  readonly onSignOut: () => Promise<void>;
}

export function AppHeader({
  user,
  authLoading,
  authBusy,
  onGoHome,
  onOpenAuthModal,
  onSignOut,
}: AppHeaderProps) {
  const displayName = user?.displayName ?? user?.email ?? 'Google Player';

  return (
    <header className="border-b border-zinc-200/80 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onGoHome}
          className="flex min-h-[44px] items-center gap-3 rounded-xl text-left transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-bold tracking-tight text-white">
            MR
          </span>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-zinc-900 sm:text-xl">
              Marble Race Championship
            </h1>
            <p className="text-xs text-zinc-600">
              70-Race World Championship
            </p>
          </div>
        </button>

        {authLoading ? (
          <div
            aria-label="Checking Google session"
            className="h-11 w-44 animate-pulse rounded-xl border border-zinc-200/80 bg-zinc-100"
          />
        ) : user ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] py-1 pr-1.5 pl-2.5">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-7 w-7 rounded-full border border-zinc-200 object-cover"
              />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-red-100 text-xs font-bold text-red-700">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
            <div className="hidden max-w-[180px] sm:block">
              <p className="truncate text-xs font-semibold text-zinc-900">{displayName}</p>
              {user.email && (
                <p className="truncate text-[11px] text-zinc-500">{user.email}</p>
              )}
            </div>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void onSignOut()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200/80 bg-white px-2.5 text-xs font-semibold text-zinc-700 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-semibold text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            <User className="h-4 w-4 text-red-600" aria-hidden="true" />
            <span>Sign in with Google</span>
          </button>
        )}
      </div>
    </header>
  );
}
