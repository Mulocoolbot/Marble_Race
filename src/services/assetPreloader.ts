import { getSharedLlmCommentatorEngine } from '../audio/llmCommentatorEngine';
import { createNeuralTtsEngine } from '../audio/neuralTtsEngine';
import { preloadCountryFlagTextures } from '../racing3d/marbleFactory';
import { getOrSampleTrackSpline } from '../racing3d/trackSpline';
import { getTrackForRace } from '../racing3d/tracks';
import type { CountryCode, RaceRecord } from '../types/tournament';

export const ASSET_CACHE_NAME = 'marble-gp-broadcast-assets-v1';
export const ASSET_MANIFEST_URL = '/__marble_gp_asset_cache_manifest__.json';
export const ASSET_MANIFEST_STORAGE_KEY = 'marble_gp_asset_cache_manifest_v1';

export type AssetItemKey = 'three' | 'rapier' | 'kokoro' | 'llm';
export type AssetItemStatus = 'idle' | 'caching' | 'ready' | 'skipped' | 'error';

export interface AssetItemState {
  readonly status: AssetItemStatus;
  readonly progressPercent: number;
  readonly cachedPersistent: boolean;
}

export type Stage1AssetMap = Readonly<Record<AssetItemKey, AssetItemState>>;

export interface Stage2RacePrepState {
  readonly raceId: string | null;
  readonly trackId: string | null;
  readonly status: 'idle' | 'preparing' | 'ready';
  readonly flagsTotal: number;
  readonly flagsReady: number;
  readonly trackSampled: boolean;
}

export interface AssetPreloaderSnapshot {
  readonly stage1Status: 'idle' | 'caching' | 'ready' | 'partial';
  readonly overallProgressPercent: number;
  readonly summaryLabel: string;
  readonly persistentCacheSupported: boolean;
  readonly assets: Stage1AssetMap;
  readonly stage2: Stage2RacePrepState;
}

export interface PersistentAssetManifest {
  readonly version: number;
  readonly updatedAt: number;
  readonly cachedKeys: Partial<Record<AssetItemKey, number>>;
}

export interface AssetPreloaderDeps {
  readonly loadThree?: () => Promise<unknown>;
  readonly initRapier?: () => Promise<void>;
  readonly initKokoro?: (onProgress: (pct: number) => void) => Promise<boolean>;
  readonly initLlm?: (onProgress: (pct: number) => void) => Promise<boolean>;
  readonly preloadFlags?: (codes: readonly CountryCode[]) => Promise<void>;
  readonly sampleTrack?: (race: Pick<RaceRecord, 'globalRound' | 'trackId'>) => void;
  readonly prefetchLiveRaceChunk?: () => Promise<unknown>;
  readonly readManifest?: () => Promise<PersistentAssetManifest | null>;
  readonly writeManifest?: (manifest: PersistentAssetManifest) => Promise<void>;
  readonly isPersistentCacheSupported?: () => boolean;
  readonly isE2eMockMode?: () => boolean;
}

export interface AssetPreloader {
  getSnapshot(): AssetPreloaderSnapshot;
  subscribe(listener: (snapshot: AssetPreloaderSnapshot) => void): () => void;
  scheduleStage1Preload(options?: {
    readonly delayMs?: number;
    readonly enableLocalLlm?: boolean;
  }): () => void;
  startStage1Preload(options?: {
    readonly enableLocalLlm?: boolean;
  }): Promise<AssetPreloaderSnapshot>;
  prewarmRaceAssets(params: {
    readonly race: Pick<RaceRecord, 'id' | 'globalRound' | 'trackId'>;
    readonly participantCodes: readonly CountryCode[];
  }): Promise<Stage2RacePrepState>;
  dispose(): void;
}

interface IdleCallbackWindow {
  requestIdleCallback?: (cb: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (id: number) => void;
}

function detectPersistentCacheSupport(): boolean {
  const g = globalThis as typeof globalThis & {
    caches?: CacheStorage;
    indexedDB?: IDBFactory;
  };
  return Boolean(g.caches || g.indexedDB || (typeof window !== 'undefined' && window.localStorage));
}

async function defaultReadManifest(): Promise<PersistentAssetManifest | null> {
  try {
    const g = globalThis as typeof globalThis & { caches?: CacheStorage };
    if (g.caches && typeof g.caches.open === 'function') {
      const cache = await g.caches.open(ASSET_CACHE_NAME);
      const res = await cache.match(ASSET_MANIFEST_URL);
      if (res) {
        const parsed = (await res.json()) as PersistentAssetManifest;
        if (parsed && typeof parsed === 'object' && parsed.cachedKeys) {
          return parsed;
        }
      }
    }
  } catch {
    // Fall back to localStorage manifest
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(ASSET_MANIFEST_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistentAssetManifest;
        if (parsed && typeof parsed === 'object' && parsed.cachedKeys) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return null;
}

async function defaultWriteManifest(manifest: PersistentAssetManifest): Promise<void> {
  const serialized = JSON.stringify(manifest);

  try {
    const g = globalThis as typeof globalThis & { caches?: CacheStorage };
    if (g.caches && typeof g.caches.open === 'function' && typeof Response === 'function') {
      const cache = await g.caches.open(ASSET_CACHE_NAME);
      await cache.put(
        ASSET_MANIFEST_URL,
        new Response(serialized, {
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
  } catch {
    // Ignore Cache API write errors
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ASSET_MANIFEST_STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore localStorage quota errors
  }
}

async function defaultInitRapier(): Promise<void> {
  const mod = await import('../racing3d/liveRaceEngine');
  await mod.ensureRapierInit();
}

async function defaultInitKokoro(onProgress: (pct: number) => void): Promise<boolean> {
  const tts = createNeuralTtsEngine({
    preferWebGpu: false,
    onProgress: (p) => {
      onProgress(p.progressPercent);
    },
  });
  try {
    const res = await tts.initialize((p) => onProgress(p.progressPercent));
    return res.status === 'ready';
  } finally {
    tts.dispose();
  }
}

async function defaultInitLlm(onProgress: (pct: number) => void): Promise<boolean> {
  const llm = getSharedLlmCommentatorEngine();
  llm.setEnabled(true);
  const res = await llm.initialize((p) => onProgress(p.progressPercent));
  return res.status === 'ready';
}

function defaultSampleTrack(race: Pick<RaceRecord, 'globalRound' | 'trackId'>): void {
  const track = getTrackForRace(race);
  getOrSampleTrackSpline(track);
}

function computeStage1Summary(
  assets: Stage1AssetMap,
  isRunning: boolean,
): {
  readonly stage1Status: AssetPreloaderSnapshot['stage1Status'];
  readonly overallProgressPercent: number;
  readonly summaryLabel: string;
} {
  const entries = Object.values(assets);
  const activeEntries = entries.filter((e) => e.status !== 'skipped');
  const pool = activeEntries.length > 0 ? activeEntries : entries;

  const totalPct = pool.reduce(
    (sum, item) => sum + (item.status === 'ready' ? 100 : item.progressPercent),
    0,
  );
  const overallProgressPercent = Math.round(totalPct / pool.length);

  const anyCaching = isRunning || pool.some((item) => item.status === 'caching');
  const allReady = pool.every((item) => item.status === 'ready');
  const anyReady = pool.some((item) => item.status === 'ready');
  const allIdle = entries.every((item) => item.status === 'idle');

  if (allReady) {
    return {
      stage1Status: 'ready',
      overallProgressPercent: 100,
      summaryLabel: 'Broadcast Assets: Ready',
    };
  }

  if (anyCaching) {
    return {
      stage1Status: 'caching',
      overallProgressPercent: Math.max(5, Math.min(99, overallProgressPercent)),
      summaryLabel: `Broadcast Assets: Caching ${Math.max(5, Math.min(99, overallProgressPercent))}%`,
    };
  }

  if (allIdle) {
    return {
      stage1Status: 'idle',
      overallProgressPercent: 0,
      summaryLabel: 'Broadcast Assets: Standby',
    };
  }

  return {
    stage1Status: anyReady ? 'partial' : 'idle',
    overallProgressPercent,
    summaryLabel: anyReady
      ? `Broadcast Assets: Ready (${overallProgressPercent}%)`
      : 'Broadcast Assets: Standby',
  };
}

export function createAssetPreloader(deps: AssetPreloaderDeps = {}): AssetPreloader {
  const loadThree = deps.loadThree ?? (() => import('three'));
  const initRapier = deps.initRapier ?? defaultInitRapier;
  const initKokoro = deps.initKokoro ?? defaultInitKokoro;
  const initLlm = deps.initLlm ?? defaultInitLlm;
  const preloadFlags = deps.preloadFlags ?? ((codes) => preloadCountryFlagTextures(codes, 2500));
  const sampleTrack = deps.sampleTrack ?? defaultSampleTrack;
  const prefetchLiveRaceChunk =
    deps.prefetchLiveRaceChunk ?? (() => import('../pages/LiveRacePage'));
  const readManifest = deps.readManifest ?? defaultReadManifest;
  const writeManifest = deps.writeManifest ?? defaultWriteManifest;
  const persistentCacheSupported =
    deps.isPersistentCacheSupported?.() ?? detectPersistentCacheSupport();
  const isE2eMockMode =
    deps.isE2eMockMode ?? (() => import.meta.env.VITE_E2E_MOCK_AUTH === 'true');

  let disposed = false;
  let stage1Promise: Promise<AssetPreloaderSnapshot> | null = null;
  let stage1Running = false;
  let manifestHydrated = false;

  const assets: Record<AssetItemKey, AssetItemState> = {
    three: { status: 'idle', progressPercent: 0, cachedPersistent: false },
    rapier: { status: 'idle', progressPercent: 0, cachedPersistent: false },
    kokoro: { status: 'idle', progressPercent: 0, cachedPersistent: false },
    llm: { status: 'idle', progressPercent: 0, cachedPersistent: false },
  };

  let stage2: Stage2RacePrepState = {
    raceId: null,
    trackId: null,
    status: 'idle',
    flagsTotal: 0,
    flagsReady: 0,
    trackSampled: false,
  };

  const listeners = new Set<(snapshot: AssetPreloaderSnapshot) => void>();

  const buildSnapshot = (): AssetPreloaderSnapshot => {
    const immutableAssets: Stage1AssetMap = {
      three: { ...assets.three },
      rapier: { ...assets.rapier },
      kokoro: { ...assets.kokoro },
      llm: { ...assets.llm },
    };
    const summary = computeStage1Summary(immutableAssets, stage1Running);
    return {
      stage1Status: summary.stage1Status,
      overallProgressPercent: summary.overallProgressPercent,
      summaryLabel: summary.summaryLabel,
      persistentCacheSupported,
      assets: immutableAssets,
      stage2: { ...stage2 },
    };
  };

  const emit = (): void => {
    if (disposed) return;
    const snap = buildSnapshot();
    for (const listener of listeners) {
      listener(snap);
    }
  };

  const hydrateFromManifestOnce = async (): Promise<void> => {
    if (manifestHydrated) return;
    manifestHydrated = true;
    const manifest = await readManifest();
    if (!manifest || disposed) return;
    let changed = false;
    (Object.keys(assets) as AssetItemKey[]).forEach((key) => {
      if (manifest.cachedKeys[key]) {
        assets[key] = {
          ...assets[key],
          cachedPersistent: true,
        };
        changed = true;
      }
    });
    if (changed) {
      emit();
    }
  };

  const persistManifest = async (): Promise<void> => {
    const cachedKeys: Partial<Record<AssetItemKey, number>> = {};
    const now = Date.now();
    (Object.keys(assets) as AssetItemKey[]).forEach((key) => {
      if (assets[key].status === 'ready' || assets[key].cachedPersistent) {
        cachedKeys[key] = now;
      }
    });
    await writeManifest({
      version: 1,
      updatedAt: now,
      cachedKeys,
    });
  };

  const startStage1Preload = async (options?: {
    readonly enableLocalLlm?: boolean;
  }): Promise<AssetPreloaderSnapshot> => {
    if (disposed) return buildSnapshot();

    const enableLlm = options?.enableLocalLlm ?? true;
    if (stage1Promise) {
      await stage1Promise;
      if (!enableLlm || assets.llm.status === 'ready' || assets.llm.status === 'caching') {
        return buildSnapshot();
      }
    }

    const needsRun =
      assets.three.status !== 'ready' ||
      assets.rapier.status !== 'ready' ||
      assets.kokoro.status !== 'ready' ||
      (enableLlm && assets.llm.status !== 'ready');

    if (!needsRun) {
      return buildSnapshot();
    }

    stage1Running = true;
    if (!enableLlm && assets.llm.status === 'idle') {
      assets.llm = { ...assets.llm, status: 'skipped', progressPercent: 0 };
    }
    emit();

    const run = async (): Promise<AssetPreloaderSnapshot> => {
      try {
        await hydrateFromManifestOnce();
        if (disposed) return buildSnapshot();

        // Warm Three.js & Rapier3D WASM in parallel (lightweight browser chunks + physics binary)
        const warmCoreTasks: Promise<void>[] = [];

        if (assets.three.status !== 'ready') {
          assets.three = { ...assets.three, status: 'caching', progressPercent: 15 };
          emit();
          warmCoreTasks.push(
            loadThree()
              .then(() => {
                if (disposed) return;
                assets.three = { status: 'ready', progressPercent: 100, cachedPersistent: true };
                emit();
              })
              .catch(() => {
                if (disposed) return;
                assets.three = { ...assets.three, status: 'error' };
                emit();
              }),
          );
        }

        if (assets.rapier.status !== 'ready') {
          assets.rapier = { ...assets.rapier, status: 'caching', progressPercent: 15 };
          emit();
          warmCoreTasks.push(
            initRapier()
              .then(() => {
                if (disposed) return;
                assets.rapier = { status: 'ready', progressPercent: 100, cachedPersistent: true };
                emit();
              })
              .catch(() => {
                if (disposed) return;
                assets.rapier = { ...assets.rapier, status: 'error' };
                emit();
              }),
          );
        }

        await Promise.all(warmCoreTasks);
        if (disposed) return buildSnapshot();

        // In Playwright E2E mock mode without custom loaders, avoid mutating TTS/LLM network fetches
        if (isE2eMockMode() && !deps.initKokoro && !deps.initLlm) {
          assets.kokoro = { status: 'ready', progressPercent: 100, cachedPersistent: true };
          assets.llm = enableLlm
            ? { status: 'ready', progressPercent: 100, cachedPersistent: true }
            : { status: 'skipped', progressPercent: 0, cachedPersistent: false };
          emit();
          await persistManifest();
          return buildSnapshot();
        }

        // Warm Kokoro-JS WASM (q8) silently in background worker
        if (assets.kokoro.status !== 'ready') {
          assets.kokoro = { ...assets.kokoro, status: 'caching', progressPercent: 10 };
          emit();
          try {
            const ok = await initKokoro((pct) => {
              if (disposed) return;
              assets.kokoro = {
                ...assets.kokoro,
                status: 'caching',
                progressPercent: Math.max(assets.kokoro.progressPercent, Math.min(99, Math.round(pct))),
              };
              emit();
            });
            if (!disposed) {
              assets.kokoro = ok
                ? { status: 'ready', progressPercent: 100, cachedPersistent: true }
                : { ...assets.kokoro, status: 'error' };
              emit();
            }
          } catch {
            if (!disposed) {
              assets.kokoro = { ...assets.kokoro, status: 'error' };
              emit();
            }
          }
        }

        if (disposed) return buildSnapshot();

        // Warm Local Small LLM (q4 WASM) silently in separate worker
        if (enableLlm && assets.llm.status !== 'ready') {
          assets.llm = { ...assets.llm, status: 'caching', progressPercent: 10 };
          emit();
          try {
            const ok = await initLlm((pct) => {
              if (disposed) return;
              assets.llm = {
                ...assets.llm,
                status: 'caching',
                progressPercent: Math.max(assets.llm.progressPercent, Math.min(99, Math.round(pct))),
              };
              emit();
            });
            if (!disposed) {
              assets.llm = ok
                ? { status: 'ready', progressPercent: 100, cachedPersistent: true }
                : { ...assets.llm, status: 'error' };
              emit();
            }
          } catch {
            if (!disposed) {
              assets.llm = { ...assets.llm, status: 'error' };
              emit();
            }
          }
        } else if (!enableLlm && assets.llm.status !== 'ready') {
          assets.llm = { ...assets.llm, status: 'skipped', progressPercent: 0 };
          emit();
        }

        await persistManifest();
        return buildSnapshot();
      } finally {
        stage1Running = false;
        emit();
      }
    };

    stage1Promise = run();
    try {
      return await stage1Promise;
    } finally {
      stage1Promise = null;
    }
  };

  const scheduleStage1Preload = (options?: {
    readonly delayMs?: number;
    readonly enableLocalLlm?: boolean;
  }): (() => void) => {
    if (disposed) return () => {};
    const delayMs = Math.max(0, options?.delayMs ?? 1500);
    const enableLocalLlm = options?.enableLocalLlm ?? true;
    const win =
      typeof window !== 'undefined' ? (window as unknown as IdleCallbackWindow) : undefined;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    const trigger = () => {
      if (cancelled || disposed) return;
      void startStage1Preload({ enableLocalLlm });
    };

    timerId = setTimeout(() => {
      timerId = null;
      if (cancelled || disposed) return;
      if (win && typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(
          () => {
            idleId = null;
            trigger();
          },
          { timeout: 2500 },
        );
      } else {
        trigger();
      }
    }, delayMs);

    return () => {
      cancelled = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (idleId !== null && win && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
        idleId = null;
      }
    };
  };

  const prewarmRaceAssets = async (params: {
    readonly race: Pick<RaceRecord, 'id' | 'globalRound' | 'trackId'>;
    readonly participantCodes: readonly CountryCode[];
  }): Promise<Stage2RacePrepState> => {
    if (disposed) return stage2;

    stage2 = {
      raceId: params.race.id,
      trackId: params.race.trackId ?? `round-${params.race.globalRound}`,
      status: 'preparing',
      flagsTotal: params.participantCodes.length,
      flagsReady: 0,
      trackSampled: false,
    };
    emit();

    try {
      sampleTrack(params.race);
      if (!disposed) {
        stage2 = { ...stage2, trackSampled: true };
        emit();
      }
    } catch {
      // Ignore track sampling errors during pre-warm
    }

    await Promise.allSettled([
      preloadFlags(params.participantCodes),
      prefetchLiveRaceChunk(),
    ]);

    if (!disposed) {
      stage2 = {
        ...stage2,
        status: 'ready',
        flagsReady: params.participantCodes.length,
      };
      emit();
    }
    return { ...stage2 };
  };

  void hydrateFromManifestOnce().catch(() => {});

  return {
    getSnapshot: buildSnapshot,
    subscribe(listener) {
      listeners.add(listener);
      listener(buildSnapshot());
      return () => {
        listeners.delete(listener);
      };
    },
    scheduleStage1Preload,
    startStage1Preload,
    prewarmRaceAssets,
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}

let sharedPreloader: AssetPreloader | null = null;

export function getAssetPreloader(): AssetPreloader {
  if (!sharedPreloader) {
    sharedPreloader = createAssetPreloader();
  }
  return sharedPreloader;
}

export function resetAssetPreloaderForTest(): void {
  if (sharedPreloader) {
    sharedPreloader.dispose();
    sharedPreloader = null;
  }
}
