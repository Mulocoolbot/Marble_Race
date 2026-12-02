import type {
  ActiveStageId,
  CountryCode,
  GroupStanding,
  RaceRecord,
  RegionId,
  StandingRow,
} from '../types/tournament';
import { normalizePoints } from './scoring';

/**
 * Deterministic ASCII code-point comparator for country codes.
 */
export function compareAsciiCode(a: CountryCode, b: CountryCode): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Deterministic standing row comparator:
 * 1. points (desc)
 * 2. wins (desc)
 * 3. bestFinish (asc; null treated as Infinity)
 * 4. fastestLaps (desc)
 * 5. countryCode (ASCII asc)
 */
export function compareStandingRows(a: StandingRow, b: StandingRow): number {
  if (b.points !== a.points) {
    return b.points - a.points;
  }

  if (b.wins !== a.wins) {
    return b.wins - a.wins;
  }

  const aBest = a.bestFinish ?? Number.POSITIVE_INFINITY;
  const bBest = b.bestFinish ?? Number.POSITIVE_INFINITY;
  if (aBest !== bBest) {
    return aBest - bBest;
  }

  if (b.fastestLaps !== a.fastestLaps) {
    return b.fastestLaps - a.fastestLaps;
  }

  return compareAsciiCode(a.countryCode, b.countryCode);
}

interface MutableStandingAcc {
  countryCode: CountryCode;
  halfPoints: number;
  racesCompleted: number;
  wins: number;
  podiums: number;
  fastestLaps: number;
  bestFinish: number | null;
  dnfCount: number;
}

/**
 * Calculates sorted standings for a participant set from completed race records.
 * Points are accumulated in integer half-points to eliminate floating-point drift.
 */
export function calculateStandings(
  participantCodes: readonly CountryCode[],
  races: readonly RaceRecord[],
): readonly StandingRow[] {
  const accumulators = new Map<CountryCode, MutableStandingAcc>();

  for (const code of participantCodes) {
    if (accumulators.has(code)) {
      throw new Error(`Duplicate country code in standings participant list: ${code}.`);
    }
    accumulators.set(code, {
      countryCode: code,
      halfPoints: 0,
      racesCompleted: 0,
      wins: 0,
      podiums: 0,
      fastestLaps: 0,
      bestFinish: null,
      dnfCount: 0,
    });
  }

  for (const race of races) {
    if (race.status !== 'completed' || race.result === null) {
      continue;
    }

    const finishPosByCode = new Map<CountryCode, number>();
    race.result.finishOrder.forEach((code, idx) => {
      finishPosByCode.set(code, idx + 1);
    });
    const dnfSet = new Set(race.result.dnfCodes);

    for (const [code, acc] of accumulators) {
      const earnedPoints = race.pointsAwarded[code] ?? 0;
      const finishPos = finishPosByCode.get(code);
      const isDnf = dnfSet.has(code);

      if (finishPos !== undefined || isDnf) {
        acc.racesCompleted += 1;
        acc.halfPoints += Math.round(normalizePoints(earnedPoints) * 2);
      }

      if (finishPos !== undefined) {
        if (finishPos === 1) {
          acc.wins += 1;
        }
        if (finishPos <= 3) {
          acc.podiums += 1;
        }
        acc.bestFinish = acc.bestFinish === null ? finishPos : Math.min(acc.bestFinish, finishPos);
      } else if (isDnf) {
        acc.dnfCount += 1;
      }

      if (race.result.fastestLapCode === code) {
        acc.fastestLaps += 1;
      }
    }
  }

  const rows: StandingRow[] = Array.from(accumulators.values()).map((acc) => ({
    rank: 1,
    countryCode: acc.countryCode,
    points: normalizePoints(acc.halfPoints / 2),
    racesCompleted: acc.racesCompleted,
    wins: acc.wins,
    podiums: acc.podiums,
    fastestLaps: acc.fastestLaps,
    bestFinish: acc.bestFinish,
    dnfCount: acc.dnfCount,
  }));

  rows.sort(compareStandingRows);

  return rows.map((row, idx) => ({
    ...row,
    rank: idx + 1,
  }));
}

export interface BuildGroupStandingParams {
  readonly groupId: string;
  readonly stage: ActiveStageId;
  readonly regionId?: RegionId;
  readonly label: string;
  readonly participantCodes: readonly CountryCode[];
  readonly totalRaces: number;
}

/**
 * Builds a complete `GroupStanding` snapshot for a group from all season races.
 */
export function buildGroupStanding(
  params: BuildGroupStandingParams,
  races: readonly RaceRecord[],
): GroupStanding {
  const participantCodes = [...params.participantCodes];
  const matchingRaces = races.filter(
    (race) => race.groupId === params.groupId && race.stage === params.stage,
  );
  const completedRaces = matchingRaces.filter((race) => race.status === 'completed').length;
  const rows = calculateStandings(participantCodes, matchingRaces);

  return {
    groupId: params.groupId,
    stage: params.stage,
    ...(params.regionId !== undefined ? { regionId: params.regionId } : {}),
    label: params.label,
    participantCodes,
    rows,
    completedRaces,
    totalRaces: params.totalRaces,
  };
}
