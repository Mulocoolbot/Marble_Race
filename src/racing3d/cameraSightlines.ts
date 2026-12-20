import * as THREE from 'three';
import { RACE_PACING_TUNING } from './physicsTuning';
import { samplePointAtT } from './trackSpline';
import type {
  CameraMountRole,
  SampledTrackData,
  SlopeZoneType,
  TrackBlueprint,
  TrackSamplePoint,
  Vec3Tuple,
} from './trackTypes';

export const SIGHTLINE_CORRIDOR_MIN_RADIUS_M = 3.5;
export const DEFAULT_SIGHTLINE_CORRIDOR_RADIUS_M = 3.8;
export const DEFAULT_MOUNT_CLEARANCE_RADIUS_M = 4.6;
export const MIN_CAMERA_ABOVE_WALL_LIP_M = 1.8;

export type SectorCameraArchetype =
  | 'CORNER_ENTRY_TELEPHOTO'
  | 'APEX_LOW_ANGLE'
  | 'CHICANE_SWEEPER'
  | 'MAIN_STRAIGHT_PAN'
  | 'ELEVATION_CREST'
  | 'HIGH_CRANE';

export interface CameraSightlineSegment {
  readonly id: string;
  readonly from: Vec3Tuple;
  readonly to: Vec3Tuple;
}

export interface SideOnFinishCamPose {
  readonly from: Vec3Tuple;
  readonly to: Vec3Tuple;
  readonly gatePosition: Vec3Tuple;
  readonly fov: number;
}

export interface QualifyingLaunchCamPose {
  readonly from: Vec3Tuple;
  readonly gateTarget: Vec3Tuple;
  readonly midTarget: Vec3Tuple;
  readonly exitTarget: Vec3Tuple;
}

export interface SectorCameraRig {
  readonly id: string;
  readonly sectorIndex: number;
  readonly archetype: SectorCameraArchetype;
  readonly role: CameraMountRole;
  readonly position: Vec3Tuple;
  readonly lookAt: Vec3Tuple;
  readonly entryTarget: Vec3Tuple;
  readonly midTarget: Vec3Tuple;
  readonly exitTarget: Vec3Tuple;
  readonly entryT: number;
  readonly midT: number;
  readonly exitT: number;
  readonly triggerT: readonly [number, number];
  readonly baseFov: number;
  readonly minTelephotoFov: number;
  readonly maxTelephotoFov: number;
  readonly preferredSideSign: 1 | -1;
  readonly isFallbackCrane?: boolean;
  readonly sightlineClear?: boolean;
  readonly occludedRays?: number;
}

export interface SightlineExclusionCorridor {
  readonly id: string;
  readonly origin: Vec3Tuple;
  readonly targets: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple];
  readonly radius: number;
  readonly mountClearanceRadius: number;
}

export interface SightlineOcclusionResult {
  readonly clear: boolean;
  readonly totalRays: number;
  readonly blockedRays: number;
  readonly firstBlockerName: string | null;
}

interface BakedMeshChunks {
  readonly worldVerts: Float32Array;
  readonly indices: Uint32Array | null;
  readonly triCount: number;
  readonly chunkBoxes: Float32Array;
  readonly chunkSize: number;
  readonly side: THREE.Side;
}

const BAKED_MESH_CHUNK_SIZE = 64;
const BAKED_MESH_MIN_TRIS = 128;

// Module-level reusable scratch objects so raycast verification stays zero-GC
const _raycaster = new THREE.Raycaster();
const _scratchOrigin = new THREE.Vector3();
const _scratchDir = new THREE.Vector3();
const _scratchInstMatrix = new THREE.Matrix4();
const _scratchInstBox = new THREE.Box3();
const _scratchInstanceMesh = new THREE.Mesh();
const _scratchHits: THREE.Intersection[] = [];
const _occluderWorldBoxCache = new WeakMap<THREE.Object3D, THREE.Box3>();
const _occluderInstanceBoxesCache = new WeakMap<THREE.InstancedMesh, Float32Array>();
const _bakedMeshChunksCache = new WeakMap<THREE.Mesh, BakedMeshChunks>();

function rayIntersectsAabbSlab(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  invDx: number,
  invDy: number,
  invDz: number,
  farDist: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): boolean {
  let tmin = 0;
  let tmax = farDist;
  if (dx === 0) {
    if (ox < minX || ox > maxX) return false;
  } else {
    let t1 = (minX - ox) * invDx;
    let t2 = (maxX - ox) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  if (dy === 0) {
    if (oy < minY || oy > maxY) return false;
  } else {
    let t1 = (minY - oy) * invDy;
    let t2 = (maxY - oy) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  if (dz === 0) {
    if (oz < minZ || oz > maxZ) return false;
  } else {
    let t1 = (minZ - oz) * invDz;
    let t2 = (maxZ - oz) * invDz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  return true;
}

function buildBakedMeshChunks(mesh: THREE.Mesh, side: THREE.Side): BakedMeshChunks | null {
  const posAttr = mesh.geometry.getAttribute('position');
  if (!posAttr || posAttr.count < 3) return null;

  const indexAttr = mesh.geometry.getIndex();
  const triCount = indexAttr
    ? Math.floor(indexAttr.count / 3)
    : Math.floor(posAttr.count / 3);
  if (triCount < BAKED_MESH_MIN_TRIS) return null;

  const m = mesh.matrixWorld.elements;
  const m0 = m[0]!;
  const m1 = m[1]!;
  const m2 = m[2]!;
  const m4 = m[4]!;
  const m5 = m[5]!;
  const m6 = m[6]!;
  const m8 = m[8]!;
  const m9 = m[9]!;
  const m10 = m[10]!;
  const m12 = m[12]!;
  const m13 = m[13]!;
  const m14 = m[14]!;

  const vertCount = posAttr.count;
  const worldVerts = new Float32Array(vertCount * 3);
  for (let i = 0; i < vertCount; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const vo = i * 3;
    worldVerts[vo] = m0 * x + m4 * y + m8 * z + m12;
    worldVerts[vo + 1] = m1 * x + m5 * y + m9 * z + m13;
    worldVerts[vo + 2] = m2 * x + m6 * y + m10 * z + m14;
  }

  let indices: Uint32Array | null = null;
  if (indexAttr) {
    indices = new Uint32Array(triCount * 3);
    for (let i = 0; i < triCount * 3; i += 1) {
      indices[i] = indexAttr.getX(i);
    }
  }

  const chunkCount = Math.ceil(triCount / BAKED_MESH_CHUNK_SIZE);
  const chunkBoxes = new Float32Array(chunkCount * 6);
  for (let c = 0; c < chunkCount; c += 1) {
    const startTri = c * BAKED_MESH_CHUNK_SIZE;
    const endTri = Math.min(triCount, startTri + BAKED_MESH_CHUNK_SIZE);
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let t = startTri; t < endTri; t += 1) {
      const base = t * 3;
      const ia = (indices ? indices[base]! : base) * 3;
      const ib = (indices ? indices[base + 1]! : base + 1) * 3;
      const ic = (indices ? indices[base + 2]! : base + 2) * 3;
      for (const vo of [ia, ib, ic]) {
        const vx = worldVerts[vo]!;
        const vy = worldVerts[vo + 1]!;
        const vz = worldVerts[vo + 2]!;
        if (vx < minX) minX = vx;
        if (vy < minY) minY = vy;
        if (vz < minZ) minZ = vz;
        if (vx > maxX) maxX = vx;
        if (vy > maxY) maxY = vy;
        if (vz > maxZ) maxZ = vz;
      }
    }
    const bo = c * 6;
    chunkBoxes[bo] = minX;
    chunkBoxes[bo + 1] = minY;
    chunkBoxes[bo + 2] = minZ;
    chunkBoxes[bo + 3] = maxX;
    chunkBoxes[bo + 4] = maxY;
    chunkBoxes[bo + 5] = maxZ;
  }

  return {
    worldVerts,
    indices,
    triCount,
    chunkBoxes,
    chunkSize: BAKED_MESH_CHUNK_SIZE,
    side,
  };
}

function rayHitsBakedMeshChunks(
  baked: BakedMeshChunks,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  invDx: number,
  invDy: number,
  invDz: number,
  nearDist: number,
  farDist: number,
): boolean {
  const { worldVerts, indices, triCount, chunkBoxes, chunkSize, side } = baked;
  const chunkCount = chunkBoxes.length / 6;
  const frontOnly = side === THREE.FrontSide;
  const backOnly = side === THREE.BackSide;

  for (let c = 0; c < chunkCount; c += 1) {
    const bo = c * 6;
    if (
      !rayIntersectsAabbSlab(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        invDx,
        invDy,
        invDz,
        farDist,
        chunkBoxes[bo]!,
        chunkBoxes[bo + 1]!,
        chunkBoxes[bo + 2]!,
        chunkBoxes[bo + 3]!,
        chunkBoxes[bo + 4]!,
        chunkBoxes[bo + 5]!,
      )
    ) {
      continue;
    }

    const startTri = c * chunkSize;
    const endTri = Math.min(triCount, startTri + chunkSize);
    for (let tri = startTri; tri < endTri; tri += 1) {
      const base = tri * 3;
      const ia = (indices ? indices[base]! : base) * 3;
      const ib = (indices ? indices[base + 1]! : base + 1) * 3;
      const ic = (indices ? indices[base + 2]! : base + 2) * 3;

      const ax = worldVerts[ia]!;
      const ay = worldVerts[ia + 1]!;
      const az = worldVerts[ia + 2]!;
      const e1x = worldVerts[ib]! - ax;
      const e1y = worldVerts[ib + 1]! - ay;
      const e1z = worldVerts[ib + 2]! - az;
      const e2x = worldVerts[ic]! - ax;
      const e2y = worldVerts[ic + 1]! - ay;
      const e2z = worldVerts[ic + 2]! - az;

      const px = dy * e2z - dz * e2y;
      const py = dz * e2x - dx * e2z;
      const pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;

      if (frontOnly) {
        if (det <= 1e-8) continue;
      } else if (backOnly) {
        if (det >= -1e-8) continue;
      } else if (det > -1e-8 && det < 1e-8) {
        continue;
      }

      const invDet = 1 / det;
      const tx = ox - ax;
      const ty = oy - ay;
      const tz = oz - az;
      const u = (tx * px + ty * py + tz * pz) * invDet;
      if (u < 0 || u > 1) continue;

      const qx = ty * e1z - tz * e1y;
      const qy = tz * e1x - tx * e1z;
      const qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * invDet;
      if (v < 0 || u + v > 1) continue;

      const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
      if (t >= nearDist && t <= farDist) {
        return true;
      }
    }
  }
  return false;
}

const EXCLUDED_OCCLUDER_NAMES = new Set<string>([
  'biome-birds',
  'marble-spectator-crowd',
]);

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes the world-space top lip Y coordinate of the track guardrail wall at a sample.
 */
export function computeTrackWallLipY(
  sample: TrackSamplePoint,
  sideSign?: 1 | -1,
): number {
  const halfW = sample.width * 0.5;
  const leftLipY =
    sample.position[1] + sample.right[1] * halfW + sample.up[1] * sample.guardrailLeftHeight;
  const rightLipY =
    sample.position[1] - sample.right[1] * halfW + sample.up[1] * sample.guardrailRightHeight;
  if (sideSign === 1) return leftLipY;
  if (sideSign === -1) return rightLipY;
  return Math.max(leftLipY, rightLipY);
}

/**
 * Returns the controlling wall-lip elevation around a camera position (max of the nearest
 * non-overhead track sample's wall lip and the highest wall lip inside the target sector).
 */
export function computeNearestWallLipY(
  camX: number,
  camZ: number,
  sampled: SampledTrackData,
  sectorTMin?: number,
  sectorTMax?: number,
  maxRefTrackY?: number,
): number {
  let maxSectorLipY = Number.NEGATIVE_INFINITY;
  let nearestDistSq = Number.POSITIVE_INFINITY;
  let nearestLipY = Number.NEGATIVE_INFINITY;

  const samples = sampled.samples;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i]!;
    const lipY = computeTrackWallLipY(s);
    if (
      sectorTMin !== undefined &&
      sectorTMax !== undefined &&
      s.t >= sectorTMin &&
      s.t <= sectorTMax &&
      lipY > maxSectorLipY
    ) {
      maxSectorLipY = lipY;
    }
    if (maxRefTrackY !== undefined && s.position[1] > maxRefTrackY + 4.0) {
      continue;
    }
    const dx = camX - s.position[0];
    const dz = camZ - s.position[2];
    const dSq = dx * dx + dz * dz;
    if (dSq < nearestDistSq) {
      nearestDistSq = dSq;
      nearestLipY = lipY;
    }
  }

  if (!Number.isFinite(nearestLipY)) {
    nearestLipY = sampled.startFinishGate.position[1] + 0.5;
  }
  return Number.isFinite(maxSectorLipY) ? Math.max(nearestLipY, maxSectorLipY) : nearestLipY;
}

function liftTrackTarget(sample: TrackSamplePoint, liftM = 0.42): Vec3Tuple {
  return [
    sample.position[0] + sample.up[0] * liftM,
    sample.position[1] + sample.up[1] * liftM,
    sample.position[2] + sample.up[2] * liftM,
  ];
}

function computeHorizontalTurnDeg(a: TrackSamplePoint, b: TrackSamplePoint): number {
  const ax = a.tangent[0];
  const az = a.tangent[2];
  const bx = b.tangent[0];
  const bz = b.tangent[2];
  const lenA = Math.hypot(ax, az);
  const lenB = Math.hypot(bx, bz);
  if (lenA < 1e-5 || lenB < 1e-5) return 0;
  const dot = clamp((ax * bx + az * bz) / (lenA * lenB), -1, 1);
  return (Math.acos(dot) * 180) / Math.PI;
}

function minClearanceToOtherTrackAndConveyor(
  cx: number,
  cz: number,
  midT: number,
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
): number {
  let minDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < sampled.samples.length; i += 3) {
    const s = sampled.samples[i]!;
    if (Math.abs(s.t - midT) < 0.08) continue;
    const d = Math.hypot(cx - s.position[0], cz - s.position[2]) - s.width * 0.5;
    if (d < minDist) minDist = d;
  }

  const convE = blueprint.conveyor.entryPoint;
  const convX = blueprint.conveyor.exitPoint;
  const c = closestPointOnSegmentXZ(cx, cz, convE, convX);
  const convD = c.distXZ - blueprint.conveyor.width * 0.5;
  if (convD < minDist) minDist = convD;
  return minDist;
}

function getArchetypeOptics(archetype: SectorCameraArchetype): {
  readonly baseFov: number;
  readonly minTelephotoFov: number;
  readonly maxTelephotoFov: number;
  readonly role: CameraMountRole;
  readonly lateralOffset: number;
  readonly tangentOffset: number;
  readonly heightOffset: number;
} {
  switch (archetype) {
    case 'CORNER_ENTRY_TELEPHOTO':
      return {
        baseFov: 34,
        minTelephotoFov: 24,
        maxTelephotoFov: 42,
        role: 'apex_trackside',
        lateralOffset: 8.2,
        tangentOffset: 6.5,
        heightOffset: 4.8,
      };
    case 'APEX_LOW_ANGLE':
      return {
        baseFov: 46,
        minTelephotoFov: 36,
        maxTelephotoFov: 54,
        role: 'apex_trackside',
        lateralOffset: 6.4,
        tangentOffset: 1.5,
        heightOffset: 2.5,
      };
    case 'CHICANE_SWEEPER':
      return {
        baseFov: 44,
        minTelephotoFov: 34,
        maxTelephotoFov: 52,
        role: 'apex_trackside',
        lateralOffset: 8.4,
        tangentOffset: 3.2,
        heightOffset: 5.2,
      };
    case 'MAIN_STRAIGHT_PAN':
      return {
        baseFov: 44,
        minTelephotoFov: 32,
        maxTelephotoFov: 52,
        role: 'apex_trackside',
        lateralOffset: 7.4,
        tangentOffset: 0.5,
        heightOffset: 3.6,
      };
    case 'ELEVATION_CREST':
      return {
        baseFov: 42,
        minTelephotoFov: 30,
        maxTelephotoFov: 50,
        role: 'apex_trackside',
        lateralOffset: 7.8,
        tangentOffset: 4.4,
        heightOffset: 4.6,
      };
    case 'HIGH_CRANE':
      return {
        baseFov: 44,
        minTelephotoFov: 34,
        maxTelephotoFov: 52,
        role: 'tv_overview',
        lateralOffset: 6.0,
        tangentOffset: -4.5,
        heightOffset: 14.0,
      };
  }
}

function classifySectorArchetype(
  sectorIndex: number,
  tStart: number,
  tEnd: number,
  entry: TrackSamplePoint,
  mid: TrackSamplePoint,
  exit: TrackSamplePoint,
  sampled: SampledTrackData,
  prevArchetype: SectorCameraArchetype | null,
): SectorCameraArchetype {
  if (sectorIndex === 0) {
    return 'MAIN_STRAIGHT_PAN';
  }

  let hasChicaneOrSplit = false;
  let hasHairpin = false;
  let hasSteep = false;
  for (let i = 0; i < sampled.samples.length; i += 2) {
    const s = sampled.samples[i]!;
    if (s.t < tStart || s.t > tEnd) continue;
    if (s.slopeZone === 's_chicane' || s.slopeZone === 'split_path') hasChicaneOrSplit = true;
    if (s.slopeZone === 'hairpin') hasHairpin = true;
    if (s.slopeZone === 'steep_straight' || s.slopeZone === 'recovery_chute') hasSteep = true;
  }

  const turnDeg = computeHorizontalTurnDeg(entry, exit);
  const drop = entry.position[1] - exit.position[1];
  const horizSpan = Math.max(
    1,
    Math.hypot(exit.position[0] - entry.position[0], exit.position[2] - entry.position[2]),
  );
  const slopeRatio = drop / horizSpan;

  if (hasChicaneOrSplit && prevArchetype !== 'CHICANE_SWEEPER') {
    return 'CHICANE_SWEEPER';
  }
  if (hasHairpin || turnDeg >= 34) {
    return prevArchetype === 'APEX_LOW_ANGLE' ? 'CORNER_ENTRY_TELEPHOTO' : 'APEX_LOW_ANGLE';
  }
  if ((hasSteep || slopeRatio > 0.2) && prevArchetype !== 'ELEVATION_CREST') {
    return 'ELEVATION_CREST';
  }
  if (mid.slopeZone === 'banked_sweeper' && prevArchetype !== 'CHICANE_SWEEPER') {
    return 'CHICANE_SWEEPER';
  }

  const cycle: readonly SectorCameraArchetype[] = [
    'CORNER_ENTRY_TELEPHOTO',
    'APEX_LOW_ANGLE',
    'ELEVATION_CREST',
    'CHICANE_SWEEPER',
    'MAIN_STRAIGHT_PAN',
  ];
  let pick = cycle[sectorIndex % cycle.length]!;
  if (pick === prevArchetype) {
    pick = cycle[(sectorIndex + 1) % cycle.length]!;
  }
  return pick;
}

/**
 * Generates 6-10 permanent F1/MotoGP broadcast sector camera rigs distributed around the circuit.
 */
export function buildSectorCameraRigs(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
): readonly SectorCameraRig[] {
  const sectorCount = Math.max(6, Math.min(10, Math.round(sampled.totalLength / 26)));
  const endSpanT = Math.min(0.94, RACE_PACING_TUNING.downhillFinishGateT - 0.02);
  const stepT = endSpanT / sectorCount;
  const rigs: SectorCameraRig[] = [];
  let prevArchetype: SectorCameraArchetype | null = null;

  for (let i = 0; i < sectorCount; i += 1) {
    const tStart = Number((i * stepT).toFixed(4));
    const tEnd = Number(((i + 1) * stepT).toFixed(4));
    const span = tEnd - tStart;
    const entryT = clamp(tStart + span * 0.15, 0.01, 0.94);
    const midT = clamp(tStart + span * 0.5, 0.01, 0.94);
    const exitT = clamp(tStart + span * 0.85, 0.01, 0.94);

    const entrySample = samplePointAtT(sampled, entryT);
    const midSample = samplePointAtT(sampled, midT);
    const exitSample = samplePointAtT(sampled, exitT);

    const archetype = classifySectorArchetype(
      i,
      tStart,
      tEnd,
      entrySample,
      midSample,
      exitSample,
      sampled,
      prevArchetype,
    );
    prevArchetype = archetype;

    const optics = getArchetypeOptics(archetype);
    const latDist = midSample.width * 0.5 + optics.lateralOffset;

    const peakSectorY = Math.max(
      entrySample.position[1],
      midSample.position[1],
      exitSample.position[1],
    );

    const buildPos = (sideSign: 1 | -1): Vec3Tuple => {
      const baseX =
        midSample.position[0] +
        midSample.right[0] * sideSign * latDist +
        midSample.tangent[0] * optics.tangentOffset;
      const baseZ =
        midSample.position[2] +
        midSample.right[2] * sideSign * latDist +
        midSample.tangent[2] * optics.tangentOffset;
      const minRequiredCamY =
        computeNearestWallLipY(baseX, baseZ, sampled, entryT, exitT, peakSectorY) +
        MIN_CAMERA_ABOVE_WALL_LIP_M +
        0.05;
      const camY = Math.max(
        midSample.position[1] + optics.heightOffset,
        entrySample.position[1] + 1.85,
        minRequiredCamY,
      );
      return [
        Number(baseX.toFixed(3)),
        Number(camY.toFixed(3)),
        Number(baseZ.toFixed(3)),
      ];
    };

    const posPlus = buildPos(1);
    const posMinus = buildPos(-1);
    const clearPlus = minClearanceToOtherTrackAndConveyor(
      posPlus[0],
      posPlus[2],
      midT,
      blueprint,
      sampled,
    );
    const clearMinus = minClearanceToOtherTrackAndConveyor(
      posMinus[0],
      posMinus[2],
      midT,
      blueprint,
      sampled,
    );

    const preferredSideSign: 1 | -1 = clearPlus >= clearMinus ? 1 : -1;
    const chosenPos = preferredSideSign === 1 ? posPlus : posMinus;

    const entryTarget = liftTrackTarget(entrySample);
    const midTarget = liftTrackTarget(midSample);
    const exitTarget = liftTrackTarget(exitSample);

    rigs.push({
      id: `${blueprint.id}-sector-${i + 1}`,
      sectorIndex: i,
      archetype,
      role: optics.role,
      position: chosenPos,
      lookAt: midTarget,
      entryTarget,
      midTarget,
      exitTarget,
      entryT,
      midT,
      exitT,
      triggerT: [tStart, tEnd],
      baseFov: optics.baseFov,
      minTelephotoFov: optics.minTelephotoFov,
      maxTelephotoFov: optics.maxTelephotoFov,
      preferredSideSign,
      isFallbackCrane: false,
      sightlineClear: true,
      occludedRays: 0,
    });
  }

  return rigs;
}

/**
 * Computes a strictly perpendicular side-on camera pose (`tangent` offset = 0)
 * at the downhill finish line so P1/P2 photo-finish gaps are undistorted.
 */
export function computeSideOnFinishCamPose(sampled: SampledTrackData): SideOnFinishCamPose {
  const finishGateSample = samplePointAtT(sampled, RACE_PACING_TUNING.downhillFinishGateT);
  const sideDist = finishGateSample.width * 0.5 + 5.2;
  const wallLipY = computeTrackWallLipY(finishGateSample, 1);
  const baseSideY = finishGateSample.position[1] + finishGateSample.right[1] * sideDist;
  const upClearance = Math.max(
    2.35,
    (wallLipY + MIN_CAMERA_ABOVE_WALL_LIP_M + 0.05 - baseSideY) /
      Math.max(0.5, finishGateSample.up[1]),
  );
  const from: Vec3Tuple = [
    finishGateSample.position[0] +
      finishGateSample.right[0] * sideDist +
      finishGateSample.up[0] * upClearance,
    finishGateSample.position[1] +
      finishGateSample.right[1] * sideDist +
      finishGateSample.up[1] * upClearance,
    finishGateSample.position[2] +
      finishGateSample.right[2] * sideDist +
      finishGateSample.up[2] * upClearance,
  ];
  const to: Vec3Tuple = [
    finishGateSample.position[0] + finishGateSample.up[0] * 0.38,
    finishGateSample.position[1] + finishGateSample.up[1] * 0.38,
    finishGateSample.position[2] + finishGateSample.up[2] * 0.38,
  ];
  return {
    from,
    to,
    gatePosition: finishGateSample.position,
    fov: 40,
  };
}

/**
 * Computes the Qualifying Launch Cam PiP follow origin & 3-point opening straight sightlines
 * so trees/grandstands/terrain never block the launch camera.
 */
export function computeQualifyingLaunchCamPose(
  sampled: SampledTrackData,
): QualifyingLaunchCamPose {
  const sf = sampled.startFinishGate;
  const sfSample = samplePointAtT(sampled, sf.t);
  // Offset laterally outside the Start/Finish gantry banner & light pods so sightlines stay 100% unobstructed
  const sideOffset = sfSample.width * 0.5 + 2.8;
  const camX =
    sfSample.position[0] -
    sfSample.tangent[0] * 4.5 +
    sfSample.right[0] * sideOffset;
  const camZ =
    sfSample.position[2] -
    sfSample.tangent[2] * 4.5 +
    sfSample.right[2] * sideOffset;
  const minWallClearY =
    computeTrackWallLipY(sfSample) + MIN_CAMERA_ABOVE_WALL_LIP_M + 0.05;
  const camY = Math.max(
    sfSample.position[1] + 3.4 - sfSample.tangent[1] * 1.2,
    minWallClearY,
  );
  const midLaunchSample = samplePointAtT(sampled, Math.min(0.08, sf.t + 0.04));
  const exitLaunchSample = samplePointAtT(sampled, Math.min(0.12, sf.t + 0.08));
  return {
    from: [Number(camX.toFixed(3)), Number(camY.toFixed(3)), Number(camZ.toFixed(3))],
    gateTarget: liftTrackTarget(sfSample),
    midTarget: liftTrackTarget(midLaunchSample),
    exitTarget: liftTrackTarget(exitLaunchSample),
  };
}

/**
 * Layer 1 — Builds Sightline Exclusion Corridors (`radius >= 3.5m`) from every sector
 * camera rig (covering entry, mid, and exit target rays), authored mounts, FINISH_CAM (VAR),
 * and LAUNCH_CAM (Qualifying PiP).
 */
export function collectSightlineExclusionCorridors(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
  rigs?: readonly SectorCameraRig[],
  radius = DEFAULT_SIGHTLINE_CORRIDOR_RADIUS_M,
): readonly SightlineExclusionCorridor[] {
  const safeRadius = Math.max(SIGHTLINE_CORRIDOR_MIN_RADIUS_M, radius);
  const resolvedRigs = rigs ?? buildSectorCameraRigs(blueprint, sampled);
  const corridors: SightlineExclusionCorridor[] = [];

  for (const rig of resolvedRigs) {
    corridors.push({
      id: rig.id,
      origin: rig.position,
      targets: [rig.entryTarget, rig.midTarget, rig.exitTarget],
      radius: safeRadius,
      mountClearanceRadius: Math.max(DEFAULT_MOUNT_CLEARANCE_RADIUS_M, safeRadius + 0.8),
    });
  }

  for (const cam of blueprint.cameras) {
    corridors.push({
      id: cam.id,
      origin: cam.position,
      targets: [cam.lookAt, cam.lookAt, cam.lookAt],
      radius: safeRadius,
      mountClearanceRadius: Math.max(DEFAULT_MOUNT_CLEARANCE_RADIUS_M, safeRadius + 0.8),
    });
  }

  const finishPose = computeSideOnFinishCamPose(sampled);
  const finishApproach = liftTrackTarget(
    samplePointAtT(sampled, Math.max(0.86, RACE_PACING_TUNING.downhillFinishGateT - 0.035)),
  );
  const finishRunout = liftTrackTarget(
    samplePointAtT(sampled, Math.min(0.99, RACE_PACING_TUNING.downhillFinishGateT + 0.025)),
  );
  corridors.push({
    id: `${blueprint.id}-downhill-finish-cam`,
    origin: finishPose.from,
    targets: [finishApproach, finishPose.to, finishRunout],
    radius: safeRadius,
    mountClearanceRadius: Math.max(DEFAULT_MOUNT_CLEARANCE_RADIUS_M, safeRadius + 0.8),
  });

  const launchPose = computeQualifyingLaunchCamPose(sampled);
  corridors.push({
    id: `${blueprint.id}-qualifying-launch-cam`,
    origin: launchPose.from,
    targets: [launchPose.gateTarget, launchPose.midTarget, launchPose.exitTarget],
    radius: safeRadius,
    mountClearanceRadius: Math.max(DEFAULT_MOUNT_CLEARANCE_RADIUS_M, safeRadius + 0.8),
  });

  return corridors;
}

/**
 * Collects all broadcast camera sightlines (sector camera rigs, authored mounts,
 * auto apex mounts, and side-on downhill finish cam).
 */
export function collectCameraSightlineSegments(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
  rigs?: readonly SectorCameraRig[],
): readonly CameraSightlineSegment[] {
  const segments: CameraSightlineSegment[] = blueprint.cameras.map((cam) => ({
    id: cam.id,
    from: cam.position,
    to: cam.lookAt,
  }));

  const resolvedRigs = rigs ?? buildSectorCameraRigs(blueprint, sampled);
  for (const rig of resolvedRigs) {
    segments.push(
      { id: `${rig.id}:entry`, from: rig.position, to: rig.entryTarget },
      { id: `${rig.id}:mid`, from: rig.position, to: rig.midTarget },
      { id: `${rig.id}:exit`, from: rig.position, to: rig.exitTarget },
    );
  }

  const zonesToCover: readonly SlopeZoneType[] = ['hairpin', 's_chicane', 'split_path'];
  for (const zone of zonesToCover) {
    const matching = sampled.samples.filter((s) => s.slopeZone === zone);
    if (matching.length === 0) continue;
    const mid = matching[Math.floor(matching.length * 0.5)]!;
    const alreadyCovered = blueprint.cameras.some(
      (m) => m.triggerT && mid.t >= m.triggerT[0] && mid.t <= m.triggerT[1],
    );
    if (alreadyCovered) continue;

    const sideOffset = zone === 'hairpin' ? 8.5 : 7.5;
    segments.push({
      id: `${blueprint.id}-auto-${zone}`,
      from: [
        mid.position[0] + mid.right[0] * sideOffset,
        mid.position[1] + 4.8,
        mid.position[2] + mid.right[2] * sideOffset,
      ],
      to: mid.position,
    });
  }

  const finishPose = computeSideOnFinishCamPose(sampled);
  const finishApproach = liftTrackTarget(
    samplePointAtT(sampled, Math.max(0.86, RACE_PACING_TUNING.downhillFinishGateT - 0.035)),
  );
  const finishRunout = liftTrackTarget(
    samplePointAtT(sampled, Math.min(0.99, RACE_PACING_TUNING.downhillFinishGateT + 0.025)),
  );
  segments.push(
    { id: `${blueprint.id}-downhill-finish-cam:approach`, from: finishPose.from, to: finishApproach },
    { id: `${blueprint.id}-downhill-finish-cam`, from: finishPose.from, to: finishPose.to },
    { id: `${blueprint.id}-downhill-finish-cam:runout`, from: finishPose.from, to: finishRunout },
  );

  const launchPose = computeQualifyingLaunchCamPose(sampled);
  segments.push(
    { id: `${blueprint.id}-qualifying-launch-cam:gate`, from: launchPose.from, to: launchPose.gateTarget },
    { id: `${blueprint.id}-qualifying-launch-cam:mid`, from: launchPose.from, to: launchPose.midTarget },
    { id: `${blueprint.id}-qualifying-launch-cam:exit`, from: launchPose.from, to: launchPose.exitTarget },
  );

  return segments;
}

/**
 * Returns the closest point in 3D on segment A->B projected from XZ query (px, pz).
 */
export function closestPointOnSegmentXZ(
  px: number,
  pz: number,
  a: Vec3Tuple,
  b: Vec3Tuple,
): { readonly x: number; readonly y: number; readonly z: number; readonly distXZ: number } {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const lenSq = dx * dx + dz * dz;
  const t =
    lenSq > 1e-6
      ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[2]) * dz) / lenSq))
      : 0;
  const x = a[0] + dx * t;
  const y = a[1] + (b[1] - a[1]) * t;
  const z = a[2] + dz * t;
  return { x, y, z, distXZ: Math.hypot(px - x, pz - z) };
}

/**
 * Layer 1 guard for scattered trees, rocks, lamps, banners, and landmarks.
 */
export function isPointInsideSightlineCorridor(
  x: number,
  z: number,
  baseY: number,
  propHeight: number,
  propRadius: number,
  corridors: readonly SightlineExclusionCorridor[],
): boolean {
  const propTopY = baseY + propHeight;
  for (let i = 0; i < corridors.length; i += 1) {
    const c = corridors[i]!;
    if (Math.hypot(x - c.origin[0], z - c.origin[2]) < c.mountClearanceRadius + propRadius) {
      return true;
    }
    const targets = c.targets;
    for (let tIdx = 0; tIdx < targets.length; tIdx += 1) {
      const target = targets[tIdx]!;
      const closest = closestPointOnSegmentXZ(x, z, c.origin, target);
      if (closest.distXZ < c.radius + propRadius && propTopY >= closest.y - 1.4) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Layer 1 guard for rotated architectural AABBs (grandstands, pit garages, timing tower).
 */
export function isBoxInsideSightlineCorridor(
  box: THREE.Box3,
  topY: number,
  corridors: readonly SightlineExclusionCorridor[],
): boolean {
  for (let i = 0; i < corridors.length; i += 1) {
    const c = corridors[i]!;
    const pad = Math.max(0.8, c.radius * 0.45);
    const targets = c.targets;
    for (let tIdx = 0; tIdx < targets.length; tIdx += 1) {
      const target = targets[tIdx]!;
      for (let k = 0; k <= 8; k += 1) {
        const t = k / 8;
        const sx = c.origin[0] + (target[0] - c.origin[0]) * t;
        const sy = c.origin[1] + (target[1] - c.origin[1]) * t;
        const sz = c.origin[2] + (target[2] - c.origin[2]) * t;
        if (
          sx >= box.min.x - pad &&
          sx <= box.max.x + pad &&
          sz >= box.min.z - pad &&
          sz <= box.max.z + pad &&
          topY >= sy - 1.0
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Collects all opaque scene meshes/instanced meshes that can occlude camera sightlines
 * and pre-computes world bounding boxes & bounding spheres once at init for fast raycasts.
 */
export function collectOccluderMeshes(roots: readonly THREE.Object3D[]): THREE.Object3D[] {
  const occluders: THREE.Object3D[] = [];
  for (let r = 0; r < roots.length; r += 1) {
    const root = roots[r];
    if (!root) continue;
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      if (!obj.visible) return;
      if (EXCLUDED_OCCLUDER_NAMES.has(obj.name)) return;
      if (obj instanceof THREE.InstancedMesh) {
        if (obj.count > 0) {
          if (!obj.geometry.boundingBox) {
            obj.geometry.computeBoundingBox();
          }
          if (!obj.geometry.boundingSphere) {
            obj.geometry.computeBoundingSphere();
          }
          obj.computeBoundingBox();
          obj.computeBoundingSphere();

          const geomBox = obj.geometry.boundingBox;
          if (geomBox) {
            const instBoxes = new Float32Array(obj.count * 6);
            const overallBox = new THREE.Box3();
            for (let i = 0; i < obj.count; i += 1) {
              obj.getMatrixAt(i, _scratchInstMatrix);
              _scratchInstBox
                .copy(geomBox)
                .applyMatrix4(_scratchInstMatrix)
                .applyMatrix4(obj.matrixWorld);
              const off = i * 6;
              instBoxes[off] = _scratchInstBox.min.x;
              instBoxes[off + 1] = _scratchInstBox.min.y;
              instBoxes[off + 2] = _scratchInstBox.min.z;
              instBoxes[off + 3] = _scratchInstBox.max.x;
              instBoxes[off + 4] = _scratchInstBox.max.y;
              instBoxes[off + 5] = _scratchInstBox.max.z;
              overallBox.union(_scratchInstBox);
            }
            _occluderInstanceBoxesCache.set(obj, instBoxes);
            if (!overallBox.isEmpty()) {
              _occluderWorldBoxCache.set(obj, overallBox);
            }
          } else if (obj.boundingBox) {
            _occluderWorldBoxCache.set(
              obj,
              new THREE.Box3().copy(obj.boundingBox).applyMatrix4(obj.matrixWorld),
            );
          }
          occluders.push(obj);
        }
        return;
      }
      if (obj instanceof THREE.Mesh) {
        const mat = obj.material;
        if (mat && !Array.isArray(mat) && mat.transparent && mat.depthWrite === false) {
          return;
        }
        if (!obj.geometry.boundingBox) {
          obj.geometry.computeBoundingBox();
        }
        if (!obj.geometry.boundingSphere) {
          obj.geometry.computeBoundingSphere();
        }
        if (obj.geometry.boundingBox) {
          const worldBox = new THREE.Box3().copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
          _occluderWorldBoxCache.set(obj, worldBox);
        }
        if (mat && !Array.isArray(mat)) {
          const baked = buildBakedMeshChunks(obj, mat.side);
          if (baked) {
            _bakedMeshChunksCache.set(obj, baked);
          }
        }
        occluders.push(obj);
      }
    });
  }
  return occluders;
}

/**
 * Builds 5 sample target points along a sector rig's entry -> mid -> exit track segment.
 */
export function buildRigSampleTargets(
  rig: SectorCameraRig,
  sampled?: SampledTrackData,
): readonly Vec3Tuple[] {
  if (sampled) {
    const t25 = rig.entryT + (rig.midT - rig.entryT) * 0.5;
    const t75 = rig.midT + (rig.exitT - rig.midT) * 0.5;
    return [
      rig.entryTarget,
      liftTrackTarget(samplePointAtT(sampled, t25)),
      rig.midTarget,
      liftTrackTarget(samplePointAtT(sampled, t75)),
      rig.exitTarget,
    ];
  }

  const lerpPt = (a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  return [
    rig.entryTarget,
    lerpPt(rig.entryTarget, rig.midTarget, 0.5),
    rig.midTarget,
    lerpPt(rig.midTarget, rig.exitTarget, 0.5),
    rig.exitTarget,
  ];
}

/**
 * Layer 2 — Shoots 3-5 multi-ray 3D checks via THREE.Raycaster from `cameraPos`
 * to `sampleTargets` against pre-baked occluders using cached world-AABB broadphase
 * culling and immediate early-out per ray (zero matrixWorld updates, zero GC).
 */
export function checkRigSightlineOcclusion(
  cameraPos: Vec3Tuple,
  sampleTargets: readonly Vec3Tuple[],
  occluders: readonly THREE.Object3D[],
  targetStopMarginM = 1.35,
): SightlineOcclusionResult {
  if (occluders.length === 0 || sampleTargets.length === 0) {
    return {
      clear: true,
      totalRays: sampleTargets.length,
      blockedRays: 0,
      firstBlockerName: null,
    };
  }

  const ox = cameraPos[0];
  const oy = cameraPos[1];
  const oz = cameraPos[2];
  _scratchOrigin.set(ox, oy, oz);
  let blockedRays = 0;
  let firstBlockerName: string | null = null;

  for (let i = 0; i < sampleTargets.length; i += 1) {
    const tgt = sampleTargets[i]!;
    const rawDx = tgt[0] - ox;
    const rawDy = tgt[1] - oy;
    const rawDz = tgt[2] - oz;
    const dist = Math.hypot(rawDx, rawDy, rawDz);
    if (dist < 0.3) continue;
    const invDist = 1 / dist;
    const dx = rawDx * invDist;
    const dy = rawDy * invDist;
    const dz = rawDz * invDist;
    const invDx = dx !== 0 ? 1 / dx : Infinity;
    const invDy = dy !== 0 ? 1 / dy : Infinity;
    const invDz = dz !== 0 ? 1 / dz : Infinity;
    _scratchDir.set(dx, dy, dz);

    const farDist = Math.max(0.25, dist - targetStopMarginM);
    _raycaster.set(_scratchOrigin, _scratchDir);
    _raycaster.near = 0.2;
    _raycaster.far = farDist;

    for (let j = 0; j < occluders.length; j += 1) {
      const obj = occluders[j]!;
      const worldBox = _occluderWorldBoxCache.get(obj);
      if (
        worldBox &&
        !rayIntersectsAabbSlab(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          invDx,
          invDy,
          invDz,
          farDist,
          worldBox.min.x,
          worldBox.min.y,
          worldBox.min.z,
          worldBox.max.x,
          worldBox.max.y,
          worldBox.max.z,
        )
      ) {
        continue;
      }

      if (obj instanceof THREE.InstancedMesh) {
        const instBoxes = _occluderInstanceBoxesCache.get(obj);
        if (instBoxes) {
          const count = Math.min(obj.count, instBoxes.length / 6);
          let instHit = false;
          for (let idx = 0; idx < count; idx += 1) {
            const off = idx * 6;
            if (
              !rayIntersectsAabbSlab(
                ox,
                oy,
                oz,
                dx,
                dy,
                dz,
                invDx,
                invDy,
                invDz,
                farDist,
                instBoxes[off]!,
                instBoxes[off + 1]!,
                instBoxes[off + 2]!,
                instBoxes[off + 3]!,
                instBoxes[off + 4]!,
                instBoxes[off + 5]!,
              )
            ) {
              continue;
            }

            obj.getMatrixAt(idx, _scratchInstMatrix);
            _scratchInstanceMesh.geometry = obj.geometry;
            _scratchInstanceMesh.material = obj.material;
            _scratchInstanceMesh.matrixWorld.multiplyMatrices(
              obj.matrixWorld,
              _scratchInstMatrix,
            );
            _scratchHits.length = 0;
            _scratchInstanceMesh.raycast(_raycaster, _scratchHits);
            for (let h = 0; h < _scratchHits.length; h += 1) {
              const hitDist = _scratchHits[h]!.distance;
              if (hitDist >= _raycaster.near && hitDist <= _raycaster.far) {
                instHit = true;
                break;
              }
            }
            if (instHit) break;
          }
          if (instHit) {
            blockedRays += 1;
            if (firstBlockerName === null) {
              firstBlockerName = obj.name || 'unnamed-mesh';
            }
            break;
          }
          continue;
        }
      }

      if (obj instanceof THREE.Mesh) {
        const baked = _bakedMeshChunksCache.get(obj);
        if (baked) {
          if (
            rayHitsBakedMeshChunks(
              baked,
              ox,
              oy,
              oz,
              dx,
              dy,
              dz,
              invDx,
              invDy,
              invDz,
              _raycaster.near,
              farDist,
            )
          ) {
            blockedRays += 1;
            if (firstBlockerName === null) {
              firstBlockerName = obj.name || 'unnamed-mesh';
            }
            break;
          }
          continue;
        }
      }

      _scratchHits.length = 0;
      obj.raycast(_raycaster, _scratchHits);
      let rayHit = false;
      for (let h = 0; h < _scratchHits.length; h += 1) {
        const hitDist = _scratchHits[h]!.distance;
        if (hitDist >= _raycaster.near && hitDist <= _raycaster.far) {
          rayHit = true;
          break;
        }
      }
      if (rayHit) {
        blockedRays += 1;
        if (firstBlockerName === null) {
          firstBlockerName = obj.name || 'unnamed-mesh';
        }
        break;
      }
    }
  }

  return {
    clear: blockedRays === 0,
    totalRays: sampleTargets.length,
    blockedRays,
    firstBlockerName,
  };
}

/**
 * Layer 2 — Verifies a sector rig against scene occluders and auto-repositions through:
 * 1) Opposite track side (inner <-> outer), 2) Tangent shift (+-4m), 3) Elevation lift (+2.5m / +5.0m),
 * and falls back to an overhead `HIGH_CRANE` camera if all ground candidates are obstructed.
 */
export function resolveClearCameraRig(
  rig: SectorCameraRig,
  sampled: SampledTrackData,
  occluders: readonly THREE.Object3D[],
): SectorCameraRig {
  const sampleTargets = buildRigSampleTargets(rig, sampled);
  const initialCheck = checkRigSightlineOcclusion(rig.position, sampleTargets, occluders);
  if (initialCheck.clear) {
    return {
      ...rig,
      sightlineClear: true,
      occludedRays: 0,
    };
  }

  const midSample = samplePointAtT(sampled, rig.midT);
  const peakSectorY = Math.max(rig.entryTarget[1], rig.midTarget[1], rig.exitTarget[1]);
  const optics = getArchetypeOptics(rig.archetype);
  const latDist = midSample.width * 0.5 + optics.lateralOffset;
  const sideOrder: readonly (1 | -1)[] = [
    rig.preferredSideSign,
    (rig.preferredSideSign === 1 ? -1 : 1) as 1 | -1,
  ];

  const makeCandidate = (
    sideSign: 1 | -1,
    tanDelta: number,
    elevDelta: number,
  ): Vec3Tuple => {
    const cx =
      midSample.position[0] +
      midSample.right[0] * sideSign * latDist +
      midSample.tangent[0] * (optics.tangentOffset + tanDelta);
    const cz =
      midSample.position[2] +
      midSample.right[2] * sideSign * latDist +
      midSample.tangent[2] * (optics.tangentOffset + tanDelta);
    const minRequiredY =
      computeNearestWallLipY(cx, cz, sampled, rig.entryT, rig.exitT, peakSectorY) +
      MIN_CAMERA_ABOVE_WALL_LIP_M +
      0.05;
    const cy = Math.max(rig.position[1] + elevDelta, minRequiredY);
    return [Number(cx.toFixed(3)), Number(cy.toFixed(3)), Number(cz.toFixed(3))];
  };

  const candidatePositions: Array<{ readonly pos: Vec3Tuple; readonly side: 1 | -1 }> = [
    // 1. Flip side of track (inner <-> outer)
    { pos: makeCandidate(sideOrder[1]!, 0, 0), side: sideOrder[1]! },
    // 2. Shift parallel to tangent (+-4m) on original then opposite side
    { pos: makeCandidate(sideOrder[0]!, 4.0, 0), side: sideOrder[0]! },
    { pos: makeCandidate(sideOrder[0]!, -4.0, 0), side: sideOrder[0]! },
    { pos: makeCandidate(sideOrder[1]!, 4.0, 0), side: sideOrder[1]! },
    { pos: makeCandidate(sideOrder[1]!, -4.0, 0), side: sideOrder[1]! },
    // 3. Raise elevation (+2.5m, +5.0m) across sides & tangent shifts
    { pos: makeCandidate(sideOrder[0]!, 0, 2.5), side: sideOrder[0]! },
    { pos: makeCandidate(sideOrder[1]!, 0, 2.5), side: sideOrder[1]! },
    { pos: makeCandidate(sideOrder[0]!, 0, 5.0), side: sideOrder[0]! },
    { pos: makeCandidate(sideOrder[1]!, 0, 5.0), side: sideOrder[1]! },
    { pos: makeCandidate(sideOrder[0]!, 4.0, 2.5), side: sideOrder[0]! },
    { pos: makeCandidate(sideOrder[0]!, -4.0, 2.5), side: sideOrder[0]! },
    { pos: makeCandidate(sideOrder[1]!, 4.0, 5.0), side: sideOrder[1]! },
    { pos: makeCandidate(sideOrder[1]!, -4.0, 5.0), side: sideOrder[1]! },
  ];

  for (const cand of candidatePositions) {
    const check = checkRigSightlineOcclusion(cand.pos, sampleTargets, occluders);
    if (check.clear) {
      return {
        ...rig,
        position: cand.pos,
        preferredSideSign: cand.side,
        sightlineClear: true,
        occludedRays: 0,
      };
    }
  }

  // Fallback: HIGH_CRANE overhead rig above the sector
  const peakTargetY = Math.max(rig.entryTarget[1], rig.midTarget[1], rig.exitTarget[1]);
  const craneOffsets: readonly number[] = [12.0, 18.0, 26.0];
  let chosenCranePos: Vec3Tuple = [
    Number((midSample.position[0] + midSample.right[0] * sideOrder[0]! * 5.0 - midSample.tangent[0] * 4.5).toFixed(3)),
    Number((peakTargetY + 26.0).toFixed(3)),
    Number((midSample.position[2] + midSample.right[2] * sideOrder[0]! * 5.0 - midSample.tangent[2] * 4.5).toFixed(3)),
  ];
  let finalCheck: SightlineOcclusionResult = initialCheck;

  for (const h of craneOffsets) {
    for (const side of sideOrder) {
      const cranePos: Vec3Tuple = [
        Number((midSample.position[0] + midSample.right[0] * side * 5.0 - midSample.tangent[0] * 4.5).toFixed(3)),
        Number((peakTargetY + h).toFixed(3)),
        Number((midSample.position[2] + midSample.right[2] * side * 5.0 - midSample.tangent[2] * 4.5).toFixed(3)),
      ];
      const check = checkRigSightlineOcclusion(cranePos, sampleTargets, occluders);
      chosenCranePos = cranePos;
      finalCheck = check;
      if (check.clear) {
        return {
          ...rig,
          archetype: 'HIGH_CRANE',
          role: 'tv_overview',
          position: cranePos,
          preferredSideSign: side,
          baseFov: 44,
          minTelephotoFov: 34,
          maxTelephotoFov: 52,
          isFallbackCrane: true,
          sightlineClear: true,
          occludedRays: 0,
        };
      }
    }
  }

  return {
    ...rig,
    archetype: 'HIGH_CRANE',
    role: 'tv_overview',
    position: chosenCranePos,
    baseFov: 44,
    minTelephotoFov: 34,
    maxTelephotoFov: 52,
    isFallbackCrane: true,
    sightlineClear: finalCheck.clear,
    occludedRays: finalCheck.blockedRays,
  };
}

/**
 * Pre-bakes all sector camera rigs once after scene geometry is built (zero per-frame overhead).
 */
export function bakeSectorCameraRigs(
  rigs: readonly SectorCameraRig[],
  sampled: SampledTrackData,
  occluders: readonly THREE.Object3D[],
): readonly SectorCameraRig[] {
  return rigs.map((rig) => resolveClearCameraRig(rig, sampled, occluders));
}

/**
 * Lightweight 3-ray re-check executed only at the moment a broadcast cut triggers.
 */
export function recheckRigSightlineAtCut(
  rig: SectorCameraRig,
  liveTargetPos: Vec3Tuple,
  occluders: readonly THREE.Object3D[],
): SightlineOcclusionResult {
  return checkRigSightlineOcclusion(
    rig.position,
    [rig.entryTarget, liveTargetPos, rig.exitTarget],
    occluders,
  );
}
