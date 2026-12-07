import { useEffect, useState } from 'react';
import { CloudLightning, CloudRain, Flag, Play, Sun, Wind } from 'lucide-react';
import { primeRaceAudioOnGesture } from '../../audio/raceAudioEngine';
import { COUNTRY_BY_CODE } from '../../data/countries';
import { getTrackForRace } from '../../racing3d/tracks';
import { normalizeLiveWeather, type LiveWeatherType } from '../../racing3d/weatherSystem';
import { getAssetPreloader, type Stage2RacePrepState } from '../../services/assetPreloader';
import type {
  CountryCode,
  FlagColors,
  GroupStanding,
  RaceRecord,
} from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';
import { TopRightBackButton } from '../TopRightBackButton';
import {
  formatBroadcastPoints,
  formatBroadcastRaceTitle,
  type StandingQuotaConfig,
} from './roundStandingsHelpers';

export interface PreRoundStandingsViewProps {
  readonly race: RaceRecord;
  readonly standing: GroupStanding;
  readonly quota: StandingQuotaConfig;
  readonly weather: LiveWeatherType;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly totalLaps?: number;
  readonly onProceedToRace: () => void;
  readonly onBackToHub: () => void;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

function WeatherBadgeIcon({ weather }: { readonly weather: LiveWeatherType }) {
  if (weather === 'rain') return <CloudRain className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />;
  if (weather === 'windy') return <Wind className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />;
  if (weather === 'storm') return <CloudLightning className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />;
  return <Sun className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />;
}

export function PreRoundStandingsView({
  race,
  standing,
  quota,
  weather,
  racerRoster,
  totalLaps = 10,
  onProceedToRace,
  onBackToHub,
}: PreRoundStandingsViewProps) {
  const track = getTrackForRace(race);
  const liveWeather = normalizeLiveWeather(weather);
  const cutoffRowRank = quota.directQualifierCount;
  const playoffEndRank = quota.playoffRange?.[1] ?? null;

  const [prepState, setPrepState] = useState<Stage2RacePrepState>(() =>
    getAssetPreloader().getSnapshot().stage2,
  );

  useEffect(() => {
    let active = true;
    const participantCodes =
      race.participantCodes.length > 0
        ? race.participantCodes
        : standing.rows.map((r) => r.countryCode);

    void getAssetPreloader()
      .prewarmRaceAssets({ race, participantCodes })
      .then((nextState) => {
        if (active) {
          setPrepState(nextState);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [race, standing.rows]);

  return (
    <section
      aria-label="Pre-Round Overall Standings"
      data-testid="pre-round-standings-view"
      className="space-y-6"
    >
      <header className="relative overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                <span className="tabular-nums">Pre-Round Standings • Round {race.globalRound}/70</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-semibold capitalize text-[#F4F6FA]">
                <WeatherBadgeIcon weather={liveWeather} />
                <span>{liveWeather}</span>
              </span>
              <span className="tabular-nums inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-bold text-[#F4F6FA]">
                <Flag className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
                <span>{totalLaps} Laps</span>
              </span>
              <span
                data-testid="stage2-asset-prep-badge"
                className={`tabular-nums inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  prepState.status === 'ready' && prepState.raceId === race.id
                    ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                    : 'border-[#2C3342] bg-[#171B24] text-[#9BA5B7]'
                }`}
              >
                <span>
                  {prepState.status === 'ready' && prepState.raceId === race.id
                    ? `Track & ${prepState.flagsReady} Flags Ready`
                    : 'Preparing Track & Flags...'}
                </span>
              </span>
            </div>

            <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
              {formatBroadcastRaceTitle(race)}
            </h2>
            <p className="text-xs text-[#9BA5B7]">
              Circuit: <strong className="text-[#F4F6FA]">{track.name}</strong> ({track.hostLocation})
              {' • '}
              {quota.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                primeRaceAudioOnGesture();
                onProceedToRace();
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Enter 3D Track Opening</span>
            </button>

            <TopRightBackButton label="Back" onClick={onBackToHub} />
          </div>
        </div>
      </header>

      <article className="overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242A36] bg-[#0D1016] px-5 py-3.5">
          <div>
            <h3 className="text-sm font-extrabold uppercase tracking-[0.14em] text-[#F4F6FA]">
              {standing.label} — Current Overall Classification
            </h3>
            <p className="text-xs text-[#9BA5B7]">{quota.subtitle}</p>
          </div>
          <span className="tabular-nums rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-bold text-[#F4F6FA]">
            {standing.completedRaces} / {standing.totalRaces} Races Completed
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#242A36] bg-[#0D1016] text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7] sm:text-xs">
                <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                  #
                </th>
                <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                  Racer &amp; Country
                </th>
                <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                  Pts
                </th>
                <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell sm:px-3 sm:py-2.5">
                  Races
                </th>
                <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell sm:px-3 sm:py-2.5">
                  Wins
                </th>
                <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell sm:px-3 sm:py-2.5">
                  FL
                </th>
                <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                  Zone
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D2330]">
              {standing.rows.flatMap((row) => {
                const country = COUNTRY_BY_CODE[row.countryCode];
                const countryName = country?.name ?? row.countryCode;
                const racerName = racerRoster?.[row.countryCode] ?? countryName;
                const colors = country?.flagColors ?? FALLBACK_COLORS;
                const isDirect = row.rank <= cutoffRowRank;
                const isPlayoff =
                  quota.playoffRange !== undefined &&
                  row.rank >= quota.playoffRange[0] &&
                  row.rank <= quota.playoffRange[1];

                const zoneLabel = isDirect
                  ? quota.isWorldChampionship
                    ? `Podium #${row.rank}`
                    : 'Qualify Zone'
                  : isPlayoff
                    ? 'Play-off Zone'
                    : quota.isWorldChampionship
                      ? 'Contender'
                      : 'Elimination';

                const zoneBadgeClass = isDirect
                  ? 'border border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                  : isPlayoff
                    ? 'border border-amber-400/35 bg-amber-500/15 text-amber-300'
                    : 'border border-[#2C3342] bg-[#171B24] text-[#9BA5B7]';

                const rows = [
                  <tr
                    key={row.countryCode}
                    className={
                      isDirect
                        ? 'border-l-2 border-l-emerald-500 bg-emerald-950/20'
                        : isPlayoff
                          ? 'border-l-2 border-l-amber-400 bg-amber-950/15'
                          : 'bg-[#11141B]'
                    }
                  >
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
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold text-[#F4F6FA]">
                              {racerName}
                            </span>
                            <span className="font-mono text-xs text-[#9BA5B7]">
                              {row.countryCode}
                            </span>
                          </div>
                          {racerRoster?.[row.countryCode] && (
                            <p className="truncate text-[11px] text-[#9BA5B7]">{countryName}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="tabular-nums px-2 py-2 text-right font-extrabold text-[#F4F6FA] sm:px-3 sm:py-2.5">
                      {formatBroadcastPoints(row.points)}
                    </td>
                    <td className="tabular-nums hidden px-2 py-2 text-right text-[#9BA5B7] sm:table-cell sm:px-3 sm:py-2.5">
                      {row.racesCompleted}
                    </td>
                    <td className="tabular-nums hidden px-2 py-2 text-right text-[#9BA5B7] sm:table-cell sm:px-3 sm:py-2.5">
                      {row.wins}
                    </td>
                    <td className="tabular-nums hidden px-2 py-2 text-right text-[#9BA5B7] sm:table-cell sm:px-3 sm:py-2.5">
                      {row.fastestLaps}
                    </td>
                    <td className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                      <span
                        className={`inline-block whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-semibold sm:text-xs ${zoneBadgeClass}`}
                      >
                        {zoneLabel}
                      </span>
                    </td>
                  </tr>,
                ];

                if (row.rank === cutoffRowRank && row.rank < standing.rows.length) {
                  rows.push(
                    <tr
                      key={`cutoff-direct-${row.rank}`}
                      data-testid="qualification-cutoff-line"
                      className="bg-emerald-950/35"
                    >
                      <td
                        colSpan={7}
                        className="border-y border-dashed border-emerald-400/70 px-3 py-1.5 text-center text-[11px] font-extrabold uppercase tracking-[0.18em] text-emerald-300"
                      >
                        {quota.isWorldChampionship
                          ? `Podium Cutoff — Top ${cutoffRowRank}`
                          : `Qualification Line — Top ${cutoffRowRank} Advance`}
                      </td>
                    </tr>,
                  );
                } else if (
                  playoffEndRank !== null &&
                  row.rank === playoffEndRank &&
                  row.rank < standing.rows.length
                ) {
                  rows.push(
                    <tr
                      key={`cutoff-playoff-${row.rank}`}
                      className="bg-amber-950/30"
                    >
                      <td
                        colSpan={7}
                        className="border-y border-dashed border-amber-400/60 px-3 py-1.5 text-center text-[11px] font-extrabold uppercase tracking-[0.18em] text-amber-300"
                      >
                        Play-off Cutoff — Top {playoffEndRank}
                      </td>
                    </tr>,
                  );
                }

                return rows;
              })}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}
