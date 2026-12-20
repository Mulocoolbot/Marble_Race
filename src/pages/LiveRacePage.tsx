import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_TRANSITION_MAX_WAIT_MS,
  DEFAULT_TRANSITION_MIN_BUFFER_MS,
  getGlobalCommentatorController,
  type RacerSeasonStats,
} from '../audio/commentatorEngine';
import { getAnthemEngine } from '../audio/anthemEngine';
import { getAudioMasterBus } from '../audio/audioMasterBus';
import type { NeuralTtsLoadProgress } from '../audio/neuralTtsEngine';
import { LogoWipeTransition } from '../components/brand/LogoWipeTransition';
import { BroadcastHud } from '../components/race/BroadcastHud';
import { StartingGridLineupView } from '../components/race/StartingGridLineupView';
import type { RaceExecutionRequest } from '../engine/raceAdapter';
import { getVideoRecorder } from '../services/videoRecorder';
import {
  createLiveRaceEngine,
  type LiveHudSnapshot,
  type LiveRaceEngine,
} from '../racing3d/liveRaceEngine';
import { RACE_PACING_TUNING } from '../racing3d/physicsTuning';
import type { QualifyingEntrySnapshot } from '../racing3d/raceController';
import { getTrackForRace } from '../racing3d/tracks';
import { normalizeLiveWeather } from '../racing3d/weatherSystem';
import { useAudioSettingsSlice, useGameStore } from '../store/useGameStore';
import type { SaveSlotId } from '../types/saveSlot';
import type { CountryCode, RaceResultInput, SeasonStandings, StandingRow } from '../types/tournament';

export interface PodiumFinishTimingSnapshot {
  readonly finishTimeSec: number | null;
  readonly gapToLeaderSec: number | null;
}

export interface LiveRacePageProps {
  readonly slotId: SaveSlotId;
  readonly request: RaceExecutionRequest;
  readonly seasonStandings?: SeasonStandings;
  readonly existingTrackRecordMs?: number | null;
  readonly isSaving: boolean;
  readonly postRaceCooldownMs?: number;
  readonly startingGridHoldMs?: number;
  readonly onOpenSettings?: () => void;
  readonly onCaptureFinishTimings?: (
    timings: Readonly<Record<CountryCode, PodiumFinishTimingSnapshot>>,
  ) => void;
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
  postRaceCooldownMs = RACE_PACING_TUNING.postRaceCooldownSec * 1000,
  startingGridHoldMs = 7500,
  onOpenSettings,
  onCaptureFinishTimings,
  onSubmitResult,
  onCancel,
}: LiveRacePageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<LiveRaceEngine | null>(null);
  const submittedRef = useRef(false);
  const userExitedRef = useRef(false);
  const userAbortedRef = useRef(false);
  const gridAdvancePendingRef = useRef(false);
  const submitTimerRef = useRef<number | null>(null);
  const sequencePollRef = useRef<number | null>(null);
  const startingGridOpenRef = useRef(false);
  const onSubmitResultRef = useRef(onSubmitResult);
  const onCaptureFinishTimingsRef = useRef(onCaptureFinishTimings);
  const { audioSettings, openSettingsModal } = useAudioSettingsSlice();

  useEffect(() => {
    onSubmitResultRef.current = onSubmitResult;
  }, [onSubmitResult]);

  useEffect(() => {
    onCaptureFinishTimingsRef.current = onCaptureFinishTimings;
  }, [onCaptureFinishTimings]);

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
  const [startingGridEntries, setStartingGridEntries] = useState<
    readonly QualifyingEntrySnapshot[] | null
  >(null);
  const [pageWipe, setPageWipe] = useState<{ readonly key: string; readonly label: string } | null>(
    null,
  );

  const ensureAudioUnlocked = useCallback(() => {
    const anthem = getAnthemEngine();
    if (anthem.getState().playing) {
      anthem.stop();
    }
    engineRef.current?.unlockAudio();
  }, []);

  const handleContinueFromStartingGrid = useCallback(() => {
    if (!startingGridOpenRef.current || gridAdvancePendingRef.current) return;
    const engine = engineRef.current;
    const commitTransition = () => {
      gridAdvancePendingRef.current = false;
      if (!startingGridOpenRef.current) return;
      startingGridOpenRef.current = false;
      setStartingGridEntries(null);
      setPageWipe({
        key: `lights-out-${request.race.id}`,
        label: 'LIGHTS OUT — MAIN RACE',
      });
      engineRef.current?.proceedFromStartingGrid?.();
    };

    if (engine?.isCommentatorSpeaking?.() && engine.waitForCurrentUtteranceToFinish) {
      gridAdvancePendingRef.current = true;
      void engine
        .waitForCurrentUtteranceToFinish({
          minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
          maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
        })
        .catch(() => undefined)
        .then(commitTransition);
      return;
    }

    commitTransition();
  }, [request.race.id]);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return undefined;

    getAnthemEngine().stop();
    const abortController = new AbortController();
    submittedRef.current = false;
    userExitedRef.current = false;
    userAbortedRef.current = false;
    gridAdvancePendingRef.current = false;
    setEngineStatus('loading');
    setEngineError(null);
    setLoadingProgress(null);
    startingGridOpenRef.current = false;
    setStartingGridEntries(null);
    setPageWipe(null);

    const clearCompletionTimers = () => {
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
      if (sequencePollRef.current !== null) {
        window.clearInterval(sequencePollRef.current);
        sequencePollRef.current = null;
      }
    };

    const waitForPostRaceSequences = (): Promise<void> =>
      new Promise((resolve) => {
        const engine = engineRef.current;
        if (!engine?.isPostRaceSequenceActive?.()) {
          resolve();
          return;
        }
        const deadline = Date.now() + 24_000;
        sequencePollRef.current = window.setInterval(() => {
          if (
            abortController.signal.aborted ||
            !engineRef.current?.isPostRaceSequenceActive?.() ||
            Date.now() >= deadline
          ) {
            if (sequencePollRef.current !== null) {
              window.clearInterval(sequencePollRef.current);
              sequencePollRef.current = null;
            }
            resolve();
          }
        }, 250);
      });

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
      performanceMode: useGameStore.getState().audioSettings.performanceMode,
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
      onStartingGridReady: (entries) => {
        if (abortController.signal.aborted) return;
        startingGridOpenRef.current = true;
        setPageWipe({
          key: `official-grid-${request.race.id}`,
          label: 'OFFICIAL STARTING GRID',
        });
        setStartingGridEntries(entries);
      },
      onRaceComplete: (result) => {
        if (abortController.signal.aborted || submittedRef.current) return;
        submittedRef.current = true;
        const safeCooldownMs = Math.max(0, postRaceCooldownMs);
        submitTimerRef.current = window.setTimeout(() => {
          if (abortController.signal.aborted) return;
          void waitForPostRaceSequences().then(() => {
            if (abortController.signal.aborted) return;
            const engine = engineRef.current;
            const guard = engine?.waitForCurrentUtteranceToFinish
              ? engine.waitForCurrentUtteranceToFinish({
                  minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
                  maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
                })
              : engine?.waitForSpeechFinishWithBuffer
                ? engine.waitForSpeechFinishWithBuffer(
                    DEFAULT_TRANSITION_MIN_BUFFER_MS,
                    DEFAULT_TRANSITION_MAX_WAIT_MS,
                  )
                : (engine?.waitForCurrentSpeechToFinish(DEFAULT_TRANSITION_MAX_WAIT_MS) ??
                  Promise.resolve());
            void guard
              .catch(() => undefined)
              .then(async () => {
                if (abortController.signal.aborted) return;
                const timings = engine?.getPodiumFinishTimings?.();
                if (timings) {
                  onCaptureFinishTimingsRef.current?.(timings);
                }

                if (engine?.hasHighlightClips?.() && engine.playHighlightsReel) {
                  setPageWipe({
                    key: `highlights-${request.race.id}`,
                    label: 'RACE HIGHLIGHTS',
                  });
                  await engine.playHighlightsReel().catch(() => undefined);
                  if (abortController.signal.aborted) return;

                  const closingSpeechGuard = engine.waitForCurrentUtteranceToFinish
                    ? engine.waitForCurrentUtteranceToFinish({
                        minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
                        maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
                      })
                    : engine.waitForSpeechFinishWithBuffer
                      ? engine.waitForSpeechFinishWithBuffer(
                          DEFAULT_TRANSITION_MIN_BUFFER_MS,
                          DEFAULT_TRANSITION_MAX_WAIT_MS,
                        )
                      : engine.waitForCurrentSpeechToFinish(DEFAULT_TRANSITION_MAX_WAIT_MS);
                  await closingSpeechGuard.catch(() => undefined);
                  if (abortController.signal.aborted) return;
                }

                void getVideoRecorder().handleRaceCompleted();
                setPageWipe({
                  key: `post-race-finish-${request.race.id}`,
                  label: 'PODIUM CEREMONY',
                });
                submitTimerRef.current = window.setTimeout(() => {
                  if (!abortController.signal.aborted) {
                    onSubmitResultRef.current(result);
                  }
                }, 420);
              });
          });
        }, safeCooldownMs);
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
      clearCompletionTimers();
      getVideoRecorder().abortAndReleaseStreams();
      if (!userAbortedRef.current) {
        userAbortedRef.current = true;
        if (engineRef.current) {
          engineRef.current.dispose({ abortSpeechReason: 'page_unload' });
          engineRef.current = null;
        } else {
          getGlobalCommentatorController().abortForUserAction('page_unload');
        }
      } else {
        engineRef.current?.dispose();
        engineRef.current = null;
      }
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
      clearCompletionTimers();
      const recorder = getVideoRecorder();
      const recState = recorder.getState();
      if (recState.mode === 'race_canvas') {
        if (recState.status === 'recording') {
          void recorder.stopRecording();
        } else if (recState.status === 'starting') {
          recorder.abortAndReleaseStreams();
        }
      }
      // Never cut off active commentator speech during normal race completion transitions.
      // Only abort when the user explicitly quit the arena or unloaded the page (deduplicated).
      if (userExitedRef.current && !userAbortedRef.current) {
        userAbortedRef.current = true;
        engineRef.current?.dispose({ abortSpeechReason: 'quit_to_menu' });
      } else {
        engineRef.current?.dispose();
      }
      engineRef.current = null;
    };
  }, [existingTrackRecordMs, liveWeather, postRaceCooldownMs, request, seasonStatsByCode, track]);

  useEffect(() => {
    const masterBus = getAudioMasterBus();
    masterBus.setMasterMuted(audioSettings.masterMuted);
    masterBus.setMasterGain(audioSettings.masterVolume);

    const engine = engineRef.current;
    if (!engine || engineStatus !== 'ready') return;
    engine.setMuted(audioSettings.masterMuted);
    engine.setTtsEnabled(audioSettings.commentatorEnabled);
    engine.setPerformanceMode?.(audioSettings.performanceMode);
    engine.setLocalAiEnabled?.(audioSettings.localAiCommentaryEnabled);
    engine.setAudioVolumes({
      master: 1.0,
      commentator: audioSettings.commentatorVolume,
      crowd: audioSettings.crowdVolume,
      marbleSfx: audioSettings.marbleSfxVolume,
    });
  }, [audioSettings, engineStatus]);

  const handleExitArena = useCallback(() => {
    userExitedRef.current = true;
    if (!userAbortedRef.current) {
      userAbortedRef.current = true;
      getGlobalCommentatorController().abortForUserAction('quit_to_menu');
    }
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
      {pageWipe && (
        <LogoWipeTransition
          triggerKey={pageWipe.key}
          triggerOnMount
          label={pageWipe.label}
          durationMs={640}
          scope="container"
        />
      )}

      {startingGridEntries !== null && (
        <StartingGridLineupView
          entries={startingGridEntries}
          track={track}
          totalLaps={request.totalLaps ?? 10}
          racerRoster={request.racerRoster}
          commentary={hud?.commentary ?? null}
          muted={hud?.audio.muted ?? false}
          autoAdvanceMs={startingGridHoldMs}
          onBeforeAutoAdvance={() =>
            engineRef.current?.waitForCurrentUtteranceToFinish?.({
              minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
              maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
            }) ??
            engineRef.current?.waitForSpeechFinishWithBuffer?.(
              DEFAULT_TRANSITION_MIN_BUFFER_MS,
              DEFAULT_TRANSITION_MAX_WAIT_MS,
            ) ??
            Promise.resolve()
          }
          onContinueToMainRace={handleContinueFromStartingGrid}
        />
      )}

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
