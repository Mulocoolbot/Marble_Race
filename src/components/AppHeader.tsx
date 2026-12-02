import { LogOut, Radio, User } from 'lucide-react';
import type { AuthUser } from '../services/authService';
import { MarbleGpLogo } from './brand/MarbleGpLogo';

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
    <header className="mgp-broadcast-bar sticky top-0 z-30 border-b border-[#242A36] bg-[#0D1016]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onGoHome}
            className="flex min-h-[44px] items-center gap-3 rounded-xl px-1.5 text-left transition-all duration-150 ease-out hover:bg-[#171B24]/80 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <MarbleGpLogo variant="mark" size="md" decorative />
            <div>
              <h1 className="text-lg font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-xl">
                Marble GP
              </h1>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9BA5B7]">
                70-Race World Championship
              </p>
            </div>
          </button>

          <span className="mgp-skew-pill hidden items-center border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#9BA5B7] sm:inline-flex">
            <span className="inline-flex items-center gap-1.5">
              <Radio className="h-3 w-3 text-[#E10600]" aria-hidden="true" />
              <span>WORLD FEED</span>
            </span>
          </span>
        </div>

        {authLoading ? (
          <div
            aria-label="Checking Google session"
            className="h-11 w-44 animate-pulse rounded-xl border border-[#242A36] bg-[#171B24]"
          />
        ) : user ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#242A36] bg-[#11141B] py-1 pr-1.5 pl-2.5">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-7 w-7 rounded-full border border-[#343D4E] object-cover"
              />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E10600]/15 text-xs font-bold text-[#F4F6FA]">
                <User className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
              </span>
            )}
            <div className="hidden max-w-[180px] sm:block">
              <p className="truncate text-xs font-semibold text-[#F4F6FA]">{displayName}</p>
              {user.email && (
                <p className="truncate text-[11px] text-[#9BA5B7]">{user.email}</p>
              )}
            </div>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void onSignOut()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 text-xs font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <LogOut className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E10600]/70 bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#E10600] hover:text-white active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <User className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
            <span>Sign in with Google</span>
          </button>
        )}
      </div>
    </header>
  );
}
