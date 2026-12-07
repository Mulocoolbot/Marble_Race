import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAssetPreloader,
  resetAssetPreloaderForTest,
  type PersistentAssetManifest,
} from '../assetPreloader';
import { getTrackForRound } from '../../racing3d/tracks';

describe('Sprint 23 — 2-Stage Background Asset Preloader & Persistent Browser Cache', () => {
  afterEach(() => {
    resetAssetPreloaderForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('schedules Stage 1 silently after 1.5s + requestIdleCallback without blocking and cancels cleanly on unmount', async () => {
    vi.useFakeTimers();

    const idleCallbacks: Array<() => void> = [];
    const requestIdleMock = vi.fn((cb: () => void) => {
      idleCallbacks.push(cb);
      return idleCallbacks.length;
    });
    const cancelIdleMock = vi.fn();

    vi.stubGlobal('requestIdleCallback', requestIdleMock);
    vi.stubGlobal('cancelIdleCallback', cancelIdleMock);

    const loadThree = vi.fn(async () => ({}));
    const initRapier = vi.fn(async () => {});
    const initKokoro = vi.fn(async () => true);
    const initLlm = vi.fn(async () => true);
    const writeManifest = vi.fn(async () => {});

    const preloader = createAssetPreloader({
      loadThree,
      initRapier,
      initKokoro,
      initLlm,
      readManifest: async () => null,
      writeManifest,
      isE2eMockMode: () => false,
    });

    const cancel = preloader.scheduleStage1Preload({ delayMs: 1500, enableLocalLlm: true });
    expect(loadThree).not.toHaveBeenCalled();

    // Unmount before 1.5s cancels timer cleanly
    cancel();
    await vi.advanceTimersByTimeAsync(2000);
    expect(loadThree).not.toHaveBeenCalled();
    expect(initKokoro).not.toHaveBeenCalled();

    // Re-schedule and let 1.5s + requestIdleCallback fire
    preloader.scheduleStage1Preload({ delayMs: 1500, enableLocalLlm: true });
    await vi.advanceTimersByTimeAsync(1500);
    expect(requestIdleMock).toHaveBeenCalledTimes(1);
    expect(loadThree).not.toHaveBeenCalled();

    idleCallbacks[0]?.();
    await vi.waitFor(() => {
      expect(preloader.getSnapshot().stage1Status).toBe('ready');
    });

    expect(loadThree).toHaveBeenCalledTimes(1);
    expect(initRapier).toHaveBeenCalledTimes(1);
    expect(initKokoro).toHaveBeenCalledTimes(1);
    expect(initLlm).toHaveBeenCalledTimes(1);
    expect(writeManifest).toHaveBeenCalledTimes(1);
    expect(preloader.getSnapshot().summaryLabel).toBe('Broadcast Assets: Ready');
    preloader.dispose();
  });

  it('tracks live Caching XX% progress, persists manifest, and skips Local LLM when disabled', async () => {
    const manifestStore: { current: PersistentAssetManifest | null } = { current: null };
    let resolveKokoro!: (ok: boolean) => void;
    const kokoroGate = new Promise<boolean>((resolve) => {
      resolveKokoro = resolve;
    });

    const snapshots: string[] = [];
    const preloader = createAssetPreloader({
      loadThree: async () => ({}),
      initRapier: async () => {},
      initKokoro: async (onProgress) => {
        onProgress(50);
        return kokoroGate;
      },
      initLlm: vi.fn(async () => true),
      readManifest: async () => manifestStore.current,
      writeManifest: async (m) => {
        manifestStore.current = m;
      },
      isE2eMockMode: () => false,
    });

    const unsub = preloader.subscribe((snap) => {
      snapshots.push(snap.summaryLabel);
    });

    const runPromise = preloader.startStage1Preload({ enableLocalLlm: false });
    await vi.waitFor(() => {
      expect(preloader.getSnapshot().stage1Status).toBe('caching');
    });
    expect(preloader.getSnapshot().summaryLabel).toMatch(/^Broadcast Assets: Caching \d+%$/);

    resolveKokoro(true);
    const finalSnap = await runPromise;
    expect(finalSnap.stage1Status).toBe('ready');
    expect(finalSnap.summaryLabel).toBe('Broadcast Assets: Ready');
    expect(finalSnap.assets.llm.status).toBe('skipped');
    expect(manifestStore.current?.cachedKeys.kokoro).toBeGreaterThan(0);
    expect(manifestStore.current?.cachedKeys.three).toBeGreaterThan(0);
    expect(manifestStore.current?.cachedKeys.rapier).toBeGreaterThan(0);
    expect(snapshots.some((s) => s.startsWith('Broadcast Assets: Caching'))).toBe(true);

    unsub();
    preloader.dispose();

    // Fresh preloader rehydrates persistent cache flags from manifest
    const secondPreloader = createAssetPreloader({
      readManifest: async () => manifestStore.current,
    });
    await vi.waitFor(() => {
      expect(secondPreloader.getSnapshot().assets.kokoro.cachedPersistent).toBe(true);
    });
    secondPreloader.dispose();
  });

  it('executes Stage 2 prewarmRaceAssets for 22 participant flags, track spline, and LiveRacePage chunk', async () => {
    const preloadFlags = vi.fn(async () => {});
    const sampleTrack = vi.fn();
    const prefetchLiveRaceChunk = vi.fn(async () => ({}));

    const preloader = createAssetPreloader({
      preloadFlags,
      sampleTrack,
      prefetchLiveRaceChunk,
      readManifest: async () => null,
    });

    const track = getTrackForRound(1);
    const participantCodes = [
      'IDN', 'JPN', 'BRA', 'DEU', 'FRA', 'GBR', 'USA', 'ITA', 'ESP', 'NLD', 'CAN',
      'AUS', 'KOR', 'MEX', 'ARG', 'BEL', 'CHE', 'SWE', 'NOR', 'POL', 'PRT', 'TUR',
    ];

    const prep = await preloader.prewarmRaceAssets({
      race: { id: 'round-1', globalRound: 1, trackId: track.id },
      participantCodes,
    });

    expect(prep.status).toBe('ready');
    expect(prep.flagsTotal).toBe(22);
    expect(prep.flagsReady).toBe(22);
    expect(prep.trackSampled).toBe(true);
    expect(preloadFlags).toHaveBeenCalledWith(participantCodes);
    expect(sampleTrack).toHaveBeenCalledTimes(1);
    expect(prefetchLiveRaceChunk).toHaveBeenCalledTimes(1);
    preloader.dispose();
  });
});
