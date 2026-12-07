// @vitest-environment jsdom
import RAPIER from '@dimforge/rapier3d-compat';
import { cleanup, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarbleSwatch } from '../../components/MarbleSwatch';
import { SlotCard } from '../../components/SlotCard';
import { COUNTRIES, COUNTRY_BY_CODE } from '../../data/countries';
import { getOfficialFlagUrl } from '../../data/flagAssets';
import type { SaveSlotSummary } from '../../types/saveSlot';
import {
  clearMarbleTextureCacheForTest,
  createEmergencyMarbleMesh,
  createMarbleMesh,
  createMarbleTextureCanvas,
  EMERGENCY_MARBLE_COLORS,
  getMarbleTextureCacheStats,
} from '../marbleFactory';
import { advanceMarbleRollQuaternion } from '../marbleRolling';
import { buildPodiumStageGroup } from '../podiumScene';
import { buildStadiumDecor } from '../stadiumDecor';
import { buildStadiumBackdrop, STADIUM_THEMES } from '../stadiumThemes';
import {
  buildTrackPhysics,
  createMarbleRigidBody,
  createPhysicsWorld,
  LOW_RISK_GUARDRAIL_HEIGHT,
  MARBLE_DIAMETER,
  STANDARD_GUARDRAIL_HEIGHT,
} from '../trackBuilder';
import { sampleTrackBlueprint } from '../trackSpline';
import { ALL_TRACKS, getTrackForRound } from '../tracks';
import { MARBLE_RADIUS, PHYSICS_DT, type TrackArchetypeId } from '../trackTypes';

describe('Sprint 18 — Official Flags, Winding 70 Tracks, Marble-Height Walls, True Rolling & Living Stadiums', () => {
  afterEach(() => {
    cleanup();
    clearMarbleTextureCacheForTest();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('1. renders official SVG flags on MarbleSwatch and removes country text ID from 3D marble textures', () => {
    for (const country of COUNTRIES) {
      expect(getOfficialFlagUrl(country.iso2)).toBeTruthy();
    }

    const fillTextSpy = vi.fn();
    const drawImageSpy = vi.fn();
    const mockCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      drawImage: drawImageSpy,
      fillText: fillTextSpy,
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((id: string) => (id === '2d' ? mockCtx : null)) as unknown as HTMLCanvasElement['getContext'],
    );

    const canvas = createMarbleTextureCanvas(COUNTRY_BY_CODE.IDN!);
    expect(canvas).not.toBeNull();
    expect(fillTextSpy).not.toHaveBeenCalled();

    const built = createMarbleMesh(COUNTRY_BY_CODE.JPN!);
    expect(built.mesh.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    built.dispose();

    const emr = createEmergencyMarbleMesh();
    expect(emr.mesh.name).toBe('marble-emergency');
    expect(EMERGENCY_MARBLE_COLORS).toEqual(['#09090B', '#FFFFFF']);
    expect(fillTextSpy).not.toHaveBeenCalled();
    emr.dispose();

    const podiumStage = buildPodiumStageGroup([
      {
        rank: 1,
        countryCode: 'IDN',
        iso2: 'id',
        countryName: 'Indonesia',
        flagColors: ['#FF0000', '#FFFFFF'],
        marblePattern: 'split',
        points: 200,
      },
    ]);
    // Only rank plaques (#1, IDN) may use fillText; marble textures must never call fillText
    const marbleTextCalls = fillTextSpy.mock.calls.filter(
      ([txt]) => txt !== '#1' && txt !== '#2' && txt !== '#3' && txt !== 'P2' && txt !== 'P3' && txt !== 'IDN',
    );
    expect(marbleTextCalls).toEqual([]);
    podiumStage.dispose();

    render(
      <MarbleSwatch
        colors={COUNTRY_BY_CODE.BRA!.flagColors}
        label="Brazil"
        code="BRA"
        iso2="br"
        pattern="tri"
        size={40}
      />,
    );
    const svg = screen.getByRole('img', { name: 'Brazil marble' });
    const imgEl = svg.querySelector('image');
    expect(imgEl).not.toBeNull();
    expect(imgEl?.getAttribute('href')).toBe(getOfficialFlagUrl('br'));
    expect(svg.querySelector('text')).toBeNull();
  });

  it('2. distributes all 70 tracks across all 8 winding archetypes with Figure-8 overpass clearance & SlotCard preview', () => {
    const expectedArchetypes: readonly TrackArchetypeId[] = [
      'figure_8_overpass',
      'snake_switchbacks',
      'double_hairpin_backstraight',
      'street_chicanes_90',
      'split_twin_canyon',
      'staircase_sweeper',
      'pinball_chicane_arena',
      'asymmetric_gp',
    ];
    const counts = new Map<TrackArchetypeId, number>();

    for (const track of ALL_TRACKS) {
      counts.set(track.archetype, (counts.get(track.archetype) ?? 0) + 1);

      // Verify marble-height walls (~1.05x standard, ~0.6x low-risk)
      for (const cp of track.controlPoints) {
        expect(cp.guardrailLeftHeight).toBeLessThanOrEqual(STANDARD_GUARDRAIL_HEIGHT + 0.001);
        expect(cp.guardrailRightHeight).toBeLessThanOrEqual(STANDARD_GUARDRAIL_HEIGHT + 0.001);
        expect(
          cp.guardrailLeftHeight === STANDARD_GUARDRAIL_HEIGHT ||
            cp.guardrailLeftHeight === LOW_RISK_GUARDRAIL_HEIGHT,
        ).toBe(true);
        expect(
          cp.guardrailRightHeight === STANDARD_GUARDRAIL_HEIGHT ||
            cp.guardrailRightHeight === LOW_RISK_GUARDRAIL_HEIGHT,
        ).toBe(true);
      }
    }

    expect(STANDARD_GUARDRAIL_HEIGHT).toBeCloseTo(MARBLE_DIAMETER * 1.05, 3);
    expect(LOW_RISK_GUARDRAIL_HEIGHT).toBeCloseTo(MARBLE_DIAMETER * 0.6, 3);

    for (const arch of expectedArchetypes) {
      expect(counts.get(arch) ?? 0).toBeGreaterThanOrEqual(7);
    }

    // Verify Figure-8 Overpass has genuine vertical separation at crossing
    const fig8 = ALL_TRACKS.find((t) => t.archetype === 'figure_8_overpass')!;
    const upperCross = fig8.controlPoints[2]!;
    const lowerCross = fig8.controlPoints[8]!;
    expect(upperCross.position[1] - lowerCross.position[1]).toBeGreaterThanOrEqual(7.0);

    // Verify SlotCard renders updated winding circuit thumbnail SVG
    const slot: SaveSlotSummary = {
      slotId: 'slot_1',
      slotNumber: 1,
      status: 'occupied',
      metadata: {
        slotId: 'slot_1',
        slotNumber: 1,
        seasonId: 'season-1',
        seasonName: 'Winding GP 2026',
        currentStage: 'group_stage',
        completedRaces: 7,
        totalRaces: 70,
        champion: null,
        schemaVersion: 1,
        updatedAt: '2026-12-03T12:00:00.000Z',
      },
    };
    render(
      <SlotCard
        slot={slot}
        isActive={true}
        isBusy={false}
        busyAction={null}
        isAnySlotBusy={false}
        onNewChampionship={vi.fn()}
        onLoadSlot={vi.fn()}
        onDeleteSlot={vi.fn()}
      />,
    );
    const previewTrack = getTrackForRound(8);
    expect(screen.getByRole('img', { name: `${previewTrack.name} circuit preview` })).toBeInTheDocument();
  });

  it('3. computes true velocity-aligned marble rolling rotation along trackUp x velocityDir', () => {
    const q = new THREE.Quaternion();
    const speed = 11.0;
    const dt = 0.05;
    advanceMarbleRollQuaternion(q, [0, 0, speed], [0, 1, 0], dt, MARBLE_RADIUS);

    // Moving +Z with up +Y -> rollAxis = (0,1,0) x (0,0,1) = (+1,0,0)
    // Angle = (11 * 0.05) / 0.22 = 2.5 rad around +X
    const expectedAngle = (speed * dt) / MARBLE_RADIUS;
    const expectedQuat = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      expectedAngle,
    );
    expect(Math.abs(q.dot(expectedQuat))).toBeCloseTo(1.0, 5);

    // Moving +X with up +Y -> rollAxis = (0,1,0) x (1,0,0) = (0,0,-1)
    const q2 = new THREE.Quaternion();
    advanceMarbleRollQuaternion(q2, [speed, 0, 0], [0, 1, 0], dt, MARBLE_RADIUS);
    const expectedQuat2 = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, -1),
      expectedAngle,
    );
    expect(Math.abs(q2.dot(expectedQuat2))).toBeCloseTo(1.0, 5);
  });

  it('4. builds living 3D stadium decor (spectator InstancedMesh, pitstop, start lights, timing tower & regional landmarks) across all 6 themes and disposes cleanly', () => {
    const geoDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    const instancedDisposeSpy = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');

    const sampleRounds = [1, 4, 7, 10, 54, 70];
    for (const round of sampleRounds) {
      const track = getTrackForRound(round);
      const sampled = sampleTrackBlueprint(track);
      const theme = STADIUM_THEMES[track.stadiumTheme];
      const decor = buildStadiumDecor(theme, sampled, track);

      expect(decor.spectatorCount).toBeGreaterThanOrEqual(200);
      expect(decor.spectatorMesh).toBeInstanceOf(THREE.InstancedMesh);
      expect(decor.group.getObjectByName('pit-lane-complex')).toBeTruthy();
      expect(decor.group.getObjectByName('start-lights-gantry')).toBeTruthy();
      expect(decor.group.getObjectByName('timing-tower')).toBeTruthy();
      expect(decor.group.getObjectByName('regional-landmarks')).toBeTruthy();

      if (theme.id === 'world_championship') {
        expect(decor.group.getObjectByName('championship-blimp')).toBeTruthy();
      }

      decor.triggerCheer(1.3, 2.0);
      decor.update(1 / 60, 1.5, { phase: 'GRID_READY', countdownSec: 1.5 });
      decor.update(1 / 60, 2.5, { phase: 'RACING_10_LAPS', countdownSec: 0 });

      decor.dispose();
    }

    expect(instancedDisposeSpy.mock.calls.length).toBeGreaterThanOrEqual(6);
    expect(geoDisposeSpy.mock.calls.length).toBeGreaterThanOrEqual(120);
    expect(matDisposeSpy.mock.calls.length).toBeGreaterThanOrEqual(30);
  });

  it('5. enforces zero Figure-8/conveyor collisions and zero stadium decor overlaps across all 70 tracks', () => {
    const collectLeaves = (
      root: THREE.Object3D,
      labelFor: (top: THREE.Object3D, idx: number) => string,
    ): Array<{ readonly group: string; readonly box: THREE.Box3 }> => {
      root.updateMatrixWorld(true);
      const leaves: Array<{ readonly group: string; readonly box: THREE.Box3 }> = [];
      root.children.forEach((top, idx) => {
        const label = labelFor(top, idx);
        top.traverse((obj) => {
          if (obj instanceof THREE.InstancedMesh) return;
          if (obj instanceof THREE.Mesh) {
            const box = new THREE.Box3().setFromObject(obj);
            if (Number.isFinite(box.min.x)) {
              leaves.push({ group: label, box });
            }
          }
        });
      });
      return leaves;
    };

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const samples = sampled.samples;

      // Vertical clearance between overlapping spline segments (e.g., Figure-8 Overpass)
      for (let i = 0; i < samples.length; i += 1) {
        for (let j = i + 1; j < samples.length; j += 1) {
          const a = samples[i]!;
          const b = samples[j]!;
          if (Math.abs(a.arcLength - b.arcLength) < 14) continue;
          const dx = a.position[0] - b.position[0];
          const dz = a.position[2] - b.position[2];
          const need = (a.width + b.width) * 0.5 + 0.8;
          if (dx * dx + dz * dz < need * need) {
            expect(Math.abs(a.position[1] - b.position[1])).toBeGreaterThanOrEqual(1.6);
          }
        }
      }

      // 3D separation between main course and return conveyor belt (excluding entry/exit ends)
      const convE = track.conveyor.entryPoint;
      const convX = track.conveyor.exitPoint;
      let minConvGap = Number.POSITIVE_INFINITY;
      for (let i = 10; i < samples.length - 14; i += 1) {
        const p = samples[i]!.position;
        for (let k = 0; k <= 40; k += 1) {
          const t = k / 40;
          const cx = convE[0] + (convX[0] - convE[0]) * t;
          const cy = convE[1] + (convX[1] - convE[1]) * t;
          const cz = convE[2] + (convX[2] - convE[2]) * t;
          const gap =
            Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz) -
            (samples[i]!.width * 0.5 + track.conveyor.width * 0.5);
          minConvGap = Math.min(minConvGap, gap);
        }
      }
      expect(minConvGap).toBeGreaterThanOrEqual(0.8);

      const theme = STADIUM_THEMES[track.stadiumTheme];
      const decor = buildStadiumDecor(theme, sampled, track);
      const backdrop = buildStadiumBackdrop(theme, sampled.bounds);
      expect(decor.spectatorCount).toBeGreaterThanOrEqual(200);

      const decorLeaves = collectLeaves(decor.group, (top, idx) => top.name || `stand-${idx}`);
      const backdropLeaves = collectLeaves(backdrop.group, (_top, idx) => `backdrop-${idx}`).filter(
        (leaf) => leaf.box.max.y - leaf.box.min.y > 1.0,
      );

      const roadBoxes = samples.map((s) => {
        const r = s.width * 0.5 + 0.3;
        return new THREE.Box3(
          new THREE.Vector3(s.position[0] - r, s.position[1] - 0.45, s.position[2] - r),
          new THREE.Vector3(s.position[0] + r, s.position[1] + 1.1, s.position[2] + r),
        );
      });
      const convBoxes: THREE.Box3[] = [];
      for (let k = 0; k <= 40; k += 1) {
        const t = k / 40;
        const cx = convE[0] + (convX[0] - convE[0]) * t;
        const cy = convE[1] + (convX[1] - convE[1]) * t;
        const cz = convE[2] + (convX[2] - convE[2]) * t;
        const hw = track.conveyor.width * 0.5 + 0.4;
        convBoxes.push(
          new THREE.Box3(
            new THREE.Vector3(cx - hw, cy - 0.5, cz - 1.2),
            new THREE.Vector3(cx + hw, cy + 1.6, cz + 1.2),
          ),
        );
      }

      for (const leaf of decorLeaves) {
        expect(roadBoxes.some((b) => b.intersectsBox(leaf.box))).toBe(false);
        expect(convBoxes.some((b) => b.intersectsBox(leaf.box))).toBe(false);
        expect(backdropLeaves.some((b) => b.box.intersectsBox(leaf.box))).toBe(false);
      }

      for (let a = 0; a < decorLeaves.length; a += 1) {
        for (let b = a + 1; b < decorLeaves.length; b += 1) {
          const la = decorLeaves[a]!;
          const lb = decorLeaves[b]!;
          if (la.group === lb.group) continue;
          const overlap = new THREE.Box3().copy(la.box).intersect(lb.box);
          if (!overlap.isEmpty()) {
            const sz = overlap.getSize(new THREE.Vector3());
            expect(sz.x > 0.05 && sz.y > 0.05 && sz.z > 0.05).toBe(false);
          }
        }
      }

      const im = decor.spectatorMesh;
      const mat = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      for (let i = 0; i < im.count; i += 1) {
        im.getMatrixAt(i, mat);
        pos.setFromMatrixPosition(mat);
        const specBox = new THREE.Box3(
          new THREE.Vector3(pos.x - 0.24, pos.y - 0.24, pos.z - 0.24),
          new THREE.Vector3(pos.x + 0.24, pos.y + 0.5, pos.z + 0.24),
        );
        expect(roadBoxes.some((b) => b.intersectsBox(specBox))).toBe(false);
        expect(convBoxes.some((b) => b.intersectsBox(specBox))).toBe(false);
      }

      decor.dispose();
      backdrop.dispose();
    }
  });

  it('6. batches spectator marbles into 1 InstancedMesh per stadium and caches/disposes flag textures without leaks', () => {
    for (const round of [1, 4, 7, 10, 54, 70]) {
      const track = getTrackForRound(round);
      const sampled = sampleTrackBlueprint(track);
      const decor = buildStadiumDecor(STADIUM_THEMES[track.stadiumTheme], sampled, track);

      let instancedCount = 0;
      let spectatorInstancedCount = 0;
      let sphereMeshCount = 0;
      decor.group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          instancedCount += 1;
          if (obj.name === 'marble-spectator-crowd') {
            spectatorInstancedCount += 1;
          }
        } else if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.SphereGeometry) {
          if (obj.name === '' && obj.parent?.name.startsWith('spectator-grandstand-')) {
            sphereMeshCount += 1;
          }
        }
      });

      expect(spectatorInstancedCount).toBe(1);
      expect(instancedCount).toBeGreaterThanOrEqual(1);
      expect(sphereMeshCount).toBe(0);
      expect(decor.spectatorMesh.count).toBeGreaterThanOrEqual(200);
      decor.dispose();
    }

    const drawImageSpy = vi.fn();
    const mockCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      drawImage: drawImageSpy,
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((id: string) => (id === '2d' ? mockCtx : null)) as unknown as HTMLCanvasElement['getContext'],
    );

    const spawnedImages: Array<{ src: string; onload: (() => void) | null; onerror: (() => void) | null }> = [];
    class FakeImage {
      decoding = 'async';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = '';
      set src(val: string) {
        this._src = val;
        spawnedImages.push(this);
      }
      get src(): string {
        return this._src;
      }
    }
    vi.stubGlobal('Image', FakeImage);

    clearMarbleTextureCacheForTest();
    const m1 = createMarbleMesh(COUNTRY_BY_CODE.IDN!);
    const m2 = createMarbleMesh(COUNTRY_BY_CODE.IDN!);

    expect(spawnedImages).toHaveLength(1);
    expect(getMarbleTextureCacheStats()).toEqual({
      cachedCanvases: 1,
      loadedFlags: 0,
      activeTextures: 2,
    });

    spawnedImages[0]!.onload?.();
    expect(drawImageSpy).toHaveBeenCalledTimes(4);
    expect(getMarbleTextureCacheStats()).toEqual({
      cachedCanvases: 1,
      loadedFlags: 1,
      activeTextures: 2,
    });

    m1.dispose();
    expect(getMarbleTextureCacheStats().activeTextures).toBe(1);
    m2.dispose();
    m2.dispose();
    expect(getMarbleTextureCacheStats().activeTextures).toBe(0);
  });

  it('7. keeps 22-marble pack OOB rate low on winding switchbacks and overpass tracks', async () => {
    expect(STANDARD_GUARDRAIL_HEIGHT).toBeGreaterThanOrEqual(MARBLE_DIAMETER * 1.05 - 1e-4);
    expect(STANDARD_GUARDRAIL_HEIGHT).toBeLessThanOrEqual(MARBLE_DIAMETER * 1.15 + 1e-4);

    await RAPIER.init();
    for (const round of [8, 51]) {
      const track = getTrackForRound(round);
      const sampled = sampleTrackBlueprint(track);
      const world = createPhysicsWorld(RAPIER);
      const physics = buildTrackPhysics(RAPIER, world, track, sampled);
      const bodies: RAPIER.RigidBody[] = [];

      for (let i = 0; i < 22; i += 1) {
        const sp = sampled.startSpawnPoints[i] ?? sampled.startSpawnPoints[0]!;
        bodies.push(createMarbleRigidBody(RAPIER, world, sp));
      }

      const oobSet = new Set<number>();
      const steps = Math.round(45 / PHYSICS_DT);
      for (let step = 0; step < steps; step += 1) {
        physics.step(
          PHYSICS_DT,
          bodies.filter((_, idx) => !oobSet.has(idx)),
        );
        world.step();
        for (let i = 0; i < bodies.length; i += 1) {
          if (oobSet.has(i)) continue;
          const t = bodies[i]!.translation();
          if (physics.isOutOfBounds([t.x, t.y, t.z])) {
            oobSet.add(i);
          }
        }
      }

      world.free();
      expect((22 - oobSet.size) / 22).toBeGreaterThanOrEqual(0.85);
    }
  }, 30_000);
});
