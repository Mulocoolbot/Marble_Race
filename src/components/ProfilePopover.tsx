import { useEffect, useRef, useState } from 'react';
import { LogIn, LogOut, Settings, User } from 'lucide-react';
import type { AuthUser } from '../services/authService';

export interface ProfilePopoverProps {
  readonly user: AuthUser | null;
  readonly authLoading: boolean;
  readonly authBusy: boolean;
  readonly onOpenSettings: () => void;
  readonly onOpenAuthModal: () => void;
  readonly onSignOut: () => Promise<void>;
}

export function ProfilePopover({
  user,
  authLoading,
  authBusy,
  onOpenSettings,
  onOpenAuthModal,
  onSignOut,
}: ProfilePopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const displayName = user?.displayName?.trim() || 'Player';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Profile"
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#2C3342] bg-[#11141B]/90 text-[#F4F6FA] shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition-all duration-150 ease-out hover:border-[#E10600]/70 hover:bg-[#171B24] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
      >
        {user?.photoURL ? (
          <img
            src={user.photoURL}
            alt={displayName}
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-full object-cover"
          />
        ) : (
          <User className="h-5 w-5 text-[#F4F6FA]" aria-hidden="true" />
        )}
        {user && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0A0C10] bg-emerald-400"
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Profile Menu"
          className="absolute right-0 mt-2.5 w-72 overflow-hidden rounded-2xl border border-[#2C3342] bg-[#11141B] p-4 shadow-[0_16px_40px_rgba(0,0,0,0.65)]"
        >
          <div className="space-y-3.5">
            {authLoading ? (
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 animate-pulse rounded-full bg-[#1C212C]" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-24 animate-pulse rounded bg-[#1C212C]" />
                  <div className="h-3 w-16 animate-pulse rounded bg-[#171B24]" />
                </div>
              </div>
            ) : user ? (
              <div className="flex items-center gap-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-3">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 shrink-0 rounded-full border border-[#343D4E] object-cover"
                  />
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E10600]/15 text-[#E10600]">
                    <User className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#F4F6FA]">{displayName}</p>
                  <p className="text-[11px] font-semibold text-emerald-400">Cloud Sync Active</p>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#242A36] bg-[#0D1016] p-3">
                <div>
                  <p className="text-sm font-bold text-[#F4F6FA]">Guest</p>
                  <p className="text-[11px] text-[#9BA5B7]">Offline session</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenAuthModal();
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E10600] px-3 text-xs font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign In</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-[#242A36] bg-[#0D1016] px-3.5 text-xs font-bold text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#171B24] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <span className="inline-flex items-center gap-2">
                <Settings className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
                <span>Audio Settings</span>
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E788B]">
                Mixer
              </span>
            </button>

            {user && (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => {
                  setOpen(false);
                  void onSignOut();
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-xs font-bold text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#E10600]/10 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                <LogOut className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
                <span>Logout</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
