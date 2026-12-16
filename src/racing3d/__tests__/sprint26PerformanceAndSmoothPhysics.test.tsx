// @vitest-environment jsdom
import RAPIER from '@dimforge/rapier3d-compat';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createLlmCommentatorEngine, resetLlmCommentatorCacheForTest, type LlmWorkerLike } from '../../audio/llmCommentatorEngine';
import type { LlmCommentaryRequest, LlmWorkerOutboundMessage } from '../../audio/llmCommentatorWorker';
import { createNeuralTtsEngine, resetNeuralTtsCacheForTest, type WorkerLike } from '../../audio/neuralTtsEngine';
import type { KokoroWorkerOutboundMessage } from '../../audio/kokoroTtsWorker';
import { createWasmWorkQueue, resetSharedWasmWorkQueueForTest } from '../../audio/wasmWorkQueue';
import { SettingsModal } from '../../components/SettingsModal';
import {
  AUDIO_SETTINGS_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  loadAudioSettingsFromStorage,
} from '../../store/slices/audioSettingsSlice';
import { createGameStore } from '../../store/useGameStore';
import { resolveCircuitBiome } from '../biomeCatalog';
import { buildBiomeSceneryAndLandmarks } from '../biomeScenery';
import { collectCameraSightlineSegments } from '../cameraSightlines';
import {
  detectDevicePerformanceTier,
  isLocalAiAllowedForProfile,
  resolvePerformanceProfile,
} from '../performancePreset';
import { validatePhysicsTuning, WORLD_PHYSICS_TUNING } from '../physicsTuning';
import { buildStadiumDecor } from '../stadiumDecor';
import { STADIUM_THEMES } from '../stadiumThemes';
import { buildTrackTerrain } from '../terrainBuilder';
import {
  buildTrackPhysics,
  buildWeldedGuardrailStrip,
  createMarbleRigidBody,
  createPhysicsWorld,
  TRACK_WALL_FILLET_SPEC,
} from '../trackBuilder';
import {
  ADAPTIVE_MAX_SEGMENT_ANGLE_DEG,
  findSampleIndexAtT,
  samplePointAtT,
  sampleTrackBlueprint,
  sampleTrackUpInto,
} from '../trackSpline';
import { ALL_TRACKS, getTrackForRound } from '../tracks';
import { MARBLE_RADIUS, type Vec3Tuple } from '../trackTypes';

describe('Sprint 26 — Performance Overhaul, Serialized WASM & Smooth Anti-Bumpy Track Physics', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  afterEach(() => {
    cleanup();
    resetLlmCommentatorCacheForTest();
    resetNeuralTtsCacheForTest();
    resetSharedWasmWorkQueueForTest();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('1. trackSpline adaptive curvature subdivision concentrates samples in sharp corners and keeps segment turn angles smooth', () => {
    const hairpinTrack = ALL_TRACKS.find((t) => t.archetype === 'double_hairpin_backstraight')!;
    const sampled = sampleTrackBlueprint(hairpinTrack);
    const samples = sampled.samples;

    let straightArcSum = 0;
    let straightSteps = 0;
    let cornerArcSum = 0;
    let cornerSteps = 0;
    let maxCornerTurnDeg = 0;

    for (let i = 0; i < samples.length - 1; i += 1) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      const stepArc = b.arcLength - a.arcLength;
      expect(stepArc).toBeGreaterThan(0);

      const dot = Math.max(
        -1,
        Math.min(1, a.tangent[0] * b.tangent[0] + a.tangent[1] * b.tangent[1] + a.tangent[2] * b.tangent[2]),
      );
      const turnDeg = THREE.MathUtils.radToDeg(Math.acos(dot));

      if (a.slopeZone === 'steep_straight' && b.slopeZone === 'steep_straight' && turnDeg < 1.5) {
        straightArcSum += stepArc;
        straightSteps += 1;
      } else if (a.slopeZone === 'hairpin' || a.slopeZone === 's_chicane') {
        cornerArcSum += stepArc;
        cornerSteps += 1;
        if (turnDeg > maxCornerTurnDeg) maxCornerTurnDeg = turnDeg;
      }
    }

    expect(straightSteps).toBeGreaterThan(10);
    expect(cornerSteps).toBeGreaterThan(10);
    const avgStraightStep = straightArcSum / straightSteps;
    const avgCornerStep = cornerArcSum / cornerSteps;
    expect(avgCornerStep).toBeLessThan(avgStraightStep);
    expect(maxCornerTurnDeg).toBeLessThanOrEqual(ADAPTIVE_MAX_SEGMENT_ANGLE_DEG + 1.8);

    // Binary-search helpers match exact non-uniform sample index and zero-alloc up vector lookup
    const midSample = samples[Math.floor(samples.length * 0.5)]!;
    const nearestIdx = findSampleIndexAtT(sampled, midSample.t);
    expect(nearestIdx).toBe(Math.floor(samples.length * 0.5));

    const pt = samplePointAtT(sampled, midSample.t);
    expect(pt.position[0]).toBeCloseTo(midSample.position[0], 4);
    expect(pt.position[2]).toBeCloseTo(midSample.position[2], 4);

    const outUp: [number, number, number] = [0, 0, 0];
    const returned = sampleTrackUpInto(sampled, midSample.t, outUp);
    expect(returned).toBe(outUp);
    expect(Math.hypot(outUp[0], outUp[1], outUp[2])).toBeCloseTo(1, 5);
  });

  it('2. biomeScenery & stadiumDecor consolidate repetitive assets into InstancedMesh and scale density down by ~40% in Performance mode', () => {
    const track = getTrackForRound(8); // forest_rainforest
    const sampled = sampleTrackBlueprint(track);
    const theme = STADIUM_THEMES[track.stadiumTheme];
    const circuitBiome = resolveCircuitBiome(track);
    const terrain = buildTrackTerrain(sampled, track, circuitBiome);

    const decorBalanced = buildStadiumDecor(theme, sampled, track, {
      terrainHeightAt: terrain.getHeightAt,
      waterLevelY: terrain.waterLevelY,
      sceneryDensityScale: 1.0,
    });
    const decorPerf = buildStadiumDecor(theme, sampled, track, {
      terrainHeightAt: terrain.getHeightAt,
      waterLevelY: terrain.waterLevelY,
      sceneryDensityScale: 0.6,
    });

    let balancedInstancedCount = 0;
    let balancedRegularMeshCount = 0;
    let balancedTotalInstances = 0;
    decorBalanced.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        balancedInstancedCount += 1;
        expect(obj.castShadow).toBe(false);
        if (
          obj.name.startsWith('biome-') ||
          obj.name.startsWith('trackside-banner-')
        ) {
          balancedTotalInstances += obj.count;
        }
      } else if (obj instanceof THREE.Mesh) {
        balancedRegularMeshCount += 1;
        expect(obj.castShadow).toBe(false);
        expect(obj.frustumCulled).toBe(true);
      }
    });

    let perfTotalInstances = 0;
    decorPerf.group.traverse((obj) => {
      if (
        obj instanceof THREE.InstancedMesh &&
        (obj.name.startsWith('biome-') || obj.name.startsWith('trackside-banner-'))
      ) {
        perfTotalInstances += obj.count;
      }
    });

    expect(balancedInstancedCount).toBeGreaterThanOrEqual(9);
    expect(balancedRegularMeshCount).toBeLessThanOrEqual(25);
    expect(perfTotalInstances).toBeLessThanOrEqual(Math.ceil(balancedTotalInstances * 0.68));
    expect(perfTotalInstances).toBeGreaterThan(0);

    // Direct check on buildBiomeSceneryAndLandmarks instanced count
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const instanced: THREE.InstancedMesh[] = [];
    const bounds = sampled.bounds;
    const biomeBuilt = buildBiomeSceneryAndLandmarks({
      theme,
      blueprint: track,
      circuitBiome,
      bounds,
      centerX: (bounds.min[0] + bounds.max[0]) * 0.5,
      centerZ: (bounds.min[2] + bounds.max[2]) * 0.5,
      backdropHalfX: 40,
      backdropHalfZ: 40,
      outerX: 65,
      outerZ: 65,
      startY: sampled.samples[0]!.position[1],
      floorY: bounds.min[1] - 6,
      waterLevelY: terrain.waterLevelY,
      sightlines: collectCameraSightlineSegments(track, sampled),
      sceneryDensityScale: 1.0,
      groundYAt: terrain.getHeightAt,
      isClearSpot: () => true,
      regGeo: (g) => {
        geometries.push(g);
        return g;
      },
      regMat: (m) => {
        materials.push(m);
        return m;
      },
      regInstanced: (im) => {
        instanced.push(im);
        return im;
      },
    });
    expect(instanced.length).toBeGreaterThanOrEqual(5);
    expect(biomeBuilt.sceneryGroup.children.every((c) => c instanceof THREE.InstancedMesh)).toBe(true);

    instanced.forEach((im) => im.dispose());
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    decorBalanced.dispose();
    decorPerf.dispose();
    terrain.dispose();
  });

  it('3. SettingsModal & performancePreset persist Auto/Balanced/Performance mode in localStorage and enforce Performance load reductions', () => {
    expect(detectDevicePerformanceTier({ hardwareConcurrency: 4, viewportWidth: 1280, viewportHeight: 720 })).toBe('performance');
    expect(detectDevicePerformanceTier({ hardwareConcurrency: 8, viewportWidth: 390, viewportHeight: 844, maxTouchPoints: 5 })).toBe('performance');
    expect(detectDevicePerformanceTier({ hardwareConcurrency: 8, deviceMemoryGb: 16, viewportWidth: 1440, viewportHeight: 900, maxTouchPoints: 0 })).toBe('balanced');

    const balProfile = resolvePerformanceProfile('balanced');
    expect(balProfile.maxPixelRatio).toBe(1.5);
    expect(balProfile.shadowsEnabled).toBe(true);
    expect(balProfile.shadowMapSize).toBe(1024);
    expect(balProfile.sceneryDensityScale).toBe(1.0);
    expect(balProfile.allowLocalLlm).toBe(true);

    const perfProfile = resolvePerformanceProfile('performance');
    expect(perfProfile.maxPixelRatio).toBe(1.0);
    expect(perfProfile.shadowsEnabled).toBe(false);
    expect(perfProfile.shadowMapSize).toBe(0);
    expect(perfProfile.sceneryDensityScale).toBe(0.6);
    expect(perfProfile.particleDensityScale).toBe(0.6);
    expect(perfProfile.allowLocalLlm).toBe(false);
    expect(isLocalAiAllowedForProfile(perfProfile, true)).toBe(false);

    const store = createGameStore();
    expect(store.getState().audioSettings.performanceMode).toBe('auto');
    store.getState().openSettingsModal();

    const Harness = () => {
      const state = store();
      return (
        <SettingsModal
          isOpen={state.settingsModalOpen}
          settings={state.audioSettings}
          onClose={state.closeSettingsModal}
          onUpdate={state.updateAudioSettings}
          onToggleMasterMute={state.toggleMasterMute}
          onToggleCommentator={state.toggleCommentatorEnabled}
          onToggleLocalAi={state.toggleLocalAiCommentary}
          onToggleAnthem={state.toggleAnthemEnabled}
          onResetDefaults={state.resetAudioSettings}
        />
      );
    };

    render(<Harness />);

    fireEvent.click(screen.getByTestId('settings-performance-performance'));
    expect(store.getState().audioSettings.performanceMode).toBe('performance');
    expect(screen.getByTestId('settings-performance-resolved-tier')).toHaveTextContent('Active: Performance');
    expect(screen.getByTestId('settings-local-ai-toggle')).toBeDisabled();
    expect(screen.getByTestId('settings-local-ai-toggle')).toHaveTextContent('Template Engine (Perf)');

    const persistedRaw = window.localStorage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
    expect(persistedRaw).not.toBeNull();
    expect(loadAudioSettingsFromStorage().performanceMode).toBe('performance');

    const rehydrated = createGameStore();
    expect(rehydrated.getState().audioSettings.performanceMode).toBe('performance');

    fireEvent.click(screen.getByTestId('settings-performance-balanced'));
    expect(store.getState().audioSettings.performanceMode).toBe('balanced');
    expect(screen.getByTestId('settings-local-ai-toggle')).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Reset Defaults/i }));
    expect(store.getState().audioSettings).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it('4. wasmWorkQueue serializes SmolLM2-135M LLM and Kokoro-82M TTS workers so maxConcurrent === 1', async () => {
    const queue = createWasmWorkQueue();
    let activeWorkers = 0;
    let maxObserved = 0;
    const order: string[] = [];

    const llmListeners = new Set<(e: MessageEvent<LlmWorkerOutboundMessage> | Event) => void>();
    let resolveLlmWorker: (() => void) | null = null;
    const llmWorker: LlmWorkerLike = {
      postMessage(msg) {
        if (msg.type === 'init') {
          queueMicrotask(() => {
            for (const l of llmListeners) {
              l({ data: { type: 'init_done', requestId: msg.requestId, backend: 'wasm' } } as MessageEvent<LlmWorkerOutboundMessage>);
            }
          });
        } else if (msg.type === 'generate') {
          activeWorkers += 1;
          maxObserved = Math.max(maxObserved, activeWorkers);
          order.push('llm_start');
          resolveLlmWorker = () => {
            activeWorkers -= 1;
            order.push('llm_end');
            for (const l of llmListeners) {
              l({ data: { type: 'result', requestId: msg.requestId, text: 'Fast lap through sector two!', elapsedMs: 120 } } as MessageEvent<LlmWorkerOutboundMessage>);
            }
          };
        }
      },
      addEventListener(t, l) {
        if (t === 'message') llmListeners.add(l);
      },
      removeEventListener(t, l) {
        if (t === 'message') llmListeners.delete(l);
      },
      terminate() {
        llmListeners.clear();
      },
    };

    const ttsListeners = new Set<(e: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void>();
    let resolveTtsWorker: (() => void) | null = null;
    const ttsWorker: WorkerLike = {
      postMessage(msg) {
        if (msg.type === 'init') {
          queueMicrotask(() => {
            for (const l of ttsListeners) {
              l({ data: { type: 'init_done', requestId: msg.requestId, backend: 'wasm' } } as MessageEvent<KokoroWorkerOutboundMessage>);
            }
          });
        } else if (msg.type === 'generate') {
          activeWorkers += 1;
          maxObserved = Math.max(maxObserved, activeWorkers);
          order.push('tts_start');
          resolveTtsWorker = () => {
            activeWorkers -= 1;
            order.push('tts_end');
            for (const l of ttsListeners) {
              l({
                data: {
                  type: 'audio',
                  requestId: msg.requestId,
                  audio: new Float32Array([0.1, -0.1]),
                  samplingRate: 24000,
                },
              } as MessageEvent<KokoroWorkerOutboundMessage>);
            }
          };
        }
      },
      addEventListener(t, l) {
        if (t === 'message') ttsListeners.add(l);
      },
      removeEventListener(t, l) {
        if (t === 'message') ttsListeners.delete(l);
      },
      terminate() {
        ttsListeners.clear();
      },
    };

    const llmEngine = createLlmCommentatorEngine({
      workerFactory: () => llmWorker,
      useSharedSingleton: false,
      wasmQueue: queue,
    });
    const ttsEngine = createNeuralTtsEngine({
      workerFactory: () => ttsWorker,
      audioEngine: { playCommentatorPcm: vi.fn((_a, _r, onEnd) => { onEnd(); return { stop: vi.fn() }; }), unlock: vi.fn() },
      wasmQueue: queue,
    });

    await llmEngine.initialize();
    await ttsEngine.initialize();

    const payload: LlmCommentaryRequest = {
      speaker: 'Alex Mercer',
      eventType: 'live_race_action',
      circuitName: 'Tokyo Neon Circuit',
      biome: 'Urban GP',
      weather: 'clear',
      lap: 2,
      totalLaps: 10,
      leader: 'Raka Putra (IDN)',
      gapSec: 0.18,
      featuredBattle: 'IDN vs JPN',
      standingsContext: 'P1 IDN',
      recentLines: [],
    };

    // Start LLM generation first, then request Kokoro TTS while LLM is running
    const llmPromise = llmEngine.generateLine(payload);
    expect(resolveLlmWorker).not.toBeNull();
    expect(queue.getStats().activeKind).toBe('llm');

    let ttsDone = false;
    ttsEngine.asSpeechSink().speak('Lights out in Tokyo!', 1.0, () => {
      ttsDone = true;
    });
    // Kokoro worker MUST NOT start while SmolLM2 worker is active
    expect(resolveTtsWorker).toBeNull();
    expect(queue.getStats().queuedCount).toBe(1);

    // Finish LLM -> Kokoro starts immediately after
    resolveLlmWorker!();
    await llmPromise;
    await vi.waitFor(() => {
      expect(resolveTtsWorker).not.toBeNull();
    });
    expect(queue.getStats().activeKind).toBe('tts');

    resolveTtsWorker!();
    await vi.waitFor(() => {
      expect(ttsDone).toBe(true);
    });

    expect(maxObserved).toBe(1);
    expect(queue.getStats().maxObservedConcurrent).toBe(1);
    expect(order).toEqual(['llm_start', 'llm_end', 'tts_start', 'tts_end']);

    llmEngine.dispose();
    ttsEngine.dispose();
  });

  it('5. physicsTuning & trackBuilder enforce anti-bumpy wall parameters, welded curved-fillet strips, and smooth corner wall gliding', () => {
    expect(validatePhysicsTuning()).toEqual({ valid: true, issues: [] });
    expect(WORLD_PHYSICS_TUNING.guardrailRestitution).toBeLessThanOrEqual(0.12);
    expect(WORLD_PHYSICS_TUNING.guardrailFriction).toBeLessThanOrEqual(0.05);
    expect(TRACK_WALL_FILLET_SPEC.height).toBeGreaterThan(0);
    expect(TRACK_WALL_FILLET_SPEC.segments).toBeGreaterThanOrEqual(2);

    const track = ALL_TRACKS.find((t) => t.archetype === 'figure_8_overpass') ?? getTrackForRound(1);
    const sampled = sampleTrackBlueprint(track);

    // Verify welded guardrail strip shares ring vertices continuously
    const strip = buildWeldedGuardrailStrip(sampled.samples.slice(0, 20), 1, { includeCaps: true });
    expect(strip.ringCount).toBe(20);
    expect(strip.vertices.length / 3).toBe(20 * strip.ringSize);

    // Run Rapier3D physics test: launch marble tangentially toward curved outer wall and verify smooth gliding without vertical bounce launch
    const world = createPhysicsWorld(RAPIER);
    try {
      buildTrackPhysics(RAPIER, world, track, sampled);
      const startSample = sampled.samples[18]!;
      const launchPos: Vec3Tuple = [
        startSample.position[0] - startSample.right[0] * (startSample.width * 0.34) + startSample.up[0] * (MARBLE_RADIUS + 0.01),
        startSample.position[1] - startSample.right[1] * (startSample.width * 0.34) + startSample.up[1] * (MARBLE_RADIUS + 0.01),
        startSample.position[2] - startSample.right[2] * (startSample.width * 0.34) + startSample.up[2] * (MARBLE_RADIUS + 0.01),
      ];
      const marble = createMarbleRigidBody(RAPIER, world, launchPos);
      // Push forward + slightly outward toward the right (-1) wall
      marble.setLinvel(
        {
          x: startSample.tangent[0] * 14 - startSample.right[0] * 3.2,
          y: startSample.tangent[1] * 14 - startSample.right[1] * 3.2,
          z: startSample.tangent[2] * 14 - startSample.right[2] * 3.2,
        },
        true,
      );

      let maxUpwardVy = 0;
      let minSpeed = Number.POSITIVE_INFINITY;
      for (let step = 0; step < 90; step += 1) {
        world.step();
        const v = marble.linvel();
        const spd = Math.hypot(v.x, v.y, v.z);
        if (spd < minSpeed) minSpeed = spd;
        if (v.y > maxUpwardVy) maxUpwardVy = v.y;
      }

      // Smooth wall glide preserves high speed and never launches upward vertically
      expect(maxUpwardVy).toBeLessThan(1.5);
      expect(minSpeed).toBeGreaterThan(5.0);
    } finally {
      world.free();
    }
  });
});
