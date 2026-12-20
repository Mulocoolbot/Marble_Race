import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getAudioMasterBus,
  resetAudioMasterBusForTest,
} from '../audioMasterBus';
import {
  createCommentatorEngine,
  DEFAULT_TRANSITION_MAX_WAIT_MS,
  DEFAULT_TRANSITION_MIN_BUFFER_MS,
  getGlobalCommentatorController,
  resetGlobalCommentatorForTest,
  type CommentatorSpeechSink,
} from '../commentatorEngine';
import {
  getGlobalNeuralTtsEngine,
  resetNeuralTtsCacheForTest,
} from '../neuralTtsEngine';
import { createRaceAudioEngine } from '../raceAudioEngine';
import { RacePodiumCeremonyView } from '../../components/race/RacePodiumCeremonyView';
import { PostRaceResultFlow } from '../../components/race/PostRaceResultFlow';
import { getTrackForRound } from '../../racing3d/tracks';
import type { GroupStanding, RaceRecord } from '../../types/tournament';

function createTrackedAudioContext() {
  const sources: Array<{
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }> = [];
  const suspendMock = vi.fn(async () => undefined);
  const closeMock = vi.fn(async () => undefined);

  class MockAudioContext {
    state: AudioContextState = 'running';
    currentTime = 0;
    sampleRate = 24000;
    destination = {};
    suspend = suspendMock;
    resume = vi.fn(async () => {
      this.state = 'running';
    });
    close = closeMock;
    createDynamicsCompressor() {
      return {
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
    createGain() {
      return {
        gain: {
          value: 1,
          setTargetAtTime: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
    createBiquadFilter() {
      return {
        type: 'bandpass',
        frequency: { value: 400, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn() },
        Q: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      const src = {
        buffer: null as unknown,
        loop: false,
        onended: null as (() => void) | null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      sources.push(src);
      return src;
    }
  }

  vi.stubGlobal('AudioContext', MockAudioContext);
  return { sources, suspendMock, closeMock };
}

function createManualSpeechSink() {
  const spoken: string[] = [];
  let cancelCount = 0;
  let activeEnd: (() => void) | null = null;
  const sink: CommentatorSpeechSink = {
    isSupported: () => true,
    speak(text, _vol, onEnd) {
      spoken.push(text);
      activeEnd = onEnd;
    },
    cancel() {
      cancelCount += 1;
      activeEnd = null;
    },
  };
  return {
    sink,
    spoken,
    getCancelCount: () => cancelCount,
    finishActive: () => {
      const cb = activeEnd;
      activeEnd = null;
      cb?.();
    },
  };
}

const SAMPLE_TRACK = getTrackForRound(1);

const SAMPLE_RACE: RaceRecord = {
  id: 's28-race-1',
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
    fastestLapMs: 13_900,
    lapsCompleted: 10,
    totalLaps: 10,
    redFlagged: false,
    trackId: SAMPLE_TRACK.id,
    weather: 'clear',
    qualifyingGrid: ['IDN', 'JPN', 'BRA'],
  },
  pointScale: 'full',
  pointsAwarded: { IDN: 25, JPN: 20, BRA: 16 },
  completedAt: '2026-12-20T12:00:00.000Z',
  trackId: SAMPLE_TRACK.id,
  weather: 'clear',
};

const SAMPLE_STANDING: GroupStanding = {
  groupId: 'asia-a',
  stage: 'group_stage',
  label: 'Asia Group A',
  regionId: 'asia',
  participantCodes: ['IDN', 'JPN', 'BRA'],
  completedRaces: 1,
  totalRaces: 3,
  rows: [
    {
      countryCode: 'IDN',
      rank: 1,
      points: 25,
      wins: 1,
      podiums: 1,
      fastestLaps: 1,
      racesCompleted: 1,
      bestFinish: 1,
      dnfCount: 0,
    },
    {
      countryCode: 'JPN',
      rank: 2,
      points: 20,
      wins: 0,
      podiums: 1,
      fastestLaps: 0,
      racesCompleted: 1,
      bestFinish: 2,
      dnfCount: 0,
    },
    {
      countryCode: 'BRA',
      rank: 3,
      points: 16,
      wins: 0,
      podiums: 1,
      fastestLaps: 0,
      racesCompleted: 1,
      bestFinish: 3,
      dnfCount: 0,
    },
  ],
};

describe('Sprint 28 — Zero Cut-Off Persistent Global Commentator Controller', () => {
  afterEach(() => {
    cleanup();
    resetGlobalCommentatorForTest();
    resetNeuralTtsCacheForTest();
    resetAudioMasterBusForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps active PCM AudioBufferSourceNode and AudioContext alive across raceAudioEngine.dispose() and neuralTts.dispose({ preserveActivePlayback: true })', () => {
    const mockCtx = createTrackedAudioContext();
    const bus = getAudioMasterBus();
    const raceAudio = createRaceAudioEngine();
    raceAudio.unlock();

    const baseSourceCount = mockCtx.sources.length;
    const onEnd = vi.fn();
    const handle = raceAudio.playCommentatorPcm(new Float32Array(1024), 24000, onEnd);
    expect(handle).not.toBeNull();
    expect(mockCtx.sources.length).toBe(baseSourceCount + 1);
    const pcmSource = mockCtx.sources[baseSourceCount]!;

    const globalTts = getGlobalNeuralTtsEngine({ audioEngine: raceAudio });
    globalTts.dispose({ preserveActivePlayback: true });
    raceAudio.dispose();

    // Unmounting a race view must NEVER stop PCM playback, close, or suspend the AudioContext
    expect(pcmSource.stop).not.toHaveBeenCalled();
    expect(mockCtx.suspendMock).not.toHaveBeenCalled();
    expect(mockCtx.closeMock).not.toHaveBeenCalled();
    expect(bus.getContext()).not.toBeNull();

    // Once the utterance naturally ends, onEnd fires cleanly
    pcmSource.onended?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('survives configureSession/detachSession/dispose without aborting active speech and holds subtitle until onended + 2.5s', () => {
    vi.useFakeTimers();
    const mock = createManualSpeechSink();
    const globalCtrl = getGlobalCommentatorController();
    globalCtrl.configureSession({
      trackName: 'Jakarta Harbor Circuit',
      hostLocation: 'Jakarta, Indonesia',
      speechSink: mock.sink,
    });

    expect(
      globalCtrl.enqueue({
        text: 'Chequered flag! Indonesia seals an unforgettable victory!',
        priority: 1,
        kind: 'race_winner',
        pov: 'finish_cam',
      }),
    ).toBe(true);
    expect(globalCtrl.getState().isSpeaking).toBe(true);
    expect(globalCtrl.getState().currentLine?.text).toContain('Chequered flag!');

    // Simulating LiveRacePage unmount + Podium remount MUST NOT abort speech or clear subtitle
    globalCtrl.detachSession();
    globalCtrl.dispose();
    globalCtrl.configureSession({
      trackName: 'Next Circuit',
      hostLocation: 'Tokyo, Japan',
    });

    expect(mock.getCancelCount()).toBe(0);
    expect(globalCtrl.getState().isSpeaking).toBe(true);
    expect(globalCtrl.getState().currentLine?.text).toContain('Chequered flag!');
    expect(globalCtrl.getMetrics().midUtteranceAborts).toBe(0);

    // Even after 4 seconds while still playing (before onended), subtitle stays pinned
    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    expect(globalCtrl.getState().isSpeaking).toBe(true);
    expect(globalCtrl.getState().currentLine?.text).toContain('Chequered flag!');

    // Audio onended fires -> subtitle remains visible for natural 2.5s hold, then clears
    mock.finishActive();
    expect(globalCtrl.getState().isSpeaking).toBe(false);
    expect(globalCtrl.getState().currentLine?.text).toContain('Chequered flag!');
    expect(globalCtrl.getMetrics().completedUtterances).toBe(1);

    act(() => {
      vi.advanceTimersByTime(2_600);
    });
    expect(globalCtrl.getState().currentLine).toBeNull();
  });

  it('tracks staleEvictions (2500ms TTL) and supports explicit abortForUserAction reasons only', () => {
    let nowMs = 1_000;
    const mock = createManualSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Suzuka Dome',
      hostLocation: 'Japan',
      now: () => nowMs,
      speechSink: mock.sink,
    });

    engine.enqueue({
      text: 'Active line playing',
      priority: 3,
      kind: 'camera_pov_flavor',
      pov: 'drone',
    });
    engine.enqueue({
      text: 'Incoming P1 waits cleanly',
      priority: 1,
      kind: 'lights_out',
      pov: 'trackside',
    });
    expect(engine.enqueue({
      text: 'Already stale event',
      priority: 2,
      kind: 'lead_change',
      pov: 'follow_leader',
      eventTimestampMs: nowMs - 2_600,
    })).toBe(false);

    expect(mock.getCancelCount()).toBe(0);
    expect(engine.getMetrics().staleEvictions).toBe(1);
    expect(engine.getMetrics().midUtteranceAborts).toBe(0);

    // Explicit Reset Match aborts immediately and clears currentLine
    engine.abortForUserAction('reset_match');
    expect(mock.getCancelCount()).toBe(1);
    expect(engine.getState().isSpeaking).toBe(false);
    expect(engine.getState().currentLine).toBeNull();
    expect(engine.getMetrics().userAborts).toBe(1);
    expect(engine.getMetrics().midUtteranceAborts).toBe(0);
    engine.dispose();
  });

  it('enforces Hard Transition Gate (1500ms minBuffer, 8000ms maxWait) on RacePodiumCeremonyView and PostRaceResultFlow', async () => {
    vi.useFakeTimers();
    const mock = createManualSpeechSink();
    const globalCtrl = getGlobalCommentatorController();
    globalCtrl.configureSession({
      trackName: SAMPLE_TRACK.name,
      hostLocation: SAMPLE_TRACK.hostLocation,
      speechSink: mock.sink,
    });

    expect(DEFAULT_TRANSITION_MIN_BUFFER_MS).toBe(1500);
    expect(DEFAULT_TRANSITION_MAX_WAIT_MS).toBe(8000);

    globalCtrl.enqueue({
      text: 'Celebrating the podium finishers!',
      priority: 1,
      kind: 'race_winner',
      pov: 'finish_cam',
    });

    const onContinue = vi.fn();
    render(
      <RacePodiumCeremonyView
        race={SAMPLE_RACE}
        autoAdvanceMs={null}
        onContinue={onContinue}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Continue to Official Results/i }));
    expect(onContinue).not.toHaveBeenCalled();

    // Finish active speech -> must still wait for 1500ms minBufferMs before transitioning
    mock.finishActive();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_200);
    });
    expect(onContinue).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(onContinue).toHaveBeenCalledTimes(1);

    cleanup();

    // Verify PostRaceResultFlow gates Continue to Updated Standings while speaking
    globalCtrl.enqueue({
      text: 'Final standings breakdown coming up.',
      priority: 1,
      kind: 'race_highlights',
      pov: 'drone',
    });
    const onFinish = vi.fn();
    render(
      <PostRaceResultFlow
        race={SAMPLE_RACE}
        updatedStanding={SAMPLE_STANDING}
        preRoundRanks={{ IDN: 2, JPN: 1, BRA: 3 }}
        quota={{
          directQualifierCount: 2,
          subtitle: 'Top 2 advance',
          isWorldChampionship: false,
        }}
        previousStage="group_stage"
        nextStage="group_stage"
        autoAdvanceMs={null}
        onFinish={onFinish}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Continue to Updated Standings/i }));
    expect(screen.queryByTestId('post-race-updated-standings')).not.toBeInTheDocument();

    mock.finishActive();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_600);
    });
    expect(screen.getByTestId('post-race-updated-standings')).toBeInTheDocument();
  });

  it('never hangs waitForCurrentUtteranceToFinish when AudioContext is suspended (autoplay lock) and cleans up all timers', async () => {
    vi.useFakeTimers();
    const mockCtx = createTrackedAudioContext();
    const origResume = MockAudioContextResumeOverride(mockCtx);
    void origResume;
    const mock = createManualSpeechSink();
    const globalCtrl = getGlobalCommentatorController();
    globalCtrl.configureSession({
      trackName: 'Autoplay Locked Circuit',
      hostLocation: 'Monaco',
      speechSink: mock.sink,
    });

    globalCtrl.enqueue({
      text: 'Locked autoplay line that never fires onended.',
      priority: 1,
      kind: 'lights_out',
      pov: 'trackside',
    });

    let settled = false;
    const waitPromise = globalCtrl
      .waitForCurrentUtteranceToFinish({ minBufferMs: 1500, maxWaitMs: 2500 })
      .then(() => {
        settled = true;
      });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2400);
    });
    expect(settled).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    await waitPromise;
    expect(settled).toBe(true);

    // Explicitly clean up stalled utterance and verify zero dangling waiter timers
    globalCtrl.abortForUserAction('reset_match');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never hangs waitForCurrentUtteranceToFinish in a background tab (document.hidden = true) when speechSink stalls', async () => {
    vi.useFakeTimers();
    const hiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });

    try {
      const mock = createManualSpeechSink();
      const engine = createCommentatorEngine({
        trackName: 'Background Tab Circuit',
        hostLocation: 'Silverstone',
        speechSink: mock.sink,
      });

      engine.enqueue({
        text: 'Line spoken while tab is hidden and throttled.',
        priority: 1,
        kind: 'final_lap',
        pov: 'finish_cam',
      });

      let settled = false;
      const waitPromise = engine
        .waitForCurrentUtteranceToFinish({ minBufferMs: 1500, maxWaitMs: 2000 })
        .then(() => {
          settled = true;
        });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2050);
      });
      await waitPromise;
      expect(settled).toBe(true);

      engine.dispose();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      if (hiddenDescriptor) {
        Object.defineProperty(document, 'hidden', hiddenDescriptor);
      } else {
        delete (document as unknown as { hidden?: boolean }).hidden;
      }
    }
  });

  it('keeps setMuted(true) and setTtsEnabled(false) idempotent without duplicate cancel() or userAborts', () => {
    const mock = createManualSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Idempotent Mute Circuit',
      hostLocation: 'Monza',
      speechSink: mock.sink,
    });

    engine.enqueue({
      text: 'Opening call before mute toggle.',
      priority: 1,
      kind: 'lights_out',
      pov: 'trackside',
    });

    engine.setMuted(true);
    engine.setMuted(true);
    engine.setMuted(true);
    expect(mock.getCancelCount()).toBe(1);
    expect(engine.getMetrics().userAborts).toBe(1);

    engine.setTtsEnabled(false);
    engine.setTtsEnabled(false);
    expect(mock.getCancelCount()).toBe(1);
    expect(engine.getMetrics().userAborts).toBe(2);

    engine.dispose();
  });
});

function MockAudioContextResumeOverride(_mockCtx: ReturnType<typeof createTrackedAudioContext>): boolean {
  const bus = getAudioMasterBus();
  const ctx = bus.getContext() as (AudioContext & { state: AudioContextState }) | null;
  if (ctx) {
    ctx.state = 'suspended';
  }
  return true;
}
