import { useState } from 'react';
import { Mic, MicOff, RotateCcw, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import {
  MAX_MARBLE_SFX_GAIN,
  MIN_MARBLE_SFX_GAIN,
  type AudioChannelVolumes,
  type RaceAudioState,
} from '../../audio/raceAudioEngine';

export interface AudioControlsBarProps {
  readonly audio: RaceAudioState;
  readonly ttsEnabled: boolean;
  readonly onToggleMute: () => void;
  readonly onChangeVolumes: (partial: Partial<AudioChannelVolumes>) => void;
  readonly onResetVolumes: () => void;
  readonly onToggleTts: () => void;
}

export function AudioControlsBar({
  audio,
  ttsEnabled,
  onToggleMute,
  onChangeVolumes,
  onResetVolumes,
  onToggleTts,
}: AudioControlsBarProps) {
  const [mixerOpen, setMixerOpen] = useState(false);
  const { volumes, muted } = audio;

  return (
    <div className="relative flex items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleMute}
        aria-pressed={muted}
        aria-label={muted ? 'Unmute Race Audio' : 'Mute Race Audio'}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 active:scale-[0.98] ${
          muted
            ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
            : 'border-zinc-200/80 bg-[#FAFAFA] text-zinc-800 hover:bg-zinc-100'
        }`}
      >
        {muted ? (
          <VolumeX className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Volume2 className="h-4 w-4" aria-hidden="true" />
        )}
        <span>{muted ? 'Muted' : 'Audio On'}</span>
      </button>

      <button
        type="button"
        onClick={onToggleTts}
        aria-pressed={ttsEnabled}
        aria-label={ttsEnabled ? 'Disable Commentator Voice' : 'Enable Commentator Voice'}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 active:scale-[0.98] ${
          ttsEnabled
            ? 'border-zinc-200/80 bg-[#FAFAFA] text-zinc-800 hover:bg-zinc-100'
            : 'border-zinc-200/80 bg-white text-zinc-500 hover:bg-zinc-50'
        }`}
      >
        {ttsEnabled ? (
          <Mic className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
        ) : (
          <MicOff className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
        )}
        <span>{ttsEnabled ? 'Voice' : 'Text Only'}</span>
      </button>

      <button
        type="button"
        onClick={() => setMixerOpen((prev) => !prev)}
        aria-expanded={mixerOpen}
        aria-label="Open Audio Mixer"
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Mixer</span>
      </button>

      {mixerOpen && (
        <div
          role="dialog"
          aria-label="Broadcast Audio Mixer"
          className="absolute bottom-14 right-0 z-30 w-72 space-y-3 rounded-2xl border border-zinc-200/90 bg-white p-4 shadow-lg"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-800">
              Audio Mixer
            </h4>
            <button
              type="button"
              onClick={onResetVolumes}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-600 hover:bg-zinc-100"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Defaults</span>
            </button>
          </div>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between font-medium text-zinc-700">
              <span>Master Volume</span>
              <span className="tabular-nums font-mono">{Math.round(volumes.master * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volumes.master * 100)}
              onChange={(e) => onChangeVolumes({ master: Number(e.target.value) / 100 })}
              className="w-full accent-red-600"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between font-medium text-zinc-700">
              <span>Commentator</span>
              <span className="tabular-nums font-mono">{Math.round(volumes.commentator * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volumes.commentator * 100)}
              onChange={(e) => onChangeVolumes({ commentator: Number(e.target.value) / 100 })}
              className="w-full accent-red-600"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between font-medium text-zinc-700">
              <span>Crowd Ambience</span>
              <span className="tabular-nums font-mono">{Math.round(volumes.crowd * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volumes.crowd * 100)}
              onChange={(e) => onChangeVolumes({ crowd: Number(e.target.value) / 100 })}
              className="w-full accent-red-600"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between font-medium text-zinc-700">
              <span>Marble SFX (10–20%)</span>
              <span className="tabular-nums font-mono">{Math.round(volumes.marbleSfx * 100)}%</span>
            </div>
            <input
              type="range"
              min={Math.round(MIN_MARBLE_SFX_GAIN * 100)}
              max={Math.round(MAX_MARBLE_SFX_GAIN * 100)}
              value={Math.round(volumes.marbleSfx * 100)}
              onChange={(e) => onChangeVolumes({ marbleSfx: Number(e.target.value) / 100 })}
              className="w-full accent-red-600"
            />
          </label>
        </div>
      )}
    </div>
  );
}
