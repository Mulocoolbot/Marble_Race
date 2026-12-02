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
        <h2 className="text-base font-extrabold italic tracking-tight text-[#F4F6FA]">
          {regions.length} Qualification Regions Distribution
        </h2>
        <button
          type="button"
          aria-pressed={selectedRegion === 'all'}
          onClick={() => onSelectRegion('all')}
          className={`tabular-nums inline-flex min-h-[44px] items-center rounded-xl border px-3.5 text-sm font-semibold transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
            selectedRegion === 'all'
              ? 'border-[#E10600] bg-[#E10600] text-white'
              : 'border-[#2C3342] bg-[#11141B] text-[#F4F6FA] hover:bg-[#171B24]'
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
              className={`flex min-h-[44px] flex-col justify-between rounded-2xl border p-5 text-left transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                isSelected
                  ? 'border-[#E10600] bg-[#171B24] shadow-[0_0_18px_rgba(225,6,0,0.16)]'
                  : 'border-[#242A36] bg-[#11141B] hover:border-[#343D4E]'
              }`}
            >
              <div className="flex w-full items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9BA5B7]">
                    {region.id.replace('_', ' / ')}
                  </p>
                  <h3 className="mt-1 text-base font-bold tracking-tight text-[#F4F6FA]">
                    {region.displayName}
                  </h3>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold ${
                    isMatched
                      ? 'bg-[#0D1016] text-[#F4F6FA] ring-1 ring-[#2C3342]'
                      : 'bg-[#E10600]/20 text-[#FF7B76]'
                  }`}
                >
                  {isMatched ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
                  )}
                  <span className="tabular-nums">{actualCount}</span>
                </span>
              </div>

              <div className="mt-5 w-full space-y-2 border-t border-[#242A36] pt-3 text-xs text-[#9BA5B7]">
                <div className="flex items-center justify-between">
                  <span>Groups</span>
                  <span className="tabular-nums font-mono font-semibold text-[#F4F6FA]">
                    [{region.groupSizes.join(', ')}]
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Qualification Quota</span>
                  <span className="tabular-nums font-semibold text-[#F4F6FA]">
                    {qualifierTotal} Countries
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Fastest Lap</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#F4F6FA]">
                    <Gauge className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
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
