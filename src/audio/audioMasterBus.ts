export interface AudioMasterBusState {
  readonly supported: boolean;
  readonly unlocked: boolean;
  readonly hasMediaStream: boolean;
  readonly sampleRate: number | null;
}

export interface AudioPcmPlaybackHandle {
  stop(): void;
}

export interface AudioMasterBus {
  isSupported(): boolean;
  getContext(): AudioContext | null;
  getInputNode(): AudioNode | null;
  acquireConsumer(consumer: object): void;
  releaseConsumer(consumer: object): void;
  connectSource(node: AudioNode): boolean;
  primeOnGesture(): void;
  unlock(): Promise<boolean>;
  getAudioStream(): MediaStream | null;
  playPcm(
    samples: Float32Array,
    sampleRate: number,
    gainValue?: number,
    onEnd?: () => void,
  ): AudioPcmPlaybackHandle | null;
  getState(): AudioMasterBusState;
  dispose(): void;
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  const g = globalThis as typeof globalThis & {
    webkitAudioContext?: new () => AudioContext;
  };
  if (typeof g.AudioContext === 'function') return g.AudioContext;
  if (typeof g.webkitAudioContext === 'function') return g.webkitAudioContext;
  return null;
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

export function createAudioMasterBus(): AudioMasterBus {
  let ctx: AudioContext | null = null;
  let createdWithCtor: (new () => AudioContext) | null = null;
  let inputBus: GainNode | null = null;
  let masterCompressor: DynamicsCompressorNode | null = null;
  let mediaStreamDest: MediaStreamAudioDestinationNode | null = null;
  const activeConsumers = new Set<object>();
  let disposed = false;

  const resetGraphRefs = (): void => {
    disconnectSafe([inputBus, masterCompressor, mediaStreamDest]);
    inputBus = null;
    masterCompressor = null;
    mediaStreamDest = null;
    ctx = null;
    createdWithCtor = null;
  };

  const ensureInitialized = (): boolean => {
    if (disposed) return false;
    const activeCtor = getAudioContextCtor();
    if (!activeCtor) {
      resetGraphRefs();
      return false;
    }

    // Re-initialize if global AudioContext changed (e.g. Vitest vi.stubGlobal) or was closed
    if (ctx && (createdWithCtor !== activeCtor || ctx.state === 'closed')) {
      activeConsumers.clear();
      resetGraphRefs();
    }

    if (ctx && inputBus && masterCompressor) {
      return true;
    }

    try {
      const nextCtx = new activeCtor();
      const gain = nextCtx.createGain();
      gain.gain.value = 1.0;

      const compressor = nextCtx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 16;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      gain.connect(compressor);
      compressor.connect(nextCtx.destination);

      ctx = nextCtx;
      createdWithCtor = activeCtor;
      inputBus = gain;
      masterCompressor = compressor;
      mediaStreamDest = null;
      return true;
    } catch {
      resetGraphRefs();
      return false;
    }
  };

  const ensureMediaStreamDest = (): MediaStreamAudioDestinationNode | null => {
    if (!ensureInitialized() || !ctx || !masterCompressor) return null;
    if (mediaStreamDest) return mediaStreamDest;
    if (typeof ctx.createMediaStreamDestination !== 'function') return null;
    try {
      mediaStreamDest = ctx.createMediaStreamDestination();
      masterCompressor.connect(mediaStreamDest);
      return mediaStreamDest;
    } catch {
      mediaStreamDest = null;
      return null;
    }
  };

  return {
    isSupported() {
      return getAudioContextCtor() !== null;
    },

    getContext() {
      return ensureInitialized() ? ctx : null;
    },

    getInputNode() {
      return ensureInitialized() ? inputBus : null;
    },

    acquireConsumer(consumer) {
      if (disposed) return;
      activeConsumers.add(consumer);
    },

    releaseConsumer(consumer) {
      activeConsumers.delete(consumer);
      if (activeConsumers.size === 0 && mediaStreamDest === null && ctx) {
        const currentCtx = ctx;
        resetGraphRefs();
        if (currentCtx.state !== 'closed') {
          void currentCtx.close().catch(() => {});
        }
      }
    },

    connectSource(node) {
      if (!ensureInitialized() || !inputBus) return false;
      try {
        node.connect(inputBus);
        return true;
      } catch {
        return false;
      }
    },

    primeOnGesture() {
      if (!ensureInitialized() || !ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    },

    async unlock() {
      if (!ensureInitialized() || !ctx) return false;
      if (ctx.state === 'running') return true;
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          return false;
        }
      }
      return (ctx.state as AudioContextState) === 'running';
    },

    getAudioStream() {
      const dest = ensureMediaStreamDest();
      return dest ? dest.stream : null;
    },

    playPcm(samples, sampleRate, gainValue = 1.0, onEnd) {
      if (disposed || samples.length === 0) return null;
      if (!ensureInitialized() || !ctx || !inputBus) return null;

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const safeRate = Math.max(8000, Math.min(96000, Math.round(sampleRate || 24000)));
      const buffer = ctx.createBuffer(1, samples.length, safeRate);
      buffer.getChannelData(0).set(samples);

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gainNode = ctx.createGain();
      gainNode.gain.value = Math.max(0, Math.min(1, Number.isFinite(gainValue) ? gainValue : 1.0));

      source.connect(gainNode);
      gainNode.connect(inputBus);

      let settled = false;
      const cleanup = (notifyEnd: boolean) => {
        if (settled) return;
        settled = true;
        source.onended = null;
        disconnectSafe([source, gainNode]);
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

    getState() {
      return {
        supported: getAudioContextCtor() !== null,
        unlocked: ctx?.state === 'running',
        hasMediaStream: mediaStreamDest !== null,
        sampleRate: ctx ? ctx.sampleRate : null,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      activeConsumers.clear();
      const currentCtx = ctx;
      resetGraphRefs();
      if (currentCtx && currentCtx.state !== 'closed') {
        void currentCtx.close().catch(() => {});
      }
    },
  };
}

let sharedAudioMasterBus: AudioMasterBus | null = null;

export function getAudioMasterBus(): AudioMasterBus {
  if (!sharedAudioMasterBus) {
    sharedAudioMasterBus = createAudioMasterBus();
  }
  return sharedAudioMasterBus;
}

export function resetAudioMasterBusForTest(): void {
  if (sharedAudioMasterBus) {
    sharedAudioMasterBus.dispose();
    sharedAudioMasterBus = null;
  }
}
