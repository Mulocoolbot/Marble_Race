// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCommentatorEngine, type CommentatorSpeechSink } from '../commentatorEngine';
import {
  createLlmCommentatorEngine,
  getLlmCommentatorCacheState,
  resetLlmCommentatorCacheForTest,
  type LlmWorkerLike,
} from '../llmCommentatorEngine';
import {
  createLlmWorkerRuntime,
  DEFAULT_LLM_MODEL_ID,
  resolveSafeLlmDevice,
  sanitizeLlmBroadcastLine,
  type LlmCommentaryRequest,
  type LlmWorkerInboundMessage,
  type LlmWorkerOutboundMessage,
  type TextGenCallable,
} from '../llmCommentatorWorker';

const require = createRequire(import.meta.url);

interface MockLlmWorkerController {
  readonly worker: LlmWorkerLike;
  readonly initMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'init' }>[];
  readonly generateMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'generate' }>[];
  readonly cancelMessages: Extract<LlmWorkerInboundMessage, { readonly type: 'cancel' }>[];
  readonly terminated: () => boolean;
  emit(msg: LlmWorkerOutboundMessage): void;
}

function createMockWorker(): MockLlmWorkerController {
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
  lap: 6,
  totalLaps: 10,
  leader: 'Raka Putra (IDN)',
  gapSec: 0.24,
  featuredBattle: 'Haruto Sato (JPN) chasing Raka Putra (IDN) (0.24s)',
  standingsContext: 'Raka Putra (IDN) P1 (92 pts, 4 wins)',
  recentLines: [],
};

describe('Sprint 23 — Debugging & Bug-Hunter Critical Audit', () => {
  afterEach(() => {
    resetLlmCommentatorCacheForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. enforces single-flight LLM inference mutex (maxConcurrent === 1), WASM-only device, and pipeline reuse', async () => {
    expect(resolveSafeLlmDevice('webgpu')).toBe('wasm');
    expect(resolveSafeLlmDevice('wasm')).toBe('wasm');

    const outbound: LlmWorkerOutboundMessage[] = [];
    let activeInferences = 0;
    let maxConcurrentInferences = 0;
    const resolvers: Array<(val: string) => void> = [];

    const mockPipeline: TextGenCallable = vi.fn(
      () =>
        new Promise<{ generated_text: string }>((resolve) => {
          activeInferences += 1;
          maxConcurrentInferences = Math.max(maxConcurrentInferences, activeInferences);
          resolvers.push((text) => {
            activeInferences -= 1;
            resolve({ generated_text: text });
          });
        }),
    );

    const createPipelineSpy = vi.fn(async (_modelId, opts) => {
      expect(opts.device).toBe('wasm');
      expect(opts.dtype).toBe('q4');
      return mockPipeline;
    });

    const runtime = createLlmWorkerRuntime({
      postMessage: (m) => outbound.push(m),
      createPipeline: createPipelineSpy,
      nowMs: () => 1200,
    });

    // Repeated init calls (even requesting 'webgpu') must coerce to 'wasm' and create pipeline once
    await Promise.all([
      runtime.handleMessage({
        type: 'init',
        requestId: 1,
        modelId: DEFAULT_LLM_MODEL_ID,
        device: 'webgpu',
      }),
      runtime.handleMessage({
        type: 'init',
        requestId: 2,
        modelId: DEFAULT_LLM_MODEL_ID,
        device: 'wasm',
      }),
    ]);

    expect(createPipelineSpy).toHaveBeenCalledTimes(1);
    expect(runtime.getStats().initCount).toBe(1);
    expect(outbound.filter((m) => m.type === 'init_done')).toHaveLength(2);
    expect(outbound.every((m) => (m.type === 'init_done' ? m.backend === 'wasm' : true))).toBe(
      true,
    );

    // Fire 5 overlapping generate requests without awaiting the first -> only 1 runs at a time, latest wins
    const calls = [10, 11, 12, 13, 14].map((reqId) =>
      runtime.handleMessage({
        type: 'generate',
        requestId: reqId,
        payload: SAMPLE_PAYLOAD,
      }),
    );

    expect(activeInferences).toBe(1);
    expect(maxConcurrentInferences).toBe(1);

    // Complete first inference (stale reqId 10) -> suppressed because reqId 14 superseded it, then reqId 14 runs next
    resolvers.shift()?.('Stale line for request ten.');
    await Promise.resolve();
    await Promise.resolve();

    expect(maxConcurrentInferences).toBe(1);
    expect(resolvers).toHaveLength(1);

    resolvers.shift()?.('**Alex:** "Raka Putra (IDN) holds a 0.24s lead through Sector 2!"');
    await Promise.all(calls);

    expect(maxConcurrentInferences).toBe(1);
    const results = outbound.filter(
      (m): m is Extract<LlmWorkerOutboundMessage, { readonly type: 'result' }> =>
        m.type === 'result',
    );
    expect(results).toHaveLength(1);
    expect(results[0]!.requestId).toBe(14);
    expect(results[0]!.text).toBe('Raka Putra (IDN) holds a 0.24s lead through Sector 2!');
  });

  it('2. sends { type: "cancel", requestId } on cancelPending(), setEnabled(false), and commentatorEngine.dispose()', async () => {
    const mock = createMockWorker();
    const llm = createLlmCommentatorEngine({
      workerFactory: () => mock.worker,
      useSharedSingleton: false,
    });

    const initP = llm.initialize();
    await Promise.resolve();
    mock.emit({ type: 'init_done', requestId: mock.initMessages[0]!.requestId, backend: 'wasm' });
    await initP;

    // 2a. Explicit cancelPending() delivers cancel message to worker
    const gen1 = llm.generateLine(SAMPLE_PAYLOAD);
    const req1 = mock.generateMessages[0]!.requestId;
    llm.cancelPending();
    await expect(gen1).resolves.toBeNull();
    expect(mock.cancelMessages.some((m) => m.requestId === req1)).toBe(true);

    // 2b. setEnabled(false) mid-flight delivers cancel message to worker
    const gen2 = llm.generateLine(SAMPLE_PAYLOAD);
    const req2 = mock.generateMessages[1]!.requestId;
    llm.setEnabled(false);
    await expect(gen2).resolves.toBeNull();
    expect(mock.cancelMessages.some((m) => m.requestId === req2)).toBe(true);

    // 2c. commentatorEngine.dispose() cancels pending LLM inference without terminating shared worker
    llm.setEnabled(true);
    const speechSink: CommentatorSpeechSink = {
      isSupported: () => true,
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancel: vi.fn(),
    };
    const commentator = createCommentatorEngine({
      trackName: 'Jakarta Harbor Circuit',
      hostLocation: 'Jakarta',
      llmEngine: llm,
      localAiEnabled: true,
      speechSink,
    });

    const gen3 = llm.generateLine(SAMPLE_PAYLOAD);
    const req3 = mock.generateMessages[2]!.requestId;
    commentator.dispose();
    await expect(gen3).resolves.toBeNull();
    expect(mock.cancelMessages.some((m) => m.requestId === req3)).toBe(true);
    llm.dispose();
  });

  it('3. reuses singleton LLM Web Worker across 5 consecutive race cycles without recreating or terminating it', async () => {
    let workerCreatedCount = 0;
    let sharedMock: MockLlmWorkerController | null = null;
    const workerFactory = (): LlmWorkerLike => {
      workerCreatedCount += 1;
      sharedMock = createMockWorker();
      return sharedMock.worker;
    };

    for (let raceIdx = 1; raceIdx <= 5; raceIdx += 1) {
      const engine = createLlmCommentatorEngine({
        workerFactory,
        useSharedSingleton: true,
      });
      const initP = engine.initialize();
      await Promise.resolve();
      if (raceIdx === 1) {
        sharedMock!.emit({
          type: 'init_done',
          requestId: sharedMock!.initMessages[0]!.requestId,
          backend: 'wasm',
        });
      }
      const res = await initP;
      expect(res.status).toBe('ready');
      expect(res.backend).toBe('wasm');

      // Race ends -> dispose() must keep shared singleton worker alive for next race
      engine.dispose();
      expect(sharedMock!.terminated()).toBe(false);
    }

    expect(workerCreatedCount).toBe(1);
    expect(sharedMock!.initMessages).toHaveLength(1);
    expect(getLlmCommentatorCacheState()).toEqual({
      warm: true,
      backend: 'wasm',
      workerActive: true,
    });
  });

  it('4. strictly sanitizes markdown, nested quotes + speaker prefixes, emojis, decimals, stage notes, and truncated fragments', () => {
    // Nested quotes + markdown + speaker role prefix + emojis + hashtags + decimal gap preserved
    expect(
      sanitizeLlmBroadcastLine(
        '<think>planning...</think>\n"**Alex Mercer (Lead):** \\"Raka Putra (IDN) holds a 0.24s lead over Haruto Sato (JPN)!\\" (excitedly) [crowd cheers] #MarbleGP 🔥\nSee [live timing](https://example.com) for more. This fourth sentence is cut off mid',
      ),
    ).toBe('Raka Putra (IDN) holds a 0.24s lead over Haruto Sato (JPN)! See live timing for more.');

    // Preserves 3-letter country codes and decimal lap times while clipping >2 sentences cleanly
    expect(
      sanitizeLlmBroadcastLine(
        'Elena Vance - Lucas Silva (BRA) clocks 13.842s in Sector 2. That matches the benchmark pace. Extra third sentence.',
      ),
    ).toBe('Lucas Silva (BRA) clocks 13.842s in Sector 2. That matches the benchmark pace.');

    // Rejects incomplete trailing fragment cut off mid-preposition with no terminal punctuation
    expect(sanitizeLlmBroadcastLine('Raka Putra dives into the hairpin ahead of the')).toBeNull();

    // Rejects AI boilerplate or leaked prompt structure
    expect(sanitizeLlmBroadcastLine('As an AI language model, here is a broadcast line.')).toBeNull();
    expect(sanitizeLlmBroadcastLine('Event: live_race_action Circuit: Tokyo')).toBeNull();
  });

  it('5. preserves Linux CI compatibility with both --onnxruntime-node-install-cuda=skip and --onnxruntime-node-install=skip', () => {
    const rootDir = resolve(process.cwd());
    const npmrc = readFileSync(resolve(rootDir, '.npmrc'), 'utf8');
    const ciYml = readFileSync(resolve(rootDir, '.github/workflows/ci.yml'), 'utf8');

    expect(npmrc).toContain('onnxruntime-node-install-cuda=skip');
    expect(npmrc).toContain('onnxruntime-node-install=skip');
    expect(ciYml).toContain('npm ci --onnxruntime-node-install-cuda=skip');
    expect(ciYml).toContain('ONNXRUNTIME_NODE_INSTALL: skip');

    const installUtils = require(
      resolve(rootDir, 'node_modules/onnxruntime-node/script/install-utils.js'),
    ) as { parseInstallFlag: () => unknown };

    const prevInstall = process.env.ONNXRUNTIME_NODE_INSTALL;
    const prevNpmCuda = process.env.npm_config_onnxruntime_node_install_cuda;
    try {
      delete process.env.ONNXRUNTIME_NODE_INSTALL;
      process.env.npm_config_onnxruntime_node_install_cuda = 'skip';
      expect(installUtils.parseInstallFlag()).toBe(false);

      delete process.env.npm_config_onnxruntime_node_install_cuda;
      process.env.ONNXRUNTIME_NODE_INSTALL = 'skip';
      expect(installUtils.parseInstallFlag()).toBe(false);
    } finally {
      if (prevInstall === undefined) delete process.env.ONNXRUNTIME_NODE_INSTALL;
      else process.env.ONNXRUNTIME_NODE_INSTALL = prevInstall;
      if (prevNpmCuda === undefined) delete process.env.npm_config_onnxruntime_node_install_cuda;
      else process.env.npm_config_onnxruntime_node_install_cuda = prevNpmCuda;
    }
  });
});
