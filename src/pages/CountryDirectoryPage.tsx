import { CountryVerifierPanel } from '../components/CountryVerifierPanel';
import { RegionSummaryGrid } from '../components/RegionSummaryGrid';
import { TopRightBackButton } from '../components/TopRightBackButton';
import type { Country, RegionConfig, RegionId } from '../types/tournament';

export interface CountryDirectoryPageProps {
  readonly regions: readonly RegionConfig[];
  readonly countsByRegion: Readonly<Record<RegionId, number>>;
  readonly selectedRegion: 'all' | RegionId;
  readonly onSelectRegion: (region: 'all' | RegionId) => void;
  readonly countries: readonly Country[];
  readonly totalCount: number;
  readonly query: string;
  readonly onQueryChange: (value: string) => void;
  readonly queryError: string | null;
  readonly onSanitizeQuery: () => void;
  readonly onResetFilters: () => void;
  readonly isRevalidating: boolean;
  readonly onRevalidate: () => void;
  readonly onBack: () => void;
}

export function CountryDirectoryPage({
  regions,
  countsByRegion,
  selectedRegion,
  onSelectRegion,
  countries,
  totalCount,
  query,
  onQueryChange,
  queryError,
  onSanitizeQuery,
  onResetFilters,
  isRevalidating,
  onRevalidate,
  onBack,
}: CountryDirectoryPageProps) {
  return (
    <section aria-label="Country Directory" className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
          Country Directory
        </h2>
        <TopRightBackButton onClick={onBack} />
      </div>

      <RegionSummaryGrid
        regions={regions}
        countsByRegion={countsByRegion}
        selectedRegion={selectedRegion}
        onSelectRegion={onSelectRegion}
      />

      <CountryVerifierPanel
        countries={countries}
        totalCount={totalCount}
        query={query}
        onQueryChange={onQueryChange}
        queryError={queryError}
        onSanitizeQuery={onSanitizeQuery}
        onResetFilters={onResetFilters}
        isRevalidating={isRevalidating}
        onRevalidate={onRevalidate}
      />
    </section>
  );
}
