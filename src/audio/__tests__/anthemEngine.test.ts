import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAnthemEngine,
  DEFAULT_ANTHEM_VOLUME,
  getOpeningSceneForBeat,
  OPENING_BEAT_MS,
  OPENING_TOTAL_BEATS,
} from '../anthemEngine';

class FakeAudioParam {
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

class FakeAudioNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

class FakeGainNode extends FakeAudioNode {
  gain = new FakeAudioParam();
}

class FakeOscillatorNode extends FakeAudioNode {
  type: OscillatorType = 'sine';
  frequency = new FakeAudioParam();
  detune = new FakeAudioParam();
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class FakeBufferSourceNode extends FakeAudioNode {
  buffer: AudioBuffer | null = null;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class FakeFilterNode extends FakeAudioNode {
  type: BiquadFilterType = 'lowpass';
  frequency = new FakeAudioParam();
  Q = new FakeAudioParam();
}

class FakeCompressorNode extends FakeAudioNode {
  threshold = new FakeAudioParam();
  knee = new FakeAudioParam();
  ratio = new FakeAudioParam();
  attack = new FakeAudioParam();
  release = new FakeAudioParam();
}

class FakeAudioContext {
  state: AudioContextState = 'running';
  currentTime = 0;
  sampleRate = 44100;
  destination = new FakeAudioNode();

  createGain = vi.fn(() => new FakeGainNode());
  createOscillator = vi.fn(() => new FakeOscillatorNode());
  createBufferSource = vi.fn(() => new FakeBufferSourceNode());
  createBiquadFilter = vi.fn(() => new FakeFilterNode());
  createDynamicsCompressor = vi.fn(() => new FakeCompressorNode());
  createBuffer = vi.fn((_channels: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  }));
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });
}

describe('Sprint 10 — AnthemEngine Lifecycle & Beat-Synced Sequencing', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs startMenuAnthem, fadeOut, fadeIn, setMuted, setVolume, and dispose safely in JSDOM without AudioContext', () => {
    vi.useFakeTimers();
    const engine = createAnthemEngine();

    expect(engine.getState().supported).toBe(false);
    expect(engine.getState().volume).toBe(DEFAULT_ANTHEM_VOLUME);
    expect(engine.getState().muted).toBe(false);

    expect(() => engine.unlock()).not.toThrow();
    expect(() => engine.startMenuAnthem(0.6)).not.toThrow();
    expect(engine.getState().playing).toBe(true);
    expect(engine.getState().mode).toBe('menu');

    expect(() => engine.setMuted(true)).not.toThrow();
    expect(engine.getState().muted).toBe(true);
    expect(() => engine.toggleMute()).not.toThrow();
    expect(engine.getState().muted).toBe(false);

    expect(() => engine.setVolume(0.8)).not.toThrow();
    expect(engine.getState().volume).toBe(0.8);
    expect(() => engine.setVolume(2.5)).not.toThrow();
    expect(engine.getState().volume).toBe(1);

    expect(() => engine.fadeOut(0.4)).not.toThrow();
    expect(engine.getState().mode).toBe('fading_out');

    vi.advanceTimersByTime(450);
    expect(engine.getState().mode).toBe('idle');
    expect(engine.getState().playing).toBe(false);

    expect(() => engine.fadeIn(0.4)).not.toThrow();
    expect(engine.getState().mode).toBe('menu');
    expect(engine.getState().playing).toBe(true);

    expect(() => engine.stop()).not.toThrow();
    expect(engine.getState().playing).toBe(false);

    expect(() => engine.dispose()).not.toThrow();
  });

  it('controls Web Audio gains and drives exact 128-BPM beat-synced opening scene callbacks', () => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', FakeAudioContext);

    const engine = createAnthemEngine();
    expect(engine.getState().supported).toBe(true);

    engine.unlock();
    expect(engine.getState().unlocked).toBe(true);

    engine.startMenuAnthem(0.5);
    expect(engine.getState().mode).toBe('menu');

    const scenes: number[] = [];
    const beats: number[] = [];
    const onComplete = vi.fn();

    engine.playOpeningSequence({
      onSceneChange: (sceneIdx) => scenes.push(sceneIdx),
      onBeat: (beatIdx) => beats.push(beatIdx),
      onComplete,
    });

    expect(engine.getState().mode).toBe('opening');
    expect(engine.getState().playing).toBe(true);

    // Beat 0 fires immediately
    vi.advanceTimersByTime(10);
    expect(scenes).toEqual([0]);
    expect(beats).toEqual([0]);

    // Advance across all 4 scenes (beats 0..23)
    vi.advanceTimersByTime(Math.ceil(OPENING_TOTAL_BEATS * OPENING_BEAT_MS) + 20);

    expect(scenes).toEqual([0, 1, 2, 3]);
    expect(beats).toHaveLength(OPENING_TOTAL_BEATS);
    expect(getOpeningSceneForBeat(0)).toBe(0);
    expect(getOpeningSceneForBeat(6)).toBe(1);
    expect(getOpeningSceneForBeat(12)).toBe(2);
    expect(getOpeningSceneForBeat(18)).toBe(3);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(engine.getState().mode).toBe('idle');
    expect(engine.getState().playing).toBe(false);

    engine.dispose();
  });
});
