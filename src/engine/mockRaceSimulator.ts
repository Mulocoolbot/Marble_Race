import { pickWeightedRandomWeather } from '../racing3d/weatherWeights';
import { RaceResultInputSchema } from '../types/schemas';
import {
  DNF_REASONS,
  type CountryCode,
  type DnfDetail,
  type RaceResultInput,
  type RaceWeather,
  type RedFlagReason,
} from '../types/tournament';
import {
  createSeededRng,
  defaultRandom,
  fisherYatesShuffle,
  type RandomFn,
} from './draw';
import type {
  RaceEngineAdapter,
  RaceExecutionRequest,
  RaceScenario,
} from './raceAdapter';

export type { RaceEngineAdapter, RaceExecutionRequest, RaceScenario };

export const DEFAULT_TRACK_IDS = [
  'monaco_harbor',
  'sahara_dunes',
  'alpine_ridge',
  'tokyo_bay_loop',
  'amazon_rapids',
  'nordic_circuit',
] as const;

export interface MockRaceSimulatorOptions {
  readonly scenario?: RaceScenario;
  readonly rng?: RandomFn;
  readonly seed?: string;
  readonly dnfCount?: number;
  readonly dnfProbability?: number;
  readonly trackId?: string;
  readonly weather?: RaceWeather;
}

function resolveScenarioProgress(
  scenario: RaceScenario,
  totalLaps: number,
): { readonly redFlagged: boolean; readonly lapsCompleted: number } {
  switch (scenario) {
    case 'normal':
      return { redFlagged: false, lapsCompleted: totalLaps };
    case 'red_flag_under_3': {
      if (totalLaps < 2) {
        throw new RangeError('Scenario red_flag_under_3 requires at least 2 totalLaps.');
      }
      return { redFlagged: true, lapsCompleted: Math.min(2, totalLaps - 1) };
    }
    case 'red_flag_under_half': {
      if (totalLaps < 7) {
        throw new RangeError('Scenario red_flag_under_half requires at least 7 totalLaps.');
      }
      return { redFlagged: true, lapsCompleted: Math.floor((totalLaps - 1) / 2) };
    }
    case 'red_flag_over_half': {
      if (totalLaps < 5) {
        throw new RangeError('Scenario red_flag_over_half requires at least 5 totalLaps.');
      }
      return { redFlagged: true, lapsCompleted: Math.ceil(totalLaps / 2) };
    }
  }
}

function resolveDnfCount(
  participantCount: number,
  rng: RandomFn,
  options: MockRaceSimulatorOptions,
): number {
  if (options.dnfCount !== undefined) {
    if (
      !Number.isInteger(options.dnfCount) ||
      options.dnfCount < 0 ||
      options.dnfCount > participantCount
    ) {
      throw new RangeError(
        `dnfCount (${options.dnfCount}) must be an integer between 0 and ${participantCount}.`,
      );
    }
    return options.dnfCount;
  }

  const probability = options.dnfProbability ?? 0.05;
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new RangeError(`dnfProbability (${probability}) must be within [0, 1].`);
  }

  const maxAutoDnf = Math.min(2, Math.max(0, participantCount - 1));
  let count = 0;
  for (let i = 0; i < participantCount && count < maxAutoDnf; i += 1) {
    if (rng() < probability) {
      count += 1;
    }
  }
  return count;
}

function pickFrom<T>(items: readonly T[], rng: RandomFn): T {
  const index = Math.min(items.length - 1, Math.floor(rng() * items.length));
  return items[index]!;
}

/**
 * Simulates a single race result using a clean RaceResultInput boundary
 * so Phase 2 physics can replace this without touching standings or Firestore.
 */
export function simulateMockRace(
  participants: readonly CountryCode[],
  totalLaps = 10,
  options: MockRaceSimulatorOptions = {},
): RaceResultInput {
  if (participants.length === 0) {
    throw new Error('Race simulation requires at least 1 participant.');
  }
  const uniqueParticipants = new Set(participants);
  if (uniqueParticipants.size !== participants.length) {
    throw new Error('Race simulation participant list contains duplicate country codes.');
  }
  if (!Number.isInteger(totalLaps) || totalLaps < 1) {
    throw new RangeError(`totalLaps (${totalLaps}) must be a positive integer.`);
  }

  const rng: RandomFn =
    options.rng ?? (options.seed !== undefined ? createSeededRng(options.seed) : defaultRandom);
  const scenario: RaceScenario = options.scenario ?? 'normal';
  const { redFlagged, lapsCompleted } = resolveScenarioProgress(scenario, totalLaps);

  const trackId = options.trackId ?? pickFrom(DEFAULT_TRACK_IDS, rng);
  const weather = options.weather ?? pickWeightedRandomWeather(rng);
  const qualifyingGrid = fisherYatesShuffle(participants, rng);

  const shuffled = fisherYatesShuffle(participants, rng);
  const dnfCount = resolveDnfCount(participants.length, rng, options);
  const finisherCount = participants.length - dnfCount;

  const finishOrder = shuffled.slice(0, finisherCount);
  const dnfCodes = shuffled.slice(finisherCount);

  let dnfDetails: Record<CountryCode, DnfDetail> | undefined;
  if (dnfCodes.length > 0) {
    const maxDnfLap = Math.max(1, lapsCompleted);
    dnfDetails = {};
    for (const code of dnfCodes) {
      dnfDetails[code] = {
        reason: pickFrom(DNF_REASONS, rng),
        lap: Math.min(maxDnfLap, Math.floor(rng() * maxDnfLap) + 1),
      };
    }
  }

  let redFlagReason: RedFlagReason | undefined;
  if (redFlagged) {
    redFlagReason =
      weather === 'storm' || weather === 'heavy_rain' ? 'extreme_weather' : 'mass_crash';
  }

  let fastestLapCode: CountryCode | null = null;
  let fastestLapMs: number | null = null;
  if (lapsCompleted > 0) {
    const pool = finishOrder.length > 0 ? finishOrder : dnfCodes;
    fastestLapCode = pickFrom(pool, rng);
    fastestLapMs = 14_500 + Math.floor(rng() * 10_500);
  }

  return RaceResultInputSchema.parse({
    finishOrder,
    dnfCodes,
    fastestLapCode,
    lapsCompleted,
    totalLaps,
    redFlagged,
    trackId,
    weather,
    qualifyingGrid,
    ...(dnfDetails ? { dnfDetails } : {}),
    ...(redFlagReason ? { redFlagReason } : {}),
    fastestLapMs,
  });
}

export function createMockRaceAdapter(
  defaultOptions: MockRaceSimulatorOptions = {},
): RaceEngineAdapter {
  return {
    id: 'mock-skeleton-simulator',
    mode: 'quick_sim',
    async runRace(request, signal) {
      if (signal?.aborted) {
        throw new Error('Race simulation was aborted.');
      }

      const seed =
        request.seed ??
        (defaultOptions.seed !== undefined
          ? `${defaultOptions.seed}:${request.seasonId}:${request.race.id}`
          : undefined);

      const result = simulateMockRace(
        request.race.participantCodes,
        request.totalLaps ?? 10,
        {
          ...defaultOptions,
          scenario: request.scenario ?? defaultOptions.scenario ?? 'normal',
          seed,
          trackId: request.trackId ?? request.race.trackId ?? defaultOptions.trackId,
          weather: request.weather ?? request.race.weather ?? defaultOptions.weather,
        },
      );

      return RaceResultInputSchema.parse(result);
    },
  };
}
