import { useEffect } from 'react';
import { Settings } from 'lucide-react';
import { MarbleGpLogo } from '../components/brand/MarbleGpLogo';
import { ProfilePopover } from '../components/ProfilePopover';
import { getAssetPreloader } from '../services/assetPreloader';
import type { AuthUser } from '../services/authService';
import { useGameStore } from '../store/useGameStore';

export interface HomePageProps {
  readonly user: AuthUser | null;
  readonly authLoading: boolean;
  readonly authBusy: boolean;
  readonly onStart: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenAuthModal: () => void;
  readonly onSignOut: () => Promise<void>;
}

export function HomePage({
  user,
  authLoading,
  authBusy,
  onStart,
  onOpenSettings,
  onOpenAuthModal,
  onSignOut,
}: HomePageProps) {
  useEffect(() => {
    const localAiEnabled = useGameStore.getState().audioSettings.localAiCommentaryEnabled;
    return getAssetPreloader().scheduleStage1Preload({
      delayMs: 1500,
      enableLocalLlm: localAiEnabled,
    });
  }, []);

  return (
    <section
      aria-label="Marble GP Title Screen"
      className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden px-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#E10600]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 42%, rgba(225, 6, 0, 0.14) 0%, transparent 56%)',
        }}
      />

      <div className="fixed top-5 right-5 z-30 flex items-center gap-2.5 sm:top-6 sm:right-6">
        <button
          type="button"
          data-testid="menu-settings-button"
          onClick={onOpenSettings}
          aria-label="Audio Settings"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#2C3342] bg-[#11141B]/90 text-[#F4F6FA] shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition-all duration-150 ease-out hover:border-[#E10600]/70 hover:bg-[#171B24] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
        >
          <Settings className="h-5 w-5 text-[#F4F6FA]" aria-hidden="true" />
        </button>

        <ProfilePopover
          user={user}
          authLoading={authLoading}
          authBusy={authBusy}
          onOpenSettings={onOpenSettings}
          onOpenAuthModal={onOpenAuthModal}
          onSignOut={onSignOut}
        />
      </div>

      <div className="relative z-10 flex flex-col items-center">
        <MarbleGpLogo
          variant="full"
          size="xl"
          decorative={false}
          className="h-auto w-[280px] drop-shadow-[0_14px_34px_rgba(0,0,0,0.65)] sm:w-[390px] md:w-[460px]"
        />

        <button
          type="button"
          onClick={onStart}
          className="mt-10 inline-flex min-h-[54px] min-w-[216px] items-center justify-center rounded-xl bg-[#E10600] px-10 text-base font-black italic uppercase tracking-[0.22em] text-white shadow-[0_8px_28px_rgba(225,6,0,0.35)] transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0C10] sm:mt-12"
        >
          START
        </button>
      </div>
    </section>
  );
}
