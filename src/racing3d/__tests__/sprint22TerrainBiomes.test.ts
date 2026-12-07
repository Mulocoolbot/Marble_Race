// @vitest-environment jsdom
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetNeuralTtsCacheForTest, type WorkerLike } from '../../audio/neuralTtsEngine';
import { type KokoroWorkerOutboundMessage } from '../../audio/kokoroTtsWorker';
import {
  ALL_BIOME_IDS,
  resolveCircuitBiome,
  TRACK_BIOME_MAP,
  type BiomeId,
} from '../biomeCatalog';
import { createLiveRaceEngine } from '../liveRaceEngine';
import { buildStadiumDecor } from '../stadiumDecor';
import { buildStadiumBackdrop, STADIUM_THEMES } from '../stadiumThemes';
import { buildTrackTerrain } from '../terrainBuilder';
import { sampleTrackBlueprint } from '../trackSpline';
import { ALL_TRACKS, getTrackForRound } from '../tracks';

function createMockWorker(): WorkerLike {
  const listeners = new Set<(event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void>();
  return {
    postMessage(msg) {
      if (msg.type === 'init') {
        queueMicrotask(() => {
          for (const listener of listeners) {
            listener({
              data: { type: 'init_done', requestId: msg.requestId, backend: 'wasm' },
            } as MessageEvent<KokoroWorkerOutboundMessage>);
          }
        });
      }
    },
    addEventListener(type, listener) {
      if (type === 'message') listeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === 'message') listeners.delete(listener);
    },
    terminate() {
      listeners.clear();
    },
  };
}

function createMockWebGLRenderer() {
  const canvas = document.createElement('canvas');
  const dispose = vi.fn();
  const renderListsDispose = vi.fn();
  const forceContextLoss = vi.fn();
  const renderer = {
    domElement: canvas,
    autoClear: true,
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(),
    renderLists: { dispose: renderListsDispose },
    dispose,
    forceContextLoss,
  } as unknown as THREE.WebGLRenderer;
  return { renderer, canvas, dispose, renderListsDispose, forceContextLoss };
}

describe('Sprint 22 — Grounded 3D Terrain, Living Country Biomes (70 Circuits) & Multi-Match Dispose Stress', () => {
  afterEach(() => {
    resetNeuralTtsCacheForTest();
    vi.restoreAllMocks();
  });

  it('1. maps all 70 circuits explicitly across all 6 biomes with >= 10 circuits per biome', () => {
    expect(ALL_TRACKS).toHaveLength(70);
    const counts = new Map<BiomeId, number>();
    for (const biomeId of ALL_BIOME_IDS) {
      counts.set(biomeId, 0);
    }

    for (const track of ALL_TRACKS) {
      const explicit = TRACK_BIOME_MAP[track.id];
      expect(explicit, `Missing biome mapping for ${track.id}`).toBeDefined();
      const resolved = resolveCircuitBiome(track);
      expect(resolved.biome.id).toBe(explicit!.biomeId);
      expect(resolved.landmarkPack).toBe(explicit!.landmarkPack);
      counts.set(resolved.biome.id, (counts.get(resolved.biome.id) ?? 0) + 1);
    }

    for (const biomeId of ALL_BIOME_IDS) {
      expect(counts.get(biomeId) ?? 0).toBeGreaterThanOrEqual(10);
    }
  });

  it('2. sculpts grounded 3D terrain beneath all 70 tracks with zero road/conveyor clipping and automatic overpass pillars', () => {
    let figure8Count = 0;
    let coastalWaterCount = 0;

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const circuitBiome = resolveCircuitBiome(track);
      const terrain = buildTrackTerrain(sampled, track, circuitBiome);

      const posAttr = terrain.terrainMesh.geometry.getAttribute('position');
      expect(posAttr.count).toBeGreaterThan(2000);
      for (let i = 0; i < posAttr.count; i += 1) {
        expect(Number.isFinite(posAttr.getX(i))).toBe(true);
        expect(Number.isFinite(posAttr.getY(i))).toBe(true);
        expect(Number.isFinite(posAttr.getZ(i))).toBe(true);
      }

      // Zero terrain clipping above any track sample (including Figure-8 underpasses)
      for (const sample of sampled.samples) {
        const terrainY = terrain.getHeightAt(sample.position[0], sample.position[2]);
        expect(terrainY).toBeLessThanOrEqual(sample.position[1] - 0.55);
      }

      // Zero terrain clipping above the return conveyor
      const convE = track.conveyor.entryPoint;
      const convX = track.conveyor.exitPoint;
      for (let k = 0; k <= 20; k += 1) {
        const t = k / 20;
        const cx = convE[0] + (convX[0] - convE[0]) * t;
        const cy = convE[1] + (convX[1] - convE[1]) * t;
        const cz = convE[2] + (convX[2] - convE[2]) * t;
        expect(terrain.getHeightAt(cx, cz)).toBeLessThanOrEqual(cy - 0.65);
      }

      if (track.archetype === 'figure_8_overpass') {
        figure8Count += 1;
        expect(terrain.pillarMesh).toBeInstanceOf(THREE.InstancedMesh);
        expect(terrain.pillarCount).toBeGreaterThan(0);
      }

      if (circuitBiome.biome.id === 'coastal_tropical') {
        coastalWaterCount += 1;
        expect(terrain.waterMesh).toBeInstanceOf(THREE.Mesh);
        expect(terrain.waterLevelY).not.toBeNull();
      }

      terrain.update(1.25);
      terrain.dispose();
    }

    expect(figure8Count).toBeGreaterThanOrEqual(7);
    expect(coastalWaterCount).toBeGreaterThanOrEqual(10);
  }, 30_000);

  it('3. builds grounded living biome scenery using InstancedMesh across all 70 tracks and disposes cleanly', () => {
    const instancedDisposeSpy = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');
    const geoDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const theme = STADIUM_THEMES[track.stadiumTheme];
      const circuitBiome = resolveCircuitBiome(track);
      const terrain = buildTrackTerrain(sampled, track, circuitBiome);
      const backdrop = buildStadiumBackdrop(theme, sampled.bounds, {
        includeFlatGround: false,
        includePerimeterStands: false,
        terrainHeightAt: terrain.getHeightAt,
      });
      const decor = buildStadiumDecor(theme, sampled, track, {
        terrainHeightAt: terrain.getHeightAt,
        waterLevelY: terrain.waterLevelY,
      });

      let instancedMeshes = 0;
      decor.group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          instancedMeshes += 1;
          expect(obj.count).toBeGreaterThan(0);
        }
      });
      expect(instancedMeshes).toBeGreaterThanOrEqual(2);
      expect(decor.group.getObjectByName(`biome-scenery-${circuitBiome.biome.id}`)).toBeTruthy();

      terrain.update(2.0);
      decor.update(1 / 60, 2.0, { phase: 'RACING_10_LAPS', countdownSec: 0 });

      decor.dispose();
      backdrop.dispose();
      terrain.dispose();
    }

    expect(instancedDisposeSpy.mock.calls.length).toBeGreaterThanOrEqual(210);
    expect(geoDisposeSpy.mock.calls.length).toBeGreaterThanOrEqual(1400);
    expect(matDisposeSpy.mock.calls.length).toBeGreaterThanOrEqual(700);
  });

  it('4. passes 6-biome multi-match LiveRaceEngine mount -> step -> dispose stress test with 0 resource leaks', async () => {
    const noopCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      fillText: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((id: string) => (id === '2d' ? noopCtx : null)) as unknown as HTMLCanvasElement['getContext'],
    );

    const geoDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    const instancedDisposeSpy = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');
    const worldFreeSpy = vi.spyOn(RAPIER.World.prototype, 'free');

    let nowMs = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    let nextRafId = 0;
    const activeRafs = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = ++nextRafId;
      activeRafs.set(id, cb);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      activeRafs.delete(id);
    });

    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 960 });
    Object.defineProperty(container, 'clientHeight', { value: 540 });
    document.body.appendChild(container);

    // One representative round from each of the 6 biomes
    const biomeSampleRounds = [
      29, // urban_gp (Singapore)
      8,  // forest_rainforest (Zhangjiajie)
      1,  // desert_canyon (Morocco)
      9,  // coastal_tropical (Bali)
      7,  // alpine_snow (Mt. Fuji)
      70, // historic_colosseum (Geneva Finale)
    ] as const;
    const participants = ['IDN', 'JPN', 'BRA', 'GER', 'FRA', 'USA'] as const;

    try {
      for (const round of biomeSampleRounds) {
        const track = getTrackForRound(round);
        const mockGl = createMockWebGLRenderer();
        const prevGeo = geoDisposeSpy.mock.calls.length;
        const prevMat = matDisposeSpy.mock.calls.length;
        const prevInst = instancedDisposeSpy.mock.calls.length;
        const prevWorld = worldFreeSpy.mock.calls.length;

        const engine = await createLiveRaceEngine({
          container,
          blueprint: track,
          participantCodes: participants,
          gridSize: participants.length,
          totalLaps: 2,
          skipTrackIntro: true,
          seed: `s22-biome-${round}`,
          rendererFactory: () => mockGl.renderer,
          neuralTtsOptions: { workerFactory: createMockWorker },
        });

        for (let f = 0; f < 10; f += 1) {
          const [[rafId, cb]] = Array.from(activeRafs.entries());
          activeRafs.delete(rafId);
          nowMs += 16;
          cb(nowMs);
        }

        engine.dispose();
        expect(activeRafs.size).toBe(0);
        expect(mockGl.dispose).toHaveBeenCalledTimes(1);
        expect(mockGl.forceContextLoss).toHaveBeenCalledTimes(1);
        expect(geoDisposeSpy.mock.calls.length).toBeGreaterThan(prevGeo);
        expect(matDisposeSpy.mock.calls.length).toBeGreaterThan(prevMat);
        expect(instancedDisposeSpy.mock.calls.length).toBeGreaterThan(prevInst);
        expect(worldFreeSpy.mock.calls.length).toBe(prevWorld + 1);

        // Idempotent second dispose
        engine.dispose();
        expect(worldFreeSpy.mock.calls.length).toBe(prevWorld + 1);
      }
    } finally {
      container.remove();
    }
  }, 30_000);
});
