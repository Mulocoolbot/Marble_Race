export interface AudioMasterBusState {
  readonly supported: boolean;
  readonly unlocked: boolean;
  readonly hasMediaStream: boolean;
  readonly sampleRate: number | null;
  readonly masterGain: number;
  readonly masterMuted: boolean;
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
  setMasterGain(gain: number): void;
  setMasterMuted(muted: boolean): void;
  getEffectiveMasterGain(): number;
  subscribe(listener: (state: AudioMasterBusState) => void): () => void;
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
  const listeners = new Set<(state: AudioMasterBusState) => void>();
  let unlocked = false;
  let masterGainValue = 1.0;
  let masterMuted = false;
  let inFlightResume: Promise<boolean> | null = null;
  let disposed = false;

  const getEffectiveGain = (): number => (masterMuted ? 0 : masterGainValue);

  const buildState = (): AudioMasterBusState => ({
    supported: getAudioContextCtor() !== null,
    unlocked: unlocked || ctx?.state === 'running',
    hasMediaStream: mediaStreamDest !== null,
    sampleRate: ctx ? ctx.sampleRate : null,
    masterGain: masterGainValue,
    masterMuted,
  });

  const notify = (): void => {
    const snap = buildState();
    for (const listener of listeners) {
      listener(snap);
    }
  };

  const applyMasterInputGain = (): void => {
    if (!ctx || !inputBus) return;
    const target = getEffectiveGain();
    const param = inputBus.gain;
    if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(target, ctx.currentTime, 0.02);
    } else if (typeof param.setValueAtTime === 'function') {
      param.setValueAtTime(target, ctx.currentTime);
    } else {
      param.value = target;
    }
  };

  const resetGraphRefs = (): void => {
    disconnectSafe([inputBus, masterCompressor, mediaStreamDest]);
    inputBus = null;
    masterCompressor = null;
    mediaStreamDest = null;
    ctx = null;
    createdWithCtor = null;
    inFlightResume = null;
    unlocked = false;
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
      gain.gain.value = getEffectiveGain();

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
      if (nextCtx.state === 'running') {
        unlocked = true;
      }
      return true;
    } catch {
      resetGraphRefs();
      return false;
    }
  };

  const resumeSharedContext = (): Promise<boolean> => {
    if (!ensureInitialized() || !ctx) {
      return Promise.resolve(false);
    }
    const currentCtx = ctx;
    if (currentCtx.state === 'running') {
      if (!unlocked) {
        unlocked = true;
        notify();
      }
      return Promise.resolve(true);
    }
    if (currentCtx.state !== 'suspended') {
      return Promise.resolve(false);
    }
    if (inFlightResume) {
      return inFlightResume;
    }
    const run = Promise.resolve()
      .then(() => currentCtx.resume())
      .then(() => {
        if (!disposed && ctx === currentCtx && (currentCtx.state as AudioContextState) === 'running') {
          if (!unlocked) {
            unlocked = true;
            notify();
          }
          return true;
        }
        return false;
      })
      .catch(() => false)
      .finally(() => {
        if (inFlightResume === run) {
          inFlightResume = null;
        }
      });
    inFlightResume = run;
    return run;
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
      void resumeSharedContext();
    },

    unlock() {
      return resumeSharedContext();
    },

    setMasterGain(gain) {
      const clamped = Number.isFinite(gain) ? Math.max(0, Math.min(1, gain)) : masterGainValue;
      if (clamped === masterGainValue) return;
      masterGainValue = clamped;
      applyMasterInputGain();
      notify();
    },

    setMasterMuted(muted) {
      if (muted === masterMuted) return;
      masterMuted = muted;
      applyMasterInputGain();
      notify();
    },

    getEffectiveMasterGain: getEffectiveGain,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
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

      const pcmConsumerToken = {};
      activeConsumers.add(pcmConsumerToken);

      let settled = false;
      const cleanup = (notifyEnd: boolean) => {
        if (settled) return;
        settled = true;
        activeConsumers.delete(pcmConsumerToken);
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

    getState: buildState,

    dispose() {
      if (disposed) return;
      disposed = true;
      activeConsumers.clear();
      listeners.clear();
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

export interface AudioUnlockEventTarget {
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: EventListenerOptions | boolean): void;
}

const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'click', 'touchend'] as const;

export function installGlobalAudioUnlock(
  onUnlocked?: () => void,
  target?: AudioUnlockEventTarget,
): () => void {
  const eventTarget = target ?? (typeof window !== 'undefined' ? window : undefined);
  if (!eventTarget) {
    return () => {};
  }

  let settled = false;
  let cleanedUp = false;

  const removeListeners = () => {
    for (const evt of UNLOCK_EVENTS) {
      eventTarget.removeEventListener(evt, handleGesture, true);
    }
  };

  const handleGesture = () => {
    if (settled || cleanedUp) return;

    const bus = getAudioMasterBus();
    void bus.unlock().then((ok) => {
      if (cleanedUp || settled) return;
      if (ok || bus.getState().unlocked) {
        settled = true;
        removeListeners();
        onUnlocked?.();
      }
    });
  };

  for (const evt of UNLOCK_EVENTS) {
    eventTarget.addEventListener(evt, handleGesture, { passive: true, capture: true });
  }

  return () => {
    cleanedUp = true;
    removeListeners();
  };
}
