import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLlmCommentatorEngine,
  getLlmCommentatorCacheState,
  resetLlmCommentatorCacheForTest,
  type LlmWorkerLike,
} from '../llmCommentatorEngine';
import {
  buildLlmCommentaryMessages,
  DEFAULT_LLM_MODEL_ID,
  resolveSafeLlmDevice,
  sanitizeLlmBroadcastLine,
  type LlmCommentaryRequest,
  type LlmWorkerInboundMessage,
  type LlmWorkerOutboundMessage,
} from '../llmCommentatorWorker';

interface MockLlmWorkerController {
  readonly worker: LlmWorkerLike;
  readonly initMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'init' }>[];
  readonly generateMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'generate' }>[];
  readonly cancelMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'cancel' }>[];
  readonly terminated: () => boolean;
  emit(msg: LlmWorkerOutboundMessage): void;
}

function createMockLlmWorker(): MockLlmWorkerController {
  const listeners = new Set<(event: MessageEvent<LlmWorkerOutboundMessage> | Event) => void>();
  const initMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'init' }>[] = [];
  const generateMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'generate' }>[] = [];
  const cancelMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'cancel' }>[] = [];
  let isTerminated = false;

  const worker: LlmWorkerLike = {
    postMessage(msg) {
      if (msg.type === 'init') initMessages.push(msg);
      else if (msg.type === 'generate') generateMessages.push(msg);
      else if (msg.type === 'cancel') cancelMessages.push(msg);
    },
    addEventListener(type, listener) {
      if (type === 'message') listeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === 'message') listeners.delete(listener);
    },
    terminate() {
      isTerminated = true;
      listeners.clear();
    },
  };

  return {
    worker,
    initMessages,
    generateMessages,
    cancelMessages,
    terminated: () => isTerminated,
    emit(msg) {
      for (const listener of listeners) {
        listener({ data: msg } as MessageEvent<LlmWorkerOutboundMessage>);
      }
    },
  };
}

const SAMPLE_PAYLOAD: LlmCommentaryRequest = {
  speaker: 'Alex Mercer',
  eventType: 'live_race_action',
  circuitName: 'Jakarta Harbor Circuit',
  biome: 'Coastal Tropical Harbor',
  weather: 'clear dry conditions',
  lap: 4,
  totalLaps: 10,
  leader: 'Raka Putra (IDN)',
  gapSec: 0.24,
  featuredBattle: 'Haruto Sato (JPN) chasing Raka Putra (IDN) (0.24s)',
  standingsContext: 'Raka Putra (IDN) P1 (92 pts, 4 wins)',
  recentLines: ['Previous commentary line about sector one.'],
};

describe('Sprint 23 — Local Ultra-Light LLM Commentator Worker & Engine', () => {
  afterEach(() => {
    resetLlmCommentatorCacheForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('strictly enforces WASM Q4 execution (forbids WebGPU) and formats/sanitizes broadcast lines cleanly', () => {
    expect(resolveSafeLlmDevice()).toBe('wasm');

    const messages = buildLlmCommentaryMessages(SAMPLE_PAYLOAD);
    expect(messages).toHaveLength(2);
    expect(messages[0]?.content).toContain('Alex Mercer');
    expect(messages[1]?.content).toContain('Jakarta Harbor Circuit');
    expect(messages[1]?.content).toContain('Coastal Tropical Harbor');

    expect(
      sanitizeLlmBroadcastLine('Alex Mercer: "Raka Putra dives past the apex! What a move! Third sentence dropped."'),
    ).toBe('Raka Putra dives past the apex! What a move!');
    expect(sanitizeLlmBroadcastLine('Too short')).toBeNull();
  });

  it('initializes worker with SmolLM2 Q4 WASM and generates fresh commentary lines', async () => {
    const mock = createMockLlmWorker();
    const engine = createLlmCommentatorEngine({
      workerFactory: () => mock.worker,
    });

    const initPromise = engine.initialize();
    await Promise.resolve();

    expect(mock.initMessages).toHaveLength(1);
    expect(mock.initMessages[0]).toMatchObject({
      modelId: DEFAULT_LLM_MODEL_ID,
      dtype: 'q4',
      device: 'wasm',
    });

    mock.emit({
      type: 'init_done',
      requestId: mock.initMessages[0]!.requestId,
      backend: 'wasm',
    });
    const progress = await initPromise;
    expect(progress.status).toBe('ready');
    expect(progress.backend).toBe('wasm');
    expect(engine.isReady()).toBe(true);

    const genPromise = engine.generateLine(SAMPLE_PAYLOAD);
    expect(mock.generateMessages).toHaveLength(1);
    expect(mock.generateMessages[0]).toMatchObject({
      maxNewTokens: 38,
      temperature: 0.85,
    });

    mock.emit({
      type: 'result',
      requestId: mock.generateMessages[0]!.requestId,
      text: 'Raka Putra blasts past the harbor hairpin with Haruto Sato right on his tail!',
      elapsedMs: 1450,
    });

    const result = await genPromise;
    expect(result).toEqual({
      text: 'Raka Putra blasts past the harbor hairpin with Haruto Sato right on his tail!',
      elapsedMs: 1450,
    });
    engine.dispose();
  });

  it('enforces 4-second watchdog timeout, cancels hung worker request, and falls back to null cleanly', async () => {
    vi.useFakeTimers();
    const mock = createMockLlmWorker();
    const engine = createLlmCommentatorEngine({
      workerFactory: () => mock.worker,
      generationTimeoutMs: 4000,
    });

    const initP = engine.initialize();
    await Promise.resolve();
    mock.emit({
      type: 'init_done',
      requestId: mock.initMessages[0]!.requestId,
      backend: 'wasm',
    });
    await initP;

    const genPromise = engine.generateLine(SAMPLE_PAYLOAD);
    expect(mock.generateMessages).toHaveLength(1);
    const reqId = mock.generateMessages[0]!.requestId;

    await vi.advanceTimersByTimeAsync(4000);
    const result = await genPromise;

    expect(result).toBeNull();
    expect(mock.cancelMessages.some((m) => m.requestId === reqId)).toBe(true);
    engine.dispose();
  });

  it('returns null gracefully when model is still loading, disabled, or init fails', async () => {
    const mock = createMockLlmWorker();
    const engine = createLlmCommentatorEngine({
      workerFactory: () => mock.worker,
    });

    // Not ready yet -> immediate null fallback
    await expect(engine.generateLine(SAMPLE_PAYLOAD)).resolves.toBeNull();

    // Disable engine -> immediate null fallback and status 'disabled'
    engine.setEnabled(false);
    expect(engine.getProgress().status).toBe('disabled');
    expect(engine.isReady()).toBe(false);
    await expect(engine.generateLine(SAMPLE_PAYLOAD)).resolves.toBeNull();
    expect(getLlmCommentatorCacheState().warm).toBe(false);

    // Re-enable and simulate worker init failure -> graceful fallback status 'error'
    engine.setEnabled(true);
    const initP = engine.initialize();
    await Promise.resolve();
    mock.emit({
      type: 'init_error',
      requestId: mock.initMessages[0]!.requestId,
      error: 'WASM download blocked',
    });
    const failedProgress = await initP;
    expect(failedProgress.status).toBe('error');
    await expect(engine.generateLine(SAMPLE_PAYLOAD)).resolves.toBeNull();
    engine.dispose();
  });
});
