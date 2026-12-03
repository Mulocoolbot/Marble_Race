import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CloudLightning,
  CloudRain,
  Flag,
  Sun,
  Wind,
} from 'lucide-react';
import {
  cancelGlobalSpeechSynthesis,
  type RacerSeasonStats,
} from '../audio/commentatorEngine';
import { getAnthemEngine } from '../audio/anthemEngine';
import { getAudioMasterBus } from '../audio/audioMasterBus';
import type { NeuralTtsLoadProgress } from '../audio/neuralTtsEngine';
import type { AudioChannelVolumes } from '../audio/raceAudioEngine';
import { BroadcastHud } from '../components/race/BroadcastHud';
import type { RaceExecutionRequest } from '../engine/raceAdapter';
import { getVideoRecorder } from '../services/videoRecorder';
import {
  createLiveRaceEngine,
  type LiveHudSnapshot,
  type LiveRaceEngine,
} from '../racing3d/liveRaceEngine';
import { getTrackForRace } from '../racing3d/tracks';
import { normalizeLiveWeather, type LiveWeatherType } from '../racing3d/weatherSystem';
import type { SaveSlotId } from '../types/saveSlot';
import { SLOT_ID_TO_NUMBER } from '../types/saveSlot';
import type { CountryCode, RaceResultInput, SeasonStandings, StandingRow } from '../types/tournament';

export interface LiveRacePageProps {
  readonly slotId: SaveSlotId;
  readonly request: RaceExecutionRequest;
  readonly seasonStandings?: SeasonStandings;
  readonly existingTrackRecordMs?: number | null;
  readonly isSaving: boolean;
  readonly onSubmitResult: (result: RaceResultInput) => void;
  readonly onCancel: () => void;
}

function WeatherIcon({ weather }: { readonly weather: LiveWeatherType }) {
  if (weather === 'rain') return <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />;
  if (weather === 'windy') return <Wind className="h-3.5 w-3.5" aria-hidden="true" />;
  if (weather === 'storm') return <CloudLightning className="h-3.5 w-3.5" aria-hidden="true" />;
  return <Sun className="h-3.5 w-3.5" aria-hidden="true" />;
}

function buildSeasonStatsMap(
  standings: SeasonStandings | undefined,
  stage: RaceExecutionRequest['race']['stage'],
  groupId: string,
): Readonly<Record<CountryCode, RacerSeasonStats>> {
  if (!standings) return {};
  const map: Record<CountryCode, RacerSeasonStats> = {};

  const ingestRows = (rows: readonly StandingRow[]) => {
    for (const r of rows) {
      map[r.countryCode] = {
        rank: r.rank,
        points: r.points,
        wins: r.wins,
        podiums: r.podiums,
        fastestLaps: r.fastestLaps,
        racesCompleted: r.racesCompleted,
      };
    }
  };

  if (stage === 'group_stage') {
    const group = standings.groupStage.find((g) => g.groupId === groupId);
    if (group) ingestRows(group.rows);
    else standings.groupStage.forEach((g) => ingestRows(g.rows));
  } else if (stage === 'regional_finals') {
    const group = standings.regionalFinals.find((g) => g.groupId === groupId);
    if (group) ingestRows(group.rows);
    else standings.regionalFinals.forEach((g) => ingestRows(g.rows));
  } else if (stage === 'playoff' && standings.playoff) {
    ingestRows(standings.playoff.rows);
  } else if (stage === 'world_championship' && standings.worldChampionship) {
    ingestRows(standings.worldChampionship.rows);
  }

  return map;
}

export default function LiveRacePage({
  slotId,
  request,
  seasonStandings,
  existingTrackRecordMs = null,
  isSaving,
  onSubmitResult,
  onCancel,
}: LiveRacePageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<LiveRaceEngine | null>(null);
  const submittedRef = useRef(false);
  const submitTimerRef = useRef<number | null>(null);

  const track = useMemo(() => getTrackForRace(request.race), [request.race]);
  const liveWeather = useMemo(
    () => normalizeLiveWeather(request.weather ?? request.race.weather),
    [request.race.weather, request.weather],
  );
  const seasonStatsByCode = useMemo(
    () => buildSeasonStatsMap(seasonStandings, request.race.stage, request.race.groupId),
    [request.race.groupId, request.race.stage, seasonStandings],
  );

  const [engineStatus, setEngineStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [engineError, setEngineError] = useState<string | null>(null);
  const [loadingProgress, setLoadingProgress] = useState<NeuralTtsLoadProgress | null>(null);
  const [hud, setHud] = useState<LiveHudSnapshot | null>(null);

  const ensureAudioUnlocked = useCallback(() => {
    const anthem = getAnthemEngine();
    if (anthem.getState().playing) {
      anthem.stop();
    }
    engineRef.current?.unlockAudio();
  }, []);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return undefined;

    getAnthemEngine().stop();
    const abortController = new AbortController();
    submittedRef.current = false;
    setEngineStatus('loading');
    setEngineError(null);
    setLoadingProgress(null);

    void createLiveRaceEngine({
      container,
      blueprint: track,
      participantCodes: request.race.participantCodes,
      gridSize: request.race.gridSize,
      totalLaps: request.totalLaps ?? 10,
      weather: liveWeather,
      scenario: request.scenario ?? 'normal',
      seed: request.seed,
      racerRoster: request.racerRoster,
      seasonStatsByCode,
      existingTrackRecordMs,
      signal: abortController.signal,
      onLoadingProgress: (progress) => {
        if (!abortController.signal.aborted) {
          setLoadingProgress(progress);
        }
      },
      onHudUpdate: (nextHud) => {
        if (!abortController.signal.aborted) {
          setHud(nextHud);
        }
      },
      onRaceComplete: (result) => {
        if (abortController.signal.aborted || submittedRef.current) return;
        submittedRef.current = true;
        void getVideoRecorder().handleRaceCompleted();
        submitTimerRef.current = window.setTimeout(() => {
          onSubmitResult(result);
        }, 1200);
      },
      onError: (msg) => {
        if (!abortController.signal.aborted) {
          setEngineError(msg);
          setEngineStatus('error');
        }
      },
    })
      .then((engine) => {
        if (abortController.signal.aborted) {
          engine.dispose();
          return;
        }
        engineRef.current = engine;
        setEngineStatus('ready');
      })
      .catch((err) => {
        if (!abortController.signal.aborted) {
          setEngineError(err instanceof Error ? err.message : 'Unable to start 3D race.');
          setEngineStatus('error');
        }
      });

    const handleResize = () => {
      if (engineRef.current && viewportRef.current) {
        engineRef.current.resize(
          viewportRef.current.clientWidth,
          viewportRef.current.clientHeight,
        );
      }
    };
    const handlePageHide = () => {
      cancelGlobalSpeechSynthesis();
      getVideoRecorder().abortAndReleaseStreams();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
    }

    return () => {
      abortController.abort();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      resizeObserver?.disconnect();
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
      const recorder = getVideoRecorder();
      const recState = recorder.getState();
      if (recState.mode === 'race_canvas') {
        if (recState.status === 'recording') {
          void recorder.stopRecording();
        } else if (recState.status === 'starting') {
          recorder.abortAndReleaseStreams();
        }
      }
      engineRef.current?.dispose();
      engineRef.current = null;
      cancelGlobalSpeechSynthesis();
    };
  }, [existingTrackRecordMs, liveWeather, onSubmitResult, request, seasonStatsByCode, track]);

  const handleToggleMute = useCallback(() => {
    ensureAudioUnlocked();
    const currentlyMuted = hud?.audio.muted ?? false;
    engineRef.current?.setMuted(!currentlyMuted);
  }, [ensureAudioUnlocked, hud?.audio.muted]);

  const handleChangeVolumes = useCallback(
    (partial: Partial<AudioChannelVolumes>) => {
      ensureAudioUnlocked();
      engineRef.current?.setAudioVolumes(partial);
    },
    [ensureAudioUnlocked],
  );

  const handleResetVolumes = useCallback(() => {
    ensureAudioUnlocked();
    engineRef.current?.resetAudioVolumes();
  }, [ensureAudioUnlocked]);

  const handleToggleTts = useCallback(() => {
    ensureAudioUnlocked();
    const enabled = hud?.commentary.ttsEnabled ?? true;
    engineRef.current?.setTtsEnabled(!enabled);
  }, [ensureAudioUnlocked, hud?.commentary.ttsEnabled]);

  const handleExitArena = useCallback(() => {
    cancelGlobalSpeechSynthesis();
    onCancel();
  }, [onCancel]);

  const getRecordingCanvas = useCallback(
    () => viewportRef.current?.querySelector('canvas') ?? null,
    [],
  );

  const getRecordingAudioStream = useCallback(
    () => engineRef.current?.getMasterAudioStream() ?? getAudioMasterBus().getAudioStream(),
    [],
  );

  const recordingEventLabel = `Round${request.race.globalRound}_${track.id}`;

  const snapshot = hud?.telemetry ?? null;
  const flagBadgeClass =
    snapshot?.flagStatus === 'RED'
      ? 'bg-[#E10600] text-white'
      : snapshot?.flagStatus === 'YELLOW'
        ? 'bg-amber-400 text-[#0A0C10]'
        : snapshot?.flagStatus === 'CHEQUERED'
          ? 'bg-[#F4F6FA] text-[#0A0C10]'
          : 'bg-emerald-500 text-[#0A0C10]';

  return (
    <section
      aria-label="Live 3D Race Arena"
      onPointerDown={ensureAudioUnlocked}
      onKeyDown={ensureAudioUnlocked}
      className="space-y-4"
    >
      <header className="relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-3.5 sm:p-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
        />
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-1 text-xs font-extrabold text-white">
              <span className="tabular-nums">
                Round {request.race.globalRound}/70 • Slot {SLOT_ID_TO_NUMBER[slotId]}
              </span>
            </span>
            <span className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-extrabold tracking-wider ${flagBadgeClass}`}>
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{snapshot?.flagStatus ?? 'GREEN'} FLAG</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3342] bg-[#0D1016] px-2.5 py-1 text-xs font-semibold capitalize text-[#F4F6FA]">
              <WeatherIcon weather={liveWeather} />
              <span>{liveWeather}</span>
            </span>
            <span
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                snapshot?.conveyorStopped
                  ? 'border-[#E10600]/50 bg-[#E10600]/15 text-[#FF7B76]'
                  : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {snapshot?.conveyorStopped ? 'Conveyor Stopped' : 'Conveyor Active'}
            </span>
          </div>
          <h2 className="break-words text-base font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-lg">
            {track.name}{' '}
            <span className="text-xs font-medium not-italic text-[#9BA5B7] sm:text-sm">
              • {track.hostLocation}
            </span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExitArena}
            disabled={isSaving}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#0D1016] px-4 text-sm font-semibold text-[#9BA5B7] transition-all duration-150 ease-out hover:bg-[#171B24] hover:text-[#F4F6FA] active:scale-[0.98] disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Exit Arena</span>
          </button>
        </div>
      </header>

      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus={engineStatus}
        engineError={engineError}
        loadingProgress={loadingProgress}
        hud={hud}
        racerRoster={request.racerRoster}
        track={track}
        weather={liveWeather}
        recordingEventLabel={recordingEventLabel}
        getRecordingCanvas={getRecordingCanvas}
        getRecordingAudioStream={getRecordingAudioStream}
        onExitArena={handleExitArena}
        onToggleMute={handleToggleMute}
        onChangeVolumes={handleChangeVolumes}
        onResetVolumes={handleResetVolumes}
        onToggleTts={handleToggleTts}
      />
    </section>
  );
}
