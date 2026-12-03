import { useMemo, useState } from 'react';
import { Cloud, CloudLightning, CloudRain, Search, Sun, Timer, Wind } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../../data/countries';
import { ALL_TRACKS } from '../../racing3d/tracks';
import {
  formatTrackRecordTimeMs,
  TRACK_RECORD_REGION_LABELS,
  TRACK_RECORD_REGIONS,
  type TrackRecordEntry,
  type TrackRecordRegion,
} from '../../types/career';
import { STAGE_LABELS } from '../../types/saveSlot';
import type { ActiveStageId, FlagColors, RaceWeather } from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';

export interface TrackRecordsTabProps {
  readonly trackRecords: Readonly<Record<string, TrackRecordEntry>>;
}

type StageFilter = 'all' | ActiveStageId;
type RegionFilter = 'all' | TrackRecordRegion;

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

const STAGE_FILTERS: readonly { readonly id: StageFilter; readonly label: string }[] = [
  { id: 'all', label: 'All Stages (70)' },
  { id: 'group_stage', label: 'Group Stage' },
  { id: 'regional_finals', label: 'Regional Finals' },
  { id: 'playoff', label: 'Play-off' },
  { id: 'world_championship', label: 'World Championship' },
];

function WeatherBadge({ weather }: { readonly weather: RaceWeather }) {
  const label = weather.replace('_', ' ');
  const icon =
    weather === 'rain' || weather === 'heavy_rain' ? (
      <CloudRain className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
    ) : weather === 'storm' ? (
      <CloudLightning className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
    ) : weather === 'windy' ? (
      <Wind className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
    ) : weather === 'cloudy' ? (
      <Cloud className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
    ) : (
      <Sun className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
    );

  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3342] bg-[#0D1016] px-2.5 py-1 text-xs font-semibold capitalize text-[#F4F6FA]">
      {icon}
      <span>{label}</span>
    </span>
  );
}

export function TrackRecordsTab({ trackRecords }: TrackRecordsTabProps) {
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTracks = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    return ALL_TRACKS.filter((track) => {
      if (stageFilter !== 'all' && track.stage !== stageFilter) {
        return false;
      }
      const trackRegion: TrackRecordRegion = track.regionId ?? track.stadiumTheme;
      if (regionFilter !== 'all' && trackRegion !== regionFilter) {
        return false;
      }
      if (!normalized) {
        return true;
      }
      const record = trackRecords[track.id];
      const recordCountryName = record ? (COUNTRY_BY_CODE[record.countryCode]?.name ?? '') : '';
      return (
        track.name.toLowerCase().includes(normalized) ||
        track.hostLocation.toLowerCase().includes(normalized) ||
        track.id.toLowerCase().includes(normalized) ||
        (record?.racerName.toLowerCase().includes(normalized) ?? false) ||
        (record?.countryCode.toLowerCase().includes(normalized) ?? false) ||
        recordCountryName.toLowerCase().includes(normalized)
      );
    });
  }, [regionFilter, searchQuery, stageFilter, trackRecords]);

  const setRecordsCount = useMemo(
    () => ALL_TRACKS.filter((track) => trackRecords[track.id] !== undefined).length,
    [trackRecords],
  );

  return (
    <div className="space-y-4">
      <div className="space-y-4 rounded-2xl border border-[#242A36] bg-[#11141B] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 sm:gap-2" role="group" aria-label="Filter by Stage">
            {STAGE_FILTERS.map((item) => {
              const active = stageFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStageFilter(item.id)}
                  className={`inline-flex min-h-[40px] items-center rounded-xl border px-2.5 text-[11px] font-bold uppercase tracking-wider transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:px-3.5 sm:text-xs ${
                    active
                      ? 'border-[#E10600] bg-[#E10600] text-white'
                      : 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <span className="tabular-nums text-xs font-semibold text-[#9BA5B7]">
            Showing {filteredTracks.length} / {ALL_TRACKS.length} Circuits • {setRecordsCount} /{' '}
            {ALL_TRACKS.length} Records Set
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-7">
            <label
              htmlFor="track-records-search"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#9BA5B7]"
            >
              Search Circuit or Record Holder
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6E788B]"
                aria-hidden="true"
              />
              <input
                id="track-records-search"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search circuit name, city, racer, or country code..."
                className="min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] py-2 pr-4 pl-10 text-sm text-[#F4F6FA] placeholder:text-[#6E788B] focus-visible:border-[#E10600] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              />
            </div>
          </div>

          <div className="sm:col-span-5">
            <label
              htmlFor="track-records-region"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#9BA5B7]"
            >
              Filter by Region / Tier
            </label>
            <select
              id="track-records-region"
              value={regionFilter}
              onChange={(event) => setRegionFilter(event.target.value as RegionFilter)}
              className="min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] px-3.5 text-sm text-[#F4F6FA] focus-visible:border-[#E10600] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <option value="all">All Regions &amp; Tiers</option>
              {TRACK_RECORD_REGIONS.map((region) => (
                <option key={region} value={region}>
                  {TRACK_RECORD_REGION_LABELS[region]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {filteredTracks.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#343D4E] bg-[#11141B] px-6 py-10 text-center">
          <Timer className="h-8 w-8 text-[#6E788B]" aria-hidden="true" />
          <h3 className="mt-3 text-base font-bold text-[#F4F6FA]">No Matching Circuits</h3>
          <p className="mt-1 text-sm text-[#9BA5B7]">
            No circuits matched your current stage, region, or search filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setStageFilter('all');
              setRegionFilter('all');
              setSearchQuery('');
            }}
            className="mt-4 inline-flex min-h-[44px] items-center rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] hover:bg-[#1E2430] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <article className="overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#242A36] bg-[#0D1016] text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7] sm:text-xs">
                  <th scope="col" className="px-2.5 py-2.5 sm:px-4 sm:py-3">
                    Rnd
                  </th>
                  <th scope="col" className="px-2.5 py-2.5 sm:px-4 sm:py-3">
                    Circuit &amp; Host
                  </th>
                  <th scope="col" className="hidden px-2.5 py-2.5 md:table-cell md:px-4 md:py-3">
                    Stage / Region
                  </th>
                  <th scope="col" className="px-2.5 py-2.5 sm:px-4 sm:py-3">
                    Record Holder
                  </th>
                  <th scope="col" className="px-2.5 py-2.5 text-right sm:px-4 sm:py-3">
                    Fastest Lap
                  </th>
                  <th scope="col" className="hidden px-2.5 py-2.5 text-right md:table-cell md:px-4 md:py-3">
                    Weather
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2330]">
                {filteredTracks.map((track) => {
                  const record = trackRecords[track.id];
                  const regionKey: TrackRecordRegion =
                    record?.region ?? track.regionId ?? track.stadiumTheme;
                  const holderCountry = record ? COUNTRY_BY_CODE[record.countryCode] : undefined;
                  const formattedTime = record ? formatTrackRecordTimeMs(record.fastestLapMs) : null;

                  return (
                    <tr
                      key={track.id}
                      data-testid={`track-record-row-${track.id}`}
                      className={record ? 'bg-[#171B24]/35' : 'bg-[#11141B]'}
                    >
                      <td className="tabular-nums px-2.5 py-2.5 font-mono text-xs font-bold text-[#9BA5B7] sm:px-4 sm:py-3">
                        R{String(track.globalRound).padStart(2, '0')}
                      </td>
                      <td className="px-2.5 py-2.5 sm:px-4 sm:py-3">
                        <p className="font-semibold text-[#F4F6FA]">{track.name}</p>
                        <p className="text-xs text-[#9BA5B7]">{track.hostLocation}</p>
                      </td>
                      <td className="hidden px-2.5 py-2.5 md:table-cell md:px-4 md:py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md border border-[#2C3342] bg-[#171B24] px-2 py-0.5 text-[11px] font-semibold text-[#F4F6FA]">
                            {STAGE_LABELS[track.stage]}
                          </span>
                          <span className="text-xs text-[#9BA5B7]">
                            {TRACK_RECORD_REGION_LABELS[regionKey]}
                          </span>
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 sm:px-4 sm:py-3">
                        {record ? (
                          <div className="flex items-center gap-2 sm:gap-2.5">
                            <MarbleSwatch
                              colors={holderCountry?.flagColors ?? FALLBACK_COLORS}
                              label={holderCountry?.name ?? record.countryCode}
                              code={record.countryCode}
                              pattern={holderCountry?.marblePattern}
                              size={24}
                            />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#F4F6FA]">{record.racerName}</p>
                              <p className="truncate font-mono text-[11px] text-[#9BA5B7]">
                                {holderCountry?.name ?? record.countryCode} ({record.countryCode})
                              </p>
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-[#6E788B]">No benchmark yet</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 text-right sm:px-4 sm:py-3">
                        {formattedTime ? (
                          <span className="tabular-nums whitespace-nowrap rounded-lg border border-violet-500/40 bg-violet-950/50 px-2 py-1 font-mono text-xs font-extrabold text-violet-200 sm:px-2.5">
                            {formattedTime}
                          </span>
                        ) : (
                          <span className="inline-flex rounded-lg border border-[#2C3342] bg-[#0D1016] px-2 py-1 text-xs font-semibold text-[#6E788B] sm:px-2.5">
                            Unset
                          </span>
                        )}
                      </td>
                      <td className="hidden px-2.5 py-2.5 text-right md:table-cell md:px-4 md:py-3">
                        {record ? (
                          <WeatherBadge weather={record.weather} />
                        ) : (
                          <span className="text-xs text-[#6E788B]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </article>
      )}
    </div>
  );
}
