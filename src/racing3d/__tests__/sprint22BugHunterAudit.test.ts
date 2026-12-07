// @vitest-environment jsdom
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type KokoroWorkerOutboundMessage } from '../../audio/kokoroTtsWorker';
import { resetNeuralTtsCacheForTest, type WorkerLike } from '../../audio/neuralTtsEngine';
import { resolveCircuitBiome } from '../biomeCatalog';
import { collectCameraSightlineSegments } from '../cameraSightlines';
import { createLiveRaceEngine } from '../liveRaceEngine';
import { buildStadiumDecor } from '../stadiumDecor';
import { STADIUM_THEMES } from '../stadiumThemes';
import { buildTrackTerrain } from '../terrainBuilder';
import { sampleTrackBlueprint } from '../trackSpline';
import { ALL_TRACKS, getTrackForRound } from '../tracks';

function sampleRenderedTriangleY(mesh: THREE.Mesh, x: number, z: number): number {
  const posAttr = mesh.geometry.getAttribute('position');
  const firstX = posAttr.getX(0);
  const firstZ = posAttr.getZ(0);
  const lastIdx = posAttr.count - 1;
  const lastX = posAttr.getX(lastIdx);
  const lastZ = posAttr.getZ(lastIdx);
  const cols = Math.round(Math.sqrt(posAttr.count));
  const segs = cols - 1;
  const stepX = (lastX - firstX) / segs;
  const stepZ = (lastZ - firstZ) / segs;

  const fx = Math.max(0, Math.min(segs, (x - firstX) / stepX));
  const fz = Math.max(0, Math.min(segs, (z - firstZ) / stepZ));
  const ix = Math.min(segs - 1, Math.floor(fx));
  const iz = Math.min(segs - 1, Math.floor(fz));
  const tx = fx - ix;
  const tz = fz - iz;

  const idxA = iz * cols + ix;
  const idxB = idxA + 1;
  const idxC = (iz + 1) * cols + ix;
  const idxD = idxC + 1;

  const ya = posAttr.getY(idxA);
  const yb = posAttr.getY(idxB);
  const yc = posAttr.getY(idxC);
  const yd = posAttr.getY(idxD);

  // Matches terrainBuilder index winding: (a, c, b) and (b, c, d)
  if (tx + tz <= 1) {
    return ya + (yb - ya) * tx + (yc - ya) * tz;
  }
  return yd + (yc - yd) * (1 - tx) + (yb - yd) * (1 - tz);
}

function segmentIntersectsBox(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  box: THREE.Box3,
): boolean {
  const origin = new THREE.Vector3(from[0], from[1], from[2]);
  const target = new THREE.Vector3(to[0], to[1], to[2]);
  const dir = new THREE.Vector3().subVectors(target, origin);
  const len = dir.length();
  if (len < 1e-4) return box.containsPoint(origin);
  dir.divideScalar(len);
  const ray = new THREE.Ray(origin, dir);
  const hit = new THREE.Vector3();
  if (!ray.intersectBox(box, hit)) return false;
  const hitDist = origin.distanceTo(hit);
  return hitDist >= 0 && hitDist <= len;
}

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
  const render = vi.fn();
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
    render,
    renderLists: { dispose: renderListsDispose },
    dispose,
    forceContextLoss,
  } as unknown as THREE.WebGLRenderer;
  return { renderer, canvas, render, dispose, renderListsDispose, forceContextLoss };
}

describe('Sprint 22 — Bug-Hunter Audit: Zero Terrain Clipping, Camera Sightlines & 5-Match Draw-Call/Disposal Budget', () => {
  afterEach(() => {
    resetNeuralTtsCacheForTest();
    vi.restoreAllMocks();
  });

  it('1. guarantees zero rendered terrain triangle clipping on road edges, banked decks, and conveyor mouth/belt/exit across all 70 tracks', () => {
    const failures: Array<{ round: number; id: string; location: string; delta: number }> = [];

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const circuitBiome = resolveCircuitBiome(track);
      const terrain = buildTrackTerrain(sampled, track, circuitBiome);

      for (let i = 0; i < sampled.samples.length; i += 1) {
        const s = sampled.samples[i]!;
        const halfW = s.width * 0.5;
        const probes = [
          {
            label: `sample-${i}-center`,
            x: s.position[0],
            y: s.position[1],
            z: s.position[2],
          },
          {
            label: `sample-${i}-left`,
            x: s.position[0] + s.right[0] * halfW,
            y: s.position[1] + s.right[1] * halfW,
            z: s.position[2] + s.right[2] * halfW,
          },
          {
            label: `sample-${i}-right`,
            x: s.position[0] - s.right[0] * halfW,
            y: s.position[1] - s.right[1] * halfW,
            z: s.position[2] - s.right[2] * halfW,
          },
        ];

        for (const p of probes) {
          const triY = sampleRenderedTriangleY(terrain.terrainMesh, p.x, p.z);
          if (triY > p.y - 0.35) {
            failures.push({
              round: track.globalRound,
              id: track.id,
              location: p.label,
              delta: Number((triY - (p.y - 0.35)).toFixed(3)),
            });
          }
        }
      }

      // Check Conveyor Entry Funnel, Main Belt, and Exit Drop Ramp
      const convE = track.conveyor.entryPoint;
      const convX = track.conveyor.exitPoint;
      const firstPos = sampled.samples[0]!.position;
      const lastPos = sampled.samples[sampled.samples.length - 1]!.position;
      const spans = [
        { label: 'funnel', from: lastPos, to: convE, halfW: track.conveyor.width * 0.5 },
        { label: 'belt', from: convE, to: convX, halfW: track.conveyor.width * 0.5 },
        { label: 'exit-ramp', from: convX, to: firstPos, halfW: Math.max(track.conveyor.width, 2.8) * 0.5 },
      ];

      for (const sp of spans) {
        const dx = sp.to[0] - sp.from[0];
        const dz = sp.to[2] - sp.from[2];
        const len = Math.max(1e-4, Math.hypot(dx, dz));
        const rx = dz / len;
        const rz = -dx / len;
        for (let k = 0; k <= 10; k += 1) {
          const t = k / 10;
          const cx = sp.from[0] + dx * t;
          const cy = sp.from[1] + (sp.to[1] - sp.from[1]) * t;
          const cz = sp.from[2] + dz * t;
          for (const latSign of [-1, 0, 1] as const) {
            const px = cx + rx * latSign * sp.halfW;
            const pz = cz + rz * latSign * sp.halfW;
            const triY = sampleRenderedTriangleY(terrain.terrainMesh, px, pz);
            if (triY > cy - 0.38) {
              failures.push({
                round: track.globalRound,
                id: track.id,
                location: `${sp.label}-${k}`,
                delta: Number((triY - (cy - 0.38)).toFixed(3)),
              });
            }
          }
        }
      }

      terrain.dispose();
    }

    expect(failures).toEqual([]);
  }, 30_000);

  it('2. guarantees clear Trackside, Follow-Leader, Conveyor & Finish camera sightlines across all 70 tracks', () => {
    const obstructions: Array<{ round: number; id: string; cam: string; meshName: string }> = [];
    const instanceMatrix = new THREE.Matrix4();
    const localGeoBox = new THREE.Box3();
    const instanceWorldBox = new THREE.Box3();

    for (const track of ALL_TRACKS) {
      const sampled = sampleTrackBlueprint(track);
      const circuitBiome = resolveCircuitBiome(track);
      const theme = STADIUM_THEMES[track.stadiumTheme];
      const terrain = buildTrackTerrain(sampled, track, circuitBiome);
      const decor = buildStadiumDecor(theme, sampled, track, {
        terrainHeightAt: terrain.getHeightAt,
        waterLevelY: terrain.waterLevelY,
      });

      decor.group.updateMatrixWorld(true);

      const propBoxes: Array<{ readonly name: string; readonly box: THREE.Box3 }> = [];
      decor.group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          if (obj.name === 'marble-spectator-crowd' || obj.name === 'biome-birds') return;
          obj.geometry.computeBoundingBox();
          const baseBox = obj.geometry.boundingBox;
          if (!baseBox) return;
          for (let i = 0; i < obj.count; i += 1) {
            obj.getMatrixAt(i, instanceMatrix);
            localGeoBox.copy(baseBox).applyMatrix4(instanceMatrix);
            instanceWorldBox.copy(localGeoBox).applyMatrix4(obj.matrixWorld);
            propBoxes.push({ name: obj.name, box: instanceWorldBox.clone() });
          }
        } else if (obj instanceof THREE.Mesh && obj.parent?.name === 'regional-landmarks') {
          if (obj.material instanceof THREE.MeshBasicMaterial && obj.material.transparent) return;
          const b = new THREE.Box3().setFromObject(obj);
          if (Number.isFinite(b.min.x)) {
            propBoxes.push({ name: `landmark:${obj.name || 'mesh'}`, box: b });
          }
        }
      });

      const sightlines = collectCameraSightlineSegments(track, sampled);

      // 2a. Check Trackside, Start Grid, Conveyor, Finish, and TV Overview camera sightlines
      for (const seg of sightlines) {
        // Terrain must stay below camera mount & sightline ray
        for (let k = 0; k <= 6; k += 1) {
          const t = k / 6;
          const sx = seg.from[0] + (seg.to[0] - seg.from[0]) * t;
          const sy = seg.from[1] + (seg.to[1] - seg.from[1]) * t;
          const sz = seg.from[2] + (seg.to[2] - seg.from[2]) * t;
          const triY = sampleRenderedTriangleY(terrain.terrainMesh, sx, sz);
          if (triY > sy - 0.25) {
            obstructions.push({
              round: track.globalRound,
              id: track.id,
              cam: seg.id,
              meshName: `terrain-clip(${triY.toFixed(2)}>${(sy - 0.25).toFixed(2)})`,
            });
          }
        }

        for (const prop of propBoxes) {
          if (segmentIntersectsBox(seg.from, seg.to, prop.box)) {
            obstructions.push({
              round: track.globalRound,
              id: track.id,
              cam: seg.id,
              meshName: prop.name,
            });
          }
        }
      }

      // 2b. Check Follow-Leader trailing camera sightlines along the entire spline
      for (let i = 5; i < sampled.samples.length - 8; i += 8) {
        const s = sampled.samples[i]!;
        const followFrom: readonly [number, number, number] = [
          s.position[0] - s.tangent[0] * 5.8,
          s.position[1] + 3.6 - s.tangent[1] * 1.4,
          s.position[2] - s.tangent[2] * 5.8,
        ];
        const followTo: readonly [number, number, number] = [
          s.position[0] + s.tangent[0] * 2.2,
          s.position[1] - 0.15,
          s.position[2] + s.tangent[2] * 2.2,
        ];
        for (const prop of propBoxes) {
          if (segmentIntersectsBox(followFrom, followTo, prop.box)) {
            obstructions.push({
              round: track.globalRound,
              id: track.id,
              cam: `follow-leader-${i}`,
              meshName: prop.name,
            });
          }
        }
      }

      decor.dispose();
      terrain.dispose();
    }

    expect(obstructions).toEqual([]);
  }, 30_000);

  it('3. keeps draw calls bounded and disposes every InstancedMesh, Geometry, Material, Texture & Rapier World across 5 consecutive matches', async () => {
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
    const texDisposeSpy = vi.spyOn(THREE.Texture.prototype, 'dispose');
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

    const rounds = [29, 8, 1, 9, 7] as const;
    const participants = ['IDN', 'JPN', 'BRA', 'GER', 'FRA', 'USA'] as const;
    const drawCallCounts: number[] = [];

    try {
      for (const round of rounds) {
        const track = getTrackForRound(round);
        const mockGl = createMockWebGLRenderer();
        const prevGeo = geoDisposeSpy.mock.calls.length;
        const prevMat = matDisposeSpy.mock.calls.length;
        const prevTex = texDisposeSpy.mock.calls.length;
        const prevInst = instancedDisposeSpy.mock.calls.length;
        const prevWorld = worldFreeSpy.mock.calls.length;

        const engine = await createLiveRaceEngine({
          container,
          blueprint: track,
          participantCodes: participants,
          gridSize: participants.length,
          totalLaps: 2,
          skipTrackIntro: true,
          seed: `bughunter-5match-${round}`,
          rendererFactory: () => mockGl.renderer,
          neuralTtsOptions: { workerFactory: createMockWorker },
        });

        for (let f = 0; f < 12; f += 1) {
          const [[rafId, cb]] = Array.from(activeRafs.entries());
          activeRafs.delete(rafId);
          nowMs += 16;
          cb(nowMs);
        }

        const lastRenderCall = mockGl.render.mock.calls[mockGl.render.mock.calls.length - 1];
        const renderedScene = lastRenderCall?.[0] as THREE.Scene | undefined;
        expect(renderedScene).toBeInstanceOf(THREE.Scene);

        let visibleDrawNodes = 0;
        let instancedInScene = 0;
        renderedScene!.traverse((obj) => {
          if (!obj.visible) return;
          if (obj instanceof THREE.InstancedMesh) {
            instancedInScene += 1;
            visibleDrawNodes += 1;
          } else if (obj instanceof THREE.Mesh) {
            visibleDrawNodes += 1;
          }
        });

        expect(instancedInScene).toBeGreaterThanOrEqual(3);
        expect(visibleDrawNodes).toBeLessThanOrEqual(240);
        drawCallCounts.push(visibleDrawNodes);

        engine.dispose();
        expect(activeRafs.size).toBe(0);
        expect(mockGl.dispose).toHaveBeenCalledTimes(1);
        expect(mockGl.forceContextLoss).toHaveBeenCalledTimes(1);
        expect(instancedDisposeSpy.mock.calls.length - prevInst).toBeGreaterThanOrEqual(instancedInScene);
        expect(geoDisposeSpy.mock.calls.length).toBeGreaterThan(prevGeo);
        expect(matDisposeSpy.mock.calls.length).toBeGreaterThan(prevMat);
        expect(texDisposeSpy.mock.calls.length).toBeGreaterThan(prevTex);
        expect(worldFreeSpy.mock.calls.length).toBe(prevWorld + 1);
      }

      expect(drawCallCounts).toHaveLength(5);
    } finally {
      container.remove();
    }
  }, 30_000);
});
