// @vitest-environment node
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { resolveCircuitBiome } from '../biomeCatalog';
import {
  bakeSectorCameraRigs,
  buildRigSampleTargets,
  buildSectorCameraRigs,
  checkRigSightlineOcclusion,
  collectOccluderMeshes,
  collectSightlineExclusionCorridors,
  isBoxInsideSightlineCorridor,
  isPointInsideSightlineCorridor,
  recheckRigSightlineAtCut,
  resolveClearCameraRig,
  SIGHTLINE_CORRIDOR_MIN_RADIUS_M,
} from '../cameraSightlines';
import { buildStadiumDecor } from '../stadiumDecor';
import { STADIUM_THEMES } from '../stadiumThemes';
import { buildTrackTerrain } from '../terrainBuilder';
import { samplePointAtT, sampleTrackBlueprint } from '../trackSpline';
import { ALL_TRACKS, getTrackForRound } from '../tracks';

describe('Sprint 27 — 2-Layer Camera Sightlines, Exclusion Corridors & 3D Raycast Auto-Reposition', () => {
  it('1. builds 6-10 diverse F1/MotoGP sector rigs and Layer 1 exclusion corridors (>= 3.5m radius)', () => {
    const figure8Track = ALL_TRACKS.find((t) => t.archetype === 'figure_8_overpass') ?? getTrackForRound(1);
    const tracksToCheck = [
      getTrackForRound(1),
      getTrackForRound(8),
      getTrackForRound(29),
      figure8Track,
    ];

    for (const track of tracksToCheck) {
      const sampled = sampleTrackBlueprint(track);
      const rigs = buildSectorCameraRigs(track, sampled);
      expect(rigs.length).toBeGreaterThanOrEqual(6);
      expect(rigs.length).toBeLessThanOrEqual(10);

      const archetypes = new Set(rigs.map((r) => r.archetype));
      expect(archetypes.size).toBeGreaterThanOrEqual(3);

      const corridors = collectSightlineExclusionCorridors(track, sampled, rigs);
      expect(corridors.length).toBeGreaterThanOrEqual(rigs.length);

      for (const c of corridors) {
        expect(c.radius).toBeGreaterThanOrEqual(SIGHTLINE_CORRIDOR_MIN_RADIUS_M);
        expect(c.targets).toHaveLength(3);
      }

      // Layer 1 rejects a tall tree/prop placed directly on a rig's mid-ray corridor
      const rig0 = rigs[0]!;
      const midRayX = (rig0.position[0] + rig0.midTarget[0]) * 0.5;
      const midRayY = (rig0.position[1] + rig0.midTarget[1]) * 0.5;
      const midRayZ = (rig0.position[2] + rig0.midTarget[2]) * 0.5;
      expect(
        isPointInsideSightlineCorridor(midRayX, midRayZ, midRayY - 3, 6.0, 1.5, corridors),
      ).toBe(true);

      // Layer 1 rejects a grandstand AABB overlapping the corridor
      const blockingBox = new THREE.Box3(
        new THREE.Vector3(midRayX - 2, midRayY - 4, midRayZ - 2),
        new THREE.Vector3(midRayX + 2, midRayY + 4, midRayZ + 2),
      );
      expect(isBoxInsideSightlineCorridor(blockingBox, midRayY + 4, corridors)).toBe(true);

      // Far away outside stadium bounds is allowed
      expect(
        isPointInsideSightlineCorridor(
          sampled.bounds.max[0] + 90,
          sampled.bounds.max[2] + 90,
          0,
          8.0,
          2.0,
          corridors,
        ),
      ).toBe(false);
    }
  });

  it('2. Layer 1 scenery/terrain generation leaves all sector camera corridors clear of terrain & prop obstructions', () => {
    const sampleRounds = [1, 7, 8, 9, 29, 70] as const;
    for (const round of sampleRounds) {
      const track = getTrackForRound(round);
      const sampled = sampleTrackBlueprint(track);
      const circuitBiome = resolveCircuitBiome(track);
      const theme = STADIUM_THEMES[track.stadiumTheme];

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

      const occluders = collectOccluderMeshes([terrain.group, decor.group]);
      for (const rig of rigs) {
        const targets = buildRigSampleTargets(rig, sampled);
        const result = checkRigSightlineOcclusion(rig.position, targets, occluders);
        expect(
          result.clear,
          `Track ${track.id} rig ${rig.id} blocked by ${result.firstBlockerName}`,
        ).toBe(true);
      }

      decor.dispose();
      terrain.dispose();
    }
  });

  it('3. Layer 2 THREE.Raycaster detects blocking Mesh & InstancedMesh and auto-repositions to a 100% clear candidate', () => {
    const track = getTrackForRound(1);
    const sampled = sampleTrackBlueprint(track);
    const rigs = buildSectorCameraRigs(track, sampled);
    const rig = rigs[2]!;
    const targets = buildRigSampleTargets(rig, sampled);

    // Place a tall blocking pillar directly along the ray from rig.position -> rig.midTarget
    const blockX = rig.position[0] + (rig.midTarget[0] - rig.position[0]) * 0.42;
    const blockY = rig.position[1] + (rig.midTarget[1] - rig.position[1]) * 0.42;
    const blockZ = rig.position[2] + (rig.midTarget[2] - rig.position[2]) * 0.42;

    const blockerGeo = new THREE.BoxGeometry(2.4, 10, 2.4);
    const blockerMat = new THREE.MeshStandardMaterial({ color: '#334155' });
    const blockerMesh = new THREE.Mesh(blockerGeo, blockerMat);
    blockerMesh.name = 'test-scenery-pillar';
    blockerMesh.position.set(blockX, blockY, blockZ);

    // Also test InstancedMesh occlusion detection
    const instGeo = new THREE.CylinderGeometry(1.2, 1.2, 8, 6);
    const instMesh = new THREE.InstancedMesh(instGeo, blockerMat, 1);
    instMesh.name = 'test-instanced-tree';
    instMesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(blockX, blockY, blockZ));
    instMesh.instanceMatrix.needsUpdate = true;

    const root = new THREE.Group();
    root.add(blockerMesh, instMesh);
    const occluders = collectOccluderMeshes([root]);

    const initialCheck = checkRigSightlineOcclusion(rig.position, targets, occluders);
    expect(initialCheck.clear).toBe(false);
    expect(initialCheck.blockedRays).toBeGreaterThanOrEqual(1);
    expect(initialCheck.firstBlockerName).toBe('test-scenery-pillar');

    // Auto-reposition selects a 100% clear alternate candidate (e.g. opposite side / tangent shift / elevated)
    const resolved = resolveClearCameraRig(rig, sampled, occluders);
    expect(resolved.sightlineClear).toBe(true);
    expect(resolved.occludedRays).toBe(0);
    expect(resolved.isFallbackCrane).toBe(false);
    expect(resolved.position).not.toEqual(rig.position);

    const verifyAfter = checkRigSightlineOcclusion(resolved.position, targets, occluders);
    expect(verifyAfter.clear).toBe(true);
    expect(verifyAfter.blockedRays).toBe(0);

    // Cut-time lightweight recheck catches a newly spawned occluder directly in front of the resolved camera
    const cutBlocker = new THREE.Mesh(blockerGeo, blockerMat);
    cutBlocker.name = 'dynamic-cut-blocker';
    cutBlocker.position.set(
      (resolved.position[0] + resolved.midTarget[0]) * 0.5,
      (resolved.position[1] + resolved.midTarget[1]) * 0.5,
      (resolved.position[2] + resolved.midTarget[2]) * 0.5,
    );
    root.add(cutBlocker);
    const updatedOccluders = collectOccluderMeshes([root]);
    const cutCheck = recheckRigSightlineAtCut(resolved, resolved.midTarget, updatedOccluders);
    expect(cutCheck.clear).toBe(false);
    expect(cutCheck.firstBlockerName).toBe('dynamic-cut-blocker');

    blockerGeo.dispose();
    instGeo.dispose();
    blockerMat.dispose();
  });

  it('4. Layer 2 automatically falls back to HIGH_CRANE when every ground-level candidate is blocked', () => {
    const track = getTrackForRound(10);
    const sampled = sampleTrackBlueprint(track);
    const rigs = buildSectorCameraRigs(track, sampled);
    const rig = rigs[1]!;
    const midSample = samplePointAtT(sampled, rig.midT);

    // Surround all ground-level lateral/tangent/lifted (+5m) sightlines with a canyon wall around the sector, open overhead for HIGH_CRANE
    const wallMat = new THREE.MeshBasicMaterial({ color: '#111827' });
    const wallGeo = new THREE.CylinderGeometry(4.2, 4.2, 6.8, 16, 1, true);
    wallMat.side = THREE.DoubleSide;
    const shroud = new THREE.Mesh(wallGeo, wallMat);
    shroud.name = 'canyon-enclosure-wall';
    shroud.position.set(midSample.position[0], midSample.position[1] + 3.0, midSample.position[2]);

    const root = new THREE.Group();
    root.add(shroud);
    const occluders = collectOccluderMeshes([root]);

    const baked = bakeSectorCameraRigs([rig], sampled, occluders);
    const fallback = baked[0]!;

    expect(fallback.archetype).toBe('HIGH_CRANE');
    expect(fallback.isFallbackCrane).toBe(true);
    expect(fallback.role).toBe('tv_overview');
    expect(fallback.position[1]).toBeGreaterThan(rig.position[1] + 6);
    expect(fallback.sightlineClear).toBe(true);
    expect(fallback.occludedRays).toBe(0);

    wallGeo.dispose();
    wallMat.dispose();
  });
});
