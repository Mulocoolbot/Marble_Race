import { describe, expect, it, vi } from 'vitest';
import { createLive3DRaceAdapter } from '../raceAdapter';
import { createMockRaceAdapter, simulateMockRace } from '../mockRaceSimulator';
import { calculateRacePoints } from '../scoring';

const SAMPLE_PARTICIPANTS = [
  'IDN',
  'JPN',
  'KOR',
  'THA',
  'VNM',
  'MYS',
  'SGP',
  'PHL',
  'IND',
  'CHN',
  'AUS',
  'NZL',
  'BRA',
  'ARG',
  'FRA',
  'DEU',
] as const;

describe('mockRaceSimulator', () => {
  it('produces deterministic, valid RaceResultInput for normal race and partitions all participants', () => {
    const first = simulateMockRace(SAMPLE_PARTICIPANTS, 10, { seed: 'race-1' });
    const second = simulateMockRace(SAMPLE_PARTICIPANTS, 10, { seed: 'race-1' });

    expect(first).toEqual(second);
    expect(first.redFlagged).toBe(false);
    expect(first.lapsCompleted).toBe(10);
    expect(first.totalLaps).toBe(10);
    expect(first.fastestLapCode).not.toBeNull();

    const combined = [...first.finishOrder, ...first.dnfCodes];
    expect(combined).toHaveLength(SAMPLE_PARTICIPANTS.length);
    expect(new Set(combined)).toEqual(new Set(SAMPLE_PARTICIPANTS));
  });

  it('supports Red Flag <3 laps yielding zero point scale', () => {
    const result = simulateMockRace(SAMPLE_PARTICIPANTS, 10, {
      seed: 'rf-zero',
      scenario: 'red_flag_under_3',
      dnfCount: 1,
    });

    expect(result.redFlagged).toBe(true);
    expect(result.lapsCompleted).toBe(2);
    expect(result.dnfCodes).toHaveLength(1);
    expect(result.finishOrder).toHaveLength(SAMPLE_PARTICIPANTS.length - 1);

    const scored = calculateRacePoints(16, result);
    expect(scored.pointScale).toBe('zero');
    expect(Object.values(scored.pointsAwarded).every((pts) => pts === 0)).toBe(true);
  });

  it('supports Red Flag <50% laps yielding half points including exact .5 values', () => {
    const result = simulateMockRace(SAMPLE_PARTICIPANTS, 10, {
      seed: 'rf-half',
      scenario: 'red_flag_under_half',
      dnfCount: 0,
    });

    expect(result.redFlagged).toBe(true);
    expect(result.lapsCompleted).toBe(4);

    const scored = calculateRacePoints(16, result);
    expect(scored.pointScale).toBe('half');
    expect(scored.pointsAwarded[result.finishOrder[0]!]).toBe(12.5);
    expect(scored.pointsAwarded[result.finishOrder[1]!]).toBe(10);
    expect(scored.pointsAwarded[result.finishOrder[3]!]).toBe(6.5);
  });

  it('supports Red Flag >=50% laps yielding full points', () => {
    const result = simulateMockRace(SAMPLE_PARTICIPANTS, 10, {
      seed: 'rf-full',
      scenario: 'red_flag_over_half',
      dnfCount: 0,
    });

    expect(result.redFlagged).toBe(true);
    expect(result.lapsCompleted).toBe(5);

    const scored = calculateRacePoints(16, result);
    expect(scored.pointScale).toBe('full');
    expect(scored.pointsAwarded[result.finishOrder[0]!]).toBe(25);
  });

  it('adapts RaceExecutionRequest via createMockRaceAdapter (quick_sim) and respects AbortSignal', async () => {
    const adapter = createMockRaceAdapter({ seed: 'adapter-seed' });
    expect(adapter.mode).toBe('quick_sim');

    const raceRequest = {
      seasonId: 'season-1',
      race: {
        id: 'gs-asia-A-r1',
        globalRound: 1,
        stage: 'group_stage' as const,
        groupId: 'asia-A',
        regionId: 'asia' as const,
        stageRound: 1,
        gridSize: 16,
        participantCodes: [...SAMPLE_PARTICIPANTS],
      },
      totalLaps: 10,
      scenario: 'normal' as const,
    };

    const output = await adapter.runRace(raceRequest);
    expect(output.lapsCompleted).toBe(10);
    expect([...output.finishOrder, ...output.dnfCodes]).toHaveLength(16);
    expect(output.trackId).toBeDefined();
    expect(output.weather).toBeDefined();
    expect(output.qualifyingGrid).toHaveLength(16);
    expect(output.fastestLapMs).toBeGreaterThan(0);

    const controller = new AbortController();
    controller.abort();
    await expect(adapter.runRace(raceRequest, controller.signal)).rejects.toThrow(/aborted/i);
  });

  it('supports live_3d async race bridge with external result submission and AbortSignal cancellation', async () => {
    const onRaceStart = vi.fn();
    const bridge = createLive3DRaceAdapter({ onRaceStart });
    expect(bridge.adapter.mode).toBe('live_3d');

    const raceRequest = {
      seasonId: 'season-live',
      race: {
        id: 'wc-r1',
        globalRound: 59,
        stage: 'world_championship' as const,
        groupId: 'world_championship',
        stageRound: 1,
        gridSize: 16,
        participantCodes: [...SAMPLE_PARTICIPANTS],
      },
      totalLaps: 10,
    };

    const racePromise = bridge.adapter.runRace(raceRequest);
    expect(onRaceStart).toHaveBeenCalledWith(raceRequest);
    expect(bridge.getPendingRequest()).toEqual(raceRequest);

    const submitted = {
      finishOrder: [...SAMPLE_PARTICIPANTS].slice(0, 15),
      dnfCodes: [SAMPLE_PARTICIPANTS[15]!],
      fastestLapCode: SAMPLE_PARTICIPANTS[0]!,
      lapsCompleted: 10,
      totalLaps: 10,
      redFlagged: false,
      trackId: 'monaco_harbor',
      weather: 'clear' as const,
      qualifyingGrid: [...SAMPLE_PARTICIPANTS],
      dnfDetails: {
        [SAMPLE_PARTICIPANTS[15]!]: { reason: 'out_of_bounds' as const, lap: 7 },
      },
      fastestLapMs: 16_420,
    };

    bridge.submitResult(submitted);
    const resolved = await racePromise;
    expect(resolved).toEqual(submitted);
    expect(bridge.getPendingRequest()).toBeNull();

    const controller = new AbortController();
    const abortedPromise = bridge.adapter.runRace(raceRequest, controller.signal);
    controller.abort();
    await expect(abortedPromise).rejects.toThrow(/aborted/i);
    expect(bridge.getPendingRequest()).toBeNull();
  });
});
