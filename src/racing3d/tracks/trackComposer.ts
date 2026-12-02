import type { ActiveStageId, RegionId } from '../../types/tournament';
import { resolveStadiumThemeId } from '../stadiumThemes';
import type {
  SlopeZoneType,
  TrackBlueprint,
  TrackCameraMount,
  TrackControlPoint,
  TrackObstacle,
  Vec3Tuple,
} from '../trackTypes';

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

interface PlanNode {
  readonly x: number;
  readonly z: number;
  readonly slopeWeight: number;
  readonly width: number;
  readonly bankAngleDeg: number;
  readonly guardrailLeftHeight: number;
  readonly guardrailRightHeight: number;
  readonly slopeZone: SlopeZoneType;
  readonly hasKerb: boolean;
  readonly isSplitPath: boolean;
}

const DEFAULT_RAIL = 1.15;
const LOW_RISK_RAIL = 0.88;

export function composeTrackBlueprint(recipe: TrackRecipe): TrackBlueprint {
  const yBottom = 2.0;
  const yTop = Math.max(31.0, recipe.yTop + 6.0);
  const exitY = yTop + 1.45;
  const exitZ = -4.5;
  const effectiveInclineDeg = Math.min(39, recipe.conveyorInclineDeg + 7);
  const inclineRad = (effectiveInclineDeg * Math.PI) / 180;
  const horizRun = (exitY - yBottom) / Math.tan(inclineRad);
  const zEntry = Number((exitZ - horizRun).toFixed(2));

  const hand = recipe.handedness;
  const nodes: PlanNode[] = [];
  const autoSplitObstacles: TrackObstacle[] = [];

  // 1. Grid launch straight at (0, yTop, 0) heading +Z (heading = 0)
  let x = 0;
  let z = 0;
  let headingRad = 0;

  const pushNode = (node: PlanNode): void => {
    const prev = nodes[nodes.length - 1];
    if (prev && Math.hypot(node.x - prev.x, node.z - prev.z) < 0.75) {
      return;
    }
    nodes.push(node);
  };

  pushNode({
    x: 0,
    z: 0,
    slopeWeight: 0.75,
    width: 4.6,
    bankAngleDeg: 0,
    guardrailLeftHeight: 0.95,
    guardrailRightHeight: 0.95,
    slopeZone: 'grid_launch',
    hasKerb: false,
    isSplitPath: false,
  });

  pushNode({
    x: 0,
    z: 10.5,
    slopeWeight: 0.85,
    width: 4.5,
    bankAngleDeg: 0,
    guardrailLeftHeight: 0.95,
    guardrailRightHeight: 0.95,
    slopeZone: 'grid_launch',
    hasKerb: false,
    isSplitPath: false,
  });

  x = 0;
  z = 10.5;

  const segmentSummary: SlopeZoneType[] = ['grid_launch'];
  const splitSegmentMeta: Array<{ startNodeIdx: number; endNodeIdx: number; dividerLength: number; width: number }> = [];

  // 2. Walk authored modular segments
  for (const seg of recipe.segments) {
    if (seg.kind === 'steep_straight') {
      segmentSummary.push('steep_straight');
      const steps = 2;
      const stepLen = seg.length / steps;
      const leftH = seg.lowGuardrail === 'left' ? LOW_RISK_RAIL : DEFAULT_RAIL;
      const rightH = seg.lowGuardrail === 'right' ? LOW_RISK_RAIL : DEFAULT_RAIL;
      for (let i = 1; i <= steps; i += 1) {
        x += Math.sin(headingRad) * stepLen;
        z += Math.cos(headingRad) * stepLen;
        pushNode({
          x,
          z,
          slopeWeight: seg.slopeWeight,
          width: seg.width,
          bankAngleDeg: 0,
          guardrailLeftHeight: leftH,
          guardrailRightHeight: rightH,
          slopeZone: 'steep_straight',
          hasKerb: false,
          isSplitPath: false,
        });
      }
    } else if (seg.kind === 'tactical_gentle') {
      segmentSummary.push('tactical_gentle');
      const steps = 3;
      const stepLen = seg.length / steps;
      const dTheta = ((seg.curveDeg * hand) * Math.PI) / 180 / steps;
      for (let i = 1; i <= steps; i += 1) {
        headingRad += dTheta;
        x += Math.sin(headingRad) * stepLen;
        z += Math.cos(headingRad) * stepLen;
        pushNode({
          x,
          z,
          slopeWeight: seg.slopeWeight,
          width: seg.width,
          bankAngleDeg: Math.sign(dTheta) * 5,
          guardrailLeftHeight: DEFAULT_RAIL,
          guardrailRightHeight: DEFAULT_RAIL,
          slopeZone: 'tactical_gentle',
          hasKerb: Math.abs(seg.curveDeg) >= 18,
          isSplitPath: false,
        });
      }
    } else if (seg.kind === 'hairpin') {
      segmentSummary.push('hairpin');
      const arcSteps = 4;
      const totalRad = ((seg.turnDeg * hand) * Math.PI) / 180;
      const effectiveRadius = Math.max(11.5, seg.radius);
      const arcLen = Math.abs(totalRad) * effectiveRadius;
      const stepLen = arcLen / arcSteps;
      const dTheta = totalRad / arcSteps;
      const clampedBank = Math.min(10, Math.abs(seg.bankDeg) * 0.4);
      const bankSigned = -Math.sign(totalRad) * clampedBank;
      const outerIsLeft = totalRad < 0;
      const leftH =
        seg.lowOuterGuardrail && outerIsLeft ? LOW_RISK_RAIL : DEFAULT_RAIL + 0.18;
      const rightH =
        seg.lowOuterGuardrail && !outerIsLeft ? LOW_RISK_RAIL : DEFAULT_RAIL + 0.18;

      for (let i = 1; i <= arcSteps; i += 1) {
        headingRad += dTheta;
        x += Math.sin(headingRad) * stepLen;
        z += Math.cos(headingRad) * stepLen;
        pushNode({
          x,
          z,
          slopeWeight: seg.slopeWeight,
          width: seg.width,
          bankAngleDeg: i === arcSteps ? bankSigned * 0.4 : bankSigned,
          guardrailLeftHeight: leftH,
          guardrailRightHeight: rightH,
          slopeZone: 'hairpin',
          hasKerb: true,
          isSplitPath: false,
        });
      }
    } else if (seg.kind === 'banked_sweeper') {
      segmentSummary.push('banked_sweeper');
      const arcSteps = 4;
      const totalRad = ((seg.turnDeg * hand) * Math.PI) / 180;
      const arcLen = Math.abs(totalRad) * seg.radius;
      const stepLen = arcLen / arcSteps;
      const dTheta = totalRad / arcSteps;
      const clampedBank = Math.min(12, Math.abs(seg.bankDeg) * 0.42);
      const bankSigned = -Math.sign(totalRad) * clampedBank;

      for (let i = 1; i <= arcSteps; i += 1) {
        headingRad += dTheta;
        x += Math.sin(headingRad) * stepLen;
        z += Math.cos(headingRad) * stepLen;
        pushNode({
          x,
          z,
          slopeWeight: seg.slopeWeight,
          width: seg.width,
          bankAngleDeg: i === arcSteps ? bankSigned * 0.4 : bankSigned,
          guardrailLeftHeight: DEFAULT_RAIL + 0.18,
          guardrailRightHeight: DEFAULT_RAIL + 0.18,
          slopeZone: 'banked_sweeper',
          hasKerb: true,
          isSplitPath: false,
        });
      }
    } else if (seg.kind === 's_chicane') {
      segmentSummary.push('s_chicane');
      const steps = 4;
      const stepLen = seg.length / steps;
      const baseHeading = headingRad;
      const fwdX = Math.sin(baseHeading);
      const fwdZ = Math.cos(baseHeading);
      const latX = Math.cos(baseHeading);
      const latZ = -Math.sin(baseHeading);
      const offsets = [0.45, -0.45, 0.25, 0];

      for (let i = 0; i < steps; i += 1) {
        const lat = offsets[i]! * seg.amplitude * hand;
        x += fwdX * stepLen + latX * lat;
        z += fwdZ * stepLen + latZ * lat;
        const bank = (i % 2 === 0 ? 1 : -1) * Math.min(4.5, seg.bankDeg * 0.25) * hand;
        pushNode({
          x,
          z,
          slopeWeight: seg.slopeWeight,
          width: seg.width,
          bankAngleDeg: bank,
          guardrailLeftHeight: DEFAULT_RAIL + 0.28,
          guardrailRightHeight: DEFAULT_RAIL + 0.28,
          slopeZone: 's_chicane',
          hasKerb: true,
          isSplitPath: false,
        });
      }
    } else if (seg.kind === 'split_path') {
      segmentSummary.push('split_path');
      const startNodeIdx = nodes.length - 1;
      const steps = 2;
      const stepLen = seg.length / steps;
      for (let i = 1; i <= steps; i += 1) {
        x += Math.sin(headingRad) * stepLen;
        z += Math.cos(headingRad) * stepLen;
        pushNode({
          x,
          z,
          slopeWeight: seg.slopeWeight,
          width: seg.width,
          bankAngleDeg: 0,
          guardrailLeftHeight: DEFAULT_RAIL + 0.08,
          guardrailRightHeight: DEFAULT_RAIL + 0.08,
          slopeZone: 'split_path',
          hasKerb: true,
          isSplitPath: true,
        });
      }
      splitSegmentMeta.push({
        startNodeIdx,
        endNodeIdx: nodes.length - 1,
        dividerLength: seg.dividerLength,
        width: seg.width,
      });
    }
  }

  // 3. Smooth non-intersecting recovery chute back to (0, yBottom, zEntry) heading +Z
  segmentSummary.push('recovery_chute');
  const lastAuthored = nodes[nodes.length - 1]!;
  const safeSideX =
    Math.abs(lastAuthored.x) < 16 || Math.sign(lastAuthored.x) !== hand
      ? hand * 24
      : hand * Math.min(46, Math.max(18, Math.abs(lastAuthored.x)));

  const returnWaypoints: ReadonlyArray<readonly [number, number, number]> = [
    [safeSideX, Math.min(lastAuthored.z - 6, zEntry + 10), Math.max(3.2, recipe.conveyorWidth + 0.4)],
    [safeSideX, zEntry + 1, Math.max(3.1, recipe.conveyorWidth + 0.3)],
    [safeSideX * 0.72, zEntry - 12, Math.max(3.0, recipe.conveyorWidth + 0.2)],
    [safeSideX * 0.3, zEntry - 15, Math.max(2.9, recipe.conveyorWidth + 0.1)],
    [0, zEntry - 11, recipe.conveyorWidth],
    [0, zEntry - 5.0, recipe.conveyorWidth],
    [0, zEntry - 0.5, recipe.conveyorWidth],
  ];

  for (let i = 0; i < returnWaypoints.length; i += 1) {
    const [wx, wz, wWidth] = returnWaypoints[i]!;
    const prev = nodes[nodes.length - 1]!;
    if (Math.hypot(wx - prev.x, wz - prev.z) < 2.2) {
      continue;
    }
    const isUTurnOrMouth = i >= 2;
    const railH = isUTurnOrMouth ? 1.28 : DEFAULT_RAIL + 0.12;
    pushNode({
      x: wx,
      z: wz,
      slopeWeight: 0.92,
      width: wWidth,
      bankAngleDeg: 0,
      guardrailLeftHeight: railH,
      guardrailRightHeight: railH,
      slopeZone: 'recovery_chute',
      hasKerb: false,
      isSplitPath: false,
    });
  }

  // Ensure exact arrival at (0, zEntry - 0.5) matching conveyor width
  const finalNode = nodes[nodes.length - 1]!;
  if (Math.hypot(finalNode.x, finalNode.z - (zEntry - 0.5)) > 0.5) {
    nodes.push({
      x: 0,
      z: zEntry - 0.5,
      slopeWeight: 0.75,
      width: recipe.conveyorWidth,
      bankAngleDeg: 0,
      guardrailLeftHeight: 1.28,
      guardrailRightHeight: 1.28,
      slopeZone: 'recovery_chute',
      hasKerb: false,
      isSplitPath: false,
    });
  }

  // 4. Compute monotonic downhill Y elevations proportional to segment slopeWeight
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
    position: [Number(nodes[0]!.x.toFixed(2)), Number(curY.toFixed(2)), Number(nodes[0]!.z.toFixed(2))],
    width: nodes[0]!.width,
    bankAngleDeg: nodes[0]!.bankAngleDeg,
    guardrailLeftHeight: nodes[0]!.guardrailLeftHeight,
    guardrailRightHeight: nodes[0]!.guardrailRightHeight,
    slopeZone: nodes[0]!.slopeZone,
    hasKerb: nodes[0]!.hasKerb,
    isSplitPath: nodes[0]!.isSplitPath,
  });

  // Compute clamped drops so no individual segment is flatter than -8.5 deg or steeper than -17.5 deg
  const rawDrops = segWeights.map((sw, idx) => {
    const hLen = segHorizLengths[idx]!;
    const ideal = totalWeightedHoriz > 0 ? (sw / totalWeightedHoriz) * totalDrop : 0;
    const minDrop = hLen * Math.tan((8.5 * Math.PI) / 180);
    const maxDrop = hLen * Math.tan((17.5 * Math.PI) / 180);
    return Math.max(minDrop, Math.min(maxDrop, ideal));
  });

  const sumClamped = rawDrops.reduce((s, d) => s + d, 0);
  const scaleDrop = sumClamped > 0 ? totalDrop / sumClamped : 1;

  for (let i = 1; i < nodes.length; i += 1) {
    curY -= rawDrops[i - 1]! * scaleDrop;
    const node = nodes[i]!;
    controlPoints.push({
      position: [Number(node.x.toFixed(2)), Number(curY.toFixed(2)), Number(node.z.toFixed(2))],
      width: Number(node.width.toFixed(2)),
      bankAngleDeg: Number(node.bankAngleDeg.toFixed(1)),
      guardrailLeftHeight: Number(node.guardrailLeftHeight.toFixed(2)),
      guardrailRightHeight: Number(node.guardrailRightHeight.toFixed(2)),
      slopeZone: node.slopeZone,
      hasKerb: node.hasKerb,
      ...(node.isSplitPath ? { isSplitPath: true } : {}),
    });
  }

  // Compute cumulative length for obstacle t mapping on split_path segments
  const cumLen = new Array<number>(controlPoints.length).fill(0);
  for (let i = 1; i < controlPoints.length; i += 1) {
    const a = controlPoints[i - 1]!.position;
    const b = controlPoints[i]!.position;
    cumLen[i] = cumLen[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const totalLen = Math.max(1, cumLen[cumLen.length - 1]!);

  splitSegmentMeta.forEach((meta, idx) => {
    const midLen = (cumLen[meta.startNodeIdx]! + cumLen[meta.endNodeIdx]!) * 0.5;
    const tCenter = Math.max(0.12, Math.min(0.84, midLen / totalLen));
    autoSplitObstacles.push({
      id: `${recipe.id}-split-${idx + 1}`,
      type: 'split_divider',
      t: Number(tCenter.toFixed(3)),
      lateralRatio: 0,
      length: meta.dividerLength,
    });
  });

  const obstacles: TrackObstacle[] = [
    ...autoSplitObstacles,
    ...recipe.obstacles.map((obs, idx) => ({
      id: `${recipe.id}-obs-${idx + 1}`,
      type: obs.type,
      t: obs.t,
      lateralRatio: obs.lateralRatio,
      ...(obs.count !== undefined ? { count: obs.count } : {}),
      ...(obs.radius !== undefined ? { radius: obs.radius } : {}),
      ...(obs.length !== undefined ? { length: obs.length } : {}),
      ...(obs.angularSpeed !== undefined ? { angularSpeed: obs.angularSpeed } : {}),
      ...(obs.boostAccel !== undefined ? { boostAccel: obs.boostAccel } : {}),
    })),
  ];

  // Camera mounts derived from real track geometry bounds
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

  const midSample1 = controlPoints[Math.floor(controlPoints.length * 0.35)]!.position;
  const midSample2 = controlPoints[Math.floor(controlPoints.length * 0.68)]!.position;
  const entryPoint: Vec3Tuple = [0, yBottom, zEntry];
  const exitPoint: Vec3Tuple = [0, Number(exitY.toFixed(2)), exitZ];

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
        Number((centerX + hand * 38).toFixed(2)),
        Number((yTop + 26).toFixed(2)),
        Number((centerZ + 38).toFixed(2)),
      ],
      lookAt: [Number(centerX.toFixed(2)), Number((yTop * 0.45).toFixed(2)), Number(centerZ.toFixed(2))],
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
      position: [hand * 14, Number(((yTop + yBottom) * 0.55).toFixed(2)), Number((zEntry * 0.55).toFixed(2))],
      lookAt: [0, Number(((yTop + yBottom) * 0.5).toFixed(2)), Number((zEntry * 0.5).toFixed(2))],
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
      width: recipe.conveyorWidth,
      sideWallHeight: 1.05,
      beltSpeed: Number(Math.min(8.4, Math.max(7.2, recipe.beltSpeed + 0.6)).toFixed(2)),
      cleatCount: recipe.cleatCount,
      cleatHeight: 0.24,
      cleatDepth: 0.16,
      inclineDeg: effectiveInclineDeg,
      funnelLength: 4.5,
      exitRampLength: 4.5,
    },
  };
}
