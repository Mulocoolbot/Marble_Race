// @vitest-environment node
import RAPIER from '@dimforge/rapier3d-compat';
import { describe, expect, it } from 'vitest';
import {
  createCameraDirector,
  DEFAULT_CAMERA_DIRECTOR_CONFIG,
  findTop5TightDuel,
  getBroadcastPovBadge,
  INCIDENT_REPLAY_DELAY_MS,
  MIN_CAMERA_DWELL_MS,
  QUALIFYING_PIP_DURATION_MS,
  type CameraDirectorInput,
} from '../cameraDirector';
import { createCameraManager } from '../cameraManager';
import { computeSideOnFinishCamPose } from '../cameraSightlines';
import { CAMERA_DIRECTOR_TUNING, RACE_PACING_TUNING } from '../physicsTuning';
import {
  createRaceSimulationController,
  type MarbleLeaderboardEntry,
  type RaceTelemetrySnapshot,
} from '../raceController';
import type { ReplayFrame } from '../replayBuffer';
import { samplePointAtT, sampleTrackBlueprint } from '../trackSpline';
import { getTrackForRound } from '../tracks';
import { PHYSICS_DT } from '../trackTypes';

function makeEntry(
  code: string,
  position: number,
  gapToLeaderSec: number | null,
  status: 'racing' | 'dnf' = 'racing',
): MarbleLeaderboardEntry {
  return {
    code,
    position,
    lap: 3,
    completedLaps: 2,
    checkpointIndex: 1,
    progressM: 400 - position * 5,
    totalLapProgress: 2.3,
    gapToLeaderSec,
    lapsDown: 0,
    bestLapMs: 14000,
    lastLapMs: 14000,
    status,
    isStuck: false,
    dnfReason: null,
    dnfLap: null,
  };
}

function makeInput(overrides: Partial<CameraDirectorInput> = {}): CameraDirectorInput {
  return {
    nowSec: 20,
    phase: 'RACING_10_LAPS',
    raceClockSec: 15,
    phaseClockSec: 15,
    leaderCompletedLaps: 2,
    totalLaps: 10,
    leaderSampleT: 0.45,
    leaderboard: [
      makeEntry('IDN', 1, 0),
      makeEntry('JPN', 2, 0.85),
      makeEntry('BRA', 3, 1.9),
      makeEntry('AUS', 4, 2.7),
      makeEntry('GBR', 5, 3.8),
      makeEntry('USA', 6, 4.05),
    ],
    isReplayActive: false,
    replayAvailable: true,
    hasPendingIncident: false,
    activeIncident: null,
    ...overrides,
  };
}

describe('Sprint 11 — AI Broadcast Camera Director', () => {
  it('maps all 7 POV modes including FINISH CAM to MotoGP-style read-only broadcast badges', () => {
    expect(getBroadcastPovBadge('drone')).toBe('HELI CAM');
    expect(getBroadcastPovBadge('racer_3rd_person')).toBe('ONBOARD');
    expect(getBroadcastPovBadge('trackside')).toBe('TRACKSIDE');
    expect(getBroadcastPovBadge('spectator')).toBe('GRANDSTAND');
    expect(getBroadcastPovBadge('follow_leader')).toBe('FOLLOW CAM');
    expect(getBroadcastPovBadge('finish_cam')).toBe('FINISH CAM');
    expect(getBroadcastPovBadge('incident_replay')).toBe('REPLAY');
    expect(getBroadcastPovBadge('follow_leader', true)).toBe('REPLAY');
  });

  it('directs TRACK_INTRO to Drone Flyover and Start/Early Lap 1 to Trackside -> Follow Leader', () => {
    const director = createCameraDirector();

    const intro = director.evaluate(
      makeInput({
        nowSec: 1.0,
        phase: 'TRACK_INTRO',
        raceClockSec: 0,
        phaseClockSec: 1.0,
        leaderCompletedLaps: 0,
      }),
    );
    expect(intro.pov).toBe('drone');
    expect(intro.broadcastBadge).toBe('HELI CAM');
    expect(intro.reason).toBe('track_intro_flyover');

    const gridReady = director.evaluate(
      makeInput({
        nowSec: 12.0,
        phase: 'GRID_READY',
        raceClockSec: 0,
        phaseClockSec: 1.0,
        leaderCompletedLaps: 0,
      }),
    );
    expect(gridReady.pov).toBe('trackside');
    expect(gridReady.broadcastBadge).toBe('TRACKSIDE');

    const startGrid = director.evaluate(
      makeInput({
        nowSec: 15.0,
        phase: 'RACING_10_LAPS',
        raceClockSec: 1.5,
        phaseClockSec: 1.5,
        leaderCompletedLaps: 0,
      }),
    );
    expect(startGrid.pov).toBe('trackside');
    expect(startGrid.reason).toBe('race_start_grid');

    // At t=20.0 (5.0s < 5.5s MIN_CAMERA_DWELL_MS) -> holds trackside anti-jitter
    const earlyLap1Hold = director.evaluate(
      makeInput({
        nowSec: 20.0,
        phase: 'RACING_10_LAPS',
        raceClockSec: 6.5,
        phaseClockSec: 6.5,
        leaderCompletedLaps: 0,
      }),
    );
    expect(earlyLap1Hold.pov).toBe('trackside');
    expect(earlyLap1Hold.reason).toBe('race_start_grid');

    // Once 5.5s dwell passes (t=21.0, 6.0s elapsed) -> cuts cleanly to Follow Leader
    const earlyLap1 = director.evaluate(
      makeInput({
        nowSec: 21.0,
        phase: 'RACING_10_LAPS',
        raceClockSec: 7.5,
        phaseClockSec: 7.5,
        leaderCompletedLaps: 0,
      }),
    );
    expect(earlyLap1.pov).toBe('follow_leader');
    expect(earlyLap1.reason).toBe('lap1_pack');
  });

  it('cuts to 3rd-Person/Trackside on tight Top-5 duels (< 0.4s) after MIN_CAMERA_DWELL_MS (5500ms) and ignores gaps outside Top 5', () => {
    expect(MIN_CAMERA_DWELL_MS).toBe(5500);

    // Only P5 vs P6 is tight (0.25s) -> outside top 5 so ignored
    const outsideTop5 = findTop5TightDuel(makeInput().leaderboard, 0.4);
    expect(outsideTop5).toBeNull();

    const director = createCameraDirector();
    // Establish base follow_leader shot at t=20
    const base = director.evaluate(makeInput({ nowSec: 20, raceClockSec: 15 }));
    expect(base.pov).toBe('follow_leader');

    // Tight duel appears at t=25.3 (5.3s < 5.5s MIN_CAMERA_DWELL_MS) -> stays on follow_leader (anti-jitter!)
    const duelLb = [
      makeEntry('IDN', 1, 0),
      makeEntry('JPN', 2, 0.24),
      makeEntry('BRA', 3, 1.5),
      makeEntry('AUS', 4, 2.4),
      makeEntry('GBR', 5, 3.2),
    ];
    const duringDwell = director.evaluate(
      makeInput({ nowSec: 25.3, raceClockSec: 20.3, leaderboard: duelLb }),
    );
    expect(duringDwell.pov).toBe('follow_leader');

    // Once dwell time expires (t=26.0, 6.0s >= 5.5s) -> cuts to ONBOARD behind chasing racer JPN
    const duelCut = director.evaluate(
      makeInput({ nowSec: 26.0, raceClockSec: 21.0, leaderboard: duelLb }),
    );
    expect(duelCut.pov).toBe('racer_3rd_person');
    expect(duelCut.broadcastBadge).toBe('ONBOARD');
    expect(duelCut.targetRacerCode).toBe('JPN');

    // Holds duel shot at t=29 (3s elapsed)
    const duelHold = director.evaluate(
      makeInput({ nowSec: 29.0, raceClockSec: 24.0 }),
    );
    expect(duelHold.pov).toBe('racer_3rd_person');

    // After duel hold expires (t=34.0, 8s elapsed) -> returns to follow_leader
    const afterDuel = director.evaluate(
      makeInput({ nowSec: 34.0, raceClockSec: 29.0 }),
    );
    expect(afterDuel.pov).toBe('follow_leader');

    // Immediate cut attempt at t=36 (< 5.5s after returning to follow_leader) -> blocked by dwell guard
    const blockedSecondCut = director.evaluate(
      makeInput({ nowSec: 36.0, raceClockSec: 31.0, leaderboard: duelLb }),
    );
    expect(blockedSecondCut.pov).toBe('follow_leader');

    // Once 5.5s dwell passes (t=40.0) -> cuts to Trackside
    const secondDuelCut = director.evaluate(
      makeInput({ nowSec: 40.0, raceClockSec: 35.0, leaderboard: duelLb }),
    );
    expect(secondDuelCut.pov).toBe('trackside');
    expect(secondDuelCut.targetRacerCode).toBe('IDN');
  });

  it('preempts dwell time ONLY for INCIDENT_REPLAY, RED_FLAG, and steady FINISH_CAM', () => {
    const director = createCameraDirector();
    director.evaluate(makeInput({ nowSec: 20, raceClockSec: 15 }));

    // Urgent Yellow Flag incident holds live for 5-10s reaction delay, then overrides dwell with -10s replay
    const incidentInput = makeInput({
      nowSec: 21,
      raceClockSec: 16,
      hasPendingIncident: true,
      replayAvailable: true,
      activeIncident: {
        kind: 'yellow_flag',
        primaryCode: 'BRA',
        secondaryCodes: [],
        position: [1, 2, 3],
        lap: 3,
        startedAtSec: 16,
      },
    });
    const pendingDecision = director.evaluate(incidentInput);
    expect(pendingDecision.shouldTriggerReplay).toBe(false);
    expect(pendingDecision.isReplayPendingDelay).toBe(true);

    const incidentDecision = director.evaluate({
      ...incidentInput,
      nowSec: 21 + INCIDENT_REPLAY_DELAY_MS / 1000 + 0.1,
      raceClockSec: 16 + INCIDENT_REPLAY_DELAY_MS / 1000 + 0.1,
    });
    expect(incidentDecision.pov).toBe('incident_replay');
    expect(incidentDecision.broadcastBadge).toBe('REPLAY');
    expect(incidentDecision.shouldTriggerReplay).toBe(true);
    expect(incidentDecision.replaySeekOffsetSec).toBe(-10);
    expect(incidentDecision.targetRacerCode).toBe('BRA');

    // Final Lap mid-circuit -> Follow Leader, then approaching finish line -> immediately preempts to steady FINISH_CAM
    const finalLapMid = director.evaluate(
      makeInput({
        nowSec: 45,
        raceClockSec: 40,
        leaderCompletedLaps: 9,
        totalLaps: 10,
        leaderSampleT: 0.5,
      }),
    );
    expect(finalLapMid.pov).toBe('follow_leader');
    expect(finalLapMid.reason).toBe('final_lap_lock');

    const finalLapFinish = director.evaluate(
      makeInput({
        nowSec: 46.2,
        raceClockSec: 41.2,
        leaderCompletedLaps: 9,
        totalLaps: 10,
        leaderSampleT: 0.85,
      }),
    );
    expect(finalLapFinish.pov).toBe('finish_cam');
    expect(finalLapFinish.broadcastBadge).toBe('FINISH CAM');
    expect(finalLapFinish.reason).toBe('finish_cam_lock');

    // Stays locked in FINISH_CAM as winner crosses & front pack finishes
    const finishedCapture = director.evaluate(
      makeInput({
        nowSec: 48.0,
        phase: 'FINISHED',
        raceClockSec: 43.0,
        phaseClockSec: 1.5,
        leaderCompletedLaps: 10,
        totalLaps: 10,
        leaderSampleT: 0.96,
      }),
    );
    expect(finishedCapture.pov).toBe('finish_cam');
    expect(finishedCapture.broadcastBadge).toBe('FINISH CAM');

    // Red Flag immediately preempts any dwell window
    const rfDirector = createCameraDirector();
    rfDirector.evaluate(makeInput({ nowSec: 10, raceClockSec: 5 }));
    const rfDecision = rfDirector.evaluate(
      makeInput({
        nowSec: 10.5,
        phase: 'RED_FLAGGED',
        phaseClockSec: 0.2,
        flagStatus: 'RED',
      }),
    );
    expect(rfDecision.pov).toBe('trackside');
  });

  it('locks FINISH_CAM in CameraManager at a steady stationary position facing oncoming marbles', () => {
    const track = getTrackForRound(1);
    const sampled = sampleTrackBlueprint(track);
    const camMgr = createCameraManager({
      blueprint: track,
      sampled,
      width: 1280,
      height: 720,
      enableAutoDirector: true,
    });

    const baseSnapshot: RaceTelemetrySnapshot = {
      phase: 'RACING_10_LAPS',
      flagStatus: 'GREEN',
      raceClockSec: 95,
      phaseClockSec: 95,
      countdownSec: 0,
      totalLaps: 10,
      leaderCompletedLaps: 9,
      loopLengthM: 180,
      weatherState: {
        weather: 'clear',
        trackFriction: 0.018,
        windAccelX: 0,
        windAccelZ: 0,
        gustIntensity: 0,
        stormSeverity: 0,
        extremeStormDurationSec: 0,
        shouldTriggerRedFlag: false,
      },
      conveyorStopped: true,
      startGateOpen: true,
      qualifyingGrid: ['IDN', 'JPN'],
      leaderboard: [makeEntry('IDN', 1, 0), makeEntry('JPN', 2, 0.35)],
      fastestLapCode: 'IDN',
      fastestLapMs: 14000,
      emergencyMarble: {
        active: false,
        targetCode: null,
        position: null,
        quaternion: null,
        respawnCount: 0,
      },
      redFlagReason: null,
      activeStuckCodes: [],
      result: null,
      calculatedPoints: null,
    };

    const posA = sampled.samples[Math.floor(sampled.samples.length * 0.84)]!.position;
    const posB = sampled.samples[Math.floor(sampled.samples.length * 0.92)]!.position;

    const ctx1 = camMgr.update({
      dt: 0.016,
      wallNowMs: 10_000,
      snapshot: baseSnapshot,
      transforms: [
        {
          code: 'IDN',
          position: posA,
          quaternion: [0, 0, 0, 1],
          velocity: [0, 0, 12],
          sampleT: 0.84,
          status: 'racing',
          isStuck: false,
        },
      ],
    });
    expect(ctx1.activePov).toBe('finish_cam');
    expect(ctx1.broadcastBadge).toBe('FINISH CAM');
    const camPos1 = camMgr.mainCamera.position.clone();
    const camQuat1 = camMgr.mainCamera.quaternion.clone();

    // Even as the marble advances rapidly, FINISH_CAM stays rock-steady (0 movement/jitter)
    camMgr.update({
      dt: 0.016,
      wallNowMs: 10_500,
      snapshot: baseSnapshot,
      transforms: [
        {
          code: 'IDN',
          position: posB,
          quaternion: [0, 0, 0, 1],
          velocity: [0, 0, 15],
          sampleT: 0.92,
          status: 'racing',
          isStuck: false,
        },
      ],
    });
    expect(camMgr.mainCamera.position.distanceTo(camPos1)).toBeCloseTo(0, 6);
    expect(camMgr.mainCamera.quaternion.angleTo(camQuat1)).toBeCloseTo(0, 6);
  });

  it('periodically inserts Grandstand and Drone cutaways while enforcing minimum dwell cooldown', () => {
    const director = createCameraDirector({
      minCutCooldownSec: 5.5,
      cutawayIntervalSec: 12.0,
      cutawayHoldSec: 5.6,
    });

    // Establish race start -> follow_leader at t=15
    expect(director.evaluate(makeInput({ nowSec: 15, raceClockSec: 10 })).pov).toBe('follow_leader');

    // At t=28 (> 12s since race start & > 5.5s dwell) -> Grandstand cutaway
    const grandstand = director.evaluate(makeInput({ nowSec: 28, raceClockSec: 23 }));
    expect(grandstand.pov).toBe('spectator');
    expect(grandstand.broadcastBadge).toBe('GRANDSTAND');

    // At t=31 (< 5.5s dwell) -> still holds Grandstand
    expect(director.evaluate(makeInput({ nowSec: 31, raceClockSec: 26 })).pov).toBe('spectator');

    // At t=34 (> 5.6s cutawayHoldSec) -> returns to Follow Leader
    expect(director.evaluate(makeInput({ nowSec: 34, raceClockSec: 29 })).pov).toBe('follow_leader');

    // At t=41 (> 12s since last cutaway at 28 & > 5.5s dwell) -> Drone cutaway
    const drone = director.evaluate(makeInput({ nowSec: 41, raceClockSec: 36 }));
    expect(drone.pov).toBe('drone');
    expect(drone.broadcastBadge).toBe('HELI CAM');
  });

  it('triggers FINISH_CAM on Lap 10 even with 1 surviving active marble and a simultaneous DNF incident or replay', () => {
    const director = createCameraDirector();
    director.evaluate(makeInput({ nowSec: 10, raceClockSec: 5 }));

    const loneSurvivorFinish = director.evaluate(
      makeInput({
        nowSec: 95,
        raceClockSec: 90,
        leaderCompletedLaps: 9,
        totalLaps: 10,
        leaderSampleT: 0.86,
        isReplayActive: true,
        hasPendingIncident: true,
        replayAvailable: true,
        activeIncident: {
          kind: 'dnf_oob',
          primaryCode: 'AUS',
          secondaryCodes: [],
          position: [0, -10, 0],
          lap: 10,
          startedAtSec: 89.8,
        },
        leaderboard: [
          makeEntry('IDN', 1, 0, 'racing'),
          makeEntry('JPN', 2, 1.4, 'dnf'),
          makeEntry('AUS', 3, 2.2, 'dnf'),
        ],
      }),
    );

    expect(loneSurvivorFinish.pov).toBe('finish_cam');
    expect(loneSurvivorFinish.broadcastBadge).toBe('FINISH CAM');
    expect(loneSurvivorFinish.targetRacerCode).toBe('IDN');
    expect(loneSurvivorFinish.shouldTriggerReplay).toBe(false);
  });

  it('triggers Incident Replay ONLY for DNF OOB, Yellow Flag, and Red Flag, never normal collisions', () => {
    const director = createCameraDirector();
    director.evaluate(makeInput({ nowSec: 20, raceClockSec: 15 }));

    // Normal marble-to-marble collision must NOT trigger Incident Replay
    const collisionDecision = director.evaluate(
      makeInput({
        nowSec: 22,
        raceClockSec: 17,
        hasPendingIncident: true,
        replayAvailable: true,
        activeIncident: {
          kind: 'collision',
          primaryCode: 'JPN',
          secondaryCodes: ['BRA'],
          position: [2, 3, 4],
          lap: 3,
          startedAtSec: 17,
        },
      }),
    );
    expect(collisionDecision.shouldTriggerReplay).toBe(false);
    expect(collisionDecision.pov).toBe('follow_leader');

    // stuck_timeout DNF must NOT trigger Incident Replay either (only OOB DNF, Yellow Flag, Red Flag)
    const stuckDnfDecision = director.evaluate(
      makeInput({
        nowSec: 23,
        raceClockSec: 18,
        hasPendingIncident: true,
        replayAvailable: true,
        activeIncident: {
          kind: 'dnf_stuck',
          primaryCode: 'AUS',
          secondaryCodes: [],
          position: [2, 3, 4],
          lap: 3,
          startedAtSec: 18,
        },
      }),
    );
    expect(stuckDnfDecision.shouldTriggerReplay).toBe(false);

    // Out-of-Bounds DNF DOES trigger Incident Replay after 5-10s live reaction delay
    const oobInput = makeInput({
      nowSec: 24,
      raceClockSec: 19,
      hasPendingIncident: true,
      replayAvailable: true,
      activeIncident: {
        kind: 'dnf_oob',
        primaryCode: 'BRA',
        secondaryCodes: [],
        position: [0, -12, 0],
        lap: 3,
        startedAtSec: 19,
      },
    });
    expect(director.evaluate(oobInput).isReplayPendingDelay).toBe(true);
    const oobDecision = director.evaluate({
      ...oobInput,
      nowSec: 30.6,
      raceClockSec: 25.6,
    });
    expect(oobDecision.shouldTriggerReplay).toBe(true);
    expect(oobDecision.pov).toBe('incident_replay');
    expect(oobDecision.replaySeekOffsetSec).toBe(-10);
  });

  it('enforces 25-30s Global Replay Cooldown after replay ends, allows Red Flag bypass after 5-10s delay, and disables replay on Lap 10', () => {
    expect(DEFAULT_CAMERA_DIRECTOR_CONFIG.incidentReplayCooldownSec).toBeGreaterThanOrEqual(25);
    expect(DEFAULT_CAMERA_DIRECTOR_CONFIG.incidentReplayCooldownSec).toBeLessThanOrEqual(30);
    expect(CAMERA_DIRECTOR_TUNING.incidentReplayDelayMs).toBeGreaterThanOrEqual(5000);
    expect(CAMERA_DIRECTOR_TUNING.incidentReplayDelayMs).toBeLessThanOrEqual(10000);
    expect(CAMERA_DIRECTOR_TUNING.incidentReplayPreRollSec).toBe(10.0);
    expect(CAMERA_DIRECTOR_TUNING.incidentReplayDurationSec).toBeGreaterThanOrEqual(8.0);
    expect(CAMERA_DIRECTOR_TUNING.incidentReplayDurationSec).toBeLessThanOrEqual(14.0);

    const director = createCameraDirector();
    director.evaluate(makeInput({ nowSec: 20, raceClockSec: 15 }));

    // Trigger first Yellow Flag at t=21, wait 6.6s delay -> triggers at t=27.6
    const yfInput = makeInput({
      nowSec: 21,
      raceClockSec: 16,
      hasPendingIncident: true,
      replayAvailable: true,
      activeIncident: {
        kind: 'yellow_flag',
        primaryCode: 'BRA',
        secondaryCodes: [],
        position: [1, 2, 3],
        lap: 3,
        startedAtSec: 16,
      },
    });
    expect(director.evaluate(yfInput).isReplayPendingDelay).toBe(true);
    const first = director.evaluate({ ...yfInput, nowSec: 27.6, raceClockSec: 22.6 });
    expect(first.shouldTriggerReplay).toBe(true);

    // Replay plays and ends at t=37.0 -> cooldown starts AFTER replay ends (+28s -> until 65.0)
    director.evaluate(
      makeInput({
        nowSec: 32,
        raceClockSec: 27,
        isReplayActive: true,
      }),
    );
    director.evaluate(
      makeInput({
        nowSec: 37.0,
        raceClockSec: 32.0,
        isReplayActive: false,
      }),
    );

    // At t=48 (< 65.0 cooldown) -> second DNF OOB replay is BLOCKED even after 6.5s
    const blocked = director.evaluate(
      makeInput({
        nowSec: 48,
        raceClockSec: 43,
        hasPendingIncident: true,
        replayAvailable: true,
        activeIncident: {
          kind: 'dnf_oob',
          primaryCode: 'AUS',
          secondaryCodes: [],
          position: [0, -10, 0],
          lap: 5,
          startedAtSec: 35,
        },
      }),
    );
    expect(blocked.shouldTriggerReplay).toBe(false);
    expect(blocked.pov).not.toBe('incident_replay');

    // Red Flag bypasses active cooldown after its 6.5s live delay
    const rfInput = makeInput({
      nowSec: 49,
      raceClockSec: 44,
      phase: 'RED_FLAGGED',
      flagStatus: 'RED',
      hasPendingIncident: true,
      replayAvailable: true,
      activeIncident: {
        kind: 'red_flag',
        primaryCode: 'IDN',
        secondaryCodes: [],
        position: [2, 3, 4],
        lap: 5,
        startedAtSec: 44,
      },
    });
    expect(director.evaluate(rfInput).isReplayPendingDelay).toBe(true);
    const redFlagBypass = director.evaluate({
      ...rfInput,
      nowSec: 55.6,
      raceClockSec: 50.6,
    });
    expect(redFlagBypass.shouldTriggerReplay).toBe(true);
    expect(redFlagBypass.pov).toBe('incident_replay');

    // On Lap 10 (Final Lap), replay is 100% disabled even if cooldown expired and Yellow Flag fires
    const lap10Director = createCameraDirector();
    lap10Director.evaluate(makeInput({ nowSec: 20, raceClockSec: 15 }));
    const lap10Blocked = lap10Director.evaluate(
      makeInput({
        nowSec: 95,
        raceClockSec: 90,
        leaderCompletedLaps: 9,
        totalLaps: 10,
        leaderSampleT: 0.35,
        hasPendingIncident: true,
        replayAvailable: true,
        activeIncident: {
          kind: 'yellow_flag',
          primaryCode: 'BRA',
          secondaryCodes: [],
          position: [1, 2, 3],
          lap: 10,
          startedAtSec: 80,
        },
      }),
    );
    expect(lap10Blocked.shouldTriggerReplay).toBe(false);
    expect(lap10Blocked.pov).toBe('follow_leader');
    expect(lap10Blocked.reason).toBe('final_lap_lock');
  });

  it('delays CameraManager incident replay by 5-10s, seeks -10s pre-incident, and drops normal collisions', () => {
    const track = getTrackForRound(1);
    const sampled = sampleTrackBlueprint(track);
    const camMgr = createCameraManager({
      blueprint: track,
      sampled,
      width: 1280,
      height: 720,
      autoReplayOnIncident: true,
      enableAutoDirector: true,
    });

    const baseSnap: RaceTelemetrySnapshot = {
      phase: 'RACING_10_LAPS',
      flagStatus: 'GREEN',
      raceClockSec: 26.5,
      phaseClockSec: 26.5,
      countdownSec: 0,
      totalLaps: 10,
      leaderCompletedLaps: 2,
      loopLengthM: 180,
      weatherState: {
        weather: 'clear',
        trackFriction: 0.018,
        windAccelX: 0,
        windAccelZ: 0,
        gustIntensity: 0,
        stormSeverity: 0,
        extremeStormDurationSec: 0,
        shouldTriggerRedFlag: false,
      },
      conveyorStopped: false,
      startGateOpen: true,
      qualifyingGrid: ['IDN', 'JPN'],
      leaderboard: [makeEntry('IDN', 1, 0), makeEntry('JPN', 2, 0.85)],
      fastestLapCode: 'IDN',
      fastestLapMs: 14000,
      emergencyMarble: {
        active: false,
        targetCode: null,
        position: null,
        quaternion: null,
        respawnCount: 0,
      },
      redFlagReason: null,
      activeStuckCodes: [],
      result: null,
      calculatedPoints: null,
    };

    const pos = sampled.samples[20]!.position;
    // Record 25s @ 30Hz (750 frames from 2.0s to 27.0s)
    for (let i = 0; i < 750; i += 1) {
      const simTimeSec = 2 + i / 30;
      const frame: ReplayFrame = {
        simTimeSec,
        marbles: {
          IDN: { position: pos, quaternion: [0, 0, 0, 1], visible: true, speed: 12 },
          JPN: { position: pos, quaternion: [0, 0, 0, 1], visible: true, speed: 12 },
        },
        emergency: { active: false, position: null, quaternion: null },
        startGate: { position: [0, 0, 0], quaternion: [0, 0, 0, 1] },
      };
      camMgr.recordFrame(frame);
    }

    const transforms = [
      {
        code: 'IDN',
        position: pos,
        quaternion: [0, 0, 0, 1] as const,
        velocity: [0, 0, 10] as const,
        sampleT: 0.25,
        status: 'racing' as const,
        isStuck: false,
      },
    ];

    // Normal collision is ignored
    camMgr.notifyIncident({
      kind: 'collision',
      primaryCode: 'IDN',
      secondaryCodes: ['JPN'],
      position: pos,
      lap: 3,
      startedAtSec: 20,
    });
    const afterCollision = camMgr.update({
      dt: 0.1,
      wallNowMs: 1000,
      snapshot: { ...baseSnap, raceClockSec: 20 },
      transforms,
    });
    expect(afterCollision.isReplayActive).toBe(false);

    // DNF OOB at t=20.0 holds live reaction for 5-10s before seeking -10s (to t=10.0s)
    camMgr.notifyIncident({
      kind: 'dnf_oob',
      primaryCode: 'JPN',
      secondaryCodes: [],
      position: pos,
      lap: 3,
      startedAtSec: 20.0,
    });
    const waitingLive = camMgr.update({
      dt: 0.1,
      wallNowMs: 2000,
      snapshot: { ...baseSnap, raceClockSec: 20.0 },
      transforms,
    });
    expect(waitingLive.isReplayActive).toBe(false);
    expect(waitingLive.isReplayPendingDelay).toBe(true);

    // Advance 6.6s -> replay launches starting at -10s before incident (10.0s) with Live PiP
    const replayStart = camMgr.update({
      dt: 0.1,
      wallNowMs: 8600,
      snapshot: { ...baseSnap, raceClockSec: 26.6 },
      transforms,
    });
    expect(replayStart.isReplayActive).toBe(true);
    expect(replayStart.pipVisible).toBe(true);
    expect(replayStart.replayStartSimTimeSec).toBeCloseTo(10.0, 1);

    // Advance past replay cap -> replay finishes cleanly
    let wallMs = 8600;
    for (let step = 0; step < 110; step += 1) {
      wallMs += 100;
      camMgr.update({
        dt: 0.1,
        wallNowMs: wallMs,
        snapshot: { ...baseSnap, raceClockSec: 26.6 + step * 0.1 },
        transforms,
      });
    }
    expect(camMgr.getFocusContext().isReplayActive).toBe(false);
  });

  it('Sprint 24: triggers 5-second Qualifying Launch Cam PiP on marbles #2, #3, #4+ and resets timer on subsequent launches', () => {
    expect(QUALIFYING_PIP_DURATION_MS).toBe(5000);
    const director = createCameraDirector();

    // 1st marble launches solo -> no PiP
    const q1 = director.evaluate(
      makeInput({
        nowSec: 10.0,
        phase: 'QUALIFYING_SPRINT',
        raceClockSec: 0,
        phaseClockSec: 0.5,
        qualifyingActiveRunnerCodes: ['IDN'],
        qualifyingLatestLaunchCode: 'IDN',
        qualifyingLaunchIndex: 0,
      }),
    );
    expect(q1.pov).toBe('follow_leader');
    expect(q1.targetRacerCode).toBe('IDN');
    expect(q1.pipActive).toBe(false);

    // 2nd marble JPN launches while IDN is still on track -> 5000ms PiP on JPN, main cam stays on IDN
    const q2 = director.evaluate(
      makeInput({
        nowSec: 14.0,
        phase: 'QUALIFYING_SPRINT',
        raceClockSec: 0,
        phaseClockSec: 4.5,
        qualifyingActiveRunnerCodes: ['IDN', 'JPN'],
        qualifyingLatestLaunchCode: 'JPN',
        qualifyingLaunchIndex: 1,
      }),
    );
    expect(q2.targetRacerCode).toBe('IDN');
    expect(q2.pipActive).toBe(true);
    expect(q2.pipMode).toBe('qualifying_launch');
    expect(q2.pipTargetRacerCode).toBe('JPN');
    expect(q2.pipRemainingMs).toBe(5000);

    // At +2.5s -> PiP still active on JPN with 2500ms left
    const q2Mid = director.evaluate(
      makeInput({
        nowSec: 16.5,
        phase: 'QUALIFYING_SPRINT',
        raceClockSec: 0,
        phaseClockSec: 7.0,
        qualifyingActiveRunnerCodes: ['IDN', 'JPN'],
        qualifyingLatestLaunchCode: 'JPN',
        qualifyingLaunchIndex: 1,
      }),
    );
    expect(q2Mid.pipActive).toBe(true);
    expect(q2Mid.pipTargetRacerCode).toBe('JPN');
    expect(q2Mid.pipRemainingMs).toBe(2500);

    // At +2.5s, 3rd marble BRA launches while JPN PiP is still active -> updates PiP to BRA and resets 5000ms timer!
    const q3 = director.evaluate(
      makeInput({
        nowSec: 17.0,
        phase: 'QUALIFYING_SPRINT',
        raceClockSec: 0,
        phaseClockSec: 7.5,
        qualifyingActiveRunnerCodes: ['JPN', 'BRA'],
        qualifyingLatestLaunchCode: 'BRA',
        qualifyingLaunchIndex: 2,
      }),
    );
    expect(q3.targetRacerCode).toBe('JPN');
    expect(q3.pipActive).toBe(true);
    expect(q3.pipTargetRacerCode).toBe('BRA');
    expect(q3.pipRemainingMs).toBe(5000);

    // At +5.0s after BRA launch (nowSec=22.0) -> PiP smoothly closes
    const q3Expired = director.evaluate(
      makeInput({
        nowSec: 22.0,
        phase: 'QUALIFYING_SPRINT',
        raceClockSec: 0,
        phaseClockSec: 12.5,
        qualifyingActiveRunnerCodes: ['JPN', 'BRA'],
        qualifyingLatestLaunchCode: 'BRA',
        qualifyingLaunchIndex: 2,
      }),
    );
    expect(q3Expired.pipActive).toBe(false);
    expect(q3Expired.pipMode).toBe('none');
  });

  it('Sprint 24: positions FINISH_CAM side-on perpendicular (90deg) and runs 0.2x Photo-Finish VAR freeze-frame (< 0.050s)', () => {
    const track = getTrackForRound(1);
    const sampled = sampleTrackBlueprint(track);
    const finishPose = computeSideOnFinishCamPose(sampled);
    const dfSample = samplePointAtT(sampled, RACE_PACING_TUNING.downhillFinishGateT);

    // Verify perpendicularity: dot((to - from), finishLineTangent) === 0
    const dx = finishPose.to[0] - finishPose.from[0];
    const dy = finishPose.to[1] - finishPose.from[1];
    const dz = finishPose.to[2] - finishPose.from[2];
    const dotTangent =
      dx * dfSample.tangent[0] + dy * dfSample.tangent[1] + dz * dfSample.tangent[2];
    expect(Math.abs(dotTangent)).toBeLessThan(1e-5);

    const camMgr = createCameraManager({
      blueprint: track,
      sampled,
      width: 1280,
      height: 720,
      enableAutoDirector: true,
    });

    const posA = sampled.samples[sampled.samples.length - 4]!.position;
    for (let i = 0; i < 60; i += 1) {
      camMgr.recordFrame({
        simTimeSec: 40 + i / 30,
        marbles: {
          IDN: { position: posA, quaternion: [0, 0, 0, 1], visible: true, speed: 15 },
          JPN: { position: posA, quaternion: [0, 0, 0, 1], visible: true, speed: 14.9 },
        },
        emergency: { active: false, position: null, quaternion: null },
        startGate: { position: [0, 0, 0], quaternion: [0, 0, 0, 1] },
      });
    }

    const started = camMgr.triggerPhotoFinishVar?.({
      triggered: true,
      winnerCode: 'IDN',
      runnerUpCode: 'JPN',
      winnerFinishTimeSec: 41.2,
      runnerUpFinishTimeSec: 41.208,
      gapSec: 0.008,
      gapMs: 8,
      formattedGap: '+0.008s',
    });
    expect(started).toBe(true);

    const finishedSnap: RaceTelemetrySnapshot = {
      phase: 'FINISHED',
      flagStatus: 'CHEQUERED',
      raceClockSec: 41.5,
      phaseClockSec: 0.5,
      countdownSec: 0,
      totalLaps: 10,
      leaderCompletedLaps: 10,
      loopLengthM: 180,
      weatherState: {
        weather: 'clear',
        trackFriction: 0.018,
        windAccelX: 0,
        windAccelZ: 0,
        gustIntensity: 0,
        stormSeverity: 0,
        extremeStormDurationSec: 0,
        shouldTriggerRedFlag: false,
      },
      conveyorStopped: true,
      startGateOpen: true,
      qualifyingGrid: ['IDN', 'JPN'],
      leaderboard: [makeEntry('IDN', 1, 0), makeEntry('JPN', 2, 0.008)],
      fastestLapCode: 'IDN',
      fastestLapMs: 14000,
      emergencyMarble: {
        active: false,
        targetCode: null,
        position: null,
        quaternion: null,
        respawnCount: 0,
      },
      redFlagReason: null,
      activeStuckCodes: [],
      result: null,
      calculatedPoints: null,
    };

    const slowMoCtx = camMgr.update({
      dt: 0.1,
      wallNowMs: 5000,
      snapshot: finishedSnap,
      transforms: [
        {
          code: 'IDN',
          position: posA,
          quaternion: [0, 0, 0, 1],
          velocity: [0, 0, 14],
          sampleT: 0.96,
          status: 'finished',
          isStuck: false,
        },
      ],
    });
    expect(slowMoCtx.photoFinishVar?.active).toBe(true);
    expect(slowMoCtx.photoFinishVar?.stage).toBe('slow_mo');
    expect(slowMoCtx.photoFinishVar?.playbackSpeed).toBe(0.2);

    // Advance 3.0s at 0.2x across 0.6s pre-roll -> reaches freeze_frame at winner crossing
    let wall = 5000;
    for (let s = 0; s < 32; s += 1) {
      wall += 100;
      camMgr.update({
        dt: 0.1,
        wallNowMs: wall,
        snapshot: { ...finishedSnap, phaseClockSec: 0.5 + s * 0.1 },
        transforms: [],
      });
    }
    const freezeCtx = camMgr.getFocusContext();
    expect(freezeCtx.photoFinishVar?.stage).toBe('freeze_frame');
    expect(freezeCtx.photoFinishVar?.freezeFrame).toBe(true);
    expect(freezeCtx.photoFinishVar?.laserScreenXPercent).toBeGreaterThanOrEqual(15);
    expect(freezeCtx.photoFinishVar?.laserScreenXPercent).toBeLessThanOrEqual(85);

    // Advance 2.5s -> winner_confirmed
    for (let s = 0; s < 25; s += 1) {
      wall += 100;
      camMgr.update({
        dt: 0.1,
        wallNowMs: wall,
        snapshot: { ...finishedSnap, phaseClockSec: 3.7 + s * 0.1 },
        transforms: [],
      });
    }
    expect(camMgr.getFocusContext().photoFinishVar?.stage).toBe('winner_confirmed');
  });

  it('Sprint 24: enforces 5-7s (6.0s) post-qualifying cool-down buffer before raising GRID_READY transition', async () => {
    await RAPIER.init();
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN'],
      deferPhaseTransitions: true,
      seed: 'sprint24-qual-cooldown',
    });

    try {
      ctrl.startQualifying();
      for (let i = 0; i < 18; i += 1) ctrl.step(PHYSICS_DT);

      const gates = [
        ctrl.sampled.startFinishGate,
        ...ctrl.sampled.checkpoints,
        ctrl.getDownhillFinishGate(),
      ];
      for (const code of ctrl.getSnapshot().qualifyingGrid) {
        for (const gate of gates) {
          ctrl.forcePositionForTest?.(
            code,
            [
              gate.position[0] - gate.tangent[0] * 0.35,
              gate.position[1] + 0.25,
              gate.position[2] - gate.tangent[2] * 0.35,
            ],
            [gate.tangent[0] * 18, gate.tangent[1] * 18, gate.tangent[2] * 18],
          );
          for (let s = 0; s < 7; s += 1) ctrl.step(PHYSICS_DT);
        }
      }

      // Immediately after all runners finish -> QUALIFYING_SPRINT holds in cool-down (no premature transition)
      const cooldownStartSnap = ctrl.getSnapshot();
      expect(cooldownStartSnap.phase).toBe('QUALIFYING_SPRINT');
      expect(cooldownStartSnap.isCooldownActive).toBe(true);
      expect(cooldownStartSnap.cooldownRemainingSec).toBeGreaterThanOrEqual(5.0);
      expect(cooldownStartSnap.cooldownRemainingSec).toBeLessThanOrEqual(7.0);
      expect(ctrl.getPendingPhaseTransition()).toBeNull();
      expect(cooldownStartSnap.qualifyingResults?.length).toBe(2);

      // Step 3.0s -> still in cool-down
      for (let i = 0; i < 180; i += 1) ctrl.step(PHYSICS_DT);
      expect(ctrl.getSnapshot().isCooldownActive).toBe(true);
      expect(ctrl.getPendingPhaseTransition()).toBeNull();

      // Step past 6.0s -> pendingTransition QUALIFYING_SPRINT -> GRID_READY is raised
      for (let i = 0; i < 190; i += 1) ctrl.step(PHYSICS_DT);
      expect(ctrl.getPendingPhaseTransition()).toEqual({
        from: 'QUALIFYING_SPRINT',
        to: 'GRID_READY',
      });
    } finally {
      ctrl.dispose();
    }
  });
});
