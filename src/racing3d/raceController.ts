import type RAPIER_NS from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { fisherYatesShuffle, createSeededRng } from '../engine/draw';
import type { RaceScenario } from '../engine/raceAdapter';
import {
  calculateRacePoints,
  GRID_POINT_TABLES,
  type CalculatedRacePoints,
} from '../engine/scoring';
import { RaceResultInputSchema } from '../types/schemas';
import type {
  CountryCode,
  DnfDetail,
  DnfReason,
  RaceResultInput,
  RaceWeather,
  RedFlagReason,
} from '../types/tournament';
import {
  CAMERA_DIRECTOR_TUNING,
  computeEmergencySpawnImpulse,
  EMERGENCY_MARBLE_TUNING,
  RACE_PACING_TUNING,
  YELLOW_FLAG_TUNING,
} from './physicsTuning';
import {
  buildTrackPhysics,
  createMarbleRigidBody,
  createPhysicsWorld,
  createStartGateBarrier,
  QUALIFYING_MARBLE_COLLISION_GROUPS,
  type BuiltTrackPhysics,
  type StartGateController,
} from './trackBuilder';
import type { ConveyorVisualSyncState, RapierModule } from './conveyorPhysics';
import {
  buildStaggeredGridSpawnPoints,
  didCrossGateForwardWithFraction,
  getOrSampleTrackSpline,
  projectPointToTrackWindow,
  samplePointAtT,
  signedGateDistance,
} from './trackSpline';
import type {
  CheckpointGateSpec,
  SampledTrackData,
  TrackBlueprint,
  Vec3Tuple,
} from './trackTypes';
import {
  MARBLE_RADIUS,
  PHYSICS_DT,
} from './trackTypes';
import {
  createWeatherPhysicsController,
  normalizeLiveWeather,
  type LiveWeatherType,
  type WeatherControllerOptions,
  type WeatherPhysicsController,
  type WeatherPhysicsState,
} from './weatherSystem';

export type RacePhase =
  | 'IDLE'
  | 'TRACK_INTRO'
  | 'QUALIFYING_SPRINT'
  | 'GRID_READY'
  | 'RACING_10_LAPS'
  | 'FINISHED'
  | 'RED_FLAGGED';

export type RaceFlagStatus = 'GREEN' | 'YELLOW' | 'RED' | 'CHEQUERED';

export type MarbleRaceStatus = 'qualifying' | 'grid' | 'racing' | 'finished' | 'dnf';

export interface MarbleTransformSnapshot {
  readonly code: CountryCode;
  readonly position: Vec3Tuple;
  readonly quaternion: readonly [number, number, number, number];
  readonly velocity: Vec3Tuple;
  readonly sampleT: number;
  readonly status: MarbleRaceStatus;
  readonly isStuck: boolean;
}

export interface MarbleImpactEvent {
  readonly code: CountryCode;
  readonly position: Vec3Tuple;
  readonly impulse: number;
  readonly simTimeSec: number;
}

export interface EmergencyMarbleSnapshot {
  readonly active: boolean;
  readonly targetCode: CountryCode | null;
  readonly position: Vec3Tuple | null;
  readonly quaternion: readonly [number, number, number, number] | null;
  readonly respawnCount: number;
}

export interface QualifyingEntrySnapshot {
  readonly code: CountryCode;
  readonly rank: number | null;
  readonly status: 'pending' | 'running' | 'finished' | 'dnf';
  readonly startTimeMs?: number | null;
  readonly qualifyingTimeMs: number | null;
  readonly gapToPoleMs: number | null;
}

export const PHOTO_FINISH_VAR_THRESHOLD_SEC = CAMERA_DIRECTOR_TUNING.photoFinishThresholdSec;

export interface PhotoFinishSnapshot {
  readonly triggered: boolean;
  readonly winnerCode: CountryCode;
  readonly runnerUpCode: CountryCode;
  readonly winnerFinishTimeSec: number;
  readonly runnerUpFinishTimeSec: number;
  readonly gapSec: number;
  readonly gapMs: number;
  readonly formattedGap: string;
}

export interface PhotoFinishCandidate {
  readonly code: CountryCode;
  readonly status: MarbleRaceStatus;
  readonly finishTimeSec: number | null;
}

export function computePhotoFinishSnapshot(
  p1: PhotoFinishCandidate | null | undefined,
  p2: PhotoFinishCandidate | null | undefined,
  thresholdSec = PHOTO_FINISH_VAR_THRESHOLD_SEC,
): PhotoFinishSnapshot | null {
  if (!p1 || !p2) return null;
  if (p1.status !== 'finished' || p2.status !== 'finished') return null;
  if (p1.finishTimeSec === null || p2.finishTimeSec === null) return null;
  const rawGapSec = Math.max(0, p2.finishTimeSec - p1.finishTimeSec);
  const gapMs = Math.round(rawGapSec * 1000);
  const thresholdMs = Math.round(thresholdSec * 1000);
  if (gapMs >= thresholdMs) return null;
  const gapSec = Number((gapMs / 1000).toFixed(3));
  return {
    triggered: true,
    winnerCode: p1.code,
    runnerUpCode: p2.code,
    winnerFinishTimeSec: p1.finishTimeSec,
    runnerUpFinishTimeSec: p2.finishTimeSec,
    gapSec,
    gapMs,
    formattedGap: `+${(gapMs / 1000).toFixed(3)}s`,
  };
}

export interface QualifyingSessionSnapshot {
  readonly mode: 'solo';
  readonly currentRunnerCode: CountryCode | null;
  readonly currentRunnerIndex: number;
  readonly activeRunnerCodes?: readonly CountryCode[];
  readonly latestLaunchedCode?: CountryCode | null;
  readonly latestLaunchIndex?: number;
  readonly latestLaunchedAtSec?: number | null;
  readonly totalRunners: number;
  readonly completedCount: number;
  readonly currentRunElapsedMs: number;
  readonly provisionalPoleCode: CountryCode | null;
  readonly provisionalPoleMs: number | null;
  readonly entries: readonly QualifyingEntrySnapshot[];
}

export interface PendingPhaseTransition {
  readonly from: RacePhase;
  readonly to: RacePhase;
}

export interface MarbleLeaderboardEntry {
  readonly code: CountryCode;
  readonly position: number;
  readonly lap: number;
  readonly completedLaps: number;
  readonly checkpointIndex: number;
  readonly progressM: number;
  readonly totalLapProgress: number;
  readonly gapToLeaderSec: number | null;
  readonly lapsDown: number;
  readonly bestLapMs: number | null;
  readonly lastLapMs: number | null;
  readonly finishTimeSec?: number | null;
  readonly qualifyingTimeMs?: number | null;
  readonly status: MarbleRaceStatus;
  readonly isStuck: boolean;
  readonly dnfReason: DnfReason | null;
  readonly dnfLap: number | null;
}

export interface RaceTelemetrySnapshot {
  readonly phase: RacePhase;
  readonly flagStatus: RaceFlagStatus;
  readonly raceClockSec: number;
  readonly phaseClockSec: number;
  readonly countdownSec: number;
  readonly totalLaps: number;
  readonly leaderCompletedLaps: number;
  readonly loopLengthM: number;
  readonly weatherState: WeatherPhysicsState;
  readonly conveyorStopped: boolean;
  readonly startGateOpen: boolean;
  readonly qualifyingGrid: readonly CountryCode[];
  readonly qualifyingState?: QualifyingSessionSnapshot | null;
  readonly qualifyingResults?: readonly QualifyingEntrySnapshot[];
  readonly isCooldownActive?: boolean;
  readonly cooldownRemainingSec?: number;
  readonly photoFinish?: PhotoFinishSnapshot | null;
  readonly leaderboard: readonly MarbleLeaderboardEntry[];
  readonly fastestLapCode: CountryCode | null;
  readonly fastestLapMs: number | null;
  readonly emergencyMarble: EmergencyMarbleSnapshot;
  readonly redFlagReason: RedFlagReason | null;
  readonly activeStuckCodes: readonly CountryCode[];
  readonly result: RaceResultInput | null;
  readonly calculatedPoints: CalculatedRacePoints | null;
}

export interface RaceControllerConfig {
  readonly blueprint: TrackBlueprint;
  readonly participantCodes: readonly CountryCode[];
  readonly gridSize?: number;
  readonly totalLaps?: number;
  readonly weather?: RaceWeather;
  readonly scenario?: RaceScenario;
  readonly seed?: string;
  readonly initialQualifyingGrid?: readonly CountryCode[];
  readonly gridCountdownSec?: number;
  readonly qualifyingTimeoutSec?: number;
  readonly soloQualifyingTimeoutSec?: number;
  readonly soloQualifyingTransitionSec?: number;
  readonly deferPhaseTransitions?: boolean;
  readonly postQualifyingCooldownSec?: number;
  readonly holdGridReady?: boolean;
  readonly finishGraceSec?: number;
  readonly stuckSpeedThreshold?: number;
  readonly stuckConfirmSec?: number;
  readonly massCrashDnfThreshold?: number;
  readonly weatherOptions?: WeatherControllerOptions;
}

export interface RaceSimulationController {
  readonly blueprint: TrackBlueprint;
  readonly sampled: SampledTrackData;
  readonly loopLengthM: number;
  readonly weather: LiveWeatherType;
  startTrackIntro(durationSec?: number): void;
  skipTrackIntro(): void;
  startQualifying(): void;
  skipCountdown(): void;
  getPendingPhaseTransition(): PendingPhaseTransition | null;
  confirmPendingPhaseTransition(): void;
  setGridHold?(held: boolean): void;
  isGridHeld?(): boolean;
  getDownhillFinishGate(): CheckpointGateSpec;
  step(dt: number): ConveyorVisualSyncState | null;
  getPhase(): RacePhase;
  getClockState(): {
    readonly phase: RacePhase;
    readonly raceClockSec: number;
    readonly phaseClockSec: number;
  };
  getEmergencyMarbleSnapshot(): EmergencyMarbleSnapshot;
  getSnapshot(): RaceTelemetrySnapshot;
  getMarbleTransforms(): readonly MarbleTransformSnapshot[];
  consumeImpactEvents(): readonly MarbleImpactEvent[];
  getStartGateTransform(): ReturnType<StartGateController['getTransform']>;
  getConveyorSyncState(): ConveyorVisualSyncState;
  getResult(): RaceResultInput | null;
  getCalculatedPoints(): CalculatedRacePoints | null;
  isConveyorStopped(): boolean;
  getMarbleBody(code: CountryCode): RAPIER_NS.RigidBody | null;
  getEmergencyMarbleBody(): RAPIER_NS.RigidBody | null;
  getPhysicsWorld(): RAPIER_NS.World;
  forcePositionForTest?(code: CountryCode, pos: Vec3Tuple, vel?: Vec3Tuple): void;
  dispose(): void;
}

interface MarbleRuntime {
  readonly code: CountryCode;
  body: RAPIER_NS.RigidBody | null;
  status: MarbleRaceStatus;
  soloState: 'pending' | 'running' | 'finished' | 'dnf';
  gridSpawnPos: Vec3Tuple;
  prevPos: Vec3Tuple;
  lastPos: Vec3Tuple;
  prevVel: Vec3Tuple;
  lap: number;
  nextCheckpointIndex: number;
  lapStartSec: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  finishTimeSec: number | null;
  lapProgressM: number;
  progressM: number;
  totalLapProgress: number;
  qualifyingTimeSec: number | null;
  qualifyingTimeMs: number | null;
  qualifyingDnf: boolean;
  qualifyingSpawnedAtSec: number | null;
  qualifyingStartSec: number | null;
  qualifyingStartTimeMs: number | null;
  qualifyingReleased: boolean;
  qualifyingTriggeredNext: boolean;
  qualStuckAnchorProgressM: number;
  stuckTimerSec: number;
  progressWindowStartSec: number;
  progressWindowStartM: number;
  isStuck: boolean;
  stuckAtT: number;
  stuckStartProgressM: number;
  referenceAheadCode: CountryCode | null;
  dnfReason: DnfReason | null;
  dnfLap: number | null;
  dnfProgressM: number;
  lastSampleT: number;
}

interface LoopMetrics {
  readonly trackLength: number;
  readonly sfArc: number;
  readonly checkpointArcs: readonly number[];
  readonly checkpointIndices: readonly number[];
  readonly sfSampleIdx: number;
  readonly funnelStart: THREE.Vector3;
  readonly entry: THREE.Vector3;
  readonly exit: THREE.Vector3;
  readonly trackStart: THREE.Vector3;
  readonly funnelDir: THREE.Vector3;
  readonly beltDir: THREE.Vector3;
  readonly beltLateral: THREE.Vector3;
  readonly beltNormal: THREE.Vector3;
  readonly exitDir: THREE.Vector3;
  readonly funnelLength: number;
  readonly beltLength: number;
  readonly exitLength: number;
  readonly beltWidth: number;
  readonly totalLoopLength: number;
}

const EMERGENCY_RADIUS = MARBLE_RADIUS * EMERGENCY_MARBLE_TUNING.radiusMultiplier;
const TIME_BUCKET_STEP_M = RACE_PACING_TUNING.timeBucketStepM;
const RANK_HYSTERESIS_METERS = RACE_PACING_TUNING.rankHysteresisMeters;
const RANK_HYSTERESIS_SEC = RACE_PACING_TUNING.rankHysteresisSec;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function buildLoopMetrics(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
): LoopMetrics {
  const trackEnd = new THREE.Vector3(...sampled.samples[sampled.samples.length - 1]!.position);
  const trackStart = new THREE.Vector3(...sampled.samples[0]!.position);
  const entry = new THREE.Vector3(...blueprint.conveyor.entryPoint);
  const exit = new THREE.Vector3(...blueprint.conveyor.exitPoint);

  const funnelVec = new THREE.Vector3().subVectors(entry, trackEnd);
  const beltVec = new THREE.Vector3().subVectors(exit, entry);
  const exitVec = new THREE.Vector3().subVectors(trackStart, exit);

  const funnelLength = Math.max(0.5, funnelVec.length());
  const beltLength = Math.max(0.5, beltVec.length());
  const exitLength = Math.max(0.5, exitVec.length());

  const funnelDir = funnelVec.clone().normalize();
  const beltDir = beltVec.clone().normalize();
  const exitDir = exitVec.clone().normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const beltLateral = new THREE.Vector3().crossVectors(worldUp, beltDir);
  if (beltLateral.lengthSq() < 1e-6) {
    beltLateral.set(1, 0, 0);
  } else {
    beltLateral.normalize();
  }
  const beltNormal = new THREE.Vector3().crossVectors(beltDir, beltLateral).normalize();

  const lastSampleIdx = sampled.samples.length - 1;
  const sfSampleIdx = Math.round(sampled.startFinishGate.t * lastSampleIdx);
  const sfArc = sampled.startFinishGate.t * sampled.totalLength;
  const checkpointArcs = sampled.checkpoints.map((cp) => cp.t * sampled.totalLength);
  const checkpointIndices = sampled.checkpoints.map((cp) => Math.round(cp.t * lastSampleIdx));

  const totalLoopLength = sampled.totalLength + funnelLength + beltLength + exitLength;

  return {
    trackLength: sampled.totalLength,
    sfArc,
    checkpointArcs,
    checkpointIndices,
    sfSampleIdx,
    funnelStart: trackEnd,
    entry,
    exit,
    trackStart,
    funnelDir,
    beltDir,
    beltLateral,
    beltNormal,
    exitDir,
    funnelLength,
    beltLength,
    exitLength,
    beltWidth: blueprint.conveyor.width,
    totalLoopLength,
  };
}

function computeSectorProgress(
  pos: Vec3Tuple,
  lap: number,
  nextCheckpointIndex: number,
  prevLapProgressM: number,
  sampled: SampledTrackData,
  metrics: LoopMetrics,
): { readonly lapProgressM: number; readonly sampleT: number } {
  if (lap === 0) {
    const dist = signedGateDistance(pos, sampled.startFinishGate);
    const lapProgressM = clamp(dist.signedForward, -15, -0.001);
    return { lapProgressM, sampleT: clamp(sampled.startFinishGate.t - 0.01, 0.002, 0.04) };
  }

  const totalCp = sampled.checkpoints.length;
  const lastSampleIdx = sampled.samples.length - 1;

  if (nextCheckpointIndex < totalCp) {
    const startIdx =
      nextCheckpointIndex === 0
        ? Math.max(0, metrics.sfSampleIdx - 2)
        : Math.max(0, (metrics.checkpointIndices[nextCheckpointIndex - 1] ?? 0) - 2);
    const endIdx = Math.min(
      lastSampleIdx,
      (metrics.checkpointIndices[nextCheckpointIndex] ?? lastSampleIdx) + 2,
    );
    const proj = projectPointToTrackWindow(sampled, pos, startIdx, endIdx);
    const minLap =
      nextCheckpointIndex === 0
        ? 0
        : (metrics.checkpointArcs[nextCheckpointIndex - 1] ?? metrics.sfArc) - metrics.sfArc;
    const maxLap = (metrics.checkpointArcs[nextCheckpointIndex] ?? metrics.trackLength) - metrics.sfArc;
    return {
      lapProgressM: clamp(proj.arcLength - metrics.sfArc, minLap, maxLap),
      sampleT: proj.t,
    };
  }

  // Sector after last checkpoint: spline tail -> funnel -> conveyor -> exit ramp -> spline head
  const relStartX = pos[0] - metrics.trackStart.x;
  const relStartY = pos[1] - metrics.trackStart.y;
  const relStartZ = pos[2] - metrics.trackStart.z;
  const startTan = sampled.samples[0]!.tangent;
  const alongFromStart =
    relStartX * startTan[0] + relStartY * startTan[1] + relStartZ * startTan[2];

  const tailOffset = metrics.trackLength - metrics.sfArc;
  const minAfterLastCp =
    totalCp > 0
      ? (metrics.checkpointArcs[totalCp - 1] ?? metrics.trackLength) - metrics.sfArc
      : 0;

  // 5. Top spline head approaching Start/Finish
  if (
    prevLapProgressM >= tailOffset + metrics.funnelLength &&
    alongFromStart >= -0.4 &&
    alongFromStart <= metrics.sfArc + 0.6 &&
    Math.abs(relStartY) < 2.0 &&
    Math.abs(relStartX) < 3.5
  ) {
    const projHead = projectPointToTrackWindow(
      sampled,
      pos,
      0,
      Math.min(lastSampleIdx, metrics.sfSampleIdx + 3),
    );
    const headBase = tailOffset + metrics.funnelLength + metrics.beltLength + metrics.exitLength;
    const rawLap = clamp(headBase + projHead.arcLength, headBase, metrics.totalLoopLength);
    return {
      lapProgressM: Math.max(prevLapProgressM, rawLap),
      sampleT: projHead.t,
    };
  }

  // 4. Exit drop ramp
  const relExitX = pos[0] - metrics.exit.x;
  const relExitY = pos[1] - metrics.exit.y;
  const relExitZ = pos[2] - metrics.exit.z;
  const sExit =
    relExitX * metrics.exitDir.x + relExitY * metrics.exitDir.y + relExitZ * metrics.exitDir.z;
  const latExit = Math.abs(
    relExitX * metrics.beltLateral.x +
      relExitY * metrics.beltLateral.y +
      relExitZ * metrics.beltLateral.z,
  );
  if (
    sExit >= -0.3 &&
    sExit <= metrics.exitLength + 0.45 &&
    latExit <= Math.max(metrics.beltWidth, 2.8) * 0.8 &&
    Math.abs(relExitY) < 3.0
  ) {
    const exitBase = tailOffset + metrics.funnelLength + metrics.beltLength;
    const rawLap = clamp(exitBase + sExit, exitBase, exitBase + metrics.exitLength);
    return {
      lapProgressM: Math.max(prevLapProgressM, rawLap),
      sampleT: 0.005,
    };
  }

  // 3. Main conveyor belt
  const relBeltX = pos[0] - metrics.entry.x;
  const relBeltY = pos[1] - metrics.entry.y;
  const relBeltZ = pos[2] - metrics.entry.z;
  const sBelt =
    relBeltX * metrics.beltDir.x + relBeltY * metrics.beltDir.y + relBeltZ * metrics.beltDir.z;
  const latBelt = Math.abs(
    relBeltX * metrics.beltLateral.x +
      relBeltY * metrics.beltLateral.y +
      relBeltZ * metrics.beltLateral.z,
  );
  const normBelt =
    relBeltX * metrics.beltNormal.x +
    relBeltY * metrics.beltNormal.y +
    relBeltZ * metrics.beltNormal.z;
  if (
    sBelt >= -0.4 &&
    sBelt <= metrics.beltLength + 0.45 &&
    latBelt <= metrics.beltWidth * 0.72 &&
    normBelt >= -0.4 &&
    normBelt <= blueprintHeightAllowance(metrics)
  ) {
    const beltBase = tailOffset + metrics.funnelLength;
    const rawLap = clamp(beltBase + sBelt, beltBase, beltBase + metrics.beltLength);
    return {
      lapProgressM: Math.max(prevLapProgressM, rawLap),
      sampleT: 0.99,
    };
  }

  // 2. Entry funnel
  const relFunnelX = pos[0] - metrics.funnelStart.x;
  const relFunnelY = pos[1] - metrics.funnelStart.y;
  const relFunnelZ = pos[2] - metrics.funnelStart.z;
  const sFunnel =
    relFunnelX * metrics.funnelDir.x +
    relFunnelY * metrics.funnelDir.y +
    relFunnelZ * metrics.funnelDir.z;
  const latFunnel = Math.abs(
    relFunnelX * metrics.beltLateral.x +
      relFunnelY * metrics.beltLateral.y +
      relFunnelZ * metrics.beltLateral.z,
  );
  if (
    sFunnel >= -0.35 &&
    sFunnel <= metrics.funnelLength + 0.45 &&
    latFunnel <= metrics.beltWidth * 0.75 &&
    Math.abs(relFunnelY) < 2.2
  ) {
    const rawLap = clamp(tailOffset + sFunnel, tailOffset, tailOffset + metrics.funnelLength);
    return {
      lapProgressM: Math.max(prevLapProgressM, rawLap),
      sampleT: 0.995,
    };
  }

  // 1. Spline tail after last checkpoint
  const tailStartIdx =
    totalCp > 0 ? Math.max(0, (metrics.checkpointIndices[totalCp - 1] ?? 0) - 2) : 0;
  const projTail = projectPointToTrackWindow(sampled, pos, tailStartIdx, lastSampleIdx);
  const rawTail = clamp(projTail.arcLength - metrics.sfArc, minAfterLastCp, tailOffset);
  return {
    lapProgressM: Math.max(minAfterLastCp, Math.max(prevLapProgressM, rawTail)),
    sampleT: projTail.t,
  };
}

function blueprintHeightAllowance(metrics: LoopMetrics): number {
  return Math.max(1.8, metrics.beltWidth * 0.7);
}

export function createRaceSimulationController(
  RAPIER: RapierModule,
  config: RaceControllerConfig,
): RaceSimulationController {
  const { blueprint, participantCodes } = config;
  if (participantCodes.length === 0) {
    throw new Error('RaceSimulationController requires at least 1 participant.');
  }
  const uniqueSet = new Set(participantCodes);
  if (uniqueSet.size !== participantCodes.length) {
    throw new Error('RaceSimulationController received duplicate participant codes.');
  }

  const gridSize = config.gridSize ?? participantCodes.length;
  const totalLaps = config.totalLaps ?? RACE_PACING_TUNING.defaultTotalLaps;
  const weather = normalizeLiveWeather(config.weather);
  const scenario: RaceScenario = config.scenario ?? 'normal';
  const gridCountdownSec = config.gridCountdownSec ?? RACE_PACING_TUNING.gridCountdownSec;
  const deferPhaseTransitions = config.deferPhaseTransitions ?? false;
  const postQualifyingCooldownSec =
    config.postQualifyingCooldownSec ??
    (deferPhaseTransitions ? RACE_PACING_TUNING.postQualifyingCooldownSec : 0);
  const finishGraceSec = config.finishGraceSec ?? RACE_PACING_TUNING.finishGraceSec;
  const stuckSpeedThreshold = config.stuckSpeedThreshold ?? YELLOW_FLAG_TUNING.stuckSpeedThreshold;
  const stuckConfirmSec = config.stuckConfirmSec ?? YELLOW_FLAG_TUNING.stuckConfirmSec;
  const massCrashDnfThreshold =
    config.massCrashDnfThreshold ??
    (participantCodes.length >= 12
      ? 4
      : Math.max(2, Math.ceil(participantCodes.length * 0.4)));

  const sampled = getOrSampleTrackSpline(blueprint);
  const metrics = buildLoopMetrics(blueprint, sampled);
  const downhillFinishSample = samplePointAtT(sampled, RACE_PACING_TUNING.downhillFinishGateT);
  const downhillFinishGate: CheckpointGateSpec = {
    index: sampled.checkpoints.length + 1,
    label: 'Downhill Finish',
    t: downhillFinishSample.t,
    position: downhillFinishSample.position,
    tangent: downhillFinishSample.tangent,
    right: downhillFinishSample.right,
    up: downhillFinishSample.up,
    width: downhillFinishSample.width,
    height: 2.2,
  };

  const world = createPhysicsWorld(RAPIER);
  const trackPhysics: BuiltTrackPhysics = buildTrackPhysics(RAPIER, world, blueprint, sampled);
  const startGate: StartGateController = createStartGateBarrier(RAPIER, world, sampled);
  const weatherController: WeatherPhysicsController = createWeatherPhysicsController(weather, {
    seed: config.seed ?? `${blueprint.id}:${weather}`,
    ...config.weatherOptions,
  });

  let phase: RacePhase = 'IDLE';
  let flagStatus: RaceFlagStatus = 'GREEN';
  let raceClockSec = 0;
  let phaseClockSec = 0;
  let trackIntroDurationSec: number = RACE_PACING_TUNING.trackIntroDurationSec;
  let countdownSec = gridCountdownSec;
  let qualifyingGrid: CountryCode[] = [...participantCodes];
  let redFlagReason: RedFlagReason | null = null;
  let officialResult: RaceResultInput | null = null;
  let calculatedPoints: CalculatedRacePoints | null = null;

  let fastestLapCode: CountryCode | null = null;
  let fastestLapMs: number | null = null;
  let finishGraceStartSec: number | null = null;
  let finalLapConveyorStopped = false;
  let pendingTransition: PendingPhaseTransition | null = null;

  // Staggered Sector-2 Qualifying state
  let qualifyingOrder: CountryCode[] = [...participantCodes];
  let nextQualifyingSpawnIndex = 0;
  let gateHoldRunnerCode: CountryCode | null = null;
  let pendingQualifyingLaunches = 0;
  let focusedQualifyingRunnerCode: CountryCode | null = null;
  let latestQualifyingLaunchedCode: CountryCode | null = null;
  let latestQualifyingLaunchIndex = -1;
  let latestQualifyingLaunchedAtSec: number | null = null;
  let qualifyingCooldownStartSec: number | null = null;
  let finalizedQualifyingResults: readonly QualifyingEntrySnapshot[] = [];
  let gridHeld = config.holdGridReady ?? false;

  // Emergency Marble state (100% pure Rapier3D physics)
  let emergencyBody: RAPIER_NS.RigidBody | null = null;
  let emergencyTargetCode: CountryCode | null = null;
  let emergencyRespawnCount = 0;
  let emergencySpawnCooldownSec = 0;
  let emergencyStuckTimerSec = 0;
  let emergencySpawnTimeSec = 0;

  // Reference time buckets for smooth non-spiking timestamp gap
  let leaderTimeBuckets: number[] = [];
  let displayOrder: CountryCode[] = [...participantCodes];
  const candidateHoldTime = new Map<string, number>();
  const pendingImpacts: MarbleImpactEvent[] = [];

  const runtimes = new Map<CountryCode, MarbleRuntime>();

  const recordImpactIfSignificant = (
    rt: MarbleRuntime,
    pos: Vec3Tuple,
    vel: Vec3Tuple,
    simTimeSec: number,
  ): void => {
    const dv = Math.hypot(
      vel[0] - rt.prevVel[0],
      vel[1] - rt.prevVel[1],
      vel[2] - rt.prevVel[2],
    );
    rt.prevVel = vel;
    if (dv >= YELLOW_FLAG_TUNING.impactSparkThresholdDv && pendingImpacts.length < 12 && !trackPhysics.isMarbleInConveyorZone(pos)) {
      pendingImpacts.push({
        code: rt.code,
        position: pos,
        impulse: Number(dv.toFixed(2)),
        simTimeSec,
      });
    }
  };

  const clearMarbleBodies = (): void => {
    for (const rt of runtimes.values()) {
      if (rt.body) {
        world.removeRigidBody(rt.body);
        rt.body = null;
      }
    }
    runtimes.clear();
  };

  const despawnEmergencyMarble = (): void => {
    if (emergencyBody) {
      world.removeRigidBody(emergencyBody);
      emergencyBody = null;
    }
    emergencyTargetCode = null;
    emergencyStuckTimerSec = 0;
  };

  const createRuntimeEntry = (
    code: CountryCode,
    pos: Vec3Tuple,
    body: RAPIER_NS.RigidBody | null,
    initialStatus: MarbleRaceStatus,
    soloState: MarbleRuntime['soloState'],
  ): MarbleRuntime => {
    const lapDist = signedGateDistance(pos, sampled.startFinishGate).signedForward;
    return {
      code,
      body,
      status: initialStatus,
      soloState,
      gridSpawnPos: pos,
      prevPos: pos,
      lastPos: pos,
      prevVel: [0, 0, 0],
      lap: 0,
      nextCheckpointIndex: 0,
      lapStartSec: 0,
      bestLapMs: null,
      lastLapMs: null,
      finishTimeSec: null,
      lapProgressM: lapDist,
      progressM: lapDist,
      totalLapProgress: lapDist / metrics.totalLoopLength,
      qualifyingTimeSec: null,
      qualifyingTimeMs: null,
      qualifyingDnf: false,
      qualifyingSpawnedAtSec: null,
      qualifyingStartSec: null,
      qualifyingStartTimeMs: null,
      qualifyingReleased: false,
      qualifyingTriggeredNext: false,
      qualStuckAnchorProgressM: lapDist,
      stuckTimerSec: 0,
      progressWindowStartSec: 0,
      progressWindowStartM: lapDist,
      isStuck: false,
      stuckAtT: sampled.startFinishGate.t,
      stuckStartProgressM: lapDist,
      referenceAheadCode: null,
      dnfReason: null,
      dnfLap: null,
      dnfProgressM: lapDist,
      lastSampleT: Math.max(0.004, sampled.startFinishGate.t - 0.01),
    };
  };

  const spawnParticipantsOnGrid = (
    orderedCodes: readonly CountryCode[],
    initialStatus: MarbleRaceStatus,
  ): void => {
    clearMarbleBodies();
    despawnEmergencyMarble();

    const spawnPoints = buildStaggeredGridSpawnPoints(sampled, orderedCodes.length);
    orderedCodes.forEach((code, idx) => {
      const pos = spawnPoints[idx] ?? spawnPoints[spawnPoints.length - 1]!;
      const body = createMarbleRigidBody(RAPIER, world, pos);
      runtimes.set(code, createRuntimeEntry(code, pos, body, initialStatus, 'pending'));
    });

    displayOrder = [...orderedCodes];
    candidateHoldTime.clear();
    leaderTimeBuckets = [];
    pendingImpacts.length = 0;
  };

  const getActiveMarbleBodies = (): RAPIER_NS.RigidBody[] => {
    const bodies: RAPIER_NS.RigidBody[] = [];
    for (const rt of runtimes.values()) {
      if (rt.body) {
        bodies.push(rt.body);
      }
    }
    if (emergencyBody) {
      bodies.push(emergencyBody);
    }
    return bodies;
  };

  const getLeaderCompletedLaps = (): number => {
    let maxCompleted = 0;
    for (const rt of runtimes.values()) {
      if (rt.status === 'finished') {
        maxCompleted = Math.max(maxCompleted, totalLaps);
      } else if (rt.status === 'racing') {
        maxCompleted = Math.max(maxCompleted, Math.max(0, rt.lap - 1));
      }
    }
    return Math.min(totalLaps, maxCompleted);
  };

  const computeLeaderGap = (
    rt: MarbleRuntime,
    leader: MarbleRuntime | undefined,
  ): { readonly gapToLeaderSec: number | null; readonly lapsDown: number } => {
    if (!leader || rt.code === leader.code) {
      return { gapToLeaderSec: 0, lapsDown: 0 };
    }
    if (rt.status === 'dnf') {
      return { gapToLeaderSec: null, lapsDown: 0 };
    }
    if (rt.status === 'finished' && leader.finishTimeSec !== null && rt.finishTimeSec !== null) {
      return {
        gapToLeaderSec: Number(Math.max(0, rt.finishTimeSec - leader.finishTimeSec).toFixed(3)),
        lapsDown: 0,
      };
    }

    const deltaM = Math.max(0, leader.progressM - rt.progressM);
    if (deltaM >= metrics.totalLoopLength) {
      const lapsDown = Math.floor(deltaM / metrics.totalLoopLength);
      return { gapToLeaderSec: null, lapsDown };
    }

    if (rt.progressM >= 0 && leaderTimeBuckets.length > 0) {
      const exactBucket = rt.progressM / TIME_BUCKET_STEP_M;
      const b0 = Math.floor(exactBucket);
      const b1 = b0 + 1;
      const t0 = leaderTimeBuckets[b0];
      const t1 = leaderTimeBuckets[b1];
      if (t0 !== undefined && t1 !== undefined) {
        const frac = exactBucket - b0;
        const refTime = t0 + (t1 - t0) * frac;
        return {
          gapToLeaderSec: Number(Math.max(0, raceClockSec - refTime).toFixed(3)),
          lapsDown: 0,
        };
      }
      if (t0 !== undefined) {
        return {
          gapToLeaderSec: Number(Math.max(0, raceClockSec - t0).toFixed(3)),
          lapsDown: 0,
        };
      }
    }

    // Early start fallback before leader reaches bucket 1
    return {
      gapToLeaderSec: Number(Math.min(10, deltaM / 6.5).toFixed(3)),
      lapsDown: 0,
    };
  };

  const sortOrderDirect = (a: MarbleRuntime, b: MarbleRuntime): number => {
    const rankWeight = (r: MarbleRuntime): number => {
      if (r.status === 'finished') return 0;
      if (r.status === 'dnf') return 2;
      return 1;
    };
    const wa = rankWeight(a);
    const wb = rankWeight(b);
    if (wa !== wb) return wa - wb;

    if (a.status === 'finished' && b.status === 'finished') {
      return (a.finishTimeSec ?? 0) - (b.finishTimeSec ?? 0);
    }
    if (a.status === 'dnf' && b.status === 'dnf') {
      return b.dnfProgressM - a.dnfProgressM;
    }
    if (a.lap !== b.lap) return b.lap - a.lap;
    if (a.nextCheckpointIndex !== b.nextCheckpointIndex) {
      return b.nextCheckpointIndex - a.nextCheckpointIndex;
    }
    return b.progressM - a.progressM;
  };

  const updateHysteresisOrder = (dt: number): void => {
    const ordered = Array.from(runtimes.values()).sort(sortOrderDirect);
    if (displayOrder.length !== ordered.length) {
      displayOrder = ordered.map((r) => r.code);
      return;
    }

    // Lock finished at top and DNFs at bottom in exact order; apply hysteresis only between adjacent active racers
    const nextOrder = [...displayOrder].sort((codeA, codeB) => {
      const a = runtimes.get(codeA)!;
      const b = runtimes.get(codeB)!;
      if (a.status !== 'racing' || b.status !== 'racing') {
        return sortOrderDirect(a, b);
      }
      return 0;
    });

    for (let i = 0; i < nextOrder.length - 1; i += 1) {
      const codeA = nextOrder[i]!;
      const codeB = nextOrder[i + 1]!;
      const a = runtimes.get(codeA)!;
      const b = runtimes.get(codeB)!;
      if (a.status !== 'racing' || b.status !== 'racing') {
        continue;
      }

      const pairKey = `${codeB}->${codeA}`;
      const aheadByGate =
        b.lap > a.lap || (b.lap === a.lap && b.nextCheckpointIndex > a.nextCheckpointIndex);
      const aheadByMargin = b.progressM - a.progressM > RANK_HYSTERESIS_METERS;
      const slightlyAhead = b.progressM > a.progressM;

      if (aheadByGate || aheadByMargin) {
        nextOrder[i] = codeB;
        nextOrder[i + 1] = codeA;
        candidateHoldTime.delete(pairKey);
      } else if (slightlyAhead) {
        const held = (candidateHoldTime.get(pairKey) ?? 0) + dt;
        if (held >= RANK_HYSTERESIS_SEC) {
          nextOrder[i] = codeB;
          nextOrder[i + 1] = codeA;
          candidateHoldTime.delete(pairKey);
        } else {
          candidateHoldTime.set(pairKey, held);
        }
      } else {
        candidateHoldTime.delete(pairKey);
      }
    }

    displayOrder = nextOrder;
  };

  const buildResultAndPoints = (
    isRedFlagged: boolean,
    reason: RedFlagReason | null,
  ): { readonly result: RaceResultInput; readonly points: CalculatedRacePoints | null } => {
    const ordered = Array.from(runtimes.values()).sort(sortOrderDirect);
    const finishOrder = ordered.filter((r) => r.status !== 'dnf').map((r) => r.code);
    const dnfList = ordered.filter((r) => r.status === 'dnf');
    const dnfCodes = dnfList.map((r) => r.code);

    const dnfDetails: Record<CountryCode, DnfDetail> = {};
    for (const r of dnfList) {
      dnfDetails[r.code] = {
        reason: r.dnfReason ?? 'out_of_bounds',
        lap: clamp(r.dnfLap ?? 1, 1, totalLaps),
      };
    }

    const lapsCompleted = isRedFlagged
      ? Math.min(totalLaps - 1, getLeaderCompletedLaps())
      : totalLaps;

    const effectiveFastestCode = lapsCompleted === 0 ? null : fastestLapCode;
    const effectiveFastestMs =
      lapsCompleted === 0 || effectiveFastestCode === null ? null : fastestLapMs;

    const rawResult: RaceResultInput = {
      finishOrder,
      dnfCodes,
      fastestLapCode: effectiveFastestCode,
      lapsCompleted,
      totalLaps,
      redFlagged: isRedFlagged,
      trackId: blueprint.id,
      weather,
      qualifyingGrid: [...qualifyingGrid],
      ...(dnfCodes.length > 0 ? { dnfDetails } : {}),
      ...(isRedFlagged && reason ? { redFlagReason: reason } : {}),
      fastestLapMs: effectiveFastestMs,
    };

    const parsed = RaceResultInputSchema.parse(rawResult);
    const points = GRID_POINT_TABLES[gridSize] ? calculateRacePoints(gridSize, parsed) : null;
    return { result: parsed, points };
  };

  const buildSoloQualifyingSnapshot = (): QualifyingSessionSnapshot | null => {
    if (phase !== 'QUALIFYING_SPRINT') return null;

    const finishedList = qualifyingOrder
      .map((code) => runtimes.get(code))
      .filter((rt): rt is MarbleRuntime => Boolean(rt && rt.soloState === 'finished' && rt.qualifyingTimeMs !== null))
      .sort((a, b) => (a.qualifyingTimeMs ?? Number.MAX_SAFE_INTEGER) - (b.qualifyingTimeMs ?? Number.MAX_SAFE_INTEGER));

    const poleRt = finishedList[0] ?? null;
    const poleMs = poleRt?.qualifyingTimeMs ?? null;
    const rankByCode = new Map<CountryCode, number>();
    finishedList.forEach((rt, idx) => {
      rankByCode.set(rt.code, idx + 1);
    });

    const runningRts = qualifyingOrder
      .map((code) => runtimes.get(code))
      .filter((rt): rt is MarbleRuntime => Boolean(rt && rt.soloState === 'running'))
      .sort((a, b) => b.progressM - a.progressM);
    const furthestRunningRt = runningRts[0] ?? null;
    let primaryRunningRt = furthestRunningRt;
    if (furthestRunningRt && focusedQualifyingRunnerCode) {
      const prevFocused = runningRts.find((r) => r.code === focusedQualifyingRunnerCode);
      if (prevFocused && furthestRunningRt.progressM - prevFocused.progressM < 1.5) {
        primaryRunningRt = prevFocused;
      }
    }
    focusedQualifyingRunnerCode = primaryRunningRt?.code ?? null;

    const orderedRuntimes: MarbleRuntime[] = [
      ...finishedList,
      ...runningRts,
      ...qualifyingOrder
        .map((code) => runtimes.get(code))
        .filter((rt): rt is MarbleRuntime => Boolean(rt && rt.soloState === 'pending')),
      ...qualifyingOrder
        .map((code) => runtimes.get(code))
        .filter((rt): rt is MarbleRuntime => Boolean(rt && rt.soloState === 'dnf')),
    ];

    const entries: QualifyingEntrySnapshot[] = orderedRuntimes.map((rt) => {
      const rank = rankByCode.get(rt.code) ?? null;
      const qMs = rt.qualifyingTimeMs;
      const gapToPoleMs =
        qMs !== null && poleMs !== null ? Math.max(0, qMs - poleMs) : null;
      return {
        code: rt.code,
        rank,
        status: rt.soloState,
        startTimeMs: rt.qualifyingStartTimeMs,
        qualifyingTimeMs: qMs,
        gapToPoleMs,
      };
    });

    const fallbackIdx = Math.min(nextQualifyingSpawnIndex, Math.max(0, qualifyingOrder.length - 1));
    const currentRunnerCode = primaryRunningRt?.code ?? qualifyingOrder[fallbackIdx] ?? null;
    const currentRunnerIndex = currentRunnerCode
      ? Math.max(0, qualifyingOrder.indexOf(currentRunnerCode))
      : fallbackIdx;
    const currentRunElapsedMs =
      primaryRunningRt && primaryRunningRt.qualifyingReleased && primaryRunningRt.qualifyingStartSec !== null
        ? Math.max(0, Math.round((phaseClockSec - primaryRunningRt.qualifyingStartSec) * 1000))
        : 0;

    return {
      mode: 'solo',
      currentRunnerCode,
      currentRunnerIndex,
      activeRunnerCodes: runningRts.map((r) => r.code),
      latestLaunchedCode: latestQualifyingLaunchedCode,
      latestLaunchIndex: latestQualifyingLaunchIndex,
      latestLaunchedAtSec: latestQualifyingLaunchedAtSec,
      totalRunners: qualifyingOrder.length,
      completedCount: finishedList.length + orderedRuntimes.filter((r) => r.soloState === 'dnf').length,
      currentRunElapsedMs,
      provisionalPoleCode: poleRt?.code ?? null,
      provisionalPoleMs: poleMs,
      entries,
    };
  };

  const buildFinalizedQualifyingResults = (): readonly QualifyingEntrySnapshot[] => {
    const orderIdx = new Map<CountryCode, number>();
    qualifyingOrder.forEach((code, idx) => orderIdx.set(code, idx));

    const all = Array.from(runtimes.values());
    all.sort((a, b) => {
      if (!a.qualifyingDnf && b.qualifyingDnf) return -1;
      if (a.qualifyingDnf && !b.qualifyingDnf) return 1;
      if (a.qualifyingTimeMs !== null && b.qualifyingTimeMs !== null) {
        if (a.qualifyingTimeMs !== b.qualifyingTimeMs) {
          return a.qualifyingTimeMs - b.qualifyingTimeMs;
        }
        return (orderIdx.get(a.code) ?? 0) - (orderIdx.get(b.code) ?? 0);
      }
      if (a.qualifyingTimeMs !== null) return -1;
      if (b.qualifyingTimeMs !== null) return 1;
      return (orderIdx.get(a.code) ?? 0) - (orderIdx.get(b.code) ?? 0);
    });

    const poleMs =
      all.find((r) => !r.qualifyingDnf && r.qualifyingTimeMs !== null)?.qualifyingTimeMs ?? null;
    let rankCounter = 0;
    return all.map((rt) => {
      const isFinished = !rt.qualifyingDnf && rt.qualifyingTimeMs !== null;
      const rank = isFinished ? ++rankCounter : null;
      const qMs = rt.qualifyingTimeMs;
      const gapToPoleMs =
        qMs !== null && poleMs !== null ? Math.max(0, qMs - poleMs) : null;
      return {
        code: rt.code,
        rank,
        status: rt.soloState,
        startTimeMs: rt.qualifyingStartTimeMs,
        qualifyingTimeMs: qMs,
        gapToPoleMs,
      };
    });
  };

  const enterGridReadyFromQualifying = (): void => {
    const finalized = buildFinalizedQualifyingResults();
    finalizedQualifyingResults = finalized;
    qualifyingGrid = finalized.map((r) => r.code);
    qualifyingCooldownStartSec = null;
    phase = 'GRID_READY';
    phaseClockSec = 0;
    countdownSec = gridCountdownSec;
    flagStatus = 'GREEN';
    finalLapConveyorStopped = false;
    pendingTransition = null;
    emergencyRespawnCount = 0;
    emergencySpawnCooldownSec = 0;
    trackPhysics.resetConveyor();
    startGate.resetClosed();
    spawnParticipantsOnGrid(qualifyingGrid, 'grid');
  };

  const enterMainRace = (): void => {
    phase = 'RACING_10_LAPS';
    phaseClockSec = 0;
    raceClockSec = 0;
    flagStatus = 'GREEN';
    fastestLapCode = null;
    fastestLapMs = null;
    finishGraceStartSec = null;
    finalLapConveyorStopped = false;
    pendingTransition = null;
    redFlagReason = null;
    officialResult = null;
    calculatedPoints = null;
    leaderTimeBuckets = [];
    emergencyRespawnCount = 0;
    emergencySpawnCooldownSec = 0;
    candidateHoldTime.clear();
    pendingImpacts.length = 0;
    despawnEmergencyMarble();
    weatherController.reset();
    trackPhysics.setConveyorStopped(false);

    for (const rt of runtimes.values()) {
      const pos = rt.gridSpawnPos;
      if (rt.body) {
        rt.body.setTranslation({ x: pos[0], y: pos[1], z: pos[2] }, true);
        rt.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
        rt.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        rt.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
      const lapDist = signedGateDistance(pos, sampled.startFinishGate).signedForward;
      rt.status = 'racing';
      rt.prevPos = pos;
      rt.lastPos = pos;
      rt.prevVel = [0, 0, 0];
      rt.lap = 0;
      rt.nextCheckpointIndex = 0;
      rt.lapStartSec = 0;
      rt.bestLapMs = null;
      rt.lastLapMs = null;
      rt.finishTimeSec = null;
      rt.lapProgressM = lapDist;
      rt.progressM = lapDist;
      rt.totalLapProgress = lapDist / metrics.totalLoopLength;
      rt.stuckTimerSec = 0;
      rt.progressWindowStartSec = 0;
      rt.progressWindowStartM = lapDist;
      rt.isStuck = false;
      rt.stuckAtT = sampled.startFinishGate.t;
      rt.stuckStartProgressM = lapDist;
      rt.referenceAheadCode = null;
      rt.dnfReason = null;
      rt.dnfLap = null;
      rt.dnfProgressM = lapDist;
      rt.lastSampleT = Math.max(0.004, sampled.startFinishGate.t - 0.01);
    }

    displayOrder = [...qualifyingGrid];
    startGate.setOpen(true);
  };

  const triggerRedFlag = (reason: RedFlagReason): void => {
    if (phase !== 'RACING_10_LAPS') return;
    if (getLeaderCompletedLaps() >= totalLaps) return;

    trackPhysics.setConveyorStopped(true);
    despawnEmergencyMarble();
    phase = 'RED_FLAGGED';
    phaseClockSec = 0;
    flagStatus = 'RED';
    redFlagReason = reason;

    const finalized = buildResultAndPoints(true, reason);
    officialResult = finalized.result;
    calculatedPoints = finalized.points;
  };

  const finishMainRace = (): void => {
    if (phase !== 'RACING_10_LAPS') return;
    trackPhysics.setConveyorStopped(true);
    despawnEmergencyMarble();
    phase = 'FINISHED';
    phaseClockSec = 0;
    flagStatus = 'CHEQUERED';

    const finalized = buildResultAndPoints(false, null);
    officialResult = finalized.result;
    calculatedPoints = finalized.points;
  };

  const isValidReferenceAhead = (
    other: MarbleRuntime | undefined,
    stuckRt: MarbleRuntime,
  ): other is MarbleRuntime => {
    if (!other || other.code === stuckRt.code) return false;
    const isRunningOrDone =
      (other.status === 'racing' && !other.isStuck) || other.status === 'finished';
    return isRunningOrDone && other.totalLapProgress > stuckRt.totalLapProgress;
  };

  const findReferenceAheadCode = (stuckRt: MarbleRuntime): CountryCode | null => {
    let bestCode: CountryCode | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const other of runtimes.values()) {
      if (!isValidReferenceAhead(other, stuckRt)) continue;
      const delta = other.totalLapProgress - stuckRt.totalLapProgress;
      if (delta < bestDelta) {
        bestDelta = delta;
        bestCode = other.code;
      }
    }
    return bestCode;
  };

  const spawnEmergencyMarbleAboveIncident = (target: MarbleRuntime): void => {
    despawnEmergencyMarble();
    const spawnT =
      target.stuckAtT < 0.03
        ? 0.006
        : Math.max(
            EMERGENCY_MARBLE_TUNING.minSpawnT,
            target.stuckAtT - EMERGENCY_MARBLE_TUNING.upstreamOffsetT,
          );
    const sp = samplePointAtT(sampled, spawnT);
    const targetSample = samplePointAtT(sampled, target.stuckAtT);
    const targetPos = target.lastPos;
    const relX = targetPos[0] - targetSample.position[0];
    const relY = targetPos[1] - targetSample.position[1];
    const relZ = targetPos[2] - targetSample.position[2];
    const targetLat =
      relX * targetSample.right[0] +
      relY * targetSample.right[1] +
      relZ * targetSample.right[2];
    const jitter = ((emergencyRespawnCount % 3) - 1) * EMERGENCY_MARBLE_TUNING.lateralJitterStep;
    const clampedLat = clamp(targetLat + jitter, -sp.width * 0.34, sp.width * 0.34);
    const dropHeight = EMERGENCY_RADIUS + EMERGENCY_MARBLE_TUNING.dropHeightOffset;

    const spawnPos: Vec3Tuple = [
      sp.position[0] + sp.right[0] * clampedLat + sp.up[0] * dropHeight,
      sp.position[1] + sp.right[1] * clampedLat + sp.up[1] * dropHeight,
      sp.position[2] + sp.right[2] * clampedLat + sp.up[2] * dropHeight,
    ];

    emergencyBody = createMarbleRigidBody(RAPIER, world, spawnPos, {
      radius: EMERGENCY_RADIUS,
      mass: EMERGENCY_MARBLE_TUNING.mass,
      friction: EMERGENCY_MARBLE_TUNING.friction,
      restitution: EMERGENCY_MARBLE_TUNING.restitution,
    });
    const launchImpulse = computeEmergencySpawnImpulse(EMERGENCY_MARBLE_TUNING.mass);
    emergencyBody.applyImpulse(
      {
        x: sp.tangent[0] * launchImpulse,
        y: sp.tangent[1] * launchImpulse,
        z: sp.tangent[2] * launchImpulse,
      },
      true,
    );
    emergencyTargetCode = target.code;
    emergencyStuckTimerSec = 0;
    emergencySpawnTimeSec = raceClockSec;
  };

  const updateMarbleProgression = (
    rt: MarbleRuntime,
    pos: Vec3Tuple,
    clockSec: number,
    dt: number,
    isQualifying: boolean,
  ): void => {
    const totalCp = sampled.checkpoints.length;

    if (rt.lap === 0) {
      const sfCross = didCrossGateForwardWithFraction(
        rt.prevPos,
        pos,
        sampled.startFinishGate,
      );
      if (sfCross.crossed) {
        const crossTime = clockSec - (1 - sfCross.fraction) * dt;
        rt.lap = 1;
        rt.nextCheckpointIndex = 0;
        if (!isQualifying || rt.qualifyingStartSec === null) {
          rt.lapStartSec = crossTime;
        }
      }
    } else if (rt.nextCheckpointIndex < totalCp) {
      const targetGate = sampled.checkpoints[rt.nextCheckpointIndex]!;
      if (didCrossGateForwardWithFraction(rt.prevPos, pos, targetGate).crossed) {
        rt.nextCheckpointIndex += 1;
      }
    } else if (isQualifying) {
      const dfCross = didCrossGateForwardWithFraction(rt.prevPos, pos, downhillFinishGate);
      const sfCross = !dfCross.crossed
        ? didCrossGateForwardWithFraction(rt.prevPos, pos, sampled.startFinishGate)
        : null;
      const finishCross = dfCross.crossed ? dfCross : sfCross;

      if (finishCross && finishCross.crossed) {
        const crossTime = clockSec - (1 - finishCross.fraction) * dt;
        const startAnchorSec =
          rt.qualifyingStartSec ??
          (rt.lapStartSec > 0 ? rt.lapStartSec : (rt.qualifyingSpawnedAtSec ?? clockSec));
        const qualMs = Math.max(1, Math.round((crossTime - startAnchorSec) * 1000));
        rt.lastLapMs = qualMs;
        rt.bestLapMs = qualMs;
        rt.lap = 2;
        rt.nextCheckpointIndex = 0;
        rt.status = 'finished';
        rt.soloState = 'finished';
        rt.qualifyingTimeSec = qualMs / 1000;
        rt.qualifyingTimeMs = qualMs;
      }
    } else if (rt.lap >= totalLaps) {
      const dfCross = didCrossGateForwardWithFraction(rt.prevPos, pos, downhillFinishGate);
      const sfCross = !dfCross.crossed
        ? didCrossGateForwardWithFraction(rt.prevPos, pos, sampled.startFinishGate)
        : null;
      const finishCross = dfCross.crossed ? dfCross : sfCross;

      if (finishCross && finishCross.crossed) {
        const crossTime = clockSec - (1 - finishCross.fraction) * dt;
        const lapDurationMs = Math.max(1, Math.round((crossTime - rt.lapStartSec) * 1000));
        rt.lastLapMs = lapDurationMs;
        const fullLoopCrossing = !dfCross.crossed || totalLaps === 1;
        if (fullLoopCrossing) {
          if (rt.bestLapMs === null || lapDurationMs < rt.bestLapMs) {
            rt.bestLapMs = lapDurationMs;
          }
          if (fastestLapMs === null || lapDurationMs < fastestLapMs) {
            fastestLapMs = lapDurationMs;
            fastestLapCode = rt.code;
          }
        }
        rt.lap = totalLaps + 1;
        rt.nextCheckpointIndex = 0;
        rt.status = 'finished';
        rt.finishTimeSec = crossTime;
      }
    } else {
      const sfCross = didCrossGateForwardWithFraction(
        rt.prevPos,
        pos,
        sampled.startFinishGate,
      );
      if (sfCross.crossed) {
        const crossTime = clockSec - (1 - sfCross.fraction) * dt;
        const lapDurationMs = Math.max(1, Math.round((crossTime - rt.lapStartSec) * 1000));
        rt.lastLapMs = lapDurationMs;
        if (rt.bestLapMs === null || lapDurationMs < rt.bestLapMs) {
          rt.bestLapMs = lapDurationMs;
        }
        if (fastestLapMs === null || lapDurationMs < fastestLapMs) {
          fastestLapMs = lapDurationMs;
          fastestLapCode = rt.code;
        }
        rt.lap += 1;
        rt.nextCheckpointIndex = 0;
        rt.lapStartSec = crossTime;
      }
    }

    const sector = computeSectorProgress(
      pos,
      rt.lap,
      rt.nextCheckpointIndex,
      rt.lapProgressM,
      sampled,
      metrics,
    );
    rt.lapProgressM = sector.lapProgressM;
    rt.lastSampleT = sector.sampleT;
    if (rt.status === 'finished') {
      const targetCompleted = isQualifying ? 1 : totalLaps;
      rt.progressM = targetCompleted * metrics.totalLoopLength;
    } else if (rt.lap === 0) {
      rt.progressM = sector.lapProgressM;
    } else {
      rt.progressM = (rt.lap - 1) * metrics.totalLoopLength + sector.lapProgressM;
    }
    rt.totalLapProgress = rt.progressM / metrics.totalLoopLength;
    rt.prevPos = pos;
    rt.lastPos = pos;
  };

  const spawnNextQualifier = (): boolean => {
    if (nextQualifyingSpawnIndex >= qualifyingOrder.length) {
      return false;
    }
    const index = nextQualifyingSpawnIndex;
    const code = qualifyingOrder[index];
    if (!code) return false;
    const rt = runtimes.get(code);
    if (!rt) return false;

    nextQualifyingSpawnIndex += 1;
    const pos = sampled.startSpawnPoints[0] ?? rt.gridSpawnPos;
    const body = createMarbleRigidBody(RAPIER, world, pos, {
      collisionGroups: QUALIFYING_MARBLE_COLLISION_GROUPS,
    });
    const lapDist = signedGateDistance(pos, sampled.startFinishGate).signedForward;

    rt.body = body;
    rt.status = 'qualifying';
    rt.soloState = 'running';
    rt.gridSpawnPos = pos;
    rt.prevPos = pos;
    rt.lastPos = pos;
    rt.prevVel = [0, 0, 0];
    rt.lap = 0;
    rt.nextCheckpointIndex = 0;
    rt.lapStartSec = 0;
    rt.lapProgressM = lapDist;
    rt.progressM = lapDist;
    rt.totalLapProgress = lapDist / metrics.totalLoopLength;
    rt.qualifyingSpawnedAtSec = phaseClockSec;
    rt.qualifyingStartSec = null;
    rt.qualifyingStartTimeMs = null;
    rt.qualifyingReleased = false;
    rt.qualifyingTriggeredNext = false;
    rt.qualStuckAnchorProgressM = lapDist;
    rt.stuckTimerSec = 0;
    rt.isStuck = false;
    rt.dnfReason = null;
    rt.dnfLap = null;
    rt.lastSampleT = Math.max(0.004, sampled.startFinishGate.t - 0.01);

    gateHoldRunnerCode = code;
    latestQualifyingLaunchedCode = code;
    latestQualifyingLaunchIndex = index;
    latestQualifyingLaunchedAtSec = phaseClockSec;
    startGate.resetClosed();
    return true;
  };

  const refreshQualifyingDisplayOrder = (): void => {
    const soloSnap = buildSoloQualifyingSnapshot();
    if (soloSnap) {
      displayOrder = soloSnap.entries.map((e) => e.code);
    }
  };

  const completeQualifyingPhase = (): void => {
    gateHoldRunnerCode = null;
    pendingQualifyingLaunches = 0;
    focusedQualifyingRunnerCode = null;
    if (finalizedQualifyingResults.length === 0) {
      finalizedQualifyingResults = buildFinalizedQualifyingResults();
    }
    if (deferPhaseTransitions) {
      pendingTransition = { from: 'QUALIFYING_SPRINT', to: 'GRID_READY' };
    } else {
      enterGridReadyFromQualifying();
    }
  };

  const finalizeQualifyingRunner = (
    rt: MarbleRuntime,
    outcome: 'finished' | 'dnf',
    qualMs: number | null,
    dnfReason: DnfReason | null,
  ): void => {
    const isFinalDispatchedRunner =
      nextQualifyingSpawnIndex >= qualifyingOrder.length &&
      qualifyingOrder.every((code) => {
        if (code === rt.code) return true;
        const state = runtimes.get(code)?.soloState;
        return state === 'finished' || state === 'dnf';
      });
    const keepBodyForCooldown =
      outcome === 'finished' && postQualifyingCooldownSec > 0 && isFinalDispatchedRunner;

    if (rt.body && !keepBodyForCooldown) {
      world.removeRigidBody(rt.body);
      rt.body = null;
    }
    if (gateHoldRunnerCode === rt.code) {
      gateHoldRunnerCode = null;
      startGate.setOpen(true);
    }
    if (outcome === 'finished' && qualMs !== null) {
      rt.status = 'finished';
      rt.soloState = 'finished';
      rt.qualifyingDnf = false;
      rt.qualifyingTimeMs = qualMs;
      rt.qualifyingTimeSec = qualMs / 1000;
      rt.bestLapMs = qualMs;
      rt.lastLapMs = qualMs;
      rt.lap = 2;
      rt.progressM = metrics.totalLoopLength;
      rt.totalLapProgress = 1;
    } else {
      rt.qualifyingDnf = true;
      rt.qualifyingTimeMs = null;
      rt.qualifyingTimeSec = null;
      rt.status = 'dnf';
      rt.soloState = 'dnf';
      rt.dnfReason = dnfReason ?? 'out_of_bounds';
      rt.dnfLap = 1;
      rt.dnfProgressM = rt.progressM;
    }
  };

  const stepQualifying = (dt: number): ConveyorVisualSyncState => {
    if (pendingTransition?.from === 'QUALIFYING_SPRINT') {
      const bodies = getActiveMarbleBodies();
      trackPhysics.setConveyorStopped(qualifyingCooldownStartSec !== null);
      const syncState = trackPhysics.step(dt, bodies);
      world.step();
      return syncState;
    }

    if (gateHoldRunnerCode) {
      const holdRt = runtimes.get(gateHoldRunnerCode);
      if (!holdRt || !holdRt.body || holdRt.soloState !== 'running') {
        gateHoldRunnerCode = null;
      } else if (holdRt.lap >= 1) {
        holdRt.qualifyingReleased = true;
        holdRt.qualifyingStartSec =
          holdRt.lapStartSec > 0 ? holdRt.lapStartSec : phaseClockSec;
        holdRt.qualifyingStartTimeMs = Math.round(holdRt.qualifyingStartSec * 1000);
        gateHoldRunnerCode = null;
        startGate.setOpen(true);
      } else if (
        phaseClockSec - (holdRt.qualifyingSpawnedAtSec ?? phaseClockSec) >= 0.25 &&
        !startGate.isOpen()
      ) {
        startGate.setOpen(true);
        holdRt.qualifyingReleased = true;
        holdRt.qualifyingStartSec = phaseClockSec;
        holdRt.qualifyingStartTimeMs = Math.round(phaseClockSec * 1000);
        holdRt.lapStartSec = phaseClockSec;
        holdRt.qualStuckAnchorProgressM = holdRt.progressM;
        gateHoldRunnerCode = null;
      }
    }

    const bodies = getActiveMarbleBodies();
    trackPhysics.setConveyorStopped(qualifyingCooldownStartSec !== null);
    const syncState = trackPhysics.step(dt, bodies);
    weatherController.applyStep(dt, phaseClockSec, bodies, trackPhysics, sampled);
    world.step();

    const activeRunners = qualifyingOrder
      .map((code) => runtimes.get(code))
      .filter((rt): rt is MarbleRuntime => Boolean(rt && rt.soloState === 'running' && rt.body));

    const sector2CpThreshold = Math.min(2, Math.max(1, sampled.checkpoints.length));

    for (const rt of activeRunners) {
      if (!rt.body) continue;
      const p = rt.body.translation();
      const pos: Vec3Tuple = [p.x, p.y, p.z];

      if (trackPhysics.isOutOfBounds(pos)) {
        finalizeQualifyingRunner(rt, 'dnf', null, 'out_of_bounds');
        if (!rt.qualifyingTriggeredNext) {
          rt.qualifyingTriggeredNext = true;
          pendingQualifyingLaunches += 1;
        }
        continue;
      }

      updateMarbleProgression(rt, pos, phaseClockSec, dt, true);

      if (rt.status === 'finished') {
        finalizeQualifyingRunner(rt, 'finished', rt.qualifyingTimeMs, null);
        if (!rt.qualifyingTriggeredNext) {
          rt.qualifyingTriggeredNext = true;
          pendingQualifyingLaunches += 1;
        }
        continue;
      }

      // Fallback: if runner enters conveyor zone after clearing all checkpoints, finish without climbing belt
      if (
        rt.qualifyingReleased &&
        rt.nextCheckpointIndex >= sampled.checkpoints.length &&
        trackPhysics.isMarbleInConveyorZone(pos)
      ) {
        const startAnchorSec =
          rt.qualifyingStartSec ??
          (rt.lapStartSec > 0 ? rt.lapStartSec : (rt.qualifyingSpawnedAtSec ?? phaseClockSec));
        const fallbackMs = Math.max(1, Math.round((phaseClockSec - startAnchorSec) * 1000));
        finalizeQualifyingRunner(rt, 'finished', fallbackMs, null);
        if (!rt.qualifyingTriggeredNext) {
          rt.qualifyingTriggeredNext = true;
          pendingQualifyingLaunches += 1;
        }
        continue;
      }

      const v = rt.body.linvel();
      const velTuple: Vec3Tuple = [v.x, v.y, v.z];
      recordImpactIfSignificant(rt, pos, velTuple, phaseClockSec);

      // Staggered Sector-2 launch: as soon as runner i crosses Sector 2, spawn runner i+1
      if (!rt.qualifyingTriggeredNext && rt.lap >= 1 && rt.nextCheckpointIndex >= sector2CpThreshold) {
        rt.qualifyingTriggeredNext = true;
        pendingQualifyingLaunches += 1;
      }

      // Purely real stuck DNF check (no hard lap-duration timeout)
      const runElapsed =
        rt.qualifyingReleased && rt.qualifyingStartSec !== null
          ? phaseClockSec - rt.qualifyingStartSec
          : 0;
      if (
        rt.qualifyingReleased &&
        runElapsed >= RACE_PACING_TUNING.soloQualifyingStuckGraceSec &&
        !trackPhysics.isMarbleInConveyorZone(pos)
      ) {
        const speed = Math.hypot(v.x, v.y, v.z);
        const forwardProgressGain = rt.progressM - rt.qualStuckAnchorProgressM;
        if (forwardProgressGain >= 0.35) {
          rt.qualStuckAnchorProgressM = rt.progressM;
          rt.stuckTimerSec = 0;
        } else if (speed < stuckSpeedThreshold) {
          rt.stuckTimerSec += dt;
          if (rt.stuckTimerSec >= RACE_PACING_TUNING.soloQualifyingStuckConfirmSec) {
            finalizeQualifyingRunner(rt, 'dnf', null, 'stuck_timeout');
            if (!rt.qualifyingTriggeredNext) {
              rt.qualifyingTriggeredNext = true;
              pendingQualifyingLaunches += 1;
            }
            continue;
          }
        } else {
          rt.stuckTimerSec = 0;
        }
      }
    }

    const remainingActiveCount = qualifyingOrder.filter(
      (code) => runtimes.get(code)?.soloState === 'running',
    ).length;

    if (
      (pendingQualifyingLaunches > 0 || remainingActiveCount === 0) &&
      gateHoldRunnerCode === null &&
      nextQualifyingSpawnIndex < qualifyingOrder.length
    ) {
      if (spawnNextQualifier() && pendingQualifyingLaunches > 0) {
        pendingQualifyingLaunches -= 1;
      }
    }

    const allDone =
      nextQualifyingSpawnIndex >= qualifyingOrder.length &&
      qualifyingOrder.every((code) => {
        const state = runtimes.get(code)?.soloState;
        return state === 'finished' || state === 'dnf';
      });

    refreshQualifyingDisplayOrder();

    if (allDone) {
      if (finalizedQualifyingResults.length === 0) {
        finalizedQualifyingResults = buildFinalizedQualifyingResults();
      }
      if (postQualifyingCooldownSec > 0) {
        if (qualifyingCooldownStartSec === null) {
          qualifyingCooldownStartSec = phaseClockSec;
          trackPhysics.setConveyorStopped(true);
        }
        if (phaseClockSec - qualifyingCooldownStartSec >= postQualifyingCooldownSec) {
          completeQualifyingPhase();
        }
      } else {
        completeQualifyingPhase();
      }
    }

    return syncState;
  };

  const stepGridReady = (dt: number): ConveyorVisualSyncState => {
    for (const rt of runtimes.values()) {
      if (!rt.body) continue;
      const p = rt.gridSpawnPos;
      rt.body.setTranslation({ x: p[0], y: p[1], z: p[2] }, true);
      rt.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      rt.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }

    const bodies = getActiveMarbleBodies();
    trackPhysics.setConveyorStopped(qualifyingCooldownStartSec !== null);
    const syncState = trackPhysics.step(dt, bodies);
    world.step();

    for (const rt of runtimes.values()) {
      if (!rt.body) continue;
      const p = rt.gridSpawnPos;
      rt.body.setTranslation({ x: p[0], y: p[1], z: p[2] }, true);
      rt.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      rt.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }

    if (gridHeld) {
      phaseClockSec = 0;
      countdownSec = gridCountdownSec;
      return syncState;
    }

    countdownSec = Math.max(0, gridCountdownSec - phaseClockSec);
    if (phaseClockSec >= gridCountdownSec && pendingTransition?.from !== 'GRID_READY') {
      if (deferPhaseTransitions) {
        pendingTransition = { from: 'GRID_READY', to: 'RACING_10_LAPS' };
      } else {
        enterMainRace();
      }
    }
    return syncState;
  };

  const shouldStopConveyorForFinalLap = (): boolean => {
    if (finalLapConveyorStopped) return true;
    const nonDnf = Array.from(runtimes.values()).filter((r) => r.status !== 'dnf');
    return (
      nonDnf.length > 0 &&
      nonDnf.every((r) => r.status === 'finished' || r.lap >= totalLaps)
    );
  };

  const stepMainRace = (dt: number): ConveyorVisualSyncState => {
    raceClockSec += dt;

    if (!finalLapConveyorStopped && shouldStopConveyorForFinalLap()) {
      finalLapConveyorStopped = true;
    }

    const bodies = getActiveMarbleBodies();
    trackPhysics.setConveyorStopped(finalLapConveyorStopped);
    const syncState = trackPhysics.step(dt, bodies);
    const weatherState = weatherController.applyStep(
      dt,
      raceClockSec,
      bodies,
      trackPhysics,
      sampled,
    );
    world.step();

    // 1. Update positions, lap crossings, and Out-of-Bounds DNFs
    for (const rt of runtimes.values()) {
      if (!rt.body || rt.status !== 'racing') {
        continue;
      }
      const p = rt.body.translation();
      const pos: Vec3Tuple = [p.x, p.y, p.z];

      if (trackPhysics.isOutOfBounds(pos)) {
        rt.status = 'dnf';
        rt.dnfReason = 'out_of_bounds';
        rt.dnfLap = clamp(rt.lap || 1, 1, totalLaps);
        rt.dnfProgressM = rt.progressM;
        rt.isStuck = false;
        world.removeRigidBody(rt.body);
        rt.body = null;
        continue;
      }

      updateMarbleProgression(rt, pos, raceClockSec, dt, false);

      // 2. Stuck marble detection (never trigger inside conveyor zone: funnel, belt, or exit ramp)
      const inConveyorZone = trackPhysics.isMarbleInConveyorZone(pos);
      const v = rt.body.linvel();
      const velTuple: Vec3Tuple = [v.x, v.y, v.z];
      recordImpactIfSignificant(rt, pos, velTuple, raceClockSec);
      const speed = Math.hypot(v.x, v.y, v.z);

      if (inConveyorZone) {
        rt.stuckTimerSec = 0;
        if (rt.isStuck) {
          rt.isStuck = false;
          rt.referenceAheadCode = null;
        }
        rt.progressWindowStartSec = raceClockSec;
        rt.progressWindowStartM = rt.progressM;
      } else if (raceClockSec >= YELLOW_FLAG_TUNING.graceStartSec) {
        if (rt.isStuck) {
          if (
            rt.progressM - rt.stuckStartProgressM >= YELLOW_FLAG_TUNING.rescueDistanceM &&
            speed >= YELLOW_FLAG_TUNING.rescueMinSpeed
          ) {
            rt.isStuck = false;
            rt.stuckTimerSec = 0;
            rt.referenceAheadCode = null;
            rt.progressWindowStartSec = raceClockSec;
            rt.progressWindowStartM = rt.progressM;
          }
        } else {
          if (raceClockSec - rt.progressWindowStartSec >= YELLOW_FLAG_TUNING.progressWindowSec) {
            const gained = rt.progressM - rt.progressWindowStartM;
            if (
              gained >= YELLOW_FLAG_TUNING.progressWindowResetGainM &&
              speed >= stuckSpeedThreshold
            ) {
              rt.progressWindowStartSec = raceClockSec;
              rt.progressWindowStartM = rt.progressM;
            }
          }
          const windowElapsed = raceClockSec - rt.progressWindowStartSec;
          const windowStalled =
            windowElapsed >= YELLOW_FLAG_TUNING.progressWindowSec &&
            rt.progressM - rt.progressWindowStartM < YELLOW_FLAG_TUNING.progressWindowMinGainM;
          if (speed < stuckSpeedThreshold || windowStalled) {
            rt.stuckTimerSec += dt;
            if (rt.stuckTimerSec >= stuckConfirmSec) {
              rt.isStuck = true;
              rt.stuckAtT = rt.lastSampleT;
              rt.stuckStartProgressM = rt.progressM;
              rt.referenceAheadCode = findReferenceAheadCode(rt);
            }
          } else {
            rt.stuckTimerSec = 0;
          }
        }
      }
    }

    // 3. Check DNF stuck_timeout (> 1.0 progressive lap behind 1 active/finished marble ahead)
    for (const rt of runtimes.values()) {
      if (rt.status !== 'racing' || !rt.isStuck) continue;

      let ref = rt.referenceAheadCode ? runtimes.get(rt.referenceAheadCode) : undefined;
      if (!isValidReferenceAhead(ref, rt)) {
        const nextRefCode = findReferenceAheadCode(rt);
        rt.referenceAheadCode = nextRefCode;
        ref = nextRefCode ? runtimes.get(nextRefCode) : undefined;
      }

      if (ref && ref.totalLapProgress - rt.totalLapProgress > 1.0) {
        rt.status = 'dnf';
        rt.dnfReason = 'stuck_timeout';
        rt.dnfLap = clamp(rt.lap || 1, 1, totalLaps);
        rt.dnfProgressM = rt.progressM;
        rt.isStuck = false;
        if (rt.body) {
          world.removeRigidBody(rt.body);
          rt.body = null;
        }
      }
    }

    // 4. Yellow Flag & 1 Pure-Physics Emergency Marble lifecycle
    const stuckList = Array.from(runtimes.values())
      .filter((r) => r.status === 'racing' && r.isStuck)
      .sort((a, b) => b.progressM - a.progressM);

    if (stuckList.length > 0) {
      const primaryTarget = stuckList[0]!;
      emergencySpawnCooldownSec = Math.max(0, emergencySpawnCooldownSec - dt);

      if (!emergencyBody || emergencyTargetCode !== primaryTarget.code) {
        if (emergencySpawnCooldownSec <= 0 || !emergencyBody) {
          spawnEmergencyMarbleAboveIncident(primaryTarget);
        }
      } else {
        const emP = emergencyBody.translation();
        const emPos: Vec3Tuple = [emP.x, emP.y, emP.z];
        const emV = emergencyBody.linvel();
        const emSpeed = Math.hypot(emV.x, emV.y, emV.z);
        const emOob = trackPhysics.isOutOfBounds(emPos);

        if (
          emSpeed < EMERGENCY_MARBLE_TUNING.stuckSpeedThreshold &&
          !trackPhysics.isMarbleInConveyorZone(emPos)
        ) {
          emergencyStuckTimerSec += dt;
        } else {
          emergencyStuckTimerSec = 0;
        }

        const passedTargetWithoutRescue =
          raceClockSec - emergencySpawnTimeSec >= EMERGENCY_MARBLE_TUNING.passedTargetMinAgeSec &&
          emPos[1] < primaryTarget.lastPos[1] - EMERGENCY_MARBLE_TUNING.passedTargetDropY &&
          Math.hypot(
            emPos[0] - primaryTarget.lastPos[0],
            emPos[2] - primaryTarget.lastPos[2],
          ) > EMERGENCY_MARBLE_TUNING.passedTargetDistXZ;

        if (emOob) {
          // Immediate safe respawn upstream when Emergency Marble goes OOB during active Yellow Flag
          emergencyRespawnCount += 1;
          emergencySpawnCooldownSec = EMERGENCY_MARBLE_TUNING.oobRespawnCooldownSec;
          spawnEmergencyMarbleAboveIncident(primaryTarget);
        } else if (
          emergencyStuckTimerSec >= EMERGENCY_MARBLE_TUNING.stuckRespawnSec ||
          passedTargetWithoutRescue
        ) {
          if (emergencySpawnCooldownSec <= 0) {
            emergencyRespawnCount += 1;
            emergencySpawnCooldownSec = EMERGENCY_MARBLE_TUNING.stuckRespawnCooldownSec;
            spawnEmergencyMarbleAboveIncident(primaryTarget);
          }
        }
      }
    } else if (emergencyBody) {
      despawnEmergencyMarble();
    }

    // 5. Final-Lap Conveyor Stop check (stop conveyor as soon as last active non-DNF marble enters Lap 10)
    let resolvedSyncState = syncState;
    if (!finalLapConveyorStopped && shouldStopConveyorForFinalLap()) {
      finalLapConveyorStopped = true;
      trackPhysics.setConveyorStopped(true);
      resolvedSyncState = trackPhysics.conveyor.getSyncState();
    }

    // 6. Record leader Reference Time Table for smooth timestamp gap calculation
    const sortedNow = Array.from(runtimes.values()).sort(sortOrderDirect);
    const leader = sortedNow[0];
    if (leader && leader.progressM >= 0) {
      const maxBucket = Math.floor(leader.progressM / TIME_BUCKET_STEP_M);
      while (leaderTimeBuckets.length <= maxBucket) {
        leaderTimeBuckets.push(raceClockSec);
      }
    }

    updateHysteresisOrder(dt);

    // 7. Finish vs Red Flag checks (Finish takes precedence once leader completes totalLaps)
    const leaderCompletedLaps = getLeaderCompletedLaps();
    const anyFinished = sortedNow.some((r) => r.status === 'finished');
    const activeRacers = sortedNow.filter((r) => r.status === 'racing');

    if (anyFinished || leaderCompletedLaps >= totalLaps) {
      flagStatus = 'CHEQUERED';
      if (finishGraceStartSec === null) {
        finishGraceStartSec = raceClockSec;
      }
      if (activeRacers.length === 0 || raceClockSec - finishGraceStartSec >= finishGraceSec) {
        finishMainRace();
      }
      return resolvedSyncState;
    }

    flagStatus = stuckList.length > 0 ? 'YELLOW' : 'GREEN';

    // Red Flag checks (strictly leaderCompletedLaps < totalLaps)
    if (scenario === 'red_flag_under_3' && leaderCompletedLaps >= Math.min(2, totalLaps - 1)) {
      triggerRedFlag(
        weather === 'storm' || weather === 'rain' ? 'extreme_weather' : 'mass_crash',
      );
      return resolvedSyncState;
    }
    if (
      scenario === 'red_flag_under_half' &&
      leaderCompletedLaps >= Math.floor((totalLaps - 1) / 2)
    ) {
      triggerRedFlag(
        weather === 'storm' || weather === 'rain' ? 'extreme_weather' : 'mass_crash',
      );
      return resolvedSyncState;
    }
    if (scenario === 'red_flag_over_half' && leaderCompletedLaps >= Math.ceil(totalLaps / 2)) {
      triggerRedFlag(
        weather === 'storm' || weather === 'rain' ? 'extreme_weather' : 'mass_crash',
      );
      return resolvedSyncState;
    }

    if (weatherState.shouldTriggerRedFlag) {
      triggerRedFlag('extreme_weather');
      return resolvedSyncState;
    }

    const dnfCount = sortedNow.filter((r) => r.status === 'dnf').length;
    const isFinalLap = leaderCompletedLaps >= totalLaps - 1 || finalLapConveyorStopped;
    const noActiveRacersLeft = activeRacers.length === 0;
    const massCrashTriggered =
      !isFinalLap &&
      (dnfCount >= massCrashDnfThreshold ||
        stuckList.length >= YELLOW_FLAG_TUNING.massCrashStuckThreshold);
    if (noActiveRacersLeft || massCrashTriggered) {
      triggerRedFlag('mass_crash');
      return resolvedSyncState;
    }

    return resolvedSyncState;
  };

  const startQualifyingImpl = (): void => {
    const rng = createSeededRng(config.seed ?? `${blueprint.id}:qualifying`);
    const initialOrder =
      config.initialQualifyingGrid && config.initialQualifyingGrid.length === participantCodes.length
        ? [...config.initialQualifyingGrid]
        : fisherYatesShuffle(participantCodes, rng);

    if (config.initialQualifyingGrid && config.initialQualifyingGrid.length === participantCodes.length) {
      qualifyingGrid = [...config.initialQualifyingGrid];
      qualifyingOrder = [...qualifyingGrid];
      finalizedQualifyingResults = qualifyingGrid.map((code, idx) => ({
        code,
        rank: idx + 1,
        status: 'finished',
        startTimeMs: 0,
        qualifyingTimeMs: null,
        gapToPoleMs: idx === 0 ? 0 : null,
      }));
      qualifyingCooldownStartSec = null;
      latestQualifyingLaunchedCode = null;
      latestQualifyingLaunchIndex = -1;
      latestQualifyingLaunchedAtSec = null;
      phase = 'GRID_READY';
      phaseClockSec = 0;
      countdownSec = gridCountdownSec;
      flagStatus = 'GREEN';
      finalLapConveyorStopped = false;
      pendingTransition = null;
      emergencyRespawnCount = 0;
      emergencySpawnCooldownSec = 0;
      trackPhysics.resetConveyor();
      startGate.resetClosed();
      spawnParticipantsOnGrid(qualifyingGrid, 'grid');
      return;
    }

    clearMarbleBodies();
    despawnEmergencyMarble();
    qualifyingOrder = initialOrder;
    qualifyingGrid = [...initialOrder];
    nextQualifyingSpawnIndex = 0;
    gateHoldRunnerCode = null;
    pendingQualifyingLaunches = 0;
    focusedQualifyingRunnerCode = null;
    latestQualifyingLaunchedCode = null;
    latestQualifyingLaunchIndex = -1;
    latestQualifyingLaunchedAtSec = null;
    qualifyingCooldownStartSec = null;
    finalizedQualifyingResults = [];
    finalLapConveyorStopped = false;
    pendingTransition = null;

    phase = 'QUALIFYING_SPRINT';
    phaseClockSec = 0;
    raceClockSec = 0;
    countdownSec = 0;
    flagStatus = 'GREEN';
    redFlagReason = null;
    officialResult = null;
    calculatedPoints = null;
    emergencyRespawnCount = 0;
    emergencySpawnCooldownSec = 0;
    weatherController.reset();
    trackPhysics.resetConveyor();
    startGate.resetClosed();

    const poleSpawn = sampled.startSpawnPoints[0] ?? [0, 0, 0];
    for (const code of qualifyingOrder) {
      runtimes.set(code, createRuntimeEntry(code, poleSpawn, null, 'qualifying', 'pending'));
    }
    displayOrder = [...qualifyingOrder];
    candidateHoldTime.clear();
    leaderTimeBuckets = [];
    pendingImpacts.length = 0;

    spawnNextQualifier();
    refreshQualifyingDisplayOrder();
  };

  let controllerDisposed = false;

  return {
    blueprint,
    sampled,
    loopLengthM: metrics.totalLoopLength,
    weather,

    startTrackIntro(durationSec = RACE_PACING_TUNING.trackIntroDurationSec) {
      clearMarbleBodies();
      despawnEmergencyMarble();
      phase = 'TRACK_INTRO';
      phaseClockSec = 0;
      raceClockSec = 0;
      trackIntroDurationSec = clamp(durationSec, 1.0, 20.0);
      countdownSec = trackIntroDurationSec;
      flagStatus = 'GREEN';
      finalLapConveyorStopped = false;
      pendingTransition = null;
      redFlagReason = null;
      officialResult = null;
      calculatedPoints = null;
      weatherController.reset();
      trackPhysics.resetConveyor();
      trackPhysics.setConveyorStopped(false);
      startGate.resetClosed();
    },

    skipTrackIntro() {
      if (phase === 'TRACK_INTRO') {
        pendingTransition = null;
        startQualifyingImpl();
      }
    },

    startQualifying: startQualifyingImpl,

    skipCountdown() {
      if (phase === 'GRID_READY') {
        gridHeld = false;
        countdownSec = 0;
        pendingTransition = null;
        enterMainRace();
      }
    },

    setGridHold(held) {
      gridHeld = held;
      if (!held && phase === 'GRID_READY') {
        phaseClockSec = 0;
        countdownSec = gridCountdownSec;
      }
    },

    isGridHeld() {
      return gridHeld;
    },

    getPendingPhaseTransition() {
      return pendingTransition;
    },

    confirmPendingPhaseTransition() {
      const pending = pendingTransition;
      if (!pending) return;
      pendingTransition = null;
      if (pending.to === 'QUALIFYING_SPRINT' && phase === 'TRACK_INTRO') {
        startQualifyingImpl();
      } else if (pending.to === 'GRID_READY' && phase === 'QUALIFYING_SPRINT') {
        enterGridReadyFromQualifying();
      } else if (pending.to === 'RACING_10_LAPS' && phase === 'GRID_READY') {
        enterMainRace();
      }
    },

    getDownhillFinishGate() {
      return downhillFinishGate;
    },

    step(dt = PHYSICS_DT) {
      if (phase === 'IDLE') {
        return null;
      }
      phaseClockSec += dt;

      if (phase === 'TRACK_INTRO') {
        countdownSec = Math.max(0, trackIntroDurationSec - phaseClockSec);
        trackPhysics.setConveyorStopped(false);
        const syncState = trackPhysics.step(dt, []);
        world.step();
        if (phaseClockSec >= trackIntroDurationSec && pendingTransition?.from !== 'TRACK_INTRO') {
          if (deferPhaseTransitions) {
            pendingTransition = { from: 'TRACK_INTRO', to: 'QUALIFYING_SPRINT' };
          } else {
            startQualifyingImpl();
          }
        }
        return syncState;
      }
      if (phase === 'QUALIFYING_SPRINT') {
        return stepQualifying(dt);
      }
      if (phase === 'GRID_READY') {
        return stepGridReady(dt);
      }
      if (phase === 'RACING_10_LAPS') {
        return stepMainRace(dt);
      }

      // FINISHED or RED_FLAGGED: conveyor stays stopped; allow subtle coasting without changing locked results
      const bodies = getActiveMarbleBodies();
      trackPhysics.setConveyorStopped(true);
      const syncState = trackPhysics.step(dt, bodies);
      world.step();
      return syncState;
    },

    getPhase() {
      return phase;
    },

    getClockState() {
      return {
        phase,
        raceClockSec,
        phaseClockSec,
      };
    },

    getEmergencyMarbleSnapshot() {
      if (!emergencyBody) {
        return {
          active: false,
          targetCode: null,
          position: null,
          quaternion: null,
          respawnCount: emergencyRespawnCount,
        };
      }
      const p = emergencyBody.translation();
      const r = emergencyBody.rotation();
      return {
        active: true,
        targetCode: emergencyTargetCode,
        position: [p.x, p.y, p.z],
        quaternion: [r.x, r.y, r.z, r.w],
        respawnCount: emergencyRespawnCount,
      };
    },

    getSnapshot() {
      const leaderCode = displayOrder[0];
      const leaderRt = leaderCode ? runtimes.get(leaderCode) : undefined;
      const leaderboard: MarbleLeaderboardEntry[] = displayOrder
        .map((code, idx): MarbleLeaderboardEntry | null => {
          const rt = runtimes.get(code);
          if (!rt) return null;
          const gap = computeLeaderGap(rt, leaderRt);
          return {
            code: rt.code,
            position: idx + 1,
            lap: Math.min(totalLaps, Math.max(0, rt.lap)),
            completedLaps:
              rt.status === 'finished' ? totalLaps : Math.max(0, rt.lap - 1),
            checkpointIndex: rt.nextCheckpointIndex,
            progressM: Number(rt.progressM.toFixed(2)),
            totalLapProgress: Number(rt.totalLapProgress.toFixed(4)),
            gapToLeaderSec: gap.gapToLeaderSec,
            lapsDown: gap.lapsDown,
            bestLapMs: rt.bestLapMs,
            lastLapMs: rt.lastLapMs,
            finishTimeSec: rt.finishTimeSec,
            qualifyingTimeMs: rt.qualifyingTimeMs,
            status: rt.status,
            isStuck: rt.isStuck,
            dnfReason: rt.dnfReason,
            dnfLap: rt.dnfLap,
          };
        })
        .filter((entry): entry is MarbleLeaderboardEntry => entry !== null);

      const emergencySnapshot = this.getEmergencyMarbleSnapshot();
      const qualifyingState = buildSoloQualifyingSnapshot();

      const activeStuckCodes = Array.from(runtimes.values())
        .filter((r) => r.status === 'racing' && r.isStuck)
        .map((r) => r.code);

      const finishedSorted = Array.from(runtimes.values())
        .filter((r) => r.status === 'finished' && r.finishTimeSec !== null)
        .sort((a, b) => (a.finishTimeSec ?? 0) - (b.finishTimeSec ?? 0));
      const photoFinish =
        (phase === 'RACING_10_LAPS' || phase === 'FINISHED') && flagStatus !== 'RED'
          ? computePhotoFinishSnapshot(finishedSorted[0], finishedSorted[1])
          : null;

      let isCooldownActive = false;
      let cooldownRemainingSec = 0;
      if (phase === 'QUALIFYING_SPRINT' && qualifyingCooldownStartSec !== null) {
        isCooldownActive = true;
        cooldownRemainingSec = Math.max(
          0,
          Number((postQualifyingCooldownSec - (phaseClockSec - qualifyingCooldownStartSec)).toFixed(2)),
        );
      } else if (phase === 'FINISHED' || phase === 'RED_FLAGGED') {
        const remaining = RACE_PACING_TUNING.postRaceCooldownSec - phaseClockSec;
        isCooldownActive = remaining > 0;
        cooldownRemainingSec = Math.max(0, Number(remaining.toFixed(2)));
      }

      return {
        phase,
        flagStatus,
        raceClockSec: Number(raceClockSec.toFixed(2)),
        phaseClockSec: Number(phaseClockSec.toFixed(2)),
        countdownSec: Number(countdownSec.toFixed(2)),
        totalLaps,
        leaderCompletedLaps: getLeaderCompletedLaps(),
        loopLengthM: Number(metrics.totalLoopLength.toFixed(2)),
        weatherState: weatherController.getState(),
        conveyorStopped: trackPhysics.isConveyorStopped(),
        startGateOpen: startGate.isOpen(),
        qualifyingGrid: [...qualifyingGrid],
        qualifyingState,
        qualifyingResults: finalizedQualifyingResults,
        isCooldownActive,
        cooldownRemainingSec,
        photoFinish,
        leaderboard,
        fastestLapCode,
        fastestLapMs,
        emergencyMarble: emergencySnapshot,
        redFlagReason,
        activeStuckCodes,
        result: officialResult,
        calculatedPoints,
      };
    },

    getMarbleTransforms() {
      const list: MarbleTransformSnapshot[] = [];
      for (const rt of runtimes.values()) {
        if (!rt.body) continue;
        const p = rt.body.translation();
        const r = rt.body.rotation();
        const v = rt.body.linvel();
        list.push({
          code: rt.code,
          position: [p.x, p.y, p.z],
          quaternion: [r.x, r.y, r.z, r.w],
          velocity: [v.x, v.y, v.z],
          sampleT: rt.lastSampleT,
          status: rt.status,
          isStuck: rt.isStuck,
        });
      }
      return list;
    },

    consumeImpactEvents() {
      if (pendingImpacts.length === 0) {
        return [];
      }
      const copy = [...pendingImpacts];
      pendingImpacts.length = 0;
      return copy;
    },

    getStartGateTransform() {
      return startGate.getTransform();
    },

    getConveyorSyncState() {
      return trackPhysics.conveyor.getSyncState();
    },

    getResult() {
      return officialResult;
    },

    getCalculatedPoints() {
      return calculatedPoints;
    },

    isConveyorStopped() {
      return trackPhysics.isConveyorStopped();
    },

    getMarbleBody(code) {
      return runtimes.get(code)?.body ?? null;
    },

    getEmergencyMarbleBody() {
      return emergencyBody;
    },

    getPhysicsWorld() {
      return world;
    },

    forcePositionForTest(code, pos, vel) {
      const rt = runtimes.get(code);
      if (!rt || !rt.body) return;
      rt.body.setTranslation({ x: pos[0], y: pos[1], z: pos[2] }, true);
      if (vel) {
        rt.body.setLinvel({ x: vel[0], y: vel[1], z: vel[2] }, true);
      } else {
        rt.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      }
      rt.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      rt.prevPos = pos;
      rt.lastPos = pos;
    },

    dispose() {
      if (controllerDisposed) return;
      controllerDisposed = true;
      despawnEmergencyMarble();
      clearMarbleBodies();
      world.free();
    },
  };
}
