import { ArrowRight, Box, Flag, Globe2, Trophy } from 'lucide-react';
import { MarbleGpLogo } from '../components/brand/MarbleGpLogo';
import { getRegionQualifierCount } from '../data/regions';
import type { RegionConfig, RegionId } from '../types/tournament';

export interface HomePageProps {
  readonly totalCountries: number;
  readonly regions: readonly RegionConfig[];
  readonly countsByRegion: Readonly<Record<RegionId, number>>;
  readonly isLoggedIn: boolean;
  readonly onStart: () => void;
  readonly onOpenCountries: () => void;
  readonly onOpenHallOfFame?: () => void;
  readonly onOpenTrackPreview?: () => void;
}

export function HomePage({
  totalCountries,
  regions,
  countsByRegion,
  isLoggedIn,
  onStart,
  onOpenCountries,
  onOpenHallOfFame,
  onOpenTrackPreview,
}: HomePageProps) {
  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="relative grid grid-cols-1 gap-6 overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.45)] sm:p-8 lg:grid-cols-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
        />

        <div className="flex min-w-0 flex-col justify-between space-y-5 sm:space-y-6 lg:col-span-7">
          <div className="space-y-3 sm:space-y-4">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <div className="mgp-skew-pill inline-flex items-center bg-[#E10600] px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white sm:px-3.5 sm:text-xs">
                <span className="inline-flex items-center gap-1.5">
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Active Mode: Championship</span>
                </span>
              </div>
              <MarbleGpLogo variant="compact" size="sm" decorative />
            </div>

            <h2 className="text-balance text-2xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-4xl">
              Official International Marble GP League
            </h2>

            <p className="max-w-[65ch] text-sm leading-relaxed text-[#9BA5B7] sm:text-base">
              Lead a full 70-race season across the 4-region Group Stage, Regional Finals,
              elimination Play-off, and the World Championship title decider.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onStart}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E10600] px-6 text-sm font-bold uppercase tracking-wide text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] focus-visible:ring-offset-2 focus-visible:ring-offset-[#11141B] sm:w-auto"
            >
              <span>Start</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onOpenCountries}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#3E475B] hover:bg-[#1E2430] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:w-auto"
            >
              <Globe2 className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
              <span>Country Directory</span>
            </button>

            {onOpenHallOfFame && (
              <button
                type="button"
                onClick={onOpenHallOfFame}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#1E2430] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:w-auto"
              >
                <Trophy className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
                <span>Hall of Fame</span>
              </button>
            )}

            {onOpenTrackPreview && (
              <button
                type="button"
                onClick={onOpenTrackPreview}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#1E2430] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:w-auto"
              >
                <Box className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
                <span>3D Track Sandbox</span>
              </button>
            )}

            <span className="w-full text-xs text-[#9BA5B7]">
              {isLoggedIn
                ? 'Google account active — ready to select from 3 Save Slots.'
                : 'Requires Google sign-in to sync 3 cloud Save Slots.'}
            </span>
          </div>
        </div>

        <aside className="flex flex-col justify-between rounded-xl border border-[#242A36] bg-[#0D1016] p-5 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[#242A36] pb-3">
            <span className="text-xs font-bold uppercase tracking-[0.14em] text-[#9BA5B7]">
              Championship Format
            </span>
            <Trophy className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-[#1A202B] pb-2.5">
              <dt className="text-[#9BA5B7]">Sovereign Countries</dt>
              <dd className="tabular-nums font-bold text-[#F4F6FA]">{totalCountries}</dd>
            </div>
            <div className="flex items-center justify-between border-b border-[#1A202B] pb-2.5">
              <dt className="text-[#9BA5B7]">Total Season Races</dt>
              <dd className="tabular-nums font-bold text-[#F4F6FA]">70 Races</dd>
            </div>
            <div className="flex items-center justify-between border-b border-[#1A202B] pb-2.5">
              <dt className="text-[#9BA5B7]">World Championship Finalists</dt>
              <dd className="tabular-nums font-bold text-[#F4F6FA]">22 Countries</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#9BA5B7]">Cloud Saves per Account</dt>
              <dd className="tabular-nums font-bold text-[#E10600]">3 Slots</dd>
            </div>
          </dl>
        </aside>
      </section>

      <section aria-label="4-region participant distribution" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-[#9BA5B7]">
            Official Entries by Qualification Region
          </h3>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E788B]">
            FIM / FIA Style Grid Allocation
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {regions.map((region) => (
            <div
              key={region.id}
              className="relative overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-5 transition-colors duration-150 hover:border-[#343D4E]"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#F4F6FA]">{region.displayName}</p>
                <span className="mgp-skew-pill inline-flex bg-[#171B24] px-2.5 py-0.5 text-xs font-extrabold text-[#F4F6FA] ring-1 ring-[#2C3342]">
                  <span className="tabular-nums">{countsByRegion[region.id]}</span>
                </span>
              </div>
              <p className="mt-2.5 text-xs text-[#9BA5B7]">
                Regional Finals Quota:{' '}
                <span className="tabular-nums font-semibold text-[#F4F6FA]">
                  {getRegionQualifierCount(region)}
                </span>{' '}
                countries
              </p>
              <div className="mt-3 h-0.5 w-10 bg-[#E10600]" aria-hidden="true" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
