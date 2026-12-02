import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { CountryVerifierPanel } from './components/CountryVerifierPanel';
import { RegionSummaryGrid } from './components/RegionSummaryGrid';
import { COUNTRIES, getCountryCountsByRegion } from './data/countries';
import { REGIONS } from './data/regions';
import type { RegionId } from './types/tournament';

const ALLOWED_QUERY_REGEX = /^[a-zA-Z0-9\s.'-]*$/;

export function App() {
  const [selectedRegion, setSelectedRegion] = useState<'all' | RegionId>('all');
  const [query, setQuery] = useState('');
  const [isRevalidating, setIsRevalidating] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const countsByRegion = useMemo(() => getCountryCountsByRegion(COUNTRIES), []);

  const queryError = useMemo(() => {
    if (!ALLOWED_QUERY_REGEX.test(query)) {
      return 'Gunakan huruf, angka, spasi, titik, apostrof, atau tanda hubung saja.';
    }
    return null;
  }, [query]);

  const visibleCountries = useMemo(() => {
    if (queryError) {
      return [];
    }
    const normalized = query.trim().toLowerCase();
    return COUNTRIES.filter((country) => {
      if (selectedRegion !== 'all' && country.region !== selectedRegion) {
        return false;
      }
      if (!normalized) {
        return true;
      }
      return (
        country.name.toLowerCase().includes(normalized) ||
        country.code.toLowerCase().includes(normalized)
      );
    });
  }, [query, queryError, selectedRegion]);

  const handleRevalidate = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setIsRevalidating(true);
    timerRef.current = window.setTimeout(() => {
      setIsRevalidating(false);
      timerRef.current = null;
    }, 150);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-zinc-200/80 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-600 text-xs font-bold tracking-tight text-white">
              MR
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-zinc-900 sm:text-2xl">
                Marble Race Championship
              </h1>
              <p className="text-sm text-zinc-600">
                Verifikasi Database Resmi {COUNTRIES.length} Negara Berdaulat
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-3.5 py-2 text-sm">
            <Globe2 className="h-4 w-4 text-red-600" aria-hidden="true" />
            <span className="text-zinc-600">Total Terdaftar:</span>
            <span className="tabular-nums font-bold text-zinc-900">{COUNTRIES.length}</span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <RegionSummaryGrid
          regions={REGIONS}
          countsByRegion={countsByRegion}
          selectedRegion={selectedRegion}
          onSelectRegion={setSelectedRegion}
        />

        <CountryVerifierPanel
          countries={visibleCountries}
          totalCount={COUNTRIES.length}
          query={query}
          onQueryChange={setQuery}
          queryError={queryError}
          onSanitizeQuery={() => setQuery((prev) => prev.replace(/[^a-zA-Z0-9\s.'-]/g, ''))}
          onResetFilters={() => {
            setQuery('');
            setSelectedRegion('all');
          }}
          isRevalidating={isRevalidating}
          onRevalidate={handleRevalidate}
        />
      </main>

      <footer className="border-t border-zinc-200/80 bg-white py-5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-zinc-500 sm:px-6 lg:px-8">
          <span>Marble Race Championship — Sprint 1</span>
          <span className="tabular-nums">
            {COUNTRIES.length} Negara • {REGIONS.length} Region Kualifikasi
          </span>
        </div>
      </footer>
    </div>
  );
}
