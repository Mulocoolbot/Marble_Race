import { AlertCircle, RefreshCw, Search, X } from 'lucide-react';
import type { Country } from '../types/tournament';
import { CountryDirectoryGrid } from './CountryDirectoryGrid';

export interface CountryVerifierPanelProps {
  readonly countries: readonly Country[];
  readonly totalCount: number;
  readonly query: string;
  readonly onQueryChange: (value: string) => void;
  readonly queryError: string | null;
  readonly onSanitizeQuery: () => void;
  readonly onResetFilters: () => void;
  readonly isRevalidating: boolean;
  readonly onRevalidate: () => void;
}

export function CountryVerifierPanel({
  countries,
  totalCount,
  query,
  onQueryChange,
  queryError,
  onSanitizeQuery,
  onResetFilters,
  isRevalidating,
  onRevalidate,
}: CountryVerifierPanelProps) {
  return (
    <section aria-label="Country verification directory" className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-[#242A36] bg-[#11141B] p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex-1">
          <label
            htmlFor="country-search-input"
            className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#9BA5B7]"
          >
            Verify Country or ISO-3 Code
          </label>
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#6E788B]" aria-hidden="true" />
            <input
              id="country-search-input"
              type="text"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search: Indonesia, IDN, Turkey, Vatican..."
              className="min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] pl-10 pr-11 text-sm text-[#F4F6FA] placeholder:text-[#6E788B] transition-all duration-150 ease-out focus-visible:border-[#E10600] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]/30"
            />
            {query.length > 0 ? (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                aria-label="Clear search"
                className="absolute right-1 inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#9BA5B7] transition-all duration-150 ease-out hover:bg-[#171B24] hover:text-[#F4F6FA] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums inline-flex min-h-[44px] items-center rounded-xl border border-[#2C3342] bg-[#0D1016] px-3.5 text-sm font-semibold text-[#F4F6FA]">
            {countries.length} / {totalCount} countries
          </span>
          <button
            type="button"
            onClick={onRevalidate}
            disabled={isRevalidating}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <RefreshCw className={`h-4 w-4 text-[#9BA5B7] ${isRevalidating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Re-verify</span>
          </button>
        </div>
      </div>

      {queryError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-[#E10600]/60 bg-[#E10600]/10 p-4 text-[#FFD4D2] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#E10600]" aria-hidden="true" />
            <p className="text-sm font-medium">{queryError}</p>
          </div>
          <button
            type="button"
            onClick={onSanitizeQuery}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#E10600]/50 bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            Sanitize Input
          </button>
        </div>
      ) : null}

      <CountryDirectoryGrid
        countries={countries}
        isRevalidating={isRevalidating}
        hasQueryError={queryError !== null}
        onResetFilters={onResetFilters}
      />
    </section>
  );
}
