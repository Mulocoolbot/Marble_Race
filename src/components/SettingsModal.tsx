import { useEffect, useState } from 'react';
import {
  Cpu,
  Database,
  Disc3,
  Gauge,
  Mic,
  MicOff,
  Music,
  RotateCcw,
  Settings,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getAudioMasterBus } from '../audio/audioMasterBus';
import { MAX_MARBLE_SFX_GAIN, MIN_MARBLE_SFX_GAIN } from '../audio/raceAudioEngine';
import { getAssetPreloader, type AssetPreloaderSnapshot } from '../services/assetPreloader';
import {
  resolvePerformanceProfile,
  type PerformanceMode,
} from '../racing3d/performancePreset';
import type { AudioSettingsPreferences } from '../store/types';

export interface SettingsModalProps {
  readonly isOpen: boolean;
  readonly settings: AudioSettingsPreferences;
  readonly onClose: () => void;
  readonly onUpdate: (partial: Partial<AudioSettingsPreferences>) => void;
  readonly onToggleMasterMute: () => void;
  readonly onToggleCommentator: () => void;
  readonly onToggleLocalAi?: () => void;
  readonly onToggleAnthem: () => void;
  readonly onResetDefaults: () => void;
}

interface SliderControlProps {
  readonly id: string;
  readonly label: string;
  readonly valuePct: number;
  readonly minPct?: number;
  readonly maxPct?: number;
  readonly disabled?: boolean;
  readonly onChangePct: (pct: number) => void;
}

function SliderControl({
  id,
  label,
  valuePct,
  minPct = 0,
  maxPct = 100,
  disabled = false,
  onChangePct,
}: SliderControlProps) {
  return (
    <label htmlFor={id} className="block space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-[#9BA5B7]">{label}</span>
        <span className="tabular-nums font-mono font-bold text-[#F4F6FA]">{valuePct}%</span>
      </div>
      <input
        id={id}
        type="range"
        min={minPct}
        max={maxPct}
        value={valuePct}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => {
          getAudioMasterBus().primeOnGesture();
          onChangePct(Number(event.target.value));
        }}
        className="h-2 w-full cursor-pointer accent-[#E10600] disabled:cursor-not-allowed disabled:opacity-50"
      />
    </label>
  );
}

export function SettingsModal({
  isOpen,
  settings,
  onClose,
  onUpdate,
  onToggleMasterMute,
  onToggleCommentator,
  onToggleLocalAi,
  onToggleAnthem,
  onResetDefaults,
}: SettingsModalProps) {
  const [assetSnapshot, setAssetSnapshot] = useState<AssetPreloaderSnapshot>(() =>
    getAssetPreloader().getSnapshot(),
  );

  useEffect(() => {
    if (!isOpen) return undefined;
    const unsub = getAssetPreloader().subscribe(setAssetSnapshot);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unsub();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const marbleMinPct = Math.round(MIN_MARBLE_SFX_GAIN * 100);
  const marbleMaxPct = Math.round(MAX_MARBLE_SFX_GAIN * 100);
  const resolvedProfile = resolvePerformanceProfile(settings.performanceMode);
  const performanceOptions: ReadonlyArray<{
    readonly mode: PerformanceMode;
    readonly label: string;
  }> = [
    { mode: 'auto', label: 'Auto' },
    { mode: 'balanced', label: 'Balanced' },
    { mode: 'performance', label: 'Performance' },
  ];

  const primeAnd = (fn: () => void) => () => {
    getAudioMasterBus().primeOnGesture();
    fn();
  };

  const handleToggleLocalAi = () => {
    const nextEnabled = !settings.localAiCommentaryEnabled;
    if (onToggleLocalAi) {
      onToggleLocalAi();
    } else {
      onUpdate({ localAiCommentaryEnabled: nextEnabled });
    }
    if (nextEnabled) {
      void getAssetPreloader().startStage1Preload({ enableLocalLlm: true });
    }
  };

  const assetBadgeClass =
    assetSnapshot.stage1Status === 'ready'
      ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
      : assetSnapshot.stage1Status === 'caching'
        ? 'border-amber-400/35 bg-amber-500/15 text-amber-300'
        : 'border-[#2C3342] bg-[#171B24] text-[#9BA5B7]';

  const assetItems = [
    { key: 'three', label: 'Three.js', state: assetSnapshot.assets.three },
    { key: 'rapier', label: 'Rapier3D', state: assetSnapshot.assets.rapier },
    { key: 'kokoro', label: 'Kokoro TTS', state: assetSnapshot.assets.kokoro },
    { key: 'llm', label: 'Local LLM', state: assetSnapshot.assets.llm },
  ] as const;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050608]/80 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="mgp-broadcast-bar flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#2C3342] bg-[#11141B] text-[#F4F6FA] shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#242A36] bg-[#141821] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#2C3342] bg-[#0D1016] text-[#E10600]">
              <Settings className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="settings-modal-title" className="text-base font-extrabold italic tracking-tight">
                Broadcast &amp; Audio Settings
              </h2>
              <p className="text-xs text-[#9BA5B7]">Preferences auto-save to this browser</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#2C3342] bg-[#171B24] text-[#9BA5B7] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:text-[#F4F6FA] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <section className="space-y-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {settings.masterMuted ? (
                  <VolumeX className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                )}
                <span className="text-xs font-extrabold uppercase tracking-[0.12em]">
                  Master Audio
                </span>
              </div>
              <button
                type="button"
                data-testid="settings-master-mute"
                aria-pressed={settings.masterMuted}
                onClick={primeAnd(onToggleMasterMute)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                  settings.masterMuted
                    ? 'border-[#E10600]/60 bg-[#E10600]/15 text-[#FFD4D2]'
                    : 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
                }`}
              >
                <span>{settings.masterMuted ? 'Muted' : 'Active'}</span>
              </button>
            </div>

            <SliderControl
              id="settings-master-volume"
              label="Master Volume"
              valuePct={Math.round(settings.masterVolume * 100)}
              disabled={settings.masterMuted}
              onChangePct={(pct) => onUpdate({ masterVolume: pct / 100 })}
            />
          </section>

          <section className="space-y-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {settings.commentatorEnabled ? (
                  <Mic className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                ) : (
                  <MicOff className="h-4 w-4 text-[#6E788B]" aria-hidden="true" />
                )}
                <span className="text-xs font-extrabold uppercase tracking-[0.12em]">
                  Commentator Voice
                </span>
              </div>
              <button
                type="button"
                data-testid="settings-commentator-toggle"
                aria-pressed={settings.commentatorEnabled}
                onClick={primeAnd(onToggleCommentator)}
                className={`inline-flex min-h-[44px] items-center rounded-xl border px-3.5 text-xs font-bold transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                  settings.commentatorEnabled
                    ? 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
                    : 'border-[#242A36] bg-[#11141B] text-[#9BA5B7] hover:bg-[#171B24]'
                }`}
              >
                <span>{settings.commentatorEnabled ? 'Voice On' : 'Subtitles Only'}</span>
              </button>
            </div>

            <SliderControl
              id="settings-commentator-volume"
              label="Commentator Volume"
              valuePct={Math.round(settings.commentatorVolume * 100)}
              disabled={settings.masterMuted || !settings.commentatorEnabled}
              onChangePct={(pct) => onUpdate({ commentatorVolume: pct / 100 })}
            />
          </section>

          <section className="space-y-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Music
                  className={`h-4 w-4 ${settings.anthemEnabled ? 'text-emerald-400' : 'text-[#6E788B]'}`}
                  aria-hidden="true"
                />
                <span className="text-xs font-extrabold uppercase tracking-[0.12em]">
                  Menu Anthem
                </span>
              </div>
              <button
                type="button"
                data-testid="settings-anthem-toggle"
                aria-pressed={settings.anthemEnabled}
                onClick={primeAnd(onToggleAnthem)}
                className={`inline-flex min-h-[44px] items-center rounded-xl border px-3.5 text-xs font-bold transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                  settings.anthemEnabled
                    ? 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
                    : 'border-[#242A36] bg-[#11141B] text-[#9BA5B7] hover:bg-[#171B24]'
                }`}
              >
                <span>{settings.anthemEnabled ? 'On' : 'Off'}</span>
              </button>
            </div>

            <SliderControl
              id="settings-anthem-volume"
              label="Menu Anthem Volume"
              valuePct={Math.round(settings.anthemVolume * 100)}
              disabled={settings.masterMuted || !settings.anthemEnabled}
              onChangePct={(pct) => onUpdate({ anthemVolume: pct / 100 })}
            />
          </section>

          <section className="space-y-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
              <span className="text-xs font-extrabold uppercase tracking-[0.12em]">
                Track &amp; Crowd Mixer
              </span>
            </div>

            <SliderControl
              id="settings-crowd-volume"
              label="Crowd Ambience Volume"
              valuePct={Math.round(settings.crowdVolume * 100)}
              disabled={settings.masterMuted}
              onChangePct={(pct) => onUpdate({ crowdVolume: pct / 100 })}
            />

            <div className="flex items-center gap-1.5 pt-1 text-[11px] text-[#6E788B]">
              <Disc3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Marble friction &amp; collision bus is calibrated to 10–20%</span>
            </div>

            <SliderControl
              id="settings-marble-sfx-volume"
              label="Marble Friction & Collision (10–20%)"
              valuePct={Math.round(settings.marbleSfxVolume * 100)}
              minPct={marbleMinPct}
              maxPct={marbleMaxPct}
              disabled={settings.masterMuted}
              onChangePct={(pct) => onUpdate({ marbleSfxVolume: pct / 100 })}
            />
          </section>

          <section className="space-y-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
                <div>
                  <span className="block text-xs font-extrabold uppercase tracking-[0.12em]">
                    Graphics / Performance Mode
                  </span>
                  <span className="block text-[11px] text-[#9BA5B7]">
                    Controls resolution scaling, shadows, scenery &amp; WASM budget
                  </span>
                </div>
              </div>
              <span
                data-testid="settings-performance-resolved-tier"
                className="rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-[11px] font-bold text-[#F4F6FA]"
              >
                Active: {resolvedProfile.tier === 'performance' ? 'Performance' : 'Balanced'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Graphics Performance Mode">
              {performanceOptions.map((opt) => {
                const selected = settings.performanceMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    data-testid={`settings-performance-${opt.mode}`}
                    aria-pressed={selected}
                    onClick={primeAnd(() => onUpdate({ performanceMode: opt.mode }))}
                    className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-3 text-xs font-bold transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                      selected
                        ? 'border-[#E10600] bg-[#E10600]/20 text-[#F4F6FA]'
                        : 'border-[#242A36] bg-[#11141B] text-[#9BA5B7] hover:bg-[#171B24] hover:text-[#F4F6FA]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div
              data-testid="settings-performance-summary"
              className="tabular-nums grid grid-cols-2 gap-2 border-t border-[#1D2330] pt-2.5 text-[11px] text-[#9BA5B7] sm:grid-cols-4"
            >
              <div>
                <span className="block text-[10px] uppercase text-[#6E788B]">DPR Cap</span>
                <span className="font-mono font-semibold text-[#F4F6FA]">
                  &le; {resolvedProfile.maxPixelRatio.toFixed(1)}x
                </span>
              </div>
              <div>
                <span className="block text-[10px] uppercase text-[#6E788B]">Shadows</span>
                <span className="font-mono font-semibold text-[#F4F6FA]">
                  {resolvedProfile.shadowsEnabled ? `${resolvedProfile.shadowMapSize}px` : 'Off'}
                </span>
              </div>
              <div>
                <span className="block text-[10px] uppercase text-[#6E788B]">Scenery &amp; FX</span>
                <span className="font-mono font-semibold text-[#F4F6FA]">
                  {Math.round(resolvedProfile.sceneryDensityScale * 100)}%
                </span>
              </div>
              <div>
                <span className="block text-[10px] uppercase text-[#6E788B]">Commentary</span>
                <span className="font-mono font-semibold text-[#F4F6FA]">
                  {resolvedProfile.allowLocalLlm ? 'Local LLM' : '120+ Template'}
                </span>
              </div>
            </div>
          </section>

          <section className="space-y-3 rounded-xl border border-[#242A36] bg-[#0D1016] p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Cpu
                  className={`h-4 w-4 ${
                    settings.localAiCommentaryEnabled && resolvedProfile.allowLocalLlm
                      ? 'text-emerald-400'
                      : 'text-[#6E788B]'
                  }`}
                  aria-hidden="true"
                />
                <div>
                  <span className="block text-xs font-extrabold uppercase tracking-[0.12em]">
                    Local AI Commentary
                  </span>
                  <span className="block text-[11px] text-[#9BA5B7]">
                    {resolvedProfile.allowLocalLlm
                      ? 'SmolLM2-135M WASM with Composable Phrase fallback'
                      : 'Performance mode enforces 120+ Anti-Repeat Template Engine (WASM LLM off)'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                data-testid="settings-local-ai-toggle"
                aria-pressed={settings.localAiCommentaryEnabled && resolvedProfile.allowLocalLlm}
                disabled={!resolvedProfile.allowLocalLlm}
                onClick={primeAnd(handleToggleLocalAi)}
                className={`inline-flex min-h-[44px] items-center rounded-xl border px-3.5 text-xs font-bold transition-all duration-150 ease-out active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                  settings.localAiCommentaryEnabled && resolvedProfile.allowLocalLlm
                    ? 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
                    : 'border-[#242A36] bg-[#11141B] text-[#9BA5B7] hover:bg-[#171B24]'
                }`}
              >
                <span>
                  {!resolvedProfile.allowLocalLlm
                    ? 'Template Engine (Perf)'
                    : settings.localAiCommentaryEnabled
                      ? 'AI Active'
                      : 'Phrase Engine'}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1D2330] pt-3">
              <div className="flex items-center gap-1.5 text-xs text-[#9BA5B7]">
                <Database className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
                <span>Persistent Cache</span>
              </div>
              <span
                data-testid="settings-broadcast-assets-status"
                className={`tabular-nums rounded-lg border px-2.5 py-1 text-[11px] font-bold ${assetBadgeClass}`}
              >
                {assetSnapshot.summaryLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {assetItems.map((item) => {
                const statusText =
                  item.state.status === 'ready'
                    ? 'Ready'
                    : item.state.status === 'caching'
                      ? `${item.state.progressPercent}%`
                      : item.state.status === 'skipped'
                        ? 'Skipped'
                        : item.state.status === 'error'
                          ? 'Fallback'
                          : item.state.cachedPersistent
                            ? 'Cached'
                            : 'Queued';
                return (
                  <div
                    key={item.key}
                    className="rounded-lg border border-[#242A36] bg-[#11141B] px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="block truncate font-semibold text-[#F4F6FA]">
                      {item.label}
                    </span>
                    <span className="tabular-nums font-mono text-[10px] text-[#9BA5B7]">
                      {statusText}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#242A36] bg-[#141821] px-5 py-3.5">
          <button
            type="button"
            onClick={primeAnd(onResetDefaults)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-xs font-semibold text-[#9BA5B7] transition-all duration-150 ease-out hover:bg-[#1E2430] hover:text-[#F4F6FA] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-[#E10600] px-5 text-xs font-extrabold uppercase tracking-wider text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
