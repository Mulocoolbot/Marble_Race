// @vitest-environment jsdom
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type KokoroWorkerOutboundMessage } from '../../audio/kokoroTtsWorker';
import { resetNeuralTtsCacheForTest, type WorkerLike } from '../../audio/neuralTtsEngine';
import { resolveCircuitBiome } from '../biomeCatalog';
import { createLiveRaceEngine } from '../liveRaceEngine';
import { buildStadiumDecor } from '../stadiumDecor';
import { buildStadiumBackdrop, STADIUM_THEMES } from '../stadiumThemes';
import { buildTrackTerrain } from '../terrainBuilder';
import { buildTrackPhysics, buildTrackVisuals, createPhysicsWorld } from '../trackBuilder';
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

function createAuditWebGLRenderer(initialDpr = 2) {
  const canvas = document.createElement('canvas');
  let contextLost = false;
  let pixelRatio = 1;
  const render = vi.fn();
  const dispose = vi.fn();
  const renderListsDispose = vi.fn();
  const forceContextLoss = vi.fn(() => {
    contextLost = true;
  });
  const setPixelRatio = vi.fn((dpr: number) => {
    pixelRatio = dpr;
  });
  const setSize = vi.fn();

  Object.defineProperty(window, 'devicePixelRatio', {
    configurable: true,
    value: initialDpr,
  });

  const renderer = {
    domElement: canvas,
    autoClear: true,
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: THREE.PCFShadowMap, needsUpdate: false },
    getContext: () => ({ isContextLost: () => contextLost }),
    getPixelRatio: () => pixelRatio,
    setPixelRatio,
    setSize,
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
    clear: vi.fn(),
    render,
    renderLists: { dispose: renderListsDispose },
    dispose,
    forceContextLoss,
  } as unknown as THREE.WebGLRenderer;

  return {
    renderer,
    canvas,
    render,
    dispose,
    setPixelRatio,
    setSize,
    getPixelRatio: () => pixelRatio,
    setContextLost: (lost: boolean) => {
      contextLost = lost;
    },
  };
}

describe('Sprint 26 — Debugging & Bug-Hunter Critical Audit', () => {
  afterEach(() => {
    resetNeuralTtsCacheForTest();
    vi.restoreAllMocks();
  });

  it('1. disposes every InstancedMesh, BufferGeometry, Material, Texture & ShadowTarget across all 70 tracks with zero leaks', () => {
    const leaks: Array<{ track: string; module: string; counts: string }> = [];

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const theme = STADIUM_THEMES[track.stadiumTheme];
      const circuitBiome = resolveCircuitBiome(track);
      const terrain = buildTrackTerrain(sampled, track, circuitBiome);
      const backdrop = buildStadiumBackdrop(theme, sampled.bounds, {
        terrainHeightAt: terrain.getHeightAt,
        shadowsEnabled: true,
        shadowMapSize: 1024,
      });
      const decor = buildStadiumDecor(theme, sampled, track, {
        terrainHeightAt: terrain.getHeightAt,
        waterLevelY: terrain.waterLevelY,
        sceneryDensityScale: 1.0,
      });
      const visuals = buildTrackVisuals(track, sampled, theme);

      const verifyRootDispose = (
        moduleName: string,
        root: THREE.Object3D,
        disposeFn: () => void,
      ): void => {
        const geos = new Set<THREE.BufferGeometry>();
        const mats = new Set<THREE.Material>();
        const texs = new Set<THREE.Texture>();
        const insts = new Set<THREE.InstancedMesh>();

        root.traverse((obj) => {
          if (obj instanceof THREE.InstancedMesh) insts.add(obj);
          const meshObj = obj as unknown as {
            geometry?: THREE.BufferGeometry;
            material?: THREE.Material | THREE.Material[];
          };
          if (meshObj.geometry) geos.add(meshObj.geometry);
          if (meshObj.material) {
            const matList = Array.isArray(meshObj.material)
              ? meshObj.material
              : [meshObj.material];
            for (const m of matList) {
              mats.add(m);
              for (const val of Object.values(m as unknown as Record<string, unknown>)) {
                if (val && typeof val === 'object' && 'isTexture' in val) {
                  const candidate = val as THREE.Texture & { isTexture?: boolean };
                  if (candidate.isTexture) texs.add(candidate);
                }
              }
            }
          }
        });

        const dGeos = new Set<THREE.BufferGeometry>();
        const dMats = new Set<THREE.Material>();
        const dTexs = new Set<THREE.Texture>();
        const dInsts = new Set<THREE.InstancedMesh>();

        for (const g of geos) {
          const orig = g.dispose.bind(g);
          g.dispose = () => {
            dGeos.add(g);
            orig();
          };
        }
        for (const m of mats) {
          const orig = m.dispose.bind(m);
          m.dispose = () => {
            dMats.add(m);
            orig();
          };
        }
        for (const t of texs) {
          const orig = t.dispose.bind(t);
          t.dispose = () => {
            dTexs.add(t);
            orig();
          };
        }
        for (const im of insts) {
          const orig = im.dispose.bind(im);
          im.dispose = () => {
            dInsts.add(im);
            orig();
          };
        }

        disposeFn();

        const unG = geos.size - dGeos.size;
        const unM = mats.size - dMats.size;
        const unT = texs.size - dTexs.size;
        const unI = insts.size - dInsts.size;
        if (unG > 0 || unM > 0 || unT > 0 || unI > 0) {
          leaks.push({
            track: track.id,
            module: moduleName,
            counts: `g:${unG} m:${unM} t:${unT} im:${unI}`,
          });
        }
      };

      verifyRootDispose('stadiumDecor', decor.group, () => decor.dispose());
      verifyRootDispose('trackVisuals', visuals.group, () => visuals.dispose());
      verifyRootDispose('terrain', terrain.group, () => terrain.dispose());
      verifyRootDispose('stadiumBackdrop', backdrop.group, () => backdrop.dispose());
      expect(decor.group.children.length).toBe(0);
      expect(visuals.group.children.length).toBe(0);
      expect(terrain.group.children.length).toBe(0);
      expect(backdrop.group.children.length).toBe(0);
    }

    expect(leaks).toEqual([]);

    // Also verify shadow map disposal on live Performance toggle (1024 -> disabled)
    const r1 = getTrackForRound(1);
    const s1 = sampleTrackBlueprint(r1);
    const backdrop = buildStadiumBackdrop(STADIUM_THEMES[r1.stadiumTheme], s1.bounds, {
      shadowsEnabled: true,
      shadowMapSize: 1024,
    });
    const sun = backdrop.lights.children.find(
      (c): c is THREE.DirectionalLight => c instanceof THREE.DirectionalLight,
    )!;
    const mockShadowMap = { dispose: vi.fn() } as unknown as THREE.WebGLRenderTarget;
    sun.shadow.map = mockShadowMap;
    backdrop.setShadowQuality?.(true, 1024);
    expect(mockShadowMap.dispose).not.toHaveBeenCalled();
    backdrop.setShadowQuality?.(false, 0);
    expect(mockShadowMap.dispose).toHaveBeenCalledTimes(1);
    expect(sun.shadow.map).toBeNull();
    backdrop.dispose();
  });

  it('2. validates Rapier3D TriMesh colliders across all 70 tracks (0 NaN vertices, 0 degenerate triangles, 0 exposed wall gaps)', async () => {
    await RAPIER.init();
    const colliderBugs: Array<{ track: string; detail: string }> = [];
    const wallGapBugs: Array<{ track: string; idx: number; side: number }> = [];

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const world = createPhysicsWorld(RAPIER);
      buildTrackPhysics(RAPIER, world, track, sampled);

      let nanVerts = 0;
      let oobIdx = 0;
      let degenTris = 0;
      let trimeshCount = 0;

      world.forEachCollider((col) => {
        const tr = col.translation();
        if (!Number.isFinite(tr.x) || !Number.isFinite(tr.y) || !Number.isFinite(tr.z)) {
          nanVerts += 1;
        }
        if (col.shapeType() === RAPIER.ShapeType.TriMesh) {
          trimeshCount += 1;
          const verts = col.vertices();
          const idxs = col.indices();
          if (!idxs) {
            oobIdx += 1;
          } else {
            const vCount = verts.length / 3;
            for (let i = 0; i < verts.length; i += 1) {
              if (!Number.isFinite(verts[i]!)) nanVerts += 1;
            }
            for (let t = 0; t + 2 < idxs.length; t += 3) {
              const a = idxs[t]!;
              const b = idxs[t + 1]!;
              const c = idxs[t + 2]!;
              if (a >= vCount || b >= vCount || c >= vCount) {
                oobIdx += 1;
                continue;
              }
              if (a === b || b === c || a === c) {
                degenTris += 1;
                continue;
              }
              const ax = verts[a * 3]!;
              const ay = verts[a * 3 + 1]!;
              const az = verts[a * 3 + 2]!;
              const bx = verts[b * 3]!;
              const by = verts[b * 3 + 1]!;
              const bz = verts[b * 3 + 2]!;
              const cx = verts[c * 3]!;
              const cy = verts[c * 3 + 1]!;
              const cz = verts[c * 3 + 2]!;
              const abx = bx - ax;
              const aby = by - ay;
              const abz = bz - az;
              const acx = cx - ax;
              const acy = cy - ay;
              const acz = cz - az;
              const crx = aby * acz - abz * acy;
              const cry = abz * acx - abx * acz;
              const crz = abx * acy - aby * acx;
              const area = 0.5 * Math.hypot(crx, cry, crz);
              if (!Number.isFinite(area) || area <= 1e-6) {
                degenTris += 1;
              }
            }
          }
        }
      });

      world.free();

      if (nanVerts > 0 || oobIdx > 0 || degenTris > 0 || trimeshCount < 3) {
        colliderBugs.push({
          track: track.id,
          detail: `tri:${trimeshCount} nan:${nanVerts} oob:${oobIdx} degen:${degenTris}`,
        });
      }

      // Every skipped inner guardrail ring must sit inside an opposing/curved adjacent lane (never exposed cliff edge)
      const samples = sampled.samples;
      for (const sideSign of [1, -1] as const) {
        for (let i = 0; i < samples.length; i += 1) {
          const s = samples[i]!;
          const lat = s.width * 0.5;
          const rx = s.position[0] + s.right[0] * lat * sideSign;
          const ry = s.position[1] + s.right[1] * lat * sideSign;
          const rz = s.position[2] + s.right[2] * lat * sideSign;
          let insideOther = false;
          let enclosedByOpposingLane = false;
          for (let j = 0; j < samples.length; j += 1) {
            if (j === i) continue;
            const other = samples[j]!;
            const dArc = Math.abs(other.arcLength - s.arcLength);
            if (dArc <= 1.8 || dArc >= 16.0) continue;
            if (Math.abs(other.position[1] - ry) >= 1.1) continue;
            const d = Math.hypot(rx - other.position[0], rz - other.position[2]);
            if (d < other.width * 0.46) {
              insideOther = true;
              const tangentDot = s.tangent[0] * other.tangent[0] + s.tangent[2] * other.tangent[2];
              if (tangentDot < 0.7) enclosedByOpposingLane = true;
            }
          }
          if (insideOther && !enclosedByOpposingLane) {
            wallGapBugs.push({ track: track.id, idx: i, side: sideSign });
          }
        }
      }
    }

    expect(colliderBugs).toEqual([]);
    expect(wallGapBugs).toEqual([]);
  });

  it('3. switches to Performance mode live without WebGL churn or crashing under webglcontextlost', async () => {
    const mockGl = createAuditWebGLRenderer(2);
    const track = getTrackForRound(10); // Mountain hairpin biome with dense instanced scenery
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 720 });
    document.body.appendChild(container);

    const createdScenes: THREE.Scene[] = [];
    const origSceneAdd = THREE.Scene.prototype.add;
    vi.spyOn(THREE.Scene.prototype, 'add').mockImplementation(function (
      this: THREE.Scene,
      ...objects: THREE.Object3D[]
    ) {
      if (!createdScenes.includes(this)) createdScenes.push(this);
      return origSceneAdd.apply(this, objects);
    });

    const engine = await createLiveRaceEngine({
      container,
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      gridSize: 4,
      performanceMode: 'balanced',
      initialAudioSettings: {
        masterMuted: false,
        masterVolume: 0.9,
        commentatorEnabled: true,
        commentatorVolume: 0.9,
        localAiCommentaryEnabled: true,
        crowdVolume: 0.7,
        marbleSfxVolume: 0.16,
      },
      rendererFactory: () => mockGl.renderer,
      neuralTtsOptions: {
        workerFactory: createMockWorker,
      },
    });

    try {
      const scene = createdScenes[0]!;
      const light = scene.children.find(
        (c): c is THREE.Group => c.name.startsWith('stadium-lights') || c.children.some((k) => k instanceof THREE.DirectionalLight),
      );
      const dirLight = light?.children.find(
        (k): k is THREE.DirectionalLight => k instanceof THREE.DirectionalLight,
      );
      const mockShadowTarget = { dispose: vi.fn() } as unknown as THREE.WebGLRenderTarget;
      if (dirLight) {
        dirLight.shadow.map = mockShadowTarget;
      }

      const sceneryInstCountsBefore: Array<{ mesh: THREE.InstancedMesh; initial: number }> = [];
      scene.traverse((obj) => {
        if (
          obj instanceof THREE.InstancedMesh &&
          (obj.name.startsWith('biome-') || obj.name === 'marble-spectator-crowd')
        ) {
          sceneryInstCountsBefore.push({ mesh: obj, initial: obj.count });
        }
      });
      expect(sceneryInstCountsBefore.length).toBeGreaterThan(0);

      expect(mockGl.getPixelRatio()).toBe(1.5);
      expect(mockGl.renderer.shadowMap.enabled).toBe(true);
      const setSizeBeforeNoop = mockGl.setSize.mock.calls.length;

      // Redundant call with identical 'balanced' mode must be a zero-churn no-op
      engine.setPerformanceMode?.('balanced');
      expect(mockGl.setSize.mock.calls.length).toBe(setSizeBeforeNoop);
      expect(mockShadowTarget.dispose).not.toHaveBeenCalled();

      // Switch live to 'performance': DPR <= 1.0, shadow off + disposed, scenery InstancedMesh.count downscaled
      engine.setPerformanceMode?.('performance');
      expect(mockGl.getPixelRatio()).toBe(1);
      expect(mockGl.renderer.shadowMap.enabled).toBe(false);
      expect(mockShadowTarget.dispose).toHaveBeenCalledTimes(1);
      for (const item of sceneryInstCountsBefore) {
        expect(item.mesh.count).toBeLessThanOrEqual(item.initial);
        if (item.initial >= 4) {
          expect(item.mesh.count).toBeLessThan(item.initial);
        }
      }

      // Simulate WebGL context lost during runtime & live preset toggle: must not throw or call render/setSize
      const sizeCallsAtContextLoss = mockGl.setSize.mock.calls.length;
      const renderCallsAtContextLoss = mockGl.render.mock.calls.length;
      const lostEvent = new Event('webglcontextlost', { cancelable: true });
      mockGl.canvas.dispatchEvent(lostEvent);
      expect(lostEvent.defaultPrevented).toBe(true);
      mockGl.setContextLost(true);

      expect(() => engine.setPerformanceMode?.('balanced')).not.toThrow();
      expect(() => engine.resize(1024, 576)).not.toThrow();
      expect(mockGl.setSize.mock.calls.length).toBe(sizeCallsAtContextLoss);
      expect(mockGl.render.mock.calls.length).toBe(renderCallsAtContextLoss);
    } finally {
      engine.dispose();
      container.remove();
    }
  });
});
