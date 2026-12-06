import { ArrowRight, Flag, Globe2, Settings, Trophy } from 'lucide-react';
import { MarbleGpLogo } from '../components/brand/MarbleGpLogo';
import { TopRightBackButton } from '../components/TopRightBackButton';

export interface MainMenuPageProps {
  readonly onBeginChampionship: () => void;
  readonly onOpenHallOfFame: () => void;
  readonly onOpenCountries: () => void;
  readonly onOpenSettings?: () => void;
  readonly onBack: () => void;
}

export function MainMenuPage({
  onBeginChampionship,
  onOpenHallOfFame,
  onOpenCountries,
  onOpenSettings,
  onBack,
}: MainMenuPageProps) {
  return (
    <section
      aria-label="Main Menu"
      className="relative flex min-h-screen w-full flex-col items-center justify-center px-4 py-16 sm:px-6"
    >
      <div className="fixed top-5 right-5 z-30 flex items-center gap-2.5 sm:top-6 sm:right-6">
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Audio Settings"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#2C3342] bg-[#171B24] text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#3E475B] hover:bg-[#1E2430] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <Settings className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
          </button>
        )}
        <TopRightBackButton onClick={onBack} />
      </div>

      <div className="w-full max-w-2xl space-y-6">
        <div className="flex flex-col items-center space-y-3 text-center">
          <MarbleGpLogo variant="compact" size="md" decorative />
          <h1 className="text-2xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-3xl">
            Main Menu
          </h1>
        </div>

        <button
          type="button"
          onClick={onBeginChampionship}
          className="group relative flex min-h-[144px] w-full items-center justify-between gap-4 overflow-hidden rounded-2xl border border-[#E10600]/75 bg-[#11141B] p-6 text-left shadow-[0_8px_28px_rgba(0,0,0,0.45)] transition-all duration-150 ease-out hover:border-[#E10600] hover:bg-[#171B24] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:p-7"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
          />

          <div className="min-w-0 space-y-2 pl-2">
            <span className="mgp-skew-pill inline-flex items-center bg-[#E10600] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">
              <span className="inline-flex items-center gap-1.5">
                <Flag className="h-3 w-3" aria-hidden="true" />
                <span>Career Mode</span>
              </span>
            </span>

            <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
              Begin Championship
            </h2>

            <p className="tabular-nums text-xs font-semibold uppercase tracking-wider text-[#9BA5B7]">
              70 Races • 195 Nations • 3 Save Slots
            </p>
          </div>

          <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#E10600] text-white transition-transform duration-150 ease-out group-hover:translate-x-0.5 group-hover:bg-[#FF1E17]">
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </span>
        </button>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={onOpenHallOfFame}
            className="group flex min-h-[104px] items-center justify-between gap-3 rounded-2xl border border-[#242A36] bg-[#11141B] p-5 text-left transition-all duration-150 ease-out hover:border-[#343D4E] hover:bg-[#171B24] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#2C3342] bg-[#0D1016] text-[#E10600]">
                <Trophy className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-base font-extrabold italic tracking-tight text-[#F4F6FA]">
                  Hall of Fame
                </p>
                <p className="mt-0.5 text-xs text-[#9BA5B7]">Champions &amp; Track Records</p>
              </div>
            </div>
            <ArrowRight
              className="h-4 w-4 shrink-0 text-[#9BA5B7] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#F4F6FA]"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={onOpenCountries}
            className="group flex min-h-[104px] items-center justify-between gap-3 rounded-2xl border border-[#242A36] bg-[#11141B] p-5 text-left transition-all duration-150 ease-out hover:border-[#343D4E] hover:bg-[#171B24] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#2C3342] bg-[#0D1016] text-[#9BA5B7]">
                <Globe2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-base font-extrabold italic tracking-tight text-[#F4F6FA]">
                  Country Directory
                </p>
                <p className="tabular-nums mt-0.5 text-xs text-[#9BA5B7]">195 Official Nations</p>
              </div>
            </div>
            <ArrowRight
              className="h-4 w-4 shrink-0 text-[#9BA5B7] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#F4F6FA]"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </section>
  );
}
