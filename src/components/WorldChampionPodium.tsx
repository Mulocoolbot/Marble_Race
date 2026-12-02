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
      className="relative overflow-hidden rounded-2xl border border-[#E10600]/60 bg-[#11141B] p-6 shadow-[0_12px_36px_rgba(225,6,0,0.16)] sm:p-8"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#E10600]"
      />
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#242A36] pb-5">
        <div className="space-y-1.5">
          <div className="mgp-skew-pill inline-flex items-center bg-[#E10600] px-3 py-1 text-xs font-bold text-white">
            <span className="inline-flex items-center gap-1.5">
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>World Champion Podium — Season Complete (70/70)</span>
            </span>
          </div>
          <h2 className="text-2xl font-extrabold italic tracking-tight text-[#F4F6FA]">
            World Champion: {championCountry?.name ?? championCode} ({championCode})
          </h2>
          {championRacer ? (
            <p className="text-sm font-medium text-[#9BA5B7]">Driver: {championRacer}</p>
          ) : null}
        </div>

        <span className="tabular-nums rounded-xl border border-[#2C3342] bg-[#0D1016] px-3.5 py-2 text-xs font-bold text-[#F4F6FA]">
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
                  ? 'border-[#E10600] bg-[#171B24] shadow-[0_0_24px_rgba(225,6,0,0.18)]'
                  : 'border-[#242A36] bg-[#0D1016]'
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
                            ? 'bg-[#E10600] text-white'
                            : 'bg-[#242A36] text-[#F4F6FA]'
                        }`}
                      >
                        #{row.rank}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#9BA5B7]">
                        {row.countryCode}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-[#F4F6FA]">{countryName}</h3>
                    {racerName ? (
                      <p className="text-xs font-medium text-[#9BA5B7]">{racerName}</p>
                    ) : null}
                  </div>
                </div>
                {isChampion ? (
                  <Trophy className="h-5 w-5 shrink-0 text-[#E10600]" aria-hidden="true" />
                ) : (
                  <Award className="h-5 w-5 shrink-0 text-[#9BA5B7]" aria-hidden="true" />
                )}
              </div>

              <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-[#242A36] pt-3 text-xs">
                <div>
                  <dt className="text-[#9BA5B7]">Points</dt>
                  <dd className="tabular-nums font-extrabold text-[#F4F6FA]">
                    {formatPoints(row.points)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#9BA5B7]">Wins</dt>
                  <dd className="tabular-nums font-extrabold text-[#F4F6FA]">{row.wins}</dd>
                </div>
                <div>
                  <dt className="text-[#9BA5B7]">Podiums</dt>
                  <dd className="tabular-nums font-extrabold text-[#F4F6FA]">{row.podiums}</dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>
    </section>
  );
});
