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
import { LogoLoadingScreen } from './brand/LogoLoadingScreen';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A0C10]/85 p-3 backdrop-blur-sm sm:p-6"
    >
      <div className="mgp-broadcast-bar flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#2C3342] bg-[#11141B] shadow-2xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242A36] bg-[#0D1016] px-5 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-0.5 text-xs font-extrabold text-white">
                <span className="tabular-nums">Round {activeTrack.globalRound}/70</span>
              </span>
              <h2 className="text-base font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-lg">
                {activeTrack.name}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#9BA5B7]">
              {activeTrack.hostLocation} • {themeLabel} • Difficulty {activeTrack.difficulty}/5
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close 3D Track Sandbox"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2C3342] bg-[#171B24] text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="grid grid-cols-1 gap-3 border-b border-[#242A36] bg-[#11141B] px-5 py-3 md:grid-cols-12">
          <div className="md:col-span-3">
            <label htmlFor="sandbox-stage-filter" className="block text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7]">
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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] px-3 text-xs font-medium text-[#F4F6FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              {STAGE_FILTERS.map((sf) => (
                <option key={sf.id} value={sf.id}>
                  {sf.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5">
            <label htmlFor="sandbox-track-select" className="block text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7]">
              Circuit Blueprint
            </label>
            <div className="mt-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStepTrack(-1)}
                aria-label="Previous circuit"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#2C3342] bg-[#0D1016] text-[#F4F6FA] hover:bg-[#171B24] active:scale-[0.98]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <select
                id="sandbox-track-select"
                value={activeTrack.id}
                onChange={(e) => setSelectedTrackId(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] px-3 text-xs font-medium text-[#F4F6FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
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
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#2C3342] bg-[#0D1016] text-[#F4F6FA] hover:bg-[#171B24] active:scale-[0.98]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="sandbox-country-select" className="block text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7]">
              Test Marble Livery
            </label>
            <select
              id="sandbox-country-select"
              value={activeCountry.code}
              onChange={(e) => setSelectedCountryCode(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] px-3 text-xs font-medium text-[#F4F6FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name} ({c.marblePattern})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="relative h-[420px] w-full bg-[#0A0C10] sm:h-[480px]">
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
            <LogoLoadingScreen
              variant="overlay"
              status="Initializing 3D Track Sandbox..."
              detail="Loading Three.js stadium & Rapier3D WASM circuit physics"
            />
          )}

          {engineStatus === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0A0C10] p-6 text-center">
              <p className="text-sm font-semibold text-[#FF7B76]">3D Renderer Unavailable</p>
              <p className="max-w-md text-xs text-[#9BA5B7]">
                {engineError ?? 'WebGL context could not be initialized in this environment.'}
              </p>
            </div>
          )}

          {telemetry && engineStatus === 'ready' && (
            <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-2">
              <div className="rounded-xl border border-[#2C3342] bg-[#0A0C10]/90 px-3 py-1.5 text-xs text-[#F4F6FA]">
                <span className="text-[#9BA5B7]">Lap </span>
                <span className="tabular-nums font-bold">{telemetry.lap}</span>
                <span className="mx-2 text-[#343D4E]">•</span>
                <span className="text-[#9BA5B7]">Sector </span>
                <span className="tabular-nums font-bold">
                  {telemetry.checkpointIndex}/{telemetry.checkpointCount}
                </span>
              </div>
              <div className="rounded-xl border border-[#2C3342] bg-[#0A0C10]/90 px-3 py-1.5 text-xs text-[#F4F6FA]">
                <span className="tabular-nums font-bold">{telemetry.speedMs.toFixed(1)} m/s</span>
                <span className="mx-2 text-[#343D4E]">•</span>
                <span className="tabular-nums text-[#9BA5B7]">Y {telemetry.elevationM.toFixed(1)} m</span>
                {telemetry.onConveyor && (
                  <span className="ml-2 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-[#0A0C10]">
                    CONVEYOR LIFT
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#242A36] bg-[#0D1016] px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#E10600] px-4 text-xs font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98]"
            >
              {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{paused ? 'Resume' : 'Pause'}</span>
            </button>

            <button
              type="button"
              onClick={() => engineRef.current?.respawnMarble()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2C3342] bg-[#171B24] px-3.5 text-xs font-semibold text-[#F4F6FA] hover:bg-[#1E2430] active:scale-[0.98]"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
              <span>Respawn</span>
            </button>

            <button
              type="button"
              onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2C3342] bg-[#171B24] px-3.5 text-xs font-semibold text-[#F4F6FA] hover:bg-[#1E2430] active:scale-[0.98]"
            >
              <FastForward className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
              <span className="tabular-nums">{speedMultiplier}x Speed</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Camera className="mr-1 h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
            {CAMERA_MODES.map((mode) => {
              const active = cameraMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setCameraMode(mode.id)}
                  className={
                    active
                      ? 'min-h-[44px] rounded-xl bg-[#E10600] px-3 text-xs font-bold text-white'
                      : 'min-h-[44px] rounded-xl border border-[#2C3342] bg-[#171B24] px-3 text-xs font-semibold text-[#F4F6FA] hover:bg-[#1E2430]'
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
