// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldChampionPodium } from '../../components/WorldChampionPodium';
import { COUNTRIES } from '../../data/countries';
import type { GroupStanding } from '../../types/tournament';
import * as podiumSceneModule from '../podiumScene';
import type { PodiumWinnerEntry } from '../podiumScene';
import type { MarbleTransformSnapshot } from '../raceController';
import { createRaceVisualEffects } from '../visualEffects';

function makeStanding(suffixPoints = 0): GroupStanding {
  return {
    groupId: 'WORLD_CHAMPIONSHIP',
    stage: 'world_championship',
    label: 'World Championship',
    participantCodes: ['IDN', 'JPN', 'BRA'],
    completedRaces: 70,
    totalRaces: 70,
    rows: [
      {
        countryCode: 'IDN',
        rank: 1,
        points: 250 + suffixPoints,
        racesCompleted: 14,
        wins: 5,
        podiums: 9,
        fastestLaps: 4,
        dnfCount: 0,
        bestFinish: 1,
      },
      {
        countryCode: 'JPN',
        rank: 2,
        points: 224,
        racesCompleted: 14,
        wins: 3,
        podiums: 8,
        fastestLaps: 3,
        dnfCount: 0,
        bestFinish: 1,
      },
      {
        countryCode: 'BRA',
        rank: 3,
        points: 205,
        racesCompleted: 14,
        wins: 2,
        podiums: 7,
        fastestLaps: 2,
        dnfCount: 0,
        bestFinish: 1,
      },
    ],
  };
}

const SAMPLE_WINNERS: readonly PodiumWinnerEntry[] = [
  {
    rank: 1,
    countryCode: 'IDN',
    countryName: 'Indonesia',
    racerName: 'Raka Putra',
    flagColors: ['#DC2626', '#FFFFFF'],
    marblePattern: 'split',
    points: 250,
  },
  {
    rank: 2,
    countryCode: 'JPN',
    countryName: 'Japan',
    racerName: 'Haruto Sato',
    flagColors: ['#FFFFFF', '#DC2626'],
    marblePattern: 'band',
    points: 224,
  },
  {
    rank: 3,
    countryCode: 'BRA',
    countryName: 'Brazil',
    racerName: 'Lucas Silva',
    flagColors: ['#16A34A', '#FACC15', '#1D4ED8'],
    marblePattern: 'tri',
    points: 205,
  },
];

describe('Sprint 14 — Debugging & Bughunter Performance & Lifecycle Audit', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('caps 22-marble Visual FX over 600 frames (10-lap stress) at <= 2 draw calls with zero buffer reallocation', () => {
    const participants = COUNTRIES.slice(0, 22).map((country) => ({
      code: country.code,
      primaryColor: country.flagColors[0],
      secondaryColor: country.flagColors[1],
    }));

    const fx = createRaceVisualEffects({ participants });
    expect(fx.group.children.length).toBe(2);

    const sparkMesh = fx.group.getObjectByName('collision-sparks-pool') as THREE.Points;
    const trailsMesh = fx.group.getObjectByName('marble-trails-pool') as THREE.Mesh;

    const sparkPosAttr = sparkMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const sparkColAttr = sparkMesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const trailPosAttr = trailsMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const trailColAttr = trailsMesh.geometry.getAttribute('color') as THREE.BufferAttribute;

    const initSparkPos = sparkPosAttr.array;
    const initSparkCol = sparkColAttr.array;
    const initTrailPos = trailPosAttr.array;
    const initTrailCol = trailColAttr.array;

    const transforms: MarbleTransformSnapshot[] = participants.map((p, idx) => ({
      code: p.code,
      position: [idx * 0.6, 5, 0],
      quaternion: [0, 0, 0, 1],
      velocity: [0, 0, 15.0],
      sampleT: 0.3,
      status: 'racing',
      isStuck: false,
    }));

    for (let frame = 0; frame < 600; frame += 1) {
      if (frame % 15 === 0) {
        fx.emitImpactSparks([frame % 5, 4, frame * 0.05], 9.5, '#DC2626');
      }

      for (let i = 0; i < transforms.length; i += 1) {
        const cur = transforms[i]!;
        transforms[i] = {
          ...cur,
          position: [cur.position[0], cur.position[1], cur.position[2] + 0.25],
        };
      }

      fx.update(1 / 60, transforms, participants[0]!.code, true);
      const stats = fx.getStats();
      expect(stats.maxDrawCalls).toBe(2);
      expect(stats.activeDrawCalls).toBeLessThanOrEqual(2);
    }

    expect(fx.getStats().activeTrailCount).toBe(22);
    expect(fx.getStats().activeDrawCalls).toBe(2);

    expect(sparkPosAttr.array).toBe(initSparkPos);
    expect(sparkColAttr.array).toBe(initSparkCol);
    expect(trailPosAttr.array).toBe(initTrailPos);
    expect(trailColAttr.array).toBe(initTrailCol);

    for (let v = 0; v < trailPosAttr.count; v += 1) {
      expect(Number.isFinite(trailPosAttr.getX(v))).toBe(true);
      expect(Number.isFinite(trailPosAttr.getY(v))).toBe(true);
      expect(Number.isFinite(trailPosAttr.getZ(v))).toBe(true);
    }

    fx.dispose();
    expect(fx.getStats().disposed).toBe(true);
    expect(fx.getStats().activeDrawCalls).toBe(0);
  });

  it('cancels RAF, disconnects observers/listeners, disposes WebGLRenderer, and ignores stale post-dispose ticks', () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 640 });
    Object.defineProperty(container, 'clientHeight', { value: 360 });
    document.body.appendChild(container);

    const canvas = document.createElement('canvas');
    const mockRender = vi.fn();
    const mockRenderListsDispose = vi.fn();
    const mockRendererDispose = vi.fn();
    const mockForceContextLoss = vi.fn();

    const mockRenderer = {
      domElement: canvas,
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      setPixelRatio: vi.fn(),
      setSize: vi.fn(),
      render: mockRender,
      renderLists: { dispose: mockRenderListsDispose },
      dispose: mockRendererDispose,
      forceContextLoss: mockForceContextLoss,
    } as unknown as THREE.WebGLRenderer;

    let nextRafHandle = 100;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = ++nextRafHandle;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafCallbacks.delete(id);
    });

    const disconnectSpy = vi.fn();
    const observeSpy = vi.fn();
    const origResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class MockResizeObserver {
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    } as unknown as typeof ResizeObserver;

    try {
      const controller = podiumSceneModule.createPodiumScene({
        container,
        winners: SAMPLE_WINNERS,
        rendererFactory: () => mockRenderer,
      });

      expect(controller).not.toBeNull();
      expect(controller!.isDisposed()).toBe(false);
      expect(container.contains(canvas)).toBe(true);
      expect(observeSpy).toHaveBeenCalledWith(container);
      expect(mockRender).toHaveBeenCalledTimes(1);

      // Simulate two live RAF ticks
      const tick1Id = Array.from(rafCallbacks.keys())[0]!;
      const tick1Cb = rafCallbacks.get(tick1Id)!;
      rafCallbacks.delete(tick1Id);
      tick1Cb(performance.now() + 16);
      expect(mockRender).toHaveBeenCalledTimes(2);

      const tick2Id = Array.from(rafCallbacks.keys())[0]!;
      const tick2Cb = rafCallbacks.get(tick2Id)!;

      // Capture active handle and dispose
      controller!.dispose();
      expect(controller!.isDisposed()).toBe(true);
      expect(cancelSpy).toHaveBeenCalledWith(tick2Id);
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
      expect(mockRenderListsDispose).toHaveBeenCalledTimes(1);
      expect(mockRendererDispose).toHaveBeenCalledTimes(1);
      expect(mockForceContextLoss).toHaveBeenCalledTimes(1);
      expect(container.contains(canvas)).toBe(false);

      // Calling a stale RAF callback after dispose must NOT render anything
      tick2Cb(performance.now() + 32);
      expect(mockRender).toHaveBeenCalledTimes(2);

      // Idempotent second dispose
      controller!.dispose();
      expect(mockRendererDispose).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.ResizeObserver = origResizeObserver;
      container.remove();
    }
  });

  it('automatically disposes podium scene on pagehide navigation', () => {
    const container = document.createElement('div');
    const canvas = document.createElement('canvas');
    const mockRendererDispose = vi.fn();
    const mockRenderer = {
      domElement: canvas,
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      setPixelRatio: vi.fn(),
      setSize: vi.fn(),
      render: vi.fn(),
      renderLists: { dispose: vi.fn() },
      dispose: mockRendererDispose,
      forceContextLoss: vi.fn(),
    } as unknown as THREE.WebGLRenderer;

    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const controller = podiumSceneModule.createPodiumScene({
      container,
      winners: SAMPLE_WINNERS,
      rendererFactory: () => mockRenderer,
    });

    expect(controller).not.toBeNull();
    window.dispatchEvent(new Event('pagehide'));
    expect(controller!.isDisposed()).toBe(true);
    expect(mockRendererDispose).toHaveBeenCalledTimes(1);
  });

  it('does not recreate 3D podium on equivalent parent re-renders and disposes cleanly on unmount', () => {
    const disposeSpy = vi.fn();
    const createSpy = vi.spyOn(podiumSceneModule, 'createPodiumScene').mockReturnValue({
      resize: vi.fn(),
      isDisposed: () => false,
      dispose: disposeSpy,
    });

    const { rerender, unmount } = render(
      <WorldChampionPodium
        worldChampionshipStanding={makeStanding(0)}
        championCode="IDN"
        racerRoster={{ IDN: 'Raka Putra', JPN: 'Haruto Sato', BRA: 'Lucas Silva' }}
      />,
    );

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(disposeSpy).not.toHaveBeenCalled();

    // Parent re-renders with fresh objects whose top-3 podium data is identical
    rerender(
      <WorldChampionPodium
        worldChampionshipStanding={makeStanding(0)}
        championCode="IDN"
        racerRoster={{ IDN: 'Raka Putra', JPN: 'Haruto Sato', BRA: 'Lucas Silva' }}
      />,
    );

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(disposeSpy).not.toHaveBeenCalled();

    // Unmounting disposes the 3D podium controller cleanly
    unmount();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });
});
