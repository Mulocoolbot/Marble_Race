// @vitest-environment node
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { createCameraManager } from '../cameraManager';
import { createRaceSimulationController, type RaceSimulationController } from '../raceController';
import type { ReplayFrame, ReplayMarblePose } from '../replayBuffer';
import {
  buildTrackPhysics,
  createMarbleRigidBody,
  createPhysicsWorld,
  detectSharpCornerEntryWedges,
} from '../trackBuilder';
import { projectPointToTrackWindow, samplePointAtT, sampleTrackBlueprint } from '../trackSpline';
import { ALL_TRACKS, getTrackForRound } from '../tracks';
import { PHYSICS_DT, type Vec3Tuple } from '../trackTypes';

function stepSeconds(ctrl: RaceSimulationController, seconds: number): void {
  const steps = Math.round(seconds / PHYSICS_DT);
  for (let i = 0; i < steps; i += 1) {
    ctrl.step(PHYSICS_DT);
  }
}

function makeReplayFrame(ctrl: RaceSimulationController): ReplayFrame {
  const marbles: Record<string, ReplayMarblePose> = {};
  for (const tr of ctrl.getMarbleTransforms()) {
    marbles[tr.code] = {
      position: tr.position,
      quaternion: tr.quaternion,
      visible: true,
      speed: Math.hypot(tr.velocity[0], tr.velocity[1], tr.velocity[2]),
    };
  }
  const em = ctrl.getEmergencyMarbleSnapshot();
  const gate = ctrl.getStartGateTransform();
  return {
    simTimeSec: ctrl.getClockState().raceClockSec,
    marbles,
    emergency: {
      active: em.active,
      position: em.position,
      quaternion: em.quaternion,
    },
    startGate: {
      position: gate.position,
      quaternion: gate.quaternion,
    },
  };
}

describe('Sprint 21 — Debugging & Bug-Hunter Critical Audit', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('1. allows staggered qualifying marbles to overtake cleanly without collision, ID swap, or dropped launches', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS'],
      gridCountdownSec: 2.0,
      seed: 'sprint21-qual-overtake',
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.35);

      const q0 = ctrl.getSnapshot().qualifyingState!;
      const runner0 = q0.activeRunnerCodes![0]!;

      // Drive Runner 0 across SF, Sector 1, and Sector 2 so Runner 1 spawns
      const sf = ctrl.sampled.startFinishGate;
      const cp1 = ctrl.sampled.checkpoints[0]!;
      const cp2 = ctrl.sampled.checkpoints[1]!;
      const cp3 = ctrl.sampled.checkpoints[2]!;
      const cp4 = ctrl.sampled.checkpoints[3]!;
      const df = ctrl.getDownhillFinishGate();

      for (const gate of [sf, cp1, cp2]) {
        ctrl.forcePositionForTest?.(
          runner0,
          [
            gate.position[0] - gate.tangent[0] * 0.35,
            gate.position[1] + 0.25,
            gate.position[2] - gate.tangent[2] * 0.35,
          ],
          [gate.tangent[0] * 14, gate.tangent[1] * 14, gate.tangent[2] * 14],
        );
        stepSeconds(ctrl, 0.12);
      }

      const q1 = ctrl.getSnapshot().qualifyingState!;
      expect(q1.activeRunnerCodes).toHaveLength(2);
      const runner1 = q1.activeRunnerCodes!.find((c) => c !== runner0)!;

      // Release Runner 1 (gate opens at 0.25s) and keep Runner 0 slow ahead on straightaway
      stepSeconds(ctrl, 0.35);

      const spMid = samplePointAtT(ctrl.sampled, 0.52);
      const runner0StartPos: Vec3Tuple = [
        spMid.position[0] + spMid.tangent[0] * 0.9 + spMid.up[0] * 0.23,
        spMid.position[1] + spMid.tangent[1] * 0.9 + spMid.up[1] * 0.23,
        spMid.position[2] + spMid.tangent[2] * 0.9 + spMid.up[2] * 0.23,
      ];
      const runner1StartPos: Vec3Tuple = [
        spMid.position[0] - spMid.tangent[0] * 0.5 + spMid.up[0] * 0.23,
        spMid.position[1] - spMid.tangent[1] * 0.5 + spMid.up[1] * 0.23,
        spMid.position[2] - spMid.tangent[2] * 0.5 + spMid.up[2] * 0.23,
      ];

      // Position Runner 1 directly behind slower Runner 0 on the exact same lateral line
      ctrl.forcePositionForTest?.(runner0, runner0StartPos, [
        spMid.tangent[0] * 2.0,
        spMid.tangent[1] * 2.0,
        spMid.tangent[2] * 2.0,
      ]);
      ctrl.forcePositionForTest?.(runner1, runner1StartPos, [
        spMid.tangent[0] * 14.0,
        spMid.tangent[1] * 14.0,
        spMid.tangent[2] * 14.0,
      ]);

      // Step 0.25s -> Runner 1 must overtake cleanly right through Runner 0's lane with zero collision
      stepSeconds(ctrl, 0.25);
      const b0 = ctrl.getMarbleBody(runner0)!;
      const b1 = ctrl.getMarbleBody(runner1)!;
      const p0After = b0.translation();
      const p1After = b1.translation();
      const v0After = b0.linvel();
      const v1After = b1.linvel();
      const proj0 = projectPointToTrackWindow(
        ctrl.sampled,
        [p0After.x, p0After.y, p0After.z],
        0,
        ctrl.sampled.samples.length - 1,
      );
      const proj1 = projectPointToTrackWindow(
        ctrl.sampled,
        [p1After.x, p1After.y, p1After.z],
        0,
        ctrl.sampled.samples.length - 1,
      );

      // Runner 1 overtook Runner 0 cleanly and kept high speed (> 10 m/s), while Runner 0 wasn't launched
      expect(proj1.arcLength).toBeGreaterThan(proj0.arcLength);
      expect(Math.hypot(v1After.x, v1After.y, v1After.z)).toBeGreaterThan(10.0);
      expect(Math.hypot(v0After.x, v0After.y, v0After.z)).toBeLessThan(8.5);

      // Drive Runner 1 across SF -> CP1 -> CP2 (triggers Runner 2) -> CP3 -> CP4 -> DF FIRST!
      for (const gate of [sf, cp1, cp2, cp3, cp4, df]) {
        ctrl.forcePositionForTest?.(
          runner1,
          [
            gate.position[0] - gate.tangent[0] * 0.35,
            gate.position[1] + 0.25,
            gate.position[2] - gate.tangent[2] * 0.35,
          ],
          [gate.tangent[0] * 18, gate.tangent[1] * 18, gate.tangent[2] * 18],
        );
        stepSeconds(ctrl, 0.12);
      }

      const afterR1Finish = ctrl.getSnapshot().qualifyingState!;
      const r1EntryMid = afterR1Finish.entries.find((e) => e.code === runner1)!;
      const r0EntryMid = afterR1Finish.entries.find((e) => e.code === runner0)!;
      const runner2 = ['IDN', 'JPN', 'AUS'].find((c) => c !== runner0 && c !== runner1)!;
      const r2EntryMid = afterR1Finish.entries.find((e) => e.code === runner2)!;

      expect(r1EntryMid.status).toBe('finished');
      expect(r1EntryMid.qualifyingTimeMs).toBeGreaterThan(0);
      expect(r0EntryMid.status).toBe('running');
      expect(r0EntryMid.qualifyingTimeMs).toBeNull();
      expect(r2EntryMid.status).toBe('running');

      // Now finish Runner 0 later while Runner 2 also completes
      stepSeconds(ctrl, 0.8);
      for (const gate of [cp3, cp4, df]) {
        ctrl.forcePositionForTest?.(
          runner0,
          [
            gate.position[0] - gate.tangent[0] * 0.35,
            gate.position[1] + 0.25,
            gate.position[2] - gate.tangent[2] * 0.35,
          ],
          [gate.tangent[0] * 18, gate.tangent[1] * 18, gate.tangent[2] * 18],
        );
        stepSeconds(ctrl, 0.12);
      }

      // Finish Runner 2 slowest
      stepSeconds(ctrl, 0.8);
      for (const gate of [sf, cp1, cp2, cp3, cp4, df]) {
        ctrl.forcePositionForTest?.(
          runner2,
          [
            gate.position[0] - gate.tangent[0] * 0.35,
            gate.position[1] + 0.25,
            gate.position[2] - gate.tangent[2] * 0.35,
          ],
          [gate.tangent[0] * 18, gate.tangent[1] * 18, gate.tangent[2] * 18],
        );
        stepSeconds(ctrl, 0.12);
      }

      expect(ctrl.getPhase()).toBe('GRID_READY');
      const finalGrid = ctrl.getSnapshot().qualifyingGrid;
      expect(finalGrid[0]).toBe(runner1);
      expect(finalGrid).toContain(runner0);
      expect(finalGrid).toContain(runner2);
    } finally {
      ctrl.dispose();
    }
  });

  it('2. deflects 18 m/s high-speed marbles smoothly toward the outside racing line across all 70 tracks with 0 OOB and 0 excessive hops', () => {
    let totalTested = 0;
    let oobCount = 0;
    let deflectedOutsideCount = 0;
    let excessiveHopCount = 0;
    const failures: Array<{ round: number; wedgeId: string; issue: string }> = [];

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const wedges = detectSharpCornerEntryWedges(sampled, track.obstacles);
      if (wedges.length === 0) continue;

      const world = createPhysicsWorld(RAPIER);
      try {
        const physics = buildTrackPhysics(RAPIER, world, track, sampled);
        for (const wedge of wedges) {
          totalTested += 1;
          const spawnT = Math.max(0.02, wedge.entryT - 4.5 / sampled.totalLength);
          const sp = samplePointAtT(sampled, spawnT);
          const innerLat = wedge.innerSideSign * (sp.width * 0.5 - 0.34);
          const spawnPos: Vec3Tuple = [
            sp.position[0] + sp.right[0] * innerLat + sp.up[0] * 0.24,
            sp.position[1] + sp.right[1] * innerLat + sp.up[1] * 0.24,
            sp.position[2] + sp.right[2] * innerLat + sp.up[2] * 0.24,
          ];

          const marble = createMarbleRigidBody(RAPIER, world, spawnPos);
          const speed = 18.0;
          marble.setLinvel(
            { x: sp.tangent[0] * speed, y: sp.tangent[1] * speed, z: sp.tangent[2] * speed },
            true,
          );

          let wentOob = false;
          let maxOutsideShift = Number.NEGATIVE_INFINITY;
          let maxUpHeight = 0;
          const wedgeHalfT = (wedge.lengthM * 0.5) / sampled.totalLength;

          for (let step = 0; step < 90; step += 1) {
            physics.step(PHYSICS_DT, [marble]);
            world.step();
            const p = marble.translation();
            const pos: Vec3Tuple = [p.x, p.y, p.z];
            if (physics.isOutOfBounds(pos)) {
              wentOob = true;
              break;
            }
            const proj = projectPointToTrackWindow(
              sampled,
              pos,
              0,
              sampled.samples.length - 1,
            );
            const sProj = samplePointAtT(sampled, proj.t);
            const upDist =
              (pos[0] - sProj.position[0]) * sProj.up[0] +
              (pos[1] - sProj.position[1]) * sProj.up[1] +
              (pos[2] - sProj.position[2]) * sProj.up[2];
            if (proj.t >= wedge.entryT - wedgeHalfT && proj.t <= wedge.entryT + wedgeHalfT) {
              maxUpHeight = Math.max(maxUpHeight, upDist);
            }
            const outsideShift = -wedge.innerSideSign * (proj.lateralOffset - innerLat);
            if (proj.t >= wedge.entryT && proj.t <= wedge.cornerT + 0.03) {
              maxOutsideShift = Math.max(maxOutsideShift, outsideShift);
            }
          }

          world.removeRigidBody(marble);

          if (wentOob) {
            oobCount += 1;
            failures.push({ round: track.globalRound, wedgeId: wedge.id, issue: 'went_oob' });
          }
          if (maxUpHeight > 0.55) {
            excessiveHopCount += 1;
            failures.push({
              round: track.globalRound,
              wedgeId: wedge.id,
              issue: `hop=${maxUpHeight.toFixed(2)}m`,
            });
          }
          if (maxOutsideShift > 0.15) {
            deflectedOutsideCount += 1;
          }
        }
      } finally {
        world.free();
      }
    }

    expect(totalTested).toBeGreaterThan(100);
    expect(failures).toEqual([]);
    expect(oobCount).toBe(0);
    expect(excessiveHopCount).toBe(0);
    expect(deflectedOutsideCount).toBe(totalTested);
  }, 20_000);

  it('3. guarantees 0% replay (100% live race) over a clean 10-lap race with collisions & duels but zero DNF/Yellow/Red Flag', () => {
    const track = getTrackForRound(1);
    const participants = ['IDN', 'JPN', 'AUS', 'BRA', 'FRA', 'GER'];
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: participants,
      gridSize: 6,
      totalLaps: 10,
      initialQualifyingGrid: participants,
      gridCountdownSec: 0.05,
      finishGraceSec: 0.15,
      seed: 'sprint21-zero-replay-clean-10laps',
    });

    const camMgr = createCameraManager({
      blueprint: track,
      sampled: ctrl.sampled,
      width: 1280,
      height: 720,
      autoReplayOnIncident: true,
      enableAutoDirector: true,
    });

    try {
      ctrl.startQualifying();
      stepSeconds(ctrl, 0.1);
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');

      const sf = ctrl.sampled.startFinishGate;
      const gates = [...ctrl.sampled.checkpoints, sf];
      let totalEvaluatedFrames = 0;
      let replayFrames = 0;
      let wallMs = 1000;

      // Cross SF into Lap 1
      participants.forEach((code, idx) => {
        const lat = ((idx % 3) - 1) * 0.45;
        ctrl.forcePositionForTest?.(
          code,
          [
            sf.position[0] - sf.tangent[0] * 0.35 + sf.right[0] * lat,
            sf.position[1] + 0.25,
            sf.position[2] - sf.tangent[2] * 0.35 + sf.right[2] * lat,
          ],
          [sf.tangent[0] * 16, sf.tangent[1] * 16, sf.tangent[2] * 16],
        );
      });
      stepSeconds(ctrl, 0.1);

      for (let lap = 1; lap <= 10; lap += 1) {
        for (const gate of gates) {
          participants.forEach((code, idx) => {
            const lat = ((idx % 3) - 1) * 0.45;
            const rowBack = idx * 0.06;
            ctrl.forcePositionForTest?.(
              code,
              [
                gate.position[0] - gate.tangent[0] * (0.35 + rowBack) + gate.right[0] * lat,
                gate.position[1] + 0.25,
                gate.position[2] - gate.tangent[2] * (0.35 + rowBack) + gate.right[2] * lat,
              ],
              [gate.tangent[0] * 17, gate.tangent[1] * 17, gate.tangent[2] * 17],
            );
          });

          for (let s = 0; s < 6; s += 1) {
            ctrl.step(PHYSICS_DT);
            const snap = ctrl.getSnapshot();
            const transforms = ctrl.getMarbleTransforms();
            camMgr.recordFrame(makeReplayFrame(ctrl));

            // Inject high-impulse marble-to-marble collision alerts repeatedly: must never trigger replay
            if (s === 2 && snap.phase === 'RACING_10_LAPS') {
              camMgr.notifyIncident({
                kind: 'collision',
                primaryCode: 'IDN',
                secondaryCodes: ['JPN'],
                position: transforms[0]?.position ?? sf.position,
                lap,
                startedAtSec: snap.raceClockSec,
              });
            }

            wallMs += 50;
            const ctx = camMgr.update({
              dt: 0.05,
              wallNowMs: wallMs,
              snapshot: snap,
              transforms,
            });
            totalEvaluatedFrames += 1;
            if (ctx.isReplayActive || ctx.activePov === 'incident_replay') {
              replayFrames += 1;
            }
          }
        }
      }

      stepSeconds(ctrl, 0.3);
      expect(ctrl.getPhase()).toBe('FINISHED');
      expect(ctrl.getResult()?.dnfCodes).toEqual([]);
      expect(ctrl.getResult()?.redFlagged).toBe(false);
      expect(totalEvaluatedFrames).toBeGreaterThan(250);
      expect(replayFrames).toBe(0);
    } finally {
      ctrl.dispose();
    }
  });
});
