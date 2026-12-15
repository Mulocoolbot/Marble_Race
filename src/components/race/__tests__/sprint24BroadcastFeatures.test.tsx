import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RaceExecutionRequest } from '../../../engine/raceAdapter';
import LiveRacePage from '../../../pages/LiveRacePage';
import type { LiveHudSnapshot, LiveRaceEngineOptions } from '../../../racing3d/liveRaceEngine';
import {
  computePhotoFinishSnapshot,
  type QualifyingEntrySnapshot,
} from '../../../racing3d/raceController';
import { getTrackForRound } from '../../../racing3d/tracks';
import { BroadcastHud } from '../BroadcastHud';
import { PhotoFinishVarOverlay } from '../PhotoFinishVarOverlay';
import { StartingGridLineupView } from '../StartingGridLineupView';

const createLiveRaceEngineMock = vi.hoisted(() => vi.fn());

vi.mock('../../../racing3d/liveRaceEngine', () => ({
  createLiveRaceEngine: createLiveRaceEngineMock,
}));

function makeQualEntries(): readonly QualifyingEntrySnapshot[] {
  return [
    { code: 'IDN', rank: 1, status: 'finished', qualifyingTimeMs: 13420, gapToPoleMs: 0 },
    { code: 'JPN', rank: 2, status: 'finished', qualifyingTimeMs: 13562, gapToPoleMs: 142 },
    { code: 'BRA', rank: 3, status: 'finished', qualifyingTimeMs: 13890, gapToPoleMs: 470 },
    { code: 'GER', rank: null, status: 'dnf', qualifyingTimeMs: null, gapToPoleMs: null },
  ];
}

describe('Sprint 24 — Qualifying PiP, Starting Grid Line-Up, Cool-Down Buffer & Photo-Finish VAR', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('triggers Photo-Finish VAR strictly when P1-P2 finish gap is < 0.050s', () => {
    const tight = computePhotoFinishSnapshot(
      { code: 'IDN', status: 'finished', finishTimeSec: 120.412 },
      { code: 'JPN', status: 'finished', finishTimeSec: 120.420 },
    );
    expect(tight).not.toBeNull();
    expect(tight!.triggered).toBe(true);
    expect(tight!.gapMs).toBe(8);
    expect(tight!.formattedGap).toBe('+0.008s');

    const boundaryTriggered = computePhotoFinishSnapshot(
      { code: 'IDN', status: 'finished', finishTimeSec: 120.0 },
      { code: 'JPN', status: 'finished', finishTimeSec: 120.049 },
    );
    expect(boundaryTriggered?.triggered).toBe(true);

    const boundaryNotTriggered = computePhotoFinishSnapshot(
      { code: 'IDN', status: 'finished', finishTimeSec: 120.0 },
      { code: 'JPN', status: 'finished', finishTimeSec: 120.05 },
    );
    expect(boundaryNotTriggered).toBeNull();

    const dnfRunnerUp = computePhotoFinishSnapshot(
      { code: 'IDN', status: 'finished', finishTimeSec: 120.0 },
      { code: 'JPN', status: 'dnf', finishTimeSec: null },
    );
    expect(dnfRunnerUp).toBeNull();
  });

  it('renders Official Starting Grid Line-Up with Pole Position highlight, flags, gaps, 4 UI states, and Continue action', () => {
    const track = getTrackForRound(1);
    const onContinue = vi.fn();
    const roster = {
      IDN: 'Raka Putra',
      JPN: 'Haruto Sato',
      BRA: 'Lucas Silva',
      GER: 'Lukas Weber',
    };

    const { rerender } = render(
      <StartingGridLineupView
        entries={makeQualEntries()}
        track={track}
        totalLaps={10}
        racerRoster={roster}
        autoAdvanceMs={null}
        onContinueToMainRace={onContinue}
      />,
    );

    expect(screen.getByTestId('starting-grid-lineup-view')).toBeInTheDocument();
    expect(screen.getByTestId('pole-position-spotlight')).toHaveTextContent('Pole Position • P1');
    expect(screen.getByTestId('pole-position-spotlight')).toHaveTextContent('Raka Putra');
    expect(screen.getByTestId('pole-position-spotlight')).toHaveTextContent('13.420s');
    expect(screen.getByTestId('starting-grid-slot-p2')).toHaveTextContent('+0.142s');
    expect(screen.getByTestId('starting-grid-slot-p4')).toHaveTextContent('DNF');

    fireEvent.click(screen.getByRole('button', { name: /Continue to Main Race/i }));
    expect(onContinue).toHaveBeenCalledTimes(1);

    // Loading state
    rerender(
      <StartingGridLineupView
        entries={[]}
        track={track}
        isLoading
        onContinueToMainRace={onContinue}
      />,
    );
    expect(screen.getByTestId('starting-grid-loading')).toBeInTheDocument();

    // Error state
    rerender(
      <StartingGridLineupView
        entries={[]}
        track={track}
        errorMessage="Telemetry timeout"
        onContinueToMainRace={onContinue}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Telemetry timeout');

    // Empty state
    rerender(
      <StartingGridLineupView
        entries={[]}
        track={track}
        onContinueToMainRace={onContinue}
      />,
    );
    expect(screen.getByText(/No qualifying grid entries recorded yet/i)).toBeInTheDocument();
  });

  it('renders PhotoFinishVarOverlay with VAR Review banner, 0.2x slow-mo, freeze-frame red laser, and winner confirmation', () => {
    const roster = { IDN: 'Raka Putra', JPN: 'Haruto Sato' };
    const { rerender } = render(
      <PhotoFinishVarOverlay
        racerRoster={roster}
        varState={{
          active: true,
          stage: 'slow_mo',
          winnerCode: 'IDN',
          runnerUpCode: 'JPN',
          gapSec: 0.008,
          gapMs: 8,
          formattedGap: '+0.008s',
          playbackSpeed: 0.2,
          freezeFrame: false,
          laserScreenXPercent: 50,
        }}
      />,
    );

    expect(screen.getByTestId('photo-finish-var-banner')).toHaveTextContent(
      'PHOTO FINISH • VAR REVIEW IN PROGRESS',
    );
    expect(screen.getByTestId('photo-finish-var-banner')).toHaveTextContent('0.2x SLOW-MO');
    expect(screen.queryByTestId('photo-finish-laser-line')).not.toBeInTheDocument();
    expect(screen.getByTestId('photo-finish-comparison-card')).toHaveTextContent('+0.008s');
    expect(screen.getByTestId('photo-finish-comparison-card')).toHaveTextContent('Raka Putra');

    rerender(
      <PhotoFinishVarOverlay
        racerRoster={roster}
        varState={{
          active: true,
          stage: 'winner_confirmed',
          winnerCode: 'IDN',
          runnerUpCode: 'JPN',
          gapSec: 0.008,
          gapMs: 8,
          formattedGap: '+0.008s',
          playbackSpeed: 0,
          freezeFrame: true,
          laserScreenXPercent: 49.5,
        }}
      />,
    );

    expect(screen.getByTestId('photo-finish-var-banner')).toHaveTextContent(
      'PHOTO FINISH • OFFICIAL WINNER CONFIRMED',
    );
    expect(screen.getByTestId('photo-finish-laser-line')).toHaveStyle({ left: '49.50%' });
  });

  it('renders Qualifying Launch Cam PiP label in BroadcastHud', () => {
    const viewportRef = createRef<HTMLDivElement | null>();
    const hud: LiveHudSnapshot = {
      telemetry: {
        phase: 'QUALIFYING_SPRINT',
        flagStatus: 'GREEN',
        raceClockSec: 0,
        phaseClockSec: 6.2,
        countdownSec: 0,
        totalLaps: 10,
        leaderCompletedLaps: 0,
        loopLengthM: 180,
        weatherState: {
          weather: 'clear',
          trackFriction: 0.018,
          windAccelX: 0,
          windAccelZ: 0,
          gustIntensity: 0,
          stormSeverity: 0,
          extremeStormDurationSec: 0,
          shouldTriggerRedFlag: false,
        },
        conveyorStopped: false,
        startGateOpen: true,
        qualifyingGrid: ['IDN', 'JPN'],
        leaderboard: [],
        fastestLapCode: null,
        fastestLapMs: null,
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
        activePov: 'follow_leader',
        broadcastBadge: 'FOLLOW CAM',
        isReplayActive: false,
        replayProgress: 0,
        pipVisible: true,
        pipCorner: 'bottom-right',
        pipMode: 'qualifying_launch',
        pipTargetRacerCode: 'JPN',
        pipRemainingMs: 4200,
        focusedRacerCode: 'IDN',
        visibleRacerCodes: ['IDN'],
        closestVisibleBattle: null,
        activeSector: {
          checkpointIndex: 0,
          slopeZone: 'steep_straight',
          inConveyorZone: false,
          mountRole: null,
        },
        activeIncident: null,
      },
      pipRect: { left: 0.7, top: 0.65, width: 0.28, height: 0.25, visible: true },
      banner: null,
      commentary: {
        currentLine: null,
        activeSpeaker: null,
        isSpeaking: false,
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
    };

    render(
      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus="ready"
        engineError={null}
        hud={hud}
        racerRoster={{ IDN: 'Raka Putra', JPN: 'Haruto Sato' }}
        onExitArena={vi.fn()}
      />,
    );

    expect(screen.getByTestId('qualifying-pip-launch-cam')).toHaveTextContent(
      'LAUNCH CAM • Haruto Sato',
    );
  });

  it('orchestrates Starting Grid Line-Up and 5-7s Post-Race Cool-Down Buffer before LogoWipeTransition in LiveRacePage', async () => {
    vi.useFakeTimers();
    let capturedOpts: LiveRaceEngineOptions | null = null;
    const proceedMock = vi.fn();
    const onSubmitResult = vi.fn();

    createLiveRaceEngineMock.mockImplementationOnce(async (opts: LiveRaceEngineOptions) => {
      capturedOpts = opts;
      return {
        unlockAudio: vi.fn(),
        setMuted: vi.fn(),
        setAudioVolumes: vi.fn(),
        resetAudioVolumes: vi.fn(),
        setTtsEnabled: vi.fn(),
        proceedFromStartingGrid: proceedMock,
        isPostRaceSequenceActive: () => false,
        waitForCurrentSpeechToFinish: vi.fn(async () => {}),
        waitForSpeechFinishWithBuffer: vi.fn(async () => {}),
        getMasterAudioStream: vi.fn(() => null),
        resize: vi.fn(),
        getSnapshot: vi.fn(),
        dispose: vi.fn(),
      };
    });

    const track = getTrackForRound(1);
    const request: RaceExecutionRequest = {
      seasonId: 'season-s24',
      race: {
        id: 'race-s24',
        globalRound: 1,
        stage: 'group_stage',
        groupId: 'africa-a',
        regionId: 'africa',
        stageRound: 1,
        gridSize: 2,
        participantCodes: ['IDN', 'JPN'],
        trackId: track.id,
        weather: 'clear',
        qualifyingGrid: ['IDN', 'JPN'],
      },
      totalLaps: 10,
      weather: 'clear',
      racerRoster: { IDN: 'Raka Putra', JPN: 'Haruto Sato' },
    };

    render(
      <LiveRacePage
        slotId="slot_1"
        request={request}
        isSaving={false}
        postRaceCooldownMs={6000}
        onSubmitResult={onSubmitResult}
        onCancel={vi.fn()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(capturedOpts).not.toBeNull();

    // Trigger post-qualifying Starting Grid Line-Up
    act(() => {
      capturedOpts!.onStartingGridReady?.(makeQualEntries());
    });
    expect(screen.getByTestId('starting-grid-lineup-view')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Continue to Main Race/i }));
    expect(proceedMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('starting-grid-lineup-view')).not.toBeInTheDocument();

    // Trigger race completion -> must hold 6000ms cool-down before submitting result
    act(() => {
      capturedOpts!.onRaceComplete?.({
        finishOrder: ['IDN', 'JPN'],
        dnfCodes: [],
        fastestLapCode: 'IDN',
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
        trackId: track.id,
        weather: 'clear',
        qualifyingGrid: ['IDN', 'JPN'],
      });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(onSubmitResult).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(onSubmitResult).toHaveBeenCalledTimes(1);
  });

  it('waits for closing highlight speech buffer after playHighlightsReel() before advancing to Podium Ceremony', async () => {
    vi.useFakeTimers();
    let capturedOpts: LiveRaceEngineOptions | null = null;
    let resolveHighlights!: () => void;
    let resolveClosingSpeech!: () => void;
    const waitSpeechMock = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveClosingSpeech = resolve;
          }),
      );
    const onSubmitResult = vi.fn();

    createLiveRaceEngineMock.mockImplementationOnce(async (opts: LiveRaceEngineOptions) => {
      capturedOpts = opts;
      return {
        unlockAudio: vi.fn(),
        setMuted: vi.fn(),
        setAudioVolumes: vi.fn(),
        resetAudioVolumes: vi.fn(),
        setTtsEnabled: vi.fn(),
        hasHighlightClips: () => true,
        playHighlightsReel: () =>
          new Promise<void>((resolve) => {
            resolveHighlights = resolve;
          }),
        getPodiumFinishTimings: () => ({ IDN: { finishTimeSec: 120.5, gapToLeaderSec: 0 } }),
        isPostRaceSequenceActive: () => false,
        waitForCurrentSpeechToFinish: vi.fn(async () => {}),
        waitForSpeechFinishWithBuffer: waitSpeechMock,
        getMasterAudioStream: vi.fn(() => null),
        resize: vi.fn(),
        getSnapshot: vi.fn(),
        dispose: vi.fn(),
      };
    });

    const track = getTrackForRound(1);
    const request: RaceExecutionRequest = {
      seasonId: 'season-s25-speech',
      race: {
        id: 'race-s25-speech',
        globalRound: 1,
        stage: 'group_stage',
        groupId: 'asia-a',
        regionId: 'asia',
        stageRound: 1,
        gridSize: 2,
        participantCodes: ['IDN', 'JPN'],
        trackId: track.id,
        weather: 'clear',
        qualifyingGrid: ['IDN', 'JPN'],
      },
      totalLaps: 10,
      weather: 'clear',
      racerRoster: { IDN: 'Raka Putra', JPN: 'Haruto Sato' },
    };

    render(
      <LiveRacePage
        slotId="slot_1"
        request={request}
        isSaving={false}
        postRaceCooldownMs={100}
        onSubmitResult={onSubmitResult}
        onCancel={vi.fn()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      capturedOpts!.onRaceComplete?.({
        finishOrder: ['IDN', 'JPN'],
        dnfCodes: [],
        fastestLapCode: 'IDN',
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
        trackId: track.id,
        weather: 'clear',
        qualifyingGrid: ['IDN', 'JPN'],
      });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
      await Promise.resolve();
    });
    expect(waitSpeechMock).toHaveBeenCalledTimes(1);

    // Finish highlights reel -> must wait for closing commentator speech guard before podium wipe
    await act(async () => {
      resolveHighlights();
      await Promise.resolve();
    });
    expect(waitSpeechMock).toHaveBeenCalledTimes(2);
    expect(onSubmitResult).not.toHaveBeenCalled();

    await act(async () => {
      resolveClosingSpeech();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(onSubmitResult).toHaveBeenCalledTimes(1);
  });
});
