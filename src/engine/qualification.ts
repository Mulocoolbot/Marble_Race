import { REGIONS, REGION_BY_ID } from '../data/regions';
import {
  PlayoffQualificationResultSchema,
  RegionalFinalsQualificationResultSchema,
  RegionalGroupQualificationResultSchema,
} from '../types/schemas';
import type {
  CountryCode,
  GroupStanding,
  PlayoffQualificationResult,
  RegionalFinalRegionBreakdown,
  RegionalFinalsQualificationResult,
  RegionalGroupQualificationResult,
  RegionId,
  StandingRow,
} from '../types/tournament';
import { compareAsciiCode, compareStandingRows } from './standings';

const EXPECTED_LABELS = ['A', 'B', 'C'] as const;

export interface RegionalFastestLapCandidate {
  readonly row: StandingRow;
  readonly groupId: string;
  readonly qualifiersCount: number;
}

/**
 * Normalizes standing rows using the canonical deterministic comparator and assigns 1-based ranks.
 */
function normalizeStandingRows(rows: readonly StandingRow[]): readonly StandingRow[] {
  return [...rows].sort(compareStandingRows).map((row, idx) => ({
    ...row,
    rank: idx + 1,
  }));
}

/**
 * Strict total-order comparator for the regional Fastest Lap bonus slot (Africa & Asia).
 *
 * Tie-breaker chain when 2+ countries hold the same highest `fastestLaps`:
 * 1. `fastestLaps` (desc)
 * 2. `points` (desc)
 * 3. `wins` (desc)
 * 4. `bestFinish` (asc; null treated as Infinity)
 * 5. `row.rank` (asc — source group rank after deterministic standings sort)
 * 6. `countryCode` (ASCII asc — guarantees strict total order without array-order bias)
 */
export function compareFastestLapCandidates(
  a: RegionalFastestLapCandidate,
  b: RegionalFastestLapCandidate,
): number {
  if (b.row.fastestLaps !== a.row.fastestLaps) {
    return b.row.fastestLaps - a.row.fastestLaps;
  }
  if (b.row.points !== a.row.points) {
    return b.row.points - a.row.points;
  }
  if (b.row.wins !== a.row.wins) {
    return b.row.wins - a.row.wins;
  }
  const aBest = a.row.bestFinish ?? Number.POSITIVE_INFINITY;
  const bBest = b.row.bestFinish ?? Number.POSITIVE_INFINITY;
  if (aBest !== bBest) {
    return aBest - bBest;
  }
  if (a.row.rank !== b.row.rank) {
    return a.row.rank - b.row.rank;
  }
  return compareAsciiCode(a.row.countryCode, b.row.countryCode);
}

/**
 * Resolves the 22 qualifiers advancing from a region's Group Stage standings.
 *
 * For Africa and Asia (Top 7 × 3 = 21 + 1 Fastest Lap bonus):
 * - Finds the participant with the most fastest laps across all groups in the region.
 * - If that participant already qualified in Top 7 of its group (overflow), the +1 slot
 *   goes to rank #8 of that participant's source group so the total remains exactly 22.
 */
export function resolveRegionalGroupQualifiers(
  regionId: RegionId,
  groupStandings: readonly GroupStanding[],
): RegionalGroupQualificationResult {
  const regionConfig = REGION_BY_ID[regionId];
  const expectedCount = regionConfig.groupSizes.length;

  const regionGroups = groupStandings.filter((group) => group.regionId === regionId);
  if (regionGroups.length !== expectedCount) {
    throw new Error(
      `Region ${regionId} membutuhkan ${expectedCount} grup, ditemukan ${regionGroups.length}.`,
    );
  }

  const orderedGroups = regionConfig.groupSizes.map((expectedSize, idx) => {
    const label = EXPECTED_LABELS[idx];
    const expectedGroupId = `${regionId}-${label}`;
    const group = regionGroups.find(
      (g) => g.groupId === expectedGroupId || g.label === label,
    );
    if (!group) {
      throw new Error(`Grup ${label} untuk region ${regionId} tidak ditemukan.`);
    }
    if (group.rows.length !== expectedSize) {
      throw new Error(
        `Ukuran klasemen grup ${group.groupId} (${group.rows.length}) tidak sama dengan ${expectedSize}.`,
      );
    }
    return {
      group: {
        ...group,
        rows: normalizeStandingRows(group.rows),
      },
      qualifiersCount: regionConfig.qualifiersPerGroup[idx],
    };
  });

  const directQualifiers: CountryCode[] = [];
  const allCandidates: RegionalFastestLapCandidate[] = [];

  for (const { group, qualifiersCount } of orderedGroups) {
    const topRows = group.rows.slice(0, qualifiersCount);
    for (const row of topRows) {
      directQualifiers.push(row.countryCode);
    }
    for (const row of group.rows) {
      allCandidates.push({
        row,
        groupId: group.groupId,
        qualifiersCount,
      });
    }
  }

  let fastestLapWinnerCode: CountryCode | null = null;
  let fastestLapBonusCode: CountryCode | null = null;
  let fastestLapOverflow = false;
  let overflowSourceGroupId: string | null = null;

  if (regionConfig.hasFastestLapBonus) {
    const sortedCandidates = [...allCandidates].sort(compareFastestLapCandidates);
    const winner = sortedCandidates[0];
    if (!winner) {
      throw new Error(`Tidak ada kandidat Fastest Lap untuk region ${regionId}.`);
    }

    fastestLapWinnerCode = winner.row.countryCode;

    if (winner.row.rank <= winner.qualifiersCount) {
      const sourceGroup = orderedGroups.find((item) => item.group.groupId === winner.groupId);
      const nextBestRow = sourceGroup?.group.rows[winner.qualifiersCount];
      if (!nextBestRow) {
        throw new Error(
          `Tidak ditemukan peringkat #${winner.qualifiersCount + 1} pada grup ${winner.groupId} untuk overflow Fastest Lap.`,
        );
      }
      fastestLapOverflow = true;
      overflowSourceGroupId = winner.groupId;
      fastestLapBonusCode = nextBestRow.countryCode;
    } else {
      fastestLapOverflow = false;
      overflowSourceGroupId = null;
      fastestLapBonusCode = winner.row.countryCode;
    }
  }

  const qualifiedCodes =
    fastestLapBonusCode !== null
      ? [...directQualifiers, fastestLapBonusCode]
      : [...directQualifiers];

  const qualifiedSet = new Set(qualifiedCodes);
  const eliminatedCodes = orderedGroups.flatMap(({ group }) =>
    group.rows
      .filter((row) => !qualifiedSet.has(row.countryCode))
      .map((row) => row.countryCode),
  );

  return RegionalGroupQualificationResultSchema.parse({
    regionId,
    qualifiedCodes,
    directQualifiers,
    fastestLapWinnerCode,
    fastestLapBonusCode,
    fastestLapOverflow,
    overflowSourceGroupId,
    eliminatedCodes,
  });
}

/**
 * Resolves qualifiers from the 4 Regional Finals (each 22 countries):
 * - Top 5 per region -> 20 direct World Championship seats
 * - Ranks #6-#10 per region -> 20 Play-off seats
 * - Ranks #11-#22 per region -> 48 eliminated
 */
export function resolveRegionalFinalQualifiers(
  allRegionFinals: Readonly<Record<RegionId, GroupStanding>>,
): RegionalFinalsQualificationResult {
  const directWorldChampionshipCodes: CountryCode[] = [];
  const playoffCodes: CountryCode[] = [];
  const eliminatedCodes: CountryCode[] = [];

  const byRegionRecord: Partial<Record<RegionId, RegionalFinalRegionBreakdown>> = {};

  for (const regionConfig of REGIONS) {
    const standing = allRegionFinals[regionConfig.id];
    if (!standing || standing.rows.length !== 22) {
      throw new Error(
        `Klasemen Regional Finals untuk ${regionConfig.id} harus memiliki tepat 22 peserta.`,
      );
    }

    const normalizedRows = normalizeStandingRows(standing.rows);
    const direct = normalizedRows.slice(0, 5).map((row) => row.countryCode);
    const playoff = normalizedRows.slice(5, 10).map((row) => row.countryCode);
    const eliminated = normalizedRows.slice(10).map((row) => row.countryCode);

    directWorldChampionshipCodes.push(...direct);
    playoffCodes.push(...playoff);
    eliminatedCodes.push(...eliminated);

    byRegionRecord[regionConfig.id] = {
      regionId: regionConfig.id,
      directWorldChampionshipCodes: direct,
      playoffCodes: playoff,
      eliminatedCodes: eliminated,
    };
  }

  return RegionalFinalsQualificationResultSchema.parse({
    directWorldChampionshipCodes,
    playoffCodes,
    eliminatedCodes,
    byRegion: byRegionRecord as Record<RegionId, RegionalFinalRegionBreakdown>,
  });
}

/**
 * Resolves the Top 2 countries from the 20-country Play-off to complete the 22-country World Championship grid.
 */
export function resolvePlayoffQualifiers(
  playoffStandings: GroupStanding,
): PlayoffQualificationResult {
  if (playoffStandings.rows.length !== 20) {
    throw new Error(
      `Klasemen Play-off harus memiliki tepat 20 peserta, ditemukan ${playoffStandings.rows.length}.`,
    );
  }

  const normalizedRows = normalizeStandingRows(playoffStandings.rows);
  const qualifiedCodes = normalizedRows.slice(0, 2).map((row) => row.countryCode);
  const eliminatedCodes = normalizedRows.slice(2).map((row) => row.countryCode);

  return PlayoffQualificationResultSchema.parse({
    qualifiedCodes,
    eliminatedCodes,
  });
}
