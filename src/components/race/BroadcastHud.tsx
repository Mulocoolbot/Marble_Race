import type { RefObject } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CloudLightning,
  CloudRain,
  Flag,
  MapPin,
  Settings,
  Sun,
  Wind,
} from 'lucide-react';
import type { NeuralTtsLoadProgress } from '../../audio/neuralTtsEngine';
import { COUNTRY_BY_CODE } from '../../data/countries';
import { REGION_BY_ID } from '../../data/regions';
import { getBroadcastPovBadge } from '../../racing3d/cameraDirector';
import type { CameraPovMode } from '../../racing3d/cameraManager';
import type { LiveHudSnapshot } from '../../racing3d/liveRaceEngine';
import type { RacePhase } from '../../racing3d/raceController';
import type { TrackBlueprint } from '../../racing3d/trackTypes';
import type { LiveWeatherType } from '../../racing3d/weatherSystem';
import { SLOT_ID_TO_NUMBER, type SaveSlotId } from '../../types/saveSlot';
import type { CountryCode } from '../../types/tournament';
import { LogoLoadingScreen } from '../brand/LogoLoadingScreen';
import { LogoWipeTransition } from '../brand/LogoWipeTransition';
import { RecordingControls } from '../RecordingControls';
import { BroadcastBannerOverlay } from './BroadcastBannerOverlay';
import { BroadcastLeaderboard } from './BroadcastLeaderboard';
import { LiveSubtitleBar } from './LiveSubtitleBar';
import { PhotoFinishVarOverlay } from './PhotoFinishVarOverlay';
import { QualifyingLeaderboardOverlay } from './QualifyingLeaderboardOverlay';
import { RaceHighlightsOverlay } from './RaceHighlightsOverlay';

export interface BroadcastHudProps {
  readonly viewportRef: RefObject<HTMLDivElement | null>;
  readonly engineStatus: 'loading' | 'ready' | 'error';
  readonly engineError: string | null;
  readonly loadingProgress?: NeuralTtsLoadProgress | null;
  readonly hud: LiveHudSnapshot | null;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly track?: TrackBlueprint;
  readonly weather?: LiveWeatherType;
  readonly slotId?: SaveSlotId;
  readonly globalRound?: number;
  readonly isSaving?: boolean;
  readonly recordingEventLabel?: string;
  readonly getRecordingCanvas?: () => HTMLCanvasElement | null;
  readonly getRecordingAudioStream?: () => MediaStream | null;
  readonly onOpenSettings?: () => void;
  readonly onExitArena: () => void;
}

const PHASE_LABELS: Readonly<Record<RacePhase, string>> = {
  IDLE: 'Initializing Grid',
  TRACK_INTRO: 'Track Opening Flyover',
  QUALIFYING_SPRINT: 'Solo Qualifying (1 Lap)',
  GRID_READY: 'Starting Grid Countdown',
  RACING_10_LAPS: 'Main Race',
  FINISHED: 'Chequered Flag — Saving',
  RED_FLAGGED: 'Red Flagged — Saving',
};

const PHASE_WIPE_LABELS: Readonly<Record<RacePhase, string>> = {
  IDLE: 'GRID STANDBY',
  TRACK_INTRO: 'CIRCUIT FLYOVER',
  QUALIFYING_SPRINT: 'SOLO QUALIFYING',
  GRID_READY: 'STARTING GRID',
  RACING_10_LAPS: 'LIGHTS OUT — MAIN RACE',
  FINISHED: 'CHEQUERED FLAG',
  RED_FLAGGED: 'RED FLAG — SESSION STOPPED',
};

function WeatherIcon({ weather }: { readonly weather: LiveWeatherType }) {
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
  slotId,
  globalRound,
  isSaving = false,
  recordingEventLabel = 'Live_Race',
  getRecordingCanvas,
  getRecordingAudioStream,
  onOpenSettings,
  onExitArena,
}: BroadcastHudProps) {
  const snapshot = hud?.telemetry ?? null;
  const focus = hud?.cameraFocus ?? null;
  const pipRect = hud?.pipRect ?? null;
  const highlightsActive = Boolean(hud?.highlights?.active);
  const activePov: CameraPovMode = focus?.activePov ?? 'follow_leader';
  const povBadge =
    focus?.broadcastBadge ?? getBroadcastPovBadge(activePov, focus?.isReplayActive ?? false);
  const wipePhaseKey = snapshot && snapshot.phase !== 'IDLE' ? snapshot.phase : 'IDLE';
  const showFlagPill = snapshot?.flagStatus === 'YELLOW' || snapshot?.flagStatus === 'RED';
  const flagBadgeClass =
    snapshot?.flagStatus === 'RED' ? 'bg-[#E10600] text-white' : 'bg-amber-400 text-[#0A0C10]';

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0A0C10]">
      <div ref={viewportRef} className="absolute inset-0 h-full w-full" />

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
          className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#0A0C10]/95 p-6 text-center text-[#F4F6FA]"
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

      <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          {globalRound !== undefined && (
            <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-1 text-[10px] font-extrabold text-white sm:text-xs">
              <span className="tabular-nums">
                Round {globalRound}/70{slotId ? ` • Slot ${SLOT_ID_TO_NUMBER[slotId]}` : ''}
              </span>
            </span>
          )}
          {track && (
            <span className="hidden items-center gap-1.5 rounded-lg border border-[#343D4E] bg-[#0A0C10]/85 px-2.5 py-1 text-xs font-extrabold italic text-[#F4F6FA] backdrop-blur-sm md:inline-flex">
              <span>{track.name}</span>
            </span>
          )}
          {snapshot && (
            <>
              <span className="mgp-skew-pill inline-flex border border-[#E10600]/70 bg-[#0A0C10]/88 px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#F4F6FA] sm:px-3 sm:text-xs">
                <span>{PHASE_LABELS[snapshot.phase]}</span>
              </span>
              {snapshot.phase === 'RACING_10_LAPS' && (
                <span className="mgp-skew-pill inline-flex border border-[#343D4E] bg-[#11141B]/90 px-2 py-1 text-[10px] font-extrabold text-[#F4F6FA] sm:px-3 sm:text-xs">
                  <span className="tabular-nums">
                    LAP {Math.min(snapshot.totalLaps, snapshot.leaderCompletedLaps + 1)} /{' '}
                    {snapshot.totalLaps}
                  </span>
                </span>
              )}
              {showFlagPill && (
                <span
                  data-testid="flag-status-pill"
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-extrabold tracking-wider sm:px-2.5 sm:text-xs ${flagBadgeClass}`}
                >
                  <Flag className="h-3 w-3" aria-hidden="true" />
                  <span>{snapshot.flagStatus} FLAG</span>
                </span>
              )}
              <span className="hidden items-center gap-1 rounded-lg border border-[#2C3342] bg-[#0A0C10]/85 px-2 py-1 text-[10px] font-semibold capitalize text-[#F4F6FA] backdrop-blur-sm sm:inline-flex sm:text-xs">
                <WeatherIcon weather={weather} />
                <span>{weather}</span>
              </span>
              {snapshot.phase === 'GRID_READY' && (
                <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-1 text-[10px] font-extrabold text-white sm:text-xs">
                  <span className="tabular-nums">
                    Lights Out in {snapshot.countdownSec.toFixed(1)}s
                  </span>
                </span>
              )}
              {snapshot.emergencyMarble.active && (
                <span className="mgp-skew-pill inline-flex bg-amber-400 px-2.5 py-1 text-[10px] font-extrabold text-[#0A0C10] sm:text-xs">
                  <span>
                    Emergency Marble ({snapshot.emergencyMarble.targetCode ?? 'Track'})
                  </span>
                </span>
              )}
            </>
          )}
        </div>

        <div className="pointer-events-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          {focus?.isReplayActive && (
            <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white sm:text-xs">
              <span className="tabular-nums">Instant Replay 0.6x</span>
            </span>
          )}
          <span
            data-testid="active-pov-badge"
            aria-label={`Active Camera: ${povBadge}`}
            className="mgp-skew-pill inline-flex items-center border border-[#343D4E] bg-[#0A0C10]/88 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#F4F6FA] backdrop-blur-sm sm:px-3 sm:py-1.5 sm:text-xs"
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  focus?.isReplayActive ? 'bg-amber-400' : 'bg-[#E10600]'
                }`}
              />
              <Camera className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
              <span>{povBadge}</span>
              {activePov === 'racer_3rd_person' && focus?.focusedRacerCode && (
                <span className="font-mono text-[#FF7B76]">{focus.focusedRacerCode}</span>
              )}
            </span>
          </span>
          {getRecordingCanvas && (
            <RecordingControls
              variant="race_hud"
              eventLabel={recordingEventLabel}
              disabled={engineStatus !== 'ready'}
              getCanvas={getRecordingCanvas}
              getAudioStream={getRecordingAudioStream}
            />
          )}
          {onOpenSettings && (
            <button
              type="button"
              data-testid="hud-settings-button"
              onClick={onOpenSettings}
              aria-label="Open Audio Settings"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#343D4E] bg-[#0A0C10]/88 text-[#F4F6FA] backdrop-blur-sm transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#171B24] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:h-11 sm:w-11"
            >
              <Settings className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onExitArena}
            disabled={isSaving}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#343D4E] bg-[#0A0C10]/88 px-3 text-xs font-semibold text-[#F4F6FA] backdrop-blur-sm transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#171B24] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <ArrowLeft className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
            <span>Exit Arena</span>
          </button>
        </div>
      </div>

      <div
        data-testid="hud-banner-safe-zone"
        className="pointer-events-none absolute inset-x-3 top-[108px] z-30 flex justify-center sm:top-[66px] lg:px-[284px]"
      >
        <BroadcastBannerOverlay banner={hud?.banner ?? null} />
      </div>

      {snapshot?.phase === 'QUALIFYING_SPRINT' && snapshot.qualifyingState ? (
        <div
          data-testid="hud-left-tower-safe-zone"
          className="pointer-events-auto absolute left-2.5 top-[108px] z-20 w-[196px] max-w-[264px] sm:left-4 sm:top-[68px] sm:w-[248px] lg:w-[264px]"
        >
          <QualifyingLeaderboardOverlay
            qualifyingState={snapshot.qualifyingState}
            racerRoster={racerRoster}
          />
        </div>
      ) : (
        snapshot &&
        snapshot.phase !== 'TRACK_INTRO' &&
        !highlightsActive && (
          <div
            data-testid="hud-left-tower-safe-zone"
            className="pointer-events-auto absolute left-2.5 top-[108px] z-20 w-[196px] max-w-[264px] sm:left-4 sm:top-[68px] sm:w-[248px] lg:w-[264px]"
          >
            <BroadcastLeaderboard
              variant="overlay"
              entries={snapshot.leaderboard}
              fastestLapCode={snapshot.fastestLapCode}
              fastestLapMs={snapshot.fastestLapMs}
              racerRoster={racerRoster}
              selectedRacerCode={focus?.focusedRacerCode ?? null}
              isThirdPersonActive={activePov === 'racer_3rd_person'}
            />
          </div>
        )
      )}

      {highlightsActive && hud?.highlights && (
        <RaceHighlightsOverlay
          highlights={hud.highlights}
          racerRoster={racerRoster}
          trackName={track?.name}
        />
      )}

      {focus?.photoFinishVar?.active && !highlightsActive && (
        <PhotoFinishVarOverlay varState={focus.photoFinishVar} racerRoster={racerRoster} />
      )}

      {(focus?.isReplayActive || focus?.pipMode === 'qualifying_launch' || focus?.pipVisible) &&
        pipRect?.visible && (
          <div
            data-testid="live-pip-frame"
            style={{
              left: `${(pipRect.left * 100).toFixed(2)}%`,
              top: `${(pipRect.top * 100).toFixed(2)}%`,
              width: `${(pipRect.width * 100).toFixed(2)}%`,
              height: `${(pipRect.height * 100).toFixed(2)}%`,
            }}
            className="pointer-events-none absolute z-20 rounded-lg border-2 border-[#F4F6FA]/90 shadow-lg transition-opacity duration-300"
          >
            <div className="flex items-center justify-between px-1.5 py-1">
              {focus.pipMode === 'qualifying_launch' && focus.pipTargetRacerCode ? (
                <span
                  data-testid="qualifying-pip-launch-cam"
                  className="truncate rounded bg-[#E10600] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white"
                >
                  LAUNCH CAM •{' '}
                  {racerRoster?.[focus.pipTargetRacerCode] ??
                    COUNTRY_BY_CODE[focus.pipTargetRacerCode]?.name ??
                    focus.pipTargetRacerCode}
                </span>
              ) : (
                <span className="rounded bg-[#E10600] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                  Live Race
                </span>
              )}
            </div>
          </div>
        )}

      <div
        data-testid="hud-subtitle-safe-zone"
        className={`pointer-events-none absolute inset-x-2.5 bottom-2.5 z-20 flex flex-col items-center gap-2 sm:inset-x-4 sm:bottom-3.5 md:pl-[268px] lg:pl-[284px] lg:pr-[340px] ${
          (focus?.isReplayActive || focus?.pipMode === 'qualifying_launch' || focus?.pipVisible) &&
          pipRect?.visible
            ? 'md:pr-[248px]'
            : 'md:pr-4'
        }`}
      >
        {snapshot?.phase === 'TRACK_INTRO' && track && (
          <div
            data-testid="track-intro-card"
            className="flex w-full max-w-2xl flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#343D4E] bg-[#0A0C10]/88 p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-sm sm:p-4"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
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
                  <WeatherIcon weather={weather} />
                  <span>{weather}</span>
                </span>
                <span className="tabular-nums inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#11141B] px-2 py-0.5 text-[11px] font-bold text-[#F4F6FA]">
                  <Flag className="h-3 w-3 text-[#E10600]" aria-hidden="true" />
                  <span>{snapshot.totalLaps} Laps</span>
                </span>
              </div>
              <h3 className="truncate text-lg font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-xl">
                {track.name}
              </h3>
              <p className="text-xs text-[#9BA5B7]">
                {track.hostLocation} • 1-Lap Solo Qualifying + {snapshot.totalLaps}-Lap Main Race
              </p>
            </div>
            <span className="tabular-nums text-xs font-bold text-[#9BA5B7]">
              Qualifying in {Math.max(0, snapshot.countdownSec).toFixed(1)}s
            </span>
          </div>
        )}

        <LiveSubtitleBar
          className="w-full max-w-xl"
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
      </div>
    </div>
  );
}
