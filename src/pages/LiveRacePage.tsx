import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cancelGlobalSpeechSynthesis,
  type RacerSeasonStats,
} from '../audio/commentatorEngine';
import { getAnthemEngine } from '../audio/anthemEngine';
import { getAudioMasterBus } from '../audio/audioMasterBus';
import type { NeuralTtsLoadProgress } from '../audio/neuralTtsEngine';
import { BroadcastHud } from '../components/race/BroadcastHud';
import type { RaceExecutionRequest } from '../engine/raceAdapter';
import { getVideoRecorder } from '../services/videoRecorder';
import {
  createLiveRaceEngine,
  type LiveHudSnapshot,
  type LiveRaceEngine,
} from '../racing3d/liveRaceEngine';
import { getTrackForRace } from '../racing3d/tracks';
import { normalizeLiveWeather } from '../racing3d/weatherSystem';
import { useAudioSettingsSlice, useGameStore } from '../store/useGameStore';
import type { SaveSlotId } from '../types/saveSlot';
import type { CountryCode, RaceResultInput, SeasonStandings, StandingRow } from '../types/tournament';

export interface LiveRacePageProps {
  readonly slotId: SaveSlotId;
  readonly request: RaceExecutionRequest;
  readonly seasonStandings?: SeasonStandings;
  readonly existingTrackRecordMs?: number | null;
  readonly isSaving: boolean;
  readonly onOpenSettings?: () => void;
  readonly onSubmitResult: (result: RaceResultInput) => void;
  readonly onCancel: () => void;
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
  onOpenSettings,
  onSubmitResult,
  onCancel,
}: LiveRacePageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<LiveRaceEngine | null>(null);
  const submittedRef = useRef(false);
  const submitTimerRef = useRef<number | null>(null);
  const onSubmitResultRef = useRef(onSubmitResult);
  const { audioSettings, openSettingsModal } = useAudioSettingsSlice();

  useEffect(() => {
    onSubmitResultRef.current = onSubmitResult;
  }, [onSubmitResult]);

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
      initialAudioSettings: {
        ...useGameStore.getState().audioSettings,
        masterVolume: 1.0,
      },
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
          const engine = engineRef.current;
          const guard = engine?.waitForSpeechFinishWithBuffer
            ? engine.waitForSpeechFinishWithBuffer(2000, 7000)
            : (engine?.waitForCurrentSpeechToFinish(7000) ?? Promise.resolve());
          void guard
            .catch(() => undefined)
            .then(() => {
              if (abortController.signal.aborted) return;
              submitTimerRef.current = window.setTimeout(() => {
                if (!abortController.signal.aborted) {
                  onSubmitResultRef.current(result);
                }
              }, 350);
            });
        }, 350);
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
      abortController.abort();
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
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
  }, [existingTrackRecordMs, liveWeather, request, seasonStatsByCode, track]);

  useEffect(() => {
    const masterBus = getAudioMasterBus();
    masterBus.setMasterMuted(audioSettings.masterMuted);
    masterBus.setMasterGain(audioSettings.masterVolume);

    const engine = engineRef.current;
    if (!engine || engineStatus !== 'ready') return;
    engine.setMuted(audioSettings.masterMuted);
    engine.setTtsEnabled(audioSettings.commentatorEnabled);
    engine.setLocalAiEnabled?.(audioSettings.localAiCommentaryEnabled);
    engine.setAudioVolumes({
      master: 1.0,
      commentator: audioSettings.commentatorVolume,
      crowd: audioSettings.crowdVolume,
      marbleSfx: audioSettings.marbleSfxVolume,
    });
  }, [audioSettings, engineStatus]);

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

  return (
    <section
      aria-label="Live 3D Race Arena"
      data-testid="live-race-fullscreen"
      onPointerDown={ensureAudioUnlocked}
      onKeyDown={ensureAudioUnlocked}
      className="fixed inset-0 z-30 h-screen w-screen overflow-hidden bg-[#0A0C10]"
    >
      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus={engineStatus}
        engineError={engineError}
        loadingProgress={loadingProgress}
        hud={hud}
        racerRoster={request.racerRoster}
        track={track}
        weather={liveWeather}
        slotId={slotId}
        globalRound={request.race.globalRound}
        isSaving={isSaving}
        recordingEventLabel={recordingEventLabel}
        getRecordingCanvas={getRecordingCanvas}
        getRecordingAudioStream={getRecordingAudioStream}
        onOpenSettings={onOpenSettings ?? openSettingsModal}
        onExitArena={handleExitArena}
      />
    </section>
  );
}
