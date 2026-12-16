// @vitest-environment node
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { calculateRacePoints } from '../../engine/scoring';
import { createInitialSeason, recordRaceResult } from '../../engine/seasonManager';
import { createGameStore } from '../../store/useGameStore';
import { createEmptyHallOfFame } from '../../types/career';
import { createEmptySaveSlots, SLOT_ID_TO_NUMBER, type SaveSlotId, type SaveSlotMetadata } from '../../types/saveSlot';
import type { SeasonState } from '../../types/tournament';
import { createRaceSimulationController, type RaceSimulationController } from '../raceController';
import { buildTrackPhysics, createMarbleRigidBody, createPhysicsWorld } from '../trackBuilder';
import { findSampleIndexAtT, sampleTrackBlueprint } from '../trackSpline';
import { getTrackForRound } from '../tracks';
import { PHYSICS_DT, type Vec3Tuple } from '../trackTypes';
import { createWeatherPhysicsController } from '../weatherSystem';

function stepSeconds(ctrl: RaceSimulationController, seconds: number): void {
  const steps = Math.round(seconds / PHYSICS_DT);
  for (let i = 0; i < steps; i += 1) {
    ctrl.step(PHYSICS_DT);
  }
}

/**
 * Advances a specific marble cleanly through one full lap by guiding it through
 * each checkpoint gate and across Start/Finish on the physics world.
 */
function driveMarbleThroughOneLap(
  ctrl: RaceSimulationController,
  code: string,
  speedMs = 14,
  onStep?: () => void,
): void {
  const { sampled } = ctrl;
  const gates = [...sampled.checkpoints, sampled.startFinishGate];
  for (const gate of gates) {
    const beforePos: Vec3Tuple = [
      gate.position[0] - gate.tangent[0] * 0.4,
      gate.position[1] - gate.tangent[1] * 0.4 + 0.25,
      gate.position[2] - gate.tangent[2] * 0.4,
    ];
    ctrl.forcePositionForTest?.(code, beforePos, [
      gate.tangent[0] * speedMs,
      gate.tangent[1] * speedMs,
      gate.tangent[2] * speedMs,
    ]);
    for (let s = 0; s < 6; s += 1) {
      onStep?.();
      ctrl.step(PHYSICS_DT);
    }
  }
}

describe('Sprint 7 — Weather System, Qualifying, Yellow Flag, Emergency Marble & Red Flag', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('applies weather physics: rain friction drop, windy cross-impulses only off conveyor, and storm escalation', () => {
    const track = getTrackForRound(1);
    const sampled = sampleTrackBlueprint(track);
    const world = createPhysicsWorld(RAPIER);

    try {
      const physics = buildTrackPhysics(RAPIER, world, track, sampled);
      const openPos = sampled.samples[15]!.position;
      const openMarble = createMarbleRigidBody(RAPIER, world, [
        openPos[0],
        openPos[1] + 0.3,
        openPos[2],
      ]);
      const convPos = track.conveyor.entryPoint;
      const convMarble = createMarbleRigidBody(RAPIER, world, [
        convPos[0],
        convPos[1] + 0.4,
        convPos[2],
      ]);

      const rainCtrl = createWeatherPhysicsController('rain');
      const rainState = rainCtrl.applyStep(
        PHYSICS_DT,
        1.0,
        [openMarble, convMarble],
        physics,
        sampled,
      );
      expect(rainState.trackFriction).toBeCloseTo(0.012, 3);
      expect(rainState.shouldTriggerRedFlag).toBe(false);

      const windyCtrl = createWeatherPhysicsController('windy', { seed: 'wind-check' });
      const openVelBefore = openMarble.linvel();
      const convVelBefore = convMarble.linvel();
      const windState = windyCtrl.applyStep(0.5, 2.0, [openMarble, convMarble], physics, sampled);
      const openVelAfter = openMarble.linvel();
      const convVelAfter = convMarble.linvel();

      expect(Math.hypot(windState.windAccelX, windState.windAccelZ)).toBeGreaterThan(0);
      expect(
        Math.hypot(openVelAfter.x - openVelBefore.x, openVelAfter.z - openVelBefore.z),
      ).toBeGreaterThan(0.01);
      // Marble inside covered conveyor must NOT receive lateral crosswind impulse
      expect(convVelAfter.x).toBeCloseTo(convVelBefore.x, 6);
      expect(convVelAfter.z).toBeCloseTo(convVelBefore.z, 6);

      const stormCtrl = createWeatherPhysicsController('storm', {
        seed: 'storm-check',
        stormRampDurationSec: 4,
        stormRedFlagThreshold: 0.85,
        stormRedFlagDurationSec: 1.5,
      });
      let triggered = false;
      for (let t = 0; t < 12; t += 0.25) {
        const s = stormCtrl.applyStep(0.25, t, [openMarble], physics, sampled);
        if (s.shouldTriggerRedFlag) {
          triggered = true;
          break;
        }
      }
      expect(triggered).toBe(true);
    } finally {
      world.free();
    }
  });

  it('runs Phase A Solo 1-by-1 Qualifying (no conveyor climb) -> ranks by fastest lap time & places qualifying DNF at back of grid', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      totalLaps: 10,
      gridCountdownSec: 1.0,
      soloQualifyingTimeoutSec: 30.0,
      soloQualifyingTransitionSec: 0,
      seed: 'qual-test',
    });

    try {
      expect(ctrl.getPhase()).toBe('IDLE');
      ctrl.startQualifying();
      expect(ctrl.getPhase()).toBe('QUALIFYING_SPRINT');

      // Only 1 marble body is spawned at a time for Solo Qualifying
      expect(ctrl.getMarbleTransforms()).toHaveLength(1);
      const qState0 = ctrl.getSnapshot().qualifyingState!;
      expect(qState0.mode).toBe('solo');
      expect(qState0.totalRunners).toBe(4);
      const runnerOrder: string[] = [];

      // Drive each solo runner sequentially: 1st runner DNF, others finish at distinct speeds
      for (let i = 0; i < 4; i += 1) {
        const snapNow = ctrl.getSnapshot();
        const activeCode = snapNow.qualifyingState?.currentRunnerCode;
        expect(activeCode).toBeTruthy();
        runnerOrder.push(activeCode!);
        expect(ctrl.getMarbleTransforms()).toHaveLength(1);

        stepSeconds(ctrl, 0.35);

        if (i === 0) {
          // Force first runner OOB -> DNF placed at the very back of the grid
          const oobPos: Vec3Tuple = [0, ctrl.sampled.bounds.min[1] - 20, 0];
          ctrl.forcePositionForTest?.(activeCode!, oobPos);
          ctrl.step(PHYSICS_DT);
          continue;
        }

        // Cross Start/Finish initially, then checkpoints + downhill finish gate (no conveyor needed)
        const sf = ctrl.sampled.startFinishGate;
        ctrl.forcePositionForTest?.(
          activeCode!,
          [
            sf.position[0] - sf.tangent[0] * 0.35,
            sf.position[1] + 0.25,
            sf.position[2] - sf.tangent[2] * 0.35,
          ],
          [sf.tangent[0] * 14, sf.tangent[1] * 14, sf.tangent[2] * 14],
        );
        stepSeconds(ctrl, 0.12);

        // Give runner 1 slow time (extra wait), runner 2 fastest time, runner 3 middle time
        if (i === 1) {
          stepSeconds(ctrl, 0.9);
        } else if (i === 3) {
          stepSeconds(ctrl, 0.4);
        }

        const df = ctrl.getDownhillFinishGate();
        const gates = [...ctrl.sampled.checkpoints, df];
        for (const gate of gates) {
          const beforePos: Vec3Tuple = [
            gate.position[0] - gate.tangent[0] * 0.4,
            gate.position[1] - gate.tangent[1] * 0.4 + 0.25,
            gate.position[2] - gate.tangent[2] * 0.4,
          ];
          ctrl.forcePositionForTest?.(activeCode!, beforePos, [
            gate.tangent[0] * 16,
            gate.tangent[1] * 16,
            gate.tangent[2] * 16,
          ]);
          for (let s = 0; s < 6; s += 1) {
            ctrl.step(PHYSICS_DT);
          }
        }
      }

      expect(ctrl.getPhase()).toBe('GRID_READY');
      const gridSnap = ctrl.getSnapshot();
      // Fastest runner (runnerOrder[2]) -> Pole P1; middle (runnerOrder[3]) -> P2; slowest (runnerOrder[1]) -> P3; DNF (runnerOrder[0]) -> P4
      expect(gridSnap.qualifyingGrid).toEqual([
        runnerOrder[2],
        runnerOrder[3],
        runnerOrder[1],
        runnerOrder[0],
      ]);
      expect(gridSnap.startGateOpen).toBe(false);

      // Countdown transitions to Phase B Main Race
      stepSeconds(ctrl, 1.1);
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');
      expect(ctrl.getSnapshot().startGateOpen).toBe(true);
    } finally {
      ctrl.dispose();
    }
  });

  it('stops Conveyor Belt once the last active (non-DNF) marble enters the Final Lap (Lap 10)', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS'],
      initialQualifyingGrid: ['IDN', 'JPN', 'AUS'],
      gridCountdownSec: 0.1,
      totalLaps: 2,
      seed: 'final-lap-conveyor-stop',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.15);
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');
      expect(ctrl.isConveyorStopped()).toBe(false);

      const sf = ctrl.sampled.startFinishGate;
      for (const code of ['IDN', 'JPN', 'AUS']) {
        ctrl.forcePositionForTest?.(
          code,
          [
            sf.position[0] - sf.tangent[0] * 0.3,
            sf.position[1] + 0.25,
            sf.position[2] - sf.tangent[2] * 0.3,
          ],
          [sf.tangent[0] * 15, sf.tangent[1] * 15, sf.tangent[2] * 15],
        );
      }
      stepSeconds(ctrl, 0.15);

      // Leader IDN enters Final Lap (Lap 2), while JPN and AUS are still on Lap 1 -> conveyor stays ON
      driveMarbleThroughOneLap(ctrl, 'IDN', 16);
      expect(ctrl.getSnapshot().leaderCompletedLaps).toBe(1);
      expect(ctrl.isConveyorStopped()).toBe(false);
      expect(ctrl.getConveyorSyncState().stopped).toBe(false);
      expect(ctrl.getConveyorSyncState().beltSpeed).toBeGreaterThan(0);

      // JPN enters Final Lap (Lap 2), AUS still on Lap 1 -> conveyor STILL ON
      driveMarbleThroughOneLap(ctrl, 'JPN', 16);
      expect(ctrl.isConveyorStopped()).toBe(false);

      // Last active marble AUS enters Final Lap (Lap 2) -> Conveyor Belt stops immediately!
      driveMarbleThroughOneLap(ctrl, 'AUS', 16);
      expect(ctrl.isConveyorStopped()).toBe(true);
      expect(ctrl.getSnapshot().conveyorStopped).toBe(true);
      expect(ctrl.getConveyorSyncState().stopped).toBe(true);
      expect(ctrl.getConveyorSyncState().beltSpeed).toBe(0);

      // Conveyor phase remains frozen across further steps while marbles finish via downhillFinishGate
      const frozenPhase = ctrl.getConveyorSyncState().phase;
      stepSeconds(ctrl, 0.5);
      expect(ctrl.getConveyorSyncState().phase).toBe(frozenPhase);
      expect(ctrl.getConveyorSyncState().stopped).toBe(true);
    } finally {
      ctrl.dispose();
    }
  });

  it('tracks real-time laps, fastestLapMs, gap, and triggers immediate OUT_OF_BOUNDS DNF', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      initialQualifyingGrid: ['IDN', 'JPN', 'AUS', 'BRA'],
      gridCountdownSec: 0.2,
      totalLaps: 10,
      seed: 'oob-test',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.25);
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');

      // Kick off lap 1 for IDN and JPN
      const sf = ctrl.sampled.startFinishGate;
      for (const code of ['IDN', 'JPN', 'AUS']) {
        ctrl.forcePositionForTest?.(
          code,
          [
            sf.position[0] - sf.tangent[0] * 0.3,
            sf.position[1] + 0.25,
            sf.position[2] - sf.tangent[2] * 0.3,
          ],
          [sf.tangent[0] * 15, sf.tangent[1] * 15, sf.tangent[2] * 15],
        );
      }
      stepSeconds(ctrl, 0.15);

      // Drop BRA below track floor -> immediate OOB DNF
      ctrl.forcePositionForTest?.('BRA', [0, ctrl.sampled.bounds.min[1] - 18, 0]);
      ctrl.step(PHYSICS_DT);

      // Complete 1 full lap for IDN
      driveMarbleThroughOneLap(ctrl, 'IDN', 16);

      const snap = ctrl.getSnapshot();
      const braEntry = snap.leaderboard.find((e) => e.code === 'BRA');
      expect(braEntry?.status).toBe('dnf');
      expect(braEntry?.dnfReason).toBe('out_of_bounds');
      expect(ctrl.getMarbleBody('BRA')).toBeNull();

      expect(snap.fastestLapCode).toBe('IDN');
      expect(snap.fastestLapMs).toBeGreaterThan(0);
      expect(snap.leaderboard[0]?.code).toBe('IDN');
      expect(snap.leaderboard[0]?.gapToLeaderSec).toBe(0);
    } finally {
      ctrl.dispose();
    }
  });

  it('activates Yellow Flag + 1 pure-physics Emergency Marble, keeps conveyor ON, respawns OOB Emergency Marble, and despawns on >1 lap DNF', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      initialQualifyingGrid: ['IDN', 'JPN', 'AUS', 'BRA'],
      gridCountdownSec: 0.1,
      totalLaps: 10,
      stuckSpeedThreshold: 0.4,
      stuckConfirmSec: 1.5,
      massCrashDnfThreshold: 3,
      seed: 'yellow-dnf-test',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.15);
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');

      // Let marbles roll naturally from the staggered grid across SF for 2.2s
      stepSeconds(ctrl, 2.2);

      // Hold BRA stalled on a flat spot outside the conveyor belt (offset along track normal)
      const spStall = ctrl.sampled.samples[findSampleIndexAtT(ctrl.sampled, 0.2)]!;
      const stallPos: Vec3Tuple = [
        spStall.position[0] + spStall.up[0] * (0.22 + 0.002),
        spStall.position[1] + spStall.up[1] * (0.22 + 0.002),
        spStall.position[2] + spStall.up[2] * (0.22 + 0.002),
      ];
      for (let i = 0; i < 110; i += 1) {
        ctrl.forcePositionForTest?.('BRA', stallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);
      }

      const yellowSnap = ctrl.getSnapshot();
      expect(yellowSnap.flagStatus).toBe('YELLOW');
      expect(yellowSnap.activeStuckCodes).toContain('BRA');
      expect(ctrl.isConveyorStopped()).toBe(false);
      expect(yellowSnap.conveyorStopped).toBe(false);

      const emBody = ctrl.getEmergencyMarbleBody();
      expect(emBody).not.toBeNull();
      expect(emBody!.isCcdEnabled()).toBe(true);
      expect(emBody!.isDynamic()).toBe(true);

      // If Emergency Marble falls OOB while mission active, it respawns upstream
      emBody!.setTranslation({ x: 0, y: ctrl.sampled.bounds.min[1] - 20, z: 0 }, true);
      for (let i = 0; i < 85; i += 1) {
        ctrl.forcePositionForTest?.('BRA', stallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);
      }
      const respawnSnap = ctrl.getSnapshot();
      expect(respawnSnap.emergencyMarble.active).toBe(true);
      expect(respawnSnap.emergencyMarble.respawnCount).toBeGreaterThanOrEqual(1);

      // Keep BRA stalled while IDN completes > 1 full lap ahead -> DNF stuck_timeout + Emergency Marble despawn
      const holdBraStalled = (): void => {
        ctrl.forcePositionForTest?.('BRA', stallPos, [0, 0, 0]);
      };
      driveMarbleThroughOneLap(ctrl, 'IDN', 18, holdBraStalled);
      for (let i = 0; i < 20; i += 1) {
        holdBraStalled();
        ctrl.step(PHYSICS_DT);
      }
      driveMarbleThroughOneLap(ctrl, 'IDN', 18, holdBraStalled);
      ctrl.step(PHYSICS_DT);

      const postDnfSnap = ctrl.getSnapshot();
      const braEntry = postDnfSnap.leaderboard.find((e) => e.code === 'BRA');
      expect(braEntry?.status).toBe('dnf');
      expect(braEntry?.dnfReason).toBe('stuck_timeout');
      expect(ctrl.getMarbleBody('BRA')).toBeNull();
      expect(ctrl.getEmergencyMarbleBody()).toBeNull();
      expect(postDnfSnap.emergencyMarble.active).toBe(false);
      expect(postDnfSnap.flagStatus).toBe('GREEN');
    } finally {
      ctrl.dispose();
    }
  });

  it('despawns Emergency Marble and clears Yellow Flag when a stuck marble resumes moving', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      initialQualifyingGrid: ['IDN', 'JPN', 'AUS', 'BRA'],
      gridCountdownSec: 0.1,
      totalLaps: 10,
      stuckSpeedThreshold: 0.4,
      stuckConfirmSec: 1.5,
      massCrashDnfThreshold: 3,
      seed: 'yellow-rescue-test',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.15);
      stepSeconds(ctrl, 2.2);

      const sp22 = ctrl.sampled.samples[findSampleIndexAtT(ctrl.sampled, 0.12)]!;
      const stallPos: Vec3Tuple = [
        sp22.position[0] + sp22.up[0] * (0.22 + 0.002),
        sp22.position[1] + sp22.up[1] * (0.22 + 0.002),
        sp22.position[2] + sp22.up[2] * (0.22 + 0.002),
      ];
      for (let i = 0; i < 110; i += 1) {
        ctrl.forcePositionForTest?.('AUS', stallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);
      }
      expect(ctrl.getSnapshot().flagStatus).toBe('YELLOW');
      expect(ctrl.getEmergencyMarbleBody()).not.toBeNull();

      // Release AUS down the slope -> recovers speed/progress -> Emergency Marble despawns & GREEN returns
      stepSeconds(ctrl, 1.8);
      const rescuedSnap = ctrl.getSnapshot();
      expect(rescuedSnap.activeStuckCodes).not.toContain('AUS');
      expect(ctrl.getEmergencyMarbleBody()).toBeNull();
      expect(rescuedSnap.flagStatus).toBe('GREEN');
    } finally {
      ctrl.dispose();
    }
  });

  it('triggers Red Flag on extreme storm (<3 laps -> 0 pts) & mass DNF crash (3-4 laps -> 0.5x pts), stops conveyor, and integrates with calculateRacePoints & recordRaceResult', () => {
    const draw = generateRegionalGroupDraw(
      COUNTRIES,
      createSeededRng('sprint7-season'),
      { seed: 'sprint7-season' },
    );
    const season = createInitialSeason(draw, { seasonId: 's7-test' });
    const firstRace = season.races[0]!;
    const track = getTrackForRound(firstRace.globalRound);

    // 1. Storm Red Flag < 3 laps -> zero points & stopped conveyor
    const stormCtrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: firstRace.participantCodes,
      gridSize: firstRace.gridSize,
      initialQualifyingGrid: firstRace.participantCodes,
      gridCountdownSec: 0.1,
      totalLaps: 10,
      weather: 'storm',
      weatherOptions: {
        stormRampDurationSec: 2.0,
        stormRedFlagThreshold: 0.8,
        stormRedFlagDurationSec: 1.0,
      },
      seed: 'storm-rf',
    });

    try {
      stormCtrl.startQualifying();
      stepSeconds(stormCtrl, 0.15);
      stepSeconds(stormCtrl, 4.0);

      expect(stormCtrl.getPhase()).toBe('RED_FLAGGED');
      expect(stormCtrl.isConveyorStopped()).toBe(true);
      const result = stormCtrl.getResult();
      expect(result).not.toBeNull();
      expect(result!.redFlagged).toBe(true);
      expect(result!.redFlagReason).toBe('extreme_weather');
      expect(result!.lapsCompleted).toBeLessThan(3);

      const pts = calculateRacePoints(firstRace.gridSize, result!);
      expect(pts.pointScale).toBe('zero');
      for (const p of Object.values(pts.pointsAwarded)) {
        expect(p).toBe(0);
      }
    } finally {
      stormCtrl.dispose();
    }

    // 2. Mass crash Red Flag at 3 laps -> half points (0.5x) & SeasonManager persistence
    const crashCtrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: firstRace.participantCodes,
      gridSize: firstRace.gridSize,
      initialQualifyingGrid: firstRace.participantCodes,
      gridCountdownSec: 0.1,
      totalLaps: 10,
      weather: 'clear',
      massCrashDnfThreshold: 4,
      seed: 'crash-rf',
    });

    try {
      crashCtrl.startQualifying();
      stepSeconds(crashCtrl, 0.15);

      const sf = crashCtrl.sampled.startFinishGate;
      const leaderCode = firstRace.participantCodes[0]!;
      crashCtrl.forcePositionForTest?.(
        leaderCode,
        [
          sf.position[0] - sf.tangent[0] * 0.3,
          sf.position[1] + 0.25,
          sf.position[2] - sf.tangent[2] * 0.3,
        ],
        [sf.tangent[0] * 16, sf.tangent[1] * 16, sf.tangent[2] * 16],
      );
      stepSeconds(crashCtrl, 0.12);

      // Leader completes 3 full laps
      driveMarbleThroughOneLap(crashCtrl, leaderCode, 18);
      driveMarbleThroughOneLap(crashCtrl, leaderCode, 18);
      driveMarbleThroughOneLap(crashCtrl, leaderCode, 18);

      // Mass crash: 4 marbles go OOB
      for (let i = 1; i <= 4; i += 1) {
        const code = firstRace.participantCodes[i]!;
        crashCtrl.forcePositionForTest?.(code, [0, crashCtrl.sampled.bounds.min[1] - 25, 0]);
      }
      crashCtrl.step(PHYSICS_DT);

      expect(crashCtrl.getPhase()).toBe('RED_FLAGGED');
      expect(crashCtrl.isConveyorStopped()).toBe(true);
      const crashResult = crashCtrl.getResult()!;
      expect(crashResult.redFlagged).toBe(true);
      expect(crashResult.redFlagReason).toBe('mass_crash');
      expect(crashResult.lapsCompleted).toBe(3);

      const crashPoints = calculateRacePoints(firstRace.gridSize, crashResult);
      expect(crashPoints.pointScale).toBe('half');
      expect(crashPoints.pointsAwarded[crashResult.finishOrder[0]!]).toBe(12.5);

      const nextSeason = recordRaceResult(season, firstRace.id, crashResult);
      expect(nextSeason.completedRacesCount).toBe(1);
      expect(nextSeason.races[0]!.pointScale).toBe('half');
    } finally {
      crashCtrl.dispose();
    }
  });

  it('persists Live 3D race results immediately to Firestore via raceAdapter & seasonSlice', async () => {
    const persisted = new Map<SaveSlotId, { metadata: SaveSlotMetadata; seasonState: SeasonState }>();
    const saveSlot = vi.fn(
      async (_uid: string, slotId: SaveSlotId, seasonState: SeasonState, seasonName?: string) => {
        const metadata: SaveSlotMetadata = {
          slotId,
          slotNumber: SLOT_ID_TO_NUMBER[slotId],
          seasonName: seasonName ?? 'Sprint 7 Live',
          seasonId: seasonState.seasonId,
          currentStage: seasonState.currentStage,
          completedRaces: seasonState.completedRacesCount,
          totalRaces: seasonState.totalPlannedRaces,
          champion: seasonState.champion,
          schemaVersion: 1,
          updatedAt: '2026-12-02T23:40:00.000Z',
        };
        persisted.set(slotId, { metadata, seasonState });
        return metadata;
      },
    );

    const store = createGameStore({
      isFirebaseConfigured: true,
      firebaseConfigError: null,
      missingEnvKeys: [],
      subscribeAuthState: (cb) => {
        cb({ uid: 'u-live', displayName: 'Tester', email: 't@example.com', photoURL: null });
        return () => undefined;
      },
      listUserSlots: async () => createEmptySaveSlots(),
      loadSlot: async (_uid, slotId) => persisted.get(slotId)!,
      saveSlot,
      deleteSlot: async () => undefined,
      loadHallOfFame: vi.fn(async () => createEmptyHallOfFame()),
      recordTrackFastestLapIfBroken: vi.fn(async (_uid, trackId, candidate) => ({
        isNewRecord: false,
        trackId,
        trackName: candidate.trackName ?? trackId,
        previousMs: null,
        newMs: candidate.fastestLapMs,
        racerName: candidate.racerName,
        countryCode: candidate.countryCode,
        weather: candidate.weather,
        hallOfFame: createEmptyHallOfFame(),
      })),
      recordCompletedSeason: vi.fn(async () => ({
        recorded: false,
        hallOfFame: createEmptyHallOfFame(),
      })),
    });

    const unsub = store.getState().initAuth();
    try {
      await store.getState().refreshSlots();
      await store.getState().startNewChampionship('slot_1', 'Live 3D Cup');
      expect(saveSlot).toHaveBeenCalledTimes(1);

      const race = store.getState().activeSeason!.races[0]!;
      const launchPromise = store.getState().launchLiveRace({ weather: 'rain' });

      expect(store.getState().currentView).toBe('live_race');
      expect(store.getState().activeLiveRaceRequest?.race.id).toBe(race.id);
      expect(store.getState().activeLiveRaceRequest?.weather).toBe('rain');

      store.getState().submitLiveRaceResult({
        finishOrder: [...race.participantCodes],
        dnfCodes: [],
        fastestLapCode: race.participantCodes[0]!,
        fastestLapMs: 16_250,
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
        trackId: getTrackForRound(race.globalRound).id,
        weather: 'rain',
        qualifyingGrid: [...race.participantCodes],
      });

      await launchPromise;

      expect(saveSlot).toHaveBeenCalledTimes(2);
      expect(store.getState().activeSeason?.completedRacesCount).toBe(1);
      expect(store.getState().currentView).toBe('championship_hub');
      expect(store.getState().saveSyncStatus).toBe('saved');
    } finally {
      unsub();
    }
  });

  it('starts Solo Qualifying timer strictly when the start gate opens and leaks zero physics bodies/colliders between runners', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS'],
      gridCountdownSec: 0.1,
      soloQualifyingTransitionSec: 0,
      totalLaps: 10,
      seed: 'solo-gate-timer-zero-leak',
    });

    try {
      ctrl.startQualifying();

      // Gate is closed for the first 0.25s -> qualifying timer must remain at 0ms
      stepSeconds(ctrl, 0.2);
      const closedSnap = ctrl.getSnapshot();
      expect(closedSnap.startGateOpen).toBe(false);
      expect(closedSnap.qualifyingState?.currentRunElapsedMs).toBe(0);

      const world = ctrl.getPhysicsWorld();
      const baselineBodies = world.bodies.len();
      const baselineColliders = world.colliders.len();

      // Open gate (>= 0.25s) -> timer starts strictly upon gate open
      stepSeconds(ctrl, 0.15);
      const openSnap = ctrl.getSnapshot();
      expect(openSnap.startGateOpen).toBe(true);
      expect(openSnap.qualifyingState?.currentRunElapsedMs).toBeGreaterThan(0);
      expect(openSnap.qualifyingState?.currentRunElapsedMs).toBeLessThan(200);

      // Run all 3 solo runners to completion/DNF and verify zero body/collider leaks
      for (let i = 0; i < 3; i += 1) {
        if (i > 0) {
          expect(ctrl.getSnapshot().startGateOpen).toBe(false);
          expect(ctrl.getSnapshot().qualifyingState?.currentRunElapsedMs).toBe(0);
          stepSeconds(ctrl, 0.35);
          expect(ctrl.getSnapshot().startGateOpen).toBe(true);
        }
        expect(world.bodies.len()).toBe(baselineBodies);
        expect(world.colliders.len()).toBe(baselineColliders);

        const activeCode = ctrl.getSnapshot().qualifyingState!.currentRunnerCode!;
        ctrl.forcePositionForTest?.(activeCode, [0, ctrl.sampled.bounds.min[1] - 25, 0]);
        ctrl.step(PHYSICS_DT);
      }

      expect(ctrl.getPhase()).toBe('GRID_READY');
      // On grid with 3 marbles, body/collider delta over 1-runner baseline is exactly +2 marbles (+2 bodies, +2 colliders)
      expect(world.bodies.len()).toBe(baselineBodies + 2);
      expect(world.colliders.len()).toBe(baselineColliders + 2);
    } finally {
      ctrl.dispose();
    }
  });

  it('stops Conveyor Belt and avoids false Red Flag when all marbles except 1 DNF and the lone survivor enters Lap 10', () => {
    const track = getTrackForRound(1);
    const participants = ['IDN', 'JPN', 'AUS', 'BRA', 'FRA', 'GER'];
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: participants,
      gridSize: 6,
      initialQualifyingGrid: participants,
      gridCountdownSec: 0.1,
      totalLaps: 10,
      massCrashDnfThreshold: 4,
      finishGraceSec: 0.1,
      seed: 'sole-survivor-lap10',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.15);
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');

      const sf = ctrl.sampled.startFinishGate;
      ctrl.forcePositionForTest?.(
        'IDN',
        [
          sf.position[0] - sf.tangent[0] * 0.3,
          sf.position[1] + 0.25,
          sf.position[2] - sf.tangent[2] * 0.3,
        ],
        [sf.tangent[0] * 16, sf.tangent[1] * 16, sf.tangent[2] * 16],
      );
      stepSeconds(ctrl, 0.12);

      // Advance sole survivor IDN through Laps 1..9 cleanly
      for (let lap = 1; lap <= 9; lap += 1) {
        driveMarbleThroughOneLap(ctrl, 'IDN', 18);
      }
      expect(ctrl.getSnapshot().leaderCompletedLaps).toBe(9);
      expect(ctrl.isConveyorStopped()).toBe(false);

      // All remaining 5 rivals suffer OOB DNF as Final Lap (Lap 10) begins
      for (const code of participants.slice(1)) {
        ctrl.forcePositionForTest?.(code, [0, ctrl.sampled.bounds.min[1] - 25, 0]);
      }
      ctrl.step(PHYSICS_DT);

      const finalLapSnap = ctrl.getSnapshot();
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');
      expect(finalLapSnap.conveyorStopped).toBe(true);
      expect(ctrl.isConveyorStopped()).toBe(true);
      expect(ctrl.getConveyorSyncState().stopped).toBe(true);

      // Lone survivor finishes Lap 10 across downhillFinishGate -> FINISHED (never Red Flagged)
      const df = ctrl.getDownhillFinishGate();
      for (const cp of ctrl.sampled.checkpoints) {
        ctrl.forcePositionForTest?.(
          'IDN',
          [cp.position[0] - cp.tangent[0] * 0.35, cp.position[1] + 0.25, cp.position[2] - cp.tangent[2] * 0.35],
          [cp.tangent[0] * 18, cp.tangent[1] * 18, cp.tangent[2] * 18],
        );
        stepSeconds(ctrl, 0.1);
      }
      ctrl.forcePositionForTest?.(
        'IDN',
        [df.position[0] - df.tangent[0] * 0.35, df.position[1] + 0.25, df.position[2] - df.tangent[2] * 0.35],
        [df.tangent[0] * 18, df.tangent[1] * 18, df.tangent[2] * 18],
      );
      stepSeconds(ctrl, 0.25);

      expect(ctrl.getPhase()).toBe('FINISHED');
      const result = ctrl.getResult()!;
      expect(result.redFlagged).toBe(false);
      expect(result.finishOrder[0]).toBe('IDN');
      expect(result.dnfCodes).toHaveLength(5);
    } finally {
      ctrl.dispose();
    }
  });

  it('never falsely DNFs a qualifying marble rolling > 35 seconds, and only DNFs if genuinely stalled >= 5s', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN'],
      gridCountdownSec: 3.0,
      stuckSpeedThreshold: 0.4,
      seed: 'qual-no-false-dnf-35s',
    });

    try {
      ctrl.startQualifying();
      const runner0 = ctrl.getSnapshot().qualifyingState!.currentRunnerCode!;
      const runner1 = ['IDN', 'JPN'].find((c) => c !== runner0)!;

      // Open gate
      stepSeconds(ctrl, 0.35);
      expect(ctrl.getSnapshot().startGateOpen).toBe(true);

      // Keep runner0 actively moving slowly along Sector 1 for 38 simulated seconds (> 23s old timeout!)
      const sp5 = ctrl.sampled.samples[5]!;
      const sp18 = ctrl.sampled.samples[18]!;
      for (let sec = 0; sec < 38; sec += 1) {
        const useB = sec % 2 === 1;
        const sp = useB ? sp18 : sp5;
        ctrl.forcePositionForTest?.(
          runner0,
          [sp.position[0], sp.position[1] + 0.25, sp.position[2]],
          [sp.tangent[0] * 3.0, sp.tangent[1] * 3.0, sp.tangent[2] * 3.0],
        );
        stepSeconds(ctrl, 1.0);
      }

      // Runner 0 MUST still be actively qualifying (not falsely DNF'd after 38s!)
      const midSnap = ctrl.getSnapshot();
      const entry0 = midSnap.qualifyingState!.entries.find((e) => e.code === runner0)!;
      expect(entry0.status).toBe('running');

      // Now finish runner0 cleanly across checkpoints + downhill finish gate
      const sf = ctrl.sampled.startFinishGate;
      ctrl.forcePositionForTest?.(
        runner0,
        [sf.position[0] - sf.tangent[0] * 0.35, sf.position[1] + 0.25, sf.position[2] - sf.tangent[2] * 0.35],
        [sf.tangent[0] * 16, sf.tangent[1] * 16, sf.tangent[2] * 16],
      );
      stepSeconds(ctrl, 0.12);
      const df = ctrl.getDownhillFinishGate();
      for (const gate of [...ctrl.sampled.checkpoints, df]) {
        ctrl.forcePositionForTest?.(
          runner0,
          [gate.position[0] - gate.tangent[0] * 0.35, gate.position[1] + 0.25, gate.position[2] - gate.tangent[2] * 0.35],
          [gate.tangent[0] * 16, gate.tangent[1] * 16, gate.tangent[2] * 16],
        );
        stepSeconds(ctrl, 0.12);
      }

      const afterFinishSnap = ctrl.getSnapshot();
      const finished0 = afterFinishSnap.qualifyingState!.entries.find((e) => e.code === runner0)!;
      expect(finished0.status).toBe('finished');
      expect(finished0.qualifyingTimeMs).toBeGreaterThan(35_000);

      // Runner 1 starts: stall it continuously for >= 5s -> genuine stuck DNF
      stepSeconds(ctrl, 2.3);
      const sp22 = ctrl.sampled.samples[findSampleIndexAtT(ctrl.sampled, 0.12)]!;
      const stallPos: Vec3Tuple = [
        sp22.position[0] + sp22.up[0] * 0.23,
        sp22.position[1] + sp22.up[1] * 0.23,
        sp22.position[2] + sp22.up[2] * 0.23,
      ];
      for (let i = 0; i < 330; i += 1) {
        if (ctrl.getPhase() !== 'QUALIFYING_SPRINT') break;
        ctrl.forcePositionForTest?.(runner1, stallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);
      }
      expect(ctrl.getPhase()).toBe('GRID_READY');
      // Runner 0 qualified P1, stalled Runner 1 placed behind in P2
      expect(ctrl.getSnapshot().qualifyingGrid).toEqual([runner0, runner1]);
    } finally {
      ctrl.dispose();
    }
  });

  it('launches next qualifying marble immediately when active runner crosses Sector 2 or DNFs before Sector 2', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS'],
      gridCountdownSec: 0.1,
      seed: 'qual-sector2-stagger',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.35);

      const q0 = ctrl.getSnapshot().qualifyingState!;
      const code0 = q0.activeRunnerCodes?.[0] ?? q0.currentRunnerCode!;
      expect(ctrl.getMarbleTransforms()).toHaveLength(1);

      // Cross Start/Finish and Sector 1 -> still only 1 marble on track
      const sf = ctrl.sampled.startFinishGate;
      const cp1 = ctrl.sampled.checkpoints[0]!;
      const cp2 = ctrl.sampled.checkpoints[1]!; // Sector 2

      for (const gate of [sf, cp1]) {
        ctrl.forcePositionForTest?.(
          code0,
          [gate.position[0] - gate.tangent[0] * 0.35, gate.position[1] + 0.25, gate.position[2] - gate.tangent[2] * 0.35],
          [gate.tangent[0] * 16, gate.tangent[1] * 16, gate.tangent[2] * 16],
        );
        stepSeconds(ctrl, 0.12);
      }
      expect(ctrl.getMarbleTransforms()).toHaveLength(1);

      // Cross Sector 2 -> runner 1 immediately spawns while runner 0 is STILL active!
      ctrl.forcePositionForTest?.(
        code0,
        [cp2.position[0] - cp2.tangent[0] * 0.35, cp2.position[1] + 0.25, cp2.position[2] - cp2.tangent[2] * 0.35],
        [cp2.tangent[0] * 16, cp2.tangent[1] * 16, cp2.tangent[2] * 16],
      );
      stepSeconds(ctrl, 0.12);

      const staggeredSnap = ctrl.getSnapshot().qualifyingState!;
      expect(staggeredSnap.activeRunnerCodes).toHaveLength(2);
      expect(ctrl.getMarbleTransforms()).toHaveLength(2);
      const code1 = staggeredSnap.activeRunnerCodes!.find((c) => c !== code0)!;
      expect(code1).toBeTruthy();

      // Release runner 1's start gate & record its independent startTimeMs
      stepSeconds(ctrl, 0.3);
      const releasedSnap = ctrl.getSnapshot().qualifyingState!;
      const entry0 = releasedSnap.entries.find((e) => e.code === code0)!;
      const entry1 = releasedSnap.entries.find((e) => e.code === code1)!;
      expect(entry0.startTimeMs).not.toBeNull();
      expect(entry1.startTimeMs).not.toBeNull();
      expect(entry1.startTimeMs!).toBeGreaterThan(entry0.startTimeMs!);

      // Runner 1 DNFs before reaching Sector 2 -> runner 2 spawns immediately without waiting
      ctrl.forcePositionForTest?.(code1, [0, ctrl.sampled.bounds.min[1] - 25, 0]);
      ctrl.step(PHYSICS_DT);

      const afterDnfSnap = ctrl.getSnapshot().qualifyingState!;
      const code2 = afterDnfSnap.activeRunnerCodes!.find((c) => c !== code0)!;
      expect(code2).toBeTruthy();
      expect(code2).not.toBe(code1);
      expect(afterDnfSnap.entries.find((e) => e.code === code1)?.status).toBe('dnf');
    } finally {
      ctrl.dispose();
    }
  });
});
