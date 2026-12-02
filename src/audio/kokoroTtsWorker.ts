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
    if (transformers.env) {
      transformers.env.useBrowserCache = true;
      transformers.env.allowLocalModels = false;
    }
  } catch {
    // Ignore if transformers env is bundled inside kokoro-js directly
  }
}

async function handleInit(
  msg: Extract<KokoroWorkerInboundMessage, { readonly type: 'init' }>,
): Promise<void> {
  if (cachedTts && cachedBackend && cachedModelId === msg.modelId) {
    workerScope.postMessage({
      type: 'init_done',
      requestId: msg.requestId,
      backend: cachedBackend,
    });
    return;
  }

  if (initInFlight) {
    await initInFlight;
    if (cachedTts && cachedBackend && cachedModelId === msg.modelId) {
      workerScope.postMessage({
        type: 'init_done',
        requestId: msg.requestId,
        backend: cachedBackend,
      });
      return;
    }
  }

  initInFlight = (async () => {
    await configureBrowserCache();
    const { KokoroTTS } = await import('kokoro-js');

    let lastErr: unknown = null;
    for (const candidate of msg.candidates) {
      try {
        const instance = await KokoroTTS.from_pretrained(msg.modelId, {
          dtype: candidate.dtype,
          device: candidate.device,
          progress_callback: (info) => {
            workerScope.postMessage({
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
        workerScope.postMessage({
          type: 'init_done',
          requestId: msg.requestId,
          backend: candidate.device,
        });
        return;
      } catch (err) {
        lastErr = err;
      }
    }

    workerScope.postMessage({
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
      workerScope.postMessage({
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
        workerScope.postMessage(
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
        workerScope.postMessage({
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
    void handleInit(msg);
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
    pendingGenerate = msg;
    void pumpGenerateQueue();
  }
};
