import type { CountryCode } from '../types/tournament';
import type { ActiveIncidentInfo, CameraPovMode } from './cameraManager';
import { CAMERA_DIRECTOR_TUNING } from './physicsTuning';
import type { MarbleLeaderboardEntry, RacePhase } from './raceController';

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
  | 'finish_line_trackside'
  | 'grandstand_cutaway'
  | 'drone_cutaway'
  | 'follow_leader_base'
  | 'finish_celebration';

export interface CameraDirectorConfig {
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

  const commitShot = (
    nowSec: number,
    pov: CameraPovMode,
    reason: DirectorShotReason,
    targetRacerCode: CountryCode | null,
    shouldTriggerReplay = false,
    incident: ActiveIncidentInfo | null = null,
  ): CameraDirectorDecision => {
    const changed =
      pov !== currentPov ||
      reason !== currentReason ||
      targetRacerCode !== currentTargetCode ||
      shouldTriggerReplay;
    if (changed) {
      currentPov = pov;
      currentReason = reason;
      currentTargetCode = targetRacerCode;
      shotStartedAtSec = nowSec;
    }
    return {
      pov: currentPov,
      broadcastBadge: getBroadcastPovBadge(currentPov, currentPov === 'incident_replay'),
      targetRacerCode: currentTargetCode,
      reason: currentReason,
      shouldTriggerReplay,
      incident,
    };
  };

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
        }
      }
      lastPhase = phase;

      // 1. Track Intro -> Drone Flyover
      if (phase === 'IDLE' || phase === 'TRACK_INTRO') {
        wasReplayActive = false;
        return commitShot(nowSec, 'drone', 'track_intro_flyover', null);
      }

      // 2. Active Instant Replay or Urgent Incident (Yellow Flag / DNF / Crash)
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

      if (wasReplayActive && !input.isReplayActive) {
        wasReplayActive = false;
        shotStartedAtSec = nowSec - config.minCutCooldownSec;
      }

      if (
        input.hasPendingIncident &&
        input.activeIncident &&
        nowSec >= incidentCooldownUntilSec
      ) {
        const inc = input.activeIncident;
        const isUrgent =
          inc.kind === 'yellow_flag' ||
          inc.kind === 'emergency_marble' ||
          inc.kind === 'dnf_oob' ||
          inc.kind === 'dnf_stuck' ||
          inc.kind === 'red_flag' ||
          inc.kind === 'collision';
        if (isUrgent) {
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
          incidentCooldownUntilSec = nowSec + 4.5;
          return commitShot(
            nowSec,
            'trackside',
            'incident_trackside',
            inc.primaryCode ?? leaderCode,
            false,
            inc,
          );
        }
      }

      // 3. Finished / Red Flagged Celebration & Wrap-up
      if (phase === 'FINISHED' || phase === 'RED_FLAGGED') {
        if (input.phaseClockSec < 3.2) {
          return commitShot(nowSec, 'trackside', 'finish_celebration', leaderCode);
        }
        return commitShot(nowSec, 'drone', 'finish_celebration', leaderCode);
      }

      // 4. Starting Grid Countdown -> Start Grid Trackside
      if (phase === 'GRID_READY') {
        return commitShot(nowSec, 'trackside', 'qualifying_grid', leaderCode);
      }

      // 5. Qualifying Sprint -> Start Trackside then Follow Leader
      if (phase === 'QUALIFYING_SPRINT') {
        if (input.phaseClockSec < 4.5) {
          return commitShot(nowSec, 'trackside', 'qualifying_grid', leaderCode);
        }
        return commitShot(nowSec, 'follow_leader', 'qualifying_follow', leaderCode);
      }

      // 6. Main Race — Final Lap Lock (strictly Follow Leader / Trackside Finish)
      const isFinalLap =
        input.totalLaps > 1 && input.leaderCompletedLaps >= input.totalLaps - 1;
      if (isFinalLap) {
        const nearFinish = input.leaderSampleT >= 0.86 || input.leaderSampleT <= 0.12;
        if (nearFinish) {
          return commitShot(nowSec, 'trackside', 'finish_line_trackside', leaderCode);
        }
        return commitShot(nowSec, 'follow_leader', 'final_lap_lock', leaderCode);
      }

      // 7. Main Race — Start & Early Lap 1
      if (input.leaderCompletedLaps === 0 && input.raceClockSec < 9.5) {
        if (input.raceClockSec < 4.5) {
          return commitShot(nowSec, 'trackside', 'race_start_grid', leaderCode);
        }
        return commitShot(nowSec, 'follow_leader', 'lap1_pack', leaderCode);
      }

      // 8. Main Race — Active Shot Cooldown & Tight Duel / Cutaway Orchestration
      const shotElapsed = Math.max(0, nowSec - shotStartedAtSec);
      const tightDuel = findTop5TightDuel(input.leaderboard, config.duelGapThresholdSec);
      const inDuelShot =
        currentReason === 'tight_duel_onboard' || currentReason === 'tight_duel_trackside';

      if (inDuelShot) {
        const shouldHoldDuel =
          shotElapsed < config.duelHoldMinSec ||
          (tightDuel !== null && shotElapsed < config.duelHoldMaxSec);
        if (shouldHoldDuel) {
          return {
            pov: currentPov,
            broadcastBadge: getBroadcastPovBadge(currentPov, false),
            targetRacerCode: currentTargetCode,
            reason: currentReason,
            shouldTriggerReplay: false,
            incident: null,
          };
        }
        return commitShot(nowSec, 'follow_leader', 'follow_leader_base', leaderCode);
      }

      // Respect minimum cooldown between routine cuts
      if (shotElapsed < config.minCutCooldownSec && !phaseChanged) {
        return {
          pov: currentPov,
          broadcastBadge: getBroadcastPovBadge(currentPov, false),
          targetRacerCode: currentTargetCode,
          reason: currentReason,
          shouldTriggerReplay: false,
          incident: null,
        };
      }

      // Trigger Tight Top-5 Duel Cut (gap < 0.4s) for 4–6s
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
