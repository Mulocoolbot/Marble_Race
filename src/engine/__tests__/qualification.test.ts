import { describe, expect, it } from 'vitest';
import { getCountriesByRegion } from '../../data/countries';
import { REGION_BY_ID } from '../../data/regions';
import type { GroupStanding, RegionId, StandingRow } from '../../types/tournament';
import {
  resolvePlayoffQualifiers,
  resolveRegionalFinalQualifiers,
  resolveRegionalGroupQualifiers,
} from '../qualification';

function makeGroupStanding(
  regionId: RegionId,
  label: 'A' | 'B' | 'C',
  codes: readonly string[],
  overrides: Readonly<Record<string, Partial<StandingRow>>> = {},
): GroupStanding {
  const rows: StandingRow[] = codes.map((code, idx) => ({
    rank: idx + 1,
    countryCode: code,
    points: Math.max(0, 60 - idx * 2),
    racesCompleted: 3,
    wins: idx === 0 ? 2 : 0,
    podiums: idx < 3 ? 2 : 0,
    fastestLaps: 0,
    bestFinish: idx + 1,
    dnfCount: 0,
    ...overrides[code],
  }));

  return {
    groupId: `${regionId}-${label}`,
    stage: 'group_stage',
    regionId,
    label: `Grup ${label}`,
    participantCodes: codes,
    rows,
    completedRaces: 3,
    totalRaces: 3,
  };
}

describe('Regional, Regional Finals & Play-off Qualification Engine', () => {
  it('resolves Africa Fastest Lap bonus normally when FL leader is outside Top 7', () => {
    const africaCodes = getCountriesByRegion('africa').map((c) => c.code);
    const flOutsideTop7 = africaCodes[18 + 9]; // rank #10 in Group B

    const groups: GroupStanding[] = [
      makeGroupStanding('africa', 'A', africaCodes.slice(0, 18)),
      makeGroupStanding('africa', 'B', africaCodes.slice(18, 36), {
        [flOutsideTop7]: { fastestLaps: 3 },
      }),
      makeGroupStanding('africa', 'C', africaCodes.slice(36, 54)),
    ];

    const result = resolveRegionalGroupQualifiers('africa', groups);
    expect(result.directQualifiers).toHaveLength(21);
    expect(result.fastestLapWinnerCode).toBe(flOutsideTop7);
    expect(result.fastestLapBonusCode).toBe(flOutsideTop7);
    expect(result.fastestLapOverflow).toBe(false);
    expect(result.overflowSourceGroupId).toBeNull();
    expect(result.qualifiedCodes).toHaveLength(22);
    expect(new Set(result.qualifiedCodes).size).toBe(22);
    expect(result.eliminatedCodes).toHaveLength(32);
  });

  it('applies Asia Fastest Lap overflow rule to rank #8 of Group A when FL leader finishes #2 in Group A', () => {
    const asiaCodes = getCountriesByRegion('asia').map((c) => c.code);
    const flRank2GroupA = asiaCodes[1]; // rank #2 in Group A
    const rank8GroupA = asiaCodes[7]; // rank #8 in Group A

    const groups: GroupStanding[] = [
      makeGroupStanding('asia', 'A', asiaCodes.slice(0, 16), {
        [flRank2GroupA]: { fastestLaps: 3 },
      }),
      makeGroupStanding('asia', 'B', asiaCodes.slice(16, 32)),
      makeGroupStanding('asia', 'C', asiaCodes.slice(32, 48)),
    ];

    const result = resolveRegionalGroupQualifiers('asia', groups);
    expect(result.directQualifiers).toHaveLength(21);
    expect(result.fastestLapWinnerCode).toBe(flRank2GroupA);
    expect(result.fastestLapOverflow).toBe(true);
    expect(result.overflowSourceGroupId).toBe('asia-A');
    expect(result.fastestLapBonusCode).toBe(rank8GroupA);
    expect(result.qualifiedCodes).toHaveLength(22);
    expect(new Set(result.qualifiedCodes)).toEqual(
      new Set([
        ...asiaCodes.slice(0, 8),
        ...asiaCodes.slice(16, 23),
        ...asiaCodes.slice(32, 39),
      ]),
    );
    expect(result.eliminatedCodes).toHaveLength(26);
  });

  it('resolves Americas & Oceania (8+7+7=22) and Europe (11+11=22) without FL bonus', () => {
    const amCodes = getCountriesByRegion('americas_oceania').map((c) => c.code);
    const amGroups: GroupStanding[] = [
      makeGroupStanding('americas_oceania', 'A', amCodes.slice(0, 17)),
      makeGroupStanding('americas_oceania', 'B', amCodes.slice(17, 33)),
      makeGroupStanding('americas_oceania', 'C', amCodes.slice(33, 49)),
    ];
    const amResult = resolveRegionalGroupQualifiers('americas_oceania', amGroups);
    expect(amResult.qualifiedCodes).toHaveLength(22);
    expect(amResult.fastestLapBonusCode).toBeNull();
    expect(amResult.fastestLapOverflow).toBe(false);
    expect(amResult.eliminatedCodes).toHaveLength(27);

    const euCodes = getCountriesByRegion('europe').map((c) => c.code);
    const euGroups: GroupStanding[] = [
      makeGroupStanding('europe', 'A', euCodes.slice(0, 22)),
      makeGroupStanding('europe', 'B', euCodes.slice(22, 44)),
    ];
    const euResult = resolveRegionalGroupQualifiers('europe', euGroups);
    expect(euResult.qualifiedCodes).toHaveLength(22);
    expect(euResult.fastestLapBonusCode).toBeNull();
    expect(euResult.eliminatedCodes).toHaveLength(22);
  });

  it('resolves Regional Finals (20 direct WC + 20 Play-off) and Play-off (Top 2)', () => {
    const regionFinals = {} as Record<RegionId, GroupStanding>;
    for (const regionId of Object.keys(REGION_BY_ID) as RegionId[]) {
      const codes = getCountriesByRegion(regionId).slice(0, 22).map((c) => c.code);
      regionFinals[regionId] = {
        groupId: `rf-${regionId}`,
        stage: 'regional_finals',
        regionId,
        label: regionId,
        participantCodes: codes,
        rows: codes.map((code, idx) => ({
          rank: idx + 1,
          countryCode: code,
          points: 100 - idx * 3,
          racesCompleted: 5,
          wins: idx === 0 ? 3 : 0,
          podiums: idx < 3 ? 3 : 0,
          fastestLaps: 0,
          bestFinish: idx + 1,
          dnfCount: 0,
        })),
        completedRaces: 5,
        totalRaces: 5,
      };
    }

    const finalsResult = resolveRegionalFinalQualifiers(regionFinals);
    expect(finalsResult.directWorldChampionshipCodes).toHaveLength(20);
    expect(finalsResult.playoffCodes).toHaveLength(20);
    expect(finalsResult.eliminatedCodes).toHaveLength(48);

    const playoffStanding: GroupStanding = {
      groupId: 'playoff',
      stage: 'playoff',
      label: 'Play-off',
      participantCodes: finalsResult.playoffCodes,
      rows: finalsResult.playoffCodes.map((code, idx) => ({
        rank: idx + 1,
        countryCode: code,
        points: 80 - idx * 2,
        racesCompleted: 5,
        wins: idx === 0 ? 2 : 0,
        podiums: 1,
        fastestLaps: 0,
        bestFinish: idx + 1,
        dnfCount: 0,
      })),
      completedRaces: 5,
      totalRaces: 5,
    };

    const playoffResult = resolvePlayoffQualifiers(playoffStanding);
    expect(playoffResult.qualifiedCodes).toEqual(finalsResult.playoffCodes.slice(0, 2));
    expect(playoffResult.eliminatedCodes).toHaveLength(18);
  });
});
