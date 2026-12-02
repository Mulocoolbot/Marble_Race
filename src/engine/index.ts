export {
  calculateRacePoints,
  getPointTableForGrid,
  GRID_POINT_TABLES,
  normalizePoints,
  resolvePointScale,
  type CalculatedRacePoints,
} from './scoring';

export {
  createSeededRng,
  defaultRandom,
  fisherYatesShuffle,
  generateRegionalGroupDraw,
  type GenerateRegionalDrawOptions,
  type RandomFn,
} from './draw';

export {
  buildGroupStanding,
  calculateStandings,
  compareAsciiCode,
  compareStandingRows,
  type BuildGroupStandingParams,
} from './standings';

export {
  compareFastestLapCandidates,
  resolvePlayoffQualifiers,
  resolveRegionalFinalQualifiers,
  resolveRegionalGroupQualifiers,
  type RegionalFastestLapCandidate,
} from './qualification';

export {
  createInitialSeason,
  GROUP_STAGE_ROUNDS_PER_GROUP,
  PLAYOFF_ROUNDS,
  recordRaceResult,
  REGIONAL_FINALS_ROUNDS_PER_REGION,
  TOTAL_SEASON_RACES,
  WORLD_CHAMPIONSHIP_ROUNDS,
  type CreateInitialSeasonOptions,
  type RecordRaceResultOptions,
} from './seasonManager';

export {
  type RaceEngineAdapter,
  type RaceExecutionRequest,
  type RaceScenario,
} from './raceAdapter';

export {
  createMockRaceAdapter,
  simulateMockRace,
  type MockRaceSimulatorOptions,
} from './mockRaceSimulator';
