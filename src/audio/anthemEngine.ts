import { getAudioMasterBus } from './audioMasterBus';

export const MENU_ANTHEM_BPM = 124;
export const OPENING_SEQUENCE_BPM = 128;
export const OPENING_TOTAL_BEATS = 24;
export const OPENING_BEAT_MS = 60_000 / OPENING_SEQUENCE_BPM;
export const DEFAULT_ANTHEM_VOLUME = 0.55;

export type AnthemMode =
  | 'idle'
  | 'menu'
  | 'opening'
  | 'highlights'
  | 'podium_fanfare'
  | 'fading_out';

export type OpeningSceneId =
  | 'logo_reveal'
  | 'regions_showcase'
  | 'season_journey'
  | 'lights_out';

export interface OpeningSceneDefinition {
  readonly index: number;
  readonly id: OpeningSceneId;
  readonly startBeat: number;
  readonly endBeat: number;
  readonly title: string;
}

export const OPENING_SCENES: readonly OpeningSceneDefinition[] = [
  { index: 0, id: 'logo_reveal', startBeat: 0, endBeat: 6, title: 'Marble GP Reveal' },
  { index: 1, id: 'regions_showcase', startBeat: 6, endBeat: 12, title: '4 Regions / 195 Nations' },
  {
    index: 2,
    id: 'season_journey',
    startBeat: 12,
    endBeat: 18,
    title: '70-Race World Championship Journey',
  },
  { index: 3, id: 'lights_out', startBeat: 18, endBeat: 24, title: 'Lights Out' },
];

export interface AnthemState {
  readonly supported: boolean;
  readonly unlocked: boolean;
  readonly playing: boolean;
  readonly mode: AnthemMode;
  readonly muted: boolean;
  readonly volume: number;
}

export interface OpeningSequenceCallbacks {
  readonly onBeat?: (beatIndex: number, sceneIndex: number) => void;
  readonly onSceneChange?: (sceneIndex: number) => void;
  readonly onComplete?: () => void;
}

export interface OpeningSequenceHandle {
  stop(): void;
}

export interface AnthemEngine {
  unlock(): void;
  startMenuAnthem(fadeInSec?: number): void;
  fadeOut(durationSec?: number): void;
  fadeIn(durationSec?: number): void;
  stop(): void;
  playOpeningSequence(callbacks?: OpeningSequenceCallbacks): OpeningSequenceHandle;
  stopOpeningSequence(): void;
  startHighlightMusic(fadeInSec?: number): void;
  stopHighlightMusic(fadeOutSec?: number): void;
  playPodiumFanfare(durationSec?: number): void;
  stopPodiumFanfare(): void;
  setMuted(muted: boolean): void;
  toggleMute(): void;
  setVolume(volume: number): void;
  getState(): AnthemState;
  subscribe(listener: (state: AnthemState) => void): () => void;
  dispose(): void;
}

interface ChordBar {
  readonly rootHz: number;
  readonly triadHz: readonly [number, number, number];
  readonly leadHz: readonly [number, number, number, number];
}

// Heroic MotoGP-inspired minor progression: Dm -> Bb -> F -> C -> Dm -> Bb -> Gm -> A
const ANTHEM_PROGRESSION: readonly ChordBar[] = [
  { rootHz: 73.42, triadHz: [146.83, 174.61, 220.0], leadHz: [587.33, 659.25, 698.46, 587.33] },
  { rootHz: 58.27, triadHz: [116.54, 146.83, 174.61], leadHz: [466.16, 587.33, 698.46, 587.33] },
  { rootHz: 87.31, triadHz: [174.61, 220.0, 261.63], leadHz: [523.25, 587.33, 698.46, 880.0] },
  { rootHz: 65.41, triadHz: [130.81, 164.81, 196.0], leadHz: [783.99, 698.46, 659.25, 523.25] },
  { rootHz: 73.42, triadHz: [146.83, 174.61, 220.0], leadHz: [587.33, 698.46, 880.0, 698.46] },
  { rootHz: 58.27, triadHz: [116.54, 146.83, 174.61], leadHz: [932.33, 880.0, 698.46, 587.33] },
  { rootHz: 98.0, triadHz: [196.0, 233.08, 293.66], leadHz: [587.33, 698.46, 783.99, 932.33] },
  { rootHz: 55.0, triadHz: [110.0, 138.59, 164.81], leadHz: [880.0, 830.61, 659.25, 554.37] },
];

const OPENING_CHORDS: readonly (readonly [number, number, number])[] = [
  [146.83, 220.0, 293.66], // Dm power
  [116.54, 174.61, 233.08], // Bb
  [174.61, 220.0, 261.63], // F
  [164.81, 220.0, 329.63], // A/E climax
];

export function clampAnthemVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_ANTHEM_VOLUME;
  return Math.max(0, Math.min(1, value));
}

export function getOpeningSceneForBeat(beatIndex: number): number {
  for (const scene of OPENING_SCENES) {
    if (beatIndex >= scene.startBeat && beatIndex < scene.endBeat) {
      return scene.index;
    }
  }
  return OPENING_SCENES.length - 1;
}

function createWhiteNoiseBuffer(ctx: AudioContext, seconds = 0.5): AudioBuffer {
  const length = Math.max(512, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function disconnectSafe(nodes: readonly (AudioNode | null | undefined)[]): void {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      // ignore already disconnected nodes
    }
  }
}

export function createAnthemEngine(): AnthemEngine {
  const masterBus = getAudioMasterBus();
  const consumerToken = {};
  const supported = masterBus.isSupported();

  let ctx: AudioContext | null = null;
  let volumeGain: GainNode | null = null;
  let fadeGain: GainNode | null = null;
  let busInput: AudioNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;

  let unlocked = false;
  let playing = false;
  let mode: AnthemMode = 'idle';
  let muted = false;
  let volume = DEFAULT_ANTHEM_VOLUME;
  let disposed = false;

  // Menu scheduler state
  let menuTimerId: ReturnType<typeof setInterval> | null = null;
  let fadeOutTimerId: ReturnType<typeof setTimeout> | null = null;
  let nextStepTime = 0;
  let stepIndex = 0;

  // Opening sequence & podium fanfare state
  let openingTimers: ReturnType<typeof setTimeout>[] = [];
  let openingRunToken = 0;
  let fanfareTimers: ReturnType<typeof setTimeout>[] = [];
  let fanfareRunToken = 0;
  let modeGainMultiplier = 1.0;

  // Track every live Web Audio voice so stop() / fadeOut() / dispose() can silence them immediately
  const activeVoices = new Map<AudioScheduledSourceNode, readonly AudioNode[]>();

  const listeners = new Set<(state: AnthemState) => void>();

  const registerVoice = (
    source: AudioScheduledSourceNode,
    cleanupNodes: readonly AudioNode[],
  ): void => {
    activeVoices.set(source, cleanupNodes);
    source.onended = () => {
      activeVoices.delete(source);
      disconnectSafe(cleanupNodes);
    };
  };

  const stopActiveVoices = (): void => {
    for (const [source, cleanupNodes] of activeVoices.entries()) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // ignore sources already stopped
      }
      disconnectSafe(cleanupNodes);
    }
    activeVoices.clear();
  };

  const getSnapshot = (): AnthemState => ({
    supported,
    unlocked,
    playing,
    mode,
    muted,
    volume,
  });

  const notify = (): void => {
    const snap = getSnapshot();
    for (const listener of listeners) {
      listener(snap);
    }
  };

  const clearFadeOutTimer = (): void => {
    if (fadeOutTimerId !== null) {
      clearTimeout(fadeOutTimerId);
      fadeOutTimerId = null;
    }
  };

  const clearMenuScheduler = (): void => {
    if (menuTimerId !== null) {
      clearInterval(menuTimerId);
      menuTimerId = null;
    }
  };

  const clearOpeningTimers = (): void => {
    for (const timer of openingTimers) {
      clearTimeout(timer);
    }
    openingTimers = [];
  };

  const clearFanfareTimers = (): void => {
    for (const timer of fanfareTimers) {
      clearTimeout(timer);
    }
    fanfareTimers = [];
  };

  const applyVolumeGain = (): void => {
    if (!ctx || !volumeGain) return;
    const now = ctx.currentTime;
    const target = muted ? 0 : volume * modeGainMultiplier;
    if (typeof volumeGain.gain.setTargetAtTime === 'function') {
      volumeGain.gain.setTargetAtTime(target, now, 0.03);
    } else {
      volumeGain.gain.setValueAtTime(target, now);
    }
  };

  const rampFadeGain = (target: number, durationSec: number): void => {
    if (!ctx || !fadeGain) return;
    const now = ctx.currentTime;
    const dur = Math.max(0.03, durationSec);
    if (typeof fadeGain.gain.cancelScheduledValues === 'function') {
      fadeGain.gain.cancelScheduledValues(now);
    }
    const currentVal = Math.max(0.0001, fadeGain.gain.value || 0.0001);
    fadeGain.gain.setValueAtTime(currentVal, now);
    if (typeof fadeGain.gain.linearRampToValueAtTime === 'function') {
      fadeGain.gain.linearRampToValueAtTime(Math.max(0, target), now + dur);
    } else {
      fadeGain.gain.setValueAtTime(Math.max(0, target), now + dur);
    }
  };

  const ensureGraph = (): boolean => {
    if (disposed || !supported) return false;
    const sharedCtx = masterBus.getContext();
    const masterInput = masterBus.getInputNode();
    if (!sharedCtx || !masterInput) {
      ctx = null;
      return false;
    }
    if (ctx === sharedCtx && busInput && volumeGain && fadeGain) return true;
    if (ctx && ctx !== sharedCtx) {
      disconnectSafe([busInput, volumeGain, fadeGain]);
      busInput = null;
      volumeGain = null;
      fadeGain = null;
    }
    try {
      ctx = sharedCtx;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.2;

      volumeGain = ctx.createGain();
      volumeGain.gain.value = muted ? 0 : volume;

      fadeGain = ctx.createGain();
      fadeGain.gain.value = 0.0001;

      compressor.connect(volumeGain);
      volumeGain.connect(fadeGain);
      fadeGain.connect(masterInput);

      busInput = compressor;
      noiseBuffer = createWhiteNoiseBuffer(ctx, 0.4);
      masterBus.acquireConsumer(consumerToken);
      if (ctx.state === 'running') {
        unlocked = true;
      }
      return true;
    } catch {
      ctx = null;
      busInput = null;
      volumeGain = null;
      fadeGain = null;
      return false;
    }
  };

  const triggerKick = (when: number, gainPeak = 0.42): void => {
    if (!ctx || !busInput) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, when);
    osc.frequency.exponentialRampToValueAtTime(42, when + 0.14);
    env.gain.setValueAtTime(0.001, when);
    env.gain.linearRampToValueAtTime(gainPeak, when + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0008, when + 0.22);
    osc.connect(env);
    env.connect(busInput);
    registerVoice(osc, [osc, env]);
    osc.start(when);
    osc.stop(when + 0.24);
  };

  const triggerSnare = (when: number, gainPeak = 0.16, dur = 0.16): void => {
    if (!ctx || !busInput || !noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1850, when);
    filter.Q.value = 0.9;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, when);
    env.gain.linearRampToValueAtTime(gainPeak, when + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0008, when + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(busInput);
    registerVoice(src, [src, filter, env]);
    src.start(when);
    src.stop(when + dur + 0.02);
  };

  const triggerHat = (when: number, gainPeak = 0.05): void => {
    if (!ctx || !busInput || !noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6200, when);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, when);
    env.gain.linearRampToValueAtTime(gainPeak, when + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0008, when + 0.045);
    src.connect(filter);
    filter.connect(env);
    env.connect(busInput);
    registerVoice(src, [src, filter, env]);
    src.start(when);
    src.stop(when + 0.06);
  };

  const triggerBassPulse = (when: number, freq: number, dur: number, peak = 0.16): void => {
    if (!ctx || !busInput) return;
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, when);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 0.5, when);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(460, when);
    filter.Q.value = 1.8;

    env.gain.setValueAtTime(0.001, when);
    env.gain.linearRampToValueAtTime(peak, when + 0.012);
    env.gain.exponentialRampToValueAtTime(0.001, when + dur);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(env);
    env.connect(busInput);

    registerVoice(osc, [osc, filter, env]);
    registerVoice(sub, [sub]);
    osc.start(when);
    sub.start(when);
    osc.stop(when + dur + 0.02);
    sub.stop(when + dur + 0.02);
  };

  const triggerStringPad = (
    when: number,
    freqs: readonly number[],
    dur: number,
    peak = 0.07,
  ): void => {
    if (!ctx || !busInput) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1450, when);
    filter.Q.value = 0.7;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, when);
    env.gain.linearRampToValueAtTime(peak, when + Math.min(0.28, dur * 0.25));
    env.gain.exponentialRampToValueAtTime(0.001, when + dur);

    filter.connect(env);
    env.connect(busInput);

    freqs.forEach((f, idx) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, when);
      osc.detune.setValueAtTime(idx === 0 ? -5 : idx === 1 ? 4 : 7, when);
      osc.connect(filter);
      registerVoice(osc, idx === 0 ? [osc, filter, env] : [osc]);
      osc.start(when);
      osc.stop(when + dur + 0.03);
    });
  };

  const triggerLeadNote = (when: number, freq: number, dur: number, peak = 0.095): void => {
    if (!ctx || !busInput) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, when);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, when);
    filter.frequency.exponentialRampToValueAtTime(1100, when + dur);

    env.gain.setValueAtTime(0.001, when);
    env.gain.linearRampToValueAtTime(peak, when + 0.025);
    env.gain.exponentialRampToValueAtTime(0.001, when + dur);

    osc.connect(filter);
    filter.connect(env);
    env.connect(busInput);
    registerVoice(osc, [osc, filter, env]);
    osc.start(when);
    osc.stop(when + dur + 0.02);
  };

  const scheduleMenuStep = (step: number, when: number): void => {
    if (!ctx || ctx.state !== 'running') return;
    const stepDurSec = 60 / MENU_ANTHEM_BPM / 4; // 16th note
    const barIndex = Math.floor(step / 16) % ANTHEM_PROGRESSION.length;
    const stepInBar = step % 16;
    const chord = ANTHEM_PROGRESSION[barIndex]!;

    // Bar downbeat orchestral string pad + crash swell
    if (stepInBar === 0) {
      triggerStringPad(when, chord.triadHz, stepDurSec * 15.5, 0.068);
      if (barIndex === 0 || barIndex === 4) {
        triggerSnare(when, 0.09, 0.35);
      }
    }

    // Driving MotoGP 8th-note bass pulse
    if (stepInBar % 2 === 0) {
      const accent = stepInBar % 4 === 0 ? 0.17 : 0.12;
      triggerBassPulse(when, chord.rootHz, stepDurSec * 1.75, accent);
    }

    // Heroic quarter-note lead fanfare
    if (stepInBar % 4 === 0) {
      const beatInBar = stepInBar / 4;
      const leadFreq = chord.leadHz[beatInBar] ?? chord.leadHz[0];
      triggerLeadNote(when, leadFreq, stepDurSec * 3.4, 0.085);
      triggerKick(when, stepInBar === 0 ? 0.44 : 0.36);
    }

    // Snare backbeat on beats 2 & 4
    if (stepInBar === 4 || stepInBar === 12) {
      triggerSnare(when, 0.14, 0.14);
    }

    // Driving offbeat hi-hat
    if (stepInBar % 2 === 1) {
      triggerHat(when, stepInBar % 4 === 2 ? 0.06 : 0.038);
    }
  };

  const runMenuSchedulerTick = (): void => {
    if (!ctx || ctx.state !== 'running' || (mode !== 'menu' && mode !== 'highlights')) return;
    const stepDurSec = 60 / MENU_ANTHEM_BPM / 4;
    const horizon = ctx.currentTime + 0.16;
    if (nextStepTime < ctx.currentTime - 0.1) {
      nextStepTime = ctx.currentTime + 0.02;
    }
    while (nextStepTime < horizon) {
      scheduleMenuStep(stepIndex, nextStepTime);
      nextStepTime += stepDurSec;
      stepIndex = (stepIndex + 1) % (ANTHEM_PROGRESSION.length * 16);
    }
  };

  const scheduleOpeningBeatAudio = (beatIndex: number): void => {
    if (!ctx || ctx.state !== 'running' || muted) return;
    const now = ctx.currentTime + 0.01;
    const beatSec = OPENING_BEAT_MS / 1000;
    const sceneIdx = getOpeningSceneForBeat(beatIndex);
    const chord = OPENING_CHORDS[sceneIdx] ?? OPENING_CHORDS[0]!;

    if (beatIndex === 0 || beatIndex === 6 || beatIndex === 12 || beatIndex === 18) {
      triggerStringPad(now, chord, beatSec * 5.8, 0.085);
    }

    if (sceneIdx === 0) {
      // Scene 0: Logo Reveal — dramatic low timpani + rising octave pulse
      triggerKick(now, 0.42);
      triggerBassPulse(now, 73.42, beatSec * 0.85, 0.16);
      if (beatIndex === 0 || beatIndex === 3) {
        triggerLeadNote(now, beatIndex === 0 ? 293.66 : 440.0, beatSec * 1.6, 0.09);
      }
    } else if (sceneIdx === 1) {
      // Scene 1: 4 Regions / 195 Nations — driving 8th pulse + staccato brass
      triggerKick(now, 0.44);
      triggerBassPulse(now, 58.27, beatSec * 0.45, 0.17);
      triggerBassPulse(now + beatSec * 0.5, 116.54, beatSec * 0.42, 0.14);
      triggerHat(now + beatSec * 0.5, 0.055);
      if (beatIndex % 2 === 1) {
        triggerSnare(now, 0.15, 0.14);
      }
      const motif = [466.16, 523.25, 587.33, 698.46, 587.33, 698.46];
      triggerLeadNote(now, motif[beatIndex - 6] ?? 587.33, beatSec * 0.85, 0.095);
    } else if (sceneIdx === 2) {
      // Scene 2: 70-Race Journey — full orchestral climax + accelerating snare build
      triggerKick(now, 0.46);
      triggerBassPulse(now, 87.31, beatSec * 0.45, 0.18);
      triggerBassPulse(now + beatSec * 0.5, 87.31, beatSec * 0.42, 0.15);
      triggerSnare(now, 0.16, 0.13);
      if (beatIndex >= 15) {
        triggerSnare(now + beatSec * 0.5, 0.13, 0.1);
      }
      const climax = [523.25, 587.33, 698.46, 783.99, 880.0, 987.77];
      triggerLeadNote(now, climax[beatIndex - 12] ?? 880.0, beatSec * 0.9, 0.11);
    } else {
      // Scene 3: Lights Out Gantry — 5 red-light starting tones (beats 18–22), massive power chord on 23
      if (beatIndex < 23) {
        const gantryFreq = 440 + (beatIndex - 18) * 35;
        triggerLeadNote(now, gantryFreq, 0.18, 0.14);
        triggerKick(now, 0.35);
      } else {
        triggerKick(now, 0.55);
        triggerSnare(now, 0.22, 0.32);
        triggerBassPulse(now, 73.42, beatSec * 1.4, 0.22);
        triggerStringPad(now, [293.66, 440.0, 587.33, 880.0], beatSec * 1.5, 0.11);
      }
    }
  };

  const unlockImpl = (): void => {
    if (disposed) return;
    if (!ensureGraph() || !ctx) return;
    if (ctx.state === 'running') {
      if (!unlocked) {
        unlocked = true;
        notify();
      }
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (!disposed && ctx?.state === 'running' && !unlocked) {
            unlocked = true;
            notify();
          }
        })
        .catch(() => {});
    }
  };

  const stopMenuLoop = (): void => {
    clearFadeOutTimer();
    clearMenuScheduler();
    stopActiveVoices();
    if (mode === 'menu' || mode === 'highlights' || mode === 'fading_out') {
      mode = 'idle';
      playing = false;
      modeGainMultiplier = 1.0;
      notify();
    }
  };

  const stopOpeningImpl = (): void => {
    openingRunToken += 1;
    clearOpeningTimers();
    stopActiveVoices();
    if (ctx) {
      rampFadeGain(0.0001, 0.02);
    }
    if (mode === 'opening') {
      mode = 'idle';
      playing = false;
      modeGainMultiplier = 1.0;
      notify();
    }
  };

  const stopPodiumFanfareImpl = (): void => {
    fanfareRunToken += 1;
    clearFanfareTimers();
    stopActiveVoices();
    if (ctx) {
      rampFadeGain(0.0001, 0.03);
    }
    if (mode === 'podium_fanfare') {
      mode = 'idle';
      playing = false;
      modeGainMultiplier = 1.0;
      notify();
    }
  };

  const startMenuAnthemImpl = (fadeInSec = 0.9): void => {
    if (disposed) return;
    stopOpeningImpl();
    stopPodiumFanfareImpl();
    clearFadeOutTimer();
    ensureGraph();

    const wasAlreadyMenu = mode === 'menu' && playing;
    modeGainMultiplier = 1.0;
    mode = 'menu';
    playing = true;

    if (ctx) {
      applyVolumeGain();
      rampFadeGain(1.0, fadeInSec);
      if (!menuTimerId) {
        nextStepTime = ctx.currentTime + 0.04;
        menuTimerId = setInterval(runMenuSchedulerTick, 50);
      }
    }

    if (!wasAlreadyMenu) {
      notify();
    }
  };

  const startHighlightMusicImpl = (fadeInSec = 0.6): void => {
    if (disposed) return;
    stopOpeningImpl();
    stopPodiumFanfareImpl();
    clearFadeOutTimer();
    ensureGraph();

    const wasAlreadyHighlights = mode === 'highlights' && playing;
    modeGainMultiplier = 0.55;
    mode = 'highlights';
    playing = true;

    if (ctx) {
      applyVolumeGain();
      rampFadeGain(1.0, fadeInSec);
      if (!menuTimerId) {
        nextStepTime = ctx.currentTime + 0.04;
        menuTimerId = setInterval(runMenuSchedulerTick, 50);
      }
    }

    if (!wasAlreadyHighlights) {
      notify();
    }
  };

  const playPodiumFanfareImpl = (durationSec = 5.2): void => {
    if (disposed) return;
    stopOpeningImpl();
    stopMenuLoop();
    stopPodiumFanfareImpl();
    ensureGraph();

    const token = ++fanfareRunToken;
    const clampedDuration = Math.max(1.5, durationSec);
    modeGainMultiplier = 0.9;
    mode = 'podium_fanfare';
    playing = true;
    if (ctx) {
      applyVolumeGain();
      rampFadeGain(1.0, 0.08);
      if (ctx.state === 'running' && !muted) {
        const base = ctx.currentTime + 0.04;
        const hits: readonly { readonly at: number; readonly lead: number; readonly chord: readonly [number, number, number]; readonly dur: number }[] = [
          { at: 0.0, lead: 523.25, chord: [261.63, 329.63, 392.0], dur: 0.55 },
          { at: 0.52, lead: 659.25, chord: [261.63, 329.63, 392.0], dur: 0.45 },
          { at: 0.96, lead: 783.99, chord: [293.66, 369.99, 440.0], dur: 0.65 },
          { at: 1.65, lead: 1046.5, chord: [392.0, 493.88, 587.33], dur: 1.45 },
          { at: 3.15, lead: 1174.66, chord: [293.66, 369.99, 440.0], dur: Math.max(1.2, clampedDuration - 3.25) },
        ];
        for (const hit of hits) {
          if (hit.at >= clampedDuration - 0.3) continue;
          const when = base + hit.at;
          triggerKick(when, 0.44);
          triggerSnare(when, 0.14, 0.24);
          triggerLeadNote(when, hit.lead, hit.dur * 0.9, 0.115);
          triggerStringPad(when, hit.chord, hit.dur, 0.09);
          triggerBassPulse(when, hit.chord[0] * 0.25, Math.min(0.85, hit.dur), 0.18);
        }
      }
    }
    notify();

    const endTimer = setTimeout(() => {
      if (disposed || token !== fanfareRunToken) return;
      fanfareTimers = [];
      if (mode === 'podium_fanfare') {
        mode = 'idle';
        playing = false;
        modeGainMultiplier = 1.0;
        notify();
      }
    }, Math.round(clampedDuration * 1000));
    fanfareTimers.push(endTimer);
  };

  return {
    unlock: unlockImpl,

    startMenuAnthem: startMenuAnthemImpl,

    fadeIn(durationSec = 0.85) {
      startMenuAnthemImpl(durationSec);
    },

    fadeOut(durationSec = 0.85) {
      if (disposed) return;
      if (mode === 'idle' && !playing) return;
      clearFadeOutTimer();
      clearMenuScheduler();
      openingRunToken += 1;
      clearOpeningTimers();
      fanfareRunToken += 1;
      clearFanfareTimers();
      mode = 'fading_out';
      if (ctx) {
        rampFadeGain(0.0001, durationSec);
      }
      notify();

      const waitMs = Math.max(40, Math.round(durationSec * 1000));
      fadeOutTimerId = setTimeout(() => {
        fadeOutTimerId = null;
        if (disposed || mode !== 'fading_out') return;
        clearMenuScheduler();
        stopActiveVoices();
        mode = 'idle';
        playing = false;
        modeGainMultiplier = 1.0;
        notify();
      }, waitMs);
    },

    stop() {
      stopOpeningImpl();
      stopPodiumFanfareImpl();
      stopMenuLoop();
      if (ctx) {
        rampFadeGain(0.0001, 0.02);
      }
    },

    playOpeningSequence(callbacks = {}) {
      if (disposed) {
        return { stop: () => undefined };
      }
      clearFadeOutTimer();
      clearMenuScheduler();
      clearOpeningTimers();
      ensureGraph();

      const token = ++openingRunToken;
      mode = 'opening';
      playing = true;
      if (ctx) {
        applyVolumeGain();
        rampFadeGain(1.0, 0.08);
      }
      notify();

      let lastScene = -1;
      for (let beat = 0; beat < OPENING_TOTAL_BEATS; beat += 1) {
        const delayMs = Math.round(beat * OPENING_BEAT_MS);
        const timer = setTimeout(() => {
          if (disposed || token !== openingRunToken) return;
          const sceneIdx = getOpeningSceneForBeat(beat);
          if (sceneIdx !== lastScene) {
            lastScene = sceneIdx;
            callbacks.onSceneChange?.(sceneIdx);
          }
          scheduleOpeningBeatAudio(beat);
          callbacks.onBeat?.(beat, sceneIdx);
        }, delayMs);
        openingTimers.push(timer);
      }

      const endDelayMs = Math.round(OPENING_TOTAL_BEATS * OPENING_BEAT_MS);
      const endTimer = setTimeout(() => {
        if (disposed || token !== openingRunToken) return;
        openingTimers = [];
        mode = 'idle';
        playing = false;
        notify();
        callbacks.onComplete?.();
      }, endDelayMs);
      openingTimers.push(endTimer);

      return {
        stop() {
          if (token === openingRunToken) {
            stopOpeningImpl();
          }
        },
      };
    },

    stopOpeningSequence: stopOpeningImpl,

    startHighlightMusic: startHighlightMusicImpl,

    stopHighlightMusic(fadeOutSec = 0.45) {
      if (mode === 'highlights') {
        this.fadeOut(fadeOutSec);
      }
    },

    playPodiumFanfare: playPodiumFanfareImpl,

    stopPodiumFanfare: stopPodiumFanfareImpl,

    setMuted(nextMuted) {
      muted = nextMuted;
      if (!nextMuted && (unlocked || masterBus.getState().unlocked)) {
        unlockImpl();
      }
      applyVolumeGain();
      notify();
    },

    toggleMute() {
      this.setMuted(!muted);
    },

    setVolume(nextVolume) {
      volume = clampAnthemVolume(nextVolume);
      applyVolumeGain();
      notify();
    },

    getState: getSnapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      openingRunToken += 1;
      fanfareRunToken += 1;
      clearFadeOutTimer();
      clearMenuScheduler();
      clearOpeningTimers();
      clearFanfareTimers();
      stopActiveVoices();
      listeners.clear();
      playing = false;
      mode = 'idle';
      disconnectSafe([busInput, volumeGain, fadeGain]);
      ctx = null;
      busInput = null;
      volumeGain = null;
      fadeGain = null;
      noiseBuffer = null;
      masterBus.releaseConsumer(consumerToken);
    },
  };
}

let sharedAnthemEngine: AnthemEngine | null = null;

export function getAnthemEngine(): AnthemEngine {
  if (!sharedAnthemEngine) {
    sharedAnthemEngine = createAnthemEngine();
  }
  return sharedAnthemEngine;
}
