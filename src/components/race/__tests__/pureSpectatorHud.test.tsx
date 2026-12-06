import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMENTATOR_PERSONAS } from '../../../audio/commentatorEngine';
import type { RaceExecutionRequest } from '../../../engine/raceAdapter';
import type { LiveHudSnapshot, LiveRaceEngineOptions } from '../../../racing3d/liveRaceEngine';
import { getTrackForRound } from '../../../racing3d/tracks';
import LiveRacePage from '../../../pages/LiveRacePage';
import { LogoLoadingScreen } from '../../brand/LogoLoadingScreen';
import { BroadcastHud } from '../BroadcastHud';
import { LiveSubtitleBar } from '../LiveSubtitleBar';

const createLiveRaceEngineMock = vi.hoisted(() => vi.fn());

vi.mock('../../../racing3d/liveRaceEngine', () => ({
  createLiveRaceEngine: createLiveRaceEngineMock,
}));

function makeHudSnapshot(overrides: Partial<LiveHudSnapshot> = {}): LiveHudSnapshot {
  return {
    telemetry: {
      phase: 'RACING_10_LAPS',
      flagStatus: 'GREEN',
      raceClockSec: 22.4,
      phaseClockSec: 22.4,
      countdownSec: 0,
      totalLaps: 10,
      leaderCompletedLaps: 2,
      loopLengthM: 180,
      weatherState: {
        weather: 'rain',
        trackFriction: 0.04,
        windAccelX: 0,
        windAccelZ: 0,
        gustIntensity: 0.2,
        stormSeverity: 0.3,
        extremeStormDurationSec: 0,
        shouldTriggerRedFlag: false,
      },
      conveyorStopped: false,
      startGateOpen: true,
      qualifyingGrid: ['IDN', 'JPN', 'BRA'],
      leaderboard: [
        {
          code: 'IDN',
          position: 1,
          lap: 3,
          completedLaps: 2,
          checkpointIndex: 1,
          progressM: 420,
          totalLapProgress: 2.33,
          gapToLeaderSec: 0,
          lapsDown: 0,
          bestLapMs: 14120,
          lastLapMs: 14120,
          status: 'racing',
          isStuck: false,
          dnfReason: null,
          dnfLap: null,
        },
        {
          code: 'JPN',
          position: 2,
          lap: 3,
          completedLaps: 2,
          checkpointIndex: 1,
          progressM: 416,
          totalLapProgress: 2.31,
          gapToLeaderSec: 0.24,
          lapsDown: 0,
          bestLapMs: 14250,
          lastLapMs: 14250,
          status: 'racing',
          isStuck: false,
          dnfReason: null,
          dnfLap: null,
        },
      ],
      fastestLapCode: 'IDN',
      fastestLapMs: 14120,
      emergencyMarble: {
        active: false,
        targetCode: null,
        position: null,
        quaternion: null,
        respawnCount: 0,
      },
      redFlagReason: null,
      activeStuckCodes: [],
      result: null,
      calculatedPoints: null,
    },
    cameraFocus: {
      activePov: 'racer_3rd_person',
      broadcastBadge: 'ONBOARD',
      directorReason: 'tight_duel_onboard',
      isReplayActive: false,
      replayProgress: 0,
      pipVisible: false,
      pipCorner: 'bottom-right',
      focusedRacerCode: 'JPN',
      visibleRacerCodes: ['JPN', 'IDN'],
      closestVisibleBattle: { aheadCode: 'IDN', behindCode: 'JPN', gapSec: 0.24 },
      activeSector: {
        checkpointIndex: 1,
        slopeZone: 'hairpin',
        inConveyorZone: false,
        mountRole: null,
      },
      activeIncident: null,
    },
    pipRect: { left: 0, top: 0, width: 0, height: 0, visible: false },
    banner: null,
    commentary: {
      currentLine: {
        id: 'comm-1',
        text: 'Riding onboard behind Haruto Sato (JPN), closing fast into the hairpin!',
        priority: 3,
        kind: 'camera_racer_focus',
        pov: 'racer_3rd_person',
        focusedRacerCode: 'JPN',
        speaker: 'elena',
        speakerName: 'Elena Vance',
        speakerRole: 'Trackside Analyst',
        emotion: 'analytical',
        speechSpeed: 1.0,
        createdAtMs: 1000,
      },
      activeSpeaker: COMMENTATOR_PERSONAS.elena,
      isSpeaking: true,
      ttsEnabled: true,
      queueDepth: 0,
      voiceFallbackReason: null,
      ttsBackend: 'wasm',
    },
    audio: {
      supported: true,
      unlocked: true,
      muted: false,
      volumes: { master: 1, commentator: 1, crowd: 0.65, marbleSfx: 0.15 },
    },
    ...overrides,
  };
}

describe('Sprint 11 — Pure Spectator HUD, POV Badge, Commentator Identity & Loading Progress', () => {
  afterEach(() => {
    cleanup();
  });

  it('removes Pause, 1x, 2x, Skip, and manual POV buttons while displaying read-only POV badge & commentator identity', () => {
    const viewportRef = createRef<HTMLDivElement | null>();
    render(
      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus="ready"
        engineError={null}
        hud={makeHudSnapshot()}
        racerRoster={{ IDN: 'Raka Putra', JPN: 'Haruto Sato' }}
        onOpenSettings={vi.fn()}
        onExitArena={vi.fn()}
      />,
    );

    // Pure Spectator: zero playback/camera controls
    expect(screen.queryByRole('button', { name: /Pause/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Resume/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^1x$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^2x$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Follow Leader/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Skip/i })).not.toBeInTheDocument();

    // Read-only POV badge & Commentator Identity Badge
    const povBadge = screen.getByTestId('active-pov-badge');
    expect(povBadge).toHaveTextContent('ONBOARD');
    expect(povBadge).toHaveTextContent('JPN');

    const identityBadge = screen.getByTestId('commentator-identity-badge');
    expect(identityBadge).toHaveTextContent('Elena Vance');
    expect(identityBadge).toHaveTextContent('Trackside Analyst');
    expect(screen.getByText('Kokoro WASM')).toBeInTheDocument();

    // Centralized Settings button replaces scattered audio/mixer controls in HUD
    expect(screen.getByTestId('hud-settings-button')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mute Race Audio/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open Audio Mixer/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/GREEN FLAG/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Conveyor Active/i)).not.toBeInTheDocument();
  });

  it('renders Alex Mercer identity badge in LiveSubtitleBar and determinate progress in LogoLoadingScreen', () => {
    render(
      <div>
        <LiveSubtitleBar
          activePov="drone"
          muted={false}
          commentary={{
            currentLine: {
              id: 'comm-2',
              text: 'Lights out and away we go!',
              priority: 1,
              kind: 'lights_out',
              pov: 'drone',
              focusedRacerCode: null,
              speaker: 'alex',
              speakerName: 'Alex Mercer',
              speakerRole: 'Lead Commentator',
              emotion: 'explosive',
              speechSpeed: 1.18,
              createdAtMs: 1000,
            },
            activeSpeaker: COMMENTATOR_PERSONAS.alex,
            isSpeaking: true,
            ttsEnabled: true,
            queueDepth: 0,
            voiceFallbackReason: null,
            ttsBackend: 'webgpu',
          }}
        />
        <LogoLoadingScreen
          variant="overlay"
          status="Loading Neural Voice..."
          detail="Loading Kokoro-82M (WASM Q8)..."
          progressPercent={67}
        />
      </div>,
    );

    const badge = screen.getByTestId('commentator-identity-badge');
    expect(badge).toHaveTextContent('Alex Mercer');
    expect(badge).toHaveTextContent('Lead Commentator');
    expect(screen.getByText('Kokoro WEBGPU')).toBeInTheDocument();
    expect(screen.getByTestId('loading-progress-percent')).toHaveTextContent('67%');
    expect(screen.getByTestId('loading-progress-fill')).toHaveStyle({ width: '67%' });
  });

  it('renders LiveRacePage in Pure Spectator Mode with zero Pause, 1x, 2x, Skip, or manual Camera Switcher buttons', async () => {
    const hudSnapshot = makeHudSnapshot();
    const mockEngine = {
      unlockAudio: vi.fn(),
      setMuted: vi.fn(),
      setAudioVolumes: vi.fn(),
      resetAudioVolumes: vi.fn(),
      setTtsEnabled: vi.fn(),
      waitForCurrentSpeechToFinish: vi.fn(async () => {}),
      getMasterAudioStream: vi.fn(() => null),
      resize: vi.fn(),
      getSnapshot: vi.fn(() => hudSnapshot.telemetry),
      dispose: vi.fn(),
    };

    createLiveRaceEngineMock.mockImplementationOnce(async (opts: LiveRaceEngineOptions) => {
      opts.onLoadingProgress?.({
        status: 'ready',
        backend: 'wasm',
        progressPercent: 100,
        message: 'Kokoro-82M Neural Voice active (WASM)',
      });
      opts.onHudUpdate?.(hudSnapshot);
      return mockEngine;
    });

    const track = getTrackForRound(1);
    const request: RaceExecutionRequest = {
      seasonId: 'season-s11-spectator',
      race: {
        id: 'race-r1',
        globalRound: 1,
        stage: 'group_stage',
        groupId: 'africa-a',
        regionId: 'africa',
        stageRound: 1,
        gridSize: 2,
        participantCodes: ['IDN', 'JPN'],
        trackId: track.id,
        weather: 'rain',
        qualifyingGrid: ['IDN', 'JPN'],
      },
      totalLaps: 10,
      weather: 'rain',
      racerRoster: { IDN: 'Raka Putra', JPN: 'Haruto Sato' },
    };

    render(
      <LiveRacePage
        slotId="slot_1"
        request={request}
        isSaving={false}
        onSubmitResult={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const povBadge = await screen.findByTestId('active-pov-badge');
    expect(povBadge).toHaveTextContent('ONBOARD');
    expect(screen.getByTestId('commentator-identity-badge')).toHaveTextContent('Elena Vance');

    // Assert zero forbidden manual controls anywhere in LiveRacePage
    expect(screen.queryByRole('button', { name: /Pause/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Resume/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^1x$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^2x$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Skip/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Follow Leader/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /3rd-Person/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Trackside/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Drone/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Spectator/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Incident Replay/i })).not.toBeInTheDocument();

    // Pure spectator controls are present (audio controls centralized inside SettingsModal)
    expect(screen.getByRole('button', { name: /Exit Arena/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Audio Settings/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mute Race Audio/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Disable Commentator Voice/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open Audio Mixer/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/GREEN FLAG/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Conveyor Active/i)).not.toBeInTheDocument();

    // Keyboard shortcut audit: Space / p / 1 / 2 / Escape do NOT pause, speed up, or switch cameras
    const arenaSection = screen.getByRole('region', { name: 'Live 3D Race Arena' });
    fireEvent.keyDown(arenaSection, { key: ' ', code: 'Space' });
    fireEvent.keyDown(arenaSection, { key: 'p', code: 'KeyP' });
    fireEvent.keyDown(arenaSection, { key: '1', code: 'Digit1' });
    fireEvent.keyDown(arenaSection, { key: '2', code: 'Digit2' });
    fireEvent.keyDown(arenaSection, { key: 'Escape', code: 'Escape' });

    expect(mockEngine.unlockAudio).toHaveBeenCalled();
    expect(screen.getByTestId('active-pov-badge')).toHaveTextContent('ONBOARD');
    expect(screen.queryByRole('button', { name: /Resume/i })).not.toBeInTheDocument();

    // Fullscreen Live Race audit
    expect(arenaSection).toHaveClass('fixed', 'inset-0', 'w-screen', 'h-screen', 'overflow-hidden');
  });

  it('renders Live Qualifying Leaderboard overlay with Provisional Pole & active solo runner during QUALIFYING_SPRINT', () => {
    const viewportRef = createRef<HTMLDivElement | null>();
    const qualHud = makeHudSnapshot({
      telemetry: {
        ...makeHudSnapshot().telemetry,
        phase: 'QUALIFYING_SPRINT',
        qualifyingState: {
          mode: 'solo',
          currentRunnerCode: 'JPN',
          currentRunnerIndex: 1,
          totalRunners: 3,
          completedCount: 1,
          currentRunElapsedMs: 4321,
          provisionalPoleCode: 'IDN',
          provisionalPoleMs: 13845,
          entries: [
            { code: 'IDN', rank: 1, status: 'finished', qualifyingTimeMs: 13845, gapToPoleMs: 0 },
            { code: 'JPN', rank: null, status: 'running', qualifyingTimeMs: null, gapToPoleMs: null },
            { code: 'BRA', rank: null, status: 'pending', qualifyingTimeMs: null, gapToPoleMs: null },
          ],
        },
      },
      cameraFocus: {
        ...makeHudSnapshot().cameraFocus,
        activePov: 'follow_leader',
        broadcastBadge: 'FOLLOW CAM',
        focusedRacerCode: 'JPN',
      },
    });

    render(
      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus="ready"
        engineError={null}
        hud={qualHud}
        racerRoster={{ IDN: 'Raka Putra', JPN: 'Haruto Sato', BRA: 'Lucas Silva' }}
        onOpenSettings={vi.fn()}
        onExitArena={vi.fn()}
      />,
    );

    const qualOverlay = screen.getByTestId('qualifying-leaderboard-overlay');
    expect(qualOverlay).toBeInTheDocument();
    expect(qualOverlay).toHaveTextContent('Solo Qualifying');
    expect(qualOverlay).toHaveTextContent('Pole: Raka Putra');
    expect(qualOverlay).toHaveTextContent('13.845s');
    expect(qualOverlay).toHaveTextContent('Haruto Sato');
  });
});
