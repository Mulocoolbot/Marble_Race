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
        rowClass: 'bg-emerald-50/40',
        badgeClass: 'bg-emerald-100 text-emerald-800',
        label: isWorldChampionship ? `Podium #${rank}` : 'Qualified',
      };
    case 'playoff':
      return {
        rowClass: 'bg-amber-50/45',
        badgeClass: 'bg-amber-100 text-amber-800',
        label: 'Play-off',
      };
    case 'fastest_lap':
      return {
        rowClass: 'bg-violet-50/50',
        badgeClass: 'bg-violet-100 text-violet-800',
        label: isOverflowBonus ? 'FL Bonus (Overflow)' : 'FL Bonus',
      };
    case 'eliminated':
      return {
        rowClass: 'bg-white',
        badgeClass: 'bg-zinc-100 text-zinc-600',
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
      className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 px-5 py-4">
        <div>
          <h3 className="text-base font-bold tracking-tight text-zinc-900">{displayLabel}</h3>
          <p className="text-xs text-zinc-500">
            {subtitle ?? `${standing.participantCodes.length} Entries`}
          </p>
        </div>
        <span className="tabular-nums rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-800">
          {standing.completedRaces} / {standing.totalRaces} Races
        </span>
      </div>

      {standing.rows.length === 0 ? (
        <div className="p-6 text-center text-sm text-zinc-500">
          No standings data recorded for this group yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200/80 bg-[#FAFAFA] text-xs font-semibold uppercase tracking-wide text-zinc-500">
                <th scope="col" className="px-3 py-2.5">
                  #
                </th>
                <th scope="col" className="px-3 py-2.5">
                  Country
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Pts
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Races
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Wins
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  FL
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  DNF
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Zone
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70">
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
                    <td className="tabular-nums px-3 py-2.5 font-semibold text-zinc-700">
                      {row.rank}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <MarbleSwatch
                          colors={colors}
                          label={countryName}
                          code={row.countryCode}
                          pattern={country?.marblePattern}
                          size={24}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-medium text-zinc-900">
                              {countryName}
                            </span>
                            <span className="font-mono text-xs text-zinc-500">
                              {row.countryCode}
                            </span>
                            {isTopFlOwner && (
                              <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800">
                                Most FL
                              </span>
                            )}
                          </div>
                          {racerName ? (
                            <p className="truncate text-[11px] text-zinc-500">{racerName}</p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-zinc-900">
                      {formatPoints(row.points)}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-zinc-600">
                      {row.racesCompleted}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-zinc-600">
                      {row.wins}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-zinc-600">
                      {row.fastestLaps}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-zinc-600">
                      {row.dnfCount}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={`inline-block whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-semibold ${zoneMeta.badgeClass}`}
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

      <div className="flex flex-wrap items-center gap-4 border-t border-zinc-200/80 bg-[#FAFAFA] px-5 py-3 text-xs text-zinc-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
          <span>{isWorldChampionship ? 'Podium (#1–#3)' : 'Direct Qualifier'}</span>
        </span>
        {playoffRange && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
            <span>Play-off Zone (#{playoffRange[0]}–#{playoffRange[1]})</span>
          </span>
        )}
        {fastestLapHighlightCode && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-500" aria-hidden="true" />
            <span>Fastest Lap Bonus Contender / Recipient</span>
          </span>
        )}
      </div>
    </article>
  );
});
