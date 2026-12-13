// @vitest-environment node
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { createCameraManager } from '../cameraManager';
import { computePhotoFinishSnapshot, type RaceTelemetrySnapshot } from '../raceController';
import {
  createReplayBuffer,
  DEFAULT_REPLAY_BUFFER_CAPACITY,
  REPLAY_CAPTURE_HZ,
} from '../replayBuffer';
import { sampleTrackBlueprint } from '../trackSpline';
import { getTrackForRound } from '../tracks';

function makeBaseSnapshot(overrides: Partial<RaceTelemetrySnapshot> = {}): RaceTelemetrySnapshot {
  return {
    phase: 'RACING_10_LAPS',
    flagStatus: 'GREEN',
    raceClockSec: 25,
    phaseClockSec: 25,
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
    qualifyingGrid: ['IDN', 'JPN', 'BRA'],
    leaderboard: [
      {
        code: 'IDN',
        position: 1,
        lap: 3,
        completedLaps: 2,
        checkpointIndex: 1,
        progressM: 420,
        totalLapProgress: 2.33,
        gapToLeaderSec: 0,
        lapsDown: 0,
        bestLapMs: 14120,
        lastLapMs: 14120,
        status: 'racing',
        isStuck: false,
        dnfReason: null,
        dnfLap: null,
      },
      {
        code: 'JPN',
        position: 2,
        lap: 3,
        completedLaps: 2,
        checkpointIndex: 1,
        progressM: 416,
        totalLapProgress: 2.31,
        gapToLeaderSec: 0.24,
        lapsDown: 0,
        bestLapMs: 14250,
        lastLapMs: 14250,
        status: 'racing',
        isStuck: false,
        dnfReason: null,
        dnfLap: null,
      },
    ],
    fastestLapCode: 'IDN',
    fastestLapMs: 14120,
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
    ...overrides,
  };
}

describe('Sprint 24 — Bug-Hunter Critical Audit (Zero-GC ReplayBuffer, PiP Mutual Exclusion & Scissor Reset, Photo-Finish VAR Lifecycle)', () => {
  it('1. maintains pre-allocated Float32Array backing with zero growth and zero per-frame object allocations across 25s x 22 marbles', () => {
    const buffer = createReplayBuffer();
    const codes22 = COUNTRIES.slice(0, 22).map((c) => c.code);
    expect(buffer.capacity()).toBe(DEFAULT_REPLAY_BUFFER_CAPACITY);

    const initialBytes = buffer.getBackingByteLength();
    expect(initialBytes).toBeGreaterThan(0);
    expect(initialBytes).toBeLessThan(1.2 * 1024 * 1024);

    // Push 1,500 frames (50s = 2 full circular wraps of 25s @ 30Hz) via zero-alloc capture API
    for (let f = 0; f < 1500; f += 1) {
      const simTime = f / REPLAY_CAPTURE_HZ;
      buffer.beginCaptureFrame(
        simTime,
        0,
        30,
        2,
        0,
        0,
        0,
        1,
        false,
        0,
        0,
        0,
        0,
        0,
        0,
        1,
        false,
        false,
      );
      for (let m = 0; m < codes22.length; m += 1) {
        buffer.writeCaptureMarble(
          codes22[m]!,
          true,
          simTime * 8 + m,
          10,
          m * 0.5,
          0,
          0,
          0,
          1,
          12.5,
        );
      }
      buffer.endCaptureFrame();
    }

    // Backing typed arrays did NOT reallocate or grow after 2 circular wraps
    expect(buffer.getBackingByteLength()).toBe(initialBytes);
    expect(buffer.size()).toBe(750);
    expect(buffer.getDurationSec()).toBeCloseTo(25 - 1 / 30, 2);

    // Scratch sampling reuses the exact same frame & marble pose object references (0 GC allocations per frame)
    const firstSample = buffer.sampleAtTimeScratch(32.515)!;
    const firstIdnPose = firstSample.marbles[codes22[0]!]!;
    const firstIdnPos = firstIdnPose.position;

    for (let k = 1; k <= 300; k += 1) {
      const s = buffer.sampleAtTimeScratch(32.5 + k * 0.03)!;
      expect(s).toBe(firstSample);
      expect(s.marbles[codes22[0]!]!).toBe(firstIdnPose);
      expect(s.marbles[codes22[0]!]!.position).toBe(firstIdnPos);
    }

    // Pin window + scratch sampling also reuses pre-allocated typed arrays with zero growth
    const pinnedCount = buffer.pinTimeWindow(45.0, 46.5);
    expect(pinnedCount).toBeGreaterThanOrEqual(40);
    expect(buffer.getBackingByteLength()).toBe(initialBytes);

    for (let k = 0; k < 120; k += 1) {
      const ps = buffer.samplePinnedScratch(45.0 + k * 0.01)!;
      expect(ps).toBe(firstSample);
    }
    buffer.clearPinnedWindow();
    expect(buffer.getBackingByteLength()).toBe(initialBytes);
  });

  it('2. keeps Qualifying Launch PiP and Incident Replay PiP mutually exclusive and always resets renderer.setScissorTest(false)', () => {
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

    const posA = sampled.samples[5]!.position;
    const posB = sampled.samples[40]!.position;

    for (let i = 0; i < 60; i += 1) {
      camMgr.recordFrame({
        simTimeSec: 10 + i / 30,
        marbles: {
          IDN: { position: posA, quaternion: [0, 0, 0, 1], visible: true, speed: 12 },
          JPN: { position: posB, quaternion: [0, 0, 0, 1], visible: true, speed: 10 },
        },
        emergency: { active: false, position: null, quaternion: null },
        startGate: { position: [0, 0, 0], quaternion: [0, 0, 0, 1] },
      });
    }

    const transforms = [
      {
        code: 'IDN',
        position: posA,
        quaternion: [0, 0, 0, 1] as const,
        velocity: [0, 0, 12] as const,
        sampleT: 0.1,
        status: 'qualifying' as const,
        isStuck: false,
      },
      {
        code: 'JPN',
        position: posB,
        quaternion: [0, 0, 0, 1] as const,
        velocity: [0, 0, 10] as const,
        sampleT: 0.45,
        status: 'qualifying' as const,
        isStuck: false,
      },
    ];

    // Activate Qualifying Launch PiP on 2nd marble
    const qualSnap = makeBaseSnapshot({
      phase: 'QUALIFYING_SPRINT',
      raceClockSec: 0,
      phaseClockSec: 5.0,
      qualifyingState: {
        mode: 'solo',
        currentRunnerCode: 'IDN',
        currentRunnerIndex: 0,
        activeRunnerCodes: ['IDN', 'JPN'],
        latestLaunchedCode: 'JPN',
        latestLaunchIndex: 1,
        latestLaunchedAtSec: 4.8,
        totalRunners: 3,
        completedCount: 0,
        currentRunElapsedMs: 4800,
        provisionalPoleCode: null,
        provisionalPoleMs: null,
        entries: [],
      },
    });
    const qualCtx = camMgr.update({ dt: 0.05, wallNowMs: 1000, snapshot: qualSnap, transforms });
    expect(qualCtx.pipMode).toBe('qualifying_launch');
    expect(qualCtx.pipVisible).toBe(true);
    expect(qualCtx.isReplayActive).toBe(false);

    // Enter RACING_10_LAPS first (clears Qualifying PiP), then trigger Yellow Flag at t=11.8s
    const raceTransforms = transforms.map((t) => ({ ...t, status: 'racing' as const }));
    const enterRaceCtx = camMgr.update({
      dt: 0.05,
      wallNowMs: 1200,
      snapshot: makeBaseSnapshot({ raceClockSec: 11.8 }),
      transforms: raceTransforms,
    });
    expect(enterRaceCtx.pipMode).toBe('none');
    expect(enterRaceCtx.pipVisible).toBe(false);

    camMgr.notifyIncident({
      kind: 'yellow_flag',
      primaryCode: 'JPN',
      secondaryCodes: [],
      position: posB,
      lap: 3,
      startedAtSec: 11.8,
    });

    const raceSnap = makeBaseSnapshot({ raceClockSec: 18.5 });
    const raceCtx = camMgr.update({
      dt: 0.05,
      wallNowMs: 8000,
      snapshot: raceSnap,
      transforms: raceTransforms,
    });
    expect(raceCtx.isReplayActive).toBe(true);
    expect(raceCtx.pipMode).toBe('live_during_replay');
    expect(raceCtx.pipMode).not.toBe('qualifying_launch');

    // Verify setScissorTest(false) is ALWAYS restored in all render paths (Qualifying PiP, Replay PiP, and throwing render)
    const scene = new THREE.Scene();
    const scissorHistory: boolean[] = [];
    const mockGl = {
      autoClear: true,
      setScissorTest: vi.fn((v: boolean) => {
        scissorHistory.push(v);
      }),
      setViewport: vi.fn(),
      setScissor: vi.fn(),
      clear: vi.fn(),
      render: vi.fn(),
    } as unknown as THREE.WebGLRenderer;

    camMgr.render(mockGl, scene, vi.fn(), vi.fn());
    expect(scissorHistory[scissorHistory.length - 1]).toBe(false);
    expect(mockGl.autoClear).toBe(true);

    // Even if renderer.render throws during Qualifying PiP, scissorTest(false) and autoClear are restored
    camMgr.dismissReplay();
    camMgr.update({ dt: 0.05, wallNowMs: 9000, snapshot: qualSnap, transforms });
    const throwingGl = {
      autoClear: true,
      setScissorTest: vi.fn(),
      setViewport: vi.fn(),
      setScissor: vi.fn(),
      clear: vi.fn(),
      render: vi.fn(() => {
        throw new Error('simulated WebGL pass error');
      }),
    } as unknown as THREE.WebGLRenderer;
    expect(() => camMgr.render(throwingGl, scene, vi.fn(), vi.fn())).toThrow(
      'simulated WebGL pass error',
    );
    expect(throwingGl.setScissorTest).toHaveBeenLastCalledWith(false);
    expect(throwingGl.autoClear).toBe(true);
  });

  it('3. skips VAR cleanly when P1-P2 >= 0.050s (including IEEE-754 edge cases) and completes VAR without hanging when < 0.050s', () => {
    // IEEE-754 subtraction edge cases around 0.050s
    expect(
      computePhotoFinishSnapshot(
        { code: 'IDN', status: 'finished', finishTimeSec: 40.1 },
        { code: 'JPN', status: 'finished', finishTimeSec: 40.15 },
      ),
    ).toBeNull();
    expect(
      computePhotoFinishSnapshot(
        { code: 'IDN', status: 'finished', finishTimeSec: 120.0 },
        { code: 'JPN', status: 'finished', finishTimeSec: 120.0496 },
      ),
    ).toBeNull();

    const validTight = computePhotoFinishSnapshot(
      { code: 'IDN', status: 'finished', finishTimeSec: 120.0 },
      { code: 'JPN', status: 'finished', finishTimeSec: 120.049 },
    );
    expect(validTight?.triggered).toBe(true);
    expect(validTight?.gapMs).toBe(49);
    expect(validTight?.formattedGap).toBe('+0.049s');

    const track = getTrackForRound(1);
    const sampled = sampleTrackBlueprint(track);

    // Case A: Non-photo-finish (>= 0.050s) -> VAR never activates, stale pending incident cleared
    const camNormal = createCameraManager({
      blueprint: track,
      sampled,
      width: 1280,
      height: 720,
      enableAutoDirector: true,
    });
    const normalFinishedSnap = makeBaseSnapshot({
      phase: 'FINISHED',
      flagStatus: 'CHEQUERED',
      phaseClockSec: 2.0,
      photoFinish: null,
    });
    const normalCtx = camNormal.update({
      dt: 0.1,
      wallNowMs: 10_000,
      snapshot: normalFinishedSnap,
      transforms: [],
    });
    expect(normalCtx.photoFinishVar).toBeNull();
    expect(normalCtx.isReplayActive).toBe(false);
    expect(normalCtx.isReplayPendingDelay).toBe(false);

    // Case B: Tight photo-finish (< 0.050s) even with EMPTY replay buffer -> progresses cleanly through completed without hanging
    const camTight = createCameraManager({
      blueprint: track,
      sampled,
      width: 1280,
      height: 720,
      enableAutoDirector: true,
    });
    const tightFinishedSnap = makeBaseSnapshot({
      phase: 'FINISHED',
      flagStatus: 'CHEQUERED',
      phaseClockSec: 1.5,
      photoFinish: validTight,
    });

    let wallMs = 10_000;
    for (let s = 0; s < 90; s += 1) {
      wallMs += 100;
      camTight.update({
        dt: 0.1,
        wallNowMs: wallMs,
        snapshot: { ...tightFinishedSnap, phaseClockSec: 1.5 + s * 0.1 },
        transforms: [],
      });
    }

    const doneCtx = camTight.getFocusContext();
    expect(doneCtx.photoFinishVar).not.toBeNull();
    expect(doneCtx.photoFinishVar!.active).toBe(false);
    expect(doneCtx.photoFinishVar!.stage).toBe('completed');
  });
});
