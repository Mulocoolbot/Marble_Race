import type { CameraPovMode } from '../racing3d/cameraManager';
import type { WeatherPhysicsState } from '../racing3d/weatherSystem';
import { getAudioMasterBus } from './audioMasterBus';

export const DEFAULT_MASTER_GAIN = 1.0;
export const DEFAULT_COMMENTATOR_GAIN = 1.0;
export const DEFAULT_CROWD_GAIN = 0.65;
export const DEFAULT_MARBLE_SFX_GAIN = 0.15;
export const MIN_MARBLE_SFX_GAIN = 0.1;
export const MAX_MARBLE_SFX_GAIN = 0.2;

export interface AudioChannelVolumes {
  readonly master: number;
  readonly commentator: number;
  readonly crowd: number;
  readonly marbleSfx: number;
}

export type CrowdReactionKind = 'cheer' | 'gasp' | 'roar' | 'applause';
export type BroadcastChimeKind =
  | 'countdown_tick'
  | 'lights_out'
  | 'yellow_flag'
  | 'red_flag'
  | 'fastest_lap'
  | 'chequered';

export interface RaceAudioState {
  readonly supported: boolean;
  readonly unlocked: boolean;
  readonly muted: boolean;
  readonly volumes: AudioChannelVolumes;
}

export interface AudioFrameTelemetry {
  readonly averageSpeed: number;
  readonly focusedSpeed: number;
  readonly activePov: CameraPovMode;
  readonly weatherState: WeatherPhysicsState;
  readonly isRacing: boolean;
}

export interface RaceAudioEngineOptions {
  readonly onStateChange?: () => void;
  readonly initialMuted?: boolean;
  readonly initialVolumes?: Partial<AudioChannelVolumes>;
}

export interface CommentatorAudioPlaybackHandle {
  stop(): void;
}

export interface RaceAudioEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  setVolumes(partial: Partial<AudioChannelVolumes>): void;
  resetDefaultVolumes(): void;
  getState(): RaceAudioState;
  getEffectiveCommentatorVolume(): number;
  setCommentatorSpeaking(speaking: boolean): void;
  playCommentatorPcm(
    samples: Float32Array,
    sampleRate: number,
    onEnd?: () => void,
  ): CommentatorAudioPlaybackHandle | null;
  getMasterAudioStream(): MediaStream | null;
  triggerCrowdReaction(kind: CrowdReactionKind): void;
  triggerBroadcastChime(kind: BroadcastChimeKind): void;
  triggerMarbleCollision(impulse: number): void;
  updateFrame(telemetry: AudioFrameTelemetry): void;
  setPaused(paused: boolean): void;
  dispose(): void;
}

export function clampUnitGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function clampMarbleSfxGain(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MARBLE_SFX_GAIN;
  return Math.max(MIN_MARBLE_SFX_GAIN, Math.min(MAX_MARBLE_SFX_GAIN, value));
}

function createPinkNoiseBuffer(ctx: AudioContext, seconds = 2.0): AudioBuffer {
  const length = Math.max(1024, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
    b6 = white * 0.115926;
  }

  // Smooth loop splice over last 256 samples
  const fade = Math.min(256, Math.floor(length * 0.05));
  for (let i = 0; i < fade; i += 1) {
    const t = i / fade;
    const endIdx = length - fade + i;
    data[endIdx] = data[endIdx]! * (1 - t) + data[i]! * t;
  }
  return buffer;
}

function getPovMarbleProximityFactor(pov: CameraPovMode): number {
  switch (pov) {
    case 'racer_3rd_person':
      return 1.0;
    case 'follow_leader':
    case 'incident_replay':
      return 0.88;
    case 'trackside':
    case 'finish_cam':
      return 0.75;
    case 'drone':
      return 0.52;
    case 'spectator':
      return 0.42;
  }
}

/**
 * Synchronously creates and resumes the shared AudioMasterBus AudioContext inside
 * a user click gesture (e.g. clicking "Launch Live 3D Race") so the race arena starts unlocked.
 */
export function primeRaceAudioOnGesture(): void {
  getAudioMasterBus().primeOnGesture();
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

export function createRaceAudioEngine(options: RaceAudioEngineOptions = {}): RaceAudioEngine {
  const masterBus = getAudioMasterBus();
  const consumerToken = {};
  const supported = masterBus.isSupported();

  let ctx: AudioContext | null = null;
  let compressorNode: DynamicsCompressorNode | null = null;
  let masterGain: GainNode | null = null;
  let commentatorGain: GainNode | null = null;
  let crowdGain: GainNode | null = null;
  let crowdDuckGain: GainNode | null = null;
  let marbleSfxGain: GainNode | null = null;
  let marbleRollGain: GainNode | null = null;
  let marbleRollFilter: BiquadFilterNode | null = null;
  let weatherGain: GainNode | null = null;
  let crowdBedFilter: BiquadFilterNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  const activeSources: AudioBufferSourceNode[] = [];
  const activeCommentatorSources = new Set<AudioBufferSourceNode>();

  let unlocked = false;
  let muted = options.initialMuted ?? false;
  let paused = false;
  let disposed = false;
  let collisionWindowStartMs = 0;
  let collisionsInWindow = 0;

  let volumes: AudioChannelVolumes = {
    master:
      options.initialVolumes?.master !== undefined
        ? clampUnitGain(options.initialVolumes.master)
        : DEFAULT_MASTER_GAIN,
    commentator:
      options.initialVolumes?.commentator !== undefined
        ? clampUnitGain(options.initialVolumes.commentator)
        : DEFAULT_COMMENTATOR_GAIN,
    crowd:
      options.initialVolumes?.crowd !== undefined
        ? clampUnitGain(options.initialVolumes.crowd)
        : DEFAULT_CROWD_GAIN,
    marbleSfx:
      options.initialVolumes?.marbleSfx !== undefined
        ? clampMarbleSfxGain(options.initialVolumes.marbleSfx)
        : DEFAULT_MARBLE_SFX_GAIN,
  };

  const stopAllCommentatorSources = (): void => {
    for (const src of activeCommentatorSources) {
      src.onended = null;
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped sources
      }
    }
    activeCommentatorSources.clear();
  };

  const applyGains = (): void => {
    if (!ctx || !masterGain || !commentatorGain || !crowdGain || !marbleSfxGain) return;
    const now = ctx.currentTime;
    const effectiveMaster = muted || paused ? 0 : volumes.master;
    masterGain.gain.setTargetAtTime(effectiveMaster, now, 0.04);
    commentatorGain.gain.setTargetAtTime(volumes.commentator, now, 0.04);
    crowdGain.gain.setTargetAtTime(volumes.crowd, now, 0.05);
    marbleSfxGain.gain.setTargetAtTime(volumes.marbleSfx, now, 0.04);
  };

  const ensureGraph = (): boolean => {
    if (disposed || !supported) return false;
    const sharedCtx = masterBus.getContext();
    const masterInput = masterBus.getInputNode();
    if (!sharedCtx || !masterInput) {
      ctx = null;
      return false;
    }
    if (ctx === sharedCtx && masterGain && compressorNode) return true;
    if (ctx && ctx !== sharedCtx) {
      disconnectSafe([
        masterGain,
        compressorNode,
        commentatorGain,
        crowdGain,
        crowdDuckGain,
        marbleSfxGain,
        marbleRollGain,
        marbleRollFilter,
        weatherGain,
        crowdBedFilter,
      ]);
      masterGain = null;
      compressorNode = null;
    }

    try {
      ctx = sharedCtx;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;
      compressor.connect(masterInput);
      compressorNode = compressor;

      masterGain = ctx.createGain();
      masterGain.connect(compressor);

      commentatorGain = ctx.createGain();
      commentatorGain.connect(masterGain);

      crowdGain = ctx.createGain();
      crowdGain.connect(masterGain);

      crowdDuckGain = ctx.createGain();
      crowdDuckGain.gain.value = 1.0;
      crowdDuckGain.connect(crowdGain);

      marbleSfxGain = ctx.createGain();
      marbleSfxGain.connect(masterGain);

      noiseBuffer = createPinkNoiseBuffer(ctx, 2.0);

      // Crowd constant stadium murmur
      const crowdSource = ctx.createBufferSource();
      crowdSource.buffer = noiseBuffer;
      crowdSource.loop = true;

      crowdBedFilter = ctx.createBiquadFilter();
      crowdBedFilter.type = 'bandpass';
      crowdBedFilter.frequency.value = 460;
      crowdBedFilter.Q.value = 0.7;

      const crowdPresence = ctx.createGain();
      crowdPresence.gain.value = 0.34;

      crowdSource.connect(crowdBedFilter);
      crowdBedFilter.connect(crowdPresence);
      crowdPresence.connect(crowdDuckGain);
      crowdSource.start();
      activeSources.push(crowdSource);

      // Weather ambience layer (rain / wind) routed gently into crowd bus
      const weatherSource = ctx.createBufferSource();
      weatherSource.buffer = noiseBuffer;
      weatherSource.loop = true;

      const weatherFilter = ctx.createBiquadFilter();
      weatherFilter.type = 'highpass';
      weatherFilter.frequency.value = 1100;

      weatherGain = ctx.createGain();
      weatherGain.gain.value = 0.0;

      weatherSource.connect(weatherFilter);
      weatherFilter.connect(weatherGain);
      weatherGain.connect(crowdDuckGain);
      weatherSource.start();
      activeSources.push(weatherSource);

      // Continuous marble rolling friction bed (strictly inside 10–20% bus)
      const rollSource = ctx.createBufferSource();
      rollSource.buffer = noiseBuffer;
      rollSource.loop = true;

      marbleRollFilter = ctx.createBiquadFilter();
      marbleRollFilter.type = 'bandpass';
      marbleRollFilter.frequency.value = 820;
      marbleRollFilter.Q.value = 2.4;

      marbleRollGain = ctx.createGain();
      marbleRollGain.gain.value = 0.0;

      rollSource.connect(marbleRollFilter);
      marbleRollFilter.connect(marbleRollGain);
      marbleRollGain.connect(marbleSfxGain);
      rollSource.start();
      activeSources.push(rollSource);

      applyGains();
      masterBus.acquireConsumer(consumerToken);
      return true;
    } catch {
      ctx = null;
      return false;
    }
  };

  const unlockImpl = (): void => {
    if (disposed) return;
    if (!ensureGraph() || !ctx) return;
    if (ctx.state === 'running') {
      if (!unlocked) {
        unlocked = true;
        options.onStateChange?.();
      }
      return;
    }
    if (ctx.state === 'suspended' && !paused) {
      void ctx
        .resume()
        .then(() => {
          if (!disposed && ctx?.state === 'running' && !unlocked) {
            unlocked = true;
            options.onStateChange?.();
          }
        })
        .catch(() => {});
    }
  };

  const unsubscribeBus = masterBus.subscribe((busState) => {
    if (!disposed && busState.unlocked && !unlocked) {
      unlockImpl();
    }
  });

  if (masterBus.getState().unlocked) {
    unlockImpl();
  }

  return {
    unlock: unlockImpl,

    setMuted(nextMuted) {
      muted = nextMuted;
      if (!nextMuted) {
        unlockImpl();
      }
      applyGains();
    },

    setVolumes(partial) {
      volumes = {
        master: partial.master !== undefined ? clampUnitGain(partial.master) : volumes.master,
        commentator:
          partial.commentator !== undefined
            ? clampUnitGain(partial.commentator)
            : volumes.commentator,
        crowd: partial.crowd !== undefined ? clampUnitGain(partial.crowd) : volumes.crowd,
        marbleSfx:
          partial.marbleSfx !== undefined
            ? clampMarbleSfxGain(partial.marbleSfx)
            : volumes.marbleSfx,
      };
      applyGains();
    },

    resetDefaultVolumes() {
      volumes = {
        master: DEFAULT_MASTER_GAIN,
        commentator: DEFAULT_COMMENTATOR_GAIN,
        crowd: DEFAULT_CROWD_GAIN,
        marbleSfx: DEFAULT_MARBLE_SFX_GAIN,
      };
      applyGains();
    },

    getState() {
      return {
        supported,
        unlocked,
        muted,
        volumes,
      };
    },

    getEffectiveCommentatorVolume() {
      if (muted) return 0;
      return clampUnitGain(volumes.master * volumes.commentator * masterBus.getEffectiveMasterGain());
    },

    setCommentatorSpeaking(speaking) {
      if (!ctx || !crowdDuckGain) return;
      const now = ctx.currentTime;
      if (speaking) {
        crowdDuckGain.gain.setTargetAtTime(0.62, now, 0.08);
      } else {
        crowdDuckGain.gain.setTargetAtTime(1.0, now, 0.25);
      }
    },

    playCommentatorPcm(samples, sampleRate, onEnd) {
      if (disposed || samples.length === 0) return null;
      if (!ensureGraph() || !ctx || !commentatorGain) return null;

      // Guarantee strict single-voice exclusivity on the Web Audio master bus
      stopAllCommentatorSources();

      if (ctx.state === 'suspended' && !paused) {
        void ctx.resume().catch(() => {});
      }

      const safeRate = Math.max(8000, Math.min(96000, Math.round(sampleRate || 24000)));
      const buffer = ctx.createBuffer(1, samples.length, safeRate);
      buffer.getChannelData(0).set(samples);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(commentatorGain);
      activeCommentatorSources.add(source);

      let settled = false;
      const cleanup = (notifyEnd: boolean) => {
        if (settled) return;
        settled = true;
        activeCommentatorSources.delete(source);
        source.onended = null;
        try {
          source.disconnect();
        } catch {
          // ignore already disconnected source
        }
        if (notifyEnd) {
          onEnd?.();
        }
      };

      source.onended = () => cleanup(true);
      try {
        source.start(ctx.currentTime);
      } catch {
        cleanup(false);
        return null;
      }

      return {
        stop() {
          if (settled) return;
          try {
            source.stop();
          } catch {
            // ignore already stopped source
          }
          cleanup(false);
        },
      };
    },

    getMasterAudioStream() {
      if (disposed) return null;
      if (!ensureGraph()) return null;
      return masterBus.getAudioStream();
    },

    triggerCrowdReaction(kind) {
      if (disposed || muted || !ctx || !crowdDuckGain || !noiseBuffer) return;
      if (ctx.state === 'suspended') return;

      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      const disconnectReactionNodes = () => {
        try {
          src.disconnect();
          filter.disconnect();
          env.disconnect();
        } catch {
          // ignore already disconnected nodes
        }
      };

      if (kind === 'gasp') {
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1150, now);
        filter.frequency.exponentialRampToValueAtTime(520, now + 0.55);
        filter.Q.value = 1.6;
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.45, now + 0.06);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
        src.connect(filter);
        filter.connect(env);
        env.connect(crowdDuckGain);
        src.onended = disconnectReactionNodes;
        src.start(now);
        src.stop(now + 0.9);
        return;
      }

      const duration = kind === 'roar' || kind === 'applause' ? 1.9 : 1.25;
      const peak = kind === 'roar' ? 0.62 : 0.44;
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(kind === 'applause' ? 1200 : 680, now);
      filter.frequency.linearRampToValueAtTime(kind === 'roar' ? 980 : 840, now + duration * 0.4);
      filter.Q.value = kind === 'applause' ? 0.6 : 0.9;

      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.14);
      env.gain.exponentialRampToValueAtTime(0.001, now + duration);

      src.connect(filter);
      filter.connect(env);
      env.connect(crowdDuckGain);
      src.onended = disconnectReactionNodes;
      src.start(now);
      src.stop(now + duration + 0.05);
    },

    triggerBroadcastChime(kind) {
      if (disposed || muted || !ctx || !commentatorGain) return;
      if (ctx.state === 'suspended') return;

      const now = ctx.currentTime;
      const playTone = (
        freq: number,
        startOffset: number,
        dur: number,
        gainPeak: number,
        type: OscillatorType = 'triangle',
      ) => {
        if (!ctx || !commentatorGain) return;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        env.gain.setValueAtTime(0.001, now + startOffset);
        env.gain.linearRampToValueAtTime(gainPeak, now + startOffset + 0.015);
        env.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
        osc.connect(env);
        env.connect(commentatorGain);
        osc.onended = () => {
          try {
            osc.disconnect();
            env.disconnect();
          } catch {
            // ignore already disconnected nodes
          }
        };
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.02);
      };

      switch (kind) {
        case 'countdown_tick':
          playTone(580, 0, 0.12, 0.14);
          break;
        case 'lights_out':
          playTone(880, 0, 0.22, 0.2);
          playTone(1174, 0.09, 0.26, 0.18);
          break;
        case 'yellow_flag':
          playTone(620, 0, 0.14, 0.15, 'sine');
          playTone(620, 0.18, 0.14, 0.15, 'sine');
          break;
        case 'red_flag':
          playTone(440, 0, 0.22, 0.18, 'sawtooth');
          playTone(330, 0.2, 0.3, 0.18, 'sawtooth');
          break;
        case 'fastest_lap':
          playTone(740, 0, 0.12, 0.14);
          playTone(1108, 0.08, 0.22, 0.16);
          break;
        case 'chequered':
          playTone(587, 0, 0.16, 0.16);
          playTone(784, 0.1, 0.16, 0.16);
          playTone(1046, 0.2, 0.32, 0.2);
          break;
      }
    },

    triggerMarbleCollision(impulse) {
      if (disposed || muted || !ctx || !marbleSfxGain) return;
      if (ctx.state === 'suspended') return;

      const ms = performance.now();
      if (ms - collisionWindowStartMs >= 1000) {
        collisionWindowStartMs = ms;
        collisionsInWindow = 0;
      }
      if (collisionsInWindow >= 8) return;
      collisionsInWindow += 1;

      const norm = Math.min(1, Math.max(0.15, (impulse - 3.0) / 11));
      const now = ctx.currentTime;

      // Glass marble click transient (dual high-Q modal partials)
      const freqs = [2450 + Math.random() * 450, 3900 + Math.random() * 650];
      for (const freq of freqs) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.45 * norm, now + 0.003);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
        osc.connect(env);
        env.connect(marbleSfxGain);
        osc.onended = () => {
          try {
            osc.disconnect();
            env.disconnect();
          } catch {
            // ignore already disconnected nodes
          }
        };
        osc.start(now);
        osc.stop(now + 0.04);
      }
    },

    updateFrame(telemetry) {
      if (!ctx || !marbleRollGain || !marbleRollFilter || !weatherGain || !crowdBedFilter) return;
      if (ctx.state === 'suspended') return;

      const now = ctx.currentTime;
      const speedRef = telemetry.focusedSpeed > 0.2 ? telemetry.focusedSpeed : telemetry.averageSpeed;
      const speedNorm = telemetry.isRacing ? Math.min(1, speedRef / 16) : 0;
      const prox = getPovMarbleProximityFactor(telemetry.activePov);

      // Keep rolling friction subtle inside the 10–20% marbleSfx bus
      marbleRollGain.gain.setTargetAtTime(speedNorm * prox * 0.42, now, 0.08);
      marbleRollFilter.frequency.setTargetAtTime(620 + speedNorm * 780, now, 0.08);

      const rainFactor =
        telemetry.weatherState.weather === 'rain'
          ? 0.55
          : telemetry.weatherState.weather === 'storm'
            ? Math.max(0.65, telemetry.weatherState.stormSeverity)
            : 0;
      const windMag = Math.hypot(
        telemetry.weatherState.windAccelX,
        telemetry.weatherState.windAccelZ,
      );
      const weatherLevel =
        rainFactor * 0.14 + Math.min(1, (windMag + telemetry.weatherState.gustIntensity) / 6) * 0.08;
      weatherGain.gain.setTargetAtTime(weatherLevel, now, 0.2);

      const crowdEnergy = telemetry.isRacing ? 480 + speedNorm * 140 : 400;
      crowdBedFilter.frequency.setTargetAtTime(crowdEnergy, now, 0.3);
    },

    setPaused(nextPaused) {
      paused = nextPaused;
      applyGains();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeBus();
      stopAllCommentatorSources();
      for (const src of activeSources) {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // ignore already stopped sources
        }
      }
      activeSources.length = 0;
      disconnectSafe([
        masterGain,
        compressorNode,
        commentatorGain,
        crowdGain,
        crowdDuckGain,
        marbleSfxGain,
        marbleRollGain,
        marbleRollFilter,
        weatherGain,
        crowdBedFilter,
      ]);
      masterGain = null;
      compressorNode = null;
      commentatorGain = null;
      crowdGain = null;
      crowdDuckGain = null;
      marbleSfxGain = null;
      marbleRollGain = null;
      marbleRollFilter = null;
      weatherGain = null;
      crowdBedFilter = null;
      ctx = null;
      masterBus.releaseConsumer(consumerToken);
    },
  };
}
