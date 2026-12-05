import type { ActiveStageId, RegionId } from '../../types/tournament';
import { resolveStadiumThemeId } from '../stadiumThemes';
import type {
  SlopeZoneType,
  TrackArchetypeId,
  TrackBlueprint,
  TrackCameraMount,
  TrackControlPoint,
  TrackObstacle,
  Vec3Tuple,
} from '../trackTypes';
import { buildArchetypePlanNodes } from './trackArchetypes';

export type AuthoredSegment =
  | {
      readonly kind: 'steep_straight';
      readonly length: number;
      readonly slopeWeight: number;
      readonly width: number;
      readonly lowGuardrail?: 'left' | 'right';
    }
  | {
      readonly kind: 'tactical_gentle';
      readonly length: number;
      readonly slopeWeight: number;
      readonly width: number;
      readonly curveDeg: number;
    }
  | {
      readonly kind: 'hairpin';
      readonly radius: number;
      readonly turnDeg: number;
      readonly slopeWeight: number;
      readonly width: number;
      readonly bankDeg: number;
      readonly lowOuterGuardrail?: boolean;
    }
  | {
      readonly kind: 'banked_sweeper';
      readonly radius: number;
      readonly turnDeg: number;
      readonly slopeWeight: number;
      readonly width: number;
      readonly bankDeg: number;
    }
  | {
      readonly kind: 's_chicane';
      readonly length: number;
      readonly amplitude: number;
      readonly slopeWeight: number;
      readonly width: number;
      readonly bankDeg: number;
    }
  | {
      readonly kind: 'split_path';
      readonly length: number;
      readonly slopeWeight: number;
      readonly width: number;
      readonly dividerLength: number;
    };

export interface AuthoredObstacleSpec {
  readonly type: 'bumper_pins' | 'rotating_sweeper' | 'speed_rumble';
  readonly t: number;
  readonly lateralRatio: number;
  readonly count?: number;
  readonly radius?: number;
  readonly length?: number;
  readonly angularSpeed?: number;
  readonly boostAccel?: number;
}

export interface TrackRecipe {
  readonly id: string;
  readonly globalRound: number;
  readonly stage: ActiveStageId;
  readonly regionId?: RegionId;
  readonly groupLabel?: 'A' | 'B' | 'C';
  readonly stageRound: number;
  readonly name: string;
  readonly hostLocation: string;
  readonly archetype: TrackArchetypeId;
  readonly difficulty: 1 | 2 | 3 | 4 | 5;
  readonly defaultLaps: number;
  readonly handedness: 1 | -1;
  readonly yTop: number;
  readonly conveyorInclineDeg: number;
  readonly beltSpeed: number;
  readonly cleatCount: number;
  readonly conveyorWidth: number;
  readonly segments: readonly AuthoredSegment[];
  readonly obstacles: readonly AuthoredObstacleSpec[];
}

export function composeTrackBlueprint(recipe: TrackRecipe): TrackBlueprint {
  const yBottom = 2.0;
  const yTop = Number(Math.max(33.0, Math.min(39.0, recipe.yTop + 8.5)).toFixed(2));
  const exitY = yTop + 1.45;
  const exitZ = -4.5;
  const effectiveInclineDeg = Math.min(39, recipe.conveyorInclineDeg + 7);
  const inclineRad = (effectiveInclineDeg * Math.PI) / 180;
  const horizRun = (exitY - yBottom) / Math.tan(inclineRad);
  const zEntry = Number((exitZ - horizRun).toFixed(2));

  const hand = recipe.handedness;
  const nodes = buildArchetypePlanNodes(recipe, zEntry);

  // Build ordered segmentSummary from winding nodes
  const segmentSummary: SlopeZoneType[] = [];
  for (const node of nodes) {
    if (segmentSummary[segmentSummary.length - 1] !== node.slopeZone) {
      segmentSummary.push(node.slopeZone);
    }
  }

  // Detect contiguous split_path runs for automatic split_divider placement
  const splitRuns: Array<{ startIdx: number; endIdx: number }> = [];
  let runStart = -1;
  for (let i = 0; i < nodes.length; i += 1) {
    if (nodes[i]!.isSplitPath) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      splitRuns.push({ startIdx: runStart, endIdx: i - 1 });
      runStart = -1;
    }
  }
  if (runStart >= 0) {
    splitRuns.push({ startIdx: runStart, endIdx: nodes.length - 1 });
  }

  // Compute monotonic downhill Y elevations proportional to segment slopeWeight
  const segHorizLengths: number[] = [];
  const segWeights: number[] = [];
  let totalWeightedHoriz = 0;

  for (let i = 1; i < nodes.length; i += 1) {
    const a = nodes[i - 1]!;
    const b = nodes[i]!;
    const hLen = Math.max(1.0, Math.hypot(b.x - a.x, b.z - a.z));
    const w = b.slopeWeight;
    segHorizLengths.push(hLen);
    segWeights.push(hLen * w);
    totalWeightedHoriz += hLen * w;
  }

  const totalDrop = yTop - (yBottom + 0.12);
  const controlPoints: TrackControlPoint[] = [];
  let curY = yTop;

  controlPoints.push({
    position: [
      Number(nodes[0]!.x.toFixed(2)),
      Number(curY.toFixed(2)),
      Number(nodes[0]!.z.toFixed(2)),
    ],
    width: Number(nodes[0]!.width.toFixed(2)),
    bankAngleDeg: Number(nodes[0]!.bankAngleDeg.toFixed(1)),
    guardrailLeftHeight: Number(nodes[0]!.guardrailLeftHeight.toFixed(3)),
    guardrailRightHeight: Number(nodes[0]!.guardrailRightHeight.toFixed(3)),
    slopeZone: nodes[0]!.slopeZone,
    hasKerb: nodes[0]!.hasKerb,
    ...(nodes[0]!.isSplitPath ? { isSplitPath: true } : {}),
  });

  const minAngleDeg = recipe.archetype === 'staircase_sweeper' ? 5.5 : 7.0;
  const maxAngleDeg = recipe.archetype === 'staircase_sweeper' ? 19.5 : 17.5;

  const rawDrops = segWeights.map((sw, idx) => {
    const hLen = segHorizLengths[idx]!;
    const ideal = totalWeightedHoriz > 0 ? (sw / totalWeightedHoriz) * totalDrop : 0;
    const minDrop = hLen * Math.tan((minAngleDeg * Math.PI) / 180);
    const maxDrop = hLen * Math.tan((maxAngleDeg * Math.PI) / 180);
    return Math.max(minDrop, Math.min(maxDrop, ideal));
  });

  const sumClamped = rawDrops.reduce((s, d) => s + d, 0);
  const scaleDrop = sumClamped > 0 ? totalDrop / sumClamped : 1;

  for (let i = 1; i < nodes.length; i += 1) {
    curY -= rawDrops[i - 1]! * scaleDrop;
    const node = nodes[i]!;
    controlPoints.push({
      position: [
        Number(node.x.toFixed(2)),
        Number(curY.toFixed(2)),
        Number(node.z.toFixed(2)),
      ],
      width: Number(node.width.toFixed(2)),
      bankAngleDeg: Number(node.bankAngleDeg.toFixed(1)),
      guardrailLeftHeight: Number(node.guardrailLeftHeight.toFixed(3)),
      guardrailRightHeight: Number(node.guardrailRightHeight.toFixed(3)),
      slopeZone: node.slopeZone,
      hasKerb: node.hasKerb,
      ...(node.isSplitPath ? { isSplitPath: true } : {}),
    });
  }

  // Compute cumulative length for split_divider obstacle t mapping
  const cumLen = new Array<number>(controlPoints.length).fill(0);
  for (let i = 1; i < controlPoints.length; i += 1) {
    const a = controlPoints[i - 1]!.position;
    const b = controlPoints[i]!.position;
    cumLen[i] = cumLen[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const totalLen = Math.max(1, cumLen[cumLen.length - 1]!);

  const autoSplitObstacles: TrackObstacle[] = splitRuns.map((run, idx) => {
    const startIdx = Math.max(0, run.startIdx - 1);
    const midLen = (cumLen[startIdx]! + cumLen[run.endIdx]!) * 0.5;
    const spanLen = Math.max(5.5, Math.min(9.5, (cumLen[run.endIdx]! - cumLen[startIdx]!) * 0.55));
    const tCenter = Math.max(0.1, Math.min(0.84, midLen / totalLen));
    return {
      id: `${recipe.id}-split-${idx + 1}`,
      type: 'split_divider',
      t: Number(tCenter.toFixed(3)),
      lateralRatio: 0,
      length: Number(spanLen.toFixed(1)),
    };
  });

  // Extra speed rumbles on fast archetypes / straights for thrilling speed
  const obstacles: TrackObstacle[] = [
    ...autoSplitObstacles,
    ...recipe.obstacles.map((obs, idx) => ({
      id: `${recipe.id}-obs-${idx + 1}`,
      type: obs.type,
      t: Math.max(0.1, Math.min(0.82, obs.t)),
      lateralRatio: obs.lateralRatio,
      ...(obs.count !== undefined ? { count: obs.count } : {}),
      ...(obs.radius !== undefined ? { radius: obs.radius } : {}),
      ...(obs.length !== undefined ? { length: obs.length } : {}),
      ...(obs.angularSpeed !== undefined ? { angularSpeed: obs.angularSpeed } : {}),
      ...(obs.boostAccel !== undefined ? { boostAccel: obs.boostAccel } : {}),
    })),
  ];

  let minX = 0;
  let maxX = 0;
  let minZ = zEntry;
  let maxZ = 0;
  for (const cp of controlPoints) {
    minX = Math.min(minX, cp.position[0]);
    maxX = Math.max(maxX, cp.position[0]);
    minZ = Math.min(minZ, cp.position[2]);
    maxZ = Math.max(maxZ, cp.position[2]);
  }
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  const midSample1 = controlPoints[Math.floor(controlPoints.length * 0.34)]!.position;
  const midSample2 = controlPoints[Math.floor(controlPoints.length * 0.66)]!.position;
  const entryPoint: Vec3Tuple = [0, yBottom, zEntry];
  const exitPoint: Vec3Tuple = [0, Number(exitY.toFixed(2)), exitZ];
  const beltLength = Math.hypot(exitY - yBottom, exitZ - zEntry);

  const cameras: TrackCameraMount[] = [
    {
      id: `${recipe.id}-cam-start`,
      role: 'start_grid',
      position: [0, Number((yTop + 4.8).toFixed(2)), -6.5],
      lookAt: [0, Number((yTop - 1.2).toFixed(2)), 12],
      fov: 54,
    },
    {
      id: `${recipe.id}-cam-overview`,
      role: 'tv_overview',
      position: [
        Number((centerX + hand * 42).toFixed(2)),
        Number((yTop + 28).toFixed(2)),
        Number((centerZ + 44).toFixed(2)),
      ],
      lookAt: [
        Number(centerX.toFixed(2)),
        Number((yTop * 0.44).toFixed(2)),
        Number(centerZ.toFixed(2)),
      ],
      fov: 48,
    },
    {
      id: `${recipe.id}-cam-apex-1`,
      role: 'apex_trackside',
      position: [
        Number((midSample1[0] + hand * 9).toFixed(2)),
        Number((midSample1[1] + 5.2).toFixed(2)),
        Number((midSample1[2] + 7).toFixed(2)),
      ],
      lookAt: midSample1,
      fov: 50,
      triggerT: [0.22, 0.48],
    },
    {
      id: `${recipe.id}-cam-apex-2`,
      role: 'apex_trackside',
      position: [
        Number((midSample2[0] - hand * 8).toFixed(2)),
        Number((midSample2[1] + 5.5).toFixed(2)),
        Number((midSample2[2] - 7).toFixed(2)),
      ],
      lookAt: midSample2,
      fov: 50,
      triggerT: [0.55, 0.82],
    },
    {
      id: `${recipe.id}-cam-conveyor`,
      role: 'conveyor_cam',
      position: [
        hand * 14,
        Number(((yTop + yBottom) * 0.55).toFixed(2)),
        Number((zEntry * 0.55).toFixed(2)),
      ],
      lookAt: [
        0,
        Number(((yTop + yBottom) * 0.5).toFixed(2)),
        Number((zEntry * 0.5).toFixed(2)),
      ],
      fov: 52,
    },
    {
      id: `${recipe.id}-cam-finish`,
      role: 'finish_line_cam',
      position: [-hand * 6.5, Number((yTop + 3.8).toFixed(2)), 14.5],
      lookAt: [0, Number((yTop - 0.5).toFixed(2)), 6.5],
      fov: 46,
    },
  ];

  return {
    id: recipe.id,
    globalRound: recipe.globalRound,
    stage: recipe.stage,
    ...(recipe.regionId !== undefined ? { regionId: recipe.regionId } : {}),
    ...(recipe.groupLabel !== undefined ? { groupLabel: recipe.groupLabel } : {}),
    stageRound: recipe.stageRound,
    name: recipe.name,
    hostLocation: recipe.hostLocation,
    stadiumTheme: resolveStadiumThemeId(recipe.stage, recipe.regionId),
    archetype: recipe.archetype,
    difficulty: recipe.difficulty,
    defaultLaps: recipe.defaultLaps,
    segmentSummary,
    controlPoints,
    obstacles,
    startFinishT: 0.04,
    checkpointTs: [0.22, 0.44, 0.66, 0.86],
    cameras,
    conveyor: {
      entryPoint,
      exitPoint,
      width: Math.max(2.7, recipe.conveyorWidth),
      sideWallHeight: 1.05,
      beltSpeed: Number(Math.min(9.6, Math.max(8.2, recipe.beltSpeed + 1.4)).toFixed(2)),
      cleatCount: Math.max(recipe.cleatCount, Math.round(beltLength / 3.4)),
      cleatHeight: 0.24,
      cleatDepth: 0.16,
      inclineDeg: effectiveInclineDeg,
      funnelLength: 4.5,
      exitRampLength: 4.5,
    },
  };
}
