import { Inbox } from 'lucide-react';
import { REGION_BY_ID } from '../data/regions';
import type { Country } from '../types/tournament';
import { MarbleSwatch } from './MarbleSwatch';

export interface CountryDirectoryGridProps {
  readonly countries: readonly Country[];
  readonly isRevalidating: boolean;
  readonly hasQueryError: boolean;
  readonly onResetFilters: () => void;
}

export function CountryDirectoryGrid({
  countries,
  isRevalidating,
  hasQueryError,
  onResetFilters,
}: CountryDirectoryGridProps) {
  if (isRevalidating) {
    const skeletonItems = Array.from({ length: 8 }, (_, index) => index);
    return (
      <div aria-busy="true" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {skeletonItems.map((item) => (
          <div key={item} className="rounded-2xl border border-[#242A36] bg-[#11141B] p-4">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 animate-pulse rounded-full bg-[#1C212C]" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-2/3 animate-pulse rounded bg-[#1C212C]" />
                <div className="h-3 w-1/3 animate-pulse rounded bg-[#171B24]" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (hasQueryError) {
    return null;
  }

  if (countries.length === 0) {
    return (
      <div className="rounded-2xl border border-[#242A36] bg-[#11141B] p-8 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#2C3342] bg-[#171B24] text-[#9BA5B7]">
          <Inbox className="h-5 w-5" aria-hidden="true" />
        </div>
        <h3 className="text-base font-bold tracking-tight text-[#F4F6FA]">
          No Matching Countries
        </h3>
        <p className="mx-auto mt-1.5 max-w-[46ch] text-sm text-[#9BA5B7]">
          The current keyword or region filter matched no countries in the official 195-country roster.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#E10600] px-4 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
        >
          Reset Search &amp; Filters
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {countries.map((country) => (
        <article
          key={country.code}
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#242A36] bg-[#11141B] p-4 transition-colors duration-150 hover:border-[#343D4E]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <MarbleSwatch
              colors={country.flagColors}
              label={country.name}
              code={country.code}
              pattern={country.marblePattern}
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#F4F6FA]">{country.name}</p>
              <p className="mt-0.5 text-xs text-[#9BA5B7]">
                <span className="font-mono font-bold text-[#F4F6FA]">{country.code}</span>
                {' · '}
                {REGION_BY_ID[country.region].displayName}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1" aria-label={`${country.name} color palette`}>
            {country.flagColors.map((hex, index) => (
              <span
                key={`${country.code}-hex-${index}`}
                className="h-3.5 w-3.5 rounded-full border border-white/15"
                style={{ backgroundColor: hex }}
                title={hex}
              />
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}
