import { getAudioMasterBus } from './audioMasterBus';

const PENTATONIC_RATIOS = [1, 1.125, 1.25, 1.5, 1.667, 2] as const;

function scheduleOscillator(
  ctx: AudioContext,
  destination: AudioNode,
  options: {
    readonly type: OscillatorType;
    readonly freqStart: number;
    readonly freqEnd?: number;
    readonly offsetSec: number;
    readonly durationSec: number;
    readonly peakGain: number;
  },
): void {
  const now = ctx.currentTime + options.offsetSec;
  const osc = ctx.createOscillator();
  const env = ctx.createGain();

  osc.type = options.type;
  osc.frequency.setValueAtTime(options.freqStart, now);
  if (options.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, options.freqEnd),
      now + options.durationSec,
    );
  }

  env.gain.setValueAtTime(0.001, now);
  env.gain.linearRampToValueAtTime(options.peakGain, now + Math.min(0.014, options.durationSec * 0.25));
  env.gain.exponentialRampToValueAtTime(0.001, now + options.durationSec);

  osc.connect(env);
  env.connect(destination);

  osc.onended = () => {
    try {
      osc.disconnect();
      env.disconnect();
    } catch {
      // ignore already disconnected nodes
    }
  };

  osc.start(now);
  osc.stop(now + options.durationSec + 0.02);
}

export function playDrawStartTension(): void {
  try {
    const bus = getAudioMasterBus();
    if (!bus.isSupported()) return;
    bus.primeOnGesture();
    const ctx = bus.getContext();
    const input = bus.getInputNode();
    if (!ctx || !input || ctx.state === 'closed') return;

    scheduleOscillator(ctx, input, {
      type: 'triangle',
      freqStart: 165,
      freqEnd: 330,
      offsetSec: 0,
      durationSec: 0.24,
      peakGain: 0.11,
    });
    scheduleOscillator(ctx, input, {
      type: 'sine',
      freqStart: 440,
      freqEnd: 587,
      offsetSec: 0.08,
      durationSec: 0.18,
      peakGain: 0.07,
    });
  } catch {
    // Web Audio may be blocked in headless or restricted environments
  }
}

export function playDrawSlotReveal(potIndex: number): void {
  try {
    const bus = getAudioMasterBus();
    if (!bus.isSupported()) return;
    const ctx = bus.getContext();
    const input = bus.getInputNode();
    if (!ctx || !input || ctx.state === 'closed' || ctx.state === 'suspended') return;

    const safeIndex = Math.max(0, potIndex);
    const octaveShift = 1 + Math.floor(safeIndex / 6) * 0.14;
    const baseFreq = 440 * PENTATONIC_RATIOS[safeIndex % PENTATONIC_RATIOS.length]! * octaveShift;

    scheduleOscillator(ctx, input, {
      type: 'triangle',
      freqStart: Math.min(1480, baseFreq),
      offsetSec: 0,
      durationSec: 0.095,
      peakGain: 0.075,
    });
  } catch {
    // Ignore non-fatal audio errors
  }
}

export function playDrawCompleteFanfare(): void {
  try {
    const bus = getAudioMasterBus();
    if (!bus.isSupported()) return;
    const ctx = bus.getContext();
    const input = bus.getInputNode();
    if (!ctx || !input || ctx.state === 'closed' || ctx.state === 'suspended') return;

    const notes = [587.33, 880, 1174.66] as const;
    notes.forEach((freq, idx) => {
      scheduleOscillator(ctx, input, {
        type: 'triangle',
        freqStart: freq,
        offsetSec: idx * 0.07,
        durationSec: idx === notes.length - 1 ? 0.28 : 0.16,
        peakGain: idx === notes.length - 1 ? 0.12 : 0.09,
      });
    });
  } catch {
    // Ignore non-fatal audio errors
  }
}
