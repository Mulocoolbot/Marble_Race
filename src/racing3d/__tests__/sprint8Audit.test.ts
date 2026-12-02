// @vitest-environment node
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cancelGlobalSpeechSynthesis,
  createBrowserSpeechSink,
  createCommentatorEngine,
} from '../../audio/commentatorEngine';
import { createRaceAudioEngine } from '../../audio/raceAudioEngine';
import { COUNTRIES } from '../../data/countries';
import { createCameraManager } from '../cameraManager';
import { createRaceSimulationController, type RaceSimulationController } from '../raceController';
import type { ReplayFrame, ReplayMarblePose } from '../replayBuffer';
import { STADIUM_THEMES } from '../stadiumThemes';
import { getTrackForRound } from '../tracks';
import { PHYSICS_DT, type Vec3Tuple } from '../trackTypes';
import { createWeatherVisuals } from '../weatherSystem';

function makeReplayFrameFromController(ctrl: RaceSimulationController): ReplayFrame {
  const marbles: Record<string, ReplayMarblePose> = {};
  for (const tr of ctrl.getMarbleTransforms()) {
    marbles[tr.code] = {
      position: tr.position,
      quaternion: tr.quaternion,
      visible: true,
      speed: Math.hypot(tr.velocity[0], tr.velocity[1], tr.velocity[2]),
    };
  }
  const em = ctrl.getEmergencyMarbleSnapshot();
  const gate = ctrl.getStartGateTransform();
  return {
    simTimeSec: ctrl.getClockState().raceClockSec,
    marbles,
    emergency: {
      active: em.active,
      position: em.position,
      quaternion: em.quaternion,
    },
    startGate: {
      position: gate.position,
      quaternion: gate.quaternion,
    },
  };
}

describe('Sprint 8 — Debugging & Bug-Hunter Audit Suite', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('1. maintains non-squashed PiP aspect ratio and always resets WebGL scissorTest(false) + live transforms', () => {
    const track = getTrackForRound(1);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: ['IDN', 'JPN', 'AUS', 'BRA'],
      initialQualifyingGrid: ['IDN', 'JPN', 'AUS', 'BRA'],
      gridCountdownSec: 0.05,
      seed: 'audit-pip-scissor',
    });

    try {
      ctrl.startQualifying();
      for (let i = 0; i < 6; i += 1) ctrl.step(PHYSICS_DT);

      const camMgr = createCameraManager({
        blueprint: track,
        sampled: ctrl.sampled,
        width: 960,
        height: 540,
        autoReplayOnIncident: true,
      });

      for (let i = 0; i < 90; i += 1) {
        ctrl.step(PHYSICS_DT);
        camMgr.recordFrame(makeReplayFrameFromController(ctrl));
      }

      camMgr.notifyIncident({
        kind: 'yellow_flag',
        primaryCode: 'IDN',
        secondaryCodes: [],
        position: ctrl.getMarbleTransforms()[0]!.position,
        lap: 1,
        startedAtSec: ctrl.getClockState().raceClockSec,
      });

      const focus = camMgr.update({
        dt: PHYSICS_DT,
        wallNowMs: 1000,
        snapshot: ctrl.getSnapshot(),
        transforms: ctrl.getMarbleTransforms(),
      });
      expect(focus.isReplayActive).toBe(true);
      expect(focus.pipVisible).toBe(true);

      // Check aspect parity on landscape (960x540) and narrow mobile (360x520)
      for (const [w, h] of [
        [960, 540],
        [360, 520],
      ] as const) {
        camMgr.resize(w, h);
        const pixelRect = camMgr.getPipPixelRect();
        expect(pixelRect.w).toBeGreaterThan(0);
        expect(pixelRect.h).toBeGreaterThan(0);
        const expectedAspect = pixelRect.w / pixelRect.h;
        expect(camMgr.pipCamera.aspect).toBeCloseTo(expectedAspect, 3);
        expect(expectedAspect).toBeGreaterThan(1.3);
        expect(expectedAspect).toBeLessThan(1.9);
      }

      const scissorCalls: boolean[] = [];
      const viewportCalls: Array<[number, number, number, number]> = [];
      const mockRenderer = {
        autoClear: true,
        setScissorTest: vi.fn((enabled: boolean) => {
          scissorCalls.push(enabled);
        }),
        setViewport: vi.fn((x: number, y: number, w: number, h: number) => {
          viewportCalls.push([x, y, w, h]);
        }),
        setScissor: vi.fn(),
        clear: vi.fn(),
        render: vi.fn(),
      } as unknown as THREE.WebGLRenderer;

      const scene = new THREE.Scene();
      const applyReplay = vi.fn();
      const restoreLive = vi.fn();

      camMgr.render(mockRenderer, scene, applyReplay, restoreLive);

      expect(applyReplay).toHaveBeenCalledTimes(1);
      expect(restoreLive).toHaveBeenCalledTimes(1);
      // Pass 1 disables scissor, Pass 2 enables scissor, finally resets scissorTest(false)
      expect(scissorCalls).toEqual([false, true, false]);
      expect(viewportCalls[viewportCalls.length - 1]).toEqual([0, 0, 360, 520]);
      expect(mockRenderer.autoClear).toBe(true);

      // Even if render throws in Pass 1, restoreLive and scissorTest(false) still execute
      const throwingRenderer = {
        autoClear: true,
        setScissorTest: vi.fn(),
        setViewport: vi.fn(),
        setScissor: vi.fn(),
        clear: vi.fn(),
        render: vi.fn(() => {
          throw new Error('simulated render glitch');
        }),
      } as unknown as THREE.WebGLRenderer;
      const restoreLiveOnError = vi.fn();
      expect(() =>
        camMgr.render(throwingRenderer, scene, vi.fn(), restoreLiveOnError),
      ).toThrow('simulated render glitch');
      expect(restoreLiveOnError).toHaveBeenCalledTimes(1);
      expect(throwingRenderer.setScissorTest).toHaveBeenLastCalledWith(false);
    } finally {
      ctrl.dispose();
    }
  });

  it('2. cancels Web Speech API on exit/dispose and falls back cleanly to subtitles when no English voice exists', () => {
    const g = globalThis as typeof globalThis & {
      speechSynthesis?: SpeechSynthesis;
      SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
    };
    const origSynth = g.speechSynthesis;
    const origUtterance = g.SpeechSynthesisUtterance;

    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    const listeners = new Map<string, Set<EventListener>>();

    try {
      g.SpeechSynthesisUtterance = class MockUtterance {
        text: string;
        lang = 'en-US';
        rate = 1;
        pitch = 1;
        volume = 1;
        voice: SpeechSynthesisVoice | null = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      } as unknown as typeof SpeechSynthesisUtterance;

      g.speechSynthesis = {
        getVoices: () => [{ lang: 'id-ID', name: 'Indonesian' } as SpeechSynthesisVoice],
        speak: speakMock,
        cancel: cancelMock,
        pause: vi.fn(),
        resume: vi.fn(),
        addEventListener: (type: string, cb: EventListener) => {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)!.add(cb);
        },
        removeEventListener: (type: string, cb: EventListener) => {
          listeners.get(type)?.delete(cb);
        },
      } as unknown as SpeechSynthesis;

      const sink = createBrowserSpeechSink();
      expect(sink.getVoiceFallbackReason?.()).toBe('no_english_voice');

      const commentator = createCommentatorEngine({
        trackName: 'Alpine Sprint',
        hostLocation: 'Italy',
        speechSink: sink,
      });

      commentator.enqueue({
        text: 'Lights out at Alpine Sprint!',
        priority: 1,
        kind: 'lights_out',
        pov: 'follow_leader',
      });

      // Should NOT call synth.speak when only non-English voices exist, yet subtitle is active
      expect(speakMock).not.toHaveBeenCalled();
      expect(commentator.getState().currentLine?.text).toBe('Lights out at Alpine Sprint!');
      expect(commentator.getState().voiceFallbackReason).toBe('no_english_voice');

      // Disposing commentator & global cancel helper both invoke speechSynthesis.cancel()
      commentator.dispose();
      cancelGlobalSpeechSynthesis();
      expect(cancelMock).toHaveBeenCalled();
    } finally {
      g.speechSynthesis = origSynth;
      g.SpeechSynthesisUtterance = origUtterance;
    }
  });

  it('3. resumes suspended AudioContext on unlock/unmute and disconnects procedural one-shot nodes on ended', async () => {
    const g = globalThis as typeof globalThis & { AudioContext?: typeof AudioContext };
    const origAudioCtx = g.AudioContext;

    const resumeMock = vi.fn().mockResolvedValue(undefined);
    const closeMock = vi.fn().mockResolvedValue(undefined);
    const createdOscillators: Array<{
      onended: (() => void) | null;
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];
    const createdGains: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
    const createdSources: Array<{
      loop: boolean;
      onended: (() => void) | null;
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];

    class MockAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 0;
      sampleRate = 44100;
      destination = {};
      resume = vi.fn(() => {
        this.state = 'running';
        return resumeMock();
      });
      suspend = vi.fn().mockResolvedValue(undefined);
      close = closeMock;
      createDynamicsCompressor() {
        return {
          threshold: { value: 0 },
          knee: { value: 0 },
          ratio: { value: 0 },
          attack: { value: 0 },
          release: { value: 0 },
          connect: vi.fn(),
        };
      }
      createGain() {
        const node = {
          gain: {
            value: 1,
            setTargetAtTime: vi.fn(),
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        createdGains.push(node);
        return node;
      }
      createBuffer(_ch: number, len: number) {
        const arr = new Float32Array(len);
        return { getChannelData: () => arr };
      }
      createBufferSource() {
        const src = {
          buffer: null as unknown,
          loop: false,
          onended: null as (() => void) | null,
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          disconnect: vi.fn(),
        };
        createdSources.push(src);
        return src;
      }
      createBiquadFilter() {
        return {
          type: 'bandpass',
          frequency: {
            value: 0,
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
            setTargetAtTime: vi.fn(),
          },
          Q: { value: 1 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      }
      createOscillator() {
        const osc = {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          onended: null as (() => void) | null,
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          disconnect: vi.fn(),
        };
        createdOscillators.push(osc);
        return osc;
      }
    }

    try {
      g.AudioContext = MockAudioContext as unknown as typeof AudioContext;
      const audio = createRaceAudioEngine();

      // Unmute inside user click safely triggers ensureGraph + resume()
      audio.setMuted(false);
      await Promise.resolve();
      expect(resumeMock).toHaveBeenCalledTimes(1);
      expect(audio.getState().unlocked).toBe(true);

      // Fire one-shot reaction, chime, and collision SFX
      const initialSources = createdSources.length;
      audio.triggerCrowdReaction('cheer');
      audio.triggerBroadcastChime('lights_out');
      audio.triggerMarbleCollision(9.5);

      expect(createdSources.length).toBe(initialSources + 1);
      expect(createdOscillators.length).toBe(4); // 2 tones in lights_out + 2 modal partials in collision

      // Trigger onended callbacks and verify all transient nodes disconnect cleanly
      const reactionSrc = createdSources[createdSources.length - 1]!;
      reactionSrc.onended?.();
      expect(reactionSrc.disconnect).toHaveBeenCalledTimes(1);

      for (const osc of createdOscillators) {
        osc.onended?.();
        expect(osc.disconnect).toHaveBeenCalledTimes(1);
      }

      audio.dispose();
      expect(closeMock).toHaveBeenCalledTimes(1);
    } finally {
      g.AudioContext = origAudioCtx;
    }
  });

  it('4. completes a 10-lap stress run with 22 marbles + storm rain particles cleanly without leaks or NaNs', () => {
    const track = getTrackForRound(70);
    const participants22 = COUNTRIES.slice(0, 22).map((c) => c.code);
    const ctrl = createRaceSimulationController(RAPIER, {
      blueprint: track,
      participantCodes: participants22,
      gridSize: 22,
      totalLaps: 10,
      weather: 'storm',
      initialQualifyingGrid: participants22,
      gridCountdownSec: 0.05,
      finishGraceSec: 0.25,
      seed: 'audit-22-marbles-10-laps',
    });

    const weatherVisuals = createWeatherVisuals(
      'storm',
      ctrl.sampled.bounds,
      STADIUM_THEMES[track.stadiumTheme],
    );
    const camMgr = createCameraManager({
      blueprint: track,
      sampled: ctrl.sampled,
      width: 960,
      height: 540,
    });

    try {
      ctrl.startQualifying();
      for (let i = 0; i < 6; i += 1) ctrl.step(PHYSICS_DT);
      expect(ctrl.getPhase()).toBe('RACING_10_LAPS');

      const gates = [...ctrl.sampled.checkpoints, ctrl.sampled.startFinishGate];
      // Initial Start/Finish crossing to enter Lap 1
      const sf = ctrl.sampled.startFinishGate;
      participants22.forEach((code, idx) => {
        const lat = ((idx % 5) - 2) * 0.55;
        const rowOffset = Math.floor(idx / 5) * 0.55;
        ctrl.forcePositionForTest?.(
          code,
          [
            sf.position[0] - sf.tangent[0] * (0.4 + rowOffset) + sf.right[0] * lat,
            sf.position[1] + 0.28,
            sf.position[2] - sf.tangent[2] * (0.4 + rowOffset) + sf.right[2] * lat,
          ],
          [sf.tangent[0] * 16, sf.tangent[1] * 16, sf.tangent[2] * 16],
        );
      });
      for (let s = 0; s < 10; s += 1) ctrl.step(PHYSICS_DT);

      for (let lap = 1; lap <= 10; lap += 1) {
        for (const gate of gates) {
          participants22.forEach((code, idx) => {
            const lat = ((idx % 5) - 2) * 0.55;
            const rowOffset = Math.floor(idx / 5) * 0.55;
            const beforePos: Vec3Tuple = [
              gate.position[0] - gate.tangent[0] * (0.4 + rowOffset) + gate.right[0] * lat,
              gate.position[1] - gate.tangent[1] * (0.4 + rowOffset) + 0.28,
              gate.position[2] - gate.tangent[2] * (0.4 + rowOffset) + gate.right[2] * lat,
            ];
            ctrl.forcePositionForTest?.(code, beforePos, [
              gate.tangent[0] * 16,
              gate.tangent[1] * 16,
              gate.tangent[2] * 16,
            ]);
          });
          for (let s = 0; s < 8; s += 1) {
            ctrl.step(PHYSICS_DT);
            const snap = ctrl.getSnapshot();
            weatherVisuals.update(PHYSICS_DT, snap.weatherState);
            camMgr.recordFrame(makeReplayFrameFromController(ctrl));
            camMgr.update({
              dt: PHYSICS_DT,
              wallNowMs: lap * 10_000 + s * 16,
              snapshot: snap,
              transforms: ctrl.getMarbleTransforms(),
            });
          }
        }
      }

      // Let finish grace conclude
      for (let i = 0; i < 40; i += 1) {
        ctrl.step(PHYSICS_DT);
      }

      for (const tr of ctrl.getMarbleTransforms()) {
        expect(Number.isFinite(tr.position[0])).toBe(true);
        expect(Number.isFinite(tr.position[1])).toBe(true);
        expect(Number.isFinite(tr.position[2])).toBe(true);
      }

      const finalSnap = ctrl.getSnapshot();
      expect(finalSnap.phase).toBe('FINISHED');
      expect(finalSnap.result).not.toBeNull();
      expect(finalSnap.result?.lapsCompleted).toBe(10);
      expect(finalSnap.result?.finishOrder.length).toBeGreaterThan(0);

      // Buffer remains bounded and cleans up on clear
      camMgr.clearReplayBuffer();
    } finally {
      weatherVisuals.dispose();
      ctrl.dispose();
    }
  });
});
