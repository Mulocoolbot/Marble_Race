import type { RefObject } from 'react';
import { AlertTriangle, FastForward, Pause, Play, SkipForward, X } from 'lucide-react';
import type { AudioChannelVolumes } from '../../audio/raceAudioEngine';
import type { CameraPovMode } from '../../racing3d/cameraManager';
import type { LiveHudSnapshot } from '../../racing3d/liveRaceEngine';
import type { RacePhase } from '../../racing3d/raceController';
import type { CountryCode } from '../../types/tournament';
import { AudioControlsBar } from './AudioControlsBar';
import { BroadcastBannerOverlay } from './BroadcastBannerOverlay';
import { BroadcastLeaderboard } from './BroadcastLeaderboard';
import { CameraSwitcherBar } from './CameraSwitcherBar';
import { LiveSubtitleBar } from './LiveSubtitleBar';

export interface BroadcastHudProps {
  readonly viewportRef: RefObject<HTMLDivElement | null>;
  readonly engineStatus: 'loading' | 'ready' | 'error';
  readonly engineError: string | null;
  readonly hud: LiveHudSnapshot | null;
  readonly paused: boolean;
  readonly speedMultiplier: 1 | 2;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly onTogglePause: () => void;
  readonly onSpeedChange: (mult: 1 | 2) => void;
  readonly onSkipCountdown: () => void;
  readonly onSelectPov: (mode: CameraPovMode) => void;
  readonly onSelectRacer: (code: CountryCode) => void;
  readonly onTogglePip: () => void;
  readonly onDismissReplay: () => void;
  readonly onToggleMute: () => void;
  readonly onChangeVolumes: (partial: Partial<AudioChannelVolumes>) => void;
  readonly onResetVolumes: () => void;
  readonly onToggleTts: () => void;
  readonly onSkipToResult: () => void;
}

const PHASE_LABELS: Readonly<Record<RacePhase, string>> = {
  IDLE: 'Initializing Grid',
  QUALIFYING_SPRINT: 'Qualifying Sprint (1 Lap)',
  GRID_READY: 'Starting Grid Countdown',
  RACING_10_LAPS: 'Main Race',
  FINISHED: 'Chequered Flag — Saving',
  RED_FLAGGED: 'Red Flagged — Saving',
};

export function BroadcastHud({
  viewportRef,
  engineStatus,
  engineError,
  hud,
  paused,
  speedMultiplier,
  racerRoster,
  onTogglePause,
  onSpeedChange,
  onSkipCountdown,
  onSelectPov,
  onSelectRacer,
  onTogglePip,
  onDismissReplay,
  onToggleMute,
  onChangeVolumes,
  onResetVolumes,
  onToggleTts,
  onSkipToResult,
}: BroadcastHudProps) {
  const snapshot = hud?.telemetry ?? null;
  const focus = hud?.cameraFocus ?? null;
  const pipRect = hud?.pipRect ?? null;
  const activePov: CameraPovMode = focus?.activePov ?? 'follow_leader';

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="space-y-3 lg:col-span-8">
        <div className="relative h-[420px] w-full overflow-hidden rounded-2xl border border-zinc-200/80 bg-zinc-950 sm:h-[520px]">
          <div ref={viewportRef} className="h-full w-full" />

          {engineStatus === 'loading' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/85 text-zinc-200">
              <div className="h-6 w-48 animate-pulse rounded-lg bg-zinc-800" />
              <p className="mt-3 text-xs text-zinc-400">Loading 3D physics &amp; stadium...</p>
            </div>
          )}

          {engineStatus === 'error' && (
            <div
              role="alert"
              className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/90 p-6 text-center text-white"
            >
              <AlertTriangle className="h-8 w-8 text-amber-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold">3D Renderer Unavailable</p>
              <p className="mt-1 max-w-md text-xs text-zinc-400">
                {engineError ?? 'WebGL context failed to initialize.'}
              </p>
              <button
                type="button"
                onClick={onSkipToResult}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700"
              >
                <SkipForward className="h-4 w-4" aria-hidden="true" />
                <span>Resolve with Quick Sim</span>
              </button>
            </div>
          )}

          {snapshot && (
            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-xl bg-zinc-950/85 px-3 py-1.5 text-xs font-semibold text-white">
                    {PHASE_LABELS[snapshot.phase]}
                  </span>
                  {snapshot.phase === 'RACING_10_LAPS' && (
                    <span className="tabular-nums rounded-xl bg-zinc-950/85 px-3 py-1.5 text-xs font-bold text-white">
                      Lap {Math.min(snapshot.totalLaps, snapshot.leaderCompletedLaps + 1)} /{' '}
                      {snapshot.totalLaps}
                    </span>
                  )}
                  {snapshot.phase === 'GRID_READY' && (
                    <span className="tabular-nums rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white">
                      Lights Out in {snapshot.countdownSec.toFixed(1)}s
                    </span>
                  )}
                  {snapshot.emergencyMarble.active && (
                    <span className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-zinc-950">
                      Emergency Marble ({snapshot.emergencyMarble.targetCode ?? 'Track'})
                    </span>
                  )}
                </div>

                {focus?.isReplayActive && (
                  <span className="tabular-nums rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white">
                    Instant Replay 0.6x
                  </span>
                )}
              </div>

              <BroadcastBannerOverlay banner={hud?.banner ?? null} />
            </div>
          )}

          {focus?.isReplayActive && pipRect?.visible && (
            <div
              style={{
                left: `${(pipRect.left * 100).toFixed(2)}%`,
                top: `${(pipRect.top * 100).toFixed(2)}%`,
                width: `${(pipRect.width * 100).toFixed(2)}%`,
                height: `${(pipRect.height * 100).toFixed(2)}%`,
              }}
              className="pointer-events-none absolute rounded-lg border-2 border-white/90 shadow-md"
            >
              <div className="pointer-events-auto flex items-center justify-between px-1.5 py-1">
                <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  Live Race
                </span>
                <button
                  type="button"
                  onClick={onDismissReplay}
                  aria-label="Close Replay and Return to Live Feed"
                  className="inline-flex h-6 w-6 items-center justify-center rounded bg-zinc-950/80 text-white hover:bg-zinc-900"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>

        <LiveSubtitleBar
          commentary={
            hud?.commentary ?? {
              currentLine: null,
              isSpeaking: false,
              ttsEnabled: true,
              queueDepth: 0,
              voiceFallbackReason: null,
            }
          }
          activePov={activePov}
          muted={hud?.audio.muted ?? false}
        />

        <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onTogglePause}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-semibold text-zinc-800 hover:bg-zinc-100"
              >
                {paused ? (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-4 w-4" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                )}
              </button>

              {([1, 2] as const).map((mult) => (
                <button
                  key={mult}
                  type="button"
                  onClick={() => onSpeedChange(mult)}
                  aria-pressed={speedMultiplier === mult}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-all duration-150 ${
                    speedMultiplier === mult
                      ? 'border-red-600 bg-red-600 text-white'
                      : 'border-zinc-200/80 bg-[#FAFAFA] text-zinc-800 hover:bg-zinc-100'
                  }`}
                >
                  <FastForward className="h-4 w-4" aria-hidden="true" />
                  <span className="tabular-nums">{mult}x</span>
                </button>
              ))}

              {snapshot?.phase === 'GRID_READY' && (
                <button
                  type="button"
                  onClick={onSkipCountdown}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
                >
                  Start Now
                </button>
              )}
            </div>

            {hud && (
              <AudioControlsBar
                audio={hud.audio}
                ttsEnabled={hud.commentary.ttsEnabled}
                onToggleMute={onToggleMute}
                onChangeVolumes={onChangeVolumes}
                onResetVolumes={onResetVolumes}
                onToggleTts={onToggleTts}
              />
            )}
          </div>

          <CameraSwitcherBar
            activePov={activePov}
            isReplayActive={focus?.isReplayActive ?? false}
            pipVisible={focus?.pipVisible ?? true}
            selectedRacerCode={focus?.focusedRacerCode ?? null}
            leaderboard={snapshot?.leaderboard ?? []}
            racerRoster={racerRoster}
            onSelectPov={onSelectPov}
            onSelectRacer={onSelectRacer}
            onTogglePip={onTogglePip}
            onDismissReplay={onDismissReplay}
          />
        </div>
      </div>

      <div className="lg:col-span-4">
        <BroadcastLeaderboard
          entries={snapshot?.leaderboard ?? []}
          fastestLapCode={snapshot?.fastestLapCode ?? null}
          fastestLapMs={snapshot?.fastestLapMs ?? null}
          racerRoster={racerRoster}
          selectedRacerCode={focus?.focusedRacerCode ?? null}
          isThirdPersonActive={activePov === 'racer_3rd_person'}
          onSelectRacer={onSelectRacer}
        />
      </div>
    </div>
  );
}
