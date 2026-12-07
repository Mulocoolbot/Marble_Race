export interface LlmCommentaryRequest {
  readonly speaker: 'Alex Mercer' | 'Elena Vance';
  readonly eventType: string;
  readonly circuitName: string;
  readonly biome: string;
  readonly weather: string;
  readonly lap: number;
  readonly totalLaps?: number;
  readonly leader: string;
  readonly gapSec: number | null;
  readonly featuredBattle: string | null;
  readonly standingsContext: string;
  readonly recentLines: readonly string[];
}

export type LlmWorkerInboundMessage =
  | {
      readonly type: 'init';
      readonly requestId: number;
      readonly modelId: string;
      readonly dtype?: 'q4';
      readonly device?: 'wasm' | 'webgpu';
    }
  | {
      readonly type: 'generate';
      readonly requestId: number;
      readonly payload: LlmCommentaryRequest;
      readonly maxNewTokens?: number;
      readonly temperature?: number;
    }
  | {
      readonly type: 'cancel';
      readonly requestId: number;
    };

export type LlmWorkerOutboundMessage =
  | {
      readonly type: 'progress';
      readonly requestId: number;
      readonly info: Record<string, unknown>;
    }
  | {
      readonly type: 'init_done';
      readonly requestId: number;
      readonly backend: 'wasm';
    }
  | {
      readonly type: 'init_error';
      readonly requestId: number;
      readonly error: string;
    }
  | {
      readonly type: 'result';
      readonly requestId: number;
      readonly text: string;
      readonly elapsedMs: number;
    }
  | {
      readonly type: 'generate_error';
      readonly requestId: number;
      readonly error: string;
    };

export interface LlmChatMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

interface WorkerGlobalScopeLike {
  postMessage(message: LlmWorkerOutboundMessage): void;
  onmessage: ((event: MessageEvent<LlmWorkerInboundMessage>) => void) | null;
}

export type TextGenOutputItem = {
  readonly generated_text?: string | ReadonlyArray<{ readonly role?: string; readonly content?: string }>;
};

export type TextGenCallable = (
  input: ReadonlyArray<{ readonly role: string; readonly content: string }>,
  options: {
    readonly max_new_tokens: number;
    readonly temperature: number;
    readonly do_sample: boolean;
    readonly top_p: number;
    readonly repetition_penalty: number;
    readonly return_full_text: boolean;
  },
) => Promise<TextGenOutputItem | ReadonlyArray<TextGenOutputItem>>;

export const DEFAULT_LLM_MODEL_ID = 'HuggingFaceTB/SmolLM2-135M-Instruct';

/**
 * Always forces WASM execution so the local LLM never contends with Three.js WebGL/WebGPU.
 */
export function resolveSafeLlmDevice(_requested?: unknown): 'wasm' {
  return 'wasm';
}

export function buildLlmCommentaryMessages(
  payload: LlmCommentaryRequest,
): ReadonlyArray<{ readonly role: 'system' | 'user'; readonly content: string }> {
  const personaBrief =
    payload.speaker === 'Alex Mercer'
      ? 'You are Alex Mercer, energetic British-style motorsport lead play-by-play commentator for Marble GP.'
      : 'You are Elena Vance, sharp motorsport race strategist and trackside analyst for Marble GP.';

  const gapText =
    payload.gapSec !== null && Number.isFinite(payload.gapSec)
      ? `${payload.gapSec.toFixed(2)}s`
      : 'tight';
  const lapText = payload.totalLaps
    ? `Lap ${payload.lap}/${payload.totalLaps}`
    : `Lap ${payload.lap}`;
  const recentSnippet =
    payload.recentLines.length > 0
      ? payload.recentLines.slice(-4).join(' | ')
      : 'None';

  return [
    {
      role: 'system',
      content: `${personaBrief} Output 1 or 2 crisp broadcast English sentences only. No speaker prefix, no quotes, no hashtags, no emojis, and never repeat recent lines.`,
    },
    {
      role: 'user',
      content: [
        `Event: ${payload.eventType}`,
        `Circuit: ${payload.circuitName} (${payload.biome}, ${payload.weather})`,
        `Timing: ${lapText}, Leader ${payload.leader}, Gap ${gapText}`,
        payload.featuredBattle ? `Battle: ${payload.featuredBattle}` : '',
        payload.standingsContext ? `Standings: ${payload.standingsContext}` : '',
        `Avoid repeating: ${recentSnippet}`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];
}

const SPEAKER_PREFIX_REGEX =
  /^(?:Alex Mercer|Elena Vance|Alex|Elena|Commentator|Analyst|Assistant|Broadcast)(?:\s*\([^)]*\))?\s*[:-]\s*/i;

const TRAILING_STOPWORD_REGEX =
  /\b(?:the|a|an|to|of|in|at|on|for|with|and|or|but|as|by|from|into|through|over|under|their|his|her|its|is|are|was|were)$/i;

export function sanitizeLlmBroadcastLine(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;

  let text = raw
    .replace(/\\(["'])/g, '$1')
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<\|[^|]*\|>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/gi, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/(^|\s)#[\w-]+/g, ' ')
    .replace(/(^|\s)@[\w-]+/g, ' ')
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\(([^)]+)\)/g, (_full, inner: string) => {
      const trimmed = inner.trim();
      return /^(?:[A-Z]{2,3}|P\d{1,2})$/.test(trimmed) ? `(${trimmed})` : ' ';
    })
    .replace(/[#*_`~]/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/^\s*(?:[-*•]+|\d+[.)])\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  for (let pass = 0; pass < 4; pass += 1) {
    const before = text;
    text = text.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    text = text.replace(SPEAKER_PREFIX_REGEX, '').trim();
    if (text === before) break;
  }

  text = text
    .replace(/["“”]/g, '')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    /^(?:as an ai\b|i cannot\b|i'm sorry\b|here(?:'s| is)\b|sure[,!.]\s*here)/i.test(text) ||
    /\b(?:avoid repeating|event|circuit|timing|standings)\s*:/i.test(text)
  ) {
    return null;
  }

  const sentences = text.match(/(?:[^.!?]|\.(?=\d))+[.!?]+(?!\d)/g);
  if (sentences && sentences.length > 0) {
    text = sentences
      .slice(0, 2)
      .map((s) => s.trim())
      .join(' ');
  } else {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 4 || text.length < 20 || TRAILING_STOPWORD_REGEX.test(text)) {
      return null;
    }
    if (text.length > 200) {
      const sliced = text.slice(0, 200);
      const lastSpace = sliced.lastIndexOf(' ');
      text = (lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trim();
      if (TRAILING_STOPWORD_REGEX.test(text)) {
        return null;
      }
    }
    text = `${text.replace(/[,:;—-]+$/, '').trim()}.`;
  }

  if (text.length < 12) {
    return null;
  }
  return text;
}

function extractGeneratedText(output: TextGenOutputItem | ReadonlyArray<TextGenOutputItem>): string {
  const first = Array.isArray(output) ? output[0] : (output as TextGenOutputItem);
  if (!first) return '';
  const generated = first.generated_text;
  if (typeof generated === 'string') {
    return generated;
  }
  if (Array.isArray(generated) && generated.length > 0) {
    const last = generated[generated.length - 1];
    return typeof last?.content === 'string' ? last.content : '';
  }
  return '';
}

const workerScope = globalThis as unknown as WorkerGlobalScopeLike;

function isDedicatedWorkerContext(): boolean {
  const g = globalThis as unknown as {
    document?: unknown;
  };
  return typeof g.document === 'undefined' && typeof workerScope?.postMessage === 'function';
}

function safePostMessage(message: LlmWorkerOutboundMessage): void {
  try {
    if (typeof workerScope?.postMessage === 'function') {
      workerScope.postMessage(message);
    }
  } catch {
    // Ignore postMessage errors during worker shutdown
  }
}

export interface LlmWorkerRuntimeDeps {
  readonly postMessage?: (message: LlmWorkerOutboundMessage) => void;
  readonly createPipeline?: (
    modelId: string,
    options: {
      readonly dtype: 'q4';
      readonly device: 'wasm';
      readonly progress_callback: (info: unknown) => void;
    },
  ) => Promise<TextGenCallable>;
  readonly nowMs?: () => number;
}

export interface LlmWorkerRuntime {
  handleMessage(msg: LlmWorkerInboundMessage): Promise<void>;
  getStats(): {
    readonly initCount: number;
    readonly isGenerating: boolean;
    readonly cachedModelId: string | null;
    readonly hasPipeline: boolean;
  };
}

async function configureWasmTransformersEnv(): Promise<void> {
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
}

async function defaultCreatePipeline(
  modelId: string,
  options: {
    readonly dtype: 'q4';
    readonly device: 'wasm';
    readonly progress_callback: (info: unknown) => void;
  },
): Promise<TextGenCallable> {
  await configureWasmTransformersEnv();
  const transformers = await import('@huggingface/transformers');
  const pipe = await transformers.pipeline('text-generation', modelId, options);
  return pipe as unknown as TextGenCallable;
}

export function createLlmWorkerRuntime(deps: LlmWorkerRuntimeDeps = {}): LlmWorkerRuntime {
  const emit = deps.postMessage ?? safePostMessage;
  const createPipeline = deps.createPipeline ?? defaultCreatePipeline;
  const nowMs = deps.nowMs ?? (() => performance.now());

  let cachedPipeline: TextGenCallable | null = null;
  let cachedModelId: string | null = null;
  let initInFlight: Promise<void> | null = null;
  let initCount = 0;

  let latestGenerateRequestId = 0;
  let isGenerating = false;
  let pendingGenerate: Extract<LlmWorkerInboundMessage, { readonly type: 'generate' }> | null =
    null;
  let activePumpPromise: Promise<void> | null = null;

  const handleInit = async (
    msg: Extract<LlmWorkerInboundMessage, { readonly type: 'init' }>,
  ): Promise<void> => {
    const safeDevice = resolveSafeLlmDevice(msg.device);

    if (cachedPipeline && cachedModelId === msg.modelId) {
      emit({
        type: 'init_done',
        requestId: msg.requestId,
        backend: safeDevice,
      });
      return;
    }

    if (initInFlight) {
      await initInFlight.catch(() => {});
      if (cachedPipeline && cachedModelId === msg.modelId) {
        emit({
          type: 'init_done',
          requestId: msg.requestId,
          backend: safeDevice,
        });
        return;
      }
    }

    initInFlight = (async () => {
      try {
        initCount += 1;
        const pipe = await createPipeline(msg.modelId, {
          dtype: 'q4',
          device: safeDevice,
          progress_callback: (info: unknown) => {
            emit({
              type: 'progress',
              requestId: msg.requestId,
              info: (info && typeof info === 'object' ? info : {}) as Record<string, unknown>,
            });
          },
        });
        cachedPipeline = pipe;
        cachedModelId = msg.modelId;
        emit({
          type: 'init_done',
          requestId: msg.requestId,
          backend: safeDevice,
        });
      } catch (err) {
        emit({
          type: 'init_error',
          requestId: msg.requestId,
          error: err instanceof Error ? err.message : 'Failed to initialize local LLM worker',
        });
      }
    })();

    try {
      await initInFlight;
    } finally {
      initInFlight = null;
    }
  };

  const pumpGenerateQueue = async (): Promise<void> => {
    if (isGenerating) {
      await activePumpPromise;
      return;
    }

    activePumpPromise = (async () => {
      while (pendingGenerate) {
        const job = pendingGenerate;
        pendingGenerate = null;
        if (job.requestId < latestGenerateRequestId) {
          continue;
        }
        if (!cachedPipeline) {
          emit({
            type: 'generate_error',
            requestId: job.requestId,
            error: 'Local LLM model is not initialized in worker',
          });
          continue;
        }

        isGenerating = true;
        const startedAt = nowMs();
        try {
          const messages = buildLlmCommentaryMessages(job.payload);
          const output = await cachedPipeline(messages, {
            max_new_tokens: job.maxNewTokens ?? 38,
            temperature: job.temperature ?? 0.85,
            do_sample: true,
            top_p: 0.9,
            repetition_penalty: 1.15,
            return_full_text: false,
          });

          if (job.requestId === latestGenerateRequestId) {
            const sanitized = sanitizeLlmBroadcastLine(extractGeneratedText(output));
            if (!sanitized) {
              emit({
                type: 'generate_error',
                requestId: job.requestId,
                error: 'Local LLM returned empty or unusable output',
              });
            } else {
              emit({
                type: 'result',
                requestId: job.requestId,
                text: sanitized,
                elapsedMs: Math.max(0, Math.round(nowMs() - startedAt)),
              });
            }
          }
        } catch (err) {
          if (job.requestId === latestGenerateRequestId) {
            emit({
              type: 'generate_error',
              requestId: job.requestId,
              error: err instanceof Error ? err.message : 'Local LLM generation failed',
            });
          }
        } finally {
          isGenerating = false;
        }
      }
    })();

    try {
      await activePumpPromise;
    } finally {
      activePumpPromise = null;
    }
  };

  return {
    async handleMessage(msg) {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'init') {
        await handleInit(msg).catch(() => {});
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
        await pumpGenerateQueue().catch(() => {});
      }
    },
    getStats() {
      return {
        initCount,
        isGenerating,
        cachedModelId,
        hasPipeline: cachedPipeline !== null,
      };
    },
  };
}

if (isDedicatedWorkerContext()) {
  const runtime = createLlmWorkerRuntime();
  workerScope.onmessage = (event) => {
    void runtime.handleMessage(event.data);
  };
}
