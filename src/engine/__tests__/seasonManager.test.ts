import { describe, expect, it } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { SeasonStateSchema } from '../../types/schemas';
import type { RaceResultInput, SeasonState } from '../../types/tournament';
import {
  createSeededRng,
  fisherYatesShuffle,
  generateRegionalGroupDraw,
} from '../draw';
import { createInitialSeason, recordRaceResult } from '../seasonManager';

function simulateFull70RaceSeason(seed: string): SeasonState {
  const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng(seed), {
    seed,
    drawnAt: '2026-12-02T00:00:00.000Z',
  });
  let season = createInitialSeason(draw, { seasonId: `season-${seed}` });
  const raceRng = createSeededRng(`${seed}-races`);

  while (season.currentStage !== 'completed') {
    const nextRace = season.races.find(
      (race) => race.status === 'scheduled' && race.stage === season.currentStage,
    );
    expect(nextRace).toBeDefined();

    const shuffledOrder = fisherYatesShuffle(nextRace!.participantCodes, raceRng);
    const isHalfRedFlag = nextRace!.globalRound % 19 === 0;
    const isZeroRedFlag = nextRace!.globalRound === 25;
    const hasDnf = nextRace!.globalRound % 11 === 0;

    const dnfCodes = hasDnf ? shuffledOrder.slice(-2) : [];
    const finishOrder = hasDnf ? shuffledOrder.slice(0, -2) : shuffledOrder;

    const result: RaceResultInput = {
      finishOrder,
      dnfCodes,
      fastestLapCode: finishOrder[nextRace!.globalRound % 4] ?? finishOrder[0] ?? null,
      lapsCompleted: isZeroRedFlag ? 2 : isHalfRedFlag ? 4 : 10,
      totalLaps: 10,
      redFlagged: isZeroRedFlag || isHalfRedFlag,
    };

    season = recordRaceResult(season, nextRace!.id, result, {
      completedAt: '2026-12-02T00:00:00.000Z',
    });
  }

  return season;
}

describe('70-Race Season Manager State Machine', () => {
  it('simulates all 70 races (33 GS + 20 RF + 5 PO + 12 WC) to crown a World Champion', () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('init-check'), {
      seed: 'init-check',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const initial = createInitialSeason(draw, { seasonId: 'season-init-check' });

    expect(initial.currentStage).toBe('group_stage');
    expect(initial.races).toHaveLength(33);
    expect(initial.standings.groupStage).toHaveLength(11);
    expect(initial.completedRacesCount).toBe(0);
    expect(initial.champion).toBeNull();

    const completed = simulateFull70RaceSeason('marble-2026');

    expect(SeasonStateSchema.safeParse(completed).success).toBe(true);
    expect(completed.status).toBe('completed');
    expect(completed.currentStage).toBe('completed');
    expect(completed.completedRacesCount).toBe(70);
    expect(completed.races).toHaveLength(70);

    expect(completed.races.filter((r) => r.stage === 'group_stage')).toHaveLength(33);
    expect(completed.races.filter((r) => r.stage === 'regional_finals')).toHaveLength(20);
    expect(completed.races.filter((r) => r.stage === 'playoff')).toHaveLength(5);
    expect(completed.races.filter((r) => r.stage === 'world_championship')).toHaveLength(12);

    expect(completed.standings.regionalFinals).toHaveLength(4);
    expect(completed.standings.playoff?.participantCodes).toHaveLength(20);
    expect(completed.standings.worldChampionship?.participantCodes).toHaveLength(22);

    expect(completed.qualifications.regionalGroups.africa?.qualifiedCodes).toHaveLength(22);
    expect(completed.qualifications.regionalGroups.americas_oceania?.qualifiedCodes).toHaveLength(22);
    expect(completed.qualifications.regionalGroups.asia?.qualifiedCodes).toHaveLength(22);
    expect(completed.qualifications.regionalGroups.europe?.qualifiedCodes).toHaveLength(22);
    expect(completed.qualifications.regionalFinals?.directWorldChampionshipCodes).toHaveLength(20);
    expect(completed.qualifications.regionalFinals?.playoffCodes).toHaveLength(20);
    expect(completed.qualifications.playoff?.qualifiedCodes).toHaveLength(2);
    expect(completed.qualifications.worldChampionshipParticipants).toHaveLength(22);
    expect(new Set(completed.qualifications.worldChampionshipParticipants).size).toBe(22);

    expect(completed.champion).toBe(completed.standings.worldChampionship?.rows[0].countryCode);
  });

  it('populates randomized 195-country racerRoster from racerPool and remains backward-compatible with Sprint 4 saves', () => {
    const drawA = generateRegionalGroupDraw(COUNTRIES, createSeededRng('roster-seed-a'), {
      seed: 'roster-seed-a',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const drawB = generateRegionalGroupDraw(COUNTRIES, createSeededRng('roster-seed-b'), {
      seed: 'roster-seed-b',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });

    const seasonA = createInitialSeason(drawA, { seasonId: 'season-roster-a' });
    const seasonB = createInitialSeason(drawB, { seasonId: 'season-roster-b' });

    expect(seasonA.racerRoster).toBeDefined();
    expect(Object.keys(seasonA.racerRoster ?? {})).toHaveLength(195);
    for (const country of COUNTRIES) {
      const assigned = seasonA.racerRoster?.[country.code];
      expect(assigned).toBeDefined();
      expect(country.racerPool).toContain(assigned);
    }

    const differingEntries = COUNTRIES.filter(
      (country) => seasonA.racerRoster?.[country.code] !== seasonB.racerRoster?.[country.code],
    );
    expect(differingEntries.length).toBeGreaterThan(100);

    // Legacy Sprint 4 save without racerRoster or Phase 2 race fields remains valid
    const legacySeason = {
      ...seasonA,
      racerRoster: undefined,
    };
    delete legacySeason.racerRoster;
    expect(SeasonStateSchema.safeParse(legacySeason).success).toBe(true);
  });

  it('keeps state immutable and enforces guards against duplicate, invalid, or post-completion races', () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('guard-seed'), {
      seed: 'guard-seed',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const initial = createInitialSeason(draw, { seasonId: 'guard-season' });
    const firstRace = initial.races[0];

    const updated = recordRaceResult(
      initial,
      firstRace.id,
      {
        finishOrder: [...firstRace.participantCodes],
        dnfCodes: [],
        fastestLapCode: firstRace.participantCodes[0],
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
      },
      { completedAt: '2026-12-02T00:00:00.000Z' },
    );

    expect(initial.completedRacesCount).toBe(0);
    expect(updated.completedRacesCount).toBe(1);

    expect(() =>
      recordRaceResult(updated, firstRace.id, {
        finishOrder: [...firstRace.participantCodes],
        dnfCodes: [],
        fastestLapCode: firstRace.participantCodes[0],
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
      }),
    ).toThrow();

    const outsider = draw.regions.europe[0].countryCodes[0];
    const secondRace = updated.races[1];
    expect(() =>
      recordRaceResult(updated, secondRace.id, {
        finishOrder: [outsider, ...secondRace.participantCodes.slice(1)],
        dnfCodes: [],
        fastestLapCode: outsider,
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
      }),
    ).toThrow();

    const finished = simulateFull70RaceSeason('guard-seed');
    expect(() =>
      recordRaceResult(finished, finished.races[69].id, {
        finishOrder: [...finished.races[69].participantCodes],
        dnfCodes: [],
        fastestLapCode: finished.races[69].participantCodes[0],
        lapsCompleted: 10,
        totalLaps: 10,
        redFlagged: false,
      }),
    ).toThrow();
  });
});
