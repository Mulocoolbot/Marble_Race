import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAudioMasterBus,
  installGlobalAudioUnlock,
  resetAudioMasterBusForTest,
} from '../../audio/audioMasterBus';
import { createRaceAudioEngine } from '../../audio/raceAudioEngine';
import { COMMENTATOR_PERSONAS } from '../../audio/commentatorEngine';
import type { RaceExecutionRequest } from '../../engine/raceAdapter';
import { GroupDrawPage } from '../../pages/GroupDrawPage';
import LiveRacePage from '../../pages/LiveRacePage';
import { computePipPixelRectForViewport } from '../../racing3d/cameraManager';
import * as liveRaceEngineModule from '../../racing3d/liveRaceEngine';
import type { LiveHudSnapshot, LiveRaceEngineOptions } from '../../racing3d/liveRaceEngine';
import { getTrackForRound } from '../../racing3d/tracks';
import {
  AUDIO_SETTINGS_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  loadAudioSettingsFromStorage,
} from '../../store/slices/audioSettingsSlice';
import { createGameStore, useGameStore } from '../../store/useGameStore';
import { SettingsModal } from '../SettingsModal';
import { BroadcastHud } from '../race/BroadcastHud';

function makeHudSnapshot(
  flagStatus: 'GREEN' | 'YELLOW' | 'RED' | 'CHEQUERED' = 'GREEN',
  conveyorStopped = false,
): LiveHudSnapshot {
  return {
    telemetry: {
      phase: 'RACING_10_LAPS',
      flagStatus,
      raceClockSec: 18.2,
      phaseClockSec: 18.2,
      countdownSec: 0,
      totalLaps: 10,
      leaderCompletedLaps: 1,
      loopLengthM: 180,
      weatherState: {
        weather: 'clear',
        trackFriction: 0.02,
        windAccelX: 0,
        windAccelZ: 0,
        gustIntensity: 0,
        stormSeverity: 0,
        extremeStormDurationSec: 0,
        shouldTriggerRedFlag: false,
      },
      conveyorStopped,
      startGateOpen: true,
      qualifyingGrid: ['IDN', 'JPN'],
      leaderboard: [
        {
          code: 'IDN',
          position: 1,
          lap: 2,
          completedLaps: 1,
          checkpointIndex: 1,
          progressM: 220,
          totalLapProgress: 1.25,
          gapToLeaderSec: 0,
          lapsDown: 0,
          bestLapMs: 14120,
          lastLapMs: 14120,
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
      redFlagReason: flagStatus === 'RED' ? 'mass_crash' : null,
      activeStuckCodes: [],
      result: null,
      calculatedPoints: null,
    },
    cameraFocus: {
      activePov: 'follow_leader',
      broadcastBadge: 'FOLLOW CAM',
      directorReason: 'tight_duel_onboard',
      isReplayActive: false,
      replayProgress: 0,
      pipVisible: false,
      pipCorner: 'bottom-right',
      focusedRacerCode: 'IDN',
      visibleRacerCodes: ['IDN'],
      closestVisibleBattle: null,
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
      currentLine: null,
      activeSpeaker: COMMENTATOR_PERSONAS.alex,
      isSpeaking: false,
      ttsEnabled: true,
      queueDepth: 0,
      voiceFallbackReason: null,
      ttsBackend: 'speech_synthesis',
    },
    audio: {
      supported: true,
      unlocked: true,
      muted: false,
      volumes: { master: 1, commentator: 1, crowd: 0.65, marbleSfx: 0.15 },
    },
  };
}

class MockParam {
  value = 0;
  setValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  setTargetAtTime = vi.fn((v: number) => {
    this.value = v;
  });
}

class MockNode {
  connect = vi.fn(() => this);
  disconnect = vi.fn();
}

class MockGain extends MockNode {
  gain = new MockParam();
}

class MockFilter extends MockNode {
  type: BiquadFilterType = 'bandpass';
  frequency = new MockParam();
  Q = new MockParam();
}

class MockCompressor extends MockNode {
  threshold = new MockParam();
  knee = new MockParam();
  ratio = new MockParam();
  attack = new MockParam();
  release = new MockParam();
}

class MockBufferSource extends MockNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

describe('Sprint 20 — Clean HUD, Settings Persistence, Auto Audio Unlock & Icon Purge', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    resetAudioMasterBusForTest();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('1. SettingsModal persists audio preferences to localStorage, enforces 10–20% Marble SFX bounds, and rehydrates across store instances', () => {
    const store = createGameStore();
    store.getState().openSettingsModal();

    const Harness = () => {
      const state = store();
      return (
        <SettingsModal
          isOpen={state.settingsModalOpen}
          settings={state.audioSettings}
          onClose={state.closeSettingsModal}
          onUpdate={state.updateAudioSettings}
          onToggleMasterMute={state.toggleMasterMute}
          onToggleCommentator={state.toggleCommentatorEnabled}
          onToggleAnthem={state.toggleAnthemEnabled}
          onResetDefaults={state.resetAudioSettings}
        />
      );
    };

    render(<Harness />);

    expect(screen.getByRole('dialog', { name: /Broadcast & Audio Settings/i })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('settings-commentator-toggle'));
    fireEvent.click(screen.getByTestId('settings-anthem-toggle'));
    fireEvent.change(screen.getByLabelText('Master Volume'), { target: { value: '82' } });
    fireEvent.change(screen.getByLabelText('Crowd Ambience Volume'), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText('Marble Friction & Collision (10–20%)'), {
      target: { value: '95' },
    });
    fireEvent.click(screen.getByTestId('settings-master-mute'));

    const persistedRaw = window.localStorage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
    expect(persistedRaw).not.toBeNull();
    const persisted = loadAudioSettingsFromStorage();
    expect(persisted.masterMuted).toBe(true);
    expect(persisted.commentatorEnabled).toBe(false);
    expect(persisted.anthemEnabled).toBe(false);
    expect(persisted.masterVolume).toBeCloseTo(0.82, 2);
    expect(persisted.crowdVolume).toBeCloseTo(0.45, 2);
    expect(persisted.marbleSfxVolume).toBe(0.2);

    // Rehydrates cleanly into a fresh store instance
    const rehydratedStore = createGameStore();
    expect(rehydratedStore.getState().audioSettings).toEqual(persisted);

    // Reset Defaults restores baseline
    fireEvent.click(screen.getByRole('button', { name: /Reset Defaults/i }));
    expect(store.getState().audioSettings).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it('2. installGlobalAudioUnlock resumes singleton AudioContext on first gesture and auto-activates raceAudioEngine', async () => {
    let resumeSpy = vi.fn();

    class SuspendedFirstAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 0;
      sampleRate = 48000;
      destination = new MockNode();
      createGain = vi.fn(() => new MockGain());
      createDynamicsCompressor = vi.fn(() => new MockCompressor());
      createBiquadFilter = vi.fn(() => new MockFilter());
      createBuffer = vi.fn((_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      }));
      createBufferSource = vi.fn(() => new MockBufferSource());
      resume = vi.fn(async () => {
        this.state = 'running';
        resumeSpy();
      });
      close = vi.fn(async () => {
        this.state = 'closed';
      });
    }

    vi.stubGlobal('AudioContext', SuspendedFirstAudioContext);

    const onUnlocked = vi.fn();
    const cleanupUnlock = installGlobalAudioUnlock(onUnlocked);

    expect(getAudioMasterBus().getState().unlocked).toBe(false);

    // First interaction (e.g. clicking START) unlocks singleton bus immediately
    fireEvent.pointerDown(window);
    await vi.waitFor(() => {
      expect(getAudioMasterBus().getState().unlocked).toBe(true);
    });
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(onUnlocked).toHaveBeenCalledTimes(1);

    // Subsequent interactions do not re-trigger the one-time listener
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(resumeSpy).toHaveBeenCalledTimes(1);

    // Entering LiveRace later creates raceAudioEngine already unlocked & active without extra clicks
    const raceAudio = createRaceAudioEngine({
      initialVolumes: { crowd: 0.55, marbleSfx: 0.18 },
    });
    expect(raceAudio.getState().unlocked).toBe(true);
    expect(raceAudio.getState().volumes.crowd).toBe(0.55);
    expect(raceAudio.getState().volumes.marbleSfx).toBe(0.18);

    raceAudio.dispose();
    cleanupUnlock();
  });

  it('3. BroadcastHud omits GREEN FLAG and CONVEYOR ACTIVE in normal race, renders YELLOW/RED flags, and locks safe zones', () => {
    const viewportRef = createRef<HTMLDivElement | null>();
    const onOpenSettings = vi.fn();

    const { rerender } = render(
      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus="ready"
        engineError={null}
        hud={makeHudSnapshot('GREEN', false)}
        onOpenSettings={onOpenSettings}
        onExitArena={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('flag-status-pill')).not.toBeInTheDocument();
    expect(screen.queryByText(/GREEN FLAG/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/CONVEYOR ACTIVE/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/CONVEYOR STOPPED/i)).not.toBeInTheDocument();

    expect(screen.getByTestId('hud-left-tower-safe-zone')).toBeInTheDocument();
    expect(screen.getByTestId('hud-subtitle-safe-zone')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('hud-settings-button'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    rerender(
      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus="ready"
        engineError={null}
        hud={makeHudSnapshot('YELLOW', true)}
        onOpenSettings={onOpenSettings}
        onExitArena={vi.fn()}
      />,
    );
    expect(screen.getByTestId('flag-status-pill')).toHaveTextContent('YELLOW FLAG');
    expect(screen.queryByText(/CONVEYOR/i)).not.toBeInTheDocument();

    rerender(
      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus="ready"
        engineError={null}
        hud={makeHudSnapshot('RED', true)}
        onOpenSettings={onOpenSettings}
        onExitArena={vi.fn()}
      />,
    );
    expect(screen.getByTestId('flag-status-pill')).toHaveTextContent('RED FLAG');
  });

  it('4. GroupDrawPage uses clean motorsport/randomization icons without AI-slop Sparkles', () => {
    const { container } = render(
      <GroupDrawPage
        slotId="slot_1"
        seasonName="Clean Draw GP"
        drawResult={null}
        isSaving={false}
        notice={null}
        onRunDraw={vi.fn()}
        onConfirmAndSave={vi.fn(async () => {})}
        onCancel={vi.fn()}
        onClearNotice={vi.fn()}
      />,
    );

    expect(container.querySelector('.lucide-sparkles')).toBeNull();
    expect(container.querySelector('.lucide-dices')).not.toBeNull();
  });

  it('5. HUD safe-zone bounding boxes never intersect across 1280x720, 1440x900, and 390x844 viewports', () => {
    interface RectBox {
      readonly left: number;
      readonly top: number;
      readonly right: number;
      readonly bottom: number;
    }

    const rectsIntersect = (a: RectBox, b: RectBox): boolean =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

    const viewports: ReadonlyArray<{ readonly width: number; readonly height: number }> = [
      { width: 1280, height: 720 },
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ];

    for (const vp of viewports) {
      const isSm = vp.width >= 640;
      const isLg = vp.width >= 1024;

      const leftTower: RectBox = {
        left: isSm ? 16 : 10,
        top: isSm ? 68 : 108,
        right: (isSm ? 16 : 10) + (isLg ? 264 : isSm ? 248 : 196),
        bottom: (isSm ? 68 : 108) + (vp.height - (isSm ? 192 : 248)),
      };

      const subtitleLeft = isLg ? 284 : 10;
      const subtitleRight = isLg ? vp.width - 340 : vp.width - 10;
      const subtitleWidth = Math.min(576, subtitleRight - subtitleLeft);
      const subtitleActualLeft = subtitleLeft + (subtitleRight - subtitleLeft - subtitleWidth) / 2;
      const subtitleBottom = vp.height - (isSm ? 14 : 10);
      const subtitleHeight = isSm ? 92 : 96;
      const subtitle: RectBox = {
        left: subtitleActualLeft,
        top: subtitleBottom - subtitleHeight,
        right: subtitleActualLeft + subtitleWidth,
        bottom: subtitleBottom,
      };

      const pipPx = computePipPixelRectForViewport(vp.width, vp.height, 'bottom-right');
      const pipCssTop = vp.height - pipPx.y - pipPx.h;
      const pip: RectBox = {
        left: pipPx.x,
        top: pipCssTop,
        right: pipPx.x + pipPx.w,
        bottom: pipCssTop + pipPx.h,
      };

      expect(rectsIntersect(subtitle, leftTower)).toBe(false);
      expect(rectsIntersect(subtitle, pip)).toBe(false);
      expect(rectsIntersect(leftTower, pip)).toBe(false);
    }

    // Also verify BroadcastHud renders non-overlapping mobile & desktop safe-zone classes and lifted PiP coordinates
    const viewportRef = createRef<HTMLDivElement | null>();
    const mobilePip = computePipPixelRectForViewport(390, 844, 'bottom-right');
    const mobileHud = makeHudSnapshot('GREEN', false);
    const hudWithMobilePip: LiveHudSnapshot = {
      ...mobileHud,
      cameraFocus: { ...mobileHud.cameraFocus, isReplayActive: true, pipVisible: true },
      pipRect: {
        left: mobilePip.x / 390,
        top: (844 - mobilePip.y - mobilePip.h) / 844,
        width: mobilePip.w / 390,
        height: mobilePip.h / 844,
        visible: true,
      },
    };

    render(
      <BroadcastHud
        viewportRef={viewportRef}
        engineStatus="ready"
        engineError={null}
        hud={hudWithMobilePip}
        onOpenSettings={vi.fn()}
        onExitArena={vi.fn()}
      />,
    );

    const pipFrame = screen.getByTestId('live-pip-frame');
    expect(Number.parseFloat(pipFrame.style.top)).toBeLessThan(77);
    expect(screen.getByTestId('hud-left-tower-safe-zone')).toHaveClass('top-[108px]', 'sm:top-[68px]');
    expect(screen.getByTestId('hud-subtitle-safe-zone')).toHaveClass('lg:pl-[284px]', 'lg:pr-[340px]');
  });

  it('6. global audio unlock survives sub-page refresh, capture-phase clicks, and rejected first resume without console errors', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let resumeAttempts = 0;

    class ResilientAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 0;
      sampleRate = 48000;
      destination = new MockNode();
      createGain = vi.fn(() => new MockGain());
      createDynamicsCompressor = vi.fn(() => new MockCompressor());
      createBiquadFilter = vi.fn(() => new MockFilter());
      createBuffer = vi.fn((_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      }));
      createBufferSource = vi.fn(() => new MockBufferSource());
      resume = vi.fn(async () => {
        resumeAttempts += 1;
        if (resumeAttempts === 1) {
          throw new Error('NotAllowedError: play() failed because the user did not interact');
        }
        this.state = 'running';
      });
      close = vi.fn(async () => {
        this.state = 'closed';
      });
    }

    vi.stubGlobal('AudioContext', ResilientAudioContext);

    const onUnlocked = vi.fn();
    const cleanupUnlock = installGlobalAudioUnlock(onUnlocked);

    // Mount raceAudioEngine BEFORE any user gesture (simulates direct sub-page load / refresh)
    const raceAudio = createRaceAudioEngine();
    expect(raceAudio.getState().unlocked).toBe(false);

    // Child button calls stopPropagation() -> capture-phase listener still catches it;
    // first resume() rejects silently without console errors and keeps listener alive
    const childBtn = document.createElement('button');
    childBtn.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(childBtn);

    fireEvent.click(childBtn);
    await vi.waitFor(() => {
      expect(resumeAttempts).toBe(1);
    });
    expect(getAudioMasterBus().getState().unlocked).toBe(false);
    expect(onUnlocked).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    // Second gesture succeeds -> unlocks master bus AND auto-activates raceAudioEngine via subscription
    fireEvent.click(childBtn);
    await vi.waitFor(() => {
      expect(getAudioMasterBus().getState().unlocked).toBe(true);
      expect(raceAudio.getState().unlocked).toBe(true);
    });
    expect(onUnlocked).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    childBtn.remove();
    raceAudio.dispose();
    cleanupUnlock();
  });

  it('7. SettingsModal updates audioMasterBus master GainNode in real time during active race without restarting race engine', async () => {
    const createdGainNodes: MockGain[] = [];

    class LiveGainAudioContext {
      state: AudioContextState = 'running';
      currentTime = 0;
      sampleRate = 48000;
      destination = new MockNode();
      createGain = vi.fn(() => {
        const g = new MockGain();
        createdGainNodes.push(g);
        return g;
      });
      createDynamicsCompressor = vi.fn(() => new MockCompressor());
      resume = vi.fn(async () => {
        this.state = 'running';
      });
      close = vi.fn(async () => {
        this.state = 'closed';
      });
    }

    vi.stubGlobal('AudioContext', LiveGainAudioContext);
    await getAudioMasterBus().unlock();
    const masterGainNode = createdGainNodes[0]!;
    expect(masterGainNode).toBeDefined();

    const mockEngine = {
      unlockAudio: vi.fn(),
      setMuted: vi.fn(),
      setAudioVolumes: vi.fn(),
      resetAudioVolumes: vi.fn(),
      setTtsEnabled: vi.fn(),
      waitForCurrentSpeechToFinish: vi.fn(async () => {}),
      getMasterAudioStream: vi.fn(() => null),
      resize: vi.fn(),
      getSnapshot: vi.fn(() => makeHudSnapshot().telemetry),
      dispose: vi.fn(),
    };

    const engineSpy = vi
      .spyOn(liveRaceEngineModule, 'createLiveRaceEngine')
      .mockImplementation(async (opts: LiveRaceEngineOptions) => {
        opts.onHudUpdate?.(makeHudSnapshot());
        return mockEngine;
      });

    useGameStore.getState().resetAudioSettings();
    useGameStore.getState().closeSettingsModal();

    const track = getTrackForRound(1);
    const request: RaceExecutionRequest = {
      seasonId: 'season-s20-realtime',
      race: {
        id: 'race-s20-r1',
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

    const RaceWithSettingsHarness = () => {
      const settingsOpen = useGameStore((s) => s.settingsModalOpen);
      const settings = useGameStore((s) => s.audioSettings);
      const closeSettings = useGameStore((s) => s.closeSettingsModal);
      const updateSettings = useGameStore((s) => s.updateAudioSettings);
      const toggleMute = useGameStore((s) => s.toggleMasterMute);
      const toggleComm = useGameStore((s) => s.toggleCommentatorEnabled);
      const toggleAnthem = useGameStore((s) => s.toggleAnthemEnabled);
      const resetSettings = useGameStore((s) => s.resetAudioSettings);

      return (
        <>
          <LiveRacePage
            slotId="slot_1"
            request={request}
            isSaving={false}
            onSubmitResult={vi.fn()}
            onCancel={vi.fn()}
          />
          <SettingsModal
            isOpen={settingsOpen}
            settings={settings}
            onClose={closeSettings}
            onUpdate={updateSettings}
            onToggleMasterMute={toggleMute}
            onToggleCommentator={toggleComm}
            onToggleAnthem={toggleAnthem}
            onResetDefaults={resetSettings}
          />
        </>
      );
    };

    render(<RaceWithSettingsHarness />);
    await vi.waitFor(() => {
      expect(mockEngine.setMuted).toHaveBeenCalledWith(false);
    });
    expect(engineSpy).toHaveBeenCalledTimes(1);

    // Open SettingsModal mid-race and change Master Volume & Mute
    fireEvent.click(screen.getByTestId('hud-settings-button'));
    expect(screen.getByRole('dialog', { name: /Broadcast & Audio Settings/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Master Volume'), { target: { value: '35' } });
    expect(masterGainNode.gain.setTargetAtTime).toHaveBeenCalledWith(0.35, expect.any(Number), 0.02);
    expect(getAudioMasterBus().getEffectiveMasterGain()).toBeCloseTo(0.35, 3);

    fireEvent.click(screen.getByTestId('settings-master-mute'));
    expect(masterGainNode.gain.setTargetAtTime).toHaveBeenCalledWith(0, expect.any(Number), 0.02);
    expect(getAudioMasterBus().getEffectiveMasterGain()).toBe(0);
    expect(mockEngine.setMuted).toHaveBeenLastCalledWith(true);

    // Unmute restores Master Volume 0.35 directly on master GainNode
    fireEvent.click(screen.getByTestId('settings-master-mute'));
    expect(masterGainNode.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.35, expect.any(Number), 0.02);
    expect(mockEngine.setMuted).toHaveBeenLastCalledWith(false);

    // Race engine must NEVER restart when audio settings change
    expect(engineSpy).toHaveBeenCalledTimes(1);
    expect(mockEngine.dispose).not.toHaveBeenCalled();

    useGameStore.getState().closeSettingsModal();
    useGameStore.getState().resetAudioSettings();
  });
});
