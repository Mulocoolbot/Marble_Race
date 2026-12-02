import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CloudLightning,
  CloudRain,
  Flag,
  SkipForward,
  Sun,
  Wind,
} from 'lucide-react';
import {
  cancelGlobalSpeechSynthesis,
  type RacerSeasonStats,
} from '../audio/commentatorEngine';
import type { AudioChannelVolumes } from '../audio/raceAudioEngine';
import { BroadcastHud } from '../components/race/BroadcastHud';
import { simulateMockRace } from '../engine/mockRaceSimulator';
import type { RaceExecutionRequest } from '../engine/raceAdapter';
import type { CameraPovMode } from '../racing3d/cameraManager';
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

  const [paused, setPaused] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2>(1);
  const [engineStatus, setEngineStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [engineError, setEngineError] = useState<string | null>(null);
  const [hud, setHud] = useState<LiveHudSnapshot | null>(null);

  const ensureAudioUnlocked = useCallback(() => {
    engineRef.current?.unlockAudio();
  }, []);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return undefined;

    const abortController = new AbortController();
    submittedRef.current = false;
    setEngineStatus('loading');
    setEngineError(null);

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
      signal: abortController.signal,
      onHudUpdate: (nextHud) => {
        if (!abortController.signal.aborted) {
          setHud(nextHud);
        }
      },
      onRaceComplete: (result) => {
        if (abortController.signal.aborted || submittedRef.current) return;
        submittedRef.current = true;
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
    window.addEventListener('resize', handleResize);
    window.addEventListener('pagehide', cancelGlobalSpeechSynthesis);
    window.addEventListener('beforeunload', cancelGlobalSpeechSynthesis);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
    }

    return () => {
      abortController.abort();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pagehide', cancelGlobalSpeechSynthesis);
      window.removeEventListener('beforeunload', cancelGlobalSpeechSynthesis);
      resizeObserver?.disconnect();
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
      engineRef.current?.dispose();
      engineRef.current = null;
      cancelGlobalSpeechSynthesis();
    };
  }, [liveWeather, onSubmitResult, request, seasonStatsByCode, track]);

  const handleTogglePause = useCallback(() => {
    ensureAudioUnlocked();
    setPaused((prev) => {
      const next = !prev;
      engineRef.current?.setPaused(next);
      return next;
    });
  }, [ensureAudioUnlocked]);

  const handleSpeedChange = useCallback(
    (mult: 1 | 2) => {
      ensureAudioUnlocked();
      setSpeedMultiplier(mult);
      engineRef.current?.setSpeedMultiplier(mult);
    },
    [ensureAudioUnlocked],
  );

  const handleSelectPov = useCallback(
    (mode: CameraPovMode) => {
      ensureAudioUnlocked();
      engineRef.current?.setCameraMode(mode);
    },
    [ensureAudioUnlocked],
  );

  const handleSelectRacer = useCallback(
    (code: CountryCode) => {
      ensureAudioUnlocked();
      engineRef.current?.selectRacer(code);
    },
    [ensureAudioUnlocked],
  );

  const handleTogglePip = useCallback(() => {
    ensureAudioUnlocked();
    engineRef.current?.togglePip();
  }, [ensureAudioUnlocked]);

  const handleDismissReplay = useCallback(() => {
    ensureAudioUnlocked();
    engineRef.current?.dismissReplay();
  }, [ensureAudioUnlocked]);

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

  const handleSkipCountdown = useCallback(() => {
    ensureAudioUnlocked();
    engineRef.current?.skipCountdown();
  }, [ensureAudioUnlocked]);

  const handleExitArena = useCallback(() => {
    cancelGlobalSpeechSynthesis();
    onCancel();
  }, [onCancel]);

  const handleSkipToResult = useCallback(() => {
    if (submittedRef.current || isSaving) return;
    submittedRef.current = true;
    cancelGlobalSpeechSynthesis();
    const simulated = simulateMockRace(
      request.race.participantCodes,
      request.totalLaps ?? 10,
      {
        scenario: request.scenario ?? 'normal',
        seed: request.seed ?? `${request.seasonId}:${request.race.id}:skip`,
        trackId: track.id,
        weather: liveWeather,
      },
    );
    const snapshot = hud?.telemetry;
    const preservedGrid =
      snapshot &&
      snapshot.phase !== 'IDLE' &&
      snapshot.phase !== 'QUALIFYING_SPRINT' &&
      snapshot.qualifyingGrid.length === request.race.participantCodes.length
        ? snapshot.qualifyingGrid
        : simulated.qualifyingGrid;

    onSubmitResult({ ...simulated, qualifyingGrid: preservedGrid });
  }, [hud?.telemetry, isSaving, liveWeather, onSubmitResult, request, track.id]);

  const snapshot = hud?.telemetry ?? null;
  const flagBadgeClass =
    snapshot?.flagStatus === 'RED'
      ? 'bg-red-600 text-white'
      : snapshot?.flagStatus === 'YELLOW'
        ? 'bg-amber-400 text-zinc-950'
        : snapshot?.flagStatus === 'CHEQUERED'
          ? 'bg-zinc-900 text-white'
          : 'bg-emerald-600 text-white';

  return (
    <section
      aria-label="Live 3D Race Arena"
      onPointerDown={ensureAudioUnlocked}
      onKeyDown={ensureAudioUnlocked}
      className="space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-800">
              Round {request.race.globalRound}/70 • Slot {SLOT_ID_TO_NUMBER[slotId]}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${flagBadgeClass}`}>
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{snapshot?.flagStatus ?? 'GREEN'} FLAG</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/80 bg-[#FAFAFA] px-2.5 py-1 text-xs font-semibold capitalize text-zinc-700">
              <WeatherIcon weather={liveWeather} />
              <span>{liveWeather}</span>
            </span>
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                snapshot?.conveyorStopped
                  ? 'bg-red-50 text-red-700'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {snapshot?.conveyorStopped ? 'Conveyor Stopped' : 'Conveyor Active'}
            </span>
          </div>
          <h2 className="text-lg font-bold tracking-tight text-zinc-900">
            {track.name}{' '}
            <span className="text-sm font-medium text-zinc-500">• {track.hostLocation}</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSkipToResult}
            disabled={isSaving}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-semibold text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-50"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
            <span>Skip to Result (Quick Sim)</span>
          </button>
          <button
            type="button"
            onClick={handleExitArena}
            disabled={isSaving}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-white px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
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
        hud={hud}
        paused={paused}
        speedMultiplier={speedMultiplier}
        racerRoster={request.racerRoster}
        onTogglePause={handleTogglePause}
        onSpeedChange={handleSpeedChange}
        onSkipCountdown={handleSkipCountdown}
        onSelectPov={handleSelectPov}
        onSelectRacer={handleSelectRacer}
        onTogglePip={handleTogglePip}
        onDismissReplay={handleDismissReplay}
        onToggleMute={handleToggleMute}
        onChangeVolumes={handleChangeVolumes}
        onResetVolumes={handleResetVolumes}
        onToggleTts={handleToggleTts}
        onSkipToResult={handleSkipToResult}
      />
    </section>
  );
}
