import { COUNTRIES } from '../data/countries';
import { REGIONS } from '../data/regions';
import {
  GroupDrawResultSchema,
  RaceResultInputSchema,
  SeasonStateSchema,
} from '../types/schemas';
import type {
  Country,
  CountryCode,
  GroupDrawResult,
  GroupStanding,
  RaceRecord,
  RaceResultInput,
  RegionalGroupQualificationResult,
  RegionId,
  SeasonQualifications,
  SeasonStandings,
  SeasonState,
  StageId,
} from '../types/tournament';
import { createSeededRng, defaultRandom, type RandomFn } from './draw';
import {
  resolvePlayoffQualifiers,
  resolveRegionalFinalQualifiers,
  resolveRegionalGroupQualifiers,
} from './qualification';
import { calculateRacePoints } from './scoring';
import { buildGroupStanding } from './standings';

export const TOTAL_SEASON_RACES = 70 as const;
export const GROUP_STAGE_ROUNDS_PER_GROUP = 3 as const;
export const REGIONAL_FINALS_ROUNDS_PER_REGION = 5 as const;
export const PLAYOFF_ROUNDS = 5 as const;
export const WORLD_CHAMPIONSHIP_ROUNDS = 12 as const;

export interface CreateInitialSeasonOptions {
  readonly seasonId?: string;
  readonly rng?: RandomFn;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
}

export interface RecordRaceResultOptions {
  readonly completedAt?: string;
}

/**
 * Picks one authentic fictional racer per country from each country's 10-name pool.
 */
export function generateSeasonRacerRoster(
  countries: readonly Country[] = COUNTRIES,
  rng: RandomFn = defaultRandom,
): Readonly<Record<CountryCode, string>> {
  const roster: Record<CountryCode, string> = {};
  for (const country of countries) {
    const pool = country.racerPool;
    if (pool.length === 0) {
      throw new Error(`Country ${country.code} has an empty racerPool.`);
    }
    const sample = rng();
    const index = Math.min(pool.length - 1, Math.floor(sample * pool.length));
    roster[country.code] = pool[index]!;
  }
  return roster;
}

/**
 * Creates the initial season state with all 33 Group Stage races scheduled.
 */
export function createInitialSeason(
  drawResult: GroupDrawResult,
  options: CreateInitialSeasonOptions = {},
): SeasonState {
  const validatedDraw = GroupDrawResultSchema.parse(drawResult);
  const seasonId = options.seasonId ?? `season-${validatedDraw.seed ?? validatedDraw.drawnAt}`;
  const rosterRng =
    options.rng ??
    (validatedDraw.seed !== undefined
      ? createSeededRng(`${validatedDraw.seed}:roster`)
      : defaultRandom);
  const racerRoster = options.racerRoster ?? generateSeasonRacerRoster(COUNTRIES, rosterRng);

  const allRegionalGroups = REGIONS.flatMap(
    (regionConfig) => validatedDraw.regions[regionConfig.id],
  );

  const scheduledRaces: RaceRecord[] = [];
  let globalRound = 1;

  for (let stageRound = 1; stageRound <= GROUP_STAGE_ROUNDS_PER_GROUP; stageRound += 1) {
    for (const group of allRegionalGroups) {
      scheduledRaces.push({
        id: `gs-${group.id}-r${stageRound}`,
        globalRound,
        stage: 'group_stage',
        groupId: group.id,
        regionId: group.regionId,
        stageRound,
        gridSize: group.gridSize,
        participantCodes: group.countryCodes,
        status: 'scheduled',
        result: null,
        pointScale: null,
        pointsAwarded: {},
        completedAt: null,
      });
      globalRound += 1;
    }
  }

  const groupStageStandings = allRegionalGroups.map((group) =>
    buildGroupStanding(
      {
        groupId: group.id,
        stage: 'group_stage',
        regionId: group.regionId,
        label: `Group ${group.label}`,
        participantCodes: group.countryCodes,
        totalRaces: GROUP_STAGE_ROUNDS_PER_GROUP,
      },
      scheduledRaces,
    ),
  );

  const initialState: SeasonState = {
    seasonId,
    status: 'in_progress',
    currentStage: 'group_stage',
    totalPlannedRaces: TOTAL_SEASON_RACES,
    completedRacesCount: 0,
    racerRoster,
    groupDraw: validatedDraw,
    races: scheduledRaces,
    standings: {
      groupStage: groupStageStandings,
      regionalFinals: [],
      playoff: null,
      worldChampionship: null,
    },
    qualifications: {
      regionalGroups: {},
      regionalFinals: null,
      playoff: null,
      worldChampionshipParticipants: [],
    },
    champion: null,
  };

  return SeasonStateSchema.parse(initialState);
}

function validateParticipantsMatchRace(
  result: RaceResultInput,
  race: RaceRecord,
): void {
  const expectedSet = new Set(race.participantCodes);
  const actualParticipants = [...result.finishOrder, ...result.dnfCodes];

  if (actualParticipants.length !== race.participantCodes.length) {
    throw new Error(
      `Race result participant count (${actualParticipants.length}) does not match race ${race.id} (${race.participantCodes.length}).`,
    );
  }

  for (const code of actualParticipants) {
    if (!expectedSet.has(code)) {
      throw new Error(`Country ${code} is not a scheduled participant in race ${race.id}.`);
    }
  }
}

/**
 * Records a completed race result immutably, updates standings, and triggers
 * stage transitions automatically up to crowning the World Champion at race 70.
 */
export function recordRaceResult(
  season: SeasonState,
  raceId: string,
  result: RaceResultInput,
  options: RecordRaceResultOptions = {},
): SeasonState {
  if (season.status === 'completed' || season.currentStage === 'completed') {
    throw new Error('Season is already completed; cannot record additional races.');
  }

  const raceIndex = season.races.findIndex((race) => race.id === raceId);
  if (raceIndex === -1) {
    throw new Error(`Race with id "${raceId}" was not found.`);
  }

  const targetRace = season.races[raceIndex];
  if (targetRace.status === 'completed') {
    throw new Error(`Race "${raceId}" has already been recorded.`);
  }
  if (targetRace.stage !== season.currentStage) {
    throw new Error(
      `Race "${raceId}" belongs to stage ${targetRace.stage}, not active stage ${season.currentStage}.`,
    );
  }

  const parsedResult = RaceResultInputSchema.parse(result);
  validateParticipantsMatchRace(parsedResult, targetRace);

  const scoring = calculateRacePoints(targetRace.gridSize, parsedResult);
  const completedRace: RaceRecord = {
    ...targetRace,
    status: 'completed',
    result: parsedResult,
    pointScale: scoring.pointScale,
    pointsAwarded: scoring.pointsAwarded,
    completedAt: options.completedAt ?? new Date().toISOString(),
    ...(parsedResult.trackId !== undefined ? { trackId: parsedResult.trackId } : {}),
    ...(parsedResult.weather !== undefined ? { weather: parsedResult.weather } : {}),
    ...(parsedResult.qualifyingGrid !== undefined
      ? { qualifyingGrid: parsedResult.qualifyingGrid }
      : {}),
    ...(parsedResult.dnfDetails !== undefined ? { dnfDetails: parsedResult.dnfDetails } : {}),
    ...(parsedResult.redFlagReason !== undefined && parsedResult.redFlagReason !== null
      ? { redFlagReason: parsedResult.redFlagReason }
      : {}),
    ...(parsedResult.fastestLapMs !== undefined && parsedResult.fastestLapMs !== null
      ? { fastestLapMs: parsedResult.fastestLapMs }
      : {}),
  };

  const nextRaces: RaceRecord[] = season.races.map((race, idx) =>
    idx === raceIndex ? completedRace : race,
  );
  const nextCompletedCount = season.completedRacesCount + 1;

  let nextStandings: SeasonStandings = { ...season.standings };
  if (targetRace.stage === 'group_stage') {
    nextStandings = {
      ...nextStandings,
      groupStage: season.standings.groupStage.map((standing) =>
        standing.groupId === targetRace.groupId
          ? buildGroupStanding(
              {
                groupId: standing.groupId,
                stage: standing.stage,
                regionId: standing.regionId,
                label: standing.label,
                participantCodes: standing.participantCodes,
                totalRaces: standing.totalRaces,
              },
              nextRaces,
            )
          : standing,
      ),
    };
  } else if (targetRace.stage === 'regional_finals') {
    nextStandings = {
      ...nextStandings,
      regionalFinals: season.standings.regionalFinals.map((standing) =>
        standing.groupId === targetRace.groupId
          ? buildGroupStanding(
              {
                groupId: standing.groupId,
                stage: standing.stage,
                regionId: standing.regionId,
                label: standing.label,
                participantCodes: standing.participantCodes,
                totalRaces: standing.totalRaces,
              },
              nextRaces,
            )
          : standing,
      ),
    };
  } else if (targetRace.stage === 'playoff' && season.standings.playoff) {
    const playoffStanding = season.standings.playoff;
    nextStandings = {
      ...nextStandings,
      playoff: buildGroupStanding(
        {
          groupId: playoffStanding.groupId,
          stage: playoffStanding.stage,
          label: playoffStanding.label,
          participantCodes: playoffStanding.participantCodes,
          totalRaces: playoffStanding.totalRaces,
        },
        nextRaces,
      ),
    };
  } else if (targetRace.stage === 'world_championship' && season.standings.worldChampionship) {
    const wcStanding = season.standings.worldChampionship;
    nextStandings = {
      ...nextStandings,
      worldChampionship: buildGroupStanding(
        {
          groupId: wcStanding.groupId,
          stage: wcStanding.stage,
          label: wcStanding.label,
          participantCodes: wcStanding.participantCodes,
          totalRaces: wcStanding.totalRaces,
        },
        nextRaces,
      ),
    };
  }

  let nextStage: StageId = season.currentStage;
  let nextStatus: 'in_progress' | 'completed' = season.status;
  let nextQualifications: SeasonQualifications = { ...season.qualifications };
  let nextChampion = season.champion;

  const currentStageCompleted = nextRaces
    .filter((race) => race.stage === season.currentStage)
    .every((race) => race.status === 'completed');

  if (currentStageCompleted) {
    if (season.currentStage === 'group_stage') {
      const regionalGroupsMap: Partial<Record<RegionId, RegionalGroupQualificationResult>> = {};
      for (const regionConfig of REGIONS) {
        regionalGroupsMap[regionConfig.id] = resolveRegionalGroupQualifiers(
          regionConfig.id,
          nextStandings.groupStage,
        );
      }

      let nextGlobalRound = nextRaces.length + 1;
      for (let stageRound = 1; stageRound <= REGIONAL_FINALS_ROUNDS_PER_REGION; stageRound += 1) {
        for (const regionConfig of REGIONS) {
          const qual = regionalGroupsMap[regionConfig.id]!;
          nextRaces.push({
            id: `rf-${regionConfig.id}-r${stageRound}`,
            globalRound: nextGlobalRound,
            stage: 'regional_finals',
            groupId: `rf-${regionConfig.id}`,
            regionId: regionConfig.id,
            stageRound,
            gridSize: 22,
            participantCodes: qual.qualifiedCodes,
            status: 'scheduled',
            result: null,
            pointScale: null,
            pointsAwarded: {},
            completedAt: null,
          });
          nextGlobalRound += 1;
        }
      }

      const regionalFinalsStandings = REGIONS.map((regionConfig) => {
        const qual = regionalGroupsMap[regionConfig.id]!;
        return buildGroupStanding(
          {
            groupId: `rf-${regionConfig.id}`,
            stage: 'regional_finals',
            regionId: regionConfig.id,
            label: `${regionConfig.displayName} Final`,
            participantCodes: qual.qualifiedCodes,
            totalRaces: REGIONAL_FINALS_ROUNDS_PER_REGION,
          },
          nextRaces,
        );
      });

      nextStandings = {
        ...nextStandings,
        regionalFinals: regionalFinalsStandings,
      };
      nextQualifications = {
        ...nextQualifications,
        regionalGroups: regionalGroupsMap,
      };
      nextStage = 'regional_finals';
    } else if (season.currentStage === 'regional_finals') {
      const byRegion = {} as Record<RegionId, GroupStanding>;
      for (const regionConfig of REGIONS) {
        const standing = nextStandings.regionalFinals.find(
          (item) => item.regionId === regionConfig.id,
        );
        if (!standing) {
          throw new Error(`Regional Finals standings for ${regionConfig.id} not found.`);
        }
        byRegion[regionConfig.id] = standing;
      }

      const finalsQualification = resolveRegionalFinalQualifiers(byRegion);
      let nextGlobalRound = nextRaces.length + 1;
      for (let stageRound = 1; stageRound <= PLAYOFF_ROUNDS; stageRound += 1) {
        nextRaces.push({
          id: `po-r${stageRound}`,
          globalRound: nextGlobalRound,
          stage: 'playoff',
          groupId: 'playoff',
          stageRound,
          gridSize: 20,
          participantCodes: finalsQualification.playoffCodes,
          status: 'scheduled',
          result: null,
          pointScale: null,
          pointsAwarded: {},
          completedAt: null,
        });
        nextGlobalRound += 1;
      }

      nextStandings = {
        ...nextStandings,
        playoff: buildGroupStanding(
          {
            groupId: 'playoff',
            stage: 'playoff',
            label: 'Play-off',
            participantCodes: finalsQualification.playoffCodes,
            totalRaces: PLAYOFF_ROUNDS,
          },
          nextRaces,
        ),
      };
      nextQualifications = {
        ...nextQualifications,
        regionalFinals: finalsQualification,
      };
      nextStage = 'playoff';
    } else if (season.currentStage === 'playoff') {
      if (!nextStandings.playoff || !nextQualifications.regionalFinals) {
        throw new Error('Play-off or Regional Finals data incomplete for World Championship transition.');
      }

      const playoffQualification = resolvePlayoffQualifiers(nextStandings.playoff);
      const worldChampionshipParticipants = [
        ...nextQualifications.regionalFinals.directWorldChampionshipCodes,
        ...playoffQualification.qualifiedCodes,
      ];

      let nextGlobalRound = nextRaces.length + 1;
      for (let stageRound = 1; stageRound <= WORLD_CHAMPIONSHIP_ROUNDS; stageRound += 1) {
        nextRaces.push({
          id: `wc-r${stageRound}`,
          globalRound: nextGlobalRound,
          stage: 'world_championship',
          groupId: 'world_championship',
          stageRound,
          gridSize: 22,
          participantCodes: worldChampionshipParticipants,
          status: 'scheduled',
          result: null,
          pointScale: null,
          pointsAwarded: {},
          completedAt: null,
        });
        nextGlobalRound += 1;
      }

      nextStandings = {
        ...nextStandings,
        worldChampionship: buildGroupStanding(
          {
            groupId: 'world_championship',
            stage: 'world_championship',
            label: 'World Championship',
            participantCodes: worldChampionshipParticipants,
            totalRaces: WORLD_CHAMPIONSHIP_ROUNDS,
          },
          nextRaces,
        ),
      };
      nextQualifications = {
        ...nextQualifications,
        playoff: playoffQualification,
        worldChampionshipParticipants,
      };
      nextStage = 'world_championship';
    } else if (season.currentStage === 'world_championship') {
      const winnerRow = nextStandings.worldChampionship?.rows[0];
      if (!winnerRow) {
        throw new Error('World Championship standings empty; cannot determine champion.');
      }

      nextChampion = winnerRow.countryCode;
      nextStage = 'completed';
      nextStatus = 'completed';
    }
  }

  const nextSeason: SeasonState = {
    ...season,
    status: nextStatus,
    currentStage: nextStage,
    completedRacesCount: nextCompletedCount,
    races: nextRaces,
    standings: nextStandings,
    qualifications: nextQualifications,
    champion: nextChampion,
  };

  return SeasonStateSchema.parse(nextSeason);
}
