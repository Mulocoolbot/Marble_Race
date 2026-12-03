// @vitest-environment jsdom
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resolveSafeWorkerCandidates,
  type KokoroWorkerInboundMessage,
  type KokoroWorkerOutboundMessage,
} from '../../audio/kokoroTtsWorker';
import {
  createNeuralTtsEngine,
  DEFAULT_SYNTHESIS_TIMEOUT_MS,
  getNeuralTtsCacheState,
  resetNeuralTtsCacheForTest,
  type WorkerLike,
} from '../../audio/neuralTtsEngine';
import type { CommentatorSpeechSink } from '../../audio/commentatorEngine';
import {
  createLiveRaceEngine,
  MAX_FRAME_DT,
  MAX_PHYSICS_SUBSTEPS,
} from '../liveRaceEngine';
import { getTrackForRound } from '../tracks';

interface MockWorkerController {
  readonly worker: WorkerLike;
  readonly initMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'init' }>[];
  readonly generateMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'generate' }>[];
  readonly cancelMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'cancel' }>[];
  readonly listenerCount: () => number;
  readonly terminated: () => boolean;
  emit(msg: KokoroWorkerOutboundMessage): void;
}

function createMockWorkerController(): MockWorkerController {
  const messageListeners = new Set<
    (event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void
  >();
  const errorListeners = new Set<
    (event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void
  >();
  const initMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'init' }>[] = [];
  const generateMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'generate' }>[] =
    [];
  const cancelMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'cancel' }>[] = [];
  let isTerminated = false;

  const worker: WorkerLike = {
    postMessage(msg) {
      if (msg.type === 'init') {
        initMessages.push(msg);
        queueMicrotask(() => {
          for (const listener of messageListeners) {
            listener({
              data: {
                type: 'init_done',
                requestId: msg.requestId,
                backend: 'wasm',
              },
            } as MessageEvent<KokoroWorkerOutboundMessage>);
          }
        });
      } else if (msg.type === 'generate') {
        generateMessages.push(msg);
      } else if (msg.type === 'cancel') {
        cancelMessages.push(msg);
      }
    },
    addEventListener(type, listener) {
      if (type === 'message') messageListeners.add(listener);
      else if (type === 'error') errorListeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === 'message') messageListeners.delete(listener);
      else if (type === 'error') errorListeners.delete(listener);
    },
    terminate() {
      isTerminated = true;
      messageListeners.clear();
      errorListeners.clear();
    },
  };

  return {
    worker,
    initMessages,
    generateMessages,
    cancelMessages,
    listenerCount: () => messageListeners.size + errorListeners.size,
    terminated: () => isTerminated,
    emit(msg) {
      for (const listener of Array.from(messageListeners)) {
        listener({ data: msg } as MessageEvent<KokoroWorkerOutboundMessage>);
      }
    },
  };
}

function createMockWebGLRenderer() {
  const canvas = document.createElement('canvas');
  const render = vi.fn();
  const dispose = vi.fn();
  const renderListsDispose = vi.fn();
  const forceContextLoss = vi.fn();

  const renderer = {
    domElement: canvas,
    autoClear: true,
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
    clear: vi.fn(),
    render,
    renderLists: { dispose: renderListsDispose },
    dispose,
    forceContextLoss,
  } as unknown as THREE.WebGLRenderer;

  return {
    renderer,
    canvas,
    render,
    dispose,
    renderListsDispose,
    forceContextLoss,
  };
}

describe('Sprint 16 — Multi-Match WebGL/Rapier Cleanup, Spiral-of-Death Guard & Kokoro Worker Isolation', () => {
  afterEach(() => {
    resetNeuralTtsCacheForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. survives 5 consecutive mount -> step (including 2.5s lag spike) -> dispose cycles with 0 leaks & singleton WASM q8 Kokoro worker', async () => {
    const noopCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      fillText: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((contextId: string) => (contextId === '2d' ? noopCtx : null)) as unknown as HTMLCanvasElement['getContext'],
    );

    const geoDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    const texDisposeSpy = vi.spyOn(THREE.Texture.prototype, 'dispose');
    const worldFreeSpy = vi.spyOn(RAPIER.World.prototype, 'free');
    const worldStepSpy = vi.spyOn(RAPIER.World.prototype, 'step');

    let workerCreateCount = 0;
    let mockWorker: MockWorkerController | null = null;
    const workerFactory = (): WorkerLike => {
      workerCreateCount += 1;
      mockWorker = createMockWorkerController();
      return mockWorker.worker;
    };

    let nowMs = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

    let nextRafId = 0;
    const activeRafs = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = ++nextRafId;
      activeRafs.set(id, cb);
      return id;
    });
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      activeRafs.delete(id);
    });

    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 960 });
    Object.defineProperty(container, 'clientHeight', { value: 540 });
    document.body.appendChild(container);

    const track = getTrackForRound(1);
    const participants = ['IDN', 'JPN', 'BRA', 'GER', 'FRA', 'USA'] as const;

    try {
      expect(MAX_FRAME_DT).toBe(0.05);
      expect(MAX_PHYSICS_SUBSTEPS).toBe(4);

      for (let cycle = 1; cycle <= 5; cycle += 1) {
        const mockGl = createMockWebGLRenderer();
        const prevGeoCount = geoDisposeSpy.mock.calls.length;
        const prevMatCount = matDisposeSpy.mock.calls.length;
        const prevTexCount = texDisposeSpy.mock.calls.length;
        const prevWorldFreeCount = worldFreeSpy.mock.calls.length;

        const engine = await createLiveRaceEngine({
          container,
          blueprint: track,
          participantCodes: participants,
          gridSize: participants.length,
          totalLaps: 2,
          skipTrackIntro: true,
          seed: `stress-cycle-${cycle}`,
          rendererFactory: () => mockGl.renderer,
          neuralTtsOptions: { workerFactory },
        });

        expect(container.contains(mockGl.canvas)).toBe(true);
        expect(activeRafs.size).toBe(1);

        // Step 5 normal frames (~16ms each)
        for (let f = 0; f < 5; f += 1) {
          const [[rafId, cb]] = Array.from(activeRafs.entries());
          activeRafs.delete(rafId);
          nowMs += 16;
          cb(nowMs);
        }

        // Inject a massive 2.5s stall -> Spiral-of-Death guard must cap substeps at MAX_PHYSICS_SUBSTEPS (4)
        const stepsBeforeSpike = worldStepSpy.mock.calls.length;
        const [[spikeRafId, spikeCb]] = Array.from(activeRafs.entries());
        activeRafs.delete(spikeRafId);
        nowMs += 2500;
        spikeCb(nowMs);
        const stepsDuringSpike = worldStepSpy.mock.calls.length - stepsBeforeSpike;
        expect(stepsDuringSpike).toBeLessThanOrEqual(MAX_PHYSICS_SUBSTEPS);
        expect(stepsDuringSpike).toBeGreaterThanOrEqual(1);

        const queuedBeforeDispose = Array.from(activeRafs.entries());
        expect(queuedBeforeDispose).toHaveLength(1);
        const [danglingId, danglingCb] = queuedBeforeDispose[0]!;

        engine.dispose();

        expect(cancelRafSpy).toHaveBeenCalledWith(danglingId);
        expect(activeRafs.size).toBe(0);
        expect(mockGl.renderListsDispose).toHaveBeenCalledTimes(1);
        expect(mockGl.dispose).toHaveBeenCalledTimes(1);
        expect(mockGl.forceContextLoss).toHaveBeenCalledTimes(1);
        expect(container.contains(mockGl.canvas)).toBe(false);
        expect(geoDisposeSpy.mock.calls.length).toBeGreaterThan(prevGeoCount);
        expect(matDisposeSpy.mock.calls.length).toBeGreaterThan(prevMatCount);
        expect(texDisposeSpy.mock.calls.length).toBeGreaterThan(prevTexCount);
        expect(worldFreeSpy.mock.calls.length).toBe(prevWorldFreeCount + 1);

        // Stale RAF callback firing after dispose must be ignored
        const rendersAtDispose = mockGl.render.mock.calls.length;
        nowMs += 16;
        danglingCb(nowMs);
        expect(mockGl.render).toHaveBeenCalledTimes(rendersAtDispose);
        expect(activeRafs.size).toBe(0);

        // Idempotent second dispose must not double-free Rapier world or renderer
        engine.dispose();
        expect(worldFreeSpy.mock.calls.length).toBe(prevWorldFreeCount + 1);
        expect(mockGl.dispose).toHaveBeenCalledTimes(1);
      }

      // Singleton Kokoro worker kept alive across all 5 cycles with WASM q8 default (zero webgpu)
      expect(workerCreateCount).toBe(1);
      expect(mockWorker!.terminated()).toBe(false);
      expect(mockWorker!.initMessages).toHaveLength(1);
      expect(mockWorker!.initMessages[0]!.candidates).toEqual([
        { device: 'wasm', dtype: 'q8' },
        { device: 'wasm', dtype: 'q4' },
      ]);
      expect(getNeuralTtsCacheState()).toEqual({
        warm: true,
        backend: 'wasm',
        workerActive: true,
      });
    } finally {
      container.remove();
    }
  }, 30_000);

  it('2. defaults NeuralTtsEngine to WASM q8, prevents listener leaks on burst speaks, and falls back after 4s watchdog', async () => {
    vi.useFakeTimers();
    const mockWorker = createMockWorkerController();
    const fallbackSpeak = vi.fn((_t: string, _v: number, onEnd: () => void) => onEnd());
    const fallbackSink: CommentatorSpeechSink = {
      isSupported: () => true,
      speak: fallbackSpeak,
      cancel: vi.fn(),
    };

    const mockAudioEngine = {
      playCommentatorPcm: vi.fn(() => ({ stop: vi.fn() })),
      unlock: vi.fn(),
    };

    const engine = createNeuralTtsEngine({
      audioEngine: mockAudioEngine,
      workerFactory: () => mockWorker.worker,
      fallbackSink,
    });

    const initPromise = engine.initialize();
    await vi.runAllTimersAsync();
    const progress = await initPromise;
    expect(progress.status).toBe('ready');
    expect(progress.backend).toBe('wasm');
    expect(mockWorker.initMessages[0]!.candidates[0]).toEqual({ device: 'wasm', dtype: 'q8' });
    expect(mockWorker.listenerCount()).toBe(0);

    // Burst 3 rapid speaks without worker replying -> previous listeners/timers must clean up immediately
    const sink = engine.asSpeechSink();
    const end1 = vi.fn();
    const end2 = vi.fn();
    const end3 = vi.fn();

    sink.speak('Line 1 dropped', 0.8, end1);
    expect(mockWorker.listenerCount()).toBe(2);
    sink.speak('Line 2 dropped', 0.8, end2);
    expect(mockWorker.listenerCount()).toBe(2);
    sink.speak('Line 3 hung', 0.8, end3);
    expect(mockWorker.listenerCount()).toBe(2);
    expect(mockWorker.cancelMessages).toHaveLength(2);

    // Advance past 4-second watchdog timeout -> worker request canceled, listener removed, clean fallback invoked
    await vi.advanceTimersByTimeAsync(DEFAULT_SYNTHESIS_TIMEOUT_MS + 50);
    expect(DEFAULT_SYNTHESIS_TIMEOUT_MS).toBe(4_000);
    expect(mockWorker.listenerCount()).toBe(0);
    expect(mockWorker.cancelMessages).toHaveLength(3);
    expect(fallbackSpeak).toHaveBeenCalledTimes(1);
    expect(fallbackSpeak).toHaveBeenCalledWith('Line 3 hung', 0.8, expect.any(Function), undefined);
    expect(end3).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    engine.dispose();
  });

  it('3. resolveSafeWorkerCandidates strips webgpu without opt-in and abort/dispose triggers zero unhandled rejections', async () => {
    expect(
      resolveSafeWorkerCandidates(
        [
          { device: 'webgpu', dtype: 'q4' },
          { device: 'wasm', dtype: 'q8' },
        ],
        false,
      ),
    ).toEqual([{ device: 'wasm', dtype: 'q8' }]);

    expect(resolveSafeWorkerCandidates([{ device: 'webgpu', dtype: 'q4' }], false)).toEqual([
      { device: 'wasm', dtype: 'q8' },
      { device: 'wasm', dtype: 'q4' },
    ]);

    expect(
      resolveSafeWorkerCandidates(
        [
          { device: 'webgpu', dtype: 'q4' },
          { device: 'wasm', dtype: 'q8' },
        ],
        true,
      ),
    ).toEqual([
      { device: 'webgpu', dtype: 'q4' },
      { device: 'wasm', dtype: 'q8' },
    ]);

    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      // Simulate page navigation abort mid-worker-init followed by late init_error from worker
      const listeners = new Set<
        (event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void
      >();
      let initReqId = 0;
      const slowWorker: WorkerLike = {
        postMessage(msg) {
          if (msg.type === 'init') {
            initReqId = msg.requestId;
          }
        },
        addEventListener(type, listener) {
          if (type === 'message') listeners.add(listener);
        },
        removeEventListener(type, listener) {
          if (type === 'message') listeners.delete(listener);
        },
        terminate: vi.fn(),
      };

      const abortController = new AbortController();
      const loaderSpy = vi.fn(async () => ({
        generate: async () => ({ audio: new Float32Array(10), sampling_rate: 24000 }),
      }));
      const engine = createNeuralTtsEngine({
        workerFactory: () => slowWorker,
        fallbackSink: {
          isSupported: () => false,
          speak: (_t, _v, onEnd) => onEnd(),
          cancel: vi.fn(),
        },
      });

      const initPromise = engine.initialize(undefined, abortController.signal);
      abortController.abort();
      engine.dispose();

      // Emit late init_error after caller aborted/disposed
      for (const listener of Array.from(listeners)) {
        listener({
          data: {
            type: 'init_error',
            requestId: initReqId,
            error: 'Worker aborted mid-download',
          },
        } as MessageEvent<KokoroWorkerOutboundMessage>);
      }

      const settled = await initPromise;
      expect(settled.status).toBe('loading');
      expect(loaderSpy).not.toHaveBeenCalled();

      // Also verify dispose() mid-worker-synthesis settles cleanly without unhandled rejections
      resetNeuralTtsCacheForTest();
      const readyWorker = createMockWorkerController();
      const engine2 = createNeuralTtsEngine({
        audioEngine: { playCommentatorPcm: vi.fn(() => ({ stop: vi.fn() })), unlock: vi.fn() },
        workerFactory: () => readyWorker.worker,
        fallbackSink: {
          isSupported: () => true,
          speak: vi.fn((_t, _v, onEnd) => onEnd()),
          cancel: vi.fn(),
        },
      });
      await engine2.initialize();
      engine2.asSpeechSink().speak('Mid-synthesis dispose', 0.9, vi.fn());
      expect(readyWorker.listenerCount()).toBe(2);
      engine2.dispose();
      expect(readyWorker.listenerCount()).toBe(0);

      await Promise.resolve();
      await Promise.resolve();
      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
