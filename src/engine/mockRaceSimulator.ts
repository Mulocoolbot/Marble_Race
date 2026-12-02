import { RaceResultInputSchema } from '../types/schemas';
import type { CountryCode, RaceResultInput } from '../types/tournament';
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

export interface MockRaceSimulatorOptions {
  readonly scenario?: RaceScenario;
  readonly rng?: RandomFn;
  readonly seed?: string;
  readonly dnfCount?: number;
  readonly dnfProbability?: number;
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
        throw new RangeError('Skenario red_flag_under_3 membutuhkan minimal 2 totalLaps.');
      }
      return { redFlagged: true, lapsCompleted: Math.min(2, totalLaps - 1) };
    }
    case 'red_flag_under_half': {
      if (totalLaps < 7) {
        throw new RangeError('Skenario red_flag_under_half membutuhkan minimal 7 totalLaps.');
      }
      return { redFlagged: true, lapsCompleted: Math.floor((totalLaps - 1) / 2) };
    }
    case 'red_flag_over_half': {
      if (totalLaps < 5) {
        throw new RangeError('Skenario red_flag_over_half membutuhkan minimal 5 totalLaps.');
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
        `dnfCount (${options.dnfCount}) harus bilangan bulat antara 0 dan ${participantCount}.`,
      );
    }
    return options.dnfCount;
  }

  const probability = options.dnfProbability ?? 0.05;
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new RangeError(`dnfProbability (${probability}) harus berada di rentang [0, 1].`);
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
    throw new Error('Simulasi balapan membutuhkan minimal 1 peserta.');
  }
  const uniqueParticipants = new Set(participants);
  if (uniqueParticipants.size !== participants.length) {
    throw new Error('Daftar peserta simulasi mengandung kode negara duplikat.');
  }
  if (!Number.isInteger(totalLaps) || totalLaps < 1) {
    throw new RangeError(`totalLaps (${totalLaps}) harus bilangan bulat positif.`);
  }

  const rng: RandomFn =
    options.rng ?? (options.seed !== undefined ? createSeededRng(options.seed) : defaultRandom);
  const scenario: RaceScenario = options.scenario ?? 'normal';
  const { redFlagged, lapsCompleted } = resolveScenarioProgress(scenario, totalLaps);

  const shuffled = fisherYatesShuffle(participants, rng);
  const dnfCount = resolveDnfCount(participants.length, rng, options);
  const finisherCount = participants.length - dnfCount;

  const finishOrder = shuffled.slice(0, finisherCount);
  const dnfCodes = shuffled.slice(finisherCount);

  let fastestLapCode: CountryCode | null = null;
  if (lapsCompleted > 0) {
    const pool = finishOrder.length > 0 ? finishOrder : dnfCodes;
    const sample = rng();
    const index = Math.min(pool.length - 1, Math.floor(sample * pool.length));
    fastestLapCode = pool[index] ?? null;
  }

  return RaceResultInputSchema.parse({
    finishOrder,
    dnfCodes,
    fastestLapCode,
    lapsCompleted,
    totalLaps,
    redFlagged,
  });
}

export function createMockRaceAdapter(
  defaultOptions: MockRaceSimulatorOptions = {},
): RaceEngineAdapter {
  return {
    id: 'mock-skeleton-simulator',
    mode: 'instant',
    async runRace(request, signal) {
      if (signal?.aborted) {
        throw new Error('Simulasi balapan dibatalkan.');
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
        },
      );

      return RaceResultInputSchema.parse(result);
    },
  };
}
