export interface KokoroWorkerInitCandidate {
  readonly device: 'webgpu' | 'wasm';
  readonly dtype: 'q8' | 'q4' | 'fp32';
}

export type KokoroWorkerInboundMessage =
  | {
      readonly type: 'init';
      readonly requestId: number;
      readonly modelId: string;
      readonly candidates: ReadonlyArray<KokoroWorkerInitCandidate>;
      readonly allowWebGpu?: boolean;
    }
  | {
      readonly type: 'generate';
      readonly requestId: number;
      readonly text: string;
      readonly voice: string;
      readonly speed: number;
    }
  | {
      readonly type: 'cancel';
      readonly requestId: number;
    };

export type KokoroWorkerOutboundMessage =
  | {
      readonly type: 'progress';
      readonly requestId: number;
      readonly device: 'webgpu' | 'wasm';
      readonly dtype: string;
      readonly info: Record<string, unknown>;
    }
  | {
      readonly type: 'init_done';
      readonly requestId: number;
      readonly backend: 'webgpu' | 'wasm';
    }
  | {
      readonly type: 'init_error';
      readonly requestId: number;
      readonly error: string;
    }
  | {
      readonly type: 'audio';
      readonly requestId: number;
      readonly audio: Float32Array;
      readonly samplingRate: number;
    }
  | {
      readonly type: 'generate_error';
      readonly requestId: number;
      readonly error: string;
    };

interface WorkerGlobalScopeLike {
  postMessage(message: KokoroWorkerOutboundMessage, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<KokoroWorkerInboundMessage>) => void) | null;
}

interface KokoroGenerateHandle {
  generate(
    text: string,
    options?: { readonly voice?: string; readonly speed?: number },
  ): Promise<{ readonly audio: Float32Array; readonly sampling_rate: number }>;
}

const workerScope = globalThis as unknown as WorkerGlobalScopeLike;

const DEFAULT_WASM_CANDIDATES: ReadonlyArray<KokoroWorkerInitCandidate> = [
  { device: 'wasm', dtype: 'q8' },
  { device: 'wasm', dtype: 'q4' },
];

export function resolveSafeWorkerCandidates(
  candidates: ReadonlyArray<KokoroWorkerInitCandidate>,
  allowWebGpu = false,
): ReadonlyArray<KokoroWorkerInitCandidate> {
  const safe = allowWebGpu
    ? candidates
    : candidates.filter((candidate) => candidate.device !== 'webgpu');
  return safe.length > 0 ? safe : DEFAULT_WASM_CANDIDATES;
}

function safePostMessage(message: KokoroWorkerOutboundMessage, transfer?: Transferable[]): void {
  try {
    if (typeof workerScope?.postMessage === 'function') {
      workerScope.postMessage(message, transfer);
    }
  } catch {
    // Ignore postMessage errors if worker is closing/terminated
  }
}

let cachedTts: KokoroGenerateHandle | null = null;
let cachedBackend: 'webgpu' | 'wasm' | null = null;
let cachedModelId: string | null = null;
let initInFlight: Promise<void> | null = null;

let latestGenerateRequestId = 0;
let isGenerating = false;
let pendingGenerate: Extract<KokoroWorkerInboundMessage, { readonly type: 'generate' }> | null =
  null;

async function configureBrowserCache(): Promise<void> {
  try {
    const transformers = await import('@huggingface/transformers');
    const envObj = transformers.env as
      | {
          useBrowserCache?: boolean;
          allowLocalModels?: boolean;
          backends?: { onnx?: { wasm?: { numThreads?: number } } };
        }
      | undefined;
    if (envObj) {
      envObj.useBrowserCache = true;
      envObj.allowLocalModels = false;
      if (envObj.backends?.onnx?.wasm) {
        envObj.backends.onnx.wasm.numThreads = 1;
      }
    }
  } catch {
    // Ignore if transformers env is bundled inside kokoro-js directly
  }
}

async function handleInit(
  msg: Extract<KokoroWorkerInboundMessage, { readonly type: 'init' }>,
): Promise<void> {
  if (cachedTts && cachedBackend && cachedModelId === msg.modelId) {
    safePostMessage({
      type: 'init_done',
      requestId: msg.requestId,
      backend: cachedBackend,
    });
    return;
  }

  if (initInFlight) {
    await initInFlight.catch(() => {});
    if (cachedTts && cachedBackend && cachedModelId === msg.modelId) {
      safePostMessage({
        type: 'init_done',
        requestId: msg.requestId,
        backend: cachedBackend,
      });
      return;
    }
  }

  const candidates = resolveSafeWorkerCandidates(msg.candidates, msg.allowWebGpu === true);

  initInFlight = (async () => {
    let lastErr: unknown = null;
    try {
      await configureBrowserCache();
      const { KokoroTTS } = await import('kokoro-js');

      for (const candidate of candidates) {
        try {
          const instance = await KokoroTTS.from_pretrained(msg.modelId, {
            dtype: candidate.dtype,
            device: candidate.device,
            progress_callback: (info) => {
              safePostMessage({
                type: 'progress',
                requestId: msg.requestId,
                device: candidate.device,
                dtype: candidate.dtype,
                info: info as unknown as Record<string, unknown>,
              });
            },
          });
          cachedTts = {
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
          cachedBackend = candidate.device;
          cachedModelId = msg.modelId;
          safePostMessage({
            type: 'init_done',
            requestId: msg.requestId,
            backend: candidate.device,
          });
          return;
        } catch (err) {
          lastErr = err;
        }
      }
    } catch (err) {
      lastErr = err;
    }

    safePostMessage({
      type: 'init_error',
      requestId: msg.requestId,
      error: lastErr instanceof Error ? lastErr.message : 'Failed to initialize Kokoro-82M',
    });
  })();

  try {
    await initInFlight;
  } finally {
    initInFlight = null;
  }
}

async function pumpGenerateQueue(): Promise<void> {
  if (isGenerating) return;
  while (pendingGenerate) {
    const job = pendingGenerate;
    pendingGenerate = null;
    if (job.requestId < latestGenerateRequestId) {
      continue;
    }
    if (!cachedTts) {
      safePostMessage({
        type: 'generate_error',
        requestId: job.requestId,
        error: 'Kokoro-82M model is not initialized in worker',
      });
      continue;
    }

    isGenerating = true;
    try {
      const result = await cachedTts.generate(job.text, {
        voice: job.voice,
        speed: job.speed,
      });
      if (job.requestId === latestGenerateRequestId) {
        const pcm =
          result.audio instanceof Float32Array
            ? result.audio
            : new Float32Array(result.audio);
        safePostMessage(
          {
            type: 'audio',
            requestId: job.requestId,
            audio: pcm,
            samplingRate: result.sampling_rate,
          },
          [pcm.buffer],
        );
      }
    } catch (err) {
      if (job.requestId === latestGenerateRequestId) {
        safePostMessage({
          type: 'generate_error',
          requestId: job.requestId,
          error: err instanceof Error ? err.message : 'Kokoro synthesis failed',
        });
      }
    } finally {
      isGenerating = false;
    }
  }
}

workerScope.onmessage = (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'init') {
    void handleInit(msg).catch(() => {});
    return;
  }

  if (msg.type === 'cancel') {
    if (msg.requestId >= latestGenerateRequestId) {
      latestGenerateRequestId = msg.requestId + 1;
      pendingGenerate = null;
    }
    return;
  }

  if (msg.type === 'generate') {
    if (msg.requestId > latestGenerateRequestId) {
      latestGenerateRequestId = msg.requestId;
    }
    if (!pendingGenerate || msg.requestId >= pendingGenerate.requestId) {
      pendingGenerate = msg;
    }
    void pumpGenerateQueue().catch(() => {});
  }
};
