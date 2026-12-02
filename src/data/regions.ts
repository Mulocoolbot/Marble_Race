import type { RegionConfig, RegionId } from '../types/tournament';

export const REGIONS: readonly RegionConfig[] = [
  {
    id: 'africa',
    displayName: 'Africa',
    expectedCount: 54,
    groupSizes: [18, 18, 18],
    qualifiersPerGroup: [7, 7, 7],
    hasFastestLapBonus: true,
  },
  {
    id: 'americas_oceania',
    displayName: 'Americas & Oceania',
    expectedCount: 49,
    groupSizes: [17, 16, 16],
    qualifiersPerGroup: [8, 7, 7],
    hasFastestLapBonus: false,
  },
  {
    id: 'asia',
    displayName: 'Asia',
    expectedCount: 48,
    groupSizes: [16, 16, 16],
    qualifiersPerGroup: [7, 7, 7],
    hasFastestLapBonus: true,
  },
  {
    id: 'europe',
    displayName: 'Europe',
    expectedCount: 44,
    groupSizes: [22, 22],
    qualifiersPerGroup: [11, 11],
    hasFastestLapBonus: false,
  },
];

export const REGION_BY_ID: Readonly<Record<RegionId, RegionConfig>> = {
  africa: REGIONS[0],
  americas_oceania: REGIONS[1],
  asia: REGIONS[2],
  europe: REGIONS[3],
};

export function getRegionQualifierCount(region: RegionConfig): number {
  const baseQualifiers = region.qualifiersPerGroup.reduce((sum, count) => sum + count, 0);
  return baseQualifiers + (region.hasFastestLapBonus ? 1 : 0);
}
