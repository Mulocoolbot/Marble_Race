import { describe, expect, it } from 'vitest';
import type { RaceRecord, StandingRow } from '../../types/tournament';
import { calculateRacePoints } from '../scoring';
import { calculateStandings, compareStandingRows } from '../standings';

function makeRow(overrides: Partial<StandingRow>): StandingRow {
  return {
    rank: 1,
    countryCode: 'AAA',
    points: 0,
    racesCompleted: 3,
    wins: 0,
    podiums: 0,
    fastestLaps: 0,
    bestFinish: null,
    dnfCount: 0,
    ...overrides,
  };
}

describe('Standings Calculation & Deterministic Tie-Breaking', () => {
  it('sorts standings deterministically by points -> wins -> bestFinish -> fastestLaps -> countryCode', () => {
    const rows: StandingRow[] = [
      makeRow({ countryCode: 'ZZZ', points: 25, wins: 1, bestFinish: 1, fastestLaps: 0 }),
      makeRow({ countryCode: 'AAA', points: 25, wins: 1, bestFinish: 1, fastestLaps: 0 }),
      makeRow({ countryCode: 'BBB', points: 25, wins: 1, bestFinish: 1, fastestLaps: 2 }),
      makeRow({ countryCode: 'CCC', points: 25, wins: 0, bestFinish: 2, fastestLaps: 3 }),
      makeRow({ countryCode: 'DDD', points: 25, wins: 0, bestFinish: 3, fastestLaps: 5 }),
      makeRow({ countryCode: 'EEE', points: 30, wins: 0, bestFinish: 2, fastestLaps: 0 }),
    ];

    const sorted = [...rows].sort(compareStandingRows);
    expect(sorted.map((row) => row.countryCode)).toEqual([
      'EEE',
      'BBB',
      'AAA',
      'ZZZ',
      'CCC',
      'DDD',
    ]);
  });

  it('aggregates decimal Red Flag half-points, wins, podiums, fastestLaps, bestFinish, and dnfCount accurately', () => {
    const participants = [
      'IDN', 'JPN', 'KOR', 'MYS', 'SGP', 'THA', 'VNM', 'PHL',
      'IND', 'CHN', 'AUS', 'NZL', 'FRA', 'DEU', 'ITA', 'ESP',
    ];

    const r1Result = {
      finishOrder: participants,
      dnfCodes: [],
      fastestLapCode: 'JPN',
      lapsCompleted: 10,
      totalLaps: 10,
      redFlagged: false,
    };
    const r2Result = {
      finishOrder: ['JPN', 'IDN', ...participants.slice(2, 15)],
      dnfCodes: ['ESP'],
      fastestLapCode: 'IDN',
      lapsCompleted: 4,
      totalLaps: 10,
      redFlagged: true,
    };

    const r1Scored = calculateRacePoints(16, r1Result);
    const r2Scored = calculateRacePoints(16, r2Result);

    const races: RaceRecord[] = [
      {
        id: 'gs-asia-A-r1',
        globalRound: 1,
        stage: 'group_stage',
        groupId: 'asia-A',
        regionId: 'asia',
        stageRound: 1,
        gridSize: 16,
        participantCodes: participants,
        status: 'completed',
        result: r1Result,
        pointScale: r1Scored.pointScale,
        pointsAwarded: r1Scored.pointsAwarded,
        completedAt: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'gs-asia-A-r2',
        globalRound: 2,
        stage: 'group_stage',
        groupId: 'asia-A',
        regionId: 'asia',
        stageRound: 2,
        gridSize: 16,
        participantCodes: participants,
        status: 'completed',
        result: r2Result,
        pointScale: r2Scored.pointScale,
        pointsAwarded: r2Scored.pointsAwarded,
        completedAt: '2026-12-02T00:05:00.000Z',
      },
    ];

    const standings = calculateStandings(participants, races);
    expect(standings[0]).toMatchObject({
      rank: 1,
      countryCode: 'IDN',
      points: 35, // 25 + (20 * 0.5)
      racesCompleted: 2,
      wins: 1,
      podiums: 2,
      fastestLaps: 1,
      bestFinish: 1,
      dnfCount: 0,
    });
    expect(standings[1]).toMatchObject({
      rank: 2,
      countryCode: 'JPN',
      points: 32.5, // 20 + (25 * 0.5)
      racesCompleted: 2,
      wins: 1,
      podiums: 2,
      fastestLaps: 1,
      bestFinish: 1,
      dnfCount: 0,
    });

    const espRow = standings.find((row) => row.countryCode === 'ESP');
    expect(espRow).toMatchObject({
      points: 0,
      racesCompleted: 2,
      dnfCount: 1,
      bestFinish: 16,
    });
  });
});
