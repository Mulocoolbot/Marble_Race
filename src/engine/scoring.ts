import { RaceResultInputSchema } from '../types/schemas';
import type { CountryCode, PointScale, RaceResultInput } from '../types/tournament';

export const GRID_POINT_TABLES: Readonly<Record<number, readonly number[]>> = {
  22: [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  20: [25, 20, 16, 13, 11, 9, 8, 7, 6, 4, 3, 2, 1],
  18: [25, 20, 16, 13, 11, 9, 7, 5, 4, 3, 2, 1],
  17: [25, 20, 16, 13, 10, 8, 6, 4, 3, 2, 1],
  16: [25, 20, 16, 13, 10, 8, 6, 4, 3, 2, 1],
};

export interface CalculatedRacePoints {
  readonly pointScale: PointScale;
  readonly pointsAwarded: Readonly<Record<CountryCode, number>>;
}

/**
 * Returns the scoring table corresponding to the given grid size.
 */
export function getPointTableForGrid(gridSize: number): readonly number[] {
  const table = GRID_POINT_TABLES[gridSize];
  if (!table) {
    throw new Error(`Ukuran grid ${gridSize} tidak memiliki tabel poin yang valid.`);
  }
  return table;
}

/**
 * Normalizes point values to exact half-integer precision (`.0` or `.5`),
 * preventing IEEE-754 floating-point drift and `-0` artifacts.
 */
export function normalizePoints(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Nilai poin tidak valid: ${value}.`);
  }
  const normalized = Math.round(value * 2) / 2;
  return normalized === 0 ? 0 : normalized;
}

/**
 * Determines the Red Flag point multiplier tier (`zero`, `half`, or `full`).
 */
export function resolvePointScale(
  raceInput: Pick<RaceResultInput, 'redFlagged' | 'lapsCompleted' | 'totalLaps'>,
): PointScale {
  if (!raceInput.redFlagged) {
    return 'full';
  }
  if (raceInput.lapsCompleted < 3) {
    return 'zero';
  }
  if (raceInput.lapsCompleted * 2 < raceInput.totalLaps) {
    return 'half';
  }
  return 'full';
}

/**
 * Validates race input and calculates exact points per participant for a given grid size.
 *
 * Red Flag & DNF classification rule:
 * - Participants still running when a Red Flag stops the race belong in `finishOrder`
 *   (classified in countback order prior to stoppage) and earn `0`, `0.5x` (keeping exact `.5`),
 *   or `1x` points according to `lapsCompleted` vs `totalLaps`.
 * - Participants that retired before the stoppage belong in `dnfCodes` and always earn `0` points.
 */
export function calculateRacePoints(
  gridSize: number,
  raceInput: RaceResultInput,
): CalculatedRacePoints {
  const table = getPointTableForGrid(gridSize);
  const parsed = RaceResultInputSchema.parse(raceInput);

  const totalParticipants = parsed.finishOrder.length + parsed.dnfCodes.length;
  if (totalParticipants > gridSize) {
    throw new Error(
      `Jumlah peserta (${totalParticipants}) melebihi kapasitas grid (${gridSize}).`,
    );
  }

  const pointScale = resolvePointScale(parsed);
  const multiplier = pointScale === 'zero' ? 0 : pointScale === 'half' ? 0.5 : 1;

  const pointsAwarded: Record<CountryCode, number> = {};

  parsed.finishOrder.forEach((code, index) => {
    const basePoints = index < table.length ? table[index] : 0;
    pointsAwarded[code] = normalizePoints(basePoints * multiplier);
  });

  for (const code of parsed.dnfCodes) {
    pointsAwarded[code] = 0;
  }

  return {
    pointScale,
    pointsAwarded,
  };
}
