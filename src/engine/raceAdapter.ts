import type { RaceRecord, RaceResultInput } from '../types/tournament';

export type RaceScenario =
  | 'normal'
  | 'red_flag_under_3'
  | 'red_flag_under_half'
  | 'red_flag_over_half';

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
  >;
  readonly totalLaps?: number;
  readonly scenario?: RaceScenario;
  readonly seed?: string;
}

export interface RaceEngineAdapter {
  readonly id: string;
  readonly mode: 'instant' | 'interactive';
  runRace(request: RaceExecutionRequest, signal?: AbortSignal): Promise<RaceResultInput>;
}
