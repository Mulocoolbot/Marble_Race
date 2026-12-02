import { describe, expect, it, vi } from 'vitest';
import {
  createNeuralTtsEngine,
  resetNeuralTtsCacheForTest,
  type KokoroModelLoader,
} from '../neuralTtsEngine';
import type { CommentatorSpeechSink } from '../commentatorEngine';
import type { RaceAudioEngine } from '../raceAudioEngine';

describe('Sprint 11 — Neural TTS Engine (Kokoro-82M + Web Audio Bus + Fallback)', () => {
  it('falls back from WebGPU to WASM, reports progress, and routes synthesized PCM through Web Audio master bus', async () => {
    resetNeuralTtsCacheForTest();
    const progressUpdates: number[] = [];
    const playCommentatorPcm = vi.fn(() => ({ stop: vi.fn() }));
    const mockAudioEngine: Pick<RaceAudioEngine, 'playCommentatorPcm' | 'unlock'> = {
      playCommentatorPcm,
      unlock: vi.fn(),
    };

    const generateMock = vi.fn(async () => ({
      audio: new Float32Array([0.1, -0.1, 0.2, -0.2]),
      sampling_rate: 24000,
    }));

    const loaderMock: KokoroModelLoader = vi.fn(async (_modelId, opts) => {
      opts.progress_callback?.({ status: 'progress', progress: 50, file: 'model_q8.onnx' });
      return { generate: generateMock };
    });

    const engine = createNeuralTtsEngine({
      audioEngine: mockAudioEngine,
      loader: loaderMock,
      preferWebGpu: false,
      onProgress: (p) => progressUpdates.push(p.progressPercent),
    });

    const result = await engine.initialize();
    expect(result.status).toBe('ready');
    expect(result.backend).toBe('wasm');
    expect(result.progressPercent).toBe(100);
    expect(progressUpdates.some((p) => p > 0 && p < 100)).toBe(true);
    expect(loaderMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ device: 'wasm', dtype: 'q8' }),
    );

    const sink = engine.asSpeechSink();
    expect(sink.getBackend?.()).toBe('wasm');

    const onEnd = vi.fn();
    sink.speak('Lights out at Jakarta!', 0.9, onEnd, {
      speaker: 'alex',
      voiceId: 'am_michael',
      gender: 'male',
      emotion: 'explosive',
      speed: 1.18,
      pitch: 1.1,
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(generateMock).toHaveBeenCalledWith('Lights out at Jakarta!', {
      voice: 'am_michael',
      speed: 1.18,
    });
    expect(playCommentatorPcm).toHaveBeenCalledTimes(1);
    expect(playCommentatorPcm).toHaveBeenCalledWith(
      expect.any(Float32Array),
      24000,
      expect.any(Function),
    );
    engine.dispose();
  });

  it('discards stale async Kokoro output when canceled/preempted before synthesis finishes', async () => {
    resetNeuralTtsCacheForTest();
    let resolveGenerate: ((val: { audio: Float32Array; sampling_rate: number }) => void) | undefined;
    const pendingAudio = new Promise<{ audio: Float32Array; sampling_rate: number }>((resolve) => {
      resolveGenerate = resolve;
    });
    const playCommentatorPcm = vi.fn(() => ({ stop: vi.fn() }));
    const loaderMock: KokoroModelLoader = async () => ({
      generate: () => pendingAudio,
    });

    const engine = createNeuralTtsEngine({
      audioEngine: { playCommentatorPcm, unlock: vi.fn() },
      loader: loaderMock,
      preferWebGpu: false,
    });
    await engine.initialize();

    const sink = engine.asSpeechSink();
    sink.speak('Old line preempted', 1.0, vi.fn(), {
      speaker: 'elena',
      voiceId: 'af_heart',
      gender: 'female',
      emotion: 'analytical',
      speed: 1.0,
      pitch: 1.01,
    });

    // Preempt / cancel before Kokoro promise resolves
    sink.cancel();
    resolveGenerate?.({ audio: new Float32Array([0.3, 0.4]), sampling_rate: 24000 });
    await Promise.resolve();
    await Promise.resolve();

    expect(playCommentatorPcm).not.toHaveBeenCalled();
    engine.dispose();
  });

  it('gracefully falls back to SpeechSynthesis sink if Kokoro model fails to load', async () => {
    resetNeuralTtsCacheForTest();
    const fallbackSpeak = vi.fn((_t, _v, onEnd: () => void) => onEnd());
    const fallbackSink: CommentatorSpeechSink = {
      isSupported: () => true,
      speak: fallbackSpeak,
      cancel: vi.fn(),
    };

    const failingLoader: KokoroModelLoader = async () => {
      throw new Error('Network offline');
    };

    const engine = createNeuralTtsEngine({
      fallbackSink,
      loader: failingLoader,
      preferWebGpu: false,
    });

    const initState = await engine.initialize();
    expect(initState.status).toBe('fallback');
    expect(initState.backend).toBe('speech_synthesis');
    expect(initState.progressPercent).toBe(100);

    const onEnd = vi.fn();
    engine.asSpeechSink().speak('Fallback voice active', 1.0, onEnd);
    expect(fallbackSpeak).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
    engine.dispose();
  });
});
