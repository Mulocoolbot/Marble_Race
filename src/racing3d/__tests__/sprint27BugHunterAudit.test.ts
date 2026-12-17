// @vitest-environment node
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveCircuitBiome } from '../biomeCatalog';
import { createCameraManager } from '../cameraManager';
import {
  bakeSectorCameraRigs,
  buildSectorCameraRigs,
  collectOccluderMeshes,
  collectSightlineExclusionCorridors,
  computeNearestWallLipY,
  computeQualifyingLaunchCamPose,
  computeSideOnFinishCamPose,
  computeTrackWallLipY,
  isBoxInsideSightlineCorridor,
  isPointInsideSightlineCorridor,
  MIN_CAMERA_ABOVE_WALL_LIP_M,
  recheckRigSightlineAtCut,
  resolveClearCameraRig,
  SIGHTLINE_CORRIDOR_MIN_RADIUS_M,
} from '../cameraSightlines';
import { RACE_PACING_TUNING } from '../physicsTuning';
import { buildStadiumDecor } from '../stadiumDecor';
import { buildStadiumBackdrop, STADIUM_THEMES } from '../stadiumThemes';
import { buildTrackTerrain } from '../terrainBuilder';
import { buildTrackVisuals } from '../trackBuilder';
import { samplePointAtT, sampleTrackBlueprint } from '../trackSpline';
import { ALL_TRACKS, getTrackForRound } from '../tracks';

describe('Sprint 27 — Debugging & Bug-Hunter Audit (InstancedMesh Raycast Perf, >=1.8m Wall-Lip Clearance, FINISH_CAM & LAUNCH_CAM Corridors)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. pre-bakes InstancedMesh bounds once at init and runs 50 cut-time raycast rechecks with 0 updateMatrixWorld calls and < 5ms/cut', () => {
    const track = getTrackForRound(8); // dense forest_rainforest with hundreds of InstancedMesh trees & rocks
    const sampled = sampleTrackBlueprint(track);
    const theme = STADIUM_THEMES[track.stadiumTheme];
    const circuitBiome = resolveCircuitBiome(track);

    const rigs = buildSectorCameraRigs(track, sampled);
    const corridors = collectSightlineExclusionCorridors(track, sampled, rigs);
    const terrain = buildTrackTerrain(sampled, track, circuitBiome, {
      sightlineCorridors: corridors,
    });
    const decor = buildStadiumDecor(theme, sampled, track, {
      terrainHeightAt: terrain.getHeightAt,
      waterLevelY: terrain.waterLevelY,
      sightlineCorridors: corridors,
    });
    const visuals = buildTrackVisuals(track, sampled, theme);

    try {
      const occluders = collectOccluderMeshes([terrain.group, decor.group, visuals.group]);
      const instancedOccluders = occluders.filter(
        (o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh,
      );
      expect(instancedOccluders.length).toBeGreaterThanOrEqual(4);
      for (const im of instancedOccluders) {
        expect(im.boundingSphere).not.toBeNull();
        expect(im.boundingBox).not.toBeNull();
      }

      const updateMatrixSpy = vi.spyOn(THREE.Object3D.prototype, 'updateMatrixWorld');
      const baked = bakeSectorCameraRigs(rigs, sampled, occluders);
      expect(baked.every((r) => r.sightlineClear === true)).toBe(true);

      // Warmup single cut check, then time 50 consecutive cut-time rechecks
      recheckRigSightlineAtCut(baked[0]!, baked[0]!.midTarget, occluders);
      const t0 = performance.now();
      for (let i = 0; i < 50; i += 1) {
        const rig = baked[i % baked.length]!;
        const check = recheckRigSightlineAtCut(rig, rig.midTarget, occluders);
        expect(check.clear).toBe(true);
      }
      const elapsedMs = performance.now() - t0;
      const avgMsPerCut = elapsedMs / 50;

      // Zero per-frame/per-cut matrixWorld traversals and ultra-fast (< 5ms/cut)
      expect(updateMatrixSpy).not.toHaveBeenCalled();
      expect(avgMsPerCut).toBeLessThan(5.0);
    } finally {
      visuals.dispose();
      decor.dispose();
      terrain.dispose();
    }
  });

  it('2. guarantees every sector camera rig, repositioned candidate, and FINISH_CAM sits >= +1.8m above the nearest track wall lip across all 70 tracks', () => {
    const violations: Array<{ track: string; rig: string; clearanceM: number }> = [];

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const rigs = buildSectorCameraRigs(track, sampled);

      for (const rig of rigs) {
        const peakSectorY = Math.max(
          rig.entryTarget[1],
          rig.midTarget[1],
          rig.exitTarget[1],
        );
        const wallLipY = computeNearestWallLipY(
          rig.position[0],
          rig.position[2],
          sampled,
          rig.entryT,
          rig.exitT,
          peakSectorY,
        );
        const clearanceM = rig.position[1] - wallLipY;
        if (clearanceM < MIN_CAMERA_ABOVE_WALL_LIP_M - 1e-3) {
          violations.push({
            track: track.id,
            rig: rig.id,
            clearanceM: Number(clearanceM.toFixed(3)),
          });
        }
      }

      const finishPose = computeSideOnFinishCamPose(sampled);
      const finishSample = samplePointAtT(sampled, RACE_PACING_TUNING.downhillFinishGateT);
      const finishWallLipY = computeTrackWallLipY(finishSample, 1);
      const finishClearance = finishPose.from[1] - finishWallLipY;
      if (finishClearance < MIN_CAMERA_ABOVE_WALL_LIP_M - 1e-3) {
        violations.push({
          track: track.id,
          rig: `${track.id}-finish-cam`,
          clearanceM: Number(finishClearance.toFixed(3)),
        });
      }
    }

    expect(violations).toEqual([]);

    // Also verify forced Layer 2 auto-reposition preserves >= +1.8m wall-lip clearance
    const bankedTrack = getTrackForRound(10);
    const sampled10 = sampleTrackBlueprint(bankedTrack);
    const rigs10 = buildSectorCameraRigs(bankedTrack, sampled10);
    const rig = rigs10[2]!;
    const blockerGeo = new THREE.BoxGeometry(2.5, 8, 2.5);
    const blockerMat = new THREE.MeshBasicMaterial();
    const blocker = new THREE.Mesh(blockerGeo, blockerMat);
    blocker.position.set(
      (rig.position[0] + rig.midTarget[0]) * 0.5,
      (rig.position[1] + rig.midTarget[1]) * 0.5,
      (rig.position[2] + rig.midTarget[2]) * 0.5,
    );
    const occluders = collectOccluderMeshes([blocker]);
    const repositioned = resolveClearCameraRig(rig, sampled10, occluders);
    const peakY = Math.max(rig.entryTarget[1], rig.midTarget[1], rig.exitTarget[1]);
    const repoLipY = computeNearestWallLipY(
      repositioned.position[0],
      repositioned.position[2],
      sampled10,
      rig.entryT,
      rig.exitT,
      peakY,
    );
    expect(repositioned.sightlineClear).toBe(true);
    expect(repositioned.position[1] - repoLipY).toBeGreaterThanOrEqual(
      MIN_CAMERA_ABOVE_WALL_LIP_M - 1e-3,
    );
    blockerGeo.dispose();
    blockerMat.dispose();
  });

  it('3. includes FINISH_CAM (VAR) and LAUNCH_CAM (Qualifying PiP) in Sightline Exclusion Corridors and verifies 100% clear baked sightlines across all biomes', () => {
    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const corridors = collectSightlineExclusionCorridors(track, sampled);

      const finishCorridor = corridors.find((c) => c.id === `${track.id}-downhill-finish-cam`);
      const launchCorridor = corridors.find((c) => c.id === `${track.id}-qualifying-launch-cam`);
      expect(finishCorridor, `Missing FINISH_CAM corridor on ${track.id}`).toBeDefined();
      expect(launchCorridor, `Missing LAUNCH_CAM corridor on ${track.id}`).toBeDefined();
      expect(finishCorridor!.radius).toBeGreaterThanOrEqual(SIGHTLINE_CORRIDOR_MIN_RADIUS_M);
      expect(launchCorridor!.radius).toBeGreaterThanOrEqual(SIGHTLINE_CORRIDOR_MIN_RADIUS_M);
      expect(finishCorridor!.targets).toHaveLength(3);
      expect(launchCorridor!.targets).toHaveLength(3);

      // Both FINISH_CAM and LAUNCH_CAM corridors reject blocking trees & grandstands
      const fMidX = (finishCorridor!.origin[0] + finishCorridor!.targets[1][0]) * 0.5;
      const fMidY = (finishCorridor!.origin[1] + finishCorridor!.targets[1][1]) * 0.5;
      const fMidZ = (finishCorridor!.origin[2] + finishCorridor!.targets[1][2]) * 0.5;
      expect(isPointInsideSightlineCorridor(fMidX, fMidZ, fMidY - 2, 5.0, 1.2, corridors)).toBe(true);

      const lPose = computeQualifyingLaunchCamPose(sampled);
      const lMidX = (lPose.from[0] + lPose.midTarget[0]) * 0.5;
      const lMidY = (lPose.from[1] + lPose.midTarget[1]) * 0.5;
      const lMidZ = (lPose.from[2] + lPose.midTarget[2]) * 0.5;
      expect(isPointInsideSightlineCorridor(lMidX, lMidZ, lMidY - 2, 5.0, 1.2, corridors)).toBe(true);
      const lBox = new THREE.Box3(
        new THREE.Vector3(lMidX - 1.5, lMidY - 2, lMidZ - 1.5),
        new THREE.Vector3(lMidX + 1.5, lMidY + 3, lMidZ + 1.5),
      );
      expect(isBoxInsideSightlineCorridor(lBox, lMidY + 3, corridors)).toBe(true);
    }

    // Representative 6 biomes + Figure-8 overpass full-scene CameraManager.bakeSightlines verification
    const figure8Round = ALL_TRACKS.find((t) => t.archetype === 'figure_8_overpass')!.globalRound;
    const sampleRounds = [1, 7, 8, 9, 29, 70, figure8Round] as const;

    for (const round of sampleRounds) {
      const track = getTrackForRound(round);
      const sampled = sampleTrackBlueprint(track);
      const theme = STADIUM_THEMES[track.stadiumTheme];
      const circuitBiome = resolveCircuitBiome(track);
      const rigs = buildSectorCameraRigs(track, sampled);
      const corridors = collectSightlineExclusionCorridors(track, sampled, rigs);

      const camMgr = createCameraManager({
        blueprint: track,
        sampled,
        width: 1280,
        height: 720,
        enableAutoDirector: true,
        sectorRigs: rigs,
      });

      const terrain = buildTrackTerrain(sampled, track, circuitBiome, {
        sightlineCorridors: corridors,
      });
      const backdrop = buildStadiumBackdrop(theme, sampled.bounds, {
        includeFlatGround: false,
        includePerimeterStands: false,
        terrainHeightAt: terrain.getHeightAt,
      });
      const decor = buildStadiumDecor(theme, sampled, track, {
        terrainHeightAt: terrain.getHeightAt,
        waterLevelY: terrain.waterLevelY,
        sightlineCorridors: corridors,
      });
      const visuals = buildTrackVisuals(track, sampled, theme);

      try {
        camMgr.bakeSightlines?.([terrain.group, decor.group, backdrop.group, visuals.group]);
        const summary = camMgr.getBakedSightlineSummary?.();
        expect(summary).toBeDefined();
        expect(summary!.totalRigs).toBeGreaterThanOrEqual(6);
        expect(summary!.clearRigs).toBe(summary!.totalRigs);
        expect(summary!.finishCamClear).toBe(true);
        expect(summary!.launchCamClear, `Track ${track.id} launchCam blocked by ${summary!.launchCamBlocker}`).toBe(true);
      } finally {
        visuals.dispose();
        decor.dispose();
        backdrop.dispose();
        terrain.dispose();
      }
    }
  }, 30_000);
});
