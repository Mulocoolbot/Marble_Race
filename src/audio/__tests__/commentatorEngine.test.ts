// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createCommentatorEngine,
  type CommentatorSpeechSink,
} from '../commentatorEngine';
import type { CameraFocusContext } from '../../racing3d/cameraManager';
import type { RaceTelemetrySnapshot } from '../../racing3d/raceController';

interface MockSpeechController {
  readonly sink: CommentatorSpeechSink;
  readonly spokenTexts: string[];
  readonly cancelCount: () => number;
  completeActive(): void;
}

function createMockSpeechSink(): MockSpeechController {
  const spokenTexts: string[] = [];
  let cancels = 0;
  let pendingEnd: (() => void) | null = null;

  return {
    spokenTexts,
    cancelCount: () => cancels,
    completeActive() {
      const cb = pendingEnd;
      pendingEnd = null;
      cb?.();
    },
    sink: {
      isSupported: () => true,
      speak(text, _volume, onEnd) {
        spokenTexts.push(text);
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
  it('enforces priority preemption (P1 interrupts P3, P1 never interrupts P1) and anti-overlap gap', () => {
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

    // P1 immediately preempts active P3
    nowMs += 200;
    expect(
      engine.enqueue({
        text: 'Priority 1 red flag alert',
        priority: 1,
        kind: 'red_flag',
        pov: 'drone',
      }),
    ).toBe(true);
    expect(mock.cancelCount()).toBe(1);
    expect(engine.getState().currentLine?.text).toBe('Priority 1 red flag alert');

    // Another P1 must wait in queue rather than cutting off active P1
    nowMs += 100;
    expect(
      engine.enqueue({
        text: 'Priority 1 race winner',
        priority: 1,
        kind: 'race_winner',
        pov: 'drone',
      }),
    ).toBe(true);
    expect(engine.getState().currentLine?.text).toBe('Priority 1 red flag alert');
    expect(engine.getState().queueDepth).toBe(1);

    // Complete first P1: still blocked during 600ms inter-line gap
    mock.completeActive();
    nowMs += 300;
    engine.tick(nowMs);
    expect(engine.getState().isSpeaking).toBe(false);

    // After inter-line gap, queued P1 speaks
    nowMs += 400;
    engine.tick(nowMs);
    expect(engine.getState().isSpeaking).toBe(true);
    expect(engine.getState().currentLine?.text).toBe('Priority 1 race winner');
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
