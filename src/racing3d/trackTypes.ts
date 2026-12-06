import type { ActiveStageId, RegionId } from '../types/tournament';
import { WORLD_PHYSICS_TUNING } from './physicsTuning';

export const MARBLE_RADIUS: number = WORLD_PHYSICS_TUNING.marbleRadius;
export const PHYSICS_GRAVITY_Y: number = WORLD_PHYSICS_TUNING.gravityY;
export const PHYSICS_DT: number = WORLD_PHYSICS_TUNING.fixedDt;

export type Vec3Tuple = readonly [number, number, number];

export type StadiumThemeId =
  | 'africa'
  | 'americas_oceania'
  | 'asia'
  | 'europe'
  | 'playoff'
  | 'world_championship';

export type TrackArchetypeId =
  | 'figure_8_overpass'
  | 'snake_switchbacks'
  | 'double_hairpin_backstraight'
  | 'street_chicanes_90'
  | 'split_twin_canyon'
  | 'staircase_sweeper'
  | 'pinball_chicane_arena'
  | 'asymmetric_gp';

export type SlopeZoneType =
  | 'grid_launch'
  | 'steep_straight'
  | 'tactical_gentle'
  | 'hairpin'
  | 'banked_sweeper'
  | 's_chicane'
  | 'split_path'
  | 'recovery_chute';

export interface TrackControlPoint {
  readonly position: Vec3Tuple;
  readonly width: number;
  readonly bankAngleDeg: number;
  readonly guardrailLeftHeight: number;
  readonly guardrailRightHeight: number;
  readonly slopeZone: SlopeZoneType;
  readonly hasKerb: boolean;
  readonly isSplitPath?: boolean;
}

export type TrackObstacleType =
  | 'bumper_pins'
  | 'rotating_sweeper'
  | 'speed_rumble'
  | 'split_divider';

export interface TrackObstacle {
  readonly id: string;
  readonly type: TrackObstacleType;
  readonly t: number;
  readonly lateralRatio: number;
  readonly length?: number;
  readonly radius?: number;
  readonly count?: number;
  readonly angularSpeed?: number;
  readonly boostAccel?: number;
}

export type CameraMountRole =
  | 'start_grid'
  | 'tv_overview'
  | 'apex_trackside'
  | 'conveyor_cam'
  | 'finish_line_cam';

export interface TrackCameraMount {
  readonly id: string;
  readonly role: CameraMountRole;
  readonly position: Vec3Tuple;
  readonly lookAt: Vec3Tuple;
  readonly fov: number;
  readonly triggerT?: readonly [number, number];
}

export interface ConveyorBeltSpec {
  readonly entryPoint: Vec3Tuple;
  readonly exitPoint: Vec3Tuple;
  readonly width: number;
  readonly sideWallHeight: number;
  readonly beltSpeed: number;
  readonly cleatCount: number;
  readonly cleatHeight: number;
  readonly cleatDepth: number;
  readonly inclineDeg: number;
  readonly funnelLength: number;
  readonly exitRampLength: number;
}

export interface CheckpointGateSpec {
  readonly index: number;
  readonly label: string;
  readonly t: number;
  readonly position: Vec3Tuple;
  readonly tangent: Vec3Tuple;
  readonly right: Vec3Tuple;
  readonly up: Vec3Tuple;
  readonly width: number;
  readonly height: number;
}

export interface TrackBlueprint {
  readonly id: string;
  readonly globalRound: number;
  readonly stage: ActiveStageId;
  readonly regionId?: RegionId;
  readonly groupLabel?: 'A' | 'B' | 'C';
  readonly stageRound: number;
  readonly name: string;
  readonly hostLocation: string;
  readonly stadiumTheme: StadiumThemeId;
  readonly archetype: TrackArchetypeId;
  readonly difficulty: 1 | 2 | 3 | 4 | 5;
  readonly defaultLaps: number;
  readonly segmentSummary: readonly SlopeZoneType[];
  readonly controlPoints: readonly TrackControlPoint[];
  readonly obstacles: readonly TrackObstacle[];
  readonly startFinishT: number;
  readonly checkpointTs: readonly number[];
  readonly cameras: readonly TrackCameraMount[];
  readonly conveyor: ConveyorBeltSpec;
}

export interface TrackSamplePoint {
  readonly t: number;
  readonly arcLength: number;
  readonly position: Vec3Tuple;
  readonly tangent: Vec3Tuple;
  readonly right: Vec3Tuple;
  readonly up: Vec3Tuple;
  readonly width: number;
  readonly bankAngleDeg: number;
  readonly guardrailLeftHeight: number;
  readonly guardrailRightHeight: number;
  readonly slopeZone: SlopeZoneType;
  readonly hasKerb: boolean;
  readonly isSplitPath: boolean;
}

export interface TrackBounds {
  readonly min: Vec3Tuple;
  readonly max: Vec3Tuple;
}

export interface CornerEntryWedgeSpec {
  readonly id: string;
  readonly cornerT: number;
  readonly entryT: number;
  readonly turnDirection: 'left' | 'right';
  readonly innerSideSign: 1 | -1;
  readonly turnAngleDeg: number;
  readonly lengthM: number;
  readonly maxProtrusionM: number;
  readonly heightM: number;
  readonly remainingWidthM: number;
}

export interface SampledTrackData {
  readonly samples: readonly TrackSamplePoint[];
  readonly totalLength: number;
  readonly verticalDrop: number;
  readonly bounds: TrackBounds;
  readonly checkpoints: readonly CheckpointGateSpec[];
  readonly startFinishGate: CheckpointGateSpec;
  readonly startSpawnPoints: readonly Vec3Tuple[];
}
