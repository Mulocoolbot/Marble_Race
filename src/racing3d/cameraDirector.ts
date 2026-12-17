import type { CountryCode } from '../types/tournament';
import type { ActiveIncidentInfo, CameraPovMode } from './cameraManager';
import { CAMERA_DIRECTOR_TUNING } from './physicsTuning';
import type { MarbleLeaderboardEntry, RaceFlagStatus, RacePhase } from './raceController';

export const MIN_CAMERA_DWELL_MS = CAMERA_DIRECTOR_TUNING.minDwellMs;
export const MIN_CAMERA_DWELL_SEC = MIN_CAMERA_DWELL_MS / 1000;
export const QUALIFYING_PIP_DURATION_MS = CAMERA_DIRECTOR_TUNING.qualifyingLaunchPipDurationMs;
export const INCIDENT_REPLAY_DELAY_MS = CAMERA_DIRECTOR_TUNING.incidentReplayDelayMs;

export type DirectorShotReason =
  | 'track_intro_flyover'
  | 'qualifying_grid'
  | 'qualifying_follow'
  | 'race_start_grid'
  | 'lap1_pack'
  | 'sector_circuit_cam'
  | 'tight_duel_onboard'
  | 'tight_duel_trackside'
  | 'incident_replay'
  | 'incident_trackside'
  | 'final_lap_lock'
  | 'finish_cam_lock'
  | 'finish_line_trackside'
  | 'grandstand_cutaway'
  | 'drone_cutaway'
  | 'follow_leader_base'
  | 'finish_celebration';

export type DirectorPipMode = 'none' | 'live_during_replay' | 'qualifying_launch';

export interface CameraDirectorConfig {
  readonly minDwellMs: number;
  readonly minCutCooldownSec: number;
  readonly sectorHoldMinSec: number;
  readonly sectorHoldMaxSec: number;
  readonly sectorCount: number;
  readonly maxShotHoldSec: number;
  readonly duelHoldMinSec: number;
  readonly duelHoldMaxSec: number;
  readonly duelCooldownSec: number;
  readonly duelGapThresholdSec: number;
  readonly cutawayIntervalSec: number;
  readonly cutawayHoldSec: number;
  readonly minTracksideBroadcastShare: number;
  readonly qualifyingPipDurationSec: number;
  readonly incidentReplayDelaySec: number;
  readonly incidentReplayPreRollSec: number;
  readonly incidentReplayCooldownSec: number;
}

export const DEFAULT_CAMERA_DIRECTOR_CONFIG: CameraDirectorConfig = {
  minDwellMs: MIN_CAMERA_DWELL_MS,
  minCutCooldownSec: CAMERA_DIRECTOR_TUNING.minCutCooldownSec,
  sectorHoldMinSec: CAMERA_DIRECTOR_TUNING.sectorHoldMinSec,
  sectorHoldMaxSec: CAMERA_DIRECTOR_TUNING.sectorHoldMaxSec,
  sectorCount: CAMERA_DIRECTOR_TUNING.sectorCountDefault,
  maxShotHoldSec: CAMERA_DIRECTOR_TUNING.maxShotHoldSec,
  duelHoldMinSec: CAMERA_DIRECTOR_TUNING.duelHoldMinSec,
  duelHoldMaxSec: CAMERA_DIRECTOR_TUNING.duelHoldMaxSec,
  duelCooldownSec: CAMERA_DIRECTOR_TUNING.duelCooldownSec,
  duelGapThresholdSec: CAMERA_DIRECTOR_TUNING.duelGapThresholdSec,
  cutawayIntervalSec: CAMERA_DIRECTOR_TUNING.cutawayIntervalSec,
  cutawayHoldSec: CAMERA_DIRECTOR_TUNING.cutawayHoldSec,
  minTracksideBroadcastShare: CAMERA_DIRECTOR_TUNING.minTracksideBroadcastShare,
  qualifyingPipDurationSec: QUALIFYING_PIP_DURATION_MS / 1000,
  incidentReplayDelaySec: CAMERA_DIRECTOR_TUNING.incidentReplayDelaySec,
  incidentReplayPreRollSec: CAMERA_DIRECTOR_TUNING.incidentReplayPreRollSec,
  incidentReplayCooldownSec: CAMERA_DIRECTOR_TUNING.incidentReplayCooldownSec,
};

export interface TightDuelPair {
  readonly aheadCode: CountryCode;
  readonly behindCode: CountryCode;
  readonly aheadPosition: number;
  readonly gapSec: number;
}

export interface CameraDirectorInput {
  readonly nowSec: number;
  readonly phase: RacePhase;
  readonly raceClockSec: number;
  readonly phaseClockSec: number;
  readonly leaderCompletedLaps: number;
  readonly totalLaps: number;
  readonly leaderSampleT: number;
  readonly leaderFinished?: boolean;
  readonly flagStatus?: RaceFlagStatus;
  readonly leaderboard: readonly MarbleLeaderboardEntry[];
  readonly isReplayActive: boolean;
  readonly replayAvailable: boolean;
  readonly hasPendingIncident: boolean;
  readonly activeIncident: ActiveIncidentInfo | null;
  readonly sectorCount?: number;
  readonly activeSectorIndex?: number;
  readonly qualifyingActiveRunnerCodes?: readonly CountryCode[];
  readonly qualifyingLatestLaunchCode?: CountryCode | null;
  readonly qualifyingLaunchIndex?: number;
  readonly isQualifyingCooldown?: boolean;
}

export interface CameraDirectorDecision {
  readonly pov: CameraPovMode;
  readonly broadcastBadge: string;
  readonly targetRacerCode: CountryCode | null;
  readonly reason: DirectorShotReason;
  readonly shouldTriggerReplay: boolean;
  readonly incident: ActiveIncidentInfo | null;
  readonly sectorIndex?: number;
  readonly isBroadcastCut?: boolean;
  readonly pipActive?: boolean;
  readonly pipMode?: DirectorPipMode;
  readonly pipTargetRacerCode?: CountryCode | null;
  readonly pipRemainingMs?: number;
  readonly isReplayPendingDelay?: boolean;
  readonly replayDelayRemainingMs?: number;
  readonly replaySeekOffsetSec?: number;
}

export interface CameraDirector {
  evaluate(input: CameraDirectorInput): CameraDirectorDecision;
  reset(): void;
}

export function isReplayEligibleIncident(kind: ActiveIncidentInfo['kind']): boolean {
  return (
    kind === 'dnf_oob' ||
    kind === 'yellow_flag' ||
    kind === 'emergency_marble' ||
    kind === 'red_flag'
  );
}

export function getBroadcastPovBadge(pov: CameraPovMode, isReplayActive = false): string {
  if (isReplayActive || pov === 'incident_replay') return 'REPLAY';
  switch (pov) {
    case 'racer_3rd_person':
      return 'ONBOARD';
    case 'drone':
      return 'HELI CAM';
    case 'trackside':
      return 'TRACKSIDE';
    case 'spectator':
      return 'GRANDSTAND';
    case 'finish_cam':
      return 'FINISH CAM';
    case 'follow_leader':
      return 'FOLLOW CAM';
  }
}

export function findTop5TightDuel(
  leaderboard: readonly MarbleLeaderboardEntry[],
  thresholdSec = DEFAULT_CAMERA_DIRECTOR_CONFIG.duelGapThresholdSec,
): TightDuelPair | null {
  const topActive = leaderboard.filter((e) => e.status === 'racing').slice(0, 5);
  if (topActive.length < 2) return null;

  let best: TightDuelPair | null = null;
  for (let i = 0; i < topActive.length - 1; i += 1) {
    const ahead = topActive[i]!;
    const behind = topActive[i + 1]!;
    if (ahead.lapsDown !== behind.lapsDown) continue;
    if (ahead.gapToLeaderSec === null || behind.gapToLeaderSec === null) continue;
    const gapSec = Math.max(0, Number((behind.gapToLeaderSec - ahead.gapToLeaderSec).toFixed(3)));
    if (gapSec < thresholdSec && (!best || gapSec < best.gapSec)) {
      best = {
        aheadCode: ahead.code,
        behindCode: behind.code,
        aheadPosition: ahead.position,
        gapSec,
      };
    }
  }
  return best;
}

export function createCameraDirector(
  overrides: Partial<CameraDirectorConfig> = {},
): CameraDirector {
  const config: CameraDirectorConfig = {
    ...DEFAULT_CAMERA_DIRECTOR_CONFIG,
    ...overrides,
  };
  const effectiveMinDwellSec =
    overrides.minCutCooldownSec !== undefined
      ? overrides.minCutCooldownSec
      : Math.max(0, config.minDwellMs / 1000);

  let currentPov: CameraPovMode = 'drone';
  let currentReason: DirectorShotReason = 'track_intro_flyover';
  let currentTargetCode: CountryCode | null = null;
  let currentSectorIndex = 0;
  let shotStartedAtSec = 0;
  let lastPhase: RacePhase | null = null;
  let lastCutawayAtSec = -999;
  let lastDuelEndSec = -999;
  let nextCutawayMode: 'spectator' | 'drone' = 'drone';
  let incidentCooldownUntilSec = -999;
  let wasReplayActive = false;
  let finishCamLocked = false;
  let seenQualifyingRunners = new Set<CountryCode>();
  let qualifyingPipTargetCode: CountryCode | null = null;
  let qualifyingPipExpiresAtSec = -999;
  let queuedIncident: { readonly incident: ActiveIncidentInfo; readonly queuedAtNowSec: number } | null = null;
  let racingTotalSec = 0;
  let racingTracksideSec = 0;
  let lastEvalNowSec: number | null = null;

  const canAffordNonTracksideShot = (projectedHoldSec: number): boolean => {
    if (racingTotalSec < 8.0) return false;
    const projectedTotal = racingTotalSec + projectedHoldSec;
    return racingTracksideSec / projectedTotal >= config.minTracksideBroadcastShare;
  };

  const commitShot = (
    nowSec: number,
    pov: CameraPovMode,
    reason: DirectorShotReason,
    targetRacerCode: CountryCode | null,
    shouldTriggerReplay = false,
    incident: ActiveIncidentInfo | null = null,
    extras: Partial<CameraDirectorDecision> = {},
  ): CameraDirectorDecision => {
    const nextSectorIdx = extras.sectorIndex ?? currentSectorIndex;
    const sectorChanged =
      pov === 'trackside' &&
      (reason === 'sector_circuit_cam' || reason === 'final_lap_lock') &&
      nextSectorIdx !== currentSectorIndex;
    const shotChanged =
      pov !== currentPov ||
      reason !== currentReason ||
      sectorChanged ||
      shouldTriggerReplay ||
      (pov === 'racer_3rd_person' && targetRacerCode !== currentTargetCode);
    if (shotChanged) {
      currentPov = pov;
      currentReason = reason;
      shotStartedAtSec = nowSec;
    }
    currentSectorIndex = nextSectorIdx;
    currentTargetCode = targetRacerCode;
    return {
      pov: currentPov,
      broadcastBadge: getBroadcastPovBadge(currentPov, currentPov === 'incident_replay'),
      targetRacerCode: currentTargetCode,
      reason: currentReason,
      shouldTriggerReplay,
      incident,
      sectorIndex: currentSectorIndex,
      isBroadcastCut: shotChanged,
      pipActive: extras.pipActive ?? false,
      pipMode: extras.pipMode ?? 'none',
      pipTargetRacerCode: extras.pipTargetRacerCode ?? null,
      pipRemainingMs: extras.pipRemainingMs ?? 0,
      isReplayPendingDelay: extras.isReplayPendingDelay ?? false,
      replayDelayRemainingMs: extras.replayDelayRemainingMs ?? 0,
      replaySeekOffsetSec: extras.replaySeekOffsetSec,
    };
  };

  const holdCurrentShot = (
    targetRacerCode: CountryCode | null = currentTargetCode,
    extras: Partial<CameraDirectorDecision> = {},
  ): CameraDirectorDecision => {
    currentTargetCode = targetRacerCode;
    return {
      pov: currentPov,
      broadcastBadge: getBroadcastPovBadge(currentPov, currentPov === 'incident_replay'),
      targetRacerCode: currentTargetCode,
      reason: currentReason,
      shouldTriggerReplay: false,
      incident: null,
      sectorIndex: currentSectorIndex,
      isBroadcastCut: false,
      pipActive: extras.pipActive ?? false,
      pipMode: extras.pipMode ?? 'none',
      pipTargetRacerCode: extras.pipTargetRacerCode ?? null,
      pipRemainingMs: extras.pipRemainingMs ?? 0,
      isReplayPendingDelay: extras.isReplayPendingDelay ?? false,
      replayDelayRemainingMs: extras.replayDelayRemainingMs ?? 0,
      replaySeekOffsetSec: extras.replaySeekOffsetSec,
    };
  };

  const evaluateDelayedIncident = (
    input: CameraDirectorInput,
    leaderCode: CountryCode | null,
    allowCooldownBypass: boolean,
  ):
    | { readonly kind: 'trigger'; readonly decision: CameraDirectorDecision }
    | { readonly kind: 'pending'; readonly remainingMs: number }
    | { readonly kind: 'none' } => {
    const inc = input.activeIncident;
    if (!input.hasPendingIncident || !inc || !isReplayEligibleIncident(inc.kind)) {
      queuedIncident = null;
      return { kind: 'none' };
    }
    if (!allowCooldownBypass && input.nowSec < incidentCooldownUntilSec && inc.kind !== 'red_flag') {
      return { kind: 'none' };
    }

    if (
      !queuedIncident ||
      queuedIncident.incident.startedAtSec !== inc.startedAtSec ||
      queuedIncident.incident.primaryCode !== inc.primaryCode ||
      (inc.kind === 'red_flag' && queuedIncident.incident.kind !== 'red_flag')
    ) {
      queuedIncident = { incident: inc, queuedAtNowSec: input.nowSec };
    }

    const elapsedFromQueue = Math.max(0, input.nowSec - queuedIncident.queuedAtNowSec);
    const elapsedFromClock =
      input.raceClockSec >= queuedIncident.incident.startedAtSec
        ? input.raceClockSec - queuedIncident.incident.startedAtSec
        : 0;
    const delayElapsed = Math.max(elapsedFromQueue, elapsedFromClock);

    if (delayElapsed < config.incidentReplayDelaySec) {
      const remainingMs = Math.max(
        0,
        Math.round((config.incidentReplayDelaySec - delayElapsed) * 1000),
      );
      return { kind: 'pending', remainingMs };
    }

    if (!input.replayAvailable) {
      return { kind: 'none' };
    }

    const readyIncident = queuedIncident.incident;
    queuedIncident = null;
    incidentCooldownUntilSec = input.nowSec + config.incidentReplayCooldownSec;
    wasReplayActive = true;
    return {
      kind: 'trigger',
      decision: commitShot(
        input.nowSec,
        'incident_replay',
        'incident_replay',
        readyIncident.primaryCode ?? leaderCode,
        true,
        readyIncident,
        {
          pipActive: true,
          pipMode: 'live_during_replay',
          pipTargetRacerCode: leaderCode,
          replaySeekOffsetSec: -config.incidentReplayPreRollSec,
        },
      ),
    };
  };

  return {
    reset() {
      currentPov = 'drone';
      currentReason = 'track_intro_flyover';
      currentTargetCode = null;
      currentSectorIndex = 0;
      shotStartedAtSec = 0;
      lastPhase = null;
      lastCutawayAtSec = -999;
      lastDuelEndSec = -999;
      nextCutawayMode = 'drone';
      incidentCooldownUntilSec = -999;
      wasReplayActive = false;
      finishCamLocked = false;
      seenQualifyingRunners = new Set<CountryCode>();
      qualifyingPipTargetCode = null;
      qualifyingPipExpiresAtSec = -999;
      queuedIncident = null;
      racingTotalSec = 0;
      racingTracksideSec = 0;
      lastEvalNowSec = null;
    },

    evaluate(input) {
      const { nowSec, phase } = input;
      const phaseChanged = lastPhase !== null && lastPhase !== phase;
      const leaderCode =
        input.leaderboard.find((e) => e.status !== 'dnf')?.code ??
        input.leaderboard[0]?.code ??
        null;

      if (lastEvalNowSec !== null && nowSec > lastEvalNowSec && phase === 'RACING_10_LAPS' && !input.isReplayActive) {
        const dt = Math.min(30.0, nowSec - lastEvalNowSec);
        racingTotalSec += dt;
        if (currentPov === 'trackside') {
          racingTracksideSec += dt;
        }
      }
      if (phase === 'RACING_10_LAPS' && lastCutawayAtSec < -900) {
        lastCutawayAtSec = nowSec;
      }
      lastEvalNowSec = nowSec;

      if (phaseChanged) {
        shotStartedAtSec = nowSec;
        if (lastPhase === 'QUALIFYING_SPRINT') {
          seenQualifyingRunners.clear();
          qualifyingPipTargetCode = null;
          qualifyingPipExpiresAtSec = -999;
        }
        if (phase === 'RACING_10_LAPS') {
          lastCutawayAtSec = nowSec;
          lastDuelEndSec = -999;
          currentSectorIndex = 0;
          racingTotalSec = 0;
          racingTracksideSec = 0;
          finishCamLocked = false;
          queuedIncident = null;
        } else if (phase !== 'FINISHED' && phase !== 'RED_FLAGGED') {
          finishCamLocked = false;
          queuedIncident = null;
        }
      }
      lastPhase = phase;

      // 1. Track Intro -> Drone Flyover
      if (phase === 'IDLE' || phase === 'TRACK_INTRO') {
        wasReplayActive = false;
        finishCamLocked = false;
        queuedIncident = null;
        return commitShot(nowSec, 'drone', 'track_intro_flyover', null);
      }

      const sectorCount = Math.max(1, input.sectorCount ?? config.sectorCount);
      const clampedT = Math.max(0, Math.min(0.9999, input.leaderSampleT));
      const desiredSector =
        input.activeSectorIndex !== undefined
          ? Math.max(0, Math.min(sectorCount - 1, input.activeSectorIndex))
          : Math.min(sectorCount - 1, Math.floor(clampedT * sectorCount));

      const isFinalLap =
        input.totalLaps > 1
          ? input.leaderCompletedLaps >= input.totalLaps - 1
          : input.leaderSampleT >= 0.72 || Boolean(input.leaderFinished);
      const nearFinishApproach =
        isFinalLap &&
        (input.leaderSampleT >= 0.78 ||
          Boolean(input.leaderFinished) ||
          input.flagStatus === 'CHEQUERED');

      // 2. Red Flag Critical Preemption (delayed 5-10s before -10s replay)
      if (phase === 'RED_FLAGGED' || input.flagStatus === 'RED') {
        if (input.isReplayActive && !isFinalLap) {
          wasReplayActive = true;
          return commitShot(
            nowSec,
            'incident_replay',
            'incident_replay',
            input.activeIncident?.primaryCode ?? leaderCode,
            false,
            input.activeIncident,
            {
              pipActive: true,
              pipMode: 'live_during_replay',
              pipTargetRacerCode: leaderCode,
              replaySeekOffsetSec: -config.incidentReplayPreRollSec,
            },
          );
        }
        if (!isFinalLap) {
          const redEval = evaluateDelayedIncident(input, leaderCode, true);
          if (redEval.kind === 'trigger') {
            return redEval.decision;
          }
          wasReplayActive = false;
          return commitShot(
            nowSec,
            input.phaseClockSec < 3.5 ? 'trackside' : 'drone',
            'finish_celebration',
            leaderCode,
            false,
            null,
            redEval.kind === 'pending'
              ? { isReplayPendingDelay: true, replayDelayRemainingMs: redEval.remainingMs }
              : {},
          );
        }
        wasReplayActive = false;
        return commitShot(
          nowSec,
          input.phaseClockSec < 3.5 ? 'trackside' : 'drone',
          'finish_celebration',
          leaderCode,
        );
      }

      // 2b. Steady FINISH_CAM Critical Preemption (supersedes late DNFs / replays on Final Lap & post-finish crossing)
      if (phase === 'RACING_10_LAPS' && (finishCamLocked || nearFinishApproach)) {
        finishCamLocked = true;
        wasReplayActive = false;
        queuedIncident = null;
        return commitShot(nowSec, 'finish_cam', 'finish_cam_lock', leaderCode);
      }

      if (phase === 'FINISHED' && finishCamLocked && input.phaseClockSec < 4.5) {
        wasReplayActive = false;
        queuedIncident = null;
        return commitShot(nowSec, 'finish_cam', 'finish_cam_lock', leaderCode);
      }

      // 2c. Disable Incident Replay 100% on Lap 10 (Final Lap)
      if (phase === 'RACING_10_LAPS' && isFinalLap) {
        queuedIncident = null;
        if (wasReplayActive || input.isReplayActive) {
          wasReplayActive = false;
          return commitShot(nowSec, 'trackside', 'final_lap_lock', leaderCode, false, null, {
            sectorIndex: desiredSector,
          });
        }
      }

      // 3. Active Instant Replay or Delayed Pre-Incident Replay (5-10s delay -> -10s pre-incident seek)
      if (input.isReplayActive) {
        wasReplayActive = true;
        return commitShot(
          nowSec,
          'incident_replay',
          'incident_replay',
          input.activeIncident?.primaryCode ?? leaderCode,
          false,
          input.activeIncident,
          {
            pipActive: true,
            pipMode: 'live_during_replay',
            pipTargetRacerCode: leaderCode,
            replaySeekOffsetSec: -config.incidentReplayPreRollSec,
          },
        );
      }

      const justFinishedReplay = wasReplayActive && !input.isReplayActive;
      if (justFinishedReplay) {
        wasReplayActive = false;
        incidentCooldownUntilSec = Math.max(
          incidentCooldownUntilSec,
          nowSec + config.incidentReplayCooldownSec,
        );
        if (!isFinalLap && phase === 'RACING_10_LAPS') {
          return commitShot(nowSec, 'trackside', 'sector_circuit_cam', leaderCode, false, null, {
            sectorIndex: desiredSector,
          });
        }
      }

      let pendingDelayExtras: Partial<CameraDirectorDecision> = {};
      if (phase === 'RACING_10_LAPS' && !isFinalLap) {
        const incEval = evaluateDelayedIncident(input, leaderCode, false);
        if (incEval.kind === 'trigger') {
          return incEval.decision;
        }
        if (incEval.kind === 'pending') {
          pendingDelayExtras = {
            isReplayPendingDelay: true,
            replayDelayRemainingMs: incEval.remainingMs,
          };
        }
      }

      // 4. Finished Celebration (keep Finish Cam steady for front pack crossing, then Trackside -> Drone)
      if (phase === 'FINISHED') {
        if (finishCamLocked && input.phaseClockSec < 4.5) {
          return commitShot(nowSec, 'finish_cam', 'finish_cam_lock', leaderCode);
        }
        if (input.phaseClockSec < 3.5) {
          return commitShot(nowSec, 'trackside', 'finish_celebration', leaderCode);
        }
        return commitShot(nowSec, 'drone', 'finish_celebration', leaderCode);
      }

      // 5. Starting Grid Countdown -> Start Grid Trackside
      if (phase === 'GRID_READY') {
        return commitShot(nowSec, 'trackside', 'qualifying_grid', leaderCode, false, null, {
          sectorIndex: 0,
        });
      }

      // 6. Staggered Sector-2 Qualifying -> Steady Follow Cam on lead runner + 5s Launch PiP on marbles #2..#N
      if (phase === 'QUALIFYING_SPRINT') {
        if (input.isQualifyingCooldown) {
          qualifyingPipTargetCode = null;
          qualifyingPipExpiresAtSec = -999;
          return commitShot(nowSec, 'drone', 'finish_celebration', leaderCode);
        }

        const activeRunners =
          input.qualifyingActiveRunnerCodes ??
          input.leaderboard.filter((e) => e.status === 'qualifying').map((e) => e.code);
        const leadQualCode =
          activeRunners[0] ??
          input.leaderboard.find((e) => e.status === 'qualifying')?.code ??
          leaderCode;

        if (input.qualifyingLatestLaunchCode) {
          const launched = input.qualifyingLatestLaunchCode;
          if (!seenQualifyingRunners.has(launched)) {
            seenQualifyingRunners.add(launched);
            const launchIdx = input.qualifyingLaunchIndex ?? seenQualifyingRunners.size - 1;
            const hasEarlierRunnerOnTrack =
              activeRunners.length >= 2 || (leadQualCode !== null && launched !== leadQualCode);
            if (launchIdx >= 1 && hasEarlierRunnerOnTrack) {
              qualifyingPipTargetCode = launched;
              qualifyingPipExpiresAtSec = nowSec + config.qualifyingPipDurationSec;
            }
          }
        } else {
          for (const code of activeRunners) {
            if (!seenQualifyingRunners.has(code)) {
              const isSubsequentRunner = seenQualifyingRunners.size >= 1;
              seenQualifyingRunners.add(code);
              if (isSubsequentRunner && activeRunners.length >= 2) {
                qualifyingPipTargetCode = code;
                qualifyingPipExpiresAtSec = nowSec + config.qualifyingPipDurationSec;
              }
            }
          }
        }

        const pipStillOnTrack =
          qualifyingPipTargetCode !== null &&
          (activeRunners.length === 0 || activeRunners.includes(qualifyingPipTargetCode));
        if (!pipStillOnTrack || nowSec >= qualifyingPipExpiresAtSec) {
          qualifyingPipTargetCode = null;
        }

        const pipActive = qualifyingPipTargetCode !== null && nowSec < qualifyingPipExpiresAtSec;
        const pipRemainingMs = pipActive
          ? Math.max(0, Math.round((qualifyingPipExpiresAtSec - nowSec) * 1000))
          : 0;

        return commitShot(nowSec, 'follow_leader', 'qualifying_follow', leadQualCode, false, null, {
          pipActive,
          pipMode: pipActive ? 'qualifying_launch' : 'none',
          pipTargetRacerCode: pipActive ? qualifyingPipTargetCode : null,
          pipRemainingMs,
        });
      }

      // 7. Main Race — Final Lap Trackside Sector Lock into FINISH_CAM
      const shotElapsed = Math.max(0, nowSec - shotStartedAtSec);

      if (isFinalLap) {
        if (currentPov === 'trackside' && currentReason === 'final_lap_lock') {
          if (shotElapsed >= config.sectorHoldMinSec && desiredSector !== currentSectorIndex) {
            return commitShot(nowSec, 'trackside', 'final_lap_lock', leaderCode, false, null, {
              ...pendingDelayExtras,
              sectorIndex: desiredSector,
            });
          }
          if (shotElapsed >= config.sectorHoldMaxSec) {
            return commitShot(nowSec, 'trackside', 'final_lap_lock', leaderCode, false, null, {
              ...pendingDelayExtras,
              sectorIndex: (currentSectorIndex + 1) % sectorCount,
            });
          }
          return holdCurrentShot(leaderCode, pendingDelayExtras);
        }
        if (currentPov !== 'trackside' && !phaseChanged && shotElapsed < effectiveMinDwellSec) {
          return holdCurrentShot(currentTargetCode, pendingDelayExtras);
        }
        return commitShot(nowSec, 'trackside', 'final_lap_lock', leaderCode, false, null, {
          ...pendingDelayExtras,
          sectorIndex: desiredSector,
        });
      }

      // 8. Main Race — Start Grid Trackside -> brief Lap 1 launch chase -> Trackside Sector Cams
      if (input.leaderCompletedLaps === 0 && input.raceClockSec < 8.5) {
        if (input.raceClockSec < 4.5) {
          return commitShot(nowSec, 'trackside', 'race_start_grid', leaderCode, false, null, {
            ...pendingDelayExtras,
            sectorIndex: 0,
          });
        }
        if (
          currentReason === 'race_start_grid' &&
          !phaseChanged &&
          shotElapsed < effectiveMinDwellSec
        ) {
          return holdCurrentShot(leaderCode, pendingDelayExtras);
        }
        if (currentReason === 'race_start_grid' || currentReason === 'lap1_pack') {
          return commitShot(nowSec, 'follow_leader', 'lap1_pack', leaderCode, false, null, pendingDelayExtras);
        }
      }

      const tightDuel = findTop5TightDuel(input.leaderboard, config.duelGapThresholdSec);
      const inDuelShot =
        currentReason === 'tight_duel_onboard' || currentReason === 'tight_duel_trackside';

      // 9a. Hold brief 3rd-person overtake duel shot (< 0.15s) then return to Trackside Sector Cam
      if (inDuelShot) {
        const shouldHoldDuel =
          shotElapsed < config.duelHoldMinSec ||
          (tightDuel !== null && shotElapsed < config.duelHoldMaxSec);
        if (shouldHoldDuel) {
          return holdCurrentShot(currentTargetCode, pendingDelayExtras);
        }
        lastDuelEndSec = nowSec;
        return commitShot(nowSec, 'trackside', 'sector_circuit_cam', leaderCode, false, null, {
          ...pendingDelayExtras,
          sectorIndex: desiredSector,
        });
      }

      // 9b. Hold brief Heli / Grandstand cutaway then return to Trackside Sector Cam
      if (
        (currentPov === 'spectator' || currentPov === 'drone') &&
        (currentReason === 'grandstand_cutaway' || currentReason === 'drone_cutaway')
      ) {
        if (shotElapsed < config.cutawayHoldSec && !phaseChanged) {
          return holdCurrentShot(leaderCode, pendingDelayExtras);
        }
        return commitShot(nowSec, 'trackside', 'sector_circuit_cam', leaderCode, false, null, {
          ...pendingDelayExtras,
          sectorIndex: desiredSector,
        });
      }

      // 9c. Exit brief Lap 1 chase once dwell passes
      if (currentPov === 'follow_leader') {
        if (shotElapsed < effectiveMinDwellSec && !phaseChanged) {
          return holdCurrentShot(leaderCode, pendingDelayExtras);
        }
        return commitShot(nowSec, 'trackside', 'sector_circuit_cam', leaderCode, false, null, {
          ...pendingDelayExtras,
          sectorIndex: desiredSector,
        });
      }

      // 10. Base F1/MotoGP Per-Sector Trackside Circuit Cam (80-85% of race, 4-7s lock per sector)
      if (currentPov === 'trackside' && currentReason === 'sector_circuit_cam') {
        if (shotElapsed < config.sectorHoldMinSec && !phaseChanged) {
          return holdCurrentShot(leaderCode, pendingDelayExtras);
        }

        // Brief 3rd-person chase ONLY for ultra-tight Top-5 overtake battles (< 0.15s) within <=15-20% budget
        if (
          tightDuel &&
          nowSec - lastDuelEndSec >= config.duelCooldownSec &&
          canAffordNonTracksideShot(config.duelHoldMaxSec)
        ) {
          return commitShot(
            nowSec,
            'racer_3rd_person',
            'tight_duel_onboard',
            tightDuel.behindCode,
            false,
            null,
            pendingDelayExtras,
          );
        }

        // Periodic Heli / Grandstand cutaway within <=15-20% budget
        if (
          nowSec - lastCutawayAtSec >= config.cutawayIntervalSec &&
          canAffordNonTracksideShot(config.cutawayHoldSec)
        ) {
          const cutaway = nextCutawayMode;
          nextCutawayMode = cutaway === 'drone' ? 'spectator' : 'drone';
          lastCutawayAtSec = nowSec;
          return commitShot(
            nowSec,
            cutaway,
            cutaway === 'spectator' ? 'grandstand_cutaway' : 'drone_cutaway',
            leaderCode,
            false,
            null,
            pendingDelayExtras,
          );
        }

        // Clean broadcast cut when leader enters next sector zone OR sector hold reaches 7s cap
        if (desiredSector !== currentSectorIndex) {
          return commitShot(nowSec, 'trackside', 'sector_circuit_cam', leaderCode, false, null, {
            ...pendingDelayExtras,
            sectorIndex: desiredSector,
          });
        }
        if (shotElapsed >= config.sectorHoldMaxSec) {
          const nextIdx = (currentSectorIndex + 1) % sectorCount;
          return commitShot(nowSec, 'trackside', 'sector_circuit_cam', leaderCode, false, null, {
            ...pendingDelayExtras,
            sectorIndex: nextIdx,
          });
        }

        return holdCurrentShot(leaderCode, pendingDelayExtras);
      }

      // Transition from race_start_grid or initial state into Sector Circuit Cam
      if (shotElapsed < effectiveMinDwellSec && !phaseChanged && currentReason === 'race_start_grid') {
        return holdCurrentShot(leaderCode, pendingDelayExtras);
      }

      return commitShot(nowSec, 'trackside', 'sector_circuit_cam', leaderCode, false, null, {
        ...pendingDelayExtras,
        sectorIndex: desiredSector,
      });
    },
  };
}
