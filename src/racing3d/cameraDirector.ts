import type { CountryCode } from '../types/tournament';
import type { ActiveIncidentInfo, CameraPovMode } from './cameraManager';
import { CAMERA_DIRECTOR_TUNING } from './physicsTuning';
import type { MarbleLeaderboardEntry, RaceFlagStatus, RacePhase } from './raceController';

export const MIN_CAMERA_DWELL_MS = CAMERA_DIRECTOR_TUNING.minDwellMs;
export const MIN_CAMERA_DWELL_SEC = MIN_CAMERA_DWELL_MS / 1000;

export type DirectorShotReason =
  | 'track_intro_flyover'
  | 'qualifying_grid'
  | 'qualifying_follow'
  | 'race_start_grid'
  | 'lap1_pack'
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

export interface CameraDirectorConfig {
  readonly minDwellMs: number;
  readonly minCutCooldownSec: number;
  readonly maxShotHoldSec: number;
  readonly duelHoldMinSec: number;
  readonly duelHoldMaxSec: number;
  readonly duelGapThresholdSec: number;
  readonly cutawayIntervalSec: number;
  readonly cutawayHoldSec: number;
  readonly incidentReplayCooldownSec: number;
}

export const DEFAULT_CAMERA_DIRECTOR_CONFIG: CameraDirectorConfig = {
  minDwellMs: MIN_CAMERA_DWELL_MS,
  minCutCooldownSec: CAMERA_DIRECTOR_TUNING.minCutCooldownSec,
  maxShotHoldSec: CAMERA_DIRECTOR_TUNING.maxShotHoldSec,
  duelHoldMinSec: CAMERA_DIRECTOR_TUNING.duelHoldMinSec,
  duelHoldMaxSec: CAMERA_DIRECTOR_TUNING.duelHoldMaxSec,
  duelGapThresholdSec: CAMERA_DIRECTOR_TUNING.duelGapThresholdSec,
  cutawayIntervalSec: CAMERA_DIRECTOR_TUNING.cutawayIntervalSec,
  cutawayHoldSec: CAMERA_DIRECTOR_TUNING.cutawayHoldSec,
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
}

export interface CameraDirectorDecision {
  readonly pov: CameraPovMode;
  readonly broadcastBadge: string;
  readonly targetRacerCode: CountryCode | null;
  readonly reason: DirectorShotReason;
  readonly shouldTriggerReplay: boolean;
  readonly incident: ActiveIncidentInfo | null;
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
  let shotStartedAtSec = 0;
  let lastPhase: RacePhase | null = null;
  let lastCutawayAtSec = -999;
  let nextCutawayMode: 'spectator' | 'drone' = 'spectator';
  let nextDuelMode: 'racer_3rd_person' | 'trackside' = 'racer_3rd_person';
  let incidentCooldownUntilSec = -999;
  let wasReplayActive = false;
  let finishCamLocked = false;

  const commitShot = (
    nowSec: number,
    pov: CameraPovMode,
    reason: DirectorShotReason,
    targetRacerCode: CountryCode | null,
    shouldTriggerReplay = false,
    incident: ActiveIncidentInfo | null = null,
  ): CameraDirectorDecision => {
    const shotChanged =
      pov !== currentPov ||
      reason !== currentReason ||
      shouldTriggerReplay ||
      ((pov === 'racer_3rd_person' || pov === 'trackside') &&
        targetRacerCode !== currentTargetCode);
    if (shotChanged) {
      currentPov = pov;
      currentReason = reason;
      shotStartedAtSec = nowSec;
    }
    currentTargetCode = targetRacerCode;
    return {
      pov: currentPov,
      broadcastBadge: getBroadcastPovBadge(currentPov, currentPov === 'incident_replay'),
      targetRacerCode: currentTargetCode,
      reason: currentReason,
      shouldTriggerReplay,
      incident,
    };
  };

  const holdCurrentShot = (): CameraDirectorDecision => ({
    pov: currentPov,
    broadcastBadge: getBroadcastPovBadge(currentPov, currentPov === 'incident_replay'),
    targetRacerCode: currentTargetCode,
    reason: currentReason,
    shouldTriggerReplay: false,
    incident: null,
  });

  return {
    reset() {
      currentPov = 'drone';
      currentReason = 'track_intro_flyover';
      currentTargetCode = null;
      shotStartedAtSec = 0;
      lastPhase = null;
      lastCutawayAtSec = -999;
      nextCutawayMode = 'spectator';
      nextDuelMode = 'racer_3rd_person';
      incidentCooldownUntilSec = -999;
      wasReplayActive = false;
      finishCamLocked = false;
    },

    evaluate(input) {
      const { nowSec, phase } = input;
      const phaseChanged = lastPhase !== null && lastPhase !== phase;
      const leaderCode =
        input.leaderboard.find((e) => e.status !== 'dnf')?.code ??
        input.leaderboard[0]?.code ??
        null;

      if (phaseChanged) {
        shotStartedAtSec = nowSec;
        if (phase === 'RACING_10_LAPS') {
          lastCutawayAtSec = nowSec;
          finishCamLocked = false;
        } else if (phase !== 'FINISHED') {
          finishCamLocked = false;
        }
      }
      lastPhase = phase;

      // 1. Track Intro -> Drone Flyover
      if (phase === 'IDLE' || phase === 'TRACK_INTRO') {
        wasReplayActive = false;
        finishCamLocked = false;
        return commitShot(nowSec, 'drone', 'track_intro_flyover', null);
      }

      const isFinalLap =
        input.totalLaps > 1
          ? input.leaderCompletedLaps >= input.totalLaps - 1
          : input.leaderSampleT >= 0.72 || Boolean(input.leaderFinished);
      const nearFinishApproach =
        isFinalLap &&
        (input.leaderSampleT >= 0.78 ||
          Boolean(input.leaderFinished) ||
          input.flagStatus === 'CHEQUERED');

      // 2. Red Flag Critical Preemption (always allowed to interrupt dwell time & cooldown)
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
          );
        }
        if (
          input.hasPendingIncident &&
          input.activeIncident?.kind === 'red_flag' &&
          input.replayAvailable &&
          !isFinalLap
        ) {
          wasReplayActive = true;
          incidentCooldownUntilSec = nowSec + config.incidentReplayCooldownSec;
          return commitShot(
            nowSec,
            'incident_replay',
            'incident_replay',
            input.activeIncident.primaryCode ?? leaderCode,
            true,
            input.activeIncident,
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
        return commitShot(nowSec, 'finish_cam', 'finish_cam_lock', leaderCode);
      }

      if (phase === 'FINISHED' && finishCamLocked && input.phaseClockSec < 4.5) {
        wasReplayActive = false;
        return commitShot(nowSec, 'finish_cam', 'finish_cam_lock', leaderCode);
      }

      // 2c. Disable Incident Replay 100% on Lap 10 (Final Lap)
      if (phase === 'RACING_10_LAPS' && isFinalLap) {
        if (wasReplayActive || input.isReplayActive) {
          wasReplayActive = false;
          return commitShot(nowSec, 'follow_leader', 'final_lap_lock', leaderCode);
        }
      }

      // 3. Active Instant Replay or Urgent Incident (Critical Preemption)
      if (input.isReplayActive) {
        wasReplayActive = true;
        return commitShot(
          nowSec,
          'incident_replay',
          'incident_replay',
          input.activeIncident?.primaryCode ?? leaderCode,
          false,
          input.activeIncident,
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
          return commitShot(nowSec, 'follow_leader', 'follow_leader_base', leaderCode);
        }
      }

      if (
        phase === 'RACING_10_LAPS' &&
        !isFinalLap &&
        input.hasPendingIncident &&
        input.activeIncident &&
        isReplayEligibleIncident(input.activeIncident.kind) &&
        (nowSec >= incidentCooldownUntilSec || input.activeIncident.kind === 'red_flag')
      ) {
        const inc = input.activeIncident;
        if (input.replayAvailable) {
          incidentCooldownUntilSec = nowSec + config.incidentReplayCooldownSec;
          wasReplayActive = true;
          return commitShot(
            nowSec,
            'incident_replay',
            'incident_replay',
            inc.primaryCode ?? leaderCode,
            true,
            inc,
          );
        }
      }

      // 4. Finished Celebration (keep Finish Cam steady for front pack crossing, then Drone)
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
        return commitShot(nowSec, 'trackside', 'qualifying_grid', leaderCode);
      }

      // 6. Solo Qualifying -> Steady Follow Cam on active runner
      if (phase === 'QUALIFYING_SPRINT') {
        const activeQualCode =
          input.leaderboard.find((e) => e.status === 'qualifying')?.code ?? leaderCode;
        return commitShot(nowSec, 'follow_leader', 'qualifying_follow', activeQualCode);
      }

      // 7. Main Race — Final Lap steady lock & normal dwell-protected switches
      const shotElapsed = Math.max(0, nowSec - shotStartedAtSec);

      if (isFinalLap) {
        if (
          currentPov !== 'follow_leader' &&
          !phaseChanged &&
          shotElapsed < effectiveMinDwellSec
        ) {
          return holdCurrentShot();
        }
        return commitShot(nowSec, 'follow_leader', 'final_lap_lock', leaderCode);
      }

      // 8. Main Race — Start & Early Lap 1 (enforce strict dwell time before leaving start grid)
      if (input.leaderCompletedLaps === 0 && input.raceClockSec < 9.5) {
        if (input.raceClockSec < 4.5) {
          return commitShot(nowSec, 'trackside', 'race_start_grid', leaderCode);
        }
        if (
          currentReason === 'race_start_grid' &&
          !phaseChanged &&
          shotElapsed < effectiveMinDwellSec
        ) {
          return holdCurrentShot();
        }
        return commitShot(nowSec, 'follow_leader', 'lap1_pack', leaderCode);
      }

      // 9. Main Race — Strict Minimum Dwell Time Guard (MIN_CAMERA_DWELL_MS = 5500ms)
      if (shotElapsed < effectiveMinDwellSec && !phaseChanged) {
        return holdCurrentShot();
      }

      const tightDuel = findTop5TightDuel(input.leaderboard, config.duelGapThresholdSec);
      const inDuelShot =
        currentReason === 'tight_duel_onboard' || currentReason === 'tight_duel_trackside';

      if (inDuelShot) {
        const shouldHoldDuel =
          shotElapsed < config.duelHoldMinSec ||
          (tightDuel !== null && shotElapsed < config.duelHoldMaxSec);
        if (shouldHoldDuel) {
          return holdCurrentShot();
        }
        return commitShot(nowSec, 'follow_leader', 'follow_leader_base', leaderCode);
      }

      // Trigger Tight Top-5 Duel Cut (gap < 0.4s)
      if (tightDuel) {
        const chosenMode = nextDuelMode;
        nextDuelMode = chosenMode === 'racer_3rd_person' ? 'trackside' : 'racer_3rd_person';
        if (chosenMode === 'racer_3rd_person') {
          return commitShot(
            nowSec,
            'racer_3rd_person',
            'tight_duel_onboard',
            tightDuel.behindCode,
          );
        }
        return commitShot(nowSec, 'trackside', 'tight_duel_trackside', tightDuel.aheadCode);
      }

      // Return from Grandstand / Drone cutaway back to Follow Leader
      if (
        (currentPov === 'spectator' || currentPov === 'drone') &&
        shotElapsed >= config.cutawayHoldSec
      ) {
        return commitShot(nowSec, 'follow_leader', 'follow_leader_base', leaderCode);
      }

      // Periodic Grandstand & Drone cutaways
      if (nowSec - lastCutawayAtSec >= config.cutawayIntervalSec) {
        const cutaway = nextCutawayMode;
        nextCutawayMode = cutaway === 'spectator' ? 'drone' : 'spectator';
        lastCutawayAtSec = nowSec;
        return commitShot(
          nowSec,
          cutaway,
          cutaway === 'spectator' ? 'grandstand_cutaway' : 'drone_cutaway',
          leaderCode,
        );
      }

      // Return stale trackside/onboard to base Follow Leader
      if (
        (currentPov === 'trackside' || currentPov === 'racer_3rd_person') &&
        shotElapsed >= config.maxShotHoldSec
      ) {
        return commitShot(nowSec, 'follow_leader', 'follow_leader_base', leaderCode);
      }

      return commitShot(nowSec, 'follow_leader', 'follow_leader_base', leaderCode);
    },
  };
}
