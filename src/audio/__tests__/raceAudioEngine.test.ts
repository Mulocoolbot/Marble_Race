// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  clampMarbleSfxGain,
  createRaceAudioEngine,
  DEFAULT_COMMENTATOR_GAIN,
  DEFAULT_CROWD_GAIN,
  DEFAULT_MARBLE_SFX_GAIN,
  MAX_MARBLE_SFX_GAIN,
  MIN_MARBLE_SFX_GAIN,
} from '../raceAudioEngine';

describe('Sprint 8 — RaceAudioEngine Balance & Clamp Rules', () => {
  it('uses balanced default gains (Commentator 100%, Crowd 65%, Marble SFX 15%) and strictly clamps Marble SFX to 10–20%', () => {
    expect(DEFAULT_COMMENTATOR_GAIN).toBe(1.0);
    expect(DEFAULT_CROWD_GAIN).toBe(0.65);
    expect(DEFAULT_MARBLE_SFX_GAIN).toBe(0.15);
    expect(clampMarbleSfxGain(0.0)).toBe(MIN_MARBLE_SFX_GAIN);
    expect(clampMarbleSfxGain(0.05)).toBe(0.1);
    expect(clampMarbleSfxGain(0.16)).toBe(0.16);
    expect(clampMarbleSfxGain(0.9)).toBe(MAX_MARBLE_SFX_GAIN);

    const audio = createRaceAudioEngine();
    expect(audio.getState().volumes).toEqual({
      master: 1.0,
      commentator: 1.0,
      crowd: 0.65,
      marbleSfx: 0.15,
    });

    // Attempting to push marbleSfx outside 10–20% is clamped automatically
    audio.setVolumes({ marbleSfx: 0.85 });
    expect(audio.getState().volumes.marbleSfx).toBe(0.2);

    audio.setVolumes({ marbleSfx: 0.01 });
    expect(audio.getState().volumes.marbleSfx).toBe(0.1);

    // Mute sets effective commentator volume to 0
    expect(audio.getEffectiveCommentatorVolume()).toBe(1.0);
    audio.setMuted(true);
    expect(audio.getEffectiveCommentatorVolume()).toBe(0);
    audio.setMuted(false);
    audio.setVolumes({ master: 0.8, commentator: 0.5 });
    expect(audio.getEffectiveCommentatorVolume()).toBeCloseTo(0.4, 5);

    audio.resetDefaultVolumes();
    expect(audio.getState().volumes.marbleSfx).toBe(0.15);
    audio.dispose();
  });
});
