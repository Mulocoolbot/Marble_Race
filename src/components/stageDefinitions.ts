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
    unlockRequirement: 'Unlocked from the start of the season.',
  },
  {
    id: 'regional_finals',
    label: 'Regional Finals',
    raceRangeLabel: 'Races 34–53',
    unlockRequirement: 'Unlocks after all 33 Regional Group Stage races are completed.',
  },
  {
    id: 'playoff',
    label: 'Play-off',
    raceRangeLabel: 'Races 54–58',
    unlockRequirement: 'Unlocks after all 20 Regional Finals races are completed.',
  },
  {
    id: 'world_championship',
    label: 'World Championship',
    raceRangeLabel: 'Races 59–70',
    unlockRequirement: 'Unlocks after all 5 Play-off races are completed.',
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
