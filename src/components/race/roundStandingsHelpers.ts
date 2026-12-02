import { REGION_BY_ID } from '../../data/regions';
import type {
  CountryCode,
  GroupStanding,
  RaceRecord,
  SeasonState,
} from '../../types/tournament';

export interface StandingQuotaConfig {
  readonly directQualifierCount: number;
  readonly playoffRange?: readonly [number, number];
  readonly isWorldChampionship: boolean;
  readonly subtitle: string;
}

export interface RankMovementInfo {
  readonly direction: 'up' | 'down' | 'same';
  readonly delta: number;
  readonly symbol: '▲' | '▼' | '—';
  readonly ariaLabel: string;
}

export function findStandingForRace(
  season: SeasonState,
  race: RaceRecord,
): GroupStanding | null {
  if (race.stage === 'group_stage') {
    return (
      season.standings.groupStage.find((group) => group.groupId === race.groupId) ?? null
    );
  }
  if (race.stage === 'regional_finals') {
    return (
      season.standings.regionalFinals.find(
        (group) => group.groupId === race.groupId || group.regionId === race.regionId,
      ) ?? null
    );
  }
  if (race.stage === 'playoff') {
    return season.standings.playoff;
  }
  return season.standings.worldChampionship;
}

export function resolveStandingQuota(
  season: SeasonState,
  race: RaceRecord,
): StandingQuotaConfig {
  if (race.stage === 'group_stage' && race.regionId) {
    const region = REGION_BY_ID[race.regionId];
    const groupIdx = season.standings.groupStage
      .filter((group) => group.regionId === race.regionId)
      .findIndex((group) => group.groupId === race.groupId);
    const directCount = region.qualifiersPerGroup[Math.max(0, groupIdx)] ?? 7;
    return {
      directQualifierCount: directCount,
      isWorldChampionship: false,
      subtitle: `${region.displayName} • Top ${directCount} Direct Qualifiers`,
    };
  }
  if (race.stage === 'regional_finals' && race.regionId) {
    const region = REGION_BY_ID[race.regionId];
    return {
      directQualifierCount: 5,
      playoffRange: [6, 10],
      isWorldChampionship: false,
      subtitle: `${region.displayName} Final • Top 5 Direct • #6–#10 Play-off`,
    };
  }
  if (race.stage === 'playoff') {
    return {
      directQualifierCount: 2,
      isWorldChampionship: false,
      subtitle: 'Elimination Play-off • Top 2 Advance to World Championship',
    };
  }
  return {
    directQualifierCount: 3,
    isWorldChampionship: true,
    subtitle: 'World Championship • Top 3 Podium Finishers',
  };
}

export function captureRankMap(
  standing: GroupStanding | null,
): Readonly<Record<CountryCode, number>> {
  const map: Record<CountryCode, number> = {};
  if (!standing) return Object.freeze(map);
  for (const row of standing.rows) {
    map[row.countryCode] = row.rank;
  }
  return Object.freeze(map);
}

export function computeStandingsMovements(
  preRoundRanks: Readonly<Record<CountryCode, number>>,
  updatedStanding: GroupStanding,
): Readonly<Record<CountryCode, RankMovementInfo>> {
  const result: Record<CountryCode, RankMovementInfo> = {};
  for (const row of updatedStanding.rows) {
    result[row.countryCode] = computeRankMovement(preRoundRanks[row.countryCode], row.rank);
  }
  return Object.freeze(result);
}

export function computeRankMovement(
  previousRank: number | undefined,
  currentRank: number,
): RankMovementInfo {
  if (previousRank === undefined || previousRank === currentRank) {
    return {
      direction: 'same',
      delta: 0,
      symbol: '—',
      ariaLabel: 'Position unchanged',
    };
  }
  if (previousRank > currentRank) {
    const delta = previousRank - currentRank;
    return {
      direction: 'up',
      delta,
      symbol: '▲',
      ariaLabel: `Up ${delta} positions`,
    };
  }
  const delta = currentRank - previousRank;
  return {
    direction: 'down',
    delta,
    symbol: '▼',
    ariaLabel: `Down ${delta} positions`,
  };
}

export function formatBroadcastPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}

export function formatLapTimeMs(ms: number | null | undefined): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
    return null;
  }
  return `${(ms / 1000).toFixed(3)}s`;
}

export function formatBroadcastRaceTitle(race: RaceRecord): string {
  if (race.stage === 'group_stage' && race.regionId) {
    const letter = race.groupId.split('-').at(-1) ?? race.groupId;
    return `${REGION_BY_ID[race.regionId].displayName} • Group ${letter} • Round ${race.stageRound}/3`;
  }
  if (race.stage === 'regional_finals' && race.regionId) {
    return `${REGION_BY_ID[race.regionId].displayName} Final • Round ${race.stageRound}/5`;
  }
  if (race.stage === 'playoff') {
    return `Elimination Play-off • Round ${race.stageRound}/5`;
  }
  return `World Championship • Round ${race.stageRound}/12`;
}
