// @vitest-environment node
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createMarbleMesh } from '../marbleFactory';
import { buildStadiumBackdrop, STADIUM_THEMES } from '../stadiumThemes';
import {
  buildTrackPhysics,
  buildTrackVisuals,
  createMarbleRigidBody,
  createPhysicsWorld,
} from '../trackBuilder';
import { createLapProgressTracker, sampleTrackBlueprint } from '../trackSpline';
import { getTrackForRound } from '../tracks';
import { MARBLE_RADIUS, PHYSICS_DT, type Vec3Tuple } from '../trackTypes';

describe('Sprint 6 — Bug-Hunter Physics & Memory Stability Audit', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('prevents high-speed tunneling on steep descents using CCD and fixed 1/60s timestep', () => {
    for (const round of [69, 70]) {
      const track = getTrackForRound(round);
      const sampled = sampleTrackBlueprint(track);
      const world = createPhysicsWorld(RAPIER);

      expect(world.timestep).toBeCloseTo(PHYSICS_DT, 6);
      expect(world.maxCcdSubsteps).toBeGreaterThanOrEqual(4);

      const physics = buildTrackPhysics(RAPIER, world, track, sampled);
      const tracker = createLapProgressTracker(sampled);

      const spawn = sampled.startSpawnPoints[0]!;
      const marble = createMarbleRigidBody(RAPIER, world, spawn);
      expect(marble.isCcdEnabled()).toBe(true);

      // Inject 24 m/s initial boost down the opening steep straight to stress-test tunneling
      const s0 = sampled.samples[0]!;
      marble.setLinvel(
        {
          x: s0.tangent[0] * 24,
          y: s0.tangent[1] * 24,
          z: s0.tangent[2] * 24,
        },
        true,
      );

      let tunneled = false;
      let completedLap = false;

      for (let step = 0; step < 5400; step += 1) {
        physics.step(PHYSICS_DT, [marble]);
        world.step();

        const t = marble.translation();
        const pos: Vec3Tuple = [t.x, t.y, t.z];
        if (physics.isOutOfBounds(pos)) {
          tunneled = true;
          break;
        }
        const lapState = tracker.update(pos);
        if (lapState.lap >= 2) {
          completedLap = true;
          break;
        }
      }

      world.free();
      expect(tunneled).toBe(false);
      expect(completedLap).toBe(true);
    }
  }, 60_000);

  it('lifts a full 22-marble pack through the bottom junction, conveyor, and top start gate without jamming', () => {
    for (const round of [1, 37, 70]) {
      const track = getTrackForRound(round);
      const sampled = sampleTrackBlueprint(track);
      const world = createPhysicsWorld(RAPIER);
      const physics = buildTrackPhysics(RAPIER, world, track, sampled);

      // Spawn 22 marbles clustered in the final recovery chute heading straight into the conveyor mouth
      const marbles: RAPIER.RigidBody[] = [];
      const n = sampled.samples.length;
      for (let i = 0; i < 22; i += 1) {
        const sampleIdx = Math.max(2, n - 14 + Math.floor(i / 2));
        const sp = sampled.samples[sampleIdx]!;
        const lateralSign = i % 2 === 0 ? -0.22 : 0.22;
        const pos: Vec3Tuple = [
          sp.position[0] + sp.right[0] * (lateralSign * sp.width),
          sp.position[1] + sp.up[1] * (MARBLE_RADIUS + 0.08),
          sp.position[2] + sp.right[2] * (lateralSign * sp.width),
        ];
        const body = createMarbleRigidBody(RAPIER, world, pos);
        body.setLinvel(
          {
            x: sp.tangent[0] * 5.0,
            y: sp.tangent[1] * 5.0,
            z: sp.tangent[2] * 5.0,
          },
          true,
        );
        marbles.push(body);
      }

      const climbedTop = new Set<number>();
      let anyOobBeforeExit = false;
      const topThresholdY = sampled.samples[0]!.position[1] - 0.5;

      for (let step = 0; step < 2400; step += 1) {
        physics.step(PHYSICS_DT, marbles);
        world.step();

        for (let idx = 0; idx < marbles.length; idx += 1) {
          const t = marbles[idx]!.translation();
          const pos: Vec3Tuple = [t.x, t.y, t.z];
          if (t.y >= topThresholdY && t.z >= 0) {
            climbedTop.add(idx);
          }
          if (!climbedTop.has(idx) && physics.isOutOfBounds(pos)) {
            anyOobBeforeExit = true;
          }
        }
        if (climbedTop.size === 22) {
          break;
        }
      }

      world.free();
      expect(anyOobBeforeExit).toBe(false);
      expect(climbedTop.size).toBe(22);
    }
  }, 45_000);

  it('disposes all Three.js geometries, materials, instanced meshes, lights, and Rapier worlds cleanly', () => {
    const geoDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    const instancedDisposeSpy = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');
    const lightDisposeSpy = vi.spyOn(THREE.Light.prototype, 'dispose');
    const worldFreeSpy = vi.spyOn(RAPIER.World.prototype, 'free');

    try {
      const rounds = [1, 4, 7, 10, 54, 70];
      for (const round of rounds) {
        const track = getTrackForRound(round);
        const sampled = sampleTrackBlueprint(track);
        const theme = STADIUM_THEMES[track.stadiumTheme];

        const stadium = buildStadiumBackdrop(theme, sampled.bounds);
        const visuals = buildTrackVisuals(track, sampled, theme);
        const marble = createMarbleMesh({
          code: 'TST',
          flagColors: ['#DC2626', '#FFFFFF'],
          marblePattern: 'split',
        });

        const world = createPhysicsWorld(RAPIER);
        buildTrackPhysics(RAPIER, world, track, sampled);
        createMarbleRigidBody(RAPIER, world, sampled.startSpawnPoints[0]!);

        visuals.dispose();
        stadium.dispose();
        marble.dispose();
        world.free();
      }

      expect(instancedDisposeSpy).toHaveBeenCalledTimes(6);
      expect(lightDisposeSpy).toHaveBeenCalledTimes(18); // 3 lights per stadium x 6 themes
      expect(worldFreeSpy).toHaveBeenCalledTimes(6);
      expect(geoDisposeSpy.mock.calls.length).toBeGreaterThanOrEqual(60);
      expect(matDisposeSpy.mock.calls.length).toBeGreaterThanOrEqual(60);
    } finally {
      geoDisposeSpy.mockRestore();
      matDisposeSpy.mockRestore();
      instancedDisposeSpy.mockRestore();
      lightDisposeSpy.mockRestore();
      worldFreeSpy.mockRestore();
    }
  });
});
