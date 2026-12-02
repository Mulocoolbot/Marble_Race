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
    <section aria-label="Direktori verifikasi negara" className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:flex-row sm:items-end sm:justify-between">
        <div className="flex-1">
          <label
            htmlFor="country-search-input"
            className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-500"
          >
            Verifikasi Negara atau Kode ISO-3
          </label>
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-400" aria-hidden="true" />
            <input
              id="country-search-input"
              type="text"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Cari: Indonesia, IDN, Turkey, Vatican..."
              className="min-h-[44px] w-full rounded-xl border border-zinc-200/80 bg-[#FAFAFA] pl-10 pr-11 text-sm text-zinc-900 placeholder:text-zinc-400 transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            />
            {query.length > 0 ? (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                aria-label="Bersihkan pencarian"
                className="absolute right-1 inline-flex h-10 w-10 items-center justify-center rounded-lg text-zinc-500 transition-all duration-150 ease-out hover:bg-zinc-200/70 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums inline-flex min-h-[44px] items-center rounded-xl border border-zinc-200/80 bg-zinc-50 px-3.5 text-sm font-medium text-zinc-700">
            {countries.length} / {totalCount} negara
          </span>
          <button
            type="button"
            onClick={onRevalidate}
            disabled={isRevalidating}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-white px-4 text-sm font-medium text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-50 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            <RefreshCw className={`h-4 w-4 ${isRevalidating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Verifikasi Ulang</span>
          </button>
        </div>
      </div>

      {queryError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50/80 p-4 text-red-950 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <p className="text-sm font-medium">{queryError}</p>
          </div>
          <button
            type="button"
            onClick={onSanitizeQuery}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-red-200 bg-white px-4 text-sm font-medium text-red-900 transition-all duration-150 ease-out hover:bg-red-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            Bersihkan Input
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
