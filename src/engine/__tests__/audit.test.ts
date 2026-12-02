import { describe, expect, it } from 'vitest';
import { COUNTRIES, getCountriesByRegion } from '../../data/countries';
import { REGION_BY_ID } from '../../data/regions';
import type {
  GroupStanding,
  RaceRecord,
  RaceResultInput,
  RegionId,
  StandingRow,
} from '../../types/tournament';
import {
  createSeededRng,
  fisherYatesShuffle,
  generateRegionalGroupDraw,
} from '../draw';
import {
  compareFastestLapCandidates,
  resolvePlayoffQualifiers,
  resolveRegionalFinalQualifiers,
  resolveRegionalGroupQualifiers,
  type RegionalFastestLapCandidate,
} from '../qualification';
import { calculateRacePoints, normalizePoints } from '../scoring';
import { createInitialSeason, recordRaceResult } from '../seasonManager';
import { buildGroupStanding, calculateStandings } from '../standings';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function makeRow(overrides: Partial<StandingRow>): StandingRow {
  return {
    rank: 1,
    countryCode: 'AAA',
    points: 0,
    racesCompleted: 3,
    wins: 0,
    podiums: 0,
    fastestLaps: 0,
    bestFinish: 5,
    dnfCount: 0,
    ...overrides,
  };
}

describe('Sprint 2 Audit & Bug-Hunter Regression Tests', () => {
  describe('1. Floating-Point Precision Normalization', () => {
    it('normalizes noisy IEEE-754 decimals and -0 to exact .0/.5 points', () => {
      expect(normalizePoints(12.500000000000002)).toBe(12.5);
      expect(normalizePoints(6.499999999999999)).toBe(6.5);
      expect(Object.is(normalizePoints(-0), 0)).toBe(true);
      expect(() => normalizePoints(-1)).toThrow(RangeError);
      expect(() => normalizePoints(Number.NaN)).toThrow(RangeError);
    });

    it('accumulates 12 consecutive half-point Red Flag races without floating-point drift', () => {
      const participants = COUNTRIES.slice(0, 22).map((c) => c.code);
      const leader = participants[0];
      const halfRaceInput: RaceResultInput = {
        finishOrder: participants,
        dnfCodes: [],
        fastestLapCode: leader,
        lapsCompleted: 4,
        totalLaps: 10,
        redFlagged: true,
      };
      const scored = calculateRacePoints(22, halfRaceInput);

      const races: RaceRecord[] = Array.from({ length: 12 }, (_, idx) => ({
        id: `wc-r${idx + 1}`,
        globalRound: idx + 1,
        stage: 'world_championship',
        groupId: 'world_championship',
        stageRound: idx + 1,
        gridSize: 22,
        participantCodes: participants,
        status: 'completed',
        result: halfRaceInput,
        pointScale: scored.pointScale,
        pointsAwarded: scored.pointsAwarded,
        completedAt: '2026-12-02T00:00:00.000Z',
      }));

      // Include a noisy IEEE-754 point value on a single extra race record to test accumulator resilience
      const noisyRace: RaceRecord = {
        ...races[0],
        id: 'wc-r13',
        globalRound: 13,
        stageRound: 13,
        pointsAwarded: {
          ...scored.pointsAwarded,
          [leader]: 12.500000000000002,
          [participants[3]]: 6.500000000000001,
        },
      };

      const standings = calculateStandings(participants, [...races, noisyRace]);
      expect(standings[0].countryCode).toBe(leader);
      expect(standings[0].points).toBe(162.5); // 13 * 12.5
      expect(standings[3].points).toBe(84.5); // 13 * 6.5
      expect(standings[14].points).toBe(6.5); // 13 * 0.5
    });
  });

  describe('2. Idempotency & Duplicate Submission Guards in recordRaceResult', () => {
    it('rejects duplicate raceId submission without mutating counts or doubling points', () => {
      const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('idemp-seed'), {
        seed: 'idemp-seed',
        drawnAt: '2026-12-02T00:00:00.000Z',
      });
      const initial = createInitialSeason(draw, { seasonId: 'idemp-season' });
      const firstRace = initial.races[0];
      const input: RaceResultInput = {
        finishOrder: [...firstRace.participantCodes],
        dnfCodes: [],
        fastestLapCode: firstRace.participantCodes[0],
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
      };

      const afterFirst = recordRaceResult(initial, firstRace.id, input, {
        completedAt: '2026-12-02T00:00:00.000Z',
      });

      expect(() => recordRaceResult(afterFirst, firstRace.id, input)).toThrow(
        /already been recorded/,
      );
      expect(afterFirst.completedRacesCount).toBe(1);
      expect(afterFirst.standings.groupStage[0].rows[0].points).toBe(25);
    });

    it('rejects re-submitting a completed group_stage raceId after advancing to regional_finals', () => {
      const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('stage-guard'), {
        seed: 'stage-guard',
        drawnAt: '2026-12-02T00:00:00.000Z',
      });
      let season = createInitialSeason(draw, { seasonId: 'stage-guard-season' });
      const rng = createSeededRng('stage-guard-races');

      for (let i = 0; i < 33; i += 1) {
        const nextRace = season.races.find(
          (r) => r.status === 'scheduled' && r.stage === 'group_stage',
        )!;
        const order = fisherYatesShuffle(nextRace.participantCodes, rng);
        season = recordRaceResult(
          season,
          nextRace.id,
          {
            finishOrder: order,
            dnfCodes: [],
            fastestLapCode: order[0],
            lapsCompleted: 10,
            totalLaps: 10,
            redFlagged: false,
          },
          { completedAt: '2026-12-02T00:00:00.000Z' },
        );
      }

      expect(season.currentStage).toBe('regional_finals');
      const oldGroupRace = season.races[0];
      expect(() =>
        recordRaceResult(season, oldGroupRace.id, {
          finishOrder: [...oldGroupRace.participantCodes],
          dnfCodes: [],
          fastestLapCode: oldGroupRace.participantCodes[0],
          lapsCompleted: 10,
          totalLaps: 10,
          redFlagged: false,
        }),
      ).toThrow();
    });
  });

  describe('3. Deep Immutability Across All 70 State Transitions', () => {
    it('never mutates frozen input data or any prior SeasonState across all 70 races', () => {
      const frozenCountries = deepFreeze(COUNTRIES.map((c) => ({ ...c, flagColors: [...c.flagColors] as const })));
      const draw = deepFreeze(
        generateRegionalGroupDraw(frozenCountries, createSeededRng('freeze-seed'), {
          seed: 'freeze-seed',
          drawnAt: '2026-12-02T00:00:00.000Z',
        }),
      );

      let season = deepFreeze(createInitialSeason(draw, { seasonId: 'freeze-season' }));
      const raceRng = createSeededRng('freeze-races');

      for (let round = 1; round <= 70; round += 1) {
        const nextRace = season.races.find(
          (r) => r.status === 'scheduled' && r.stage === season.currentStage,
        )!;
        const input: RaceResultInput = deepFreeze({
          finishOrder: fisherYatesShuffle(nextRace.participantCodes, raceRng),
          dnfCodes: [],
          fastestLapCode: nextRace.participantCodes[0],
          lapsCompleted: 10,
          totalLaps: 10,
          redFlagged: false,
        });

        const snapshotBefore = structuredClone(season);
        const nextSeason = deepFreeze(
          recordRaceResult(season, nextRace.id, input, {
            completedAt: '2026-12-02T00:00:00.000Z',
          }),
        );

        expect(season).toEqual(snapshotBefore);
        season = nextSeason;
      }

      expect(season.status).toBe('completed');
      expect(season.completedRacesCount).toBe(70);
      expect(season.champion).not.toBeNull();
    });

    it('isolates GroupStanding from external mutation of caller participantCodes array', () => {
      const codes = ['IDN', 'JPN', 'KOR'];
      const standing = buildGroupStanding(
        {
          groupId: 'asia-A',
          stage: 'group_stage',
          regionId: 'asia',
          label: 'Grup A',
          participantCodes: codes,
          totalRaces: 3,
        },
        [],
      );

      codes.push('USA');
      expect(standing.participantCodes).toEqual(['IDN', 'JPN', 'KOR']);
    });
  });

  describe('4. Deterministic Fastest Lap Tie-Breaker & Unsorted Rows Resilience', () => {
    it('breaks Fastest Lap candidate ties deterministically across all 6 tie-breaker tiers', () => {
      const candidates: RegionalFastestLapCandidate[] = [
        {
          groupId: 'africa-C',
          qualifiersCount: 7,
          row: makeRow({ countryCode: 'ZMB', fastestLaps: 2, points: 20, wins: 1, bestFinish: 1, rank: 8 }),
        },
        {
          groupId: 'africa-A',
          qualifiersCount: 7,
          row: makeRow({ countryCode: 'AGO', fastestLaps: 2, points: 20, wins: 1, bestFinish: 1, rank: 8 }),
        },
        {
          groupId: 'africa-B',
          qualifiersCount: 7,
          row: makeRow({ countryCode: 'BWA', fastestLaps: 2, points: 20, wins: 1, bestFinish: 1, rank: 4 }),
        },
        {
          groupId: 'africa-B',
          qualifiersCount: 7,
          row: makeRow({ countryCode: 'KEN', fastestLaps: 2, points: 20, wins: 2, bestFinish: 1, rank: 9 }),
        },
        {
          groupId: 'africa-A',
          qualifiersCount: 7,
          row: makeRow({ countryCode: 'EGY', fastestLaps: 2, points: 25, wins: 0, bestFinish: 2, rank: 8 }),
        },
      ];

      const sortedForward = [...candidates].sort(compareFastestLapCandidates);
      const sortedReversed = [...candidates].reverse().sort(compareFastestLapCandidates);

      expect(sortedForward.map((c) => c.row.countryCode)).toEqual([
        'EGY', // highest points
        'KEN', // most wins among 20pt
        'BWA', // better group rank (#4 vs #8)
        'AGO', // ASCII code-point AGO < ZMB
        'ZMB',
      ]);
      expect(sortedReversed.map((c) => c.row.countryCode)).toEqual(
        sortedForward.map((c) => c.row.countryCode),
      );
    });

    it('handles unsorted/stale-rank standing rows safely in regional, finals, and playoff qualification', () => {
      const asiaCodes = getCountriesByRegion('asia').map((c) => c.code);

      const makeUnsortedGroup = (label: 'A' | 'B' | 'C', slice: readonly string[], flCode?: string): GroupStanding => {
        const canonicalRows: StandingRow[] = slice.map((code, idx) => ({
          rank: 99, // intentionally stale rank
          countryCode: code,
          points: 60 - idx * 2,
          racesCompleted: 3,
          wins: idx === 0 ? 2 : 0,
          podiums: idx < 3 ? 2 : 0,
          fastestLaps: code === flCode ? 3 : 0,
          bestFinish: idx + 1,
          dnfCount: 0,
        }));

        return {
          groupId: `asia-${label}`,
          stage: 'group_stage',
          regionId: 'asia',
          label: `Grup ${label}`,
          participantCodes: slice,
          rows: [...canonicalRows].reverse(), // intentionally reversed/unsorted
          completedRaces: 3,
          totalRaces: 3,
        };
      };

      const flWinnerInGroupA = asiaCodes[1]; // rank #2 in Group A by points
      const rank8GroupA = asiaCodes[7]; // overflow #8 in Group A
      const result = resolveRegionalGroupQualifiers('asia', [
        makeUnsortedGroup('C', asiaCodes.slice(32, 48)),
        makeUnsortedGroup('A', asiaCodes.slice(0, 16), flWinnerInGroupA),
        makeUnsortedGroup('B', asiaCodes.slice(16, 32)),
      ]);

      expect(result.fastestLapWinnerCode).toBe(flWinnerInGroupA);
      expect(result.fastestLapOverflow).toBe(true);
      expect(result.overflowSourceGroupId).toBe('asia-A');
      expect(result.fastestLapBonusCode).toBe(rank8GroupA);
      expect(result.qualifiedCodes).toHaveLength(22);

      // Zero fastest laps across entire region still resolves deterministically via overflow
      const zeroFlResult = resolveRegionalGroupQualifiers('asia', [
        makeUnsortedGroup('A', asiaCodes.slice(0, 16)),
        makeUnsortedGroup('B', asiaCodes.slice(16, 32)),
        makeUnsortedGroup('C', asiaCodes.slice(32, 48)),
      ]);
      expect(zeroFlResult.qualifiedCodes).toHaveLength(22);
      expect(new Set(zeroFlResult.qualifiedCodes).size).toBe(22);

      // Regional Finals & Play-off also handle unsorted rows deterministically
      const regionFinals = {} as Record<RegionId, GroupStanding>;
      for (const regionId of Object.keys(REGION_BY_ID) as RegionId[]) {
        const codes = getCountriesByRegion(regionId).slice(0, 22).map((c) => c.code);
        const rows = codes.map((code, idx) =>
          makeRow({
            rank: 22 - idx,
            countryCode: code,
            points: 100 - idx * 3,
            bestFinish: idx + 1,
          }),
        );
        regionFinals[regionId] = {
          groupId: `rf-${regionId}`,
          stage: 'regional_finals',
          regionId,
          label: regionId,
          participantCodes: codes,
          rows: [...rows].reverse(),
          completedRaces: 5,
          totalRaces: 5,
        };
      }

      const finals = resolveRegionalFinalQualifiers(regionFinals);
      expect(finals.directWorldChampionshipCodes).toHaveLength(20);
      expect(finals.playoffCodes).toHaveLength(20);

      const playoffStanding: GroupStanding = {
        groupId: 'playoff',
        stage: 'playoff',
        label: 'Play-off',
        participantCodes: finals.playoffCodes,
        rows: [...finals.playoffCodes]
          .map((code, idx) =>
            makeRow({
              rank: 20 - idx,
              countryCode: code,
              points: 50 - idx,
              bestFinish: idx + 1,
            }),
          )
          .reverse(),
        completedRaces: 5,
        totalRaces: 5,
      };
      const playoffResult = resolvePlayoffQualifiers(playoffStanding);
      expect(playoffResult.qualifiedCodes).toEqual(finals.playoffCodes.slice(0, 2));
    });
  });

  describe('5. RNG & Participant Uniqueness Defensive Guards', () => {
    it('rejects out-of-range RNG values and duplicate participantCodes', () => {
      expect(() => fisherYatesShuffle(['IDN', 'JPN'], () => 1)).toThrow(RangeError);
      expect(() => fisherYatesShuffle(['IDN', 'JPN'], () => -0.1)).toThrow(RangeError);
      expect(() => fisherYatesShuffle(['IDN', 'JPN'], () => Number.NaN)).toThrow(RangeError);

      expect(() => calculateStandings(['IDN', 'IDN', 'JPN'], [])).toThrow(/Duplicate/);
    });
  });
});
