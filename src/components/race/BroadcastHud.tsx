import type { RefObject } from 'react';
import {
  AlertTriangle,
  CloudLightning,
  CloudRain,
  FastForward,
  Flag,
  MapPin,
  Pause,
  Play,
  SkipForward,
  Sun,
  Wind,
  X,
} from 'lucide-react';
import type { AudioChannelVolumes } from '../../audio/raceAudioEngine';
import { REGION_BY_ID } from '../../data/regions';
import type { CameraPovMode } from '../../racing3d/cameraManager';
import type { LiveHudSnapshot } from '../../racing3d/liveRaceEngine';
import type { RacePhase } from '../../racing3d/raceController';
import type { TrackBlueprint } from '../../racing3d/trackTypes';
import type { LiveWeatherType } from '../../racing3d/weatherSystem';
import type { CountryCode } from '../../types/tournament';
import { LogoLoadingScreen } from '../brand/LogoLoadingScreen';
import { LogoWipeTransition } from '../brand/LogoWipeTransition';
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
  readonly track?: TrackBlueprint;
  readonly weather?: LiveWeatherType;
  readonly onTogglePause: () => void;
  readonly onSpeedChange: (mult: 1 | 2) => void;
  readonly onSkipTrackIntro?: () => void;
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
  TRACK_INTRO: 'Track Opening Flyover',
  QUALIFYING_SPRINT: 'Qualifying Sprint (1 Lap)',
  GRID_READY: 'Starting Grid Countdown',
  RACING_10_LAPS: 'Main Race',
  FINISHED: 'Chequered Flag — Saving',
  RED_FLAGGED: 'Red Flagged — Saving',
};

const PHASE_WIPE_LABELS: Readonly<Record<RacePhase, string>> = {
  IDLE: 'GRID STANDBY',
  TRACK_INTRO: 'CIRCUIT FLYOVER',
  QUALIFYING_SPRINT: 'QUALIFYING SPRINT',
  GRID_READY: 'STARTING GRID',
  RACING_10_LAPS: 'LIGHTS OUT — MAIN RACE',
  FINISHED: 'CHEQUERED FLAG',
  RED_FLAGGED: 'RED FLAG — SESSION STOPPED',
};

function IntroWeatherIcon({ weather }: { readonly weather: LiveWeatherType }) {
  if (weather === 'rain') return <CloudRain className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />;
  if (weather === 'windy') return <Wind className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />;
  if (weather === 'storm') return <CloudLightning className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />;
  return <Sun className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />;
}

export function BroadcastHud({
  viewportRef,
  engineStatus,
  engineError,
  hud,
  paused,
  speedMultiplier,
  racerRoster,
  track,
  weather = 'clear',
  onTogglePause,
  onSpeedChange,
  onSkipTrackIntro,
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
  const wipePhaseKey = snapshot && snapshot.phase !== 'IDLE' ? snapshot.phase : 'IDLE';

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="space-y-3 lg:col-span-8">
        <div className="relative h-[420px] w-full overflow-hidden rounded-2xl border border-[#2C3342] bg-[#0A0C10] shadow-[0_12px_36px_rgba(0,0,0,0.5)] sm:h-[520px]">
          <div ref={viewportRef} className="h-full w-full" />

          <LogoWipeTransition
            triggerKey={wipePhaseKey}
            label={PHASE_WIPE_LABELS[wipePhaseKey]}
            durationMs={640}
            scope="container"
          />

          {engineStatus === 'loading' && (
            <LogoLoadingScreen
              variant="overlay"
              status="Initializing 3D Physics & Broadcast Audio..."
              detail="Loading Three.js stadium, Rapier3D WASM & commentator TTS"
            />
          )}

          {engineStatus === 'error' && (
            <div
              role="alert"
              className="absolute inset-0 flex flex-col items-center justify-center bg-[#0A0C10]/95 p-6 text-center text-[#F4F6FA]"
            >
              <AlertTriangle className="h-8 w-8 text-amber-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold">3D Renderer Unavailable</p>
              <p className="mt-1 max-w-md text-xs text-[#9BA5B7]">
                {engineError ?? 'WebGL context failed to initialize.'}
              </p>
              <button
                type="button"
                onClick={onSkipToResult}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-4 text-sm font-bold text-white hover:bg-[#FF1E17]"
              >
                <SkipForward className="h-4 w-4" aria-hidden="true" />
                <span>Resolve with Quick Sim</span>
              </button>
            </div>
          )}

          {snapshot && (
            <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mgp-skew-pill inline-flex border border-[#E10600]/70 bg-[#0A0C10]/90 px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider text-[#F4F6FA]">
                    <span>{PHASE_LABELS[snapshot.phase]}</span>
                  </span>
                  {snapshot.phase === 'RACING_10_LAPS' && (
                    <span className="mgp-skew-pill inline-flex border border-[#343D4E] bg-[#11141B]/95 px-3 py-1.5 text-xs font-extrabold text-[#F4F6FA]">
                      <span className="tabular-nums">
                        LAP {Math.min(snapshot.totalLaps, snapshot.leaderCompletedLaps + 1)} /{' '}
                        {snapshot.totalLaps}
                      </span>
                    </span>
                  )}
                  {snapshot.phase === 'GRID_READY' && (
                    <span className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1.5 text-xs font-extrabold text-white">
                      <span className="tabular-nums">
                        Lights Out in {snapshot.countdownSec.toFixed(1)}s
                      </span>
                    </span>
                  )}
                  {snapshot.emergencyMarble.active && (
                    <span className="mgp-skew-pill inline-flex bg-amber-400 px-3 py-1.5 text-xs font-extrabold text-[#0A0C10]">
                      <span>
                        Emergency Marble ({snapshot.emergencyMarble.targetCode ?? 'Track'})
                      </span>
                    </span>
                  )}
                </div>

                {focus?.isReplayActive && (
                  <span className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider text-white">
                    <span className="tabular-nums">Instant Replay 0.6x</span>
                  </span>
                )}
              </div>

              <BroadcastBannerOverlay banner={hud?.banner ?? null} />
            </div>
          )}

          {snapshot?.phase === 'TRACK_INTRO' && track && (
            <div
              data-testid="track-intro-card"
              className="pointer-events-none absolute inset-x-4 bottom-4 z-20 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#343D4E] bg-[#0A0C10]/90 p-4 shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-sm"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-white">
                    <span>Circuit Flyover</span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#11141B] px-2 py-0.5 text-[11px] font-semibold text-[#9BA5B7]">
                    <MapPin className="h-3 w-3 text-[#E10600]" aria-hidden="true" />
                    <span>
                      {track.regionId
                        ? REGION_BY_ID[track.regionId].displayName
                        : track.stage === 'playoff'
                          ? 'Play-off Circuit'
                          : 'World Championship'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#11141B] px-2 py-0.5 text-[11px] font-semibold capitalize text-[#F4F6FA]">
                    <IntroWeatherIcon weather={weather} />
                    <span>{weather}</span>
                  </span>
                  <span className="tabular-nums inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#11141B] px-2 py-0.5 text-[11px] font-bold text-[#F4F6FA]">
                    <Flag className="h-3 w-3 text-[#E10600]" aria-hidden="true" />
                    <span>{snapshot.totalLaps} Laps</span>
                  </span>
                </div>

                <h3 className="text-lg font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-xl">
                  {track.name}
                </h3>
                <p className="text-xs text-[#9BA5B7]">
                  {track.hostLocation} • 1-Lap Qualifying + {snapshot.totalLaps}-Lap Main Race •
                  Conveyor Lift Active
                </p>
              </div>

              <div className="pointer-events-auto flex items-center gap-3">
                <span className="tabular-nums text-xs font-bold text-[#9BA5B7]">
                  Qualifying in {Math.max(0, snapshot.countdownSec).toFixed(1)}s
                </span>
                {onSkipTrackIntro && (
                  <button
                    type="button"
                    onClick={onSkipTrackIntro}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E10600]/70 bg-[#E10600]/20 px-3 text-xs font-bold text-[#F4F6FA] transition-all duration-150 hover:bg-[#E10600] hover:text-white active:scale-[0.98]"
                  >
                    <span>Skip Flyover</span>
                    <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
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
              className="pointer-events-none absolute z-20 rounded-lg border-2 border-[#F4F6FA]/90 shadow-lg"
            >
              <div className="pointer-events-auto flex items-center justify-between px-1.5 py-1">
                <span className="rounded bg-[#E10600] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                  Live Race
                </span>
                <button
                  type="button"
                  onClick={onDismissReplay}
                  aria-label="Close Replay and Return to Live Feed"
                  className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#0A0C10]/85 text-white hover:bg-[#171B24]"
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

        <div className="space-y-3 rounded-2xl border border-[#242A36] bg-[#11141B] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onTogglePause}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] hover:bg-[#1E2430]"
              >
                {paused ? (
                  <>
                    <Play className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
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
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-4 text-sm font-bold transition-all duration-150 ${
                    speedMultiplier === mult
                      ? 'border-[#E10600] bg-[#E10600] text-white'
                      : 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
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
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E10600]/60 bg-[#E10600]/15 px-3 text-xs font-bold text-[#F4F6FA] hover:bg-[#E10600] hover:text-white"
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
