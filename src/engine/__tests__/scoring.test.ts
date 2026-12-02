import { describe, expect, it } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { RaceResultInputSchema } from '../../types/schemas';
import { calculateRacePoints, GRID_POINT_TABLES } from '../scoring';

function makeGridCodes(size: number): string[] {
  return COUNTRIES.slice(0, size).map((country) => country.code);
}

describe('Dynamic Grid Scoring & Red Flag Engine', () => {
  it.each([22, 20, 18, 17, 16])(
    'awards exact full points for grid size %i',
    (gridSize) => {
      const grid = makeGridCodes(gridSize);
      const expectedTable = GRID_POINT_TABLES[gridSize];

      const scored = calculateRacePoints(gridSize, {
        finishOrder: grid,
        dnfCodes: [],
        fastestLapCode: grid[0],
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
      });

      expect(scored.pointScale).toBe('full');
      grid.forEach((code, idx) => {
        const expected = idx < expectedTable.length ? expectedTable[idx] : 0;
        expect(scored.pointsAwarded[code]).toBe(expected);
      });
    },
  );

  it('handles all 3 Red Flag scenarios (<3 laps = 0, 3..<50% = exact 0.5x, >=50% = full) and DNF = 0', () => {
    const grid = makeGridCodes(22);

    const underThree = calculateRacePoints(22, {
      finishOrder: grid.slice(0, 20),
      dnfCodes: grid.slice(20),
      fastestLapCode: grid[0],
      lapsCompleted: 2,
      totalLaps: 10,
      redFlagged: true,
    });
    expect(underThree.pointScale).toBe('zero');
    for (const code of grid) {
      expect(underThree.pointsAwarded[code]).toBe(0);
    }

    const halfPoints = calculateRacePoints(22, {
      finishOrder: grid.slice(0, 20),
      dnfCodes: grid.slice(20),
      fastestLapCode: grid[1],
      lapsCompleted: 4,
      totalLaps: 10,
      redFlagged: true,
    });
    expect(halfPoints.pointScale).toBe('half');
    expect(halfPoints.pointsAwarded[grid[0]]).toBe(12.5);
    expect(halfPoints.pointsAwarded[grid[1]]).toBe(10);
    expect(halfPoints.pointsAwarded[grid[2]]).toBe(8);
    expect(halfPoints.pointsAwarded[grid[3]]).toBe(6.5);
    expect(halfPoints.pointsAwarded[grid[14]]).toBe(0.5);
    expect(halfPoints.pointsAwarded[grid[15]]).toBe(0);
    expect(halfPoints.pointsAwarded[grid[20]]).toBe(0);
    expect(halfPoints.pointsAwarded[grid[21]]).toBe(0);

    const fiftyPercentFull = calculateRacePoints(22, {
      finishOrder: grid.slice(0, 21),
      dnfCodes: grid.slice(21),
      fastestLapCode: grid[2],
      lapsCompleted: 5,
      totalLaps: 10,
      redFlagged: true,
    });
    expect(fiftyPercentFull.pointScale).toBe('full');
    expect(fiftyPercentFull.pointsAwarded[grid[0]]).toBe(25);
    expect(fiftyPercentFull.pointsAwarded[grid[14]]).toBe(1);
    expect(fiftyPercentFull.pointsAwarded[grid[21]]).toBe(0);
  });

  it('rejects invalid grid sizes and malformed RaceResultInput payloads', () => {
    const grid = makeGridCodes(18);
    expect(() =>
      calculateRacePoints(19, {
        finishOrder: grid,
        dnfCodes: [],
        fastestLapCode: grid[0],
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
      }),
    ).toThrow();

    expect(
      RaceResultInputSchema.safeParse({
        finishOrder: grid,
        dnfCodes: [grid[0]],
        fastestLapCode: grid[0],
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
      }).success,
    ).toBe(false);

    expect(
      RaceResultInputSchema.safeParse({
        finishOrder: grid,
        dnfCodes: [],
        fastestLapCode: grid[0],
        lapsCompleted: 8,
        totalLaps: 10,
        redFlagged: false,
      }).success,
    ).toBe(false);
  });
});
