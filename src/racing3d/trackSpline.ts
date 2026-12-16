import * as THREE from 'three';
import {
  MARBLE_RADIUS,
  type CheckpointGateSpec,
  type SampledTrackData,
  type SlopeZoneType,
  type TrackBlueprint,
  type TrackBounds,
  type TrackControlPoint,
  type TrackSamplePoint,
  type Vec3Tuple,
} from './trackTypes';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

export const ADAPTIVE_MAX_SEGMENT_ANGLE_DEG = 3.2;
export const ADAPTIVE_MIN_STEP_METERS = 0.16;
export const ADAPTIVE_MAX_STRAIGHT_STEP_METERS = 1.35;
export const ADAPTIVE_MAX_SAMPLES = 520;

const _spPos = new THREE.Vector3();
const _spPosB = new THREE.Vector3();
const _spTan = new THREE.Vector3();
const _spTanB = new THREE.Vector3();
const _spFlatLat = new THREE.Vector3();
const _spFlatUp = new THREE.Vector3();
const _spLat = new THREE.Vector3();
const _spUp = new THREE.Vector3();

function toTuple(v: THREE.Vector3): Vec3Tuple {
  return [v.x, v.y, v.z];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Computes a right-handed orthonormal frame { lateral (+X when facing +Z), up (+Y), forward (+Z) }.
 * lateral x up = forward (det = +1).
 */
export function buildOrthonormalFrame(
  forward: THREE.Vector3,
  bankAngleDeg = 0,
): { lateral: THREE.Vector3; up: THREE.Vector3; forward: THREE.Vector3 } {
  const fwd = forward.clone().normalize();
  const flatLateral = new THREE.Vector3().crossVectors(WORLD_UP, fwd);
  if (flatLateral.lengthSq() < 1e-6) {
    flatLateral.set(1, 0, 0);
  } else {
    flatLateral.normalize();
  }
  const flatUp = new THREE.Vector3().crossVectors(fwd, flatLateral).normalize();

  if (Math.abs(bankAngleDeg) < 1e-4) {
    return { lateral: flatLateral, up: flatUp, forward: fwd };
  }

  const rad = THREE.MathUtils.degToRad(bankAngleDeg);
  const cosB = Math.cos(rad);
  const sinB = Math.sin(rad);

  // Rotate around forward axis so lateral x up = forward stays preserved.
  const lateral = flatLateral
    .clone()
    .multiplyScalar(cosB)
    .addScaledVector(flatUp, sinB)
    .normalize();
  const up = flatUp
    .clone()
    .multiplyScalar(cosB)
    .addScaledVector(flatLateral, -sinB)
    .normalize();

  return { lateral, up, forward: fwd };
}

function computeControlPointFractions(controlPoints: readonly TrackControlPoint[]): number[] {
  const n = controlPoints.length;
  const dists = new Array<number>(n).fill(0);
  let total = 0;
  for (let i = 1; i < n; i += 1) {
    const a = controlPoints[i - 1]!.position;
    const b = controlPoints[i]!.position;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    total += Math.hypot(dx, dy, dz);
    dists[i] = total;
  }
  if (total <= 1e-6) {
    return controlPoints.map((_, idx) => idx / Math.max(1, n - 1));
  }
  return dists.map((d) => d / total);
}

function interpolateControlAttributes(
  controlPoints: readonly TrackControlPoint[],
  fractions: readonly number[],
  u: number,
): {
  width: number;
  bankAngleDeg: number;
  guardrailLeftHeight: number;
  guardrailRightHeight: number;
  slopeZone: SlopeZoneType;
  hasKerb: boolean;
  isSplitPath: boolean;
} {
  const n = controlPoints.length;
  if (u <= 0) {
    const p = controlPoints[0]!;
    return {
      width: p.width,
      bankAngleDeg: p.bankAngleDeg,
      guardrailLeftHeight: p.guardrailLeftHeight,
      guardrailRightHeight: p.guardrailRightHeight,
      slopeZone: p.slopeZone,
      hasKerb: p.hasKerb,
      isSplitPath: Boolean(p.isSplitPath),
    };
  }
  if (u >= 1) {
    const p = controlPoints[n - 1]!;
    return {
      width: p.width,
      bankAngleDeg: p.bankAngleDeg,
      guardrailLeftHeight: p.guardrailLeftHeight,
      guardrailRightHeight: p.guardrailRightHeight,
      slopeZone: p.slopeZone,
      hasKerb: p.hasKerb,
      isSplitPath: Boolean(p.isSplitPath),
    };
  }

  let segIdx = 0;
  for (let i = 0; i < n - 1; i += 1) {
    if (u >= fractions[i]! && u <= fractions[i + 1]!) {
      segIdx = i;
      break;
    }
  }

  const f0 = fractions[segIdx]!;
  const f1 = fractions[segIdx + 1]!;
  const localT = f1 > f0 ? (u - f0) / (f1 - f0) : 0;
  const s = smoothstep(localT);
  const a = controlPoints[segIdx]!;
  const b = controlPoints[segIdx + 1]!;
  const nearest = localT < 0.5 ? a : b;

  return {
    width: lerp(a.width, b.width, s),
    bankAngleDeg: lerp(a.bankAngleDeg, b.bankAngleDeg, s),
    guardrailLeftHeight: lerp(a.guardrailLeftHeight, b.guardrailLeftHeight, s),
    guardrailRightHeight: lerp(a.guardrailRightHeight, b.guardrailRightHeight, s),
    slopeZone: nearest.slopeZone,
    hasKerb: nearest.hasKerb,
    isSplitPath: Boolean(nearest.isSplitPath),
  };
}

function buildOrthonormalFrameInto(
  forward: THREE.Vector3,
  bankAngleDeg: number,
  outLateral: THREE.Vector3,
  outUp: THREE.Vector3,
  outForward: THREE.Vector3,
): void {
  outForward.copy(forward).normalize();
  _spFlatLat.crossVectors(WORLD_UP, outForward);
  if (_spFlatLat.lengthSq() < 1e-6) {
    _spFlatLat.set(1, 0, 0);
  } else {
    _spFlatLat.normalize();
  }
  _spFlatUp.crossVectors(outForward, _spFlatLat).normalize();

  if (Math.abs(bankAngleDeg) < 1e-4) {
    outLateral.copy(_spFlatLat);
    outUp.copy(_spFlatUp);
    return;
  }

  const rad = THREE.MathUtils.degToRad(bankAngleDeg);
  const cosB = Math.cos(rad);
  const sinB = Math.sin(rad);

  outLateral
    .copy(_spFlatLat)
    .multiplyScalar(cosB)
    .addScaledVector(_spFlatUp, sinB)
    .normalize();
  outUp
    .copy(_spFlatUp)
    .multiplyScalar(cosB)
    .addScaledVector(_spFlatLat, -sinB)
    .normalize();
}

export interface MutableTrackFrameScratch {
  t: number;
  width: number;
  slopeZone: SlopeZoneType;
  position: [number, number, number];
  tangent: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
}

function findBracketAtT(
  samples: readonly TrackSamplePoint[],
  clampedT: number,
): { readonly idx0: number; readonly idx1: number; readonly alpha: number } {
  const lastIdx = samples.length - 1;
  if (lastIdx <= 0 || clampedT <= samples[0]!.t) {
    return { idx0: 0, idx1: 0, alpha: 0 };
  }
  if (clampedT >= samples[lastIdx]!.t) {
    return { idx0: lastIdx, idx1: lastIdx, alpha: 0 };
  }

  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.t <= clampedT) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const t0 = samples[lo]!.t;
  const t1 = samples[hi]!.t;
  const span = t1 - t0;
  const alpha = span > 1e-8 ? Math.max(0, Math.min(1, (clampedT - t0) / span)) : 0;
  return { idx0: lo, idx1: hi, alpha };
}

/**
 * Binary-searches the nearest sample index for a normalized spline coordinate t in [0, 1].
 */
export function findSampleIndexAtT(sampled: SampledTrackData, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const { idx0, idx1, alpha } = findBracketAtT(sampled.samples, clamped);
  return alpha < 0.5 ? idx0 : idx1;
}

/**
 * Zero-allocation lookup writing the interpolated track surface normal into `out`.
 */
export function sampleTrackUpInto(
  sampled: SampledTrackData,
  t: number,
  out: [number, number, number],
): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const samples = sampled.samples;
  const { idx0, idx1, alpha } = findBracketAtT(samples, clamped);
  if (idx0 === idx1) {
    const u = samples[idx0]!.up;
    out[0] = u[0];
    out[1] = u[1];
    out[2] = u[2];
    return out;
  }
  const a = samples[idx0]!;
  const b = samples[idx1]!;
  _spTan.set(a.tangent[0], a.tangent[1], a.tangent[2]);
  _spTanB.set(b.tangent[0], b.tangent[1], b.tangent[2]);
  _spTan.lerp(_spTanB, alpha).normalize();
  buildOrthonormalFrameInto(_spTan, lerp(a.bankAngleDeg, b.bankAngleDeg, alpha), _spLat, _spUp, _spTanB);
  out[0] = _spUp.x;
  out[1] = _spUp.y;
  out[2] = _spUp.z;
  return out;
}

/**
 * Zero-allocation spline frame lookup for 60 Hz camera and physics hot paths.
 */
export function sampleTrackFrameInto(
  sampled: SampledTrackData,
  t: number,
  out: MutableTrackFrameScratch,
): MutableTrackFrameScratch {
  const clamped = Math.max(0, Math.min(1, t));
  const samples = sampled.samples;
  const { idx0, idx1, alpha } = findBracketAtT(samples, clamped);
  if (idx0 === idx1) {
    const s = samples[idx0]!;
    out.t = clamped;
    out.width = s.width;
    out.slopeZone = s.slopeZone;
    out.position[0] = s.position[0];
    out.position[1] = s.position[1];
    out.position[2] = s.position[2];
    out.tangent[0] = s.tangent[0];
    out.tangent[1] = s.tangent[1];
    out.tangent[2] = s.tangent[2];
    out.right[0] = s.right[0];
    out.right[1] = s.right[1];
    out.right[2] = s.right[2];
    out.up[0] = s.up[0];
    out.up[1] = s.up[1];
    out.up[2] = s.up[2];
    return out;
  }

  const a = samples[idx0]!;
  const b = samples[idx1]!;
  _spPos.set(a.position[0], a.position[1], a.position[2]);
  _spPosB.set(b.position[0], b.position[1], b.position[2]);
  _spPos.lerp(_spPosB, alpha);

  _spTan.set(a.tangent[0], a.tangent[1], a.tangent[2]);
  _spTanB.set(b.tangent[0], b.tangent[1], b.tangent[2]);
  _spTan.lerp(_spTanB, alpha).normalize();

  const bankAngleDeg = lerp(a.bankAngleDeg, b.bankAngleDeg, alpha);
  buildOrthonormalFrameInto(_spTan, bankAngleDeg, _spLat, _spUp, _spTanB);

  out.t = clamped;
  out.width = lerp(a.width, b.width, alpha);
  out.slopeZone = alpha < 0.5 ? a.slopeZone : b.slopeZone;
  out.position[0] = _spPos.x;
  out.position[1] = _spPos.y;
  out.position[2] = _spPos.z;
  out.tangent[0] = _spTanB.x;
  out.tangent[1] = _spTanB.y;
  out.tangent[2] = _spTanB.z;
  out.right[0] = _spLat.x;
  out.right[1] = _spLat.y;
  out.right[2] = _spLat.z;
  out.up[0] = _spUp.x;
  out.up[1] = _spUp.y;
  out.up[2] = _spUp.z;
  return out;
}

export function samplePointAtT(sampled: SampledTrackData, t: number): TrackSamplePoint {
  const clamped = Math.max(0, Math.min(1, t));
  const samples = sampled.samples;
  const { idx0, idx1, alpha } = findBracketAtT(samples, clamped);
  if (idx0 === idx1) {
    return samples[idx0]!;
  }
  const a = samples[idx0]!;
  const b = samples[idx1]!;

  _spPos.set(a.position[0], a.position[1], a.position[2]);
  _spPosB.set(b.position[0], b.position[1], b.position[2]);
  _spPos.lerp(_spPosB, alpha);

  _spTan.set(a.tangent[0], a.tangent[1], a.tangent[2]);
  _spTanB.set(b.tangent[0], b.tangent[1], b.tangent[2]);
  _spTan.lerp(_spTanB, alpha).normalize();

  const bankAngleDeg = lerp(a.bankAngleDeg, b.bankAngleDeg, alpha);
  buildOrthonormalFrameInto(_spTan, bankAngleDeg, _spLat, _spUp, _spTanB);

  return {
    t: clamped,
    arcLength: lerp(a.arcLength, b.arcLength, alpha),
    position: toTuple(_spPos),
    tangent: toTuple(_spTanB),
    right: toTuple(_spLat),
    up: toTuple(_spUp),
    width: lerp(a.width, b.width, alpha),
    bankAngleDeg,
    guardrailLeftHeight: lerp(a.guardrailLeftHeight, b.guardrailLeftHeight, alpha),
    guardrailRightHeight: lerp(a.guardrailRightHeight, b.guardrailRightHeight, alpha),
    slopeZone: alpha < 0.5 ? a.slopeZone : b.slopeZone,
    hasKerb: alpha < 0.5 ? a.hasKerb : b.hasKerb,
    isSplitPath: alpha < 0.5 ? a.isSplitPath : b.isSplitPath,
  };
}

function makeGateSpec(
  index: number,
  label: string,
  sample: TrackSamplePoint,
): CheckpointGateSpec {
  return {
    index,
    label,
    t: sample.t,
    position: sample.position,
    tangent: sample.tangent,
    right: sample.right,
    up: sample.up,
    width: sample.width,
    height: 2.2,
  };
}

export function sampleTrackBlueprint(
  blueprint: TrackBlueprint,
  targetStepMeters = 1.05,
): SampledTrackData {
  if (blueprint.controlPoints.length < 4) {
    throw new Error(`Track ${blueprint.id} must define at least 4 control points.`);
  }

  const vectors = blueprint.controlPoints.map(
    (pt) => new THREE.Vector3(pt.position[0], pt.position[1], pt.position[2]),
  );
  const curve = new THREE.CatmullRomCurve3(vectors, false, 'centripetal', 0.45);
  const totalLength = curve.getLength();
  const fractions = computeControlPointFractions(blueprint.controlPoints);

  // Adaptive curvature subdivision: denser sampling at hairpins, apexes & chicanes while keeping straights lean
  const isThumbnailCoarse = targetStepMeters >= 2.0;
  const maxTurnAngleDeg = isThumbnailCoarse ? 8.0 : ADAPTIVE_MAX_SEGMENT_ANGLE_DEG;
  const minStepM = isThumbnailCoarse ? 0.8 : ADAPTIVE_MIN_STEP_METERS;
  const baseStepM = isThumbnailCoarse
    ? targetStepMeters
    : Math.min(ADAPTIVE_MAX_STRAIGHT_STEP_METERS, Math.max(0.75, targetStepMeters));
  const initialCount = Math.max(64, Math.min(200, Math.round(totalLength / baseStepM)));
  const maxSamples = isThumbnailCoarse ? 260 : ADAPTIVE_MAX_SAMPLES;

  const tanAngleDeg = (a: THREE.Vector3, b: THREE.Vector3): number => {
    const dot = Math.max(-1, Math.min(1, a.dot(b)));
    return THREE.MathUtils.radToDeg(Math.acos(dot));
  };

  interface AdaptiveInterval {
    readonly uA: number;
    readonly uB: number;
    readonly tanA: THREE.Vector3;
    readonly tanB: THREE.Vector3;
    readonly bankA: number;
    readonly bankB: number;
    readonly depth: number;
    readonly score: number;
    readonly needsSplit: boolean;
  }

  const evaluateInterval = (
    uA: number,
    uB: number,
    tanA: THREE.Vector3,
    tanB: THREE.Vector3,
    bankA: number,
    bankB: number,
    depth: number,
  ): AdaptiveInterval => {
    const halfArcM = (uB - uA) * totalLength * 0.5;
    if (depth >= 5 || halfArcM < minStepM) {
      return { uA, uB, tanA, tanB, bankA, bankB, depth, score: 0, needsSplit: false };
    }
    const uMid = (uA + uB) * 0.5;
    const tanMid = curve.getTangentAt(uMid).normalize();
    const angleAB = tanAngleDeg(tanA, tanB);
    const angleAM = tanAngleDeg(tanA, tanMid);
    const angleMB = tanAngleDeg(tanMid, tanB);
    const effectiveAngle = Math.max(angleAB, 1.5 * Math.max(angleAM, angleMB));
    const bankDiff = Math.abs(bankB - bankA);
    const needsSplit = effectiveAngle > maxTurnAngleDeg || bankDiff > 3.0;
    const score = effectiveAngle + bankDiff * 0.8;
    return { uA, uB, tanA, tanB, bankA, bankB, depth, score, needsSplit };
  };

  const baseUs: number[] = [];
  const baseTans: THREE.Vector3[] = [];
  const baseBanks: number[] = [];
  for (let i = 0; i < initialCount; i += 1) {
    const u = i / (initialCount - 1);
    baseUs.push(u);
    baseTans.push(curve.getTangentAt(u).normalize());
    baseBanks.push(interpolateControlAttributes(blueprint.controlPoints, fractions, u).bankAngleDeg);
  }

  const intervals: AdaptiveInterval[] = [];
  for (let i = 0; i < initialCount - 1; i += 1) {
    intervals.push(
      evaluateInterval(
        baseUs[i]!,
        baseUs[i + 1]!,
        baseTans[i]!,
        baseTans[i + 1]!,
        baseBanks[i]!,
        baseBanks[i + 1]!,
        0,
      ),
    );
  }

  let currentPointsCount = initialCount;
  while (currentPointsCount < maxSamples) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < intervals.length; i += 1) {
      const iv = intervals[i]!;
      if (iv.needsSplit && iv.score > bestScore) {
        bestScore = iv.score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;

    const target = intervals[bestIdx]!;
    const uMid = (target.uA + target.uB) * 0.5;
    const tanMid = curve.getTangentAt(uMid).normalize();
    const bankMid = interpolateControlAttributes(blueprint.controlPoints, fractions, uMid).bankAngleDeg;
    const leftIv = evaluateInterval(
      target.uA,
      uMid,
      target.tanA,
      tanMid,
      target.bankA,
      bankMid,
      target.depth + 1,
    );
    const rightIv = evaluateInterval(
      uMid,
      target.uB,
      tanMid,
      target.tanB,
      bankMid,
      target.bankB,
      target.depth + 1,
    );
    intervals.splice(bestIdx, 1, leftIv, rightIv);
    currentPointsCount += 1;
  }

  const uSamples: number[] = [intervals[0]!.uA];
  for (let i = 0; i < intervals.length; i += 1) {
    uSamples.push(intervals[i]!.uB);
  }
  const sampleCount = uSamples.length;

  const samples: TrackSamplePoint[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  const includePointInBounds = (p: Vec3Tuple, pad = 0): void => {
    minX = Math.min(minX, p[0] - pad);
    minY = Math.min(minY, p[1] - pad);
    minZ = Math.min(minZ, p[2] - pad);
    maxX = Math.max(maxX, p[0] + pad);
    maxY = Math.max(maxY, p[1] + pad);
    maxZ = Math.max(maxZ, p[2] + pad);
  };

  for (let i = 0; i < sampleCount; i += 1) {
    const u = uSamples[i]!;
    const pos = curve.getPointAt(u);
    const tan = curve.getTangentAt(u).normalize();
    const attrs = interpolateControlAttributes(blueprint.controlPoints, fractions, u);
    const frame = buildOrthonormalFrame(tan, attrs.bankAngleDeg);

    const posTuple = toTuple(pos);
    includePointInBounds(posTuple, attrs.width * 0.5 + 1.0);

    samples.push({
      t: u,
      arcLength: u * totalLength,
      position: posTuple,
      tangent: toTuple(frame.forward),
      right: toTuple(frame.lateral),
      up: toTuple(frame.up),
      width: attrs.width,
      bankAngleDeg: attrs.bankAngleDeg,
      guardrailLeftHeight: attrs.guardrailLeftHeight,
      guardrailRightHeight: attrs.guardrailRightHeight,
      slopeZone: attrs.slopeZone,
      hasKerb: attrs.hasKerb,
      isSplitPath: attrs.isSplitPath,
    });
  }

  includePointInBounds(blueprint.conveyor.entryPoint, blueprint.conveyor.width);
  includePointInBounds(blueprint.conveyor.exitPoint, blueprint.conveyor.width);

  const bounds: TrackBounds = {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };

  const sampledTemp: SampledTrackData = {
    samples,
    totalLength,
    verticalDrop: samples[0]!.position[1] - samples[samples.length - 1]!.position[1],
    bounds,
    checkpoints: [],
    startFinishGate: makeGateSpec(0, 'Start / Finish', samples[0]!),
    startSpawnPoints: [],
  };

  const startFinishSample = samplePointAtT(sampledTemp, blueprint.startFinishT);
  const startFinishGate = makeGateSpec(0, 'Start / Finish', startFinishSample);
  const checkpoints = blueprint.checkpointTs.map((cpT, index) =>
    makeGateSpec(index + 1, `Sector ${index + 1}`, samplePointAtT(sampledTemp, cpT)),
  );

  // Build 22 staggered grid spawn points just behind startFinishT (slot 0 centered for solo tests)
  const startSpawnPoints: Vec3Tuple[] = [];
  const spawnDropHeight = MARBLE_RADIUS + 0.08;
  const startBaseT = Math.max(0.015, blueprint.startFinishT - 0.014);
  const rowStepT = Math.max(0.004, (startBaseT - 0.01) / 5.5);

  const s0 = samplePointAtT(sampledTemp, startBaseT);
  startSpawnPoints.push([
    s0.position[0] + s0.up[0] * spawnDropHeight,
    s0.position[1] + s0.up[1] * spawnDropHeight,
    s0.position[2] + s0.up[2] * spawnDropHeight,
  ]);

  const lateralSlots = [-0.34, -0.17, 0, 0.17, 0.34];
  for (let idx = 1; idx < 22; idx += 1) {
    const row = Math.floor((idx + 1) / 5) + 1;
    const col = idx % 5;
    const tRow = Math.max(0.006, startBaseT - row * rowStepT);
    const sp = samplePointAtT(sampledTemp, tRow);
    const latOffset = (lateralSlots[col] ?? 0) * sp.width * 0.72;
    startSpawnPoints.push([
      sp.position[0] + sp.right[0] * latOffset + sp.up[0] * spawnDropHeight,
      sp.position[1] + sp.right[1] * latOffset + sp.up[1] * spawnDropHeight,
      sp.position[2] + sp.right[2] * latOffset + sp.up[2] * spawnDropHeight,
    ]);
  }

  return {
    samples,
    totalLength,
    verticalDrop: sampledTemp.verticalDrop,
    bounds,
    checkpoints,
    startFinishGate,
    startSpawnPoints,
  };
}

const sampledTrackSplineCache = new WeakMap<TrackBlueprint, Map<number, SampledTrackData>>();

/**
 * Returns a cached sampled spline for a TrackBlueprint instance, sampling once per stepM.
 */
export function getOrSampleTrackSpline(
  blueprint: TrackBlueprint,
  stepM = 1.05,
): SampledTrackData {
  let byStep = sampledTrackSplineCache.get(blueprint);
  if (!byStep) {
    byStep = new Map<number, SampledTrackData>();
    sampledTrackSplineCache.set(blueprint, byStep);
  }
  const cached = byStep.get(stepM);
  if (cached) {
    return cached;
  }
  const sampled = sampleTrackBlueprint(blueprint, stepM);
  byStep.set(stepM, sampled);
  return sampled;
}

export interface LapProgressState {
  readonly lap: number;
  readonly nextCheckpointIndex: number;
  readonly totalCheckpoints: number;
}

export interface LapProgressTracker {
  update(position: Vec3Tuple): LapProgressState;
  getState(): LapProgressState;
  reset(): void;
}

export interface GateDistance {
  readonly signedForward: number;
  readonly lateral: number;
  readonly vertical: number;
}

export interface GateCrossingResult {
  readonly crossed: boolean;
  readonly fraction: number;
}

export interface TrackProjection {
  readonly arcLength: number;
  readonly sampleIndex: number;
  readonly lateralOffset: number;
  readonly t: number;
}

export function signedGateDistance(pos: Vec3Tuple, gate: CheckpointGateSpec): GateDistance {
  const dx = pos[0] - gate.position[0];
  const dy = pos[1] - gate.position[1];
  const dz = pos[2] - gate.position[2];

  const signedForward = dx * gate.tangent[0] + dy * gate.tangent[1] + dz * gate.tangent[2];
  const lateral = dx * gate.right[0] + dy * gate.right[1] + dz * gate.right[2];
  const vertical = dx * gate.up[0] + dy * gate.up[1] + dz * gate.up[2];

  return { signedForward, lateral, vertical };
}

export function didCrossGateForwardWithFraction(
  prevPos: Vec3Tuple,
  currPos: Vec3Tuple,
  gate: CheckpointGateSpec,
): GateCrossingResult {
  const prev = signedGateDistance(prevPos, gate);
  const curr = signedGateDistance(currPos, gate);
  if (prev.signedForward >= 0 || curr.signedForward < 0) {
    return { crossed: false, fraction: 0 };
  }
  const denom = curr.signedForward - prev.signedForward;
  if (Math.abs(denom) > 5.0 || denom <= 1e-6) {
    return { crossed: false, fraction: 0 };
  }
  const insideGate =
    Math.abs(curr.lateral) <= gate.width * 0.75 &&
    curr.vertical >= -0.6 &&
    curr.vertical <= gate.height + 1.4;
  if (!insideGate) {
    return { crossed: false, fraction: 0 };
  }
  const fraction = Math.max(0, Math.min(1, -prev.signedForward / denom));
  return { crossed: true, fraction };
}

function didCrossGateForward(
  prevPos: Vec3Tuple,
  currPos: Vec3Tuple,
  gate: CheckpointGateSpec,
): boolean {
  return didCrossGateForwardWithFraction(prevPos, currPos, gate).crossed;
}

/**
 * Projects a 3D marble position onto a contiguous sample window [startIdx..endIdx]
 * along the track spline, returning clamped arcLength and lateral offset.
 */
export function projectPointToTrackWindow(
  sampled: SampledTrackData,
  pos: Vec3Tuple,
  startIdx: number,
  endIdx: number,
): TrackProjection {
  const samples = sampled.samples;
  const maxIdx = samples.length - 1;
  const lo = Math.max(0, Math.min(maxIdx, startIdx));
  const hi = Math.max(lo, Math.min(maxIdx, endIdx));

  let bestIdx = lo;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = lo; i <= hi; i += 1) {
    const s = samples[i]!;
    const dx = pos[0] - s.position[0];
    const dy = pos[1] - s.position[1];
    const dz = pos[2] - s.position[2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIdx = i;
    }
  }

  const base = samples[bestIdx]!;
  const relX = pos[0] - base.position[0];
  const relY = pos[1] - base.position[1];
  const relZ = pos[2] - base.position[2];
  const along = relX * base.tangent[0] + relY * base.tangent[1] + relZ * base.tangent[2];
  const lateralOffset = relX * base.right[0] + relY * base.right[1] + relZ * base.right[2];

  const minArc = samples[lo]!.arcLength;
  const maxArc = samples[hi]!.arcLength;
  const arcLength = Math.max(minArc, Math.min(maxArc, base.arcLength + along));
  const t = sampled.totalLength > 0 ? Math.max(0, Math.min(1, arcLength / sampled.totalLength)) : base.t;

  return {
    arcLength,
    sampleIndex: bestIdx,
    lateralOffset,
    t,
  };
}

/**
 * Generates up to 22 staggered 5-column starting grid positions behind startFinishGate
 * within t in [0.004, startFinishT - 0.006] so all marbles fit cleanly behind the start gate.
 */
export function buildStaggeredGridSpawnPoints(
  sampled: SampledTrackData,
  count: number,
): Vec3Tuple[] {
  const clampedCount = Math.max(1, Math.min(22, count));
  const sfT = sampled.startFinishGate.t;
  const frontT = Math.max(0.012, sfT - 0.0085);
  const backT = 0.004;
  const cols = 5;
  const rowCount = Math.ceil(clampedCount / cols);
  const availableT = Math.max(0.006, frontT - backT);
  const minArcStep = 0.56;
  const minTStep = sampled.totalLength > 0 ? minArcStep / sampled.totalLength : 0.004;
  const rowStepT =
    rowCount > 1
      ? Math.min(Math.max(minTStep, availableT / (rowCount - 1 + 0.35)), availableT / Math.max(1, rowCount - 1))
      : 0;
  const colStaggerT = rowStepT * 0.16;

  const lateralSlots = [-0.36, -0.18, 0, 0.18, 0.36] as const;
  const dropHeight = MARBLE_RADIUS + 0.06;
  const points: Vec3Tuple[] = [];

  for (let idx = 0; idx < clampedCount; idx += 1) {
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const tSlot = Math.max(
      backT,
      Math.min(frontT, frontT - row * rowStepT - col * colStaggerT),
    );
    const sp = samplePointAtT(sampled, tSlot);
    const latOffset = (lateralSlots[col] ?? 0) * sp.width * 0.72;
    points.push([
      sp.position[0] + sp.right[0] * latOffset + sp.up[0] * dropHeight,
      sp.position[1] + sp.right[1] * latOffset + sp.up[1] * dropHeight,
      sp.position[2] + sp.right[2] * latOffset + sp.up[2] * dropHeight,
    ]);
  }

  return points;
}

/**
 * Tracks sequential checkpoint crossings (0..N-1) before allowing Start/Finish
 * to increment the lap counter, preventing lap skipping.
 */
export function createLapProgressTracker(sampled: SampledTrackData): LapProgressTracker {
  let lap = 0;
  let nextCheckpointIndex = 0;
  let prevPos: Vec3Tuple | null = null;
  const totalCheckpoints = sampled.checkpoints.length;

  return {
    update(position) {
      if (prevPos === null) {
        prevPos = position;
        return { lap, nextCheckpointIndex, totalCheckpoints };
      }

      if (lap === 0) {
        if (didCrossGateForward(prevPos, position, sampled.startFinishGate)) {
          lap = 1;
          nextCheckpointIndex = 0;
        }
      } else if (nextCheckpointIndex < totalCheckpoints) {
        const targetGate = sampled.checkpoints[nextCheckpointIndex]!;
        if (didCrossGateForward(prevPos, position, targetGate)) {
          nextCheckpointIndex += 1;
        }
      } else if (didCrossGateForward(prevPos, position, sampled.startFinishGate)) {
        lap += 1;
        nextCheckpointIndex = 0;
      }

      prevPos = position;
      return { lap, nextCheckpointIndex, totalCheckpoints };
    },
    getState() {
      return { lap, nextCheckpointIndex, totalCheckpoints };
    },
    reset() {
      lap = 0;
      nextCheckpointIndex = 0;
      prevPos = null;
    },
  };
}
