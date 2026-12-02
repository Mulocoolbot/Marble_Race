// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createCameraDirector,
  findTop5TightDuel,
  getBroadcastPovBadge,
  type CameraDirectorInput,
} from '../cameraDirector';
import type { MarbleLeaderboardEntry } from '../raceController';

function makeEntry(
  code: string,
  position: number,
  gapToLeaderSec: number | null,
  status: 'racing' | 'dnf' = 'racing',
): MarbleLeaderboardEntry {
  return {
    code,
    position,
    lap: 3,
    completedLaps: 2,
    checkpointIndex: 1,
    progressM: 400 - position * 5,
    totalLapProgress: 2.3,
    gapToLeaderSec,
    lapsDown: 0,
    bestLapMs: 14000,
    lastLapMs: 14000,
    status,
    isStuck: false,
    dnfReason: null,
    dnfLap: null,
  };
}

function makeInput(overrides: Partial<CameraDirectorInput> = {}): CameraDirectorInput {
  return {
    nowSec: 20,
    phase: 'RACING_10_LAPS',
    raceClockSec: 15,
    phaseClockSec: 15,
    leaderCompletedLaps: 2,
    totalLaps: 10,
    leaderSampleT: 0.45,
    leaderboard: [
      makeEntry('IDN', 1, 0),
      makeEntry('JPN', 2, 0.85),
      makeEntry('BRA', 3, 1.9),
      makeEntry('AUS', 4, 2.7),
      makeEntry('GBR', 5, 3.8),
      makeEntry('USA', 6, 4.05),
    ],
    isReplayActive: false,
    replayAvailable: true,
    hasPendingIncident: false,
    activeIncident: null,
    ...overrides,
  };
}

describe('Sprint 11 — AI Broadcast Camera Director', () => {
  it('maps all 6 POV modes to MotoGP-style read-only broadcast badges', () => {
    expect(getBroadcastPovBadge('drone')).toBe('HELI CAM');
    expect(getBroadcastPovBadge('racer_3rd_person')).toBe('ONBOARD');
    expect(getBroadcastPovBadge('trackside')).toBe('TRACKSIDE');
    expect(getBroadcastPovBadge('spectator')).toBe('GRANDSTAND');
    expect(getBroadcastPovBadge('follow_leader')).toBe('FOLLOW CAM');
    expect(getBroadcastPovBadge('incident_replay')).toBe('REPLAY');
    expect(getBroadcastPovBadge('follow_leader', true)).toBe('REPLAY');
  });

  it('directs TRACK_INTRO to Drone Flyover and Start/Early Lap 1 to Trackside -> Follow Leader', () => {
    const director = createCameraDirector();

    const intro = director.evaluate(
      makeInput({
        nowSec: 1.0,
        phase: 'TRACK_INTRO',
        raceClockSec: 0,
        phaseClockSec: 1.0,
        leaderCompletedLaps: 0,
      }),
    );
    expect(intro.pov).toBe('drone');
    expect(intro.broadcastBadge).toBe('HELI CAM');
    expect(intro.reason).toBe('track_intro_flyover');

    const gridReady = director.evaluate(
      makeInput({
        nowSec: 12.0,
        phase: 'GRID_READY',
        raceClockSec: 0,
        phaseClockSec: 1.0,
        leaderCompletedLaps: 0,
      }),
    );
    expect(gridReady.pov).toBe('trackside');
    expect(gridReady.broadcastBadge).toBe('TRACKSIDE');

    const startGrid = director.evaluate(
      makeInput({
        nowSec: 15.0,
        phase: 'RACING_10_LAPS',
        raceClockSec: 1.5,
        phaseClockSec: 1.5,
        leaderCompletedLaps: 0,
      }),
    );
    expect(startGrid.pov).toBe('trackside');
    expect(startGrid.reason).toBe('race_start_grid');

    const earlyLap1 = director.evaluate(
      makeInput({
        nowSec: 20.0,
        phase: 'RACING_10_LAPS',
        raceClockSec: 6.5,
        phaseClockSec: 6.5,
        leaderCompletedLaps: 0,
      }),
    );
    expect(earlyLap1.pov).toBe('follow_leader');
    expect(earlyLap1.reason).toBe('lap1_pack');
  });

  it('cuts to 3rd-Person/Trackside for 4-6s on tight Top-5 duels (< 0.4s) and ignores gaps outside Top 5', () => {
    // Only P5 vs P6 is tight (0.25s) -> outside top 5 so ignored
    const outsideTop5 = findTop5TightDuel(makeInput().leaderboard, 0.4);
    expect(outsideTop5).toBeNull();

    const director = createCameraDirector();
    // Establish base follow_leader shot at t=20
    const base = director.evaluate(makeInput({ nowSec: 20, raceClockSec: 15 }));
    expect(base.pov).toBe('follow_leader');

    // Tight duel appears at t=22 (within 4.5s cooldown) -> stays on follow_leader (no dizzying rapid cut)
    const duelLb = [
      makeEntry('IDN', 1, 0),
      makeEntry('JPN', 2, 0.24),
      makeEntry('BRA', 3, 1.5),
      makeEntry('AUS', 4, 2.4),
      makeEntry('GBR', 5, 3.2),
    ];
    const duringCooldown = director.evaluate(
      makeInput({ nowSec: 22, raceClockSec: 17, leaderboard: duelLb }),
    );
    expect(duringCooldown.pov).toBe('follow_leader');

    // Once cooldown expires (t=25) -> cuts to ONBOARD behind chasing racer JPN
    const duelCut = director.evaluate(
      makeInput({ nowSec: 25, raceClockSec: 20, leaderboard: duelLb }),
    );
    expect(duelCut.pov).toBe('racer_3rd_person');
    expect(duelCut.broadcastBadge).toBe('ONBOARD');
    expect(duelCut.targetRacerCode).toBe('JPN');

    // Holds duel shot at t=28 (3s elapsed, even if gap widens slightly)
    const duelHold = director.evaluate(
      makeInput({ nowSec: 28, raceClockSec: 23 }),
    );
    expect(duelHold.pov).toBe('racer_3rd_person');

    // After duel hold expires (t=31, 6s elapsed) -> returns to follow_leader
    const afterDuel = director.evaluate(
      makeInput({ nowSec: 31, raceClockSec: 26 }),
    );
    expect(afterDuel.pov).toBe('follow_leader');

    // Next tight duel after cooldown alternates to Trackside
    const secondDuelCut = director.evaluate(
      makeInput({ nowSec: 36, raceClockSec: 31, leaderboard: duelLb }),
    );
    expect(secondDuelCut.pov).toBe('trackside');
    expect(secondDuelCut.targetRacerCode).toBe('IDN');
  });

  it('immediately triggers Incident Replay on Yellow Flag / DNF / Crash and locks Final Lap to Follow / Finish Trackside', () => {
    const director = createCameraDirector();
    director.evaluate(makeInput({ nowSec: 20, raceClockSec: 15 }));

    // Urgent Yellow Flag incident immediately overrides cooldown
    const incidentDecision = director.evaluate(
      makeInput({
        nowSec: 21,
        raceClockSec: 16,
        hasPendingIncident: true,
        replayAvailable: true,
        activeIncident: {
          kind: 'yellow_flag',
          primaryCode: 'BRA',
          secondaryCodes: [],
          position: [1, 2, 3],
          lap: 3,
          startedAtSec: 16,
        },
      }),
    );
    expect(incidentDecision.pov).toBe('incident_replay');
    expect(incidentDecision.broadcastBadge).toBe('REPLAY');
    expect(incidentDecision.shouldTriggerReplay).toBe(true);
    expect(incidentDecision.targetRacerCode).toBe('BRA');

    // Final Lap (completed 9 of 10): locks to Follow Leader on circuit, Trackside near finish line
    const finalLapMid = director.evaluate(
      makeInput({
        nowSec: 45,
        raceClockSec: 40,
        leaderCompletedLaps: 9,
        totalLaps: 10,
        leaderSampleT: 0.5,
      }),
    );
    expect(finalLapMid.pov).toBe('follow_leader');
    expect(finalLapMid.reason).toBe('final_lap_lock');

    const finalLapFinish = director.evaluate(
      makeInput({
        nowSec: 50,
        raceClockSec: 45,
        leaderCompletedLaps: 9,
        totalLaps: 10,
        leaderSampleT: 0.92,
      }),
    );
    expect(finalLapFinish.pov).toBe('trackside');
    expect(finalLapFinish.reason).toBe('finish_line_trackside');
  });

  it('periodically inserts Grandstand and Drone cutaways while enforcing minimum cooldown', () => {
    const director = createCameraDirector({
      minCutCooldownSec: 4.5,
      cutawayIntervalSec: 10.0,
      cutawayHoldSec: 4.6,
    });

    // Establish race start -> follow_leader at t=15
    expect(director.evaluate(makeInput({ nowSec: 15, raceClockSec: 10 })).pov).toBe('follow_leader');

    // At t=26 (> 10s since race start & > 4.5s cooldown) -> Grandstand cutaway
    const grandstand = director.evaluate(makeInput({ nowSec: 26, raceClockSec: 21 }));
    expect(grandstand.pov).toBe('spectator');
    expect(grandstand.broadcastBadge).toBe('GRANDSTAND');

    // At t=28 (< 4.5s cooldown) -> still holds Grandstand
    expect(director.evaluate(makeInput({ nowSec: 28, raceClockSec: 23 })).pov).toBe('spectator');

    // At t=31 (> 4.6s cutawayHoldSec) -> returns to Follow Leader
    expect(director.evaluate(makeInput({ nowSec: 31, raceClockSec: 26 })).pov).toBe('follow_leader');

    // At t=37 (> 10s since last cutaway at 26 & > 4.5s cooldown) -> Drone cutaway
    const drone = director.evaluate(makeInput({ nowSec: 37, raceClockSec: 32 }));
    expect(drone.pov).toBe('drone');
    expect(drone.broadcastBadge).toBe('HELI CAM');
  });
});
