import type { ActiveStageId, SeasonState } from '../types/tournament';

export interface StageDefinition {
  readonly id: ActiveStageId;
  readonly label: string;
  readonly raceRangeLabel: string;
  readonly unlockRequirement: string;
}

export const CHAMPIONSHIP_STAGES: readonly StageDefinition[] = [
  {
    id: 'group_stage',
    label: 'Regional Group Stage',
    raceRangeLabel: 'Races 1–33',
    unlockRequirement: 'Terbuka sejak awal musim.',
  },
  {
    id: 'regional_finals',
    label: 'Regional Finals',
    raceRangeLabel: 'Races 34–53',
    unlockRequirement: 'Terbuka setelah seluruh 33 balapan Regional Group Stage selesai.',
  },
  {
    id: 'playoff',
    label: 'Play-off',
    raceRangeLabel: 'Races 54–58',
    unlockRequirement: 'Terbuka setelah seluruh 20 balapan Regional Finals selesai.',
  },
  {
    id: 'world_championship',
    label: 'World Championship',
    raceRangeLabel: 'Races 59–70',
    unlockRequirement: 'Terbuka setelah seluruh 5 balapan Play-off selesai.',
  },
];

const STAGE_ORDER: Readonly<Record<ActiveStageId, number>> = {
  group_stage: 0,
  regional_finals: 1,
  playoff: 2,
  world_championship: 3,
};

export function isStageUnlocked(season: SeasonState, stage: ActiveStageId): boolean {
  if (season.currentStage === 'completed') {
    return true;
  }
  return STAGE_ORDER[stage] <= STAGE_ORDER[season.currentStage];
}

export function isStageCompleted(season: SeasonState, stage: ActiveStageId): boolean {
  if (season.currentStage === 'completed') {
    return true;
  }
  return STAGE_ORDER[stage] < STAGE_ORDER[season.currentStage];
}
