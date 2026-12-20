import { getAudioMasterBus } from './audioMasterBus';
import {
  createBrowserSpeechSink,
  type CommentatorSpeechSink,
  type SpeechSynthesisOptions,
  type VoiceFallbackReason,
} from './commentatorEngine';
import type {
  KokoroWorkerInboundMessage,
  KokoroWorkerInitCandidate,
  KokoroWorkerOutboundMessage,
} from './kokoroTtsWorker';
import type { CommentatorAudioPlaybackHandle, RaceAudioEngine } from './raceAudioEngine';
import {
  getSharedWasmWorkQueue,
  resetSharedWasmWorkQueueForTest,
  type WasmWorkQueue,
} from './wasmWorkQueue';

export type KokoroVoiceId =
  | 'am_michael'
  | 'bm_george'
  | 'af_heart'
  | 'bf_emma'
  | 'af_bella'
  | 'am_adam';

export type NeuralTtsBackend = 'webgpu' | 'wasm' | 'speech_synthesis' | 'none';

export type NeuralTtsStatus = 'idle' | 'loading' | 'ready' | 'fallback' | 'error';

export interface NeuralTtsLoadProgress {
  readonly status: NeuralTtsStatus;
  readonly backend: NeuralTtsBackend;
  readonly progressPercent: number;
  readonly message: string;
  readonly file?: string;
}

export interface KokoroGeneratedAudio {
  readonly audio: Float32Array;
  readonly sampling_rate: number;
}

export interface KokoroTtsInstance {
  generate(
    text: string,
    options?: { readonly voice?: string; readonly speed?: number },
  ): Promise<KokoroGeneratedAudio>;
}

export type KokoroModelLoader = (
  modelId: string,
  options: {
    readonly dtype: 'q8' | 'q4' | 'fp32';
    readonly device: 'webgpu' | 'wasm';
    readonly progress_callback?: (info: Record<string, unknown>) => void;
  },
) => Promise<KokoroTtsInstance>;

export interface WorkerLike {
  postMessage(message: KokoroWorkerInboundMessage): void;
  addEventListener(
    type: 'message' | 'error',
    listener: (event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void,
  ): void;
  removeEventListener(
    type: 'message' | 'error',
    listener: (event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void,
  ): void;
  terminate(): void;
}

export interface NeuralTtsEngineOptions {
  readonly audioEngine?: Pick<RaceAudioEngine, 'playCommentatorPcm' | 'unlock'>;
  readonly fallbackSink?: CommentatorSpeechSink;
  readonly loader?: KokoroModelLoader;
  readonly workerFactory?: () => WorkerLike;
  readonly useWorker?: boolean;
  readonly modelId?: string;
  readonly preferWebGpu?: boolean;
  readonly loadTimeoutMs?: number;
  readonly synthesisTimeoutMs?: number;
  readonly wasmQueue?: WasmWorkQueue;
  readonly onProgress?: (progress: NeuralTtsLoadProgress) => void;
}

export interface NeuralTtsCacheState {
  readonly warm: boolean;
  readonly backend: NeuralTtsBackend;
  readonly workerActive: boolean;
}

export interface NeuralTtsEngineDisposeOptions {
  readonly preserveActivePlayback?: boolean;
}

export interface NeuralTtsEngine {
  initialize(
    onProgress?: (progress: NeuralTtsLoadProgress) => void,
    signal?: AbortSignal,
  ): Promise<NeuralTtsLoadProgress>;
  getProgress(): NeuralTtsLoadProgress;
  getBackend(): NeuralTtsBackend;
  attachOptions?(options: Pick<NeuralTtsEngineOptions, 'audioEngine' | 'onProgress'>): void;
  asSpeechSink(): CommentatorSpeechSink;
  dispose(options?: NeuralTtsEngineDisposeOptions): void;
}

export const DEFAULT_KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const DEFAULT_SYNTHESIS_TIMEOUT_MS = 4_000;
const DEFAULT_LOAD_TIMEOUT_MS = 18_000;
const PLAYBACK_WATCHDOG_MARGIN_MS = 2_500;

let cachedSharedInstance: KokoroTtsInstance | null = null;
let cachedSharedBackend: 'webgpu' | 'wasm' | null = null;
let cachedSharedModelId: string | null = null;
let sharedMainInitPromise: Promise<{
  readonly instance: KokoroTtsInstance;
  readonly backend: 'webgpu' | 'wasm';
} | null> | null = null;

let sharedWorker: WorkerLike | null = null;
let sharedWorkerBackend: 'webgpu' | 'wasm' | null = null;
let sharedWorkerModelId: string | null = null;
let sharedWorkerInitPromise: Promise<'webgpu' | 'wasm'> | null = null;
let workerRequestSeq = 0;
let globalNeuralTtsSingleton: NeuralTtsEngine | null = null;

export function getNeuralTtsCacheState(): NeuralTtsCacheState {
  if (sharedWorker && sharedWorkerBackend) {
    return { warm: true, backend: sharedWorkerBackend, workerActive: true };
  }
  if (cachedSharedInstance && cachedSharedBackend) {
    return { warm: true, backend: cachedSharedBackend, workerActive: false };
  }
  return { warm: false, backend: 'none', workerActive: false };
}

export function resetNeuralTtsCacheForTest(): void {
  if (globalNeuralTtsSingleton) {
    globalNeuralTtsSingleton.dispose();
    globalNeuralTtsSingleton = null;
  }
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      // ignore terminate errors in test cleanup
    }
  }
  sharedWorker = null;
  sharedWorkerBackend = null;
  sharedWorkerModelId = null;
  sharedWorkerInitPromise = null;
  cachedSharedInstance = null;
  cachedSharedBackend = null;
  cachedSharedModelId = null;
  sharedMainInitPromise = null;
  workerRequestSeq = 0;
  resetSharedWasmWorkQueueForTest();
}

function estimateMutedSpeechMs(text: string, speed = 1): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const clampedSpeed = Math.max(0.75, Math.min(1.4, speed));
  return Math.max(1800, Math.min(7200, Math.round((words * 330 + 650) / clampedSpeed)));
}

function computePcmWatchdogMs(samplesLength: number, sampleRate: number): number {
  const safeRate = Math.max(8000, Math.min(96000, Math.round(sampleRate || 24000)));
  const audioMs = Math.ceil((samplesLength / safeRate) * 1000);
  return Math.max(2000, audioMs + PLAYBACK_WATCHDOG_MARGIN_MS);
}

async function detectWebGpuSupport(): Promise<boolean> {
  const nav = globalThis.navigator as
    | (Navigator & { readonly gpu?: { requestAdapter?: () => Promise<unknown> } })
    | undefined;
  if (!nav || !nav.gpu || typeof nav.gpu.requestAdapter !== 'function') {
    return false;
  }
  try {
    const adapter = await nav.gpu.requestAdapter();
    return adapter !== null && adapter !== undefined;
  } catch {
    return false;
  }
}

function detectWasmSupport(): boolean {
  return typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';
}

function normalizeProgressPercent(info: Record<string, unknown>): number | null {
  const rawProgress = info.progress;
  if (typeof rawProgress === 'number' && Number.isFinite(rawProgress)) {
    return Math.max(0, Math.min(100, rawProgress));
  }
  const loaded = info.loaded;
  const total = info.total;
  if (
    typeof loaded === 'number' &&
    typeof total === 'number' &&
    Number.isFinite(loaded) &&
    Number.isFinite(total) &&
    total > 0
  ) {
    return Math.max(0, Math.min(100, (loaded / total) * 100));
  }
  return null;
}

async function configureBrowserCacheOnMain(): Promise<void> {
  try {
    const transformers = await import('@huggingface/transformers');
    if (transformers.env) {
      transformers.env.useBrowserCache = true;
      transformers.env.allowLocalModels = false;
    }
  } catch {
    // Ignore if unavailable
  }
}

async function defaultKokoroLoader(
  modelId: string,
  options: {
    readonly dtype: 'q8' | 'q4' | 'fp32';
    readonly device: 'webgpu' | 'wasm';
    readonly progress_callback?: (info: Record<string, unknown>) => void;
  },
): Promise<KokoroTtsInstance> {
  await configureBrowserCacheOnMain();
  const { KokoroTTS } = await import('kokoro-js');
  const instance = await KokoroTTS.from_pretrained(modelId, {
    dtype: options.dtype,
    device: options.device,
    progress_callback: options.progress_callback
      ? (info) => options.progress_callback?.(info as unknown as Record<string, unknown>)
      : undefined,
  });
  return {
    generate: (text, genOpts) =>
      instance.generate(text, {
        voice: genOpts?.voice as Parameters<typeof instance.generate>[1] extends infer O
          ? O extends { voice?: infer V }
            ? V
            : never
          : never,
        speed: genOpts?.speed,
      }),
  };
}

function createDefaultKokoroWorker(): WorkerLike {
  return new Worker(new URL('./kokoroTtsWorker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

export function createNeuralTtsEngine(options: NeuralTtsEngineOptions = {}): NeuralTtsEngine {
  const modelId = options.modelId ?? DEFAULT_KOKORO_MODEL_ID;
  const fallbackSink = options.fallbackSink ?? createBrowserSpeechSink();
  const loadTimeoutMs = options.loadTimeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;
  const synthesisTimeoutMs = Math.max(500, options.synthesisTimeoutMs ?? DEFAULT_SYNTHESIS_TIMEOUT_MS);
  const wasmQueue = options.wasmQueue ?? getSharedWasmWorkQueue();
  const useCustomLoader = Boolean(options.loader);
  const canUseWorker =
    !useCustomLoader &&
    options.useWorker !== false &&
    (typeof options.workerFactory === 'function' || typeof Worker === 'function');

  let activeWorker: WorkerLike | null =
    !useCustomLoader && sharedWorker && sharedWorkerBackend && sharedWorkerModelId === modelId
      ? sharedWorker
      : null;
  let instance: KokoroTtsInstance | null =
    !useCustomLoader && cachedSharedModelId === modelId ? cachedSharedInstance : null;
  let backend: NeuralTtsBackend = activeWorker
    ? sharedWorkerBackend!
    : instance && cachedSharedBackend
      ? cachedSharedBackend
      : fallbackSink.isSupported()
        ? 'speech_synthesis'
        : 'none';
  let status: NeuralTtsStatus = activeWorker || instance ? 'ready' : 'idle';
  let currentProgress: NeuralTtsLoadProgress = {
    status,
    backend,
    progressPercent: status === 'ready' ? 100 : 0,
    message:
      status === 'ready'
        ? `Kokoro-82M Neural Voice ready (${backend.toUpperCase()})`
        : 'Standing by to initialize neural commentator voice',
  };

  let initPromise: Promise<NeuralTtsLoadProgress> | null = null;
  let disposed = false;
  let speechToken = 0;
  let activeWorkerReqId: number | null = null;
  let activeWorkerCleanup: (() => void) | null = null;
  let activePlayback: CommentatorAudioPlaybackHandle | null = null;
  let activeTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = (): void => {
    if (activeTimer !== null) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
  };

  const cancelInFlightWorkerRequest = (): void => {
    if (activeWorkerCleanup) {
      activeWorkerCleanup();
      activeWorkerCleanup = null;
    }
    if (activeWorker && activeWorkerReqId !== null) {
      try {
        activeWorker.postMessage({ type: 'cancel', requestId: activeWorkerReqId });
      } catch {
        // ignore worker postMessage errors on cancel
      }
      activeWorkerReqId = null;
    }
  };

  const stopPlayback = (): void => {
    clearTimer();
    cancelInFlightWorkerRequest();
    if (activePlayback) {
      activePlayback.stop();
      activePlayback = null;
    }
    fallbackSink.cancel();
  };

  let attachedAudioEngine: Pick<RaceAudioEngine, 'playCommentatorPcm' | 'unlock'> | undefined =
    options.audioEngine;
  let attachedOnProgress: ((progress: NeuralTtsLoadProgress) => void) | undefined =
    options.onProgress;

  const emitProgress = (
    next: NeuralTtsLoadProgress,
    extraListener?: (progress: NeuralTtsLoadProgress) => void,
  ): void => {
    currentProgress = next;
    status = next.status;
    backend = next.backend;
    attachedOnProgress?.(next);
    extraListener?.(next);
  };

  const resolveFallbackBackend = (): NeuralTtsBackend =>
    fallbackSink.isSupported() ? 'speech_synthesis' : 'none';

  const loadWithTimeout = async (
    loader: KokoroModelLoader,
    device: 'webgpu' | 'wasm',
    dtype: 'q8' | 'q4' | 'fp32',
    extraListener?: (progress: NeuralTtsLoadProgress) => void,
    signal?: AbortSignal,
  ): Promise<KokoroTtsInstance> => {
    if (signal?.aborted) {
      throw new Error('Neural TTS loading aborted');
    }

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timerId = setTimeout(() => {
        reject(new Error(`Kokoro-82M load timed out after ${loadTimeoutMs}ms`));
      }, loadTimeoutMs);
    });

    const abortPromise = signal
      ? new Promise<never>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(new Error('Neural TTS loading aborted')),
            { once: true },
          );
        })
      : null;

    const loadTask = loader(modelId, {
      device,
      dtype,
      progress_callback: (info) => {
        if (disposed || signal?.aborted) return;
        const pct = normalizeProgressPercent(info);
        const fileName = typeof info.file === 'string' ? info.file : undefined;
        const scaled = pct === null ? currentProgress.progressPercent : 12 + pct * 0.83;
        emitProgress(
          {
            status: 'loading',
            backend: device,
            progressPercent: Math.round(Math.max(5, Math.min(95, scaled))),
            message: `Loading Kokoro-82M (${device.toUpperCase()} ${dtype.toUpperCase()})...`,
            file: fileName,
          },
          extraListener,
        );
      },
    });

    try {
      const racers: Promise<KokoroTtsInstance>[] = [loadTask, timeoutPromise];
      if (abortPromise) racers.push(abortPromise);
      return await Promise.race(racers);
    } finally {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    }
  };

  const raceInitWithCallerAbort = async (
    promise: Promise<'webgpu' | 'wasm'>,
    worker: WorkerLike,
    signal?: AbortSignal,
  ): Promise<'webgpu' | 'wasm'> => {
    if (!signal) {
      const resolved = await promise;
      activeWorker = worker;
      return resolved;
    }
    if (signal.aborted) {
      throw new Error('Neural TTS worker loading aborted');
    }
    let abortHandler: (() => void) | null = null;
    const abortRace = new Promise<never>((_resolve, reject) => {
      abortHandler = () => reject(new Error('Neural TTS worker loading aborted'));
      signal.addEventListener('abort', abortHandler, { once: true });
    });
    try {
      const resolved = await Promise.race([promise, abortRace]);
      activeWorker = worker;
      return resolved;
    } finally {
      if (abortHandler) {
        signal.removeEventListener('abort', abortHandler);
      }
    }
  };

  const initWorkerBackend = async (
    candidates: ReadonlyArray<KokoroWorkerInitCandidate>,
    extraListener?: (progress: NeuralTtsLoadProgress) => void,
    signal?: AbortSignal,
  ): Promise<'webgpu' | 'wasm'> => {
    if (sharedWorker && sharedWorkerBackend && sharedWorkerModelId === modelId) {
      activeWorker = sharedWorker;
      return sharedWorkerBackend;
    }

    if (sharedWorkerInitPromise && sharedWorker && sharedWorkerModelId === modelId) {
      return raceInitWithCallerAbort(sharedWorkerInitPromise, sharedWorker, signal);
    }

    if (signal?.aborted) {
      throw new Error('Neural TTS worker loading aborted');
    }

    if (!sharedWorker) {
      sharedWorker = (options.workerFactory ?? createDefaultKokoroWorker)();
      sharedWorkerModelId = modelId;
    }

    const worker = sharedWorker;
    const reqId = ++workerRequestSeq;

    const initRun = new Promise<'webgpu' | 'wasm'>((resolve, reject) => {
      let timerId: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
      };

      const handleError = () => {
        cleanup();
        reject(new Error('Neural TTS Web Worker failed to initialize'));
      };

      const handleMessage = (event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => {
        if (!('data' in event)) return;
        const msg = event.data;
        if (!msg || msg.requestId !== reqId) return;

        if (msg.type === 'progress') {
          if (disposed || signal?.aborted) return;
          const pct = normalizeProgressPercent(msg.info);
          const fileName = typeof msg.info.file === 'string' ? msg.info.file : undefined;
          const scaled = pct === null ? currentProgress.progressPercent : 12 + pct * 0.83;
          emitProgress(
            {
              status: 'loading',
              backend: msg.device,
              progressPercent: Math.round(Math.max(5, Math.min(95, scaled))),
              message: `Loading Kokoro-82M Worker (${msg.device.toUpperCase()} ${msg.dtype.toUpperCase()})...`,
              file: fileName,
            },
            extraListener,
          );
          return;
        }

        if (msg.type === 'init_done') {
          cleanup();
          sharedWorkerBackend = msg.backend;
          resolve(msg.backend);
          return;
        }

        if (msg.type === 'init_error') {
          cleanup();
          reject(new Error(msg.error));
        }
      };

      timerId = setTimeout(() => {
        cleanup();
        reject(new Error(`Kokoro-82M worker init timed out after ${loadTimeoutMs}ms`));
      }, loadTimeoutMs);

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);

      worker.postMessage({
        type: 'init',
        requestId: reqId,
        modelId,
        candidates,
        allowWebGpu: options.preferWebGpu === true,
      });
    });

    const managedRun = initRun
      .catch((err) => {
        if (sharedWorker === worker && !sharedWorkerBackend) {
          try {
            worker.terminate();
          } catch {
            // ignore
          }
          sharedWorker = null;
          sharedWorkerModelId = null;
        }
        throw err;
      })
      .finally(() => {
        if (sharedWorkerInitPromise === managedRun) {
          sharedWorkerInitPromise = null;
        }
      });

    sharedWorkerInitPromise = managedRun;
    void managedRun.catch(() => {});

    return raceInitWithCallerAbort(managedRun, worker, signal);
  };

  const synthesizeInWorker = (
    worker: WorkerLike,
    text: string,
    voice: string,
    speed: number,
  ): Promise<KokoroGeneratedAudio> => {
    const reqId = ++workerRequestSeq;
    activeWorkerReqId = reqId;

    return new Promise<KokoroGeneratedAudio>((resolve, reject) => {
      let timerId: ReturnType<typeof setTimeout> | null = null;
      let cleanedUp = false;
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (activeWorkerCleanup === cancelAndCleanup) {
          activeWorkerCleanup = null;
        }
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
      };

      const cancelAndCleanup = () => {
        cleanup();
        reject(new Error('Worker synthesis cancelled'));
      };

      activeWorkerCleanup = cancelAndCleanup;

      const handleError = () => {
        cleanup();
        reject(new Error('Worker synthesis error'));
      };

      const handleMessage = (event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => {
        if (!('data' in event)) return;
        const msg = event.data;
        if (!msg || msg.requestId !== reqId) return;

        if (msg.type === 'audio') {
          cleanup();
          resolve({ audio: msg.audio, sampling_rate: msg.samplingRate });
        } else if (msg.type === 'generate_error') {
          cleanup();
          reject(new Error(msg.error));
        }
      };

      timerId = setTimeout(() => {
        cleanup();
        try {
          worker.postMessage({ type: 'cancel', requestId: reqId });
        } catch {
          // ignore worker cancel errors on timeout
        }
        reject(new Error(`Worker synthesis timed out after ${synthesisTimeoutMs}ms`));
      }, synthesisTimeoutMs);

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);
      worker.postMessage({
        type: 'generate',
        requestId: reqId,
        text,
        voice,
        speed,
      });
    });
  };

  const initializeImpl = async (
    extraListener?: (progress: NeuralTtsLoadProgress) => void,
    signal?: AbortSignal,
  ): Promise<NeuralTtsLoadProgress> => {
    if (disposed) {
      return currentProgress;
    }

    if ((activeWorker || instance) && status === 'ready') {
      const readyProgress: NeuralTtsLoadProgress = {
        status: 'ready',
        backend,
        progressPercent: 100,
        message: `Kokoro-82M Neural Voice ready (${backend.toUpperCase()})`,
      };
      emitProgress(readyProgress, extraListener);
      return readyProgress;
    }

    if (initPromise) {
      return initPromise;
    }

    initPromise = (async () => {
      // Deterministic lightweight neural voice synthesis in Playwright E2E mode
      // so headless Chromium exercises real Web Audio PCM routing without downloading 80MB weights.
      if (
        import.meta.env.VITE_E2E_MOCK_AUTH === 'true' &&
        !useCustomLoader &&
        typeof options.workerFactory !== 'function'
      ) {
        const steps: readonly { readonly pct: number; readonly msg: string; readonly delayMs: number }[] = [
          { pct: 25, msg: 'Loading Kokoro-82M (WASM Q8)...', delayMs: 500 },
          { pct: 70, msg: 'Warming neural voice pipeline...', delayMs: 600 },
        ];
        for (const step of steps) {
          if (disposed || signal?.aborted) return currentProgress;
          emitProgress(
            {
              status: 'loading',
              backend: 'wasm',
              progressPercent: step.pct,
              message: step.msg,
            },
            extraListener,
          );
          await new Promise<void>((resolve) => {
            setTimeout(resolve, step.delayMs);
          });
        }
        if (disposed || signal?.aborted) return currentProgress;
        instance = {
          generate: async () => ({
            audio: new Float32Array(2400),
            sampling_rate: 24000,
          }),
        };
        const readyProgress: NeuralTtsLoadProgress = {
          status: 'ready',
          backend: 'wasm',
          progressPercent: 100,
          message: 'Kokoro-82M Neural Voice active (WASM)',
        };
        emitProgress(readyProgress, extraListener);
        return readyProgress;
      }

      const preferWebGpu = options.preferWebGpu ?? false;
      const hasWebGpu = preferWebGpu ? await detectWebGpuSupport() : false;
      const hasWasm = detectWasmSupport();

      if (!hasWebGpu && !hasWasm) {
        const fb = resolveFallbackBackend();
        const fallbackProgress: NeuralTtsLoadProgress = {
          status: 'fallback',
          backend: fb,
          progressPercent: 100,
          message:
            fb === 'speech_synthesis'
              ? 'Using Browser Speech Fallback (WebGPU/WASM unavailable)'
              : 'Subtitle-only Commentary (Audio TTS unavailable)',
        };
        emitProgress(fallbackProgress, extraListener);
        return fallbackProgress;
      }

      const candidates: ReadonlyArray<KokoroWorkerInitCandidate> = hasWebGpu
        ? [
            { device: 'webgpu', dtype: 'q4' },
            { device: 'wasm', dtype: 'q8' },
            { device: 'wasm', dtype: 'q4' },
          ]
        : [
            { device: 'wasm', dtype: 'q8' },
            { device: 'wasm', dtype: 'q4' },
          ];

      // 1. Prefer off-main-thread Web Worker so 60fps 3D physics/rendering stays smooth
      if (canUseWorker) {
        emitProgress(
          {
            status: 'loading',
            backend: candidates[0]!.device,
            progressPercent: 8,
            message: `Initializing Kokoro-82M Worker (${candidates[0]!.device.toUpperCase()})...`,
          },
          extraListener,
        );
        try {
          const workerBackend = await initWorkerBackend(candidates, extraListener, signal);
          if (disposed || signal?.aborted) {
            return currentProgress;
          }
          const readyProgress: NeuralTtsLoadProgress = {
            status: 'ready',
            backend: workerBackend,
            progressPercent: 100,
            message: `Kokoro-82M Neural Voice active (${workerBackend.toUpperCase()} Worker)`,
          };
          emitProgress(readyProgress, extraListener);
          return readyProgress;
        } catch {
          if (disposed || signal?.aborted) {
            return currentProgress;
          }
          // If worker creation/loading fails (and caller did not exclusively require worker),
          // fall through to main-thread loader or speechSynthesis fallback.
        }
      }

      // 2. Main-thread fallback / custom loader path (with shared deduplication for default loader)
      if (!useCustomLoader && sharedMainInitPromise && cachedSharedModelId === modelId) {
        const sharedRes = await sharedMainInitPromise;
        if (sharedRes && !disposed && !signal?.aborted) {
          instance = sharedRes.instance;
          const readyProgress: NeuralTtsLoadProgress = {
            status: 'ready',
            backend: sharedRes.backend,
            progressPercent: 100,
            message: `Kokoro-82M Neural Voice active (${sharedRes.backend.toUpperCase()})`,
          };
          emitProgress(readyProgress, extraListener);
          return readyProgress;
        }
      }

      const loader = options.loader ?? defaultKokoroLoader;
      const runMainLoad = async () => {
        for (const candidate of candidates) {
          if (disposed || signal?.aborted) break;
          emitProgress(
            {
              status: 'loading',
              backend: candidate.device,
              progressPercent: 8,
              message: `Initializing Kokoro-82M (${candidate.device.toUpperCase()} ${candidate.dtype.toUpperCase()})...`,
            },
            extraListener,
          );

          try {
            const loaded = await loadWithTimeout(
              loader,
              candidate.device,
              candidate.dtype,
              extraListener,
              signal,
            );
            if (disposed || signal?.aborted) {
              return null;
            }
            return { instance: loaded, backend: candidate.device };
          } catch {
            // Try next backend / quantization tier
          }
        }
        return null;
      };

      const mainLoadPromise = runMainLoad();
      void mainLoadPromise.catch(() => {});
      if (!useCustomLoader) {
        cachedSharedModelId = modelId;
        sharedMainInitPromise = mainLoadPromise;
      }

      try {
        const loadedRes = await mainLoadPromise;
        if (loadedRes) {
          instance = loadedRes.instance;
          if (!useCustomLoader) {
            cachedSharedInstance = loadedRes.instance;
            cachedSharedBackend = loadedRes.backend;
            cachedSharedModelId = modelId;
          }
          const readyProgress: NeuralTtsLoadProgress = {
            status: 'ready',
            backend: loadedRes.backend,
            progressPercent: 100,
            message: `Kokoro-82M Neural Voice active (${loadedRes.backend.toUpperCase()})`,
          };
          emitProgress(readyProgress, extraListener);
          return readyProgress;
        }
      } finally {
        if (!useCustomLoader && sharedMainInitPromise === mainLoadPromise) {
          sharedMainInitPromise = null;
        }
      }

      if (disposed || signal?.aborted) {
        return currentProgress;
      }

      const fb = resolveFallbackBackend();
      const fallbackProgress: NeuralTtsLoadProgress = {
        status: 'fallback',
        backend: fb,
        progressPercent: 100,
        message:
          fb === 'speech_synthesis'
            ? 'Using Browser Voice Fallback (Kokoro model offline)'
            : 'Subtitle-only Commentary (TTS unavailable)',
      };
      emitProgress(fallbackProgress, extraListener);
      return fallbackProgress;
    })();

    try {
      return await initPromise;
    } finally {
      initPromise = null;
    }
  };

  const playGeneratedPcm = (
    generated: KokoroGeneratedAudio,
    text: string,
    volume: number,
    finish: () => void,
    speechOptions?: SpeechSynthesisOptions,
  ): void => {
    const audioEngine = attachedAudioEngine;
    const handle = audioEngine
      ? audioEngine.playCommentatorPcm(generated.audio, generated.sampling_rate, finish)
      : getAudioMasterBus().playPcm(generated.audio, generated.sampling_rate, volume, finish);

    if (!handle) {
      speechOptions?.onPlaybackStart?.();
      fallbackSink.speak(text, volume, finish, speechOptions);
      return;
    }

    activePlayback = handle;
    speechOptions?.onPlaybackStart?.();
    // Safety watchdog in case Web Audio Context is suspended/locked and onended never fires
    const watchdogMs = computePcmWatchdogMs(generated.audio.length, generated.sampling_rate);
    activeTimer = setTimeout(() => {
      handle.stop();
      finish();
    }, watchdogMs);
  };

  const speechSink: CommentatorSpeechSink = {
    isSupported() {
      return status === 'ready' || fallbackSink.isSupported();
    },
    supportsPlaybackStartCallback() {
      return true;
    },
    getVoiceFallbackReason(): VoiceFallbackReason {
      if (status === 'ready') return null;
      return fallbackSink.getVoiceFallbackReason?.() ?? null;
    },
    getBackend(): NeuralTtsBackend {
      return backend;
    },
    speak(text, volume, onEnd, speechOptions?: SpeechSynthesisOptions) {
      // Never cut off audible playback automatically (Finish-Current-Utterance-First).
      // Only cancel an orphaned, not-yet-playing worker synthesis request to prevent listener leaks.
      if (activePlayback === null && activeWorkerReqId !== null) {
        cancelInFlightWorkerRequest();
        clearTimer();
      }
      const token = ++speechToken;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimer();
        activePlayback = null;
        activeWorkerReqId = null;
        onEnd();
      };

      if (disposed) {
        finish();
        return;
      }

      if (volume <= 0.01) {
        speechOptions?.onPlaybackStart?.();
        activeTimer = setTimeout(
          finish,
          estimateMutedSpeechMs(text, speechOptions?.speed ?? 1.0),
        );
        return;
      }

      const voice = speechOptions?.voiceId ?? 'am_michael';
      const speed = speechOptions?.speed ?? 1.0;

      if (
        status === 'ready' &&
        activeWorker &&
        (attachedAudioEngine || getAudioMasterBus().isSupported())
      ) {
        const worker = activeWorker;
        void wasmQueue
          .enqueue(
            'tts',
            () => synthesizeInWorker(worker, text, voice, speed),
            {
              priority: 1,
              isCancelled: () => disposed || token !== speechToken,
            },
          )
          .then((generated) => {
            if (disposed || token !== speechToken) return;
            playGeneratedPcm(generated, text, volume, finish, speechOptions);
          })
          .catch(() => {
            if (disposed || token !== speechToken) return;
            speechOptions?.onPlaybackStart?.();
            fallbackSink.speak(text, volume, finish, speechOptions);
          });
        return;
      }

      if (status === 'ready' && instance && (attachedAudioEngine || getAudioMasterBus().isSupported())) {
        const tts = instance;
        void wasmQueue
          .enqueue(
            'tts',
            () => tts.generate(text, { voice, speed }),
            {
              priority: 1,
              isCancelled: () => disposed || token !== speechToken,
            },
          )
          .then((generated) => {
            if (disposed || token !== speechToken) return;
            playGeneratedPcm(generated, text, volume, finish, speechOptions);
          })
          .catch(() => {
            if (disposed || token !== speechToken) return;
            speechOptions?.onPlaybackStart?.();
            fallbackSink.speak(text, volume, finish, speechOptions);
          });
        return;
      }

      speechOptions?.onPlaybackStart?.();
      fallbackSink.speak(text, volume, finish, speechOptions);
    },
    cancel() {
      speechToken += 1;
      stopPlayback();
    },
    pause() {
      fallbackSink.pause?.();
    },
    resume() {
      fallbackSink.resume?.();
    },
    dispose() {
      speechToken += 1;
      stopPlayback();
      fallbackSink.dispose?.();
    },
  };

  return {
    initialize: initializeImpl,
    getProgress() {
      return currentProgress;
    },
    getBackend() {
      return backend;
    },
    attachOptions(next) {
      if (next.audioEngine !== undefined) {
        attachedAudioEngine = next.audioEngine;
      }
      if (next.onProgress !== undefined) {
        attachedOnProgress = next.onProgress;
      }
    },
    asSpeechSink() {
      return speechSink;
    },
    dispose(disposeOptions) {
      if (disposeOptions?.preserveActivePlayback) {
        attachedAudioEngine = undefined;
        attachedOnProgress = undefined;
        return;
      }
      if (disposed) return;
      disposed = true;
      speechSink.dispose?.();
    },
  };
}

export function getGlobalNeuralTtsEngine(options: NeuralTtsEngineOptions = {}): NeuralTtsEngine {
  if (!globalNeuralTtsSingleton) {
    globalNeuralTtsSingleton = createNeuralTtsEngine(options);
  } else {
    globalNeuralTtsSingleton.attachOptions?.({
      audioEngine: options.audioEngine,
      onProgress: options.onProgress,
    });
  }
  return globalNeuralTtsSingleton;
}
