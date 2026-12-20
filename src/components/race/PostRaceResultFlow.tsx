import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Flag, Mic, ShieldAlert, Trophy, Zap } from 'lucide-react';
import {
  buildTrackRecordCommentaryLines,
  COMMENTATOR_PERSONAS,
  DEFAULT_TRANSITION_MAX_WAIT_MS,
  DEFAULT_TRANSITION_MIN_BUFFER_MS,
  getGlobalCommentatorController,
} from '../../audio/commentatorEngine';
import { COUNTRY_BY_CODE } from '../../data/countries';
import { getTrackForRace } from '../../racing3d/tracks';
import { formatTrackRecordTimeMs, type TrackRecordBreakResult } from '../../types/career';
import type {
  CountryCode,
  FlagColors,
  GroupStanding,
  PointScale,
  RaceRecord,
  StageId,
} from '../../types/tournament';
import { STAGE_LABELS } from '../../types/saveSlot';
import { LogoWipeTransition } from '../brand/LogoWipeTransition';
import { MarbleSwatch } from '../MarbleSwatch';
import {
  computeRankMovement,
  formatBroadcastPoints,
  formatBroadcastRaceTitle,
  formatLapTimeMs,
  type StandingQuotaConfig,
} from './roundStandingsHelpers';

export interface PostRaceResultFlowProps {
  readonly race: RaceRecord;
  readonly updatedStanding: GroupStanding;
  readonly preRoundRanks: Readonly<Record<CountryCode, number>>;
  readonly quota: StandingQuotaConfig;
  readonly previousStage: StageId;
  readonly nextStage: StageId;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly trackRecordBreak?: TrackRecordBreakResult | null;
  readonly autoAdvanceMs?: number | null;
  readonly onFinish: () => void;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

const POINT_SCALE_BADGES: Readonly<Record<PointScale, { readonly label: string; readonly cls: string }>> = {
  full: {
    label: 'Full Points (1x)',
    cls: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  },
  half: {
    label: 'Half Points (0.5x — Red Flag <50%)',
    cls: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  },
  zero: {
    label: 'Zero Points (0x — Red Flag <3 Laps)',
    cls: 'border-[#E10600]/60 bg-[#E10600]/15 text-[#FFD4D2]',
  },
};

export function PostRaceResultFlow({
  race,
  updatedStanding,
  preRoundRanks,
  quota,
  previousStage,
  nextStage,
  racerRoster,
  trackRecordBreak = null,
  autoAdvanceMs = 10_000,
  onFinish,
}: PostRaceResultFlowProps) {
  const [step, setStep] = useState<'match_result' | 'updated_standings'>('match_result');
  const [wipeTriggerKey, setWipeTriggerKey] = useState(`post-result-${race.id}`);
  const [wipeLabel, setWipeLabel] = useState('OFFICIAL RACE CLASSIFICATION');
  const advancingRef = useRef(false);

  const track = getTrackForRace(race);
  const result = race.result;
  const finishOrder = result?.finishOrder ?? [];
  const dnfCodes = result?.dnfCodes ?? [];
  const fastestLapCode = result?.fastestLapCode ?? null;
  const fastestLapTime = formatLapTimeMs(result?.fastestLapMs ?? race.fastestLapMs);
  const pointScaleMeta = race.pointScale ? POINT_SCALE_BADGES[race.pointScale] : null;
  const isAllTimeTrackRecord = Boolean(trackRecordBreak?.isNewRecord);

  const trackRecordCommentary = useMemo(() => {
    if (!trackRecordBreak?.isNewRecord) return null;
    return buildTrackRecordCommentaryLines({
      trackName: trackRecordBreak.trackName || track.name,
      racerCode: trackRecordBreak.countryCode,
      racerName: trackRecordBreak.racerName,
      newMs: trackRecordBreak.newMs,
      previousMs: trackRecordBreak.previousMs,
      weather: trackRecordBreak.weather,
    });
  }, [track.name, trackRecordBreak]);

  useEffect(() => {
    if (!trackRecordBreak?.isNewRecord) {
      return undefined;
    }
    const globalCommentator = getGlobalCommentatorController();
    globalCommentator.announceTrackRecord({
      trackName: trackRecordBreak.trackName || track.name,
      racerCode: trackRecordBreak.countryCode,
      racerName: trackRecordBreak.racerName,
      newMs: trackRecordBreak.newMs,
      previousMs: trackRecordBreak.previousMs,
      weather: trackRecordBreak.weather,
    });
    return undefined;
  }, [track.name, trackRecordBreak]);

  const advanceToStandings = useCallback(() => {
    if (step === 'updated_standings' || advancingRef.current) return;
    const commit = () => {
      advancingRef.current = false;
      setWipeLabel('UPDATED OVERALL STANDINGS');
      setWipeTriggerKey(`post-standings-${race.id}`);
      setStep('updated_standings');
    };
    const globalCommentator = getGlobalCommentatorController();
    if (globalCommentator.getState().isSpeaking) {
      advancingRef.current = true;
      void globalCommentator
        .waitForCurrentUtteranceToFinish({
          minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
          maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
        })
        .catch(() => undefined)
        .then(commit);
      return;
    }
    commit();
  }, [race.id, step]);

  const handleFinishGuarded = useCallback(() => {
    if (advancingRef.current) return;
    const globalCommentator = getGlobalCommentatorController();
    if (!globalCommentator.getState().isSpeaking) {
      onFinish();
      return;
    }
    advancingRef.current = true;
    void globalCommentator
      .waitForCurrentUtteranceToFinish({
        minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
        maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
      })
      .catch(() => undefined)
      .then(() => {
        advancingRef.current = false;
        onFinish();
      });
  }, [onFinish]);

  useEffect(() => {
    if (step !== 'match_result' || !autoAdvanceMs || autoAdvanceMs <= 0) {
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const globalCommentator = getGlobalCommentatorController();
      void globalCommentator
        .waitForCurrentUtteranceToFinish({
          minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
          maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
        })
        .catch(() => undefined)
        .then(() => {
          if (!cancelled) {
            setWipeLabel('UPDATED OVERALL STANDINGS');
            setWipeTriggerKey(`post-standings-${race.id}`);
            setStep('updated_standings');
          }
        });
    }, autoAdvanceMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoAdvanceMs, race.id, step]);

  const fastestLapCountry = fastestLapCode ? COUNTRY_BY_CODE[fastestLapCode] : undefined;
  const fastestLapRacer = fastestLapCode
    ? (racerRoster?.[fastestLapCode] ?? fastestLapCountry?.name ?? fastestLapCode)
    : null;

  return (
    <div className="space-y-6">
      <LogoWipeTransition
        triggerKey={wipeTriggerKey}
        triggerOnMount
        label={wipeLabel}
        durationMs={640}
        scope="global"
      />

      {step === 'match_result' ? (
        <section
          aria-label="Post-Race Match Points Result"
          data-testid="post-race-match-result"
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
                    <span className="tabular-nums">
                      Match Result • Round {race.globalRound}/70
                    </span>
                  </span>
                  {result?.redFlagged && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-[#E10600]/60 bg-[#E10600]/20 px-2.5 py-1 text-xs font-bold text-[#FFD4D2]">
                      <ShieldAlert className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
                      <span>RED FLAG</span>
                    </span>
                  )}
                  {pointScaleMeta && (
                    <span
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${pointScaleMeta.cls}`}
                    >
                      {pointScaleMeta.label}
                    </span>
                  )}
                </div>

                <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
                  {formatBroadcastRaceTitle(race)}
                </h2>
                <p className="tabular-nums text-xs text-[#9BA5B7]">
                  {track.name} ({track.hostLocation}) • {result?.lapsCompleted ?? 0} /{' '}
                  {result?.totalLaps ?? 10} Laps Completed
                </p>
              </div>

              <button
                type="button"
                onClick={advanceToStandings}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                <span>Continue to Updated Standings</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {fastestLapCode && (
            <div
              data-testid="fastest-lap-spotlight"
              className={`space-y-3 rounded-2xl border px-5 py-4 ${
                isAllTimeTrackRecord
                  ? 'border-[#E10600]/80 bg-gradient-to-r from-[#2A0A0D] via-[#1B1224] to-[#11141B] shadow-[0_8px_28px_rgba(225,6,0,0.24)]'
                  : 'border-violet-500/60 bg-violet-950/55 shadow-[0_8px_24px_rgba(109,40,217,0.2)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="mgp-skew-pill inline-flex bg-violet-600 px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider text-white">
                    <span className="inline-flex items-center gap-1.5">
                      <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Fastest Lap</span>
                    </span>
                  </span>
                  {isAllTimeTrackRecord && (
                    <span
                      data-testid="all-time-track-record-badge"
                      className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider text-white"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>ALL-TIME TRACK RECORD</span>
                      </span>
                    </span>
                  )}
                  <MarbleSwatch
                    colors={fastestLapCountry?.flagColors ?? FALLBACK_COLORS}
                    label={fastestLapCountry?.name ?? fastestLapCode}
                    code={fastestLapCode}
                    pattern={fastestLapCountry?.marblePattern}
                    size={28}
                  />
                  <div>
                    <p className="text-sm font-extrabold text-white">
                      {fastestLapRacer}{' '}
                      <span className="font-mono text-xs text-violet-200">({fastestLapCode})</span>
                    </p>
                    <p className="text-xs text-violet-200/90">
                      {isAllTimeTrackRecord && trackRecordBreak
                        ? trackRecordBreak.previousMs !== null
                          ? `${fastestLapCountry?.name ?? fastestLapCode} — Beat previous benchmark (${formatTrackRecordTimeMs(trackRecordBreak.previousMs)}) by ${((trackRecordBreak.previousMs - trackRecordBreak.newMs) / 1000).toFixed(3)}s`
                          : `${fastestLapCountry?.name ?? fastestLapCode} — Inaugural Circuit Benchmark`
                        : `${fastestLapCountry?.name ?? fastestLapCode} — Purple Sector Pace Leader`}
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-violet-200">
                    {isAllTimeTrackRecord ? 'New Circuit Record' : 'Best Lap Time'}
                  </p>
                  <p className="tabular-nums font-mono text-lg font-extrabold text-white">
                    {(isAllTimeTrackRecord && trackRecordBreak
                      ? formatTrackRecordTimeMs(trackRecordBreak.newMs)
                      : fastestLapTime) ?? 'Recorded'}
                  </p>
                </div>
              </div>

              {trackRecordCommentary && (
                <div
                  data-testid="track-record-commentary"
                  className="grid grid-cols-1 gap-2 border-t border-white/10 pt-3 md:grid-cols-2"
                >
                  {trackRecordCommentary.map((line) => {
                    const speakerId = line.speaker ?? 'alex';
                    const persona = COMMENTATOR_PERSONAS[speakerId];
                    return (
                      <div
                        key={line.dedupeKey ?? line.text}
                        className="rounded-xl border border-[#242A36] bg-[#0D1016]/90 px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider">
                          <Mic
                            className="h-3.5 w-3.5"
                            style={{ color: persona.accentColor }}
                            aria-hidden="true"
                          />
                          <span style={{ color: persona.accentColor }}>{persona.name}</span>
                          <span className="text-[10px] font-semibold text-[#6E788B]">
                            • {persona.role}
                          </span>
                        </div>
                        <p className="mt-1 leading-relaxed text-[#F4F6FA]">{line.text}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <article className="overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B]">
            <div className="flex items-center justify-between border-b border-[#242A36] bg-[#0D1016] px-5 py-3.5">
              <h3 className="text-sm font-extrabold uppercase tracking-[0.14em] text-[#F4F6FA]">
                Round {race.globalRound} Points Classification
              </h3>
              <span className="tabular-nums text-xs text-[#9BA5B7]">
                {finishOrder.length} Classified • {dnfCodes.length} DNF
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#242A36] bg-[#0D1016] text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7] sm:text-xs">
                    <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                      Pos
                    </th>
                    <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                      Racer &amp; Country
                    </th>
                    <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                      Status
                    </th>
                    <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                      Round Pts
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D2330]">
                  {finishOrder.map((code, idx) => {
                    const country = COUNTRY_BY_CODE[code];
                    const countryName = country?.name ?? code;
                    const racerName = racerRoster?.[code] ?? countryName;
                    const colors = country?.flagColors ?? FALLBACK_COLORS;
                    const pts = race.pointsAwarded[code] ?? 0;
                    const isFl = fastestLapCode === code;

                    return (
                      <tr
                        key={code}
                        className={
                          isFl
                            ? 'border-l-2 border-l-violet-500 bg-violet-950/25'
                            : idx === 0
                              ? 'border-l-2 border-l-[#E10600] bg-[#171B24]/60'
                              : 'bg-[#11141B]'
                        }
                      >
                        <td className="tabular-nums px-3 py-2.5 font-extrabold text-[#F4F6FA]">
                          P{idx + 1}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <MarbleSwatch
                              colors={colors}
                              label={countryName}
                              code={code}
                              pattern={country?.marblePattern}
                              size={24}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate font-semibold text-[#F4F6FA]">
                                  {racerName}
                                </span>
                                <span className="font-mono text-xs text-[#9BA5B7]">{code}</span>
                                {isFl && (
                                  <span className="inline-flex items-center gap-1 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                    <Zap className="h-2.5 w-2.5" aria-hidden="true" />
                                    <span>FL{fastestLapTime ? ` ${fastestLapTime}` : ''}</span>
                                  </span>
                                )}
                              </div>
                              {racerRoster?.[code] && (
                                <p className="truncate text-[11px] text-[#9BA5B7]">{countryName}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                            <Flag className="h-3 w-3" aria-hidden="true" />
                            <span>{result?.redFlagged ? 'Classified (RF)' : 'Finished'}</span>
                          </span>
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-extrabold text-[#F4F6FA]">
                          +{formatBroadcastPoints(pts)}
                        </td>
                      </tr>
                    );
                  })}

                  {dnfCodes.map((code) => {
                    const country = COUNTRY_BY_CODE[code];
                    const countryName = country?.name ?? code;
                    const racerName = racerRoster?.[code] ?? countryName;
                    const colors = country?.flagColors ?? FALLBACK_COLORS;
                    const dnfDetail = result?.dnfDetails?.[code];
                    const reasonLabel = dnfDetail
                      ? `DNF • Lap ${dnfDetail.lap} (${dnfDetail.reason === 'stuck_timeout' ? 'Stuck' : 'OOB'})`
                      : 'DNF';

                    return (
                      <tr key={code} className="bg-[#11141B]/75 opacity-80">
                        <td className="px-3 py-2.5 font-mono text-xs font-bold text-[#FF7B76]">
                          DNF
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <MarbleSwatch
                              colors={colors}
                              label={countryName}
                              code={code}
                              pattern={country?.marblePattern}
                              size={24}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-semibold text-[#F4F6FA]">
                                  {racerName}
                                </span>
                                <span className="font-mono text-xs text-[#9BA5B7]">{code}</span>
                              </div>
                              {racerRoster?.[code] && (
                                <p className="truncate text-[11px] text-[#9BA5B7]">{countryName}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex rounded-lg border border-[#E10600]/45 bg-[#E10600]/15 px-2 py-0.5 text-xs font-semibold text-[#FF7B76]">
                            {reasonLabel}
                          </span>
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-bold text-[#9BA5B7]">
                          +0
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      ) : (
        <section
          aria-label="Updated Overall Standings"
          data-testid="post-race-updated-standings"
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
                    <span>Updated Overall Standings</span>
                  </span>
                  <span className="tabular-nums rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-bold text-[#F4F6FA]">
                    {updatedStanding.completedRaces} / {updatedStanding.totalRaces} Races
                  </span>
                </div>

                <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
                  {updatedStanding.label} — Post-Round {race.globalRound} Table
                </h2>
                <p className="text-xs text-[#9BA5B7]">{quota.subtitle}</p>
              </div>

              <button
                type="button"
                onClick={handleFinishGuarded}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Return to Championship Hub</span>
              </button>
            </div>

            {previousStage !== nextStage && (
              <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-300">
                Stage complete! Advancing to {STAGE_LABELS[nextStage]}.
              </div>
            )}
          </header>

          <article className="overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B]">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#242A36] bg-[#0D1016] text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7] sm:text-xs">
                    <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                      #
                    </th>
                    <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                      Move
                    </th>
                    <th scope="col" className="px-2 py-2 sm:px-3 sm:py-2.5">
                      Racer &amp; Country
                    </th>
                    <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                      Round
                    </th>
                    <th scope="col" className="px-2 py-2 text-right sm:px-3 sm:py-2.5">
                      Total Pts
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
                  {updatedStanding.rows.flatMap((row) => {
                    const country = COUNTRY_BY_CODE[row.countryCode];
                    const countryName = country?.name ?? row.countryCode;
                    const racerName = racerRoster?.[row.countryCode] ?? countryName;
                    const colors = country?.flagColors ?? FALLBACK_COLORS;
                    const move = computeRankMovement(preRoundRanks[row.countryCode], row.rank);
                    const roundPts = race.pointsAwarded[row.countryCode] ?? 0;

                    const isDirect = row.rank <= quota.directQualifierCount;
                    const isPlayoff =
                      quota.playoffRange !== undefined &&
                      row.rank >= quota.playoffRange[0] &&
                      row.rank <= quota.playoffRange[1];

                    const moveClass =
                      move.direction === 'up'
                        ? 'text-emerald-400'
                        : move.direction === 'down'
                          ? 'text-[#FF7B76]'
                          : 'text-[#6E788B]';

                    const zoneLabel = isDirect
                      ? quota.isWorldChampionship
                        ? `Podium #${row.rank}`
                        : 'Qualified'
                      : isPlayoff
                        ? 'Play-off'
                        : quota.isWorldChampionship
                          ? 'Finished'
                          : 'Eliminated';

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
                          <span
                            data-movement={move.direction}
                            aria-label={move.ariaLabel}
                            className={`tabular-nums inline-flex items-center gap-0.5 text-xs font-extrabold ${moveClass}`}
                          >
                            <span>{move.symbol}</span>
                            {move.delta > 0 && <span>{move.delta}</span>}
                          </span>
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
                            <div className="min-w-0 max-w-[130px] sm:max-w-none">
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
                        <td className="tabular-nums px-2 py-2 text-right text-xs font-semibold text-[#9BA5B7] sm:px-3 sm:py-2.5">
                          {roundPts > 0 ? `+${formatBroadcastPoints(roundPts)}` : '0'}
                        </td>
                        <td className="tabular-nums px-2 py-2 text-right font-extrabold text-[#F4F6FA] sm:px-3 sm:py-2.5">
                          {formatBroadcastPoints(row.points)}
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

                    if (
                      row.rank === quota.directQualifierCount &&
                      row.rank < updatedStanding.rows.length
                    ) {
                      rows.push(
                        <tr
                          key={`updated-cutoff-${row.rank}`}
                          data-testid="qualification-cutoff-line"
                          className="bg-emerald-950/35"
                        >
                          <td
                            colSpan={8}
                            className="border-y border-dashed border-emerald-400/70 px-3 py-1.5 text-center text-[11px] font-extrabold uppercase tracking-[0.18em] text-emerald-300"
                          >
                            {quota.isWorldChampionship
                              ? `Podium Cutoff — Top ${quota.directQualifierCount}`
                              : `Qualification Line — Top ${quota.directQualifierCount} Advance`}
                          </td>
                        </tr>,
                      );
                    } else if (
                      quota.playoffRange &&
                      row.rank === quota.playoffRange[1] &&
                      row.rank < updatedStanding.rows.length
                    ) {
                      rows.push(
                        <tr
                          key={`updated-playoff-${row.rank}`}
                          className="bg-amber-950/30"
                        >
                          <td
                            colSpan={8}
                            className="border-y border-dashed border-amber-400/60 px-3 py-1.5 text-center text-[11px] font-extrabold uppercase tracking-[0.18em] text-amber-300"
                          >
                            Play-off Cutoff — Top {quota.playoffRange[1]}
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
      )}
    </div>
  );
}
