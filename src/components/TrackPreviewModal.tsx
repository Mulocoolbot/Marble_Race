import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { COUNTRIES } from '../data/countries';
import {
  createTrackPreviewEngine,
  type PreviewCameraMode,
  type PreviewTelemetry,
  type TrackPreviewEngine,
} from '../racing3d/previewEngine';
import { STADIUM_THEMES } from '../racing3d/stadiumThemes';
import { ALL_TRACKS } from '../racing3d/tracks';
import type { ActiveStageId } from '../types/tournament';

export interface TrackPreviewModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

const STAGE_FILTERS: ReadonlyArray<{ readonly id: 'all' | ActiveStageId; readonly label: string }> = [
  { id: 'all', label: 'All 70 Circuits' },
  { id: 'group_stage', label: 'Group Stage (1–33)' },
  { id: 'regional_finals', label: 'Regional Finals (34–53)' },
  { id: 'playoff', label: 'Play-off (54–58)' },
  { id: 'world_championship', label: 'World Championship (59–70)' },
];

const CAMERA_MODES: ReadonlyArray<{ readonly id: PreviewCameraMode; readonly label: string }> = [
  { id: 'chase', label: 'Chase' },
  { id: 'tv_overview', label: 'TV Overview' },
  { id: 'conveyor', label: 'Conveyor' },
  { id: 'orbit', label: 'Orbit' },
];

export default function TrackPreviewModal({ isOpen, onClose }: TrackPreviewModalProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TrackPreviewEngine | null>(null);
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);

  const [stageFilter, setStageFilter] = useState<'all' | ActiveStageId>('all');
  const [selectedTrackId, setSelectedTrackId] = useState<string>(ALL_TRACKS[0]!.id);
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>('IDN');
  const [cameraMode, setCameraMode] = useState<PreviewCameraMode>('chase');
  const [paused, setPaused] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2>(1);
  const [engineStatus, setEngineStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [engineError, setEngineError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<PreviewTelemetry | null>(null);

  const filteredTracks = useMemo(() => {
    if (stageFilter === 'all') {
      return ALL_TRACKS;
    }
    return ALL_TRACKS.filter((t) => t.stage === stageFilter);
  }, [stageFilter]);

  const activeTrack = useMemo(
    () => ALL_TRACKS.find((t) => t.id === selectedTrackId) ?? ALL_TRACKS[0]!,
    [selectedTrackId],
  );

  const activeCountry = useMemo(
    () => COUNTRIES.find((c) => c.code === selectedCountryCode) ?? COUNTRIES[0]!,
    [selectedCountryCode],
  );
  const activeCountryRef = useRef(activeCountry);
  const activeTrackRef = useRef(activeTrack);
  const cameraModeRef = useRef(cameraMode);
  const pausedRef = useRef(paused);
  const speedMultiplierRef = useRef(speedMultiplier);

  useEffect(() => {
    activeCountryRef.current = activeCountry;
  }, [activeCountry]);

  useEffect(() => {
    activeTrackRef.current = activeTrack;
  }, [activeTrack]);

  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    speedMultiplierRef.current = speedMultiplier;
  }, [speedMultiplier]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const container = viewportRef.current;
    if (!container) return;

    const controller = new AbortController();
    setEngineStatus('loading');
    setEngineError(null);

    void createTrackPreviewEngine({
      container,
      initialTrack: activeTrackRef.current,
      initialCountry: activeCountryRef.current,
      signal: controller.signal,
      onTelemetry: (next) => {
        if (!controller.signal.aborted) {
          setTelemetry(next);
        }
      },
      onError: (msg) => {
        if (!controller.signal.aborted) {
          setEngineStatus('error');
          setEngineError(msg);
        }
      },
    })
      .then((engine) => {
        if (controller.signal.aborted) {
          engine.dispose();
          return;
        }
        engineRef.current = engine;
        if (activeTrackRef.current.id !== activeTrack.id) {
          engine.loadTrack(activeTrackRef.current, activeCountryRef.current);
        }
        engine.setCameraMode(cameraModeRef.current);
        engine.setPaused(pausedRef.current);
        engine.setSpeedMultiplier(speedMultiplierRef.current);
        setEngineStatus('ready');
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setEngineStatus('error');
          setEngineError(err instanceof Error ? err.message : 'Unable to start 3D preview.');
        }
      });

    const handleResize = () => {
      if (viewportRef.current && engineRef.current) {
        engineRef.current.resize(
          viewportRef.current.clientWidth,
          viewportRef.current.clientHeight,
        );
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      controller.abort();
      window.removeEventListener('resize', handleResize);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
    // Initialize engine once per modal open; track/country changes update imperatively below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    engineRef.current?.loadTrack(activeTrack, activeCountryRef.current);
  }, [activeTrack]);

  useEffect(() => {
    engineRef.current?.setCountry(activeCountry);
  }, [activeCountry]);

  useEffect(() => {
    engineRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    engineRef.current?.setSpeedMultiplier(speedMultiplier);
  }, [speedMultiplier]);

  useEffect(() => {
    engineRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  if (!isOpen) {
    return null;
  }

  const currentIdx = filteredTracks.findIndex((t) => t.id === activeTrack.id);
  const handleStepTrack = (delta: -1 | 1) => {
    if (filteredTracks.length === 0) return;
    const base = currentIdx === -1 ? 0 : currentIdx;
    const nextIdx = (base + delta + filteredTracks.length) % filteredTracks.length;
    setSelectedTrackId(filteredTracks[nextIdx]!.id);
  };

  const themeLabel = STADIUM_THEMES[activeTrack.stadiumTheme].label;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="3D Track & Conveyor Sandbox"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/70 p-3 sm:p-6"
    >
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 px-5 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums rounded-lg bg-red-50 px-2 py-0.5 text-xs font-bold text-red-700">
                Round {activeTrack.globalRound}/70
              </span>
              <h2 className="text-base font-bold tracking-tight text-zinc-900 sm:text-lg">
                {activeTrack.name}
              </h2>
            </div>
            <p className="text-xs text-zinc-600">
              {activeTrack.hostLocation} • {themeLabel} • Difficulty {activeTrack.difficulty}/5
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close 3D Track Sandbox"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-zinc-200/80 bg-[#FAFAFA] text-zinc-700 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="grid grid-cols-1 gap-3 border-b border-zinc-200/80 bg-[#FAFAFA] px-5 py-3 md:grid-cols-12">
          <div className="md:col-span-3">
            <label htmlFor="sandbox-stage-filter" className="block text-[11px] font-semibold text-zinc-600">
              Season Stage
            </label>
            <select
              id="sandbox-stage-filter"
              value={stageFilter}
              onChange={(e) => {
                const nextStage = e.target.value as 'all' | ActiveStageId;
                setStageFilter(nextStage);
                const list =
                  nextStage === 'all'
                    ? ALL_TRACKS
                    : ALL_TRACKS.filter((t) => t.stage === nextStage);
                if (list[0]) {
                  setSelectedTrackId(list[0].id);
                }
              }}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              {STAGE_FILTERS.map((sf) => (
                <option key={sf.id} value={sf.id}>
                  {sf.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5">
            <label htmlFor="sandbox-track-select" className="block text-[11px] font-semibold text-zinc-600">
              Circuit Blueprint
            </label>
            <div className="mt-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStepTrack(-1)}
                aria-label="Previous circuit"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 active:scale-[0.98]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <select
                id="sandbox-track-select"
                value={activeTrack.id}
                onChange={(e) => setSelectedTrackId(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                {filteredTracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    #{t.globalRound} — {t.name} ({t.hostLocation})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleStepTrack(1)}
                aria-label="Next circuit"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 active:scale-[0.98]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="sandbox-country-select" className="block text-[11px] font-semibold text-zinc-600">
              Test Marble Livery
            </label>
            <select
              id="sandbox-country-select"
              value={activeCountry.code}
              onChange={(e) => setSelectedCountryCode(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name} ({c.marblePattern})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="relative h-[420px] w-full bg-[#09090B] sm:h-[480px]">
          <div
            ref={viewportRef}
            onPointerDown={(e) => {
              dragOriginRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => {
              if (!dragOriginRef.current || cameraMode !== 'orbit') return;
              const dx = e.clientX - dragOriginRef.current.x;
              const dy = e.clientY - dragOriginRef.current.y;
              dragOriginRef.current = { x: e.clientX, y: e.clientY };
              engineRef.current?.orbitDrag(dx, dy);
            }}
            onPointerUp={() => {
              dragOriginRef.current = null;
            }}
            onPointerLeave={() => {
              dragOriginRef.current = null;
            }}
            onWheel={(e) => {
              if (cameraMode === 'orbit') {
                engineRef.current?.orbitZoom(e.deltaY);
              }
            }}
            className="h-full w-full cursor-grab active:cursor-grabbing"
          />

          {engineStatus === 'loading' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#09090B]/90 text-zinc-200">
              <div className="h-8 w-52 animate-pulse rounded-lg bg-zinc-800" />
              <p className="text-xs text-zinc-400">Initializing Rapier3D physics & Three.js stadium...</p>
            </div>
          )}

          {engineStatus === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#09090B] p-6 text-center">
              <p className="text-sm font-semibold text-red-400">3D Renderer Unavailable</p>
              <p className="max-w-md text-xs text-zinc-400">
                {engineError ?? 'WebGL context could not be initialized in this environment.'}
              </p>
            </div>
          )}

          {telemetry && engineStatus === 'ready' && (
            <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-2">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/85 px-3 py-1.5 text-xs text-zinc-100">
                <span className="text-zinc-400">Lap </span>
                <span className="tabular-nums font-bold">{telemetry.lap}</span>
                <span className="mx-2 text-zinc-600">•</span>
                <span className="text-zinc-400">Sector </span>
                <span className="tabular-nums font-bold">
                  {telemetry.checkpointIndex}/{telemetry.checkpointCount}
                </span>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/85 px-3 py-1.5 text-xs text-zinc-100">
                <span className="tabular-nums font-bold">{telemetry.speedMs.toFixed(1)} m/s</span>
                <span className="mx-2 text-zinc-600">•</span>
                <span className="tabular-nums text-zinc-300">Y {telemetry.elevationM.toFixed(1)} m</span>
                {telemetry.onConveyor && (
                  <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                    CONVEYOR LIFT
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 bg-white px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98]"
            >
              {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{paused ? 'Resume' : 'Pause'}</span>
            </button>

            <button
              type="button"
              onClick={() => engineRef.current?.respawnMarble()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200 bg-[#FAFAFA] px-3.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 active:scale-[0.98]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Respawn</span>
            </button>

            <button
              type="button"
              onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200 bg-[#FAFAFA] px-3.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 active:scale-[0.98]"
            >
              <FastForward className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              <span className="tabular-nums">{speedMultiplier}x Speed</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Camera className="mr-1 h-4 w-4 text-zinc-400" aria-hidden="true" />
            {CAMERA_MODES.map((mode) => {
              const active = cameraMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setCameraMode(mode.id)}
                  className={
                    active
                      ? 'min-h-[44px] rounded-xl bg-zinc-900 px-3 text-xs font-semibold text-white'
                      : 'min-h-[44px] rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-100'
                  }
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </footer>
      </div>
    </div>
  );
}
