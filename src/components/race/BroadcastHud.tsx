import type { RefObject } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CloudLightning,
  CloudRain,
  Flag,
  MapPin,
  Sun,
  Wind,
} from 'lucide-react';
import type { NeuralTtsLoadProgress } from '../../audio/neuralTtsEngine';
import type { AudioChannelVolumes } from '../../audio/raceAudioEngine';
import { REGION_BY_ID } from '../../data/regions';
import { getBroadcastPovBadge } from '../../racing3d/cameraDirector';
import type { CameraPovMode } from '../../racing3d/cameraManager';
import type { LiveHudSnapshot } from '../../racing3d/liveRaceEngine';
import type { RacePhase } from '../../racing3d/raceController';
import type { TrackBlueprint } from '../../racing3d/trackTypes';
import type { LiveWeatherType } from '../../racing3d/weatherSystem';
import type { CountryCode } from '../../types/tournament';
import { LogoLoadingScreen } from '../brand/LogoLoadingScreen';
import { LogoWipeTransition } from '../brand/LogoWipeTransition';
import { RecordingControls } from '../RecordingControls';
import { AudioControlsBar } from './AudioControlsBar';
import { BroadcastBannerOverlay } from './BroadcastBannerOverlay';
import { BroadcastLeaderboard } from './BroadcastLeaderboard';
import { LiveSubtitleBar } from './LiveSubtitleBar';

export interface BroadcastHudProps {
  readonly viewportRef: RefObject<HTMLDivElement | null>;
  readonly engineStatus: 'loading' | 'ready' | 'error';
  readonly engineError: string | null;
  readonly loadingProgress?: NeuralTtsLoadProgress | null;
  readonly hud: LiveHudSnapshot | null;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly track?: TrackBlueprint;
  readonly weather?: LiveWeatherType;
  readonly recordingEventLabel?: string;
  readonly getRecordingCanvas?: () => HTMLCanvasElement | null;
  readonly getRecordingAudioStream?: () => MediaStream | null;
  readonly onExitArena: () => void;
  readonly onToggleMute: () => void;
  readonly onChangeVolumes: (partial: Partial<AudioChannelVolumes>) => void;
  readonly onResetVolumes: () => void;
  readonly onToggleTts: () => void;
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
  loadingProgress = null,
  hud,
  racerRoster,
  track,
  weather = 'clear',
  recordingEventLabel = 'Live_Race',
  getRecordingCanvas,
  getRecordingAudioStream,
  onExitArena,
  onToggleMute,
  onChangeVolumes,
  onResetVolumes,
  onToggleTts,
}: BroadcastHudProps) {
  const snapshot = hud?.telemetry ?? null;
  const focus = hud?.cameraFocus ?? null;
  const pipRect = hud?.pipRect ?? null;
  const activePov: CameraPovMode = focus?.activePov ?? 'follow_leader';
  const povBadge =
    focus?.broadcastBadge ?? getBroadcastPovBadge(activePov, focus?.isReplayActive ?? false);
  const wipePhaseKey = snapshot && snapshot.phase !== 'IDLE' ? snapshot.phase : 'IDLE';

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="min-w-0 space-y-3 lg:col-span-8">
        <div className="relative h-[320px] w-full overflow-hidden rounded-2xl border border-[#2C3342] bg-[#0A0C10] shadow-[0_12px_36px_rgba(0,0,0,0.5)] sm:h-[460px] lg:h-[520px]">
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
              status="Initializing 3D Broadcast & Neural Voice..."
              detail={
                loadingProgress?.message ??
                'Loading Three.js stadium, Rapier3D WASM & Kokoro-82M duo commentators'
              }
              progressPercent={loadingProgress?.progressPercent ?? null}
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
                onClick={onExitArena}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-4 text-sm font-bold text-white transition-all duration-150 hover:bg-[#FF1E17] active:scale-[0.98]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Exit Arena</span>
              </button>
            </div>
          )}

          {snapshot && (
            <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex flex-col gap-1.5 sm:inset-x-3 sm:top-3 sm:gap-2">
              <div className="flex flex-wrap items-start justify-between gap-1.5 sm:items-center sm:gap-2">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="mgp-skew-pill inline-flex border border-[#E10600]/70 bg-[#0A0C10]/90 px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#F4F6FA] sm:px-3 sm:py-1.5 sm:text-xs">
                    <span>{PHASE_LABELS[snapshot.phase]}</span>
                  </span>
                  {snapshot.phase === 'RACING_10_LAPS' && (
                    <span className="mgp-skew-pill inline-flex border border-[#343D4E] bg-[#11141B]/95 px-2 py-1 text-[10px] font-extrabold text-[#F4F6FA] sm:px-3 sm:py-1.5 sm:text-xs">
                      <span className="tabular-nums">
                        LAP {Math.min(snapshot.totalLaps, snapshot.leaderCompletedLaps + 1)} /{' '}
                        {snapshot.totalLaps}
                      </span>
                    </span>
                  )}
                  {snapshot.phase === 'GRID_READY' && (
                    <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2 py-1 text-[10px] font-extrabold text-white sm:px-3 sm:py-1.5 sm:text-xs">
                      <span className="tabular-nums">
                        Lights Out in {snapshot.countdownSec.toFixed(1)}s
                      </span>
                    </span>
                  )}
                  {snapshot.emergencyMarble.active && (
                    <span className="mgp-skew-pill inline-flex bg-amber-400 px-2 py-1 text-[10px] font-extrabold text-[#0A0C10] sm:px-3 sm:py-1.5 sm:text-xs">
                      <span>
                        Emergency Marble ({snapshot.emergencyMarble.targetCode ?? 'Track'})
                      </span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
                  {focus?.isReplayActive && (
                    <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white sm:px-3 sm:py-1.5 sm:text-xs">
                      <span className="tabular-nums">Instant Replay 0.6x</span>
                    </span>
                  )}
                  <span
                    data-testid="active-pov-badge"
                    aria-label={`Active Camera: ${povBadge}`}
                    className="mgp-skew-pill inline-flex items-center border border-[#343D4E] bg-[#0A0C10]/92 px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#F4F6FA] sm:px-3 sm:py-1.5 sm:text-xs"
                  >
                    <span className="inline-flex items-center gap-1 sm:gap-1.5">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 rounded-full ${
                          focus?.isReplayActive ? 'bg-amber-400' : 'bg-[#E10600]'
                        }`}
                      />
                      <Camera className="h-3 w-3 text-[#9BA5B7] sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                      <span>{povBadge}</span>
                      {activePov === 'racer_3rd_person' && focus?.focusedRacerCode && (
                        <span className="font-mono text-[#FF7B76]">{focus.focusedRacerCode}</span>
                      )}
                    </span>
                  </span>
                  {getRecordingCanvas && (
                    <div className="pointer-events-auto">
                      <RecordingControls
                        variant="race_hud"
                        eventLabel={recordingEventLabel}
                        disabled={engineStatus !== 'ready'}
                        getCanvas={getRecordingCanvas}
                        getAudioStream={getRecordingAudioStream}
                      />
                    </div>
                  )}
                </div>
              </div>

              <BroadcastBannerOverlay banner={hud?.banner ?? null} />
            </div>
          )}

          {snapshot?.phase === 'TRACK_INTRO' && track && (
            <div
              data-testid="track-intro-card"
              className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-20 flex flex-wrap items-end justify-between gap-2 rounded-2xl border border-[#343D4E] bg-[#0A0C10]/90 p-3 shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-sm sm:inset-x-4 sm:bottom-4 sm:gap-3 sm:p-4"
            >
              <div className="min-w-0 space-y-1 sm:space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-white sm:px-2.5">
                    <span>Circuit Flyover</span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#11141B] px-2 py-0.5 text-[10px] font-semibold text-[#9BA5B7] sm:text-[11px]">
                    <MapPin className="h-3 w-3 text-[#E10600]" aria-hidden="true" />
                    <span>
                      {track.regionId
                        ? REGION_BY_ID[track.regionId].displayName
                        : track.stage === 'playoff'
                          ? 'Play-off Circuit'
                          : 'World Championship'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#11141B] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#F4F6FA] sm:text-[11px]">
                    <IntroWeatherIcon weather={weather} />
                    <span>{weather}</span>
                  </span>
                  <span className="tabular-nums inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#11141B] px-2 py-0.5 text-[10px] font-bold text-[#F4F6FA] sm:text-[11px]">
                    <Flag className="h-3 w-3 text-[#E10600]" aria-hidden="true" />
                    <span>{snapshot.totalLaps} Laps</span>
                  </span>
                </div>

                <h3 className="truncate text-base font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-xl">
                  {track.name}
                </h3>
                <p className="line-clamp-2 text-[11px] text-[#9BA5B7] sm:text-xs">
                  {track.hostLocation} • 1-Lap Qualifying + {snapshot.totalLaps}-Lap Main Race •
                  Conveyor Lift Active
                </p>
              </div>

              <div className="flex items-center gap-3">
                <span className="tabular-nums text-[11px] font-bold text-[#9BA5B7] sm:text-xs">
                  Qualifying in {Math.max(0, snapshot.countdownSec).toFixed(1)}s
                </span>
              </div>
            </div>
          )}

          {focus?.isReplayActive && pipRect?.visible && (
            <div
              data-testid="live-pip-frame"
              style={{
                left: `${(pipRect.left * 100).toFixed(2)}%`,
                top: `${(pipRect.top * 100).toFixed(2)}%`,
                width: `${(pipRect.width * 100).toFixed(2)}%`,
                height: `${(pipRect.height * 100).toFixed(2)}%`,
              }}
              className="pointer-events-none absolute z-20 rounded-lg border-2 border-[#F4F6FA]/90 shadow-lg"
            >
              <div className="flex items-center justify-between px-1 py-0.5 sm:px-1.5 sm:py-1">
                <span className="rounded bg-[#E10600] px-1 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white sm:px-1.5 sm:text-[10px]">
                  Live Race
                </span>
              </div>
            </div>
          )}
        </div>

        <LiveSubtitleBar
          commentary={
            hud?.commentary ?? {
              currentLine: null,
              activeSpeaker: null,
              isSpeaking: false,
              ttsEnabled: true,
              queueDepth: 0,
              voiceFallbackReason: null,
              ttsBackend: 'speech_synthesis',
            }
          }
          activePov={activePov}
          muted={hud?.audio.muted ?? false}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#242A36] bg-[#11141B] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#0D1016] px-3.5 text-xs font-bold uppercase tracking-wider text-[#F4F6FA]">
              <span className="h-2 w-2 rounded-full bg-[#E10600]" aria-hidden="true" />
              <Camera className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
              <span>AI Camera Director</span>
              <span className="rounded bg-[#171B24] px-2 py-0.5 text-[10px] font-extrabold text-[#F4F6FA]">
                {povBadge}
              </span>
            </span>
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
      </div>

      <div className="lg:col-span-4">
        <BroadcastLeaderboard
          entries={snapshot?.leaderboard ?? []}
          fastestLapCode={snapshot?.fastestLapCode ?? null}
          fastestLapMs={snapshot?.fastestLapMs ?? null}
          racerRoster={racerRoster}
          selectedRacerCode={focus?.focusedRacerCode ?? null}
          isThirdPersonActive={activePov === 'racer_3rd_person'}
        />
      </div>
    </div>
  );
}
