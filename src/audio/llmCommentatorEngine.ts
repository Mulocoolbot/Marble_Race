import {
  DEFAULT_LLM_MODEL_ID,
  resolveSafeLlmDevice,
  type LlmCommentaryRequest,
  type LlmWorkerInboundMessage,
  type LlmWorkerOutboundMessage,
} from './llmCommentatorWorker';
import {
  getSharedWasmWorkQueue,
  resetSharedWasmWorkQueueForTest,
  type WasmWorkQueue,
} from './wasmWorkQueue';

export const DEFAULT_LLM_GENERATION_TIMEOUT_MS = 4_000;
export const DEFAULT_LLM_LOAD_TIMEOUT_MS = 35_000;

export type LlmCommentatorStatus = 'idle' | 'loading' | 'ready' | 'error' | 'disabled';

export interface LlmCommentatorProgress {
  readonly status: LlmCommentatorStatus;
  readonly backend: 'wasm' | 'none';
  readonly progressPercent: number;
  readonly message: string;
  readonly file?: string;
}

export interface LlmWorkerLike {
  postMessage(message: LlmWorkerInboundMessage): void;
  addEventListener(
    type: 'message' | 'error',
    listener: (event: MessageEvent<LlmWorkerOutboundMessage> | Event) => void,
  ): void;
  removeEventListener(
    type: 'message' | 'error',
    listener: (event: MessageEvent<LlmWorkerOutboundMessage> | Event) => void,
  ): void;
  terminate(): void;
}

export interface LlmCommentatorEngineOptions {
  readonly workerFactory?: () => LlmWorkerLike;
  readonly useSharedSingleton?: boolean;
  readonly modelId?: string;
  readonly loadTimeoutMs?: number;
  readonly generationTimeoutMs?: number;
  readonly enabled?: boolean;
  readonly wasmQueue?: WasmWorkQueue;
  readonly onProgress?: (progress: LlmCommentatorProgress) => void;
}

export interface LlmCacheState {
  readonly warm: boolean;
  readonly backend: 'wasm' | 'none';
  readonly workerActive: boolean;
}

export interface LlmGenerationResult {
  readonly text: string;
  readonly elapsedMs: number;
}

export interface LlmCommentatorEngine {
  initialize(
    onProgress?: (progress: LlmCommentatorProgress) => void,
    signal?: AbortSignal,
  ): Promise<LlmCommentatorProgress>;
  generateLine(
    payload: LlmCommentaryRequest,
    options?: { readonly timeoutMs?: number },
  ): Promise<LlmGenerationResult | null>;
  isReady(): boolean;
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
  getProgress(): LlmCommentatorProgress;
  cancelPending(): void;
  dispose(): void;
}

let sharedWorker: LlmWorkerLike | null = null;
let sharedWorkerBackend: 'wasm' | null = null;
let sharedWorkerModelId: string | null = null;
let sharedWorkerInitPromise: Promise<'wasm'> | null = null;
let workerRequestSeq = 0;

let sharedDefaultEngine: LlmCommentatorEngine | null = null;

export function getLlmCommentatorCacheState(): LlmCacheState {
  if (sharedWorker && sharedWorkerBackend) {
    return { warm: true, backend: sharedWorkerBackend, workerActive: true };
  }
  return { warm: false, backend: 'none', workerActive: false };
}

export function resetLlmCommentatorCacheForTest(): void {
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      // Ignore worker termination errors in test cleanup
    }
  }
  sharedWorker = null;
  sharedWorkerBackend = null;
  sharedWorkerModelId = null;
  sharedWorkerInitPromise = null;
  sharedDefaultEngine = null;
  workerRequestSeq = 0;
  resetSharedWasmWorkQueueForTest();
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

function createDefaultLlmWorker(): LlmWorkerLike {
  return new Worker(new URL('./llmCommentatorWorker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as LlmWorkerLike;
}

function isWasmSupported(): boolean {
  return typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';
}

export function createLlmCommentatorEngine(
  options: LlmCommentatorEngineOptions = {},
): LlmCommentatorEngine {
  const modelId = options.modelId ?? DEFAULT_LLM_MODEL_ID;
  const loadTimeoutMs = Math.max(1_000, options.loadTimeoutMs ?? DEFAULT_LLM_LOAD_TIMEOUT_MS);
  const defaultGenTimeoutMs = Math.max(
    250,
    options.generationTimeoutMs ?? DEFAULT_LLM_GENERATION_TIMEOUT_MS,
  );
  const wasmQueue = options.wasmQueue ?? getSharedWasmWorkQueue();
  const hasCustomWorker = typeof options.workerFactory === 'function';
  const useSharedSingleton = options.useSharedSingleton ?? !hasCustomWorker;
  const canUseWorker = hasCustomWorker || typeof Worker === 'function';

  let enabled = options.enabled ?? true;
  let disposed = false;
  let activeWorker: LlmWorkerLike | null =
    useSharedSingleton && sharedWorker && sharedWorkerBackend && sharedWorkerModelId === modelId
      ? sharedWorker
      : null;
  let ready = Boolean(activeWorker);
  let e2eMockReady = false;
  let currentProgress: LlmCommentatorProgress = !enabled
    ? {
        status: 'disabled',
        backend: 'none',
        progressPercent: 0,
        message: 'Local AI commentary disabled (using Composable Phrase Engine)',
      }
    : ready
      ? {
          status: 'ready',
          backend: 'wasm',
          progressPercent: 100,
          message: 'SmolLM2-135M WASM commentator ready',
        }
      : {
          status: 'idle',
          backend: 'none',
          progressPercent: 0,
          message: 'Local AI commentator standing by',
        };

  let initPromise: Promise<LlmCommentatorProgress> | null = null;
  let activeGenReqId: number | null = null;
  let activeGenCleanup: (() => void) | null = null;

  const emitProgress = (
    next: LlmCommentatorProgress,
    extraListener?: (progress: LlmCommentatorProgress) => void,
  ): void => {
    currentProgress = next;
    options.onProgress?.(next);
    extraListener?.(next);
  };

  const cancelPendingImpl = (): void => {
    const worker = activeWorker;
    const reqToCancel = activeGenReqId;
    if (activeGenCleanup) {
      activeGenCleanup();
      activeGenCleanup = null;
    }
    if (worker && reqToCancel !== null) {
      try {
        worker.postMessage({ type: 'cancel', requestId: reqToCancel });
      } catch {
        // Ignore worker cancel post errors
      }
      if (activeGenReqId === reqToCancel) {
        activeGenReqId = null;
      }
    }
  };

  const raceCallerAbort = async <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (!signal) return promise;
    if (signal.aborted) throw new Error('Local LLM initialization aborted');
    let abortHandler: (() => void) | null = null;
    const abortRace = new Promise<never>((_resolve, reject) => {
      abortHandler = () => reject(new Error('Local LLM initialization aborted'));
      signal.addEventListener('abort', abortHandler, { once: true });
    });
    try {
      return await Promise.race([promise, abortRace]);
    } finally {
      if (abortHandler) {
        signal.removeEventListener('abort', abortHandler);
      }
    }
  };

  const initWorker = async (
    extraListener?: (progress: LlmCommentatorProgress) => void,
    signal?: AbortSignal,
  ): Promise<'wasm'> => {
    if (useSharedSingleton && sharedWorker && sharedWorkerBackend && sharedWorkerModelId === modelId) {
      activeWorker = sharedWorker;
      return sharedWorkerBackend;
    }

    if (useSharedSingleton && sharedWorkerInitPromise && sharedWorker && sharedWorkerModelId === modelId) {
      const backend = await raceCallerAbort(sharedWorkerInitPromise, signal);
      activeWorker = sharedWorker;
      return backend;
    }

    if (signal?.aborted) {
      throw new Error('Local LLM initialization aborted');
    }

    const worker = useSharedSingleton
      ? (sharedWorker ??= (options.workerFactory ?? createDefaultLlmWorker)())
      : (options.workerFactory ?? createDefaultLlmWorker)();
    if (useSharedSingleton) {
      sharedWorkerModelId = modelId;
    }
    activeWorker = worker;

    const reqId = ++workerRequestSeq;
    const safeDevice = resolveSafeLlmDevice();

    const initRun = new Promise<'wasm'>((resolve, reject) => {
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
        reject(new Error('Local LLM Web Worker failed to initialize'));
      };

      const handleMessage = (event: MessageEvent<LlmWorkerOutboundMessage> | Event) => {
        if (!('data' in event)) return;
        const msg = event.data;
        if (!msg || msg.requestId !== reqId) return;

        if (msg.type === 'progress') {
          if (disposed || signal?.aborted) return;
          const pct = normalizeProgressPercent(msg.info);
          const fileName = typeof msg.info.file === 'string' ? msg.info.file : undefined;
          const scaled = pct === null ? currentProgress.progressPercent : 10 + pct * 0.85;
          emitProgress(
            {
              status: 'loading',
              backend: 'wasm',
              progressPercent: Math.round(Math.max(5, Math.min(95, scaled))),
              message: 'Caching SmolLM2-135M (Q4 WASM)...',
              file: fileName,
            },
            extraListener,
          );
          return;
        }

        if (msg.type === 'init_done') {
          cleanup();
          if (useSharedSingleton) {
            sharedWorkerBackend = msg.backend;
          }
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
        reject(new Error(`Local LLM worker init timed out after ${loadTimeoutMs}ms`));
      }, loadTimeoutMs);

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);
      worker.postMessage({
        type: 'init',
        requestId: reqId,
        modelId,
        dtype: 'q4',
        device: safeDevice,
      });
    });

    const managedRun = initRun
      .catch((err) => {
        if (activeWorker === worker && !ready) {
          activeWorker = null;
        }
        if (useSharedSingleton && sharedWorker === worker && !sharedWorkerBackend) {
          try {
            worker.terminate();
          } catch {
            // Ignore terminate errors
          }
          sharedWorker = null;
          sharedWorkerModelId = null;
        } else if (!useSharedSingleton) {
          try {
            worker.terminate();
          } catch {
            // Ignore terminate errors
          }
        }
        throw err;
      })
      .finally(() => {
        if (useSharedSingleton && sharedWorkerInitPromise === managedRun) {
          sharedWorkerInitPromise = null;
        }
      });

    if (useSharedSingleton) {
      sharedWorkerInitPromise = managedRun;
      void managedRun.catch(() => {});
    }

    return raceCallerAbort(managedRun, signal);
  };

  const initialize = async (
    extraListener?: (progress: LlmCommentatorProgress) => void,
    signal?: AbortSignal,
  ): Promise<LlmCommentatorProgress> => {
    if (disposed) return currentProgress;
    if (!enabled) {
      const disabledProgress: LlmCommentatorProgress = {
        status: 'disabled',
        backend: 'none',
        progressPercent: 0,
        message: 'Local AI commentary disabled (using Composable Phrase Engine)',
      };
      emitProgress(disabledProgress, extraListener);
      return disabledProgress;
    }

    if (ready && (activeWorker || e2eMockReady)) {
      const readyProgress: LlmCommentatorProgress = {
        status: 'ready',
        backend: 'wasm',
        progressPercent: 100,
        message: 'SmolLM2-135M WASM commentator ready',
      };
      emitProgress(readyProgress, extraListener);
      return readyProgress;
    }

    if (initPromise) return initPromise;

    initPromise = (async () => {
      if (import.meta.env.VITE_E2E_MOCK_AUTH === 'true' && !hasCustomWorker) {
        e2eMockReady = true;
        ready = true;
        const mockProgress: LlmCommentatorProgress = {
          status: 'ready',
          backend: 'wasm',
          progressPercent: 100,
          message: 'SmolLM2-135M WASM commentator ready',
        };
        emitProgress(mockProgress, extraListener);
        return mockProgress;
      }

      if (!canUseWorker || !isWasmSupported()) {
        const errProgress: LlmCommentatorProgress = {
          status: 'error',
          backend: 'none',
          progressPercent: 0,
          message: 'Web Worker or WASM unavailable; using Composable Phrase Engine',
        };
        emitProgress(errProgress, extraListener);
        return errProgress;
      }

      emitProgress(
        {
          status: 'loading',
          backend: 'wasm',
          progressPercent: 8,
          message: 'Initializing SmolLM2-135M WASM Worker...',
        },
        extraListener,
      );

      try {
        await initWorker(extraListener, signal);
        if (disposed || signal?.aborted) return currentProgress;
        ready = true;
        const doneProgress: LlmCommentatorProgress = {
          status: 'ready',
          backend: 'wasm',
          progressPercent: 100,
          message: 'SmolLM2-135M WASM commentator ready',
        };
        emitProgress(doneProgress, extraListener);
        return doneProgress;
      } catch (err) {
        if (disposed || signal?.aborted) return currentProgress;
        ready = false;
        const errProgress: LlmCommentatorProgress = {
          status: 'error',
          backend: 'none',
          progressPercent: 0,
          message:
            err instanceof Error
              ? `${err.message} — using Composable Phrase Engine`
              : 'Local LLM unavailable — using Composable Phrase Engine',
        };
        emitProgress(errProgress, extraListener);
        return errProgress;
      }
    })();

    try {
      return await initPromise;
    } finally {
      initPromise = null;
    }
  };

  const generateLine = async (
    payload: LlmCommentaryRequest,
    genOptions?: { readonly timeoutMs?: number },
  ): Promise<LlmGenerationResult | null> => {
    if (disposed || !enabled || !ready) {
      return null;
    }

    if (e2eMockReady && !activeWorker) {
      return {
        text: `${payload.leader} sets the pace around ${payload.circuitName} on Lap ${payload.lap} while the pack battles hard behind!`,
        elapsedMs: 12,
      };
    }

    const worker = activeWorker;
    if (!worker) {
      return null;
    }

    cancelPendingImpl();

    const timeoutMs = Math.max(250, genOptions?.timeoutMs ?? defaultGenTimeoutMs);

    return new Promise<LlmGenerationResult | null>((resolve) => {
      let outerSettled = false;
      let requestCancelled = false;
      let cancelActiveRun: (() => void) | null = null;

      const finishOuter = (value: LlmGenerationResult | null) => {
        if (outerSettled) return;
        outerSettled = true;
        if (activeGenCleanup === cancelRequest) {
          activeGenCleanup = null;
        }
        resolve(value);
      };

      const cancelRequest = () => {
        requestCancelled = true;
        cancelActiveRun?.();
        finishOuter(null);
      };

      activeGenCleanup = cancelRequest;

      void wasmQueue
        .enqueue<LlmGenerationResult | null>(
          'llm',
          () => {
            if (requestCancelled || disposed || !enabled) {
              return Promise.resolve(null);
            }

            const reqId = ++workerRequestSeq;
            activeGenReqId = reqId;

            return new Promise<LlmGenerationResult | null>((innerResolve) => {
              let timerId: ReturnType<typeof setTimeout> | null = null;
              let innerSettled = false;

              const cleanupInner = () => {
                if (timerId !== null) {
                  clearTimeout(timerId);
                  timerId = null;
                }
                if (cancelActiveRun === abortActiveRun) {
                  cancelActiveRun = null;
                }
                if (activeGenReqId === reqId) {
                  activeGenReqId = null;
                }
                worker.removeEventListener('message', handleMessage);
                worker.removeEventListener('error', handleError);
              };

              const finishInner = (value: LlmGenerationResult | null) => {
                if (innerSettled) return;
                innerSettled = true;
                cleanupInner();
                innerResolve(value);
                finishOuter(value);
              };

              const abortActiveRun = () => {
                finishInner(null);
              };

              cancelActiveRun = abortActiveRun;

              const handleError = () => {
                finishInner(null);
              };

              const handleMessage = (event: MessageEvent<LlmWorkerOutboundMessage> | Event) => {
                if (!('data' in event)) return;
                const msg = event.data;
                if (!msg || msg.requestId !== reqId) return;

                if (msg.type === 'result') {
                  finishInner({ text: msg.text, elapsedMs: msg.elapsedMs });
                } else if (msg.type === 'generate_error') {
                  finishInner(null);
                }
              };

              timerId = setTimeout(() => {
                try {
                  worker.postMessage({ type: 'cancel', requestId: reqId });
                } catch {
                  // Ignore post errors on timeout
                }
                finishInner(null);
              }, timeoutMs);

              worker.addEventListener('message', handleMessage);
              worker.addEventListener('error', handleError);

              try {
                worker.postMessage({
                  type: 'generate',
                  requestId: reqId,
                  payload,
                  maxNewTokens: 38,
                  temperature: 0.85,
                });
              } catch {
                finishInner(null);
              }
            });
          },
          {
            priority: 2,
            isCancelled: () => requestCancelled || disposed || !enabled,
          },
        )
        .then(
          (val) => {
            finishOuter(val);
          },
          () => {
            finishOuter(null);
          },
        );
    });
  };

  return {
    initialize,
    generateLine,
    isReady() {
      return !disposed && enabled && ready;
    },
    isEnabled() {
      return enabled;
    },
    setEnabled(nextEnabled: boolean) {
      enabled = nextEnabled;
      if (!nextEnabled) {
        cancelPendingImpl();
        emitProgress({
          status: 'disabled',
          backend: 'none',
          progressPercent: 0,
          message: 'Local AI commentary disabled (using Composable Phrase Engine)',
        });
      } else if (ready) {
        emitProgress({
          status: 'ready',
          backend: 'wasm',
          progressPercent: 100,
          message: 'SmolLM2-135M WASM commentator ready',
        });
      } else {
        emitProgress({
          status: 'idle',
          backend: 'none',
          progressPercent: 0,
          message: 'Local AI commentator standing by',
        });
      }
    },
    getProgress() {
      return currentProgress;
    },
    cancelPending: cancelPendingImpl,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelPendingImpl();
      if (!useSharedSingleton && activeWorker) {
        try {
          activeWorker.terminate();
        } catch {
          // Ignore terminate errors
        }
      }
      activeWorker = null;
    },
  };
}

export function getSharedLlmCommentatorEngine(): LlmCommentatorEngine {
  if (!sharedDefaultEngine) {
    sharedDefaultEngine = createLlmCommentatorEngine();
  }
  return sharedDefaultEngine;
}
