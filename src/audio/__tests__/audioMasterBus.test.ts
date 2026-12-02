import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAnthemEngine } from '../anthemEngine';
import {
  createAudioMasterBus,
  getAudioMasterBus,
  resetAudioMasterBusForTest,
} from '../audioMasterBus';
import { createNeuralTtsEngine, resetNeuralTtsCacheForTest } from '../neuralTtsEngine';
import { createRaceAudioEngine } from '../raceAudioEngine';

class BusTestAudioParam {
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
  cancelScheduledValues = vi.fn();
}

class BusTestAudioNode {
  connectedTargets: unknown[] = [];
  connect = vi.fn((target: unknown) => {
    this.connectedTargets.push(target);
    return target;
  });
  disconnect = vi.fn();
}

class BusTestGainNode extends BusTestAudioNode {
  gain = new BusTestAudioParam();
}

class BusTestOscillatorNode extends BusTestAudioNode {
  type: OscillatorType = 'sine';
  frequency = new BusTestAudioParam();
  detune = new BusTestAudioParam();
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class BusTestBufferSourceNode extends BusTestAudioNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class BusTestFilterNode extends BusTestAudioNode {
  type: BiquadFilterType = 'lowpass';
  frequency = new BusTestAudioParam();
  Q = new BusTestAudioParam();
}

class BusTestCompressorNode extends BusTestAudioNode {
  threshold = new BusTestAudioParam();
  knee = new BusTestAudioParam();
  ratio = new BusTestAudioParam();
  attack = new BusTestAudioParam();
  release = new BusTestAudioParam();
}

class BusTestMediaStreamDestNode extends BusTestAudioNode {
  stream = {
    id: 'master-bus-stream',
    getAudioTracks: () => [{ id: 'master-audio-track', kind: 'audio', readyState: 'live' }],
  } as unknown as MediaStream;
}

function installSharedBusAudioContext() {
  let contextCreatedCount = 0;
  const instances: MockBusAudioContext[] = [];

  class MockBusAudioContext {
    state: AudioContextState = 'running';
    currentTime = 0;
    sampleRate = 48000;
    destination = new BusTestAudioNode();
    gainNodes: BusTestGainNode[] = [];
    streamDestinations: BusTestMediaStreamDestNode[] = [];
    bufferSources: BusTestBufferSourceNode[] = [];
    close = vi.fn(async () => {
      this.state = 'closed';
    });
    resume = vi.fn(async () => {
      this.state = 'running';
    });
    suspend = vi.fn(async () => {
      this.state = 'suspended';
    });
    createGain = vi.fn(() => {
      const g = new BusTestGainNode();
      this.gainNodes.push(g);
      return g;
    });
    createDynamicsCompressor = vi.fn(() => new BusTestCompressorNode());
    createBiquadFilter = vi.fn(() => new BusTestFilterNode());
    createOscillator = vi.fn(() => new BusTestOscillatorNode());
    createBuffer = vi.fn((_channels: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    }));
    createBufferSource = vi.fn(() => {
      const src = new BusTestBufferSourceNode();
      this.bufferSources.push(src);
      return src;
    });
    createMediaStreamDestination = vi.fn(() => {
      const dest = new BusTestMediaStreamDestNode();
      this.streamDestinations.push(dest);
      return dest;
    });

    constructor() {
      contextCreatedCount += 1;
      instances.push(this);
    }
  }

  vi.stubGlobal('AudioContext', MockBusAudioContext);
  return {
    getContextCount: () => contextCreatedCount,
    instances,
  };
}

describe('Sprint 12 — Unified AudioMasterBus', () => {
  afterEach(() => {
    resetAudioMasterBusForTest();
    resetNeuralTtsCacheForTest();
    vi.unstubAllGlobals();
  });

  it('routes anthemEngine, raceAudioEngine, and neuralTtsEngine through one shared AudioContext and exposes MediaStreamDestination', async () => {
    const mock = installSharedBusAudioContext();
    const bus = getAudioMasterBus();

    const anthem = createAnthemEngine();
    anthem.unlock();

    const raceAudio = createRaceAudioEngine();
    raceAudio.unlock();

    const neuralTts = createNeuralTtsEngine({
      audioEngine: raceAudio,
      preferWebGpu: false,
      loader: async () => ({
        generate: async () => ({
          audio: new Float32Array([0.1, -0.1, 0.2]),
          sampling_rate: 24000,
        }),
      }),
    });
    await neuralTts.initialize();

    const stream = bus.getAudioStream();
    expect(stream).not.toBeNull();
    expect(raceAudio.getMasterAudioStream()).toBe(stream);
    expect(mock.getContextCount()).toBe(1);

    // Speak through Kokoro PCM -> routes into shared AudioContext without creating a second context
    const onEnd = vi.fn();
    neuralTts.asSpeechSink().speak('Master bus commentary test', 1.0, onEnd);
    await Promise.resolve();
    await Promise.resolve();

    expect(mock.getContextCount()).toBe(1);
    const sharedCtx = mock.instances[0]!;
    expect(sharedCtx.createMediaStreamDestination).toHaveBeenCalledTimes(1);

    // Disposing individual sub-engines must NOT close the shared AudioContext
    anthem.dispose();
    raceAudio.dispose();
    neuralTts.dispose();
    expect(sharedCtx.close).not.toHaveBeenCalled();

    // Only disposing the master bus itself closes the shared AudioContext
    bus.dispose();
    expect(sharedCtx.close).toHaveBeenCalledTimes(1);
  });

  it('supports standalone playPcm and handles environments without createMediaStreamDestination', () => {
    class MinimalAudioContext {
      state: AudioContextState = 'running';
      currentTime = 0;
      sampleRate = 44100;
      destination = new BusTestAudioNode();
      createGain = vi.fn(() => new BusTestGainNode());
      createDynamicsCompressor = vi.fn(() => new BusTestCompressorNode());
      createBuffer = vi.fn((_c: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      }));
      createBufferSource = vi.fn(() => new BusTestBufferSourceNode());
      resume = vi.fn(async () => {
        this.state = 'running';
      });
      close = vi.fn(async () => {
        this.state = 'closed';
      });
    }

    vi.stubGlobal('AudioContext', MinimalAudioContext);
    const bus = createAudioMasterBus();

    expect(bus.isSupported()).toBe(true);
    expect(bus.getAudioStream()).toBeNull();

    const handle = bus.playPcm(new Float32Array([0.2, -0.2]), 24000, 0.8);
    expect(handle).not.toBeNull();
    handle?.stop();
    bus.dispose();
  });
});
