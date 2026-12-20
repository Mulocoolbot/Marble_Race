// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  COMMENTATOR_PERSONAS,
  createCommentatorEngine,
  MAX_PACING_GAP_MS,
  MIN_PACING_GAP_MS,
  resolveEmotionProsody,
  STALE_EVENT_TTL_MS,
  TEMPLATE_HISTORY_RING_SIZE,
  type CommentaryEmotion,
  type CommentatorSpeechSink,
  type SpeechSynthesisOptions,
} from '../commentatorEngine';
import type { LlmCommentatorEngine } from '../llmCommentatorEngine';
import { COMMENTARY_TEMPLATE_CATEGORIES } from '../commentatorTemplates';
import type { CameraFocusContext } from '../../racing3d/cameraManager';
import type { RaceTelemetrySnapshot } from '../../racing3d/raceController';
import type { LiveWeatherType } from '../../racing3d/weatherSystem';

interface SpokenCall {
  readonly text: string;
  readonly options?: SpeechSynthesisOptions;
}

interface MockSpeechController {
  readonly sink: CommentatorSpeechSink;
  readonly spokenTexts: string[];
  readonly spokenCalls: SpokenCall[];
  readonly cancelCount: () => number;
  completeActive(): void;
}

function createMockSpeechSink(): MockSpeechController {
  const spokenTexts: string[] = [];
  const spokenCalls: SpokenCall[] = [];
  let cancels = 0;
  let pendingEnd: (() => void) | null = null;

  return {
    spokenTexts,
    spokenCalls,
    cancelCount: () => cancels,
    completeActive() {
      const cb = pendingEnd;
      pendingEnd = null;
      cb?.();
    },
    sink: {
      isSupported: () => true,
      speak(text, _volume, onEnd, options) {
        spokenTexts.push(text);
        spokenCalls.push({ text, options });
        pendingEnd = onEnd;
      },
      cancel() {
        cancels += 1;
        pendingEnd = null;
      },
    },
  };
}

function makeSnapshot(overrides: Partial<RaceTelemetrySnapshot> = {}): RaceTelemetrySnapshot {
  return {
    phase: 'RACING_10_LAPS',
    flagStatus: 'GREEN',
    raceClockSec: 12.0,
    phaseClockSec: 12.0,
    countdownSec: 0,
    totalLaps: 10,
    leaderCompletedLaps: 2,
    loopLengthM: 180,
    weatherState: {
      weather: 'clear',
      trackFriction: 0.03,
      windAccelX: 0,
      windAccelZ: 0,
      gustIntensity: 0,
      stormSeverity: 0,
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
        progressM: 417,
        totalLapProgress: 2.31,
        gapToLeaderSec: 0.21,
        lapsDown: 0,
        bestLapMs: 14300,
        lastLapMs: 14300,
        status: 'racing',
        isStuck: false,
        dnfReason: null,
        dnfLap: null,
      },
      {
        code: 'BRA',
        position: 3,
        lap: 3,
        completedLaps: 2,
        checkpointIndex: 0,
        progressM: 390,
        totalLapProgress: 2.16,
        gapToLeaderSec: 1.45,
        lapsDown: 0,
        bestLapMs: 14900,
        lastLapMs: 14900,
        status: 'racing',
        isStuck: false,
        dnfReason: null,
        dnfLap: null,
      },
    ],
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
    ...overrides,
  };
}

function makeFocus(overrides: Partial<CameraFocusContext> = {}): CameraFocusContext {
  return {
    activePov: 'follow_leader',
    broadcastBadge: 'FOLLOW CAM',
    isReplayActive: false,
    replayProgress: 0,
    pipVisible: true,
    pipCorner: 'bottom-right',
    focusedRacerCode: 'IDN',
    visibleRacerCodes: ['IDN', 'JPN'],
    closestVisibleBattle: {
      aheadCode: 'IDN',
      behindCode: 'JPN',
      gapSec: 0.21,
    },
    activeSector: {
      checkpointIndex: 1,
      slopeZone: 'hairpin',
      inConveyorZone: false,
      mountRole: null,
    },
    activeIncident: null,
    ...overrides,
  };
}

describe('Sprint 8 — Camera-Aware English Commentator Engine', () => {
  it('enforces Finish-Current-Utterance-First policy (never cuts off active P3 for incoming P1), orders queue by priority, and allows explicit user abort', () => {
    let nowMs = 10_000;
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Jakarta Harbor Circuit',
      hostLocation: 'Jakarta, Indonesia',
      now: () => nowMs,
      speechSink: mock.sink,
    });

    // Speak P3 line
    expect(
      engine.enqueue({
        text: 'Priority 3 ambient view',
        priority: 3,
        kind: 'camera_pov_flavor',
        pov: 'drone',
      }),
    ).toBe(true);
    expect(engine.getState().currentLine?.priority).toBe(3);
    expect(engine.getState().isSpeaking).toBe(true);

    // P1 queues ahead of P2/P3 WITHOUT cutting off active P3
    nowMs += 200;
    expect(
      engine.enqueue({
        text: 'Priority 1 red flag alert',
        priority: 1,
        kind: 'red_flag',
        pov: 'drone',
      }),
    ).toBe(true);
    expect(mock.cancelCount()).toBe(0);
    expect(engine.getState().currentLine?.text).toBe('Priority 3 ambient view');
    expect(engine.getState().queueDepth).toBe(1);

    // Incoming P2 queues behind P1
    nowMs += 50;
    expect(
      engine.enqueue({
        text: 'Priority 2 lead change',
        priority: 2,
        kind: 'lead_change',
        pov: 'follow_leader',
      }),
    ).toBe(true);
    expect(mock.cancelCount()).toBe(0);
    expect(engine.getState().queueDepth).toBe(2);

    // Complete P3 -> inter-line gap -> P1 speaks next (ahead of P2)
    mock.completeActive();
    nowMs += 300;
    engine.tick(nowMs);
    expect(engine.getState().isSpeaking).toBe(false);

    nowMs += 400;
    engine.tick(nowMs);
    expect(engine.getState().isSpeaking).toBe(true);
    expect(engine.getState().currentLine?.text).toBe('Priority 1 red flag alert');
    expect(engine.getMetrics().midUtteranceAborts).toBe(0);
    expect(engine.getMetrics().completedUtterances).toBe(1);

    // Explicit user abort cancels active utterance cleanly and increments userAborts
    engine.abortForUserAction('quit_to_menu');
    expect(mock.cancelCount()).toBe(1);
    expect(engine.getState().isSpeaking).toBe(false);
    expect(engine.getMetrics().userAborts).toBe(1);
    expect(engine.getMetrics().midUtteranceAborts).toBe(0);
    engine.dispose();
  });

  it('enforces event cooldowns and evicts stale queued lines past TTL', () => {
    let nowMs = 20_000;
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Tokyo Neon Ring',
      hostLocation: 'Tokyo, Japan',
      now: () => nowMs,
      speechSink: mock.sink,
    });

    // First lead change succeeds
    expect(
      engine.enqueue({
        text: 'Lead change 1',
        priority: 2,
        kind: 'lead_change',
        pov: 'follow_leader',
      }),
    ).toBe(true);
    mock.completeActive();

    // Within 3500ms cooldown -> rejected
    nowMs += 1500;
    expect(
      engine.enqueue({
        text: 'Lead change too soon',
        priority: 2,
        kind: 'lead_change',
        pov: 'follow_leader',
      }),
    ).toBe(false);

    // Occupy channel with P1, queue a P3 (TTL 2600ms), then advance past TTL before P1 ends
    nowMs += 3000;
    engine.enqueue({
      text: 'Lights out',
      priority: 1,
      kind: 'lights_out',
      pov: 'follow_leader',
    });
    engine.enqueue({
      text: 'Stale P3 flavor',
      priority: 3,
      kind: 'camera_pov_flavor',
      pov: 'spectator',
    });
    expect(engine.getState().queueDepth).toBe(1);

    nowMs += 3000;
    mock.completeActive();
    nowMs += 700;
    engine.tick(nowMs);

    // Stale P3 should have been evicted rather than spoken late
    expect(mock.spokenTexts).not.toContain('Stale P3 flavor');
    expect(engine.getState().queueDepth).toBe(0);
    engine.dispose();
  });

  it('adapts Priority 3 commentary to CameraFocusContext (3rd-Person season stats, Incident Replay, Trackside duel)', () => {
    let nowMs = 50_000;
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Silverstone Apex',
      hostLocation: 'United Kingdom',
      racerRoster: {
        IDN: 'Raka Putra',
        JPN: 'Haruto Sato',
        BRA: 'Lucas Silva',
      },
      seasonStatsByCode: {
        JPN: {
          rank: 2,
          points: 68,
          wins: 2,
          podiums: 4,
          fastestLaps: 1,
          racesCompleted: 5,
        },
      },
      now: () => nowMs,
      speechSink: mock.sink,
    });

    // 1. Racer 3rd-Person focus -> discusses followed racer's season stats & visible rival
    const snap = makeSnapshot();
    engine.ingestTelemetry(
      snap,
      makeFocus({
        activePov: 'racer_3rd_person',
        focusedRacerCode: 'JPN',
        visibleRacerCodes: ['JPN', 'IDN'],
      }),
    );
    const line1 = engine.getState().currentLine?.text ?? '';
    expect(line1).toContain('Haruto Sato (JPN)');
    expect(line1).toContain('68 points');
    expect(line1).toContain('2 wins');
    expect(line1).toContain('Raka Putra (IDN)');
    mock.completeActive();

    // 2. Incident Replay focus -> describes incident chronology & live PiP leader
    nowMs += 10_000;
    engine.ingestTelemetry(
      snap,
      makeFocus({
        activePov: 'incident_replay',
        isReplayActive: true,
        pipVisible: true,
        activeIncident: {
          kind: 'dnf_oob',
          primaryCode: 'BRA',
          secondaryCodes: [],
          position: [4, 12, 8],
          lap: 3,
          startedAtSec: 12,
        },
      }),
    );
    const line2 = engine.getState().currentLine?.text ?? '';
    expect(line2).toContain('Lucas Silva (BRA)');
    expect(line2).toContain('out of bounds');
    expect(line2).toContain('picture-in-picture');
    expect(line2).toContain('Raka Putra (IDN)');
    mock.completeActive();

    // 3. Trackside sector battle focus -> mentions trackside camera & tight gap
    nowMs += 10_000;
    engine.ingestTelemetry(
      snap,
      makeFocus({
        activePov: 'trackside',
        closestVisibleBattle: {
          aheadCode: 'IDN',
          behindCode: 'JPN',
          gapSec: 0.21,
        },
        activeSector: {
          checkpointIndex: 1,
          slopeZone: 'hairpin',
          inConveyorZone: false,
          mountRole: 'apex_trackside',
        },
      }),
    );
    const line3 = engine.getState().currentLine?.text ?? '';
    expect(line3).toContain('Trackside camera at the tight hairpin');
    expect(line3).toContain('0.21 seconds');
    engine.dispose();
  });
});

describe('Sprint 11 — Duo Personas, Pre-Race Intro & Emotion Intonation Engine', () => {
  it('assigns distinct Kokoro voices/roles to Alex Mercer and Elena Vance across play-by-play vs analysis', () => {
    let nowMs = 5_000;
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Suzuka Marble Dome',
      hostLocation: 'Suzuka, Japan',
      racerRoster: { IDN: 'Raka Putra', JPN: 'Haruto Sato' },
      now: () => nowMs,
      speechSink: mock.sink,
    });

    // Lights out -> Alex Mercer (am_michael, explosive 1.18x)
    engine.enqueue({
      text: 'Lights out!',
      priority: 1,
      kind: 'lights_out',
      pov: 'trackside',
    });
    expect(engine.getState().activeSpeaker?.id).toBe('alex');
    expect(engine.getState().activeSpeaker?.name).toBe('Alex Mercer');
    expect(mock.spokenCalls[0]?.options?.voiceId).toBe(COMMENTATOR_PERSONAS.alex.kokoroVoice);
    expect(mock.spokenCalls[0]?.options?.speed).toBeCloseTo(1.18, 2);
    mock.completeActive();

    // Yellow flag -> Elena Vance (af_heart, urgent 1.13x)
    nowMs += 1_000;
    engine.tick(nowMs);
    engine.enqueue({
      text: 'Yellow flag in Sector 2!',
      priority: 2,
      kind: 'yellow_flag_emergency',
      pov: 'incident_replay',
    });
    expect(engine.getState().activeSpeaker?.id).toBe('elena');
    expect(engine.getState().activeSpeaker?.name).toBe('Elena Vance');
    expect(mock.spokenCalls[1]?.options?.voiceId).toBe(COMMENTATOR_PERSONAS.elena.kokoroVoice);
    expect(mock.spokenCalls[1]?.options?.speed).toBeCloseTo(1.13, 2);
    engine.dispose();
  });

  it('produces pre-race TRACK_INTRO duo commentary covering circuit, weather condition, and championship contenders', () => {
    const weathers: ReadonlyArray<{ readonly weather: LiveWeatherType; readonly keyword: RegExp }> = [
      { weather: 'clear', keyword: /Clear skies/i },
      { weather: 'rain', keyword: /Rain is falling/i },
      { weather: 'windy', keyword: /Windy crosswinds/i },
      { weather: 'storm', keyword: /Severe Storm/i },
    ];

    for (const entry of weathers) {
      let nowMs = 1_000;
      const mock = createMockSpeechSink();
      const engine = createCommentatorEngine({
        trackName: 'Monaco Skyway',
        hostLocation: 'Monte Carlo',
        racerRoster: { IDN: 'Raka Putra', JPN: 'Haruto Sato' },
        seasonStatsByCode: {
          IDN: { rank: 1, points: 92, wins: 4, podiums: 5, fastestLaps: 2, racesCompleted: 6 },
          JPN: { rank: 2, points: 78, wins: 2, podiums: 4, fastestLaps: 1, racesCompleted: 6 },
        },
        now: () => nowMs,
        speechSink: mock.sink,
      });

      const introSnap = makeSnapshot({
        phase: 'TRACK_INTRO',
        raceClockSec: 0,
        phaseClockSec: 0.2,
        weatherState: {
          weather: entry.weather,
          trackFriction: 0.03,
          windAccelX: 0,
          windAccelZ: 0,
          gustIntensity: 0,
          stormSeverity: 0,
          extremeStormDurationSec: 0,
          shouldTriggerRedFlag: false,
        },
      });

      engine.ingestTelemetry(
        introSnap,
        makeFocus({ activePov: 'drone', broadcastBadge: 'HELI CAM' }),
      );

      // Line 1: Alex Mercer intro welcome
      expect(engine.getState().currentLine?.speaker).toBe('alex');
      expect(engine.getState().currentLine?.text).toContain('Alex Mercer');
      expect(engine.getState().currentLine?.text).toContain('Elena Vance');
      expect(engine.getState().currentLine?.text).toContain('Monaco Skyway');
      expect(engine.getState().queueDepth).toBe(1);

      // Complete Alex's line and advance past inter-line gap -> Elena speaks weather & contenders
      mock.completeActive();
      nowMs += 700;
      engine.tick(nowMs);

      expect(engine.getState().currentLine?.speaker).toBe('elena');
      const elenaText = engine.getState().currentLine?.text ?? '';
      expect(elenaText).toMatch(entry.keyword);
      expect(elenaText).toContain('Raka Putra (IDN)');
      expect(elenaText).toContain('92 points');
      engine.dispose();
    }
  });

  it('maps all 5 commentary emotions to dynamic speed and pitch prosody profiles', () => {
    const expected: ReadonlyArray<{ readonly emotion: CommentaryEmotion; readonly speed: number }> = [
      { emotion: 'calm', speed: 0.95 },
      { emotion: 'analytical', speed: 1.0 },
      { emotion: 'excited', speed: 1.09 },
      { emotion: 'urgent', speed: 1.13 },
      { emotion: 'explosive', speed: 1.18 },
    ];

    for (const item of expected) {
      const profile = resolveEmotionProsody(item.emotion);
      expect(profile.speed).toBe(item.speed);
      expect(profile.interLineGapMs).toBeGreaterThan(300);
      expect(profile.interLineGapMs).toBeLessThan(700);
    }
  });
});

describe('Sprint 19 — Anti-Repetition Ring Buffer, Rich Banter Catalog & Speech-Completion Guard', () => {
  it('provides 10+ distinct dialogue variations across every required broadcast category', () => {
    const categories = Object.entries(COMMENTARY_TEMPLATE_CATEGORIES);
    expect(categories.length).toBeGreaterThanOrEqual(7);
    for (const [, list] of categories) {
      expect(list.length).toBeGreaterThanOrEqual(10);
      const uniqueIds = new Set(list.map((entry) => entry.id));
      expect(uniqueIds.size).toBe(list.length);
    }
  });

  it('enforces 15-template Anti-Repetition History Ring Buffer before allowing a templateId to repeat', () => {
    expect(TEMPLATE_HISTORY_RING_SIZE).toBe(15);
    let nowMs = 10_000;
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Monza Marble Circuit',
      hostLocation: 'Monza, Italy',
      now: () => nowMs,
      speechSink: mock.sink,
    });

    // Speak tpl-01
    expect(
      engine.enqueue({
        text: 'Line 1',
        templateId: 'tpl-01',
        priority: 3,
        kind: 'camera_pov_flavor',
        pov: 'follow_leader',
      }),
    ).toBe(true);
    mock.completeActive();
    nowMs += 6_000;
    engine.tick(nowMs);

    // Repeating tpl-01 immediately is blocked by the 15-item ring buffer
    expect(
      engine.enqueue({
        text: 'Line 1 repeat',
        templateId: 'tpl-01',
        priority: 3,
        kind: 'camera_pov_flavor',
        pov: 'follow_leader',
      }),
    ).toBe(false);

    // Speak 15 more distinct templates (tpl-02 .. tpl-16) to rotate tpl-01 out of the ring buffer
    for (let i = 2; i <= 16; i += 1) {
      const tplId = `tpl-${String(i).padStart(2, '0')}`;
      expect(
        engine.enqueue({
          text: `Line ${i}`,
          templateId: tplId,
          priority: 3,
          kind: 'camera_pov_flavor',
          pov: 'follow_leader',
        }),
      ).toBe(true);
      mock.completeActive();
      nowMs += 6_000;
      engine.tick(nowMs);
    }

    expect(engine.getRecentTemplateIds()).toHaveLength(15);
    expect(engine.getRecentTemplateIds()).not.toContain('tpl-01');

    // Now tpl-01 is eligible again!
    expect(
      engine.enqueue({
        text: 'Line 1 eligible again',
        templateId: 'tpl-01',
        priority: 3,
        kind: 'camera_pov_flavor',
        pov: 'follow_leader',
      }),
    ).toBe(true);
    engine.dispose();
  });

  it('waits cleanly via waitForCurrentSpeechToFinish(maxWaitMs) until speech completes or maxWaitMs elapses', async () => {
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Spa-Francorchamps Marble',
      hostLocation: 'Belgium',
      speechSink: mock.sink,
    });

    // Idle resolves immediately
    await expect(engine.waitForCurrentSpeechToFinish(5000)).resolves.toBeUndefined();

    // While speaking, promise remains pending until completeActive() fires
    engine.enqueue({
      text: 'Lights out and away we go!',
      priority: 1,
      kind: 'lights_out',
      pov: 'trackside',
    });
    expect(engine.getState().isSpeaking).toBe(true);

    let resolved = false;
    const waitPromise = engine.waitForCurrentSpeechToFinish(6000).then(() => {
      resolved = true;
    });

    await Promise.resolve();
    expect(resolved).toBe(false);

    mock.completeActive();
    await waitPromise;
    expect(resolved).toBe(true);

    // Fallback timeout resolves cleanly if speech never terminates
    vi.useFakeTimers();
    try {
      await vi.advanceTimersByTimeAsync(700);
      engine.tick(Date.now());
      engine.enqueue({
        text: 'Chequered flag!',
        priority: 1,
        kind: 'race_winner',
        pov: 'finish_cam',
      });
      expect(engine.getState().isSpeaking).toBe(true);
      let timedOut = false;
      const timeoutPromise = engine.waitForCurrentSpeechToFinish(1500).then(() => {
        timedOut = true;
      });
      await vi.advanceTimersByTimeAsync(1400);
      expect(timedOut).toBe(false);
      await vi.advanceTimersByTimeAsync(150);
      await timeoutPromise;
      expect(timedOut).toBe(true);
    } finally {
      vi.useRealTimers();
      engine.dispose();
    }
  });

  it('resolves waitForCurrentSpeechToFinish immediately on mute, TTS error, or dispose without stalling', async () => {
    // 1. Mute resolves active wait immediately
    const mockMute = createMockSpeechSink();
    const muteEngine = createCommentatorEngine({
      trackName: 'Monza Marble GP',
      hostLocation: 'Italy',
      speechSink: mockMute.sink,
    });
    muteEngine.enqueue({
      text: 'Important transition commentary line',
      priority: 1,
      kind: 'lights_out',
      pov: 'trackside',
    });
    expect(muteEngine.getState().isSpeaking).toBe(true);
    let muteResolved = false;
    const muteWait = muteEngine.waitForCurrentSpeechToFinish(6000).then(() => {
      muteResolved = true;
    });
    muteEngine.setMuted(true);
    await muteWait;
    expect(muteResolved).toBe(true);
    expect(muteEngine.getState().isSpeaking).toBe(false);
    await expect(muteEngine.waitForCurrentSpeechToFinish(6000)).resolves.toBeUndefined();
    muteEngine.dispose();

    // 2. Synchronous speechSink.speak() throw does not wedge isSpeaking or stall wait
    const brokenSink: CommentatorSpeechSink = {
      isSupported: () => true,
      speak: () => {
        throw new Error('TTS backend crashed');
      },
      cancel: vi.fn(),
    };
    const errEngine = createCommentatorEngine({
      trackName: 'Monza Marble GP',
      hostLocation: 'Italy',
      speechSink: brokenSink,
    });
    errEngine.enqueue({
      text: 'This throws inside speak()',
      priority: 1,
      kind: 'lights_out',
      pov: 'trackside',
    });
    expect(errEngine.getState().isSpeaking).toBe(false);
    await expect(errEngine.waitForCurrentSpeechToFinish(6000)).resolves.toBeUndefined();
    errEngine.dispose();

    // 3. Dispose (tab close / unmount) resolves pending waiter immediately
    const mockDispose = createMockSpeechSink();
    const disposeEngine = createCommentatorEngine({
      trackName: 'Monza Marble GP',
      hostLocation: 'Italy',
      speechSink: mockDispose.sink,
    });
    disposeEngine.enqueue({
      text: 'Unmounting mid-sentence',
      priority: 1,
      kind: 'race_winner',
      pov: 'finish_cam',
    });
    expect(disposeEngine.getState().isSpeaking).toBe(true);
    let disposeResolved = false;
    const disposeWait = disposeEngine.waitForCurrentSpeechToFinish(6000).then(() => {
      disposeResolved = true;
    });
    disposeEngine.dispose();
    await disposeWait;
    expect(disposeResolved).toBe(true);
  });
});

describe('Sprint 23 — Stale-Event TTL, Subtitle-Audio Sync, 2–5s Pacing & Hard Transition Guard', () => {
  it('discards stale events past 2500ms TTL on enqueue and from queue before speaking', () => {
    expect(STALE_EVENT_TTL_MS).toBe(2500);
    let nowMs = 30_000;
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Jakarta Harbor Circuit',
      hostLocation: 'Jakarta, Indonesia',
      now: () => nowMs,
      speechSink: mock.sink,
    });

    // Reject event that is already older than 2500ms on arrival
    expect(
      engine.enqueue({
        text: 'Old overtake from 3 seconds ago',
        priority: 2,
        kind: 'lead_change',
        pov: 'follow_leader',
        eventTimestampMs: nowMs - 2600,
      }),
    ).toBe(false);

    // Occupy active speaker with P1, queue P2 event, advance > 2500ms, verify P2 is discarded
    expect(
      engine.enqueue({
        text: 'Active P1 call',
        priority: 1,
        kind: 'lights_out',
        pov: 'trackside',
      }),
    ).toBe(true);

    expect(
      engine.enqueue({
        text: 'Queued P2 lead change',
        priority: 2,
        kind: 'lead_change',
        pov: 'follow_leader',
      }),
    ).toBe(true);
    expect(engine.getState().queueDepth).toBe(1);

    nowMs += 2600;
    mock.completeActive();
    nowMs += 600;
    engine.tick(nowMs);

    expect(mock.spokenTexts).not.toContain('Queued P2 lead change');
    expect(engine.getState().queueDepth).toBe(0);
    engine.dispose();
  });

  it('synchronizes subtitle visibility with async audio playback start callback', () => {
    let nowMs = 10_000;
    let activeOptions: SpeechSynthesisOptions | undefined;
    const endCallbacks: Array<() => void> = [];

    const asyncSink: CommentatorSpeechSink = {
      isSupported: () => true,
      supportsPlaybackStartCallback: () => true,
      speak(_text, _vol, onEnd, opts) {
        activeOptions = opts;
        endCallbacks.push(onEnd);
      },
      cancel: vi.fn(),
    };

    const engine = createCommentatorEngine({
      trackName: 'Tokyo Neon Ring',
      hostLocation: 'Tokyo, Japan',
      now: () => nowMs,
      speechSink: asyncSink,
    });

    engine.enqueue({
      text: 'Lights out in Tokyo!',
      priority: 1,
      kind: 'lights_out',
      pov: 'drone',
    });

    // Synthesizing in worker: speaking flag is active, subtitle stays hidden until PCM playback starts
    expect(engine.getState().isSpeaking).toBe(true);
    expect(engine.getState().currentLine).toBeNull();

    // Audio playback begins -> subtitle appears immediately in sync
    activeOptions?.onPlaybackStart?.();
    expect(engine.getState().currentLine?.text).toBe('Lights out in Tokyo!');

    endCallbacks.shift()?.();
    expect(engine.getState().isSpeaking).toBe(false);
    engine.dispose();
  });

  it('maintains 2–5s natural pacing cadence and never repeats catalog template IDs within a race', () => {
    expect(MIN_PACING_GAP_MS).toBe(2000);
    expect(MAX_PACING_GAP_MS).toBe(5000);

    let nowMs = 100_000;
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Alpine Glacier Loop',
      hostLocation: 'Zermatt, Switzerland',
      biomeLabel: 'Alpine Snow',
      now: () => nowMs,
      speechSink: mock.sink,
    });

    const snap = makeSnapshot({
      phase: 'RACING_10_LAPS',
      fastestLapCode: 'IDN',
      fastestLapMs: 13_890,
    });
    const focus = makeFocus({
      activePov: 'drone',
      closestVisibleBattle: null,
      activeSector: {
        checkpointIndex: 2,
        slopeZone: 'banked_sweeper',
        inConveyorZone: false,
        mountRole: null,
      },
    });

    // First line starts immediately
    engine.ingestTelemetry(snap, focus);
    expect(mock.spokenTexts).toHaveLength(1);
    mock.completeActive();

    // At +1500ms after speech end (< 2000ms min pacing), no new ambient banter triggers yet
    nowMs += 1500;
    engine.tick(nowMs);
    engine.ingestTelemetry(snap, focus);
    expect(mock.spokenTexts).toHaveLength(1);

    // Advance through 25 banter cycles with 5200ms steps -> every cycle speaks & zero template IDs repeat
    for (let i = 0; i < 25; i += 1) {
      nowMs += 5200;
      engine.tick(nowMs);
      engine.ingestTelemetry(
        makeSnapshot({
          phase: 'RACING_10_LAPS',
          leaderCompletedLaps: (i % 9) + 1,
        }),
        focus,
      );
      mock.completeActive();
    }

    const usedIds = engine.getUsedTemplateIds();
    expect(usedIds.length).toBeGreaterThanOrEqual(20);
    expect(new Set(usedIds).size).toBe(usedIds.length);
    engine.dispose();
  });

  it('waits for active speech plus 2000ms buffer in waitForSpeechFinishWithBuffer(2000, 7000)', async () => {
    vi.useFakeTimers();
    const mock = createMockSpeechSink();
    const engine = createCommentatorEngine({
      trackName: 'Monza Marble GP',
      hostLocation: 'Italy',
      speechSink: mock.sink,
    });

    engine.enqueue({
      text: 'Final corner showdown!',
      priority: 1,
      kind: 'final_lap',
      pov: 'finish_cam',
    });

    let done = false;
    const guardPromise = engine.waitForSpeechFinishWithBuffer(2000, 7000).then(() => {
      done = true;
    });

    // Complete active speech after 500ms -> guard must still wait for 2000ms buffer
    await vi.advanceTimersByTimeAsync(500);
    mock.completeActive();
    await Promise.resolve();
    expect(done).toBe(false);

    // At +1800ms after completion, still buffering
    await vi.advanceTimersByTimeAsync(1800);
    expect(done).toBe(false);

    // At +2000ms after completion, resolves cleanly
    await vi.advanceTimersByTimeAsync(250);
    await guardPromise;
    expect(done).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    engine.dispose();
  });

  it('uses Local LLM line when ready and falls back to Composable Phrase Engine on null or disabled', async () => {
    let nowMs = 60_000;
    const mock = createMockSpeechSink();

    let llmEnabled = true;
    const generateLineMock = vi
      .fn<LlmCommentatorEngine['generateLine']>()
      .mockResolvedValueOnce({
        text: 'Raka Putra nails the harbor chicane while Haruto Sato hunts in his slipstream!',
        elapsedMs: 1200,
      })
      .mockResolvedValueOnce(null);

    const mockLlm: LlmCommentatorEngine = {
      initialize: vi.fn(async () => ({
        status: 'ready' as const,
        backend: 'wasm' as const,
        progressPercent: 100,
        message: 'ready',
      })),
      generateLine: generateLineMock,
      isReady: () => llmEnabled,
      isEnabled: () => llmEnabled,
      setEnabled: (next) => {
        llmEnabled = next;
      },
      getProgress: () => ({
        status: llmEnabled ? 'ready' : 'disabled',
        backend: llmEnabled ? 'wasm' : 'none',
        progressPercent: llmEnabled ? 100 : 0,
        message: '',
      }),
      cancelPending: vi.fn(),
      dispose: vi.fn(),
    };

    const engine = createCommentatorEngine({
      trackName: 'Jakarta Harbor Circuit',
      hostLocation: 'Jakarta, Indonesia',
      biomeLabel: 'Coastal Tropical Harbor',
      llmEngine: mockLlm,
      localAiEnabled: true,
      now: () => nowMs,
      speechSink: mock.sink,
    });

    const snap = makeSnapshot({ phase: 'RACING_10_LAPS' });
    const focus = makeFocus({ activePov: 'drone', closestVisibleBattle: null });

    // Cycle 0 (even banterCursor) -> Composable Phrase Engine
    engine.ingestTelemetry(snap, focus);
    expect(mock.spokenTexts).toHaveLength(1);
    mock.completeActive();

    // Cycle 1 (odd banterCursor) -> Local LLM generates fresh commentary
    nowMs += 5500;
    engine.tick(nowMs);
    engine.ingestTelemetry(snap, focus);
    await Promise.resolve();
    await Promise.resolve();

    expect(generateLineMock).toHaveBeenCalledTimes(1);
    expect(mock.spokenTexts[1]).toBe(
      'Raka Putra nails the harbor chicane while Haruto Sato hunts in his slipstream!',
    );
    mock.completeActive();

    // Advance two cycles so odd banterCursor hits LLM returning null -> seamlessly falls back to Composable Phrase Engine
    nowMs += 5500;
    engine.tick(nowMs);
    engine.ingestTelemetry(snap, focus);
    mock.completeActive();

    nowMs += 5500;
    engine.tick(nowMs);
    engine.ingestTelemetry(snap, focus);
    await Promise.resolve();
    await Promise.resolve();

    expect(generateLineMock).toHaveBeenCalledTimes(2);
    expect(mock.spokenTexts.length).toBeGreaterThanOrEqual(4);
    engine.dispose();
  });
});
