import { ArrowRight, Box, Flag, Globe2, Trophy } from 'lucide-react';
import { getRegionQualifierCount } from '../data/regions';
import type { RegionConfig, RegionId } from '../types/tournament';

export interface HomePageProps {
  readonly totalCountries: number;
  readonly regions: readonly RegionConfig[];
  readonly countsByRegion: Readonly<Record<RegionId, number>>;
  readonly isLoggedIn: boolean;
  readonly onStart: () => void;
  readonly onOpenCountries: () => void;
  readonly onOpenTrackPreview?: () => void;
}

export function HomePage({
  totalCountries,
  regions,
  countsByRegion,
  isLoggedIn,
  onStart,
  onOpenCountries,
  onOpenTrackPreview,
}: HomePageProps) {
  return (
    <div className="space-y-8">
      <section className="grid grid-cols-1 gap-6 rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-8 lg:grid-cols-12">
        <div className="flex flex-col justify-between space-y-6 lg:col-span-7">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700">
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Active Mode: Championship</span>
            </div>

            <h2 className="text-balance text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl">
              Official International Marble Racing League
            </h2>

            <p className="max-w-[65ch] text-base leading-relaxed text-zinc-600">
              Lead a full 70-race season across the 4-region Group Stage, Regional Finals,
              elimination Play-off, and the World Championship title decider.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onStart}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-red-600 px-6 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
            >
              <span>Start</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onOpenCountries}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-semibold text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              <Globe2 className="h-4 w-4 text-zinc-500" aria-hidden="true" />
              <span>Country Directory</span>
            </button>

            {onOpenTrackPreview && (
              <button
                type="button"
                onClick={onOpenTrackPreview}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-semibold text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                <Box className="h-4 w-4 text-red-600" aria-hidden="true" />
                <span>3D Track Sandbox</span>
              </button>
            )}

            <span className="text-xs text-zinc-500">
              {isLoggedIn
                ? 'Google account active — ready to select from 3 Save Slots.'
                : 'Requires Google sign-in to sync 3 cloud Save Slots.'}
            </span>
          </div>
        </div>

        <aside className="flex flex-col justify-between rounded-xl border border-zinc-200/80 bg-[#FAFAFA] p-5 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-zinc-200/80 pb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Championship Format
            </span>
            <Trophy className="h-4 w-4 text-red-600" aria-hidden="true" />
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-zinc-600">Sovereign Countries</dt>
              <dd className="tabular-nums font-bold text-zinc-900">{totalCountries}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-zinc-600">Total Season Races</dt>
              <dd className="tabular-nums font-bold text-zinc-900">70 Races</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-zinc-600">World Championship Finalists</dt>
              <dd className="tabular-nums font-bold text-zinc-900">22 Countries</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-zinc-600">Cloud Saves per Account</dt>
              <dd className="tabular-nums font-bold text-zinc-900">3 Slots</dd>
            </div>
          </dl>
        </aside>
      </section>

      <section aria-label="4-region participant distribution" className="space-y-3">
        <h3 className="text-sm font-semibold tracking-tight text-zinc-900">
          Official Entries by Qualification Region
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {regions.map((region) => (
            <div
              key={region.id}
              className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-zinc-900">{region.displayName}</p>
                <span className="tabular-nums rounded-lg bg-zinc-100 px-2.5 py-0.5 text-xs font-bold text-zinc-900">
                  {countsByRegion[region.id]}
                </span>
              </div>
              <p className="mt-2 text-xs text-zinc-600">
                Regional Finals Quota:{' '}
                <span className="tabular-nums font-semibold text-zinc-900">
                  {getRegionQualifierCount(region)}
                </span>{' '}
                countries
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
