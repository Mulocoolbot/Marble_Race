// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createCameraDirector,
  DEFAULT_CAMERA_DIRECTOR_CONFIG,
  findTop5TightDuel,
  getBroadcastPovBadge,
  MIN_CAMERA_DWELL_MS,
  type CameraDirectorInput,
} from '../cameraDirector';
import { createCameraManager } from '../cameraManager';
import { CAMERA_DIRECTOR_TUNING } from '../physicsTuning';
import type { MarbleLeaderboardEntry, RaceTelemetrySnapshot } from '../raceController';
import type { ReplayFrame } from '../replayBuffer';
import { sampleTrackBlueprint } from '../trackSpline';
import { getTrackForRound } from '../tracks';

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

    // Urgent Yellow Flag incident immediately overrides 5.5s dwell
    const incidentDecision = director.evaluate(
      makeInput({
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
      }),
    );
    expect(incidentDecision.pov).toBe('incident_replay');
    expect(incidentDecision.broadcastBadge).toBe('REPLAY');
    expect(incidentDecision.shouldTriggerReplay).toBe(true);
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

    // Out-of-Bounds DNF DOES trigger Incident Replay
    const oobDecision = director.evaluate(
      makeInput({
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
      }),
    );
    expect(oobDecision.shouldTriggerReplay).toBe(true);
    expect(oobDecision.pov).toBe('incident_replay');
  });

  it('enforces 25-30s Global Replay Cooldown after replay ends, allows Red Flag bypass, and disables replay on Lap 10', () => {
    expect(DEFAULT_CAMERA_DIRECTOR_CONFIG.incidentReplayCooldownSec).toBeGreaterThanOrEqual(25);
    expect(DEFAULT_CAMERA_DIRECTOR_CONFIG.incidentReplayCooldownSec).toBeLessThanOrEqual(30);
    expect(CAMERA_DIRECTOR_TUNING.incidentReplayDurationSec).toBeGreaterThanOrEqual(3.5);
    expect(CAMERA_DIRECTOR_TUNING.incidentReplayDurationSec).toBeLessThanOrEqual(4.0);

    const director = createCameraDirector();
    director.evaluate(makeInput({ nowSec: 20, raceClockSec: 15 }));

    // Trigger first Yellow Flag replay at t=21
    const first = director.evaluate(
      makeInput({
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
      }),
    );
    expect(first.shouldTriggerReplay).toBe(true);

    // Replay plays and ends at t=24.8 -> cooldown starts AFTER replay ends (+28s -> until 52.8)
    director.evaluate(
      makeInput({
        nowSec: 23,
        raceClockSec: 18,
        isReplayActive: true,
      }),
    );
    director.evaluate(
      makeInput({
        nowSec: 24.8,
        raceClockSec: 19.8,
        isReplayActive: false,
      }),
    );

    // At t=40 (15.2s after replay finished < 28s cooldown) -> second DNF OOB replay is BLOCKED
    const blocked = director.evaluate(
      makeInput({
        nowSec: 40,
        raceClockSec: 35,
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

    // Red Flag bypasses active cooldown
    const redFlagBypass = director.evaluate(
      makeInput({
        nowSec: 42,
        raceClockSec: 37,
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
          startedAtSec: 37,
        },
      }),
    );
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
          startedAtSec: 90,
        },
      }),
    );
    expect(lap10Blocked.shouldTriggerReplay).toBe(false);
    expect(lap10Blocked.pov).toBe('follow_leader');
    expect(lap10Blocked.reason).toBe('final_lap_lock');
  });

  it('caps CameraManager incident replay duration to 3.5-4.0s and drops normal collisions', () => {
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
      raceClockSec: 15,
      phaseClockSec: 15,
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
    for (let i = 0; i < 120; i += 1) {
      const frame: ReplayFrame = {
        simTimeSec: 10 + i * 0.05,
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
      startedAtSec: 15,
    });
    const afterCollision = camMgr.update({
      dt: 0.1,
      wallNowMs: 1000,
      snapshot: baseSnap,
      transforms,
    });
    expect(afterCollision.isReplayActive).toBe(false);

    // DNF OOB starts concise 3.75s replay
    camMgr.notifyIncident({
      kind: 'dnf_oob',
      primaryCode: 'JPN',
      secondaryCodes: [],
      position: pos,
      lap: 3,
      startedAtSec: 15.5,
    });
    const replayStart = camMgr.update({
      dt: 0.1,
      wallNowMs: 1100,
      snapshot: baseSnap,
      transforms,
    });
    expect(replayStart.isReplayActive).toBe(true);

    // Advance 3.8s -> replay must have ended within 3.5-4.0s
    let wallMs = 1100;
    for (let step = 0; step < 38; step += 1) {
      wallMs += 100;
      camMgr.update({
        dt: 0.1,
        wallNowMs: wallMs,
        snapshot: baseSnap,
        transforms,
      });
    }
    expect(camMgr.getFocusContext().isReplayActive).toBe(false);
  });
});
