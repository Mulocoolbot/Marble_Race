// @vitest-environment node
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { simulateMockRace } from '../../engine/mockRaceSimulator';
import { createInitialSeason, recordRaceResult } from '../../engine/seasonManager';
import { TrackIdSchema } from '../../types/schemas';
import { MARBLE_PATTERNS, type RaceRecord } from '../../types/tournament';
import { createMarbleMesh } from '../marbleFactory';
import { buildStadiumBackdrop, STADIUM_THEMES } from '../stadiumThemes';
import {
  buildTrackPhysics,
  buildTrackVisuals,
  createMarbleRigidBody,
  createPhysicsWorld,
  detectSharpCornerEntryWedges,
} from '../trackBuilder';
import { createLapProgressTracker, sampleTrackBlueprint } from '../trackSpline';
import {
  ALL_TRACKS,
  getTrackForRound,
  getTrackGeometryFingerprint,
} from '../tracks';
import {
  PHYSICS_DT,
  type StadiumThemeId,
  type Vec3Tuple,
} from '../trackTypes';

describe('Sprint 6 — 3D Physics Core & 70 Unique Modular Tracks', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('registers exactly 70 unique tracks mapped 1-to-1 to the 70-race season schedule', () => {
    expect(ALL_TRACKS).toHaveLength(70);

    const ids = new Set<string>();
    const names = new Set<string>();
    const fingerprints = new Set<string>();
    const themes = new Set<StadiumThemeId>();

    for (const track of ALL_TRACKS) {
      expect(() => TrackIdSchema.parse(track.id)).not.toThrow();
      expect(ids.has(track.id)).toBe(false);
      expect(names.has(track.name)).toBe(false);

      const fp = getTrackGeometryFingerprint(track);
      expect(fingerprints.has(fp)).toBe(false);

      ids.add(track.id);
      names.add(track.name);
      fingerprints.add(fp);
      themes.add(track.stadiumTheme);
    }

    expect(ids.size).toBe(70);
    expect(names.size).toBe(70);
    expect(fingerprints.size).toBe(70);
    expect(themes.size).toBe(6);

    // Verify 1-to-1 alignment with seasonManager 70-race generation
    const draw = generateRegionalGroupDraw(
      COUNTRIES,
      createSeededRng('sprint6-track-verify'),
      {
        seed: 'sprint6-track-verify',
        drawnAt: '2026-12-02T12:00:00.000Z',
      },
    );
    let season = createInitialSeason(draw, { seasonId: 'season-track-verify' });

    const allSeasonRaces: RaceRecord[] = [];
    while (season.status === 'in_progress') {
      const nextRace = season.races.find(
        (r) => r.status === 'scheduled' && r.stage === season.currentStage,
      );
      if (!nextRace) break;

      const result = simulateMockRace(nextRace.participantCodes, 3, {
        seed: `s6-${nextRace.id}`,
      });
      season = recordRaceResult(season, nextRace.id, result, {
        completedAt: '2026-12-02T12:30:00.000Z',
      });
      allSeasonRaces.push(
        season.races.find((r) => r.id === nextRace.id)!,
      );
    }

    expect(season.status).toBe('completed');
    expect(allSeasonRaces).toHaveLength(70);

    for (const race of allSeasonRaces) {
      const track = getTrackForRound(race.globalRound);
      expect(track.globalRound).toBe(race.globalRound);
      expect(track.stage).toBe(race.stage);
      expect(track.stageRound).toBe(race.stageRound);
      if (race.regionId) {
        expect(track.regionId).toBe(race.regionId);
      } else {
        expect(track.regionId).toBeUndefined();
      }
    }
  });

  it('builds Three.js visuals across all 6 stadium themes and all 4 marble patterns cleanly', () => {
    const sampleRounds = [1, 4, 7, 10, 54, 70];
    for (const round of sampleRounds) {
      const track = getTrackForRound(round);
      const sampled = sampleTrackBlueprint(track);
      const theme = STADIUM_THEMES[track.stadiumTheme];
      const stadium = buildStadiumBackdrop(theme, sampled.bounds);
      const visuals = buildTrackVisuals(track, sampled, theme);

      let meshCount = 0;
      visuals.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount += 1;
          const posAttr = obj.geometry.getAttribute('position');
          if (posAttr) {
            for (let i = 0; i < posAttr.count; i += 1) {
              expect(Number.isFinite(posAttr.getX(i))).toBe(true);
              expect(Number.isFinite(posAttr.getY(i))).toBe(true);
              expect(Number.isFinite(posAttr.getZ(i))).toBe(true);
            }
          }
        }
      });

      expect(meshCount).toBeGreaterThan(5);
      expect(stadium.group.children.length).toBeGreaterThan(4);
      visuals.dispose();
      stadium.dispose();
    }

    for (const pattern of MARBLE_PATTERNS) {
      const built = createMarbleMesh({
        code: 'TST',
        flagColors: ['#DC2626', '#FFFFFF', '#09090B'],
        marblePattern: pattern,
      });
      expect(built.mesh.geometry).toBeInstanceOf(THREE.SphereGeometry);
      built.dispose();
    }
  });

  it('detects sharp corners across the 70 tracks and places racing-line entry wedges leaving >= 2.1m clear lane width', () => {
    let totalWedges = 0;
    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const wedges = detectSharpCornerEntryWedges(sampled, track.obstacles);
      totalWedges += wedges.length;
      for (const w of wedges) {
        expect(w.innerSideSign).toBe(w.turnDirection === 'left' ? 1 : -1);
        expect(w.remainingWidthM).toBeGreaterThanOrEqual(2.4);
        expect(w.maxProtrusionM).toBeGreaterThanOrEqual(0.45);
        expect(w.maxProtrusionM).toBeLessThanOrEqual(0.68);
      }
    }
    expect(totalWedges).toBeGreaterThan(20);

    const hairpinTrack = ALL_TRACKS.find((t) => t.archetype === 'double_hairpin_backstraight')!;
    const sampled = sampleTrackBlueprint(hairpinTrack);
    const visuals = buildTrackVisuals(hairpinTrack, sampled, STADIUM_THEMES[hairpinTrack.stadiumTheme]);
    const wedgeGroup = visuals.group.getObjectByName('corner-entry-wedges');
    expect(wedgeGroup).toBeTruthy();
    expect(wedgeGroup!.children.length).toBeGreaterThan(0);
    visuals.dispose();
  });

  it(
    'verifies all 70 tracks in headless Rapier3D physics: no geometry gaps, conveyor lift reaches top, zero permanent stalls',
    () => {
      const failures: Array<{
        readonly globalRound: number;
        readonly id: string;
        readonly reason: string;
        readonly reachedConveyor: boolean;
        readonly maxConveyorY: number;
        readonly lap: number;
        readonly nextCp: number;
        readonly finalPos: Vec3Tuple;
      }> = [];

      for (const track of ALL_TRACKS) {
        const sampled = sampleTrackBlueprint(track);
        const world = createPhysicsWorld(RAPIER);
        const physics = buildTrackPhysics(RAPIER, world, track, sampled);
        const tracker = createLapProgressTracker(sampled);

        const spawn = sampled.startSpawnPoints[0]!;
        const marble = createMarbleRigidBody(RAPIER, world, spawn);

        let reachedConveyor = false;
        let minConveyorY = Number.POSITIVE_INFINITY;
        let maxConveyorY = Number.NEGATIVE_INFINITY;
        let wentOob = false;
        let stuckTicks = 0;
        let completedLap = false;

        const maxSteps = 5400; // 90 simulated seconds for full lap + conveyor lift
        for (let step = 0; step < maxSteps; step += 1) {
          physics.step(PHYSICS_DT, [marble]);
          world.step();

          const t = marble.translation();
          const v = marble.linvel();
          const pos: Vec3Tuple = [t.x, t.y, t.z];
          const speed = Math.hypot(v.x, v.y, v.z);

          if (physics.isOutOfBounds(pos)) {
            wentOob = true;
            break;
          }

          if (physics.isMarbleOnConveyor(pos)) {
            reachedConveyor = true;
            minConveyorY = Math.min(minConveyorY, t.y);
            maxConveyorY = Math.max(maxConveyorY, t.y);
          }

          if (speed < 0.08 && step > 30) {
            stuckTicks += 1;
            if (stuckTicks > 240) {
              break;
            }
          } else {
            stuckTicks = 0;
          }

          const lapState = tracker.update(pos);
          if (lapState.lap >= 2) {
            completedLap = true;
            break;
          }
        }

        const endT = marble.translation();
        const lapState = tracker.getState();
        const climbGain =
          Number.isFinite(minConveyorY) && Number.isFinite(maxConveyorY)
            ? maxConveyorY - minConveyorY
            : 0;

        const expectedMinClimb = sampled.verticalDrop * 0.65;

        if (
          wentOob ||
          stuckTicks > 240 ||
          !reachedConveyor ||
          climbGain < expectedMinClimb ||
          !completedLap
        ) {
          const reason = wentOob
            ? 'out_of_bounds'
            : stuckTicks > 240
              ? 'stuck_timeout'
              : !reachedConveyor
                ? 'did_not_reach_conveyor'
                : climbGain < expectedMinClimb
                  ? `insufficient_conveyor_climb (${climbGain.toFixed(1)}m < ${expectedMinClimb.toFixed(1)}m)`
                  : 'did_not_complete_lap';

          failures.push({
            globalRound: track.globalRound,
            id: track.id,
            reason,
            reachedConveyor,
            maxConveyorY: Number.isFinite(maxConveyorY) ? Number(maxConveyorY.toFixed(2)) : -1,
            lap: lapState.lap,
            nextCp: lapState.nextCheckpointIndex,
            finalPos: [
              Number(endT.x.toFixed(2)),
              Number(endT.y.toFixed(2)),
              Number(endT.z.toFixed(2)),
            ],
          });
        }

        world.free();
      }

      if (failures.length > 0) {
        console.error('Failed tracks:', JSON.stringify(failures, null, 2));
      }
      expect(failures).toEqual([]);
    },
    180_000,
  );
});
