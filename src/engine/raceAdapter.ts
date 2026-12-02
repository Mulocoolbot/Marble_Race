import { RaceResultInputSchema } from '../types/schemas';
import type {
  CountryCode,
  RaceRecord,
  RaceResultInput,
  RaceWeather,
} from '../types/tournament';

export type RaceScenario =
  | 'normal'
  | 'red_flag_under_3'
  | 'red_flag_under_half'
  | 'red_flag_over_half';

export type RaceAdapterMode = 'quick_sim' | 'live_3d';

export interface RaceExecutionRequest {
  readonly seasonId: string;
  readonly race: Pick<
    RaceRecord,
    | 'id'
    | 'globalRound'
    | 'stage'
    | 'groupId'
    | 'regionId'
    | 'stageRound'
    | 'gridSize'
    | 'participantCodes'
    | 'trackId'
    | 'weather'
    | 'qualifyingGrid'
  >;
  readonly totalLaps?: number;
  readonly scenario?: RaceScenario;
  readonly seed?: string;
  readonly trackId?: string;
  readonly weather?: RaceWeather;
  readonly qualifyingGrid?: readonly CountryCode[];
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
}

export interface RaceEngineAdapter {
  readonly id: string;
  readonly mode: RaceAdapterMode;
  runRace(request: RaceExecutionRequest, signal?: AbortSignal): Promise<RaceResultInput>;
}

export interface Live3DRaceBridgeOptions {
  readonly onRaceStart?: (request: RaceExecutionRequest) => void;
}

export interface Live3DRaceBridge {
  readonly adapter: RaceEngineAdapter;
  getPendingRequest(): RaceExecutionRequest | null;
  submitResult(result: RaceResultInput): void;
  cancel(reason?: string): void;
}

interface PendingLive3DRace {
  readonly request: RaceExecutionRequest;
  readonly resolve: (result: RaceResultInput) => void;
  readonly reject: (error: Error) => void;
  readonly cleanupAbort: () => void;
}

export function createLive3DRaceAdapter(
  options: Live3DRaceBridgeOptions = {},
): Live3DRaceBridge {
  let pending: PendingLive3DRace | null = null;

  const clearPending = () => {
    if (!pending) {
      return;
    }
    pending.cleanupAbort();
    pending = null;
  };

  const adapter: RaceEngineAdapter = {
    id: 'live-3d-arena',
    mode: 'live_3d',
    runRace(request, signal) {
      if (signal?.aborted) {
        return Promise.reject(new Error('Live 3D race was aborted before start.'));
      }
      if (pending !== null) {
        return Promise.reject(
          new Error(
            `Live 3D arena is already running race "${pending.request.race.id}".`,
          ),
        );
      }

      return new Promise<RaceResultInput>((resolve, reject) => {
        const onAbort = () => {
          clearPending();
          reject(new Error('Live 3D race was aborted.'));
        };

        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
        }

        pending = {
          request,
          resolve,
          reject,
          cleanupAbort: () => {
            signal?.removeEventListener('abort', onAbort);
          },
        };

        options.onRaceStart?.(request);
      });
    },
  };

  return {
    adapter,
    getPendingRequest() {
      return pending?.request ?? null;
    },
    submitResult(result) {
      if (!pending) {
        throw new Error('No active Live 3D race is waiting for a result.');
      }
      const parsed = RaceResultInputSchema.parse(result);
      const current = pending;
      clearPending();
      current.resolve(parsed);
    },
    cancel(reason = 'Live 3D race was cancelled.') {
      if (!pending) {
        return;
      }
      const current = pending;
      clearPending();
      current.reject(new Error(reason));
    },
  };
}
