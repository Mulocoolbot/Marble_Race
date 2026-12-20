import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Award, Trophy } from 'lucide-react';
import { getAnthemEngine } from '../../audio/anthemEngine';
import {
  DEFAULT_TRANSITION_MAX_WAIT_MS,
  DEFAULT_TRANSITION_MIN_BUFFER_MS,
  getGlobalCommentatorController,
} from '../../audio/commentatorEngine';
import { COUNTRY_BY_CODE } from '../../data/countries';
import {
  createPodiumScene,
  isWebGLAvailable,
  type PodiumWinnerEntry,
} from '../../racing3d/podiumScene';
import { getTrackForRace } from '../../racing3d/tracks';
import { useAudioSettingsSlice } from '../../store/useGameStore';
import type { CountryCode, FlagColors, RaceRecord } from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';
import { formatBroadcastPoints, formatBroadcastRaceTitle } from './roundStandingsHelpers';

export interface PodiumFinishTiming {
  readonly finishTimeSec: number | null;
  readonly gapToLeaderSec: number | null;
}

export interface RacePodiumCeremonyViewProps {
  readonly race: RaceRecord;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly finishTimings?: Readonly<Record<CountryCode, PodiumFinishTiming>>;
  readonly autoAdvanceMs?: number | null;
  readonly isLoading?: boolean;
  readonly errorMessage?: string | null;
  readonly onBeforeContinue?: () => Promise<void>;
  readonly onContinue: () => void;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];
const PODIUM_DISPLAY_ORDER: ReadonlyArray<1 | 2 | 3> = [2, 1, 3];

function formatFinishClockSec(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const mins = Math.floor(totalMs / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function RacePodiumCeremonyView({
  race,
  racerRoster,
  finishTimings,
  autoAdvanceMs = 12_000,
  isLoading = false,
  errorMessage = null,
  onBeforeContinue,
  onContinue,
}: RacePodiumCeremonyViewProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const advancingRef = useRef(false);
  const { audioSettings } = useAudioSettingsSlice();
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(() => !isWebGLAvailable());
  const track = useMemo(() => getTrackForRace(race), [race]);

  const handleContinueGuarded = useCallback(() => {
    if (advancingRef.current) return;
    const globalCommentator = getGlobalCommentatorController();
    const shouldWait = Boolean(onBeforeContinue) || globalCommentator.getState().isSpeaking;
    if (!shouldWait) {
      onContinue();
      return;
    }
    advancingRef.current = true;
    const guard = onBeforeContinue
      ? onBeforeContinue()
      : globalCommentator.waitForCurrentUtteranceToFinish({
          minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
          maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
        });
    void guard
      .catch(() => undefined)
      .then(() => {
        advancingRef.current = false;
        onContinue();
      });
  }, [onBeforeContinue, onContinue]);

  const winners = useMemo<readonly PodiumWinnerEntry[]>(() => {
    const finishOrder = race.result?.finishOrder ?? [];
    const top3 = finishOrder.slice(0, 3);
    return top3.map((code, idx) => {
      const rank = (idx + 1) as 1 | 2 | 3;
      const country = COUNTRY_BY_CODE[code];
      const timing = finishTimings?.[code];
      const pts = race.pointsAwarded[code] ?? 0;

      let finishTimeLabel = `+${formatBroadcastPoints(pts)} pts`;
      if (rank === 1 && typeof timing?.finishTimeSec === 'number') {
        finishTimeLabel = formatFinishClockSec(timing.finishTimeSec);
      } else if (rank > 1 && typeof timing?.gapToLeaderSec === 'number') {
        finishTimeLabel = `+${timing.gapToLeaderSec.toFixed(3)}s`;
      } else if (rank === 1) {
        finishTimeLabel = 'RACE WINNER';
      }

      return {
        rank,
        countryCode: code,
        iso2: country?.iso2,
        countryName: country?.name ?? code,
        racerName: racerRoster?.[code] ?? country?.name ?? code,
        flagColors: country?.flagColors ?? FALLBACK_COLORS,
        marblePattern: country?.marblePattern ?? 'split',
        points: pts,
        finishTimeLabel,
      };
    });
  }, [finishTimings, race.pointsAwarded, race.result?.finishOrder, racerRoster]);

  const winnersRef = useRef<readonly PodiumWinnerEntry[]>(winners);
  useEffect(() => {
    winnersRef.current = winners;
  }, [winners]);

  const winnersKey = winners
    .map((w) => `${w.rank}:${w.countryCode}:${w.points}:${w.finishTimeLabel ?? ''}`)
    .join('|');

  useEffect(() => {
    if (isLoading || errorMessage || winnersRef.current.length === 0) {
      return undefined;
    }

    const container = viewportRef.current;
    if (!container) {
      setWebglUnavailable(true);
      return undefined;
    }

    const controller = createPodiumScene({
      container,
      winners: winnersRef.current,
      cameraMode: 'cinematic_ceremony',
      enableSpotlights: true,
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
  }, [errorMessage, isLoading, winnersKey]);

  useEffect(() => {
    if (isLoading || errorMessage || winners.length === 0) {
      return undefined;
    }
    const anthem = getAnthemEngine();
    if (!audioSettings.masterMuted && audioSettings.anthemEnabled) {
      anthem.playPodiumFanfare(5.2);
    }
    return () => {
      anthem.stopPodiumFanfare();
    };
  }, [audioSettings.anthemEnabled, audioSettings.masterMuted, errorMessage, isLoading, winners.length]);

  useEffect(() => {
    if (isLoading || errorMessage || !autoAdvanceMs || autoAdvanceMs <= 0) {
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const guard = onBeforeContinue
        ? onBeforeContinue()
        : getGlobalCommentatorController().waitForCurrentUtteranceToFinish({
            minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
            maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
          });
      void guard
        .catch(() => undefined)
        .then(() => {
          if (!cancelled) {
            onContinue();
          }
        });
    }, autoAdvanceMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoAdvanceMs, errorMessage, isLoading, onBeforeContinue, onContinue]);

  if (isLoading) {
    return (
      <section
        aria-label="Race Podium Ceremony"
        data-testid="race-podium-loading"
        className="space-y-4 rounded-2xl border border-[#242A36] bg-[#11141B] p-5 sm:p-6"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="h-8 w-60 animate-pulse rounded-xl bg-[#1A202C]" />
          <div className="h-11 w-48 animate-pulse rounded-xl bg-[#1A202C]" />
        </div>
        <div className="h-[280px] w-full animate-pulse rounded-2xl bg-[#090B10] sm:h-[360px]" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {[1, 2, 3].map((slot) => (
            <div key={slot} className="h-24 animate-pulse rounded-2xl bg-[#0D1016]" />
          ))}
        </div>
      </section>
    );
  }

  if (errorMessage) {
    return (
      <section
        role="alert"
        aria-label="Race Podium Ceremony Error"
        data-testid="race-podium-error"
        className="rounded-2xl border border-[#E10600]/60 bg-[#11141B] p-6 text-center"
      >
        <AlertTriangle className="mx-auto h-8 w-8 text-[#E10600]" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-extrabold italic text-[#F4F6FA]">
          Podium Ceremony Unavailable
        </h2>
        <p className="mt-1 text-xs text-[#9BA5B7]">{errorMessage}</p>
        <button
          type="button"
          onClick={onContinue}
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 hover:bg-[#FF1E17] active:scale-[0.98]"
        >
          <span>Continue to Official Results</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </section>
    );
  }

  if (winners.length === 0) {
    return (
      <section
        aria-label="Race Podium Ceremony"
        data-testid="race-podium-empty"
        className="rounded-2xl border border-[#242A36] bg-[#11141B] p-6 text-center"
      >
        <Trophy className="mx-auto h-8 w-8 text-[#6E788B]" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-extrabold italic text-[#F4F6FA]">
          No Podium Finishers Classified
        </h2>
        <p className="mt-1 text-xs text-[#9BA5B7]">
          No classified finishers recorded for Round {race.globalRound}/70.
        </p>
        <button
          type="button"
          onClick={onContinue}
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 hover:bg-[#FF1E17] active:scale-[0.98]"
        >
          <span>Continue to Official Results</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </section>
    );
  }

  const raceWinner = winners[0]!;
  const winnerColors = raceWinner.flagColors;

  return (
    <section
      aria-label="Race Podium Ceremony"
      data-testid="race-podium-ceremony-view"
      className="relative overflow-hidden rounded-2xl border border-[#E10600]/65 bg-[#11141B] p-4 shadow-[0_14px_40px_rgba(225,6,0,0.18)] sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#E10600]"
      />

      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242A36] pb-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
              <span className="inline-flex items-center gap-1.5">
                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>PODIUM CEREMONY • ROUND {race.globalRound}/70</span>
              </span>
            </span>
            <span className="rounded-lg border border-[#2C3342] bg-[#0D1016] px-2.5 py-1 text-xs font-semibold text-[#9BA5B7]">
              {track.name} ({track.hostLocation})
            </span>
          </div>
          <h2 className="truncate text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
            {formatBroadcastRaceTitle(race)} — {raceWinner.racerName} Wins!
          </h2>
        </div>

        <button
          type="button"
          onClick={handleContinueGuarded}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
        >
          <span>Continue to Official Results</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <div className="relative mt-4 overflow-hidden rounded-2xl border border-[#242A36] bg-[#090B10]">
        <div
          ref={viewportRef}
          data-testid="race-podium-3d-viewport"
          className="h-[260px] w-full sm:h-[340px] lg:h-[390px]"
        />

        <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
          <span className="mgp-skew-pill inline-flex bg-[#0D1016]/90 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#F4F6FA] ring-1 ring-[#2C3342]">
            <span className="inline-flex items-center gap-1.5">
              <Trophy className="h-3 w-3 text-amber-300" aria-hidden="true" />
              <span>3D Podium Showcase</span>
            </span>
          </span>
          <span className="rounded-lg border border-[#2C3342] bg-[#0D1016]/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#9BA5B7]">
            Official Race Podium
          </span>
        </div>

        {webglUnavailable && (
          <div
            data-testid="race-podium-fallback-stage"
            className="absolute inset-0 flex flex-col justify-end bg-[#090B10] px-4 pt-12 pb-5 sm:px-8"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none mb-3 flex items-center justify-center gap-1.5"
            >
              {winnerColors.map((hex, i) => (
                <span
                  key={`${hex}-${i}`}
                  style={{ backgroundColor: hex }}
                  className="h-1.5 w-10 rounded-full opacity-85"
                />
              ))}
            </div>

            <div className="mx-auto grid w-full max-w-xl grid-cols-3 items-end gap-2 sm:gap-4">
              {PODIUM_DISPLAY_ORDER.map((rank) => {
                const winner = winners.find((w) => w.rank === rank);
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
                        P{rank}
                      </span>
                      <span className="tabular-nums mt-1 text-[11px] font-bold text-[#9BA5B7]">
                        {winner.finishTimeLabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div
        data-testid="podium-lower-third"
        className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3"
      >
        {winners.map((winner) => {
          const isFirst = winner.rank === 1;
          const rankBadgeCls =
            winner.rank === 1
              ? 'bg-amber-400 text-[#0A0C10]'
              : winner.rank === 2
                ? 'bg-slate-200 text-[#0A0C10]'
                : 'bg-amber-600 text-white';
          const cardCls = isFirst
            ? 'border-amber-400/75 bg-[#171B24] shadow-[0_0_20px_rgba(250,204,21,0.12)]'
            : 'border-[#242A36] bg-[#0D1016]';

          return (
            <article
              key={winner.countryCode}
              aria-label={`Race Podium P${winner.rank}: ${winner.countryName}`}
              className={`flex items-center justify-between gap-3 rounded-2xl border p-4 ${cardCls}`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <MarbleSwatch
                  colors={winner.flagColors}
                  label={winner.countryName}
                  code={winner.countryCode}
                  pattern={winner.marblePattern}
                  size={44}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`tabular-nums rounded-md px-2 py-0.5 text-xs font-extrabold ${rankBadgeCls}`}
                    >
                      P{winner.rank}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#9BA5B7]">
                      {winner.countryCode}
                    </span>
                  </div>
                  <h3 className="mt-1 truncate text-sm font-extrabold text-[#F4F6FA]">
                    {winner.racerName}
                  </h3>
                  <p className="truncate text-xs text-[#9BA5B7]">{winner.countryName}</p>
                </div>
              </div>

              <div className="shrink-0 text-right">
                {isFirst ? (
                  <Trophy className="ml-auto h-4 w-4 text-amber-400" aria-hidden="true" />
                ) : (
                  <Award className="ml-auto h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
                )}
                <p className="tabular-nums mt-1 font-mono text-xs font-extrabold text-[#F4F6FA]">
                  {winner.finishTimeLabel}
                </p>
                <p className="tabular-nums text-[11px] font-semibold text-[#9BA5B7]">
                  +{formatBroadcastPoints(winner.points)} pts
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
