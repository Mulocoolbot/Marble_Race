import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Sparkles, Trophy } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../data/countries';
import {
  createPodiumScene,
  isWebGLAvailable,
  type PodiumWinnerEntry,
} from '../racing3d/podiumScene';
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

const PODIUM_DISPLAY_ORDER: ReadonlyArray<1 | 2 | 3> = [2, 1, 3];

export const WorldChampionPodium = memo(function WorldChampionPodium({
  worldChampionshipStanding,
  championCode,
  racerRoster,
}: WorldChampionPodiumProps) {
  const podiumRows = useMemo(
    () => worldChampionshipStanding.rows.slice(0, 3),
    [worldChampionshipStanding.rows],
  );
  const championCountry = COUNTRY_BY_CODE[championCode];
  const championRacer = racerRoster?.[championCode];

  const podiumWinners = useMemo<readonly PodiumWinnerEntry[]>(
    () =>
      podiumRows
        .filter((row): row is typeof row & { rank: 1 | 2 | 3 } => row.rank >= 1 && row.rank <= 3)
        .map((row) => {
          const country = COUNTRY_BY_CODE[row.countryCode];
          return {
            rank: row.rank,
            countryCode: row.countryCode,
            iso2: country?.iso2,
            countryName: country?.name ?? row.countryCode,
            racerName: racerRoster?.[row.countryCode],
            flagColors: country?.flagColors ?? FALLBACK_FLAG_COLORS,
            marblePattern: country?.marblePattern ?? 'split',
            points: row.points,
          };
        }),
    [podiumRows, racerRoster],
  );

  const podiumKey = podiumWinners
    .map((w) => `${w.rank}:${w.countryCode}:${w.points}:${w.racerName ?? ''}`)
    .join('|');

  const podiumWinnersRef = useRef<readonly PodiumWinnerEntry[]>(podiumWinners);
  podiumWinnersRef.current = podiumWinners;

  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(() => !isWebGLAvailable());

  useEffect(() => {
    const container = stageViewportRef.current;
    const winners = podiumWinnersRef.current;
    if (!container || winners.length === 0) {
      setWebglUnavailable(true);
      return undefined;
    }

    const controller = createPodiumScene({
      container,
      winners,
      onError: () => {
        setWebglUnavailable(true);
      },
    });

    if (!controller) {
      setWebglUnavailable(true);
      return undefined;
    }

    setWebglUnavailable(false);
    return () => {
      controller.dispose();
    };
  }, [podiumKey]);

  const champColors = championCountry?.flagColors ?? FALLBACK_FLAG_COLORS;

  return (
    <section
      aria-label="World Champion Podium"
      className="relative overflow-hidden rounded-2xl border border-[#E10600]/60 bg-[#11141B] p-4 shadow-[0_12px_36px_rgba(225,6,0,0.16)] sm:p-8"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#E10600]"
      />
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#242A36] pb-5">
        <div className="min-w-0 space-y-1.5">
          <div className="mgp-skew-pill inline-flex max-w-full items-center bg-[#E10600] px-3 py-1 text-[11px] font-bold text-white sm:text-xs">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Trophy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">World Champion Podium — Season Complete (70/70)</span>
            </span>
          </div>
          <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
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

      {/* Interactive 3D Podium Ceremony Stage (with clean headless/no-WebGL fallback) */}
      <div className="relative mt-5 overflow-hidden rounded-2xl border border-[#242A36] bg-[#090B10]">
        <div
          ref={stageViewportRef}
          data-testid="podium-3d-viewport"
          className="h-[250px] w-full sm:h-[330px] lg:h-[370px]"
        />

        <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
          <span className="mgp-skew-pill inline-flex bg-[#0D1016]/90 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#F4F6FA] ring-1 ring-[#2C3342]">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3 w-3 text-amber-300" aria-hidden="true" />
              <span>3D Championship Ceremony</span>
            </span>
          </span>
          <span className="rounded-lg border border-[#2C3342] bg-[#0D1016]/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#9BA5B7]">
            MotoGP Podium Stage
          </span>
        </div>

        {webglUnavailable && (
          <div
            data-testid="podium-fallback-stage"
            className="absolute inset-0 flex flex-col justify-end bg-[#090B10] px-4 pt-12 pb-5 sm:px-8"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none mb-3 flex items-center justify-center gap-1.5"
            >
              {champColors.map((hex, i) => (
                <span
                  key={`${hex}-${i}`}
                  style={{ backgroundColor: hex }}
                  className="h-1.5 w-10 rounded-full opacity-85"
                />
              ))}
            </div>

            <div className="mx-auto grid w-full max-w-xl grid-cols-3 items-end gap-2 sm:gap-4">
              {PODIUM_DISPLAY_ORDER.map((rank) => {
                const winner = podiumWinners.find((w) => w.rank === rank);
                if (!winner) return <div key={rank} />;
                const heightCls =
                  rank === 1 ? 'h-28 sm:h-36' : rank === 2 ? 'h-20 sm:h-24' : 'h-14 sm:h-18';
                const borderCls =
                  rank === 1
                    ? 'border-amber-400/80 bg-[#171B24]'
                    : rank === 2
                      ? 'border-slate-300/60 bg-[#11141B]'
                      : 'border-amber-600/60 bg-[#11141B]';
                const badgeCls =
                  rank === 1
                    ? 'bg-amber-400 text-[#0A0C10]'
                    : rank === 2
                      ? 'bg-slate-200 text-[#0A0C10]'
                      : 'bg-amber-600 text-white';

                return (
                  <div key={rank} className="flex flex-col items-center">
                    <div className="mb-2 flex flex-col items-center">
                      <MarbleSwatch
                        colors={winner.flagColors}
                        label={winner.countryName}
                        code={winner.countryCode}
                        pattern={winner.marblePattern}
                        size={rank === 1 ? 52 : 42}
                      />
                      <span className="mt-1 font-mono text-xs font-extrabold text-[#F4F6FA]">
                        {winner.countryCode}
                      </span>
                    </div>
                    <div
                      className={`flex w-full flex-col items-center justify-center rounded-t-xl border-x border-t ${heightCls} ${borderCls}`}
                    >
                      <span
                        className={`tabular-nums rounded-md px-2 py-0.5 text-xs font-extrabold ${badgeCls}`}
                      >
                        #{rank}
                      </span>
                      <span className="tabular-nums mt-1 text-[11px] font-bold text-[#9BA5B7]">
                        {formatPoints(winner.points)} pts
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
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
                <div className="flex min-w-0 items-center gap-3">
                  <MarbleSwatch
                    colors={colors}
                    label={countryName}
                    code={row.countryCode}
                    pattern={country?.marblePattern}
                    size={48}
                  />
                  <div className="min-w-0">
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
                    <h3 className="mt-1 truncate text-base font-bold text-[#F4F6FA]">
                      {countryName}
                    </h3>
                    {racerName ? (
                      <p className="truncate text-xs font-medium text-[#9BA5B7]">{racerName}</p>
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
