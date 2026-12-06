// @vitest-environment node
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { createRaceSimulationController, type RaceSimulationController } from '../raceController';
import { buildTrackPhysics, createPhysicsWorld } from '../trackBuilder';
import { buildStaggeredGridSpawnPoints, sampleTrackBlueprint } from '../trackSpline';
import { getTrackForRound } from '../tracks';
import { MARBLE_RADIUS, PHYSICS_DT, type Vec3Tuple } from '../trackTypes';

function stepSeconds(ctrl: RaceSimulationController, seconds: number): void {
  const steps = Math.round(seconds / PHYSICS_DT);
  for (let i = 0; i < steps; i += 1) {
    ctrl.step(PHYSICS_DT);
  }
}

function driveMarbleThroughOneLap(
  ctrl: RaceSimulationController,
  code: string,
  speedMs = 15,
): void {
  const gates = [...ctrl.sampled.checkpoints, ctrl.sampled.startFinishGate];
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
      ctrl.step(PHYSICS_DT);
    }
  }
}

function midpoint(a: Vec3Tuple, b: Vec3Tuple, yOffset = 0.28): Vec3Tuple {
  return [
    (a[0] + b[0]) * 0.5,
    (a[1] + b[1]) * 0.5 + yOffset,
    (a[2] + b[2]) * 0.5,
  ];
}

describe('Sprint 7 — Debugging & Bug-Hunter Audit Regression Suite', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('1. never triggers Yellow Flag for marbles in the entry funnel, main conveyor belt, or exit drop ramp', () => {
    const track = getTrackForRound(1);
    const sampled = sampleTrackBlueprint(track);
    const world = createPhysicsWorld(RAPIER);
    try {
      const physics = buildTrackPhysics(RAPIER, world, track, sampled);
      const trackEnd = sampled.samples[sampled.samples.length - 1]!.position;
      const trackStart = sampled.samples[0]!.position;
      const funnelMid = midpoint(trackEnd, track.conveyor.entryPoint);
      const beltMid = midpoint(track.conveyor.entryPoint, track.conveyor.exitPoint);
      const exitMid = midpoint(track.conveyor.exitPoint, trackStart);

      expect(physics.isMarbleInConveyorZone(funnelMid)).toBe(true);
      expect(physics.isMarbleInConveyorZone(beltMid)).toBe(true);
      expect(physics.isMarbleInConveyorZone(exitMid)).toBe(true);
    } finally {
      world.free();
    }

    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      initialQualifyingGrid: ['IDN', 'JPN', 'AUS', 'BRA'],
      gridCountdownSec: 0.1,
      stuckSpeedThreshold: 0.6,
      stuckConfirmSec: 1.0,
      seed: 'audit-conveyor-zone',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.15);
      stepSeconds(ctrl, 2.2);

      const trackEnd = ctrl.sampled.samples[ctrl.sampled.samples.length - 1]!.position;
      const trackStart = ctrl.sampled.samples[0]!.position;
      const zones: readonly Vec3Tuple[] = [
        midpoint(trackEnd, track.conveyor.entryPoint, 0.28),
        midpoint(track.conveyor.entryPoint, track.conveyor.exitPoint, 0.35),
        midpoint(track.conveyor.exitPoint, trackStart, 0.28),
      ];

      for (const zonePos of zones) {
        for (let i = 0; i < 90; i += 1) {
          ctrl.forcePositionForTest?.('BRA', zonePos, [0, 0, 0]);
          ctrl.step(PHYSICS_DT);
        }
        const snap = ctrl.getSnapshot();
        expect(snap.flagStatus).toBe('GREEN');
        expect(snap.activeStuckCodes).toEqual([]);
        expect(ctrl.getEmergencyMarbleBody()).toBeNull();
      }
    } finally {
      ctrl.dispose();
    }
  });

  it('2. evaluates > 1.0 progressive lap deficit (lap + normalizedTrackProgress), not integer lap difference', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      initialQualifyingGrid: ['IDN', 'JPN', 'AUS', 'BRA'],
      gridCountdownSec: 0.1,
      totalLaps: 10,
      stuckSpeedThreshold: 0.45,
      stuckConfirmSec: 1.2,
      massCrashDnfThreshold: 3,
      seed: 'audit-progressive-lap',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.15);
      stepSeconds(ctrl, 2.2);

      // Advance BRA 1 full lap + past CP1 into samples[34] (~1.30 progressive laps)
      driveMarbleThroughOneLap(ctrl, 'BRA', 16);
      const cp1 = ctrl.sampled.checkpoints[0]!;
      ctrl.forcePositionForTest?.(
        'BRA',
        [
          cp1.position[0] - cp1.tangent[0] * 0.35,
          cp1.position[1] + 0.26,
          cp1.position[2] - cp1.tangent[2] * 0.35,
        ],
        [cp1.tangent[0] * 14, cp1.tangent[1] * 14, cp1.tangent[2] * 14],
      );
      stepSeconds(ctrl, 0.12);

      const sp34 = ctrl.sampled.samples[34]!;
      const braStallPos: Vec3Tuple = [
        sp34.position[0] + sp34.up[0] * (MARBLE_RADIUS + 0.002),
        sp34.position[1] + sp34.up[1] * (MARBLE_RADIUS + 0.002),
        sp34.position[2] + sp34.up[2] * (MARBLE_RADIUS + 0.002),
      ];
      for (let i = 0; i < 85; i += 1) {
        ctrl.forcePositionForTest?.('BRA', braStallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);
      }
      expect(ctrl.getSnapshot().flagStatus).toBe('YELLOW');

      // Advance IDN to Lap 3 (~2.15 progressive laps): integer lap differs by 1, but progressive diff < 1.0
      driveMarbleThroughOneLap(ctrl, 'IDN', 18);
      for (let i = 0; i < 15; i += 1) {
        ctrl.forcePositionForTest?.('BRA', braStallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);
      }
      driveMarbleThroughOneLap(ctrl, 'IDN', 18);
      const sp15 = ctrl.sampled.samples[15]!;
      ctrl.forcePositionForTest?.('IDN', [
        sp15.position[0] + sp15.up[0] * (MARBLE_RADIUS + 0.01),
        sp15.position[1] + sp15.up[1] * (MARBLE_RADIUS + 0.01),
        sp15.position[2] + sp15.up[2] * (MARBLE_RADIUS + 0.01),
      ]);
      ctrl.forcePositionForTest?.('BRA', braStallPos, [0, 0, 0]);
      ctrl.step(PHYSICS_DT);

      const midSnap = ctrl.getSnapshot();
      const idnMid = midSnap.leaderboard.find((e) => e.code === 'IDN')!;
      const braMid = midSnap.leaderboard.find((e) => e.code === 'BRA')!;
      expect(idnMid.lap).toBeGreaterThan(braMid.lap);
      expect(idnMid.totalLapProgress - braMid.totalLapProgress).toBeLessThan(1.0);
      expect(braMid.status).toBe('racing');

      // Now advance IDN sequentially past CP1 -> CP2 -> CP3 so progressive diff > 1.0 -> BRA becomes DNF (stuck_timeout)
      for (const gate of [ctrl.sampled.checkpoints[0]!, ctrl.sampled.checkpoints[1]!, ctrl.sampled.checkpoints[2]!]) {
        ctrl.forcePositionForTest?.(
          'IDN',
          [
            gate.position[0] - gate.tangent[0] * 0.35,
            gate.position[1] + 0.25,
            gate.position[2] - gate.tangent[2] * 0.35,
          ],
          [gate.tangent[0] * 16, gate.tangent[1] * 16, gate.tangent[2] * 16],
        );
        for (let i = 0; i < 6; i += 1) {
          ctrl.forcePositionForTest?.('BRA', braStallPos, [0, 0, 0]);
          ctrl.step(PHYSICS_DT);
        }
      }

      const endSnap = ctrl.getSnapshot();
      const braEnd = endSnap.leaderboard.find((e) => e.code === 'BRA')!;
      expect(braEnd.status).toBe('dnf');
      expect(braEnd.dnfReason).toBe('stuck_timeout');
      expect(ctrl.getEmergencyMarbleBody()).toBeNull();
    } finally {
      ctrl.dispose();
    }
  });

  it('3. immediately respawns OOB Emergency Marble on curved sectors and never leaks it into leaderboard or RaceResultInput', () => {
    const track = getTrackForRound(1);
    const participants = ['IDN', 'JPN', 'AUS', 'BRA', 'FRA', 'GER'];
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: participants,
      initialQualifyingGrid: participants,
      gridCountdownSec: 0.1,
      totalLaps: 10,
      scenario: 'red_flag_under_3',
      stuckSpeedThreshold: 0.45,
      stuckConfirmSec: 1.2,
      seed: 'audit-emergency-isolation',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.15);
      stepSeconds(ctrl, 2.2);

      // Stall BRA on a curved section (samples[42])
      const sp42 = ctrl.sampled.samples[42]!;
      const curveStallPos: Vec3Tuple = [
        sp42.position[0] + sp42.up[0] * (MARBLE_RADIUS + 0.002),
        sp42.position[1] + sp42.up[1] * (MARBLE_RADIUS + 0.002),
        sp42.position[2] + sp42.up[2] * (MARBLE_RADIUS + 0.002),
      ];
      for (let i = 0; i < 85; i += 1) {
        ctrl.forcePositionForTest?.('BRA', curveStallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);
      }

      expect(ctrl.getSnapshot().flagStatus).toBe('YELLOW');
      expect(ctrl.getEmergencyMarbleBody()).not.toBeNull();

      // Drop Emergency Marble OOB 3 times in rapid succession (<0.5s apart) -> immediate safe upstream respawn every time
      for (let drop = 1; drop <= 3; drop += 1) {
        const emBody = ctrl.getEmergencyMarbleBody()!;
        emBody.setTranslation({ x: 0, y: ctrl.sampled.bounds.min[1] - 25, z: 0 }, true);
        ctrl.forcePositionForTest?.('BRA', curveStallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);

        const snap = ctrl.getSnapshot();
        const respawnedBody = ctrl.getEmergencyMarbleBody();
        expect(respawnedBody).not.toBeNull();
        expect(snap.emergencyMarble.respawnCount).toBe(drop);
        expect(respawnedBody!.translation().y).toBeGreaterThan(ctrl.sampled.bounds.min[1]);
        expect(snap.leaderboard.map((e) => e.code)).not.toContain('EMR');
        expect(snap.leaderboard).toHaveLength(participants.length);
      }

      // Finish via Red Flag <3 laps and verify Emergency Marble is absent from official RaceResultInput
      driveMarbleThroughOneLap(ctrl, 'IDN', 18);
      driveMarbleThroughOneLap(ctrl, 'IDN', 18);
      expect(ctrl.getPhase()).toBe('RED_FLAGGED');
      const result = ctrl.getResult()!;
      expect(ctrl.getEmergencyMarbleBody()).toBeNull();
      expect(result.finishOrder.length + result.dnfCodes.length).toBe(participants.length);
      expect([...result.finishOrder, ...result.dnfCodes]).not.toContain('EMR');
      expect(result.qualifyingGrid).toHaveLength(participants.length);
      expect(result.fastestLapCode).not.toBe('EMR');
    } finally {
      ctrl.dispose();
    }
  });

  it('4. resets all velocities, positions, and trackers between Qualifying Sprint and Main Race with zero leak', () => {
    const track = getTrackForRound(1);
    const participants = ['IDN', 'JPN', 'AUS', 'BRA', 'FRA', 'GER'];
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: participants,
      gridCountdownSec: 1.0,
      soloQualifyingTimeoutSec: 25.0,
      soloQualifyingTransitionSec: 0,
      totalLaps: 10,
      seed: 'audit-qual-to-main-reset',
    });

    try {
      ctrl.startQualifying();
      const sf = ctrl.sampled.startFinishGate;

      for (let i = 0; i < participants.length; i += 1) {
        const activeCode = ctrl.getSnapshot().qualifyingState?.currentRunnerCode;
        expect(activeCode).toBeTruthy();
        stepSeconds(ctrl, 0.35);

        if (activeCode === 'BRA') {
          ctrl.forcePositionForTest?.('BRA', [0, ctrl.sampled.bounds.min[1] - 20, 0]);
          ctrl.step(PHYSICS_DT);
          continue;
        }

        ctrl.forcePositionForTest?.(
          activeCode!,
          [
            sf.position[0] - sf.tangent[0] * 0.35,
            sf.position[1] + 0.25,
            sf.position[2] - sf.tangent[2] * 0.35,
          ],
          [sf.tangent[0] * 22, sf.tangent[1] * 22, sf.tangent[2] * 22],
        );
        stepSeconds(ctrl, 0.12);
        driveMarbleThroughOneLap(ctrl, activeCode!, 20);
      }

      expect(ctrl.getPhase()).toBe('GRID_READY');
      const gridSnap = ctrl.getSnapshot();
      const expectedSlots = buildStaggeredGridSpawnPoints(ctrl.sampled, participants.length);
      expect(gridSnap.qualifyingGrid[participants.length - 1]).toBe('BRA');

      // Step through almost the entire countdown, verifying zero creep & zero velocity
      stepSeconds(ctrl, 0.9);
      expect(ctrl.getPhase()).toBe('GRID_READY');
      gridSnap.qualifyingGrid.forEach((code, idx) => {
        const body = ctrl.getMarbleBody(code)!;
        const t = body.translation();
        const v = body.linvel();
        const w = body.angvel();
        const slot = expectedSlots[idx]!;
        expect(Math.hypot(t.x - slot[0], t.y - slot[1], t.z - slot[2])).toBeLessThan(1e-4);
        expect(Math.hypot(v.x, v.y, v.z)).toBe(0);
        expect(Math.hypot(w.x, w.y, w.z)).toBe(0);
      });

      // Use skipCountdown / final step into RACING_10_LAPS and inspect exact frame-0 state
      ctrl.skipCountdown();
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');

      const raceStartSnap = ctrl.getSnapshot();
      expect(raceStartSnap.raceClockSec).toBe(0);
      expect(raceStartSnap.fastestLapCode).toBeNull();
      expect(raceStartSnap.fastestLapMs).toBeNull();
      expect(raceStartSnap.startGateOpen).toBe(true);
      expect(raceStartSnap.conveyorStopped).toBe(false);

      raceStartSnap.qualifyingGrid.forEach((code, idx) => {
        const body = ctrl.getMarbleBody(code)!;
        expect(body).not.toBeNull();
        const t = body.translation();
        const v = body.linvel();
        const w = body.angvel();
        const slot = expectedSlots[idx]!;
        expect(Math.hypot(t.x - slot[0], t.y - slot[1], t.z - slot[2])).toBeLessThan(1e-4);
        expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(1e-4);
        expect(Math.hypot(w.x, w.y, w.z)).toBeLessThan(1e-4);

        const entry = raceStartSnap.leaderboard.find((e) => e.code === code)!;
        expect(entry.status).toBe('racing');
        expect(entry.lap).toBe(0);
        expect(entry.completedLaps).toBe(0);
        expect(entry.progressM).toBeLessThan(0);
        expect(entry.bestLapMs).toBeNull();
      });
    } finally {
      ctrl.dispose();
    }
  });
});
