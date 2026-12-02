import { AlertCircle, CheckCircle2, Gauge } from 'lucide-react';
import { getRegionQualifierCount } from '../data/regions';
import type { RegionConfig, RegionId } from '../types/tournament';

export interface RegionSummaryGridProps {
  readonly regions: readonly RegionConfig[];
  readonly countsByRegion: Readonly<Record<RegionId, number>>;
  readonly selectedRegion: 'all' | RegionId;
  readonly onSelectRegion: (region: 'all' | RegionId) => void;
}

export function RegionSummaryGrid({
  regions,
  countsByRegion,
  selectedRegion,
  onSelectRegion,
}: RegionSummaryGridProps) {
  const totalCount = regions.reduce((sum, region) => sum + countsByRegion[region.id], 0);

  return (
    <section aria-label="Country count summary by region" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight text-zinc-900">
          {regions.length} Qualification Regions Distribution
        </h2>
        <button
          type="button"
          aria-pressed={selectedRegion === 'all'}
          onClick={() => onSelectRegion('all')}
          className={`tabular-nums inline-flex min-h-[44px] items-center rounded-xl border px-3.5 text-sm font-medium transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 ${
            selectedRegion === 'all'
              ? 'border-red-600 bg-red-600 text-white'
              : 'border-zinc-200/80 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          Show All ({totalCount})
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {regions.map((region) => {
          const actualCount = countsByRegion[region.id];
          const isMatched = actualCount === region.expectedCount;
          const isSelected = selectedRegion === region.id;
          const qualifierTotal = getRegionQualifierCount(region);

          return (
            <button
              key={region.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectRegion(isSelected ? 'all' : region.id)}
              className={`flex min-h-[44px] flex-col justify-between rounded-2xl border p-5 text-left transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 ${
                isSelected
                  ? 'border-red-600 bg-white shadow-[0_1px_2px_rgba(220,38,38,0.12)]'
                  : 'border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-zinc-300'
              }`}
            >
              <div className="flex w-full items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    {region.id.replace('_', ' / ')}
                  </p>
                  <h3 className="mt-1 text-base font-semibold tracking-tight text-zinc-900">
                    {region.displayName}
                  </h3>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold ${
                    isMatched ? 'bg-zinc-100 text-zinc-800' : 'bg-red-100 text-red-700'
                  }`}
                >
                  {isMatched ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                  )}
                  <span className="tabular-nums">{actualCount}</span>
                </span>
              </div>

              <div className="mt-5 space-y-2 border-t border-zinc-100 pt-3 text-xs text-zinc-600">
                <div className="flex items-center justify-between">
                  <span>Groups</span>
                  <span className="tabular-nums font-mono font-semibold text-zinc-800">
                    [{region.groupSizes.join(', ')}]
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Qualification Quota</span>
                  <span className="tabular-nums font-semibold text-zinc-900">
                    {qualifierTotal} Countries
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Fastest Lap</span>
                  <span className="inline-flex items-center gap-1 font-medium text-zinc-800">
                    <Gauge className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                    {region.hasFastestLapBonus ? '+1 Bonus' : 'None'}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
