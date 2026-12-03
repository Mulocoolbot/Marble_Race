// @vitest-environment node
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CAMERA_DIRECTOR_CONFIG } from '../cameraDirector';
import {
  CAMERA_DIRECTOR_TUNING,
  computeEmergencySpawnImpulse,
  CONVEYOR_PHYSICS_TUNING,
  EMERGENCY_MARBLE_TUNING,
  getWeatherFriction,
  PHYSICS_TUNING,
  RACE_PACING_TUNING,
  validatePhysicsTuning,
  VISUAL_FX_TUNING,
  WEATHER_PHYSICS_TUNING,
  WORLD_PHYSICS_TUNING,
  YELLOW_FLAG_TUNING,
} from '../physicsTuning';
import { createRaceSimulationController } from '../raceController';
import { createPhysicsWorld } from '../trackBuilder';
import { getTrackForRound } from '../tracks';
import { MARBLE_RADIUS, PHYSICS_DT, PHYSICS_GRAVITY_Y, type Vec3Tuple } from '../trackTypes';

describe('Sprint 14 — Centralized Physics & Pacing Tuning', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('validates all critical physics, weather, conveyor, yellow flag, camera, and visual FX bounds', () => {
    const validation = validatePhysicsTuning();
    expect(validation).toEqual({ valid: true, issues: [] });

    expect(PHYSICS_TUNING.world).toBe(WORLD_PHYSICS_TUNING);
    expect(PHYSICS_TUNING.weather).toBe(WEATHER_PHYSICS_TUNING);
    expect(PHYSICS_TUNING.conveyor).toBe(CONVEYOR_PHYSICS_TUNING);
    expect(PHYSICS_TUNING.yellowFlag).toBe(YELLOW_FLAG_TUNING);
    expect(PHYSICS_TUNING.emergencyMarble).toBe(EMERGENCY_MARBLE_TUNING);
    expect(PHYSICS_TUNING.cameraDirector).toBe(CAMERA_DIRECTOR_TUNING);
    expect(PHYSICS_TUNING.visualFx).toBe(VISUAL_FX_TUNING);
    expect(PHYSICS_TUNING.racePacing).toBe(RACE_PACING_TUNING);

    expect(PHYSICS_GRAVITY_Y).toBe(WORLD_PHYSICS_TUNING.gravityY);
    expect(PHYSICS_DT).toBe(WORLD_PHYSICS_TUNING.fixedDt);
    expect(MARBLE_RADIUS).toBe(WORLD_PHYSICS_TUNING.marbleRadius);
  });

  it('enforces weather friction ordering, conveyor multiplier, and camera director cooldowns', () => {
    const clearFriction = getWeatherFriction('clear');
    const windyFriction = getWeatherFriction('windy');
    const rainFriction = getWeatherFriction('rain');
    const stormFriction = getWeatherFriction('storm');

    expect(rainFriction).toBeCloseTo(0.012, 4);
    expect(stormFriction).toBeLessThanOrEqual(rainFriction);
    expect(rainFriction).toBeLessThan(clearFriction);
    expect(windyFriction).toBeLessThanOrEqual(clearFriction);

    expect(CONVEYOR_PHYSICS_TUNING.beltSpeedMultiplier).toBeGreaterThanOrEqual(1.0);
    expect(DEFAULT_CAMERA_DIRECTOR_CONFIG.minCutCooldownSec).toBe(
      CAMERA_DIRECTOR_TUNING.minCutCooldownSec,
    );
    expect(DEFAULT_CAMERA_DIRECTOR_CONFIG.duelHoldMinSec).toBe(
      CAMERA_DIRECTOR_TUNING.duelHoldMinSec,
    );
    expect(DEFAULT_CAMERA_DIRECTOR_CONFIG.duelHoldMaxSec).toBe(
      CAMERA_DIRECTOR_TUNING.duelHoldMaxSec,
    );
  });

  it('applies tuned gravity & CCD substeps to Rapier3D world and launches Emergency Marble with pure-physics impulse', () => {
    const world = createPhysicsWorld(RAPIER);
    try {
      expect(world.gravity.y).toBeCloseTo(WORLD_PHYSICS_TUNING.gravityY, 5);
      expect(world.timestep).toBeCloseTo(WORLD_PHYSICS_TUNING.fixedDt, 6);
      expect(world.maxCcdSubsteps).toBe(WORLD_PHYSICS_TUNING.maxCcdSubsteps);
    } finally {
      world.free();
    }

    const expectedImpulse = computeEmergencySpawnImpulse();
    expect(expectedImpulse).toBeCloseTo(
      EMERGENCY_MARBLE_TUNING.mass * EMERGENCY_MARBLE_TUNING.spawnForwardSpeed,
      5,
    );
    expect(expectedImpulse).toBeGreaterThan(0);

    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      initialQualifyingGrid: ['IDN', 'JPN', 'AUS', 'BRA'],
      gridCountdownSec: 0.05,
      stuckSpeedThreshold: 0.4,
      stuckConfirmSec: 1.0,
      seed: 'tuning-emergency-impulse',
    });

    try {
      ctrl.startQualifying();
      for (let i = 0; i < 6; i += 1) ctrl.step(PHYSICS_DT);
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');

      // Advance past initial launch grace period
      for (let i = 0; i < 130; i += 1) ctrl.step(PHYSICS_DT);

      const sp22 = ctrl.sampled.samples[22]!;
      const stallPos: Vec3Tuple = [
        sp22.position[0] + sp22.up[0] * (MARBLE_RADIUS + 0.002),
        sp22.position[1] + sp22.up[1] * (MARBLE_RADIUS + 0.002),
        sp22.position[2] + sp22.up[2] * (MARBLE_RADIUS + 0.002),
      ];

      let emBody = ctrl.getEmergencyMarbleBody();
      for (let i = 0; i < 120 && !emBody; i += 1) {
        ctrl.forcePositionForTest?.('BRA', stallPos, [0, 0, 0]);
        ctrl.step(PHYSICS_DT);
        emBody = ctrl.getEmergencyMarbleBody();
      }

      expect(emBody).not.toBeNull();
      const vel = emBody!.linvel();
      const speed = Math.hypot(vel.x, vel.y, vel.z);
      expect(speed).toBeGreaterThan(3.0);
    } finally {
      ctrl.dispose();
    }
  });
});
