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
    <div className="relative flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleMute}
        aria-pressed={muted}
        aria-label={muted ? 'Unmute Race Audio' : 'Mute Race Audio'}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] active:scale-[0.98] ${
          muted
            ? 'border-[#E10600]/60 bg-[#E10600]/15 text-[#FFD4D2] hover:bg-[#E10600]/25'
            : 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
        }`}
      >
        {muted ? (
          <VolumeX className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
        ) : (
          <Volume2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
        )}
        <span>{muted ? 'Muted' : 'Audio On'}</span>
      </button>

      <button
        type="button"
        onClick={onToggleTts}
        aria-pressed={ttsEnabled}
        aria-label={ttsEnabled ? 'Disable Commentator Voice' : 'Enable Commentator Voice'}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] active:scale-[0.98] ${
          ttsEnabled
            ? 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
            : 'border-[#242A36] bg-[#0D1016] text-[#9BA5B7] hover:bg-[#171B24]'
        }`}
      >
        {ttsEnabled ? (
          <Mic className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
        ) : (
          <MicOff className="h-3.5 w-3.5 text-[#6E788B]" aria-hidden="true" />
        )}
        <span>{ttsEnabled ? 'Voice' : 'Text Only'}</span>
      </button>

      <button
        type="button"
        onClick={() => setMixerOpen((prev) => !prev)}
        aria-expanded={mixerOpen}
        aria-label="Open Audio Mixer"
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2C3342] bg-[#171B24] px-3 text-xs font-semibold text-[#F4F6FA] hover:bg-[#1E2430] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
        <span>Mixer</span>
      </button>

      {mixerOpen && (
        <div
          role="dialog"
          aria-label="Broadcast Audio Mixer"
          className="mgp-broadcast-bar absolute bottom-14 left-0 z-30 w-[min(18rem,calc(100vw-2rem))] space-y-3 rounded-2xl border border-[#343D4E] bg-[#11141B] p-4 shadow-2xl sm:right-0 sm:left-auto"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#F4F6FA]">
              Audio Mixer
            </h4>
            <button
              type="button"
              onClick={onResetVolumes}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#9BA5B7] hover:bg-[#171B24] hover:text-[#F4F6FA]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Defaults</span>
            </button>
          </div>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between font-medium text-[#9BA5B7]">
              <span>Master Volume</span>
              <span className="tabular-nums font-mono text-[#F4F6FA]">
                {Math.round(volumes.master * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volumes.master * 100)}
              onChange={(e) => onChangeVolumes({ master: Number(e.target.value) / 100 })}
              className="w-full accent-[#E10600]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between font-medium text-[#9BA5B7]">
              <span>Commentator</span>
              <span className="tabular-nums font-mono text-[#F4F6FA]">
                {Math.round(volumes.commentator * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volumes.commentator * 100)}
              onChange={(e) => onChangeVolumes({ commentator: Number(e.target.value) / 100 })}
              className="w-full accent-[#E10600]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between font-medium text-[#9BA5B7]">
              <span>Crowd Ambience</span>
              <span className="tabular-nums font-mono text-[#F4F6FA]">
                {Math.round(volumes.crowd * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(volumes.crowd * 100)}
              onChange={(e) => onChangeVolumes({ crowd: Number(e.target.value) / 100 })}
              className="w-full accent-[#E10600]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <div className="flex justify-between font-medium text-[#9BA5B7]">
              <span>Marble SFX (10–20%)</span>
              <span className="tabular-nums font-mono text-[#F4F6FA]">
                {Math.round(volumes.marbleSfx * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={Math.round(MIN_MARBLE_SFX_GAIN * 100)}
              max={Math.round(MAX_MARBLE_SFX_GAIN * 100)}
              value={Math.round(volumes.marbleSfx * 100)}
              onChange={(e) => onChangeVolumes({ marbleSfx: Number(e.target.value) / 100 })}
              className="w-full accent-[#E10600]"
            />
          </label>
        </div>
      )}
    </div>
  );
}
