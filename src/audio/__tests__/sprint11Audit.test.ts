import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCommentatorEngine } from '../commentatorEngine';
import type {
  KokoroWorkerInboundMessage,
  KokoroWorkerOutboundMessage,
} from '../kokoroTtsWorker';
import {
  createNeuralTtsEngine,
  getNeuralTtsCacheState,
  resetNeuralTtsCacheForTest,
  type WorkerLike,
} from '../neuralTtsEngine';
import { createRaceAudioEngine } from '../raceAudioEngine';

class TrackedAudioParam {
  value = 0;
  setValueAtTime = vi.fn((val: number) => {
    this.value = val;
  });
  linearRampToValueAtTime = vi.fn((val: number) => {
    this.value = val;
  });
  exponentialRampToValueAtTime = vi.fn((val: number) => {
    this.value = val;
  });
  setTargetAtTime = vi.fn((val: number) => {
    this.value = val;
  });
}

class TrackedAudioNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

class TrackedGainNode extends TrackedAudioNode {
  gain = new TrackedAudioParam();
}

class TrackedBufferSourceNode extends TrackedAudioNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class TrackedFilterNode extends TrackedAudioNode {
  type: BiquadFilterType = 'bandpass';
  frequency = new TrackedAudioParam();
  Q = new TrackedAudioParam();
}

class TrackedCompressorNode extends TrackedAudioNode {
  threshold = new TrackedAudioParam();
  knee = new TrackedAudioParam();
  ratio = new TrackedAudioParam();
  attack = new TrackedAudioParam();
  release = new TrackedAudioParam();
}

function installTrackedAudioContext() {
  const bufferSources: TrackedBufferSourceNode[] = [];
  const gainNodes: TrackedGainNode[] = [];

  class MockAudioContext {
    state: AudioContextState = 'running';
    currentTime = 0;
    sampleRate = 44100;
    destination = new TrackedAudioNode();
    resume = vi.fn(async () => {
      this.state = 'running';
    });
    suspend = vi.fn(async () => {
      this.state = 'suspended';
    });
    close = vi.fn(async () => {
      this.state = 'closed';
    });
    createDynamicsCompressor = vi.fn(() => new TrackedCompressorNode());
    createGain = vi.fn(() => {
      const g = new TrackedGainNode();
      gainNodes.push(g);
      return g;
    });
    createBiquadFilter = vi.fn(() => new TrackedFilterNode());
    createBuffer = vi.fn((_channels: number, len: number) => {
      const data = new Float32Array(len);
      return {
        getChannelData: () => data,
      };
    });
    createBufferSource = vi.fn(() => {
      const src = new TrackedBufferSourceNode();
      bufferSources.push(src);
      return src;
    });
  }

  vi.stubGlobal('AudioContext', MockAudioContext);
  return { bufferSources, gainNodes };
}

interface MockKokoroWorkerController {
  readonly worker: WorkerLike;
  readonly initMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'init' }>[];
  readonly generateMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'generate' }>[];
  readonly cancelMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'cancel' }>[];
  readonly terminated: () => boolean;
  emit(msg: KokoroWorkerOutboundMessage): void;
}

function createMockWorker(): MockKokoroWorkerController {
  const listeners = new Set<(event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void>();
  const initMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'init' }>[] = [];
  const generateMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'generate' }>[] =
    [];
  const cancelMessages: Extract<KokoroWorkerInboundMessage, { readonly type: 'cancel' }>[] = [];
  let isTerminated = false;

  const worker: WorkerLike = {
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
        listener({ data: msg } as MessageEvent<KokoroWorkerOutboundMessage>);
      }
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

describe('Sprint 11 — Debugging & Bug-Hunter Audit Suite', () => {
  afterEach(() => {
    resetNeuralTtsCacheForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('1. stops & disconnects active Kokoro Web Audio source cleanly on Priority 1 preemption and discards stale worker audio', async () => {
    const { bufferSources } = installTrackedAudioContext();
    const mockWorker = createMockWorker();
    const audioEngine = createRaceAudioEngine();
    audioEngine.unlock();

    const neuralTts = createNeuralTtsEngine({
      audioEngine,
      workerFactory: () => mockWorker.worker,
      preferWebGpu: false,
    });

    const initPromise = neuralTts.initialize();
    await flushMicrotasks();
    expect(mockWorker.initMessages).toHaveLength(1);
    mockWorker.emit({
      type: 'init_done',
      requestId: mockWorker.initMessages[0]!.requestId,
      backend: 'wasm',
    });
    const initRes = await initPromise;
    expect(initRes.status).toBe('ready');
    expect(initRes.backend).toBe('wasm');

    let nowMs = 10_000;
    const commentator = createCommentatorEngine({
      trackName: 'Jakarta Circuit',
      hostLocation: 'Jakarta',
      now: () => nowMs,
      speechSink: neuralTts.asSpeechSink(),
      getVolume: () => audioEngine.getEffectiveCommentatorVolume(),
      onSpeakingChange: (speaking) => audioEngine.setCommentatorSpeaking(speaking),
    });

    // 3 background sources (crowd, weather, roll) created by ensureGraph()
    const baseSourceCount = bufferSources.length;

    // 1. Start Priority 3 commentary
    commentator.enqueue({
      text: 'Aerial drone sweeping over Jakarta Circuit.',
      priority: 3,
      kind: 'camera_pov_flavor',
      pov: 'drone',
    });
    expect(mockWorker.generateMessages).toHaveLength(1);
    const p3ReqId = mockWorker.generateMessages[0]!.requestId;

    // Worker returns P3 audio -> Web Audio source #1 starts
    mockWorker.emit({
      type: 'audio',
      requestId: p3ReqId,
      audio: new Float32Array([0.1, 0.2, 0.3, 0.4]),
      samplingRate: 24000,
    });
    await flushMicrotasks();
    expect(bufferSources.length).toBe(baseSourceCount + 1);
    const p3Source = bufferSources[baseSourceCount]!;
    expect(p3Source.start).toHaveBeenCalledTimes(1);
    expect(p3Source.stop).not.toHaveBeenCalled();

    // 2. Priority 1 Red Flag arrives mid-speech -> MUST immediately stop() & disconnect() p3Source and cancel worker
    nowMs += 250;
    commentator.enqueue({
      text: 'Red flag! Race stopped!',
      priority: 1,
      kind: 'red_flag',
      pov: 'drone',
    });
    expect(p3Source.stop).toHaveBeenCalledTimes(1);
    expect(p3Source.disconnect).toHaveBeenCalledTimes(1);
    expect(mockWorker.generateMessages).toHaveLength(2);
    const p1ReqId = mockWorker.generateMessages[1]!.requestId;

    mockWorker.emit({
      type: 'audio',
      requestId: p1ReqId,
      audio: new Float32Array([0.5, -0.5, 0.5]),
      samplingRate: 24000,
    });
    await flushMicrotasks();
    expect(bufferSources.length).toBe(baseSourceCount + 2);
    const p1Source = bufferSources[baseSourceCount + 1]!;
    expect(p1Source.start).toHaveBeenCalledTimes(1);
    expect(p1Source.stop).not.toHaveBeenCalled();

    // Finish P1 cleanly via Web Audio onended
    p1Source.onended?.();
    expect(commentator.getState().isSpeaking).toBe(false);

    // 3. Verify late/stale worker synthesis after P1 preempts an in-flight P3 synthesis is discarded
    nowMs += 10_000;
    const queuedStale = commentator.enqueue({
      text: 'Another P3 line in synthesis.',
      priority: 3,
      kind: 'camera_pov_flavor',
      pov: 'spectator',
    });
    expect(queuedStale).toBe(true);
    const staleReqId = mockWorker.generateMessages[2]!.requestId;
    nowMs += 100;
    commentator.enqueue({
      text: 'Lights out and away we go!',
      priority: 1,
      kind: 'lights_out',
      pov: 'trackside',
    });
    expect(mockWorker.cancelMessages.some((m) => m.requestId === staleReqId)).toBe(true);

    const sourcesBeforeLateArrival = bufferSources.length;
    mockWorker.emit({
      type: 'audio',
      requestId: staleReqId,
      audio: new Float32Array([0.9, 0.9]),
      samplingRate: 24000,
    });
    await flushMicrotasks();
    expect(bufferSources.length).toBe(sourcesBeforeLateArrival);

    // 4. Verify setTtsEnabled(false) mid-speech stops active source & prevents commentator deadlock
    const lightsOutReqId = mockWorker.generateMessages[3]!.requestId;
    mockWorker.emit({
      type: 'audio',
      requestId: lightsOutReqId,
      audio: new Float32Array([0.2, -0.2]),
      samplingRate: 24000,
    });
    await flushMicrotasks();
    const lightsOutSource = bufferSources[bufferSources.length - 1]!;
    expect(commentator.getState().isSpeaking).toBe(true);

    commentator.setTtsEnabled(false);
    expect(lightsOutSource.stop).toHaveBeenCalledTimes(1);
    expect(commentator.getState().isSpeaking).toBe(false);

    commentator.dispose();
    neuralTts.dispose();
    audioEngine.dispose();
  });

  it('2. caches Kokoro-82M Web Worker singleton across races and deduplicates concurrent initializations', async () => {
    let workerCreatedCount = 0;
    let sharedMock: MockKokoroWorkerController | null = null;
    const workerFactory = (): WorkerLike => {
      workerCreatedCount += 1;
      sharedMock = createMockWorker();
      return sharedMock.worker;
    };

    // Concurrent StrictMode double-mount -> only 1 worker & 1 init message
    const engineA = createNeuralTtsEngine({ workerFactory, preferWebGpu: false });
    const engineB = createNeuralTtsEngine({ workerFactory, preferWebGpu: false });
    const pA = engineA.initialize();
    const pB = engineB.initialize();
    await flushMicrotasks();

    expect(workerCreatedCount).toBe(1);
    expect(sharedMock!.initMessages).toHaveLength(1);
    sharedMock!.emit({
      type: 'init_done',
      requestId: sharedMock!.initMessages[0]!.requestId,
      backend: 'wasm',
    });
    const [resA, resB] = await Promise.all([pA, pB]);
    expect(resA.status).toBe('ready');
    expect(resB.status).toBe('ready');
    expect(getNeuralTtsCacheState()).toEqual({
      warm: true,
      backend: 'wasm',
      workerActive: true,
    });

    // Exiting Race 1 (dispose) keeps singleton worker warm for Race 2
    engineA.dispose();
    engineB.dispose();
    expect(sharedMock!.terminated()).toBe(false);

    const race2Engine = createNeuralTtsEngine({ workerFactory, preferWebGpu: false });
    const race2Res = await race2Engine.initialize();
    expect(race2Res.status).toBe('ready');
    expect(workerCreatedCount).toBe(1);
    expect(sharedMock!.initMessages).toHaveLength(1);
    race2Engine.dispose();
  });

  it('3. settles hung Web Audio playback via safety watchdog when AudioContext never fires onended', async () => {
    vi.useFakeTimers();
    const { bufferSources } = installTrackedAudioContext();
    const mockWorker = createMockWorker();
    const audioEngine = createRaceAudioEngine();
    audioEngine.unlock();

    const neuralTts = createNeuralTtsEngine({
      audioEngine,
      workerFactory: () => mockWorker.worker,
      preferWebGpu: false,
    });
    const initP = neuralTts.initialize();
    await flushMicrotasks();
    mockWorker.emit({
      type: 'init_done',
      requestId: mockWorker.initMessages[0]!.requestId,
      backend: 'wasm',
    });
    await initP;

    const onEnd = vi.fn();
    neuralTts.asSpeechSink().speak('Testing hung audio watchdog', 1.0, onEnd);
    const reqId = mockWorker.generateMessages[0]!.requestId;
    // 2400 samples @ 24kHz = 100ms audio; watchdog triggers at max(2000, 100 + 2500) = 2600ms
    mockWorker.emit({
      type: 'audio',
      requestId: reqId,
      audio: new Float32Array(2400),
      samplingRate: 24000,
    });
    await flushMicrotasks();

    const activeSource = bufferSources[bufferSources.length - 1]!;
    expect(activeSource.start).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();

    // Advance past watchdog margin without firing onended
    await vi.advanceTimersByTimeAsync(2700);
    expect(activeSource.stop).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    neuralTts.dispose();
    audioEngine.dispose();
  });
});
