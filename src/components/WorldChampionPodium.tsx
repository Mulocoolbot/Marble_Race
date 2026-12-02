import { memo } from 'react';
import { Award, Trophy } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../data/countries';
import type { CountryCode, FlagColors, GroupStanding } from '../types/tournament';
import { MarbleSwatch } from './MarbleSwatch';

const FALLBACK_FLAG_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

export interface WorldChampionPodiumProps {
  readonly worldChampionshipStanding: GroupStanding;
  readonly championCode: CountryCode;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
}

function formatPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}

export const WorldChampionPodium = memo(function WorldChampionPodium({
  worldChampionshipStanding,
  championCode,
  racerRoster,
}: WorldChampionPodiumProps) {
  const podiumRows = worldChampionshipStanding.rows.slice(0, 3);
  const championCountry = COUNTRY_BY_CODE[championCode];
  const championRacer = racerRoster?.[championCode];

  return (
    <section
      aria-label="World Champion Podium"
      className="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200/80 pb-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>World Champion Podium — Season Complete (70/70)</span>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-zinc-900">
            World Champion: {championCountry?.name ?? championCode} ({championCode})
          </h2>
          {championRacer ? (
            <p className="text-sm font-medium text-zinc-600">Driver: {championRacer}</p>
          ) : null}
        </div>

        <span className="tabular-nums rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-3.5 py-2 text-xs font-semibold text-zinc-700">
          {worldChampionshipStanding.completedRaces} / {worldChampionshipStanding.totalRaces} Final
          Races
        </span>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        {podiumRows.map((row) => {
          const country = COUNTRY_BY_CODE[row.countryCode];
          const countryName = country?.name ?? row.countryCode;
          const colors = country?.flagColors ?? FALLBACK_FLAG_COLORS;
          const racerName = racerRoster?.[row.countryCode];
          const isChampion = row.rank === 1;

          return (
            <article
              key={row.countryCode}
              aria-label={`Podium #${row.rank}: ${countryName}`}
              className={`flex flex-col justify-between rounded-2xl border p-5 ${
                isChampion
                  ? 'border-red-600 bg-red-50/30 shadow-[0_1px_2px_rgba(220,38,38,0.12)]'
                  : 'border-zinc-200/80 bg-[#FAFAFA]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <MarbleSwatch
                    colors={colors}
                    label={countryName}
                    code={row.countryCode}
                    pattern={country?.marblePattern}
                    size={48}
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`tabular-nums rounded-md px-2 py-0.5 text-xs font-bold ${
                          isChampion
                            ? 'bg-red-600 text-white'
                            : 'bg-zinc-200/80 text-zinc-800'
                        }`}
                      >
                        #{row.rank}
                      </span>
                      <span className="font-mono text-xs font-semibold text-zinc-500">
                        {row.countryCode}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-zinc-900">{countryName}</h3>
                    {racerName ? (
                      <p className="text-xs font-medium text-zinc-600">{racerName}</p>
                    ) : null}
                  </div>
                </div>
                {isChampion ? (
                  <Trophy className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
                ) : (
                  <Award className="h-5 w-5 shrink-0 text-zinc-500" aria-hidden="true" />
                )}
              </div>

              <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-zinc-200/80 pt-3 text-xs">
                <div>
                  <dt className="text-zinc-500">Points</dt>
                  <dd className="tabular-nums font-bold text-zinc-900">
                    {formatPoints(row.points)}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Wins</dt>
                  <dd className="tabular-nums font-bold text-zinc-900">{row.wins}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Podiums</dt>
                  <dd className="tabular-nums font-bold text-zinc-900">{row.podiums}</dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>
    </section>
  );
});
