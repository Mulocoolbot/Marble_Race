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
}

type ZoneKind = 'direct' | 'playoff' | 'fastest_lap' | 'eliminated';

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
        label: isWorldChampionship ? `Podium #${rank}` : 'Lolos Langsung',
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
        label: isOverflowBonus ? 'Bonus FL (Overflow)' : 'Bonus FL',
      };
    case 'eliminated':
      return {
        rowClass: 'bg-white',
        badgeClass: 'bg-zinc-100 text-zinc-600',
        label: isWorldChampionship ? 'Finis' : 'Tereliminasi',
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
}: StandingsTableProps) {
  return (
    <article
      aria-label={`Klasemen ${standing.label}`}
      className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 px-5 py-4">
        <div>
          <h3 className="text-base font-bold tracking-tight text-zinc-900">{standing.label}</h3>
          <p className="text-xs text-zinc-500">
            {subtitle ?? `${standing.participantCodes.length} Peserta`}
          </p>
        </div>
        <span className="tabular-nums rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-800">
          {standing.completedRaces} / {standing.totalRaces} Balapan
        </span>
      </div>

      {standing.rows.length === 0 ? (
        <div className="p-6 text-center text-sm text-zinc-500">
          Belum ada data klasemen untuk grup ini.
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
                  Negara
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Poin
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Balap
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Menang
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  FL
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  DNF
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Zona
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70">
              {standing.rows.map((row) => {
                const country = COUNTRY_BY_CODE[row.countryCode];
                const countryName = country?.name ?? row.countryCode;
                const colors = country?.flagColors ?? FALLBACK_FLAG_COLORS;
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
                        <MarbleSwatch colors={colors} label={countryName} size={24} />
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
                                FL Terbanyak
                              </span>
                            )}
                          </div>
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
          <span>{isWorldChampionship ? 'Podium (#1–#3)' : 'Lolos Langsung'}</span>
        </span>
        {playoffRange && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
            <span>Zona Play-off (#{playoffRange[0]}–#{playoffRange[1]})</span>
          </span>
        )}
        {fastestLapHighlightCode && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-500" aria-hidden="true" />
            <span>Kandidat / Penerima Bonus Fastest Lap</span>
          </span>
        )}
      </div>
    </article>
  );
});
