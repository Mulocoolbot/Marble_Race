import { memo } from 'react';
import { COUNTRY_BY_CODE } from '../data/countries';
import type { CountryCode, FlagColors, GroupStanding, StandingRow } from '../types/tournament';
import { MarbleSwatch } from './MarbleSwatch';

const FALLBACK_FLAG_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

export interface StandingsTableProps {
  readonly standing: GroupStanding;
  readonly directQualifierCount: number;
  readonly playoffRange?: readonly [number, number];
  readonly fastestLapHighlightCode?: CountryCode | null;
  readonly fastestLapWinnerCode?: CountryCode | null;
  readonly isOverflowBonus?: boolean;
  readonly isWorldChampionship?: boolean;
  readonly subtitle?: string;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
}

type ZoneKind = 'direct' | 'playoff' | 'fastest_lap' | 'eliminated';

const LEGACY_LABEL_MAP: Readonly<Record<string, string>> = {
  'Final Afrika': 'Africa Final',
  'Final Americas & Oseania': 'Americas & Oceania Final',
  'Final Asia': 'Asia Final',
  'Final Eropa': 'Europe Final',
};

function normalizeStandingLabel(label: string): string {
  if (label.startsWith('Grup ')) {
    return `Group ${label.slice(5)}`;
  }
  return LEGACY_LABEL_MAP[label] ?? label;
}

function formatPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}

function resolveRowZone(
  row: StandingRow,
  directQualifierCount: number,
  playoffRange?: readonly [number, number],
  fastestLapHighlightCode?: CountryCode | null,
): ZoneKind {
  if (fastestLapHighlightCode && row.countryCode === fastestLapHighlightCode) {
    return 'fastest_lap';
  }
  if (row.rank <= directQualifierCount) {
    return 'direct';
  }
  if (playoffRange && row.rank >= playoffRange[0] && row.rank <= playoffRange[1]) {
    return 'playoff';
  }
  return 'eliminated';
}

function getZoneMeta(
  zone: ZoneKind,
  rank: number,
  isWorldChampionship: boolean,
  isOverflowBonus: boolean,
): {
  readonly rowClass: string;
  readonly badgeClass: string;
  readonly label: string;
} {
  switch (zone) {
    case 'direct':
      return {
        rowClass: 'bg-emerald-950/25 border-l-2 border-l-emerald-500',
        badgeClass: 'border border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
        label: isWorldChampionship ? `Podium #${rank}` : 'Qualified',
      };
    case 'playoff':
      return {
        rowClass: 'bg-amber-950/20 border-l-2 border-l-amber-400',
        badgeClass: 'border border-amber-400/35 bg-amber-500/15 text-amber-300',
        label: 'Play-off',
      };
    case 'fastest_lap':
      return {
        rowClass: 'bg-violet-950/30 border-l-2 border-l-violet-400',
        badgeClass: 'border border-violet-400/40 bg-violet-500/20 text-violet-200',
        label: isOverflowBonus ? 'FL Bonus (Overflow)' : 'FL Bonus',
      };
    case 'eliminated':
      return {
        rowClass: 'bg-[#11141B]',
        badgeClass: 'border border-[#2C3342] bg-[#171B24] text-[#9BA5B7]',
        label: isWorldChampionship ? 'Finished' : 'Eliminated',
      };
  }
}

export const StandingsTable = memo(function StandingsTable({
  standing,
  directQualifierCount,
  playoffRange,
  fastestLapHighlightCode = null,
  fastestLapWinnerCode = null,
  isOverflowBonus = false,
  isWorldChampionship = false,
  subtitle,
  racerRoster,
}: StandingsTableProps) {
  const displayLabel = normalizeStandingLabel(standing.label);

  return (
    <article
      aria-label={`${displayLabel} Standings`}
      className="flex flex-col overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242A36] bg-[#0D1016] px-4 py-3 sm:px-5 sm:py-4">
        <div className="min-w-0">
          <h3 className="truncate text-base font-extrabold italic tracking-tight text-[#F4F6FA]">
            {displayLabel}
          </h3>
          <p className="text-xs text-[#9BA5B7]">
            {subtitle ?? `${standing.participantCodes.length} Entries`}
          </p>
        </div>
        <span className="tabular-nums shrink-0 rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-bold text-[#F4F6FA]">
          {standing.completedRaces} / {standing.totalRaces} Races
        </span>
      </div>

      {standing.rows.length === 0 ? (
        <div className="p-6 text-center text-sm text-[#9BA5B7]">
          No standings data recorded for this group yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#242A36] bg-[#0D1016] text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7] sm:text-xs">
                <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                  #
                </th>
                <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                  Country
                </th>
                <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                  Pts
                </th>
                <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell sm:px-3 sm:py-2.5">
                  Races
                </th>
                <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                  Wins
                </th>
                <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                  FL
                </th>
                <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell sm:px-3 sm:py-2.5">
                  DNF
                </th>
                <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                  Zone
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D2330]">
              {standing.rows.map((row) => {
                const country = COUNTRY_BY_CODE[row.countryCode];
                const countryName = country?.name ?? row.countryCode;
                const colors = country?.flagColors ?? FALLBACK_FLAG_COLORS;
                const racerName = racerRoster?.[row.countryCode];
                const zone = resolveRowZone(
                  row,
                  directQualifierCount,
                  playoffRange,
                  fastestLapHighlightCode,
                );
                const zoneMeta = getZoneMeta(
                  zone,
                  row.rank,
                  isWorldChampionship,
                  isOverflowBonus,
                );
                const isTopFlOwner =
                  fastestLapWinnerCode !== null && row.countryCode === fastestLapWinnerCode;

                return (
                  <tr key={row.countryCode} className={zoneMeta.rowClass}>
                    <td className="tabular-nums px-2 py-2 font-bold text-[#F4F6FA] sm:px-3 sm:py-2.5">
                      {row.rank}
                    </td>
                    <td className="px-2 py-2 sm:px-3 sm:py-2.5">
                      <div className="flex items-center gap-2 sm:gap-2.5">
                        <MarbleSwatch
                          colors={colors}
                          label={countryName}
                          code={row.countryCode}
                          pattern={country?.marblePattern}
                          size={24}
                        />
                        <div className="min-w-0 max-w-[140px] sm:max-w-none">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-semibold text-[#F4F6FA]">
                              {countryName}
                            </span>
                            <span className="font-mono text-xs text-[#9BA5B7]">
                              {row.countryCode}
                            </span>
                            {isTopFlOwner && (
                              <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                Most FL
                              </span>
                            )}
                          </div>
                          {racerName ? (
                            <p className="truncate text-[11px] text-[#9BA5B7]">{racerName}</p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right font-extrabold text-[#F4F6FA] sm:px-3 sm:py-2.5">
                      {formatPoints(row.points)}
                    </td>
                    <td className="tabular-nums hidden px-2 py-2 text-right text-[#9BA5B7] sm:table-cell sm:px-3 sm:py-2.5">
                      {row.racesCompleted}
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right text-[#9BA5B7] sm:px-3 sm:py-2.5">
                      {row.wins}
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right text-[#9BA5B7] sm:px-3 sm:py-2.5">
                      {row.fastestLaps}
                    </td>
                    <td className="tabular-nums hidden px-2 py-2 text-right text-[#9BA5B7] sm:table-cell sm:px-3 sm:py-2.5">
                      {row.dnfCount}
                    </td>
                    <td className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                      <span
                        className={`inline-block whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-semibold sm:text-xs ${zoneMeta.badgeClass}`}
                      >
                        {zoneMeta.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-4 border-t border-[#242A36] bg-[#0D1016] px-5 py-3 text-xs text-[#9BA5B7]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden="true" />
          <span>{isWorldChampionship ? 'Podium (#1–#3)' : 'Direct Qualifier'}</span>
        </span>
        {playoffRange && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" aria-hidden="true" />
            <span>Play-off Zone (#{playoffRange[0]}–#{playoffRange[1]})</span>
          </span>
        )}
        {fastestLapHighlightCode && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-400" aria-hidden="true" />
            <span>Fastest Lap Bonus Contender / Recipient</span>
          </span>
        )}
      </div>
    </article>
  );
});
