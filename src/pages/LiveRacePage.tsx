import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CloudLightning,
  CloudRain,
  FastForward,
  Flag,
  Pause,
  Play,
  SkipForward,
  Sun,
  Wind,
} from 'lucide-react';
import { LiveTimingTower } from '../components/LiveTimingTower';
import { simulateMockRace } from '../engine/mockRaceSimulator';
import type { RaceExecutionRequest } from '../engine/raceAdapter';
import {
  createLiveRaceEngine,
  type LiveCameraMode,
  type LiveRaceEngine,
} from '../racing3d/liveRaceEngine';
import type { RacePhase, RaceTelemetrySnapshot } from '../racing3d/raceController';
import { getTrackForRace } from '../racing3d/tracks';
import { normalizeLiveWeather, type LiveWeatherType } from '../racing3d/weatherSystem';
import type { SaveSlotId } from '../types/saveSlot';
import { SLOT_ID_TO_NUMBER } from '../types/saveSlot';
import type { RaceResultInput } from '../types/tournament';

export interface LiveRacePageProps {
  readonly slotId: SaveSlotId;
  readonly request: RaceExecutionRequest;
  readonly isSaving: boolean;
  readonly onSubmitResult: (result: RaceResultInput) => void;
  readonly onCancel: () => void;
}

const PHASE_LABELS: Readonly<Record<RacePhase, string>> = {
  IDLE: 'Initializing Grid',
  QUALIFYING_SPRINT: 'Qualifying Sprint (1 Lap)',
  GRID_READY: 'Starting Grid Countdown',
  RACING_10_LAPS: 'Main Race (10 Laps)',
  FINISHED: 'Chequered Flag — Saving',
  RED_FLAGGED: 'Red Flagged — Saving',
};

const CAMERA_OPTIONS: ReadonlyArray<{ readonly id: LiveCameraMode; readonly label: string }> = [
  { id: 'leader_chase', label: 'Leader Chase' },
  { id: 'tv_overview', label: 'TV Overview' },
  { id: 'conveyor', label: 'Conveyor' },
  { id: 'incident', label: 'Incident Cam' },
];

function WeatherIcon({ weather }: { readonly weather: LiveWeatherType }) {
  if (weather === 'rain') return <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />;
  if (weather === 'windy') return <Wind className="h-3.5 w-3.5" aria-hidden="true" />;
  if (weather === 'storm') return <CloudLightning className="h-3.5 w-3.5" aria-hidden="true" />;
  return <Sun className="h-3.5 w-3.5" aria-hidden="true" />;
}

export default function LiveRacePage({
  slotId,
  request,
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

  const [paused, setPaused] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2>(1);
  const [cameraMode, setCameraMode] = useState<LiveCameraMode>('leader_chase');
  const [engineStatus, setEngineStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [engineError, setEngineError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RaceTelemetrySnapshot | null>(null);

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
      signal: abortController.signal,
      onTelemetry: (next) => {
        if (!abortController.signal.aborted) {
          setSnapshot(next);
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

    return () => {
      abortController.abort();
      window.removeEventListener('resize', handleResize);
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [liveWeather, onSubmitResult, request, track]);

  const handleTogglePause = () => {
    const next = !paused;
    setPaused(next);
    engineRef.current?.setPaused(next);
  };

  const handleSpeedChange = (mult: 1 | 2) => {
    setSpeedMultiplier(mult);
    engineRef.current?.setSpeedMultiplier(mult);
  };

  const handleCameraChange = (mode: LiveCameraMode) => {
    setCameraMode(mode);
    engineRef.current?.setCameraMode(mode);
  };

  const handleSkipToResult = () => {
    if (submittedRef.current || isSaving) return;
    submittedRef.current = true;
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
    const preservedGrid =
      snapshot &&
      snapshot.phase !== 'IDLE' &&
      snapshot.phase !== 'QUALIFYING_SPRINT' &&
      snapshot.qualifyingGrid.length === request.race.participantCodes.length
        ? snapshot.qualifyingGrid
        : simulated.qualifyingGrid;

    onSubmitResult({ ...simulated, qualifyingGrid: preservedGrid });
  };

  const flagBadgeClass =
    snapshot?.flagStatus === 'RED'
      ? 'bg-red-600 text-white'
      : snapshot?.flagStatus === 'YELLOW'
        ? 'bg-amber-400 text-zinc-950'
        : snapshot?.flagStatus === 'CHEQUERED'
          ? 'bg-zinc-900 text-white'
          : 'bg-emerald-600 text-white';

  return (
    <section aria-label="Live 3D Race Arena" className="space-y-4">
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
            onClick={onCancel}
            disabled={isSaving}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-white px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Exit Arena</span>
          </button>
        </div>
      </header>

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
                  onClick={handleSkipToResult}
                  className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  <span>Resolve with Quick Sim</span>
                </button>
              </div>
            )}

            {snapshot && (
              <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2">
                <span className="rounded-xl bg-zinc-950/80 px-3 py-1.5 text-xs font-semibold text-white">
                  {PHASE_LABELS[snapshot.phase]}
                </span>
                {snapshot.phase === 'RACING_10_LAPS' && (
                  <span className="tabular-nums rounded-xl bg-zinc-950/80 px-3 py-1.5 text-xs font-bold text-white">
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
                    Emergency Marble Active ({snapshot.emergencyMarble.targetCode ?? 'Sector'})
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200/80 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePause}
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
                  onClick={() => handleSpeedChange(mult)}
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
                  onClick={() => engineRef.current?.skipCountdown()}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
                >
                  Start Now
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Camera className="mr-1 h-4 w-4 text-zinc-500" aria-hidden="true" />
              {CAMERA_OPTIONS.map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => handleCameraChange(cam.id)}
                  aria-pressed={cameraMode === cam.id}
                  className={`inline-flex min-h-[44px] items-center rounded-xl border px-3 text-xs font-semibold ${
                    cameraMode === cam.id
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200/80 bg-[#FAFAFA] text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  {cam.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4">
          <LiveTimingTower
            entries={snapshot?.leaderboard ?? []}
            fastestLapCode={snapshot?.fastestLapCode ?? null}
            fastestLapMs={snapshot?.fastestLapMs ?? null}
            racerRoster={request.racerRoster}
          />
        </div>
      </div>
    </section>
  );
}
