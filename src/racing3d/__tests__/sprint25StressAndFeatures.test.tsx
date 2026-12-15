// @vitest-environment jsdom
import RAPIER from '@dimforge/rapier3d-compat';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileOrientationGuard } from '../../components/MobileOrientationGuard';
import {
  shouldShowLandscapeGuard,
  tryLockLandscapeOrientation,
} from '../../components/mobileOrientationHelpers';
import { RaceHighlightsOverlay } from '../../components/race/RaceHighlightsOverlay';
import { RacePodiumCeremonyView } from '../../components/race/RacePodiumCeremonyView';
import { resetNeuralTtsCacheForTest, type WorkerLike } from '../../audio/neuralTtsEngine';
import type { KokoroWorkerOutboundMessage } from '../../audio/kokoroTtsWorker';
import type { RaceRecord } from '../../types/tournament';
import {
  createHighlightRecorder,
  HIGHLIGHT_MAX_CLIPS,
  HIGHLIGHT_MAX_TOTAL_SEC,
  HIGHLIGHT_MIN_CLIPS,
  HIGHLIGHT_MIN_TOTAL_SEC,
} from '../highlightRecorder';
import { createLiveRaceEngine } from '../liveRaceEngine';
import { getMarbleTextureCacheStats } from '../marbleFactory';
import {
  buildPodiumStageGroup,
  createPodiumScene,
  evaluatePodiumCameraPose,
  type PodiumWinnerEntry,
} from '../podiumScene';
import { createReplayBuffer, type ReplayFrame } from '../replayBuffer';
import { getTrackForRound } from '../tracks';

function createMockWebGLRenderer() {
  const canvas = document.createElement('canvas');
  const renderFn = vi.fn();
  const dispose = vi.fn();
  const renderListsDispose = vi.fn();
  const forceContextLoss = vi.fn();

  const renderer = {
    domElement: canvas,
    autoClear: true,
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: THREE.PCFShadowMap },
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
    clear: vi.fn(),
    render: renderFn,
    renderLists: { dispose: renderListsDispose },
    dispose,
    forceContextLoss,
  } as unknown as THREE.WebGLRenderer;

  return {
    renderer,
    canvas,
    renderFn,
    dispose,
    renderListsDispose,
    forceContextLoss,
  };
}

function createNoop2dContext(): CanvasRenderingContext2D {
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    fillText: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D;
}

function createSilentWorkerFactory(): () => WorkerLike {
  return () => {
    const messageListeners = new Set<
      (event: MessageEvent<KokoroWorkerOutboundMessage> | Event) => void
    >();
    return {
      postMessage(msg) {
        if (msg.type === 'init') {
          queueMicrotask(() => {
            for (const listener of messageListeners) {
              listener({
                data: {
                  type: 'init_done',
                  requestId: msg.requestId,
                  backend: 'wasm',
                },
              } as MessageEvent<KokoroWorkerOutboundMessage>);
            }
          });
        }
      },
      addEventListener(type, listener) {
        if (type === 'message') messageListeners.add(listener);
      },
      removeEventListener(type, listener) {
        if (type === 'message') messageListeners.delete(listener);
      },
      terminate() {
        messageListeners.clear();
      },
    };
  };
}

function makeReplayFrame(simTimeSec: number): ReplayFrame {
  return {
    simTimeSec,
    startGate: { position: [0, 10, 0], quaternion: [0, 0, 0, 1] },
    emergency: { active: false, position: null, quaternion: null },
    marbles: {
      IDN: { position: [simTimeSec * 0.5, 5, 0], quaternion: [0, 0, 0, 1], visible: true, speed: 12 },
      JPN: { position: [simTimeSec * 0.5 - 0.3, 5, 0.2], quaternion: [0, 0, 0, 1], visible: true, speed: 11.9 },
      BRA: { position: [simTimeSec * 0.5 - 0.7, 5, -0.2], quaternion: [0, 0, 0, 1], visible: true, speed: 11.4 },
    },
  };
}

const SAMPLE_RACE: RaceRecord = {
  id: 'race-s25-1',
  globalRound: 1,
  stage: 'group_stage',
  groupId: 'asia-a',
  regionId: 'asia',
  stageRound: 1,
  gridSize: 3,
  participantCodes: ['IDN', 'JPN', 'BRA'],
  status: 'completed',
  result: {
    finishOrder: ['IDN', 'JPN', 'BRA'],
    dnfCodes: [],
    fastestLapCode: 'IDN',
    fastestLapMs: 14_120,
    lapsCompleted: 10,
    totalLaps: 10,
    redFlagged: false,
    trackId: getTrackForRound(1).id,
    weather: 'clear',
    qualifyingGrid: ['IDN', 'JPN', 'BRA'],
  },
  pointScale: 'full',
  pointsAwarded: { IDN: 25, JPN: 20, BRA: 16 },
  completedAt: '2026-12-15T12:00:00.000Z',
  trackId: getTrackForRound(1).id,
  weather: 'clear',
};

const SAMPLE_WINNERS: readonly PodiumWinnerEntry[] = [
  {
    rank: 1,
    countryCode: 'IDN',
    iso2: 'id',
    countryName: 'Indonesia',
    racerName: 'Raka Putra',
    flagColors: ['#DC2626', '#FFFFFF'],
    marblePattern: 'split',
    points: 25,
    finishTimeLabel: '02:04.318',
  },
  {
    rank: 2,
    countryCode: 'JPN',
    iso2: 'jp',
    countryName: 'Japan',
    racerName: 'Haruto Sato',
    flagColors: ['#FFFFFF', '#DC2626'],
    marblePattern: 'band',
    points: 20,
    finishTimeLabel: '+0.194s',
  },
  {
    rank: 3,
    countryCode: 'BRA',
    iso2: 'br',
    countryName: 'Brazil',
    racerName: 'Lucas Silva',
    flagColors: ['#16A34A', '#FACC15', '#1D4ED8'],
    marblePattern: 'tri',
    points: 16,
    finishTimeLabel: '+0.786s',
  },
];

describe('Sprint 25 — Highlights Reel, Per-Race 3D Podium, Mobile Landscape Lock & 5-Match Stress Test', () => {
  afterEach(() => {
    cleanup();
    resetNeuralTtsCacheForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('captures Top-5 battle, Yellow Flag, Red Flag, and Finish Cam clips into a 30–60s reel and clears memory on clear()', () => {
    const buffer = createReplayBuffer(900);
    for (let t = 0; t <= 42; t += 0.1) {
      buffer.push(makeReplayFrame(Number(t.toFixed(2))));
    }

    const recorder = createHighlightRecorder({
      racerRoster: { IDN: 'Raka Putra', JPN: 'Haruto Sato', BRA: 'Lucas Silva' },
    });

    expect(
      recorder.recordExternalClip({
        category: 'epic_battle',
        segmentLabel: 'BATTLE FOR THE LEAD',
        lap: 2,
        primaryCode: 'IDN',
        secondaryCode: 'JPN',
        startSimTimeSec: 2,
        endSimTimeSec: 8,
        replayBuffer: buffer,
      }),
    ).toBe(true);

    expect(
      recorder.recordExternalClip({
        category: 'yellow_flag',
        segmentLabel: 'YELLOW FLAG INCIDENT',
        lap: 4,
        primaryCode: 'BRA',
        startSimTimeSec: 12,
        endSimTimeSec: 18,
        replayBuffer: buffer,
      }),
    ).toBe(true);

    expect(
      recorder.recordExternalClip({
        category: 'epic_battle',
        segmentLabel: 'TOP 5 DUEL',
        lap: 7,
        primaryCode: 'JPN',
        secondaryCode: 'BRA',
        startSimTimeSec: 22,
        endSimTimeSec: 28,
        replayBuffer: buffer,
      }),
    ).toBe(true);

    expect(
      recorder.recordExternalClip({
        category: 'red_flag',
        segmentLabel: 'RED FLAG INCIDENT',
        lap: 8,
        primaryCode: 'BRA',
        startSimTimeSec: 30,
        endSimTimeSec: 35,
        replayBuffer: buffer,
      }),
    ).toBe(true);

    expect(
      recorder.recordExternalClip({
        category: 'finish_cam',
        segmentLabel: 'FINISH LINE',
        lap: 10,
        primaryCode: 'IDN',
        secondaryCode: 'JPN',
        startSimTimeSec: 36,
        endSimTimeSec: 42,
        replayBuffer: buffer,
      }),
    ).toBe(true);

    const compiled = recorder.compileReel();
    expect(compiled.length).toBeGreaterThanOrEqual(HIGHLIGHT_MIN_CLIPS);
    expect(compiled.length).toBeLessThanOrEqual(HIGHLIGHT_MAX_CLIPS);
    expect(compiled[compiled.length - 1]!.category).toBe('finish_cam');

    const totalSec = recorder.getTotalDurationSec();
    expect(totalSec).toBeGreaterThanOrEqual(HIGHLIGHT_MIN_TOTAL_SEC);
    expect(totalSec).toBeLessThanOrEqual(HIGHLIGHT_MAX_TOTAL_SEC);
    expect(recorder.getBackingByteLength()).toBeGreaterThan(0);

    const midSample = recorder.samplePlayback(totalSec * 0.5);
    expect(midSample).not.toBeNull();
    expect(midSample!.done).toBe(false);
    expect(midSample!.state.active).toBe(true);
    expect(Number.isFinite(midSample!.frame.marbles.IDN!.position[0])).toBe(true);

    const endSample = recorder.samplePlayback(totalSec + 0.1);
    expect(endSample?.done).toBe(true);

    recorder.clear();
    expect(recorder.hasClips()).toBe(false);
    expect(recorder.getClipCount()).toBe(0);
    expect(recorder.getBackingByteLength()).toBe(0);
  });

  it('renders RaceHighlightsOverlay with MotoGP broadcast badges, Clip counter, 4 UI states, zero Sparkles & zero manual controls', () => {
    const { container, rerender } = render(
      <RaceHighlightsOverlay
        racerRoster={{ IDN: 'Raka Putra', JPN: 'Haruto Sato' }}
        trackName="Jakarta Harbor"
        highlights={{
          active: true,
          clipIndex: 1,
          totalClips: 5,
          clipId: 'hl-2',
          category: 'epic_battle',
          segmentLabel: 'BATTLE FOR THE LEAD',
          subtitle: 'Raka Putra vs Haruto Sato separated by 0.14s',
          lap: 6,
          clipProgress01: 0.4,
          totalProgress01: 0.3,
          elapsedSec: 12.6,
          totalDurationSec: 42,
          primaryCode: 'IDN',
          secondaryCode: 'JPN',
          cameraStyle: 'battle_chase',
        }}
      />,
    );

    expect(screen.getByTestId('race-highlights-overlay')).toBeInTheDocument();
    expect(screen.getByText('RACE HIGHLIGHTS')).toBeInTheDocument();
    expect(screen.getByTestId('highlights-segment-label')).toHaveTextContent('BATTLE FOR THE LEAD');
    expect(screen.getByTestId('highlights-clip-counter')).toHaveTextContent('Clip 2 / 5');
    expect(container.querySelectorAll('svg.lucide-sparkles')).toHaveLength(0);
    expect(screen.queryAllByRole('button')).toHaveLength(0);

    rerender(<RaceHighlightsOverlay highlights={null} status="preparing" />);
    expect(screen.getByTestId('race-highlights-loading')).toBeInTheDocument();

    rerender(<RaceHighlightsOverlay highlights={null} status="empty" />);
    expect(screen.getByTestId('race-highlights-empty')).toBeInTheDocument();

    rerender(
      <RaceHighlightsOverlay highlights={null} status="error" errorMessage="Clip compile error" />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Clip compile error');
  });

  it('evaluates cinematic podium camera phases, builds rotating spotlights, and disposes RacePodiumCeremonyView cleanly', () => {
    const dollyPose = evaluatePodiumCameraPose(1.5, 'cinematic_ceremony', false);
    const sweepPose = evaluatePodiumCameraPose(5.2, 'cinematic_ceremony', false);
    const orbitPose = evaluatePodiumCameraPose(9.0, 'cinematic_ceremony', false);
    expect(dollyPose.phase).toBe('dolly_in');
    expect(sweepPose.phase).toBe('low_angle_sweep');
    expect(orbitPose.phase).toBe('orbit_showcase');
    for (const pose of [dollyPose, sweepPose, orbitPose]) {
      expect(pose.position.every(Number.isFinite)).toBe(true);
      expect(pose.lookAt.every(Number.isFinite)).toBe(true);
    }

    const noopCtx = createNoop2dContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((contextId: string) => (contextId === '2d' ? noopCtx : null)) as unknown as HTMLCanvasElement['getContext'],
    );
    const lightSpy = vi.spyOn(THREE.Light.prototype, 'dispose');

    const stage = buildPodiumStageGroup(SAMPLE_WINNERS, { enableSpotlights: true });
    expect(stage.group.getObjectByName('podium-spotlight-beam-left')).toBeDefined();
    expect(stage.group.getObjectByName('podium-spotlight-beam-right')).toBeDefined();
    stage.update(1 / 60, 2.0);
    stage.dispose();
    // 4 base lights + 2 sweeping SpotLights
    expect(lightSpy).toHaveBeenCalledTimes(6);

    const onContinue = vi.fn();
    const { rerender, unmount } = render(
      <RacePodiumCeremonyView
        race={SAMPLE_RACE}
        racerRoster={{ IDN: 'Raka Putra', JPN: 'Haruto Sato', BRA: 'Lucas Silva' }}
        finishTimings={{
          IDN: { finishTimeSec: 124.318, gapToLeaderSec: 0 },
          JPN: { finishTimeSec: 124.512, gapToLeaderSec: 0.194 },
          BRA: { finishTimeSec: 125.104, gapToLeaderSec: 0.786 },
        }}
        autoAdvanceMs={null}
        onContinue={onContinue}
      />,
    );

    expect(screen.getByTestId('race-podium-ceremony-view')).toBeInTheDocument();
    expect(screen.getByTestId('podium-lower-third')).toHaveTextContent('Raka Putra');
    expect(screen.getByTestId('podium-lower-third')).toHaveTextContent('02:04.318');
    expect(screen.getByTestId('podium-lower-third')).toHaveTextContent('+0.194s');

    fireEvent.click(screen.getByRole('button', { name: /Continue to Official Results/i }));
    expect(onContinue).toHaveBeenCalledTimes(1);

    rerender(<RacePodiumCeremonyView race={SAMPLE_RACE} isLoading onContinue={onContinue} />);
    expect(screen.getByTestId('race-podium-loading')).toBeInTheDocument();

    rerender(
      <RacePodiumCeremonyView
        race={SAMPLE_RACE}
        errorMessage="Podium stage error"
        onContinue={onContinue}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Podium stage error');

    unmount();
  });

  it('enforces Mobile Landscape Orientation Lock in portrait mobile viewports without blocking landscape or desktop', async () => {
    expect(
      shouldShowLandscapeGuard({
        innerWidth: 390,
        innerHeight: 844,
        isCoarsePointer: true,
        isMobileUserAgent: true,
      }),
    ).toBe(true);
    expect(
      shouldShowLandscapeGuard({
        innerWidth: 768,
        innerHeight: 1024,
        isCoarsePointer: true,
        isMobileUserAgent: false,
      }),
    ).toBe(true);
    expect(
      shouldShowLandscapeGuard({
        innerWidth: 844,
        innerHeight: 390,
        isCoarsePointer: true,
        isMobileUserAgent: true,
      }),
    ).toBe(false);
    expect(
      shouldShowLandscapeGuard({
        innerWidth: 768,
        innerHeight: 1024,
        isCoarsePointer: false,
        isMobileUserAgent: false,
      }),
    ).toBe(false);
    expect(
      shouldShowLandscapeGuard({
        innerWidth: 390,
        innerHeight: 844,
        isCoarsePointer: false,
        isMobileUserAgent: false,
        hasTouchPoints: false,
        hasFinePointer: true,
      }),
    ).toBe(false);
    expect(
      shouldShowLandscapeGuard({
        innerWidth: 420,
        innerHeight: 844,
        isCoarsePointer: false,
        isMobileUserAgent: false,
      }),
    ).toBe(false);
    expect(
      shouldShowLandscapeGuard({
        innerWidth: 1280,
        innerHeight: 800,
        isCoarsePointer: false,
        isMobileUserAgent: false,
      }),
    ).toBe(false);

    // Safe lock failure handling when ScreenOrientation.lock rejects on a coarse-pointer mobile browser
    const origWidth = window.innerWidth;
    const origHeight = window.innerHeight;
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(pointer: coarse)' || query === '(orientation: portrait)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    Object.defineProperty(window.screen, 'orientation', {
      value: { lock: vi.fn(async () => Promise.reject(new Error('Not supported'))) },
      configurable: true,
    });
    await expect(tryLockLandscapeOrientation()).resolves.toBe(false);

    render(<MobileOrientationGuard />);
    expect(screen.getByTestId('mobile-landscape-guard')).toBeInTheDocument();
    expect(
      screen.getByText(/Rotate your device to landscape to watch Marble GP/i),
    ).toBeInTheDocument();

    act(() => {
      Object.defineProperty(window, 'innerWidth', { value: 844, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 390, configurable: true });
      window.dispatchEvent(new Event('orientationchange'));
    });
    expect(screen.queryByTestId('mobile-landscape-guard')).not.toBeInTheDocument();

    window.matchMedia = origMatchMedia;
    Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: origHeight, configurable: true });
  });

  it('survives 5 consecutive LiveRaceEngine + HighlightRecorder + Per-Race 3D Podium cycles with 0 WebGL/RAF/RAM leaks', async () => {
    const noopCtx = createNoop2dContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((contextId: string) => (contextId === '2d' ? noopCtx : null)) as unknown as HTMLCanvasElement['getContext'],
    );

    const worldFreeSpy = vi.spyOn(RAPIER.World.prototype, 'free');
    let nowMs = 5000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

    let nextRafId = 0;
    const activeRafs = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = ++nextRafId;
      activeRafs.set(id, cb);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      activeRafs.delete(id);
    });

    const raceContainer = document.createElement('div');
    Object.defineProperty(raceContainer, 'clientWidth', { value: 960 });
    Object.defineProperty(raceContainer, 'clientHeight', { value: 540 });
    const podiumContainer = document.createElement('div');
    Object.defineProperty(podiumContainer, 'clientWidth', { value: 720 });
    Object.defineProperty(podiumContainer, 'clientHeight', { value: 360 });
    document.body.append(raceContainer, podiumContainer);

    const track = getTrackForRound(1);
    const participants = ['IDN', 'JPN', 'BRA', 'GER', 'FRA', 'USA'] as const;
    const workerFactory = createSilentWorkerFactory();

    try {
      for (let cycle = 1; cycle <= 5; cycle += 1) {
        const raceGl = createMockWebGLRenderer();
        const prevWorldFree = worldFreeSpy.mock.calls.length;

        const engine = await createLiveRaceEngine({
          container: raceContainer,
          blueprint: track,
          participantCodes: participants,
          gridSize: participants.length,
          totalLaps: 2,
          skipTrackIntro: true,
          seed: `s25-stress-${cycle}`,
          rendererFactory: () => raceGl.renderer,
          neuralTtsOptions: { workerFactory },
        });

        for (let f = 0; f < 6; f += 1) {
          const entry = Array.from(activeRafs.entries())[0];
          if (!entry) break;
          activeRafs.delete(entry[0]);
          nowMs += 16;
          entry[1](nowMs);
        }

        engine.dispose();
        expect(engine.getHighlightRecorderBackingBytes?.() ?? 0).toBe(0);
        expect(raceGl.renderListsDispose).toHaveBeenCalledTimes(1);
        expect(raceGl.dispose).toHaveBeenCalledTimes(1);
        expect(raceGl.forceContextLoss).toHaveBeenCalledTimes(1);
        expect(worldFreeSpy.mock.calls.length).toBeGreaterThan(prevWorldFree);
        expect(raceContainer.contains(raceGl.canvas)).toBe(false);
        expect(activeRafs.size).toBe(0);

        const podiumGl = createMockWebGLRenderer();
        const podium = createPodiumScene({
          container: podiumContainer,
          winners: SAMPLE_WINNERS,
          cameraMode: 'cinematic_ceremony',
          enableSpotlights: true,
          rendererFactory: () => podiumGl.renderer,
        });
        expect(podium).not.toBeNull();
        expect(podiumContainer.contains(podiumGl.canvas)).toBe(true);
        expect(activeRafs.size).toBe(1);

        for (let f = 0; f < 8; f += 1) {
          const entry = Array.from(activeRafs.entries())[0];
          if (!entry) break;
          activeRafs.delete(entry[0]);
          nowMs += 32;
          entry[1](nowMs);
        }

        podium!.dispose();
        expect(podium!.isDisposed()).toBe(true);
        expect(podiumGl.renderListsDispose).toHaveBeenCalledTimes(1);
        expect(podiumGl.dispose).toHaveBeenCalledTimes(1);
        expect(podiumGl.forceContextLoss).toHaveBeenCalledTimes(1);
        expect(podiumContainer.contains(podiumGl.canvas)).toBe(false);
        expect(activeRafs.size).toBe(0);
        expect(getMarbleTextureCacheStats().activeTextures).toBe(0);
      }
    } finally {
      raceContainer.remove();
      podiumContainer.remove();
    }
  });
});
