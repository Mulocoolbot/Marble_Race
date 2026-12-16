import type RAPIER_NS from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  computeConveyorSummary,
  createConveyorAndObstacleController,
  type ConveyorPhysicsController,
  type ConveyorVisualSyncState,
  type RapierModule,
  type SpeedRumbleZone,
  type SweeperRuntime,
} from './conveyorPhysics';
import {
  CONVEYOR_PHYSICS_TUNING,
  RACE_PACING_TUNING,
  WORLD_PHYSICS_TUNING,
} from './physicsTuning';
import type { StadiumThemeConfig } from './stadiumThemes';
import { buildOrthonormalFrame, samplePointAtT } from './trackSpline';
import {
  MARBLE_RADIUS,
  PHYSICS_DT,
  PHYSICS_GRAVITY_Y,
  type CornerEntryWedgeSpec,
  type SampledTrackData,
  type TrackBlueprint,
  type TrackObstacle,
  type TrackSamplePoint,
  type Vec3Tuple,
} from './trackTypes';

export const MARBLE_DIAMETER = MARBLE_RADIUS * 2;
export const STANDARD_GUARDRAIL_HEIGHT = Number((MARBLE_DIAMETER * 1.05).toFixed(3));
export const LOW_RISK_GUARDRAIL_HEIGHT = Number((MARBLE_DIAMETER * 0.6).toFixed(3));
export const DANGER_GUARDRAIL_VISUAL_THRESHOLD = Number((MARBLE_DIAMETER * 0.82).toFixed(3));

export const TRACK_WALL_FILLET_SPEC = Object.freeze({
  width: 0.125,
  height: 0.095,
  outerThickness: 0.26,
  innerBaseOffset: -0.02,
  segments: 3,
} as const);

export function createPhysicsWorld(RAPIER: RapierModule): RAPIER_NS.World {
  const world = new RAPIER.World({ x: 0, y: PHYSICS_GRAVITY_Y, z: 0 });
  world.timestep = PHYSICS_DT;
  world.maxCcdSubsteps = WORLD_PHYSICS_TUNING.maxCcdSubsteps;
  return world;
}

export const QUALIFYING_MARBLE_COLLISION_GROUPS = (0x0002 << 16) | 0xfffd;

export interface MarbleBodyOptions {
  readonly radius?: number;
  readonly mass?: number;
  readonly friction?: number;
  readonly restitution?: number;
  readonly collisionGroups?: number;
}

export function createMarbleRigidBody(
  RAPIER: RapierModule,
  world: RAPIER_NS.World,
  position: Vec3Tuple,
  options: MarbleBodyOptions = {},
): RAPIER_NS.RigidBody {
  const radius = options.radius ?? MARBLE_RADIUS;
  const mass = options.mass ?? WORLD_PHYSICS_TUNING.marbleMass;
  const friction = options.friction ?? WORLD_PHYSICS_TUNING.marbleFriction;
  const restitution = options.restitution ?? WORLD_PHYSICS_TUNING.marbleRestitution;

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position[0], position[1], position[2])
      .setLinearDamping(WORLD_PHYSICS_TUNING.marbleLinearDamping)
      .setAngularDamping(WORLD_PHYSICS_TUNING.marbleAngularDamping)
      .setCcdEnabled(true),
  );
  const colliderDesc = RAPIER.ColliderDesc.ball(radius)
    .setMass(mass)
    .setFriction(friction)
    .setRestitution(restitution);
  if (options.collisionGroups !== undefined) {
    colliderDesc.setCollisionGroups(options.collisionGroups);
  }
  world.createCollider(colliderDesc, body);
  return body;
}

export interface BuiltTrackVisuals {
  readonly group: THREE.Group;
  syncVisuals(state: ConveyorVisualSyncState, dt: number): void;
  dispose(): void;
}

export interface BuiltTrackPhysics {
  readonly conveyor: ConveyorPhysicsController;
  step(dt: number, marbleBodies: readonly RAPIER_NS.RigidBody[]): ConveyorVisualSyncState;
  setConveyorStopped(stopped: boolean): void;
  isConveyorStopped(): boolean;
  resetConveyor(): void;
  setRoadbedFriction(friction: number): void;
  isOutOfBounds(pos: Vec3Tuple): boolean;
  isMarbleOnConveyor(pos: Vec3Tuple): boolean;
  isMarbleInConveyorZone(pos: Vec3Tuple): boolean;
}

export interface StartGateController {
  setOpen(open: boolean): void;
  resetClosed(): void;
  isOpen(): boolean;
  getTransform(): {
    readonly position: Vec3Tuple;
    readonly quaternion: readonly [number, number, number, number];
    readonly width: number;
  };
}

export function createStartGateBarrier(
  RAPIER: RapierModule,
  world: RAPIER_NS.World,
  sampled: SampledTrackData,
): StartGateController {
  const gateT = Math.max(0.004, sampled.startFinishGate.t - 0.0045);
  const sample = samplePointAtT(sampled, gateT);
  const lateral = new THREE.Vector3(...sample.right);
  const up = new THREE.Vector3(...sample.up);
  const forward = new THREE.Vector3(...sample.tangent);
  const quat = makeBasisQuaternion(lateral, up, forward);

  const closedPos = new THREE.Vector3(...sample.position).addScaledVector(up, 0.34);
  const openPos = closedPos.clone().addScaledVector(up, 2.2);

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(closedPos.x, closedPos.y, closedPos.z)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w }),
  );
  const collider = world.createCollider(
    RAPIER.ColliderDesc.cuboid(sample.width * 0.52, 0.38, 0.09)
      .setFriction(0.05)
      .setRestitution(0.05)
      .setEnabled(true),
    body,
  );

  let open = false;

  return {
    setOpen(nextOpen) {
      if (open === nextOpen) {
        return;
      }
      open = nextOpen;
      collider.setEnabled(!open);
      const target = open ? openPos : closedPos;
      body.setNextKinematicTranslation({ x: target.x, y: target.y, z: target.z });
    },
    resetClosed() {
      open = false;
      collider.setEnabled(true);
      body.setTranslation({ x: closedPos.x, y: closedPos.y, z: closedPos.z }, true);
      body.setNextKinematicTranslation({ x: closedPos.x, y: closedPos.y, z: closedPos.z });
    },
    isOpen() {
      return open;
    },
    getTransform() {
      const p = open ? openPos : closedPos;
      return {
        position: [p.x, p.y, p.z],
        quaternion: [quat.x, quat.y, quat.z, quat.w],
        width: sample.width,
      };
    },
  };
}

function makeBasisMatrix(
  lateral: THREE.Vector3,
  up: THREE.Vector3,
  forward: THREE.Vector3,
): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(lateral, up, forward);
}

function makeBasisQuaternion(
  lateral: THREE.Vector3,
  up: THREE.Vector3,
  forward: THREE.Vector3,
): THREE.Quaternion {
  return new THREE.Quaternion().setFromRotationMatrix(makeBasisMatrix(lateral, up, forward));
}

export function detectSharpCornerEntryWedges(
  sampled: SampledTrackData,
  obstacles: readonly TrackObstacle[] = [],
): readonly CornerEntryWedgeSpec[] {
  const samples = sampled.samples;
  const n = samples.length;
  if (n < 16 || sampled.totalLength < 20) {
    return [];
  }

  const signedYaws = new Float64Array(n);

  let prevPtr = 0;
  let nextPtr = 0;
  for (let i = 0; i < n; i += 1) {
    const arc = samples[i]!.arcLength;
    while (prevPtr + 1 < i && samples[prevPtr + 1]!.arcLength <= arc - 4.0) {
      prevPtr += 1;
    }
    while (nextPtr < n - 1 && samples[nextPtr]!.arcLength < arc + 4.0) {
      nextPtr += 1;
    }
    if (arc - samples[prevPtr]!.arcLength < 2.2 || samples[nextPtr]!.arcLength - arc < 2.2) {
      continue;
    }
    const prev = samples[prevPtr]!.tangent;
    const next = samples[nextPtr]!.tangent;
    const px = prev[0];
    const pz = prev[2];
    const nx = next[0];
    const nz = next[2];
    const pLen = Math.hypot(px, pz);
    const nLen = Math.hypot(nx, nz);
    if (pLen < 1e-4 || nLen < 1e-4) continue;
    const vpx = px / pLen;
    const vpz = pz / pLen;
    const vnx = nx / nLen;
    const vnz = nz / nLen;
    const crossY = vpz * vnx - vpx * vnz;
    const dotXZ = Math.max(-1, Math.min(1, vpx * vnx + vpz * vnz));
    signedYaws[i] = THREE.MathUtils.radToDeg(Math.atan2(crossY, dotXZ));
  }

  const candidates: Array<{
    readonly index: number;
    readonly arc: number;
    readonly yawDeg: number;
    readonly absYaw: number;
  }> = [];

  for (let i = 1; i < n - 1; i += 1) {
    const s = samples[i]!;
    if (s.t < 0.1 || s.t > 0.88) continue;
    const yawDeg = signedYaws[i]!;
    const absYaw = Math.abs(yawDeg);
    const minAngle = s.slopeZone === 'hairpin' ? 45 : 65;
    if (absYaw < minAngle) continue;

    let isPeak = true;
    for (let k = i - 1; k >= 0 && s.arcLength - samples[k]!.arcLength <= 7.0; k -= 1) {
      if (Math.abs(signedYaws[k]!) > absYaw) {
        isPeak = false;
        break;
      }
    }
    if (isPeak) {
      for (let k = i + 1; k < n && samples[k]!.arcLength - s.arcLength <= 7.0; k += 1) {
        if (Math.abs(signedYaws[k]!) > absYaw) {
          isPeak = false;
          break;
        }
      }
    }
    if (isPeak) {
      candidates.push({ index: i, arc: s.arcLength, yawDeg, absYaw });
    }
  }

  candidates.sort((a, b) => b.absYaw - a.absYaw);
  const selectedPeaks: typeof candidates = [];
  for (const cand of candidates) {
    const tooClose = selectedPeaks.some((kept) => Math.abs(kept.arc - cand.arc) < 12.0);
    if (!tooClose) {
      selectedPeaks.push(cand);
    }
  }
  selectedPeaks.sort((a, b) => a.arc - b.arc);

  const sfArc = sampled.startFinishGate.t * sampled.totalLength;
  const dfArc = RACE_PACING_TUNING.downhillFinishGateT * sampled.totalLength;
  const obstacleArcs = obstacles.map((o) => o.t * sampled.totalLength);

  const wedges: CornerEntryWedgeSpec[] = [];
  let seq = 0;

  for (const peak of selectedPeaks) {
    const entryArc = peak.arc - 4.4;
    const entryT = entryArc / sampled.totalLength;
    if (entryT < 0.08 || entryT > 0.86) continue;
    if (Math.abs(entryArc - sfArc) < 3.5 || Math.abs(entryArc - dfArc) < 3.5) continue;
    if (obstacleArcs.some((oArc) => Math.abs(entryArc - oArc) < 4.5)) continue;

    const entrySample = samplePointAtT(sampled, entryT);
    if (entrySample.isSplitPath) continue;

    const innerSideSign: 1 | -1 = peak.yawDeg >= 0 ? 1 : -1;
    const peakSample = samples[peak.index]!;
    const cornerExitArc = peak.arc + 24.0;
    let hasLowOuterWall = false;
    for (let j = 0; j < n; j += 1) {
      const sj = samples[j]!;
      if (sj.arcLength < entryArc || sj.arcLength > cornerExitArc) continue;
      if (
        sj.guardrailLeftHeight < DANGER_GUARDRAIL_VISUAL_THRESHOLD ||
        sj.guardrailRightHeight < DANGER_GUARDRAIL_VISUAL_THRESHOLD
      ) {
        hasLowOuterWall = true;
        break;
      }
    }
    if (hasLowOuterWall) {
      continue;
    }

    const minClearWidth = Math.max(2.4, entrySample.width * 0.76);
    const maxAllowedProtrusion = entrySample.width - minClearWidth;
    if (maxAllowedProtrusion < 0.42) continue;

    const maxProtrusionM = Number(
      Math.min(0.68, Math.max(0.45, Math.min(entrySample.width * 0.17, maxAllowedProtrusion))).toFixed(3),
    );
    const remainingWidthM = Number((entrySample.width - maxProtrusionM).toFixed(3));
    const turnDirection: 'left' | 'right' = innerSideSign === 1 ? 'left' : 'right';

    seq += 1;
    wedges.push({
      id: `wedge-${seq}`,
      cornerT: Number(peakSample.t.toFixed(4)),
      entryT: Number(entryT.toFixed(4)),
      turnDirection,
      innerSideSign,
      turnAngleDeg: Number(peak.absYaw.toFixed(1)),
      lengthM: 3.8,
      maxProtrusionM,
      heightM: STANDARD_GUARDRAIL_HEIGHT,
      remainingWidthM,
    });
  }

  return wedges;
}

function buildCornerEntryWedgePrism(
  sampled: SampledTrackData,
  wedge: CornerEntryWedgeSpec,
  mode: 'visual' | 'physics' = 'visual',
): { vertices: Float32Array; indices: Uint32Array; uvs: Float32Array } {
  const halfLenT =
    sampled.totalLength > 0 ? (wedge.lengthM * 0.5) / sampled.totalLength : 0.01;
  const tStart = Math.max(0.02, Math.min(0.96, wedge.entryT - halfLenT));
  const tPeak = Math.max(0.02, Math.min(0.97, wedge.entryT + halfLenT * 0.55));
  const tEnd = Math.max(0.02, Math.min(0.98, wedge.entryT + halfLenT));

  const sStart = samplePointAtT(sampled, tStart);
  const sPeak = samplePointAtT(sampled, tPeak);
  const sEnd = samplePointAtT(sampled, tEnd);

  // Extrude strictly along world Y (0, 1, 0) so every side wall has normal.y === 0 (zero ski-jump launches)
  const makeBasePoint = (
    s: TrackSamplePoint,
    lateralOffset: number,
  ): readonly [number, number, number] => [
    s.position[0] + s.right[0] * lateralOffset,
    s.position[1] + s.right[1] * lateralOffset,
    s.position[2] + s.right[2] * lateralOffset,
  ];

  const bStart = makeBasePoint(sStart, wedge.innerSideSign * (sStart.width * 0.5 + 0.06));
  const bPeak = makeBasePoint(sPeak, wedge.innerSideSign * (sPeak.width * 0.5 - wedge.maxProtrusionM));
  const bEnd = makeBasePoint(sEnd, wedge.innerSideSign * (sEnd.width * 0.5 + 0.06));

  const makeEdgePair = (
    base: readonly [number, number, number],
    botY: number,
    topY: number,
  ) => ({
    bot: [base[0], botY, base[2]] as const,
    top: [base[0], topY, base[2]] as const,
  });

  const minBaseY = Math.min(bStart[1], bPeak[1], bEnd[1]);
  const maxBaseY = Math.max(bStart[1], bPeak[1], bEnd[1]);
  const physicsBotY = minBaseY - 0.15;
  const physicsTopY = maxBaseY + Math.max(wedge.heightM, 0.8);

  const pStart =
    mode === 'physics'
      ? makeEdgePair(bStart, physicsBotY, physicsTopY)
      : makeEdgePair(bStart, bStart[1] - 0.08, bStart[1] + wedge.heightM);
  const pPeak =
    mode === 'physics'
      ? makeEdgePair(bPeak, physicsBotY, physicsTopY)
      : makeEdgePair(bPeak, bPeak[1] - 0.08, bPeak[1] + wedge.heightM);
  const pEnd =
    mode === 'physics'
      ? makeEdgePair(bEnd, physicsBotY, physicsTopY)
      : makeEdgePair(bEnd, bEnd[1] - 0.08, bEnd[1] + wedge.heightM);

  const pts = [pStart.bot, pPeak.bot, pEnd.bot, pStart.top, pPeak.top, pEnd.top] as const;
  const vertices = new Float32Array(6 * 3);
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < 6; i += 1) {
    const p = pts[i]!;
    vertices[i * 3] = p[0];
    vertices[i * 3 + 1] = p[1];
    vertices[i * 3 + 2] = p[2];
    cx += p[0] / 6;
    cy += p[1] / 6;
    cz += p[2] / 6;
  }

  const uvs = new Float32Array([
    0, 0,
    1.2, 0,
    2, 0,
    0, 1,
    1.2, 1,
    2, 1,
  ]);

  const rawTris: ReadonlyArray<readonly [number, number, number]> = [
    [3, 4, 5],
    [0, 1, 2],
    [0, 1, 4],
    [0, 4, 3],
    [1, 2, 5],
    [1, 5, 4],
    [2, 0, 3],
    [2, 3, 5],
  ];
  const indices = new Uint32Array(rawTris.length * 3);
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const outDir = new THREE.Vector3();

  let ptr = 0;
  for (const [i0, i1, i2] of rawTris) {
    vA.set(vertices[i0 * 3]!, vertices[i0 * 3 + 1]!, vertices[i0 * 3 + 2]!);
    vB.set(vertices[i1 * 3]!, vertices[i1 * 3 + 1]!, vertices[i1 * 3 + 2]!);
    vC.set(vertices[i2 * 3]!, vertices[i2 * 3 + 1]!, vertices[i2 * 3 + 2]!);
    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    nrm.crossVectors(e1, e2);
    outDir.set((vA.x + vB.x + vC.x) / 3 - cx, (vA.y + vB.y + vC.y) / 3 - cy, (vA.z + vB.z + vC.z) / 3 - cz);
    if (nrm.dot(outDir) >= 0) {
      indices[ptr++] = i0;
      indices[ptr++] = i1;
      indices[ptr++] = i2;
    } else {
      indices[ptr++] = i0;
      indices[ptr++] = i2;
      indices[ptr++] = i1;
    }
  }

  return { vertices, indices, uvs };
}

function createCornerWedgeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, 256, 128);

  ctx.fillStyle = '#DC2626';
  for (let x = -128; x < 384; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 32, 128);
    ctx.lineTo(x + 96, 0);
    ctx.lineTo(x + 64, 0);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(0, 0, 256, 14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTrackSurfaceVerticesAndIndices(
  samples: readonly TrackSamplePoint[],
  halfWidthOffset = 0,
): { vertices: Float32Array; indices: Uint32Array } {
  const n = samples.length;
  const vertices = new Float32Array(n * 2 * 3);
  const indices = new Uint32Array((n - 1) * 2 * 3);

  for (let i = 0; i < n; i += 1) {
    const s = samples[i]!;
    const halfW = s.width * 0.5 + halfWidthOffset;
    const lx = s.position[0] + s.right[0] * halfW;
    const ly = s.position[1] + s.right[1] * halfW;
    const lz = s.position[2] + s.right[2] * halfW;

    const rx = s.position[0] - s.right[0] * halfW;
    const ry = s.position[1] - s.right[1] * halfW;
    const rz = s.position[2] - s.right[2] * halfW;

    const base = i * 6;
    vertices[base] = lx;
    vertices[base + 1] = ly;
    vertices[base + 2] = lz;
    vertices[base + 3] = rx;
    vertices[base + 4] = ry;
    vertices[base + 5] = rz;
  }

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const edge1 = new THREE.Vector3();
  const edge2 = new THREE.Vector3();
  const triNormal = new THREE.Vector3();
  const sampleUp = new THREE.Vector3();

  let ptr = 0;
  for (let i = 0; i < n - 1; i += 1) {
    const l0 = i * 2;
    const r0 = i * 2 + 1;
    const l1 = (i + 1) * 2;
    const r1 = (i + 1) * 2 + 1;

    const up = samples[i]!.up;
    sampleUp.set(up[0], up[1], up[2]);

    const pushTriangle = (i0: number, i1: number, i2: number): void => {
      vA.set(vertices[i0 * 3]!, vertices[i0 * 3 + 1]!, vertices[i0 * 3 + 2]!);
      vB.set(vertices[i1 * 3]!, vertices[i1 * 3 + 1]!, vertices[i1 * 3 + 2]!);
      vC.set(vertices[i2 * 3]!, vertices[i2 * 3 + 1]!, vertices[i2 * 3 + 2]!);
      edge1.subVectors(vB, vA);
      edge2.subVectors(vC, vA);
      triNormal.crossVectors(edge1, edge2);
      if (triNormal.dot(sampleUp) >= 0) {
        indices[ptr++] = i0;
        indices[ptr++] = i1;
        indices[ptr++] = i2;
      } else {
        indices[ptr++] = i0;
        indices[ptr++] = i2;
        indices[ptr++] = i1;
      }
    };

    pushTriangle(l0, r0, l1);
    pushTriangle(r0, r1, l1);
  }

  return { vertices, indices };
}

function createAsphaltTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.fillStyle = '#272930';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle asphalt grain + racing lane center line
  ctx.fillStyle = '#30333C';
  for (let y = 0; y < 256; y += 8) {
    for (let x = (y % 16 === 0 ? 0 : 4); x < 256; x += 12) {
      ctx.fillRect(x, y, 3, 3);
    }
  }

  // Crisp edge lines
  ctx.fillStyle = '#E4E4E7';
  ctx.fillRect(10, 0, 5, 256);
  ctx.fillRect(241, 0, 5, 256);

  // Subtle dashed racing center line
  ctx.fillStyle = 'rgba(244, 244, 245, 0.36)';
  ctx.fillRect(125, 24, 6, 92);
  ctx.fillRect(125, 152, 6, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Checks whether a guardrail offset point on a tight inner hairpin intrudes into the drivable
 * lane of an adjacent segment on the same deck (self-overlapping U-turn apron).
 */
function isGuardrailRingInsideAdjacentLane(
  samples: readonly TrackSamplePoint[],
  idx: number,
  sideSign: 1 | -1,
): boolean {
  const s = samples[idx]!;
  const lat = s.width * 0.5;
  const rx = s.position[0] + s.right[0] * lat * sideSign;
  const ry = s.position[1] + s.right[1] * lat * sideSign;
  const rz = s.position[2] + s.right[2] * lat * sideSign;

  for (let j = 0; j < samples.length; j += 1) {
    if (j === idx) continue;
    const other = samples[j]!;
    const dArc = Math.abs(other.arcLength - s.arcLength);
    if (dArc <= 1.8 || dArc >= 16.0) continue;
    if (Math.abs(other.position[1] - ry) >= 1.1) continue;
    const dx = rx - other.position[0];
    const dz = rz - other.position[2];
    const laneLimit = other.width * 0.46;
    if (dx * dx + dz * dz < laneLimit * laneLimit) {
      return true;
    }
  }
  return false;
}

function collectGuardrailRuns(
  samples: readonly TrackSamplePoint[],
  sideSign: 1 | -1,
): Array<readonly TrackSamplePoint[]> {
  const runs: Array<readonly TrackSamplePoint[]> = [];
  let runStart = -1;
  const flush = (startIdx: number, endIdx: number): void => {
    if (endIdx - startIdx >= 1) {
      runs.push(samples.slice(startIdx, endIdx + 1));
    }
  };
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i]!;
    const h = sideSign === 1 ? s.guardrailLeftHeight : s.guardrailRightHeight;
    const active = h >= 0.06 && !isGuardrailRingInsideAdjacentLane(samples, i, sideSign);
    if (active) {
      if (runStart === -1) runStart = i;
    } else if (runStart !== -1) {
      flush(runStart, i - 1);
      runStart = -1;
    }
  }
  if (runStart !== -1) {
    flush(runStart, samples.length - 1);
  }
  return runs;
}

function createCheckeredFinishTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const cols = 16;
  const rows = 2;
  const cellW = canvas.width / cols;
  const cellH = canvas.height / rows;
  for (let c = 0; c < cols; c += 1) {
    for (let r = 0; r < rows; r += 1) {
      ctx.fillStyle = (c + r) % 2 === 0 ? '#F8FAFC' : '#09090B';
      ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface WeldedGuardrailStrip {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly colors: Float32Array;
  readonly ringSize: number;
  readonly ringCount: number;
}

const GUARDRAIL_RING_SIZE = 7;

/**
 * Builds a single welded continuous bevel/fillet barrier strip along a contiguous array of
 * track samples so consecutive segments share vertices with zero seam gaps or ghost edges.
 */
export function buildWeldedGuardrailStrip(
  samples: readonly TrackSamplePoint[],
  sideSign: 1 | -1,
  options?: { readonly includeCaps?: boolean },
): WeldedGuardrailStrip {
  const m = samples.length;
  if (m < 2) {
    return {
      vertices: new Float32Array(0),
      indices: new Uint32Array(0),
      colors: new Float32Array(0),
      ringSize: GUARDRAIL_RING_SIZE,
      ringCount: m,
    };
  }

  const includeCaps = Boolean(options?.includeCaps);
  const vertices = new Float32Array(m * GUARDRAIL_RING_SIZE * 3);
  const colors = new Float32Array(m * GUARDRAIL_RING_SIZE * 3);
  const dangerColor = new THREE.Color(0xf59e0b);
  const normalColor = new THREE.Color(0xd4d4d8);

  const upVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const center = new THREE.Vector3();

  for (let i = 0; i < m; i += 1) {
    const s = samples[i]!;
    const rawH = sideSign === 1 ? s.guardrailLeftHeight : s.guardrailRightHeight;
    const h = Math.max(0.06, rawH);
    const isDanger = rawH < DANGER_GUARDRAIL_VISUAL_THRESHOLD;
    const col = isDanger ? dangerColor : normalColor;

    upVec.set(s.up[0], s.up[1], s.up[2]);
    rightVec.set(s.right[0], s.right[1], s.right[2]);
    center.set(s.position[0], s.position[1], s.position[2]);

    const halfW = s.width * 0.5;
    const filletTop = Math.min(TRACK_WALL_FILLET_SPEC.height, Math.max(0.03, h - 0.02));
    const midUp1 = Math.min(0.022, filletTop * 0.25);
    const midUp2 = Math.min(0.062, filletTop * 0.65);

    const profileLat = [
      (halfW + TRACK_WALL_FILLET_SPEC.innerBaseOffset) * sideSign,
      (halfW + 0.045) * sideSign,
      (halfW + 0.085) * sideSign,
      (halfW + TRACK_WALL_FILLET_SPEC.width + TRACK_WALL_FILLET_SPEC.innerBaseOffset) * sideSign,
      (halfW + TRACK_WALL_FILLET_SPEC.width + TRACK_WALL_FILLET_SPEC.innerBaseOffset) * sideSign,
      (halfW + TRACK_WALL_FILLET_SPEC.outerThickness) * sideSign,
      (halfW + TRACK_WALL_FILLET_SPEC.outerThickness) * sideSign,
    ] as const;
    const profileUp = [0.0, midUp1, midUp2, filletTop, h, h, -0.15] as const;

    const ringBase = i * GUARDRAIL_RING_SIZE;
    for (let p = 0; p < GUARDRAIL_RING_SIZE; p += 1) {
      const vIdx = ringBase + p;
      const v3 = vIdx * 3;
      const lat = profileLat[p]!;
      const upOff = profileUp[p]!;
      vertices[v3] = center.x + rightVec.x * lat + upVec.x * upOff;
      vertices[v3 + 1] = center.y + rightVec.y * lat + upVec.y * upOff;
      vertices[v3 + 2] = center.z + rightVec.z * lat + upVec.z * upOff;

      colors[v3] = col.r;
      colors[v3 + 1] = col.g;
      colors[v3 + 2] = col.b;
    }
  }

  const segTriCount = (m - 1) * GUARDRAIL_RING_SIZE * 2;
  const capTriCount = includeCaps ? 10 : 0;
  const indices = new Uint32Array((segTriCount + capTriCount) * 3);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const outDir = new THREE.Vector3();

  let ptr = 0;
  const pushOriented = (i0: number, i1: number, i2: number, refX: number, refY: number, refZ: number): void => {
    vA.set(vertices[i0 * 3]!, vertices[i0 * 3 + 1]!, vertices[i0 * 3 + 2]!);
    vB.set(vertices[i1 * 3]!, vertices[i1 * 3 + 1]!, vertices[i1 * 3 + 2]!);
    vC.set(vertices[i2 * 3]!, vertices[i2 * 3 + 1]!, vertices[i2 * 3 + 2]!);
    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    nrm.crossVectors(e1, e2);
    outDir.set(
      (vA.x + vB.x + vC.x) / 3 - refX,
      (vA.y + vB.y + vC.y) / 3 - refY,
      (vA.z + vB.z + vC.z) / 3 - refZ,
    );
    if (nrm.dot(outDir) >= 0) {
      indices[ptr++] = i0;
      indices[ptr++] = i1;
      indices[ptr++] = i2;
    } else {
      indices[ptr++] = i0;
      indices[ptr++] = i2;
      indices[ptr++] = i1;
    }
  };

  for (let i = 0; i < m - 1; i += 1) {
    const r0 = i * GUARDRAIL_RING_SIZE;
    const r1 = (i + 1) * GUARDRAIL_RING_SIZE;

    let midX = 0;
    let midY = 0;
    let midZ = 0;
    for (let p = 0; p < GUARDRAIL_RING_SIZE; p += 1) {
      const a3 = (r0 + p) * 3;
      const b3 = (r1 + p) * 3;
      midX += vertices[a3]! + vertices[b3]!;
      midY += vertices[a3 + 1]! + vertices[b3 + 1]!;
      midZ += vertices[a3 + 2]! + vertices[b3 + 2]!;
    }
    const inv = 1 / (GUARDRAIL_RING_SIZE * 2);
    midX *= inv;
    midY *= inv;
    midZ *= inv;

    for (let p = 0; p < GUARDRAIL_RING_SIZE; p += 1) {
      const pNext = (p + 1) % GUARDRAIL_RING_SIZE;
      const a0 = r0 + p;
      const a1 = r0 + pNext;
      const b0 = r1 + p;
      const b1 = r1 + pNext;
      pushOriented(a0, a1, b0, midX, midY, midZ);
      pushOriented(a1, b1, b0, midX, midY, midZ);
    }
  }

  if (includeCaps) {
    const capLocalTris: ReadonlyArray<readonly [number, number, number]> = [
      [0, 1, 6],
      [1, 2, 6],
      [2, 3, 6],
      [3, 5, 6],
      [3, 4, 5],
    ];
    const pushCap = (ringStart: number, outwardDir: Vec3Tuple) => {
      const refDir = new THREE.Vector3(outwardDir[0], outwardDir[1], outwardDir[2]);
      for (const [c0, c1, c2] of capLocalTris) {
        const i0 = ringStart + c0;
        const i1 = ringStart + c1;
        const i2 = ringStart + c2;
        vA.set(vertices[i0 * 3]!, vertices[i0 * 3 + 1]!, vertices[i0 * 3 + 2]!);
        vB.set(vertices[i1 * 3]!, vertices[i1 * 3 + 1]!, vertices[i1 * 3 + 2]!);
        vC.set(vertices[i2 * 3]!, vertices[i2 * 3 + 1]!, vertices[i2 * 3 + 2]!);
        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        nrm.crossVectors(e1, e2);
        if (nrm.dot(refDir) >= 0) {
          indices[ptr++] = i0;
          indices[ptr++] = i1;
          indices[ptr++] = i2;
        } else {
          indices[ptr++] = i0;
          indices[ptr++] = i2;
          indices[ptr++] = i1;
        }
      }
    };
    const tFirst = samples[0]!.tangent;
    const tLast = samples[m - 1]!.tangent;
    pushCap(0, [-tFirst[0], -tFirst[1], -tFirst[2]]);
    pushCap((m - 1) * GUARDRAIL_RING_SIZE, tLast);
  }

  return {
    vertices,
    indices,
    colors,
    ringSize: GUARDRAIL_RING_SIZE,
    ringCount: m,
  };
}

function createChevronBeltTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.fillStyle = '#18181B';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 14;
  for (let y = -32; y < 288; y += 64) {
    ctx.beginPath();
    ctx.moveTo(20, y + 36);
    ctx.lineTo(128, y);
    ctx.lineTo(236, y + 36);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 7);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRoadbedAndKerbGeometry(
  samples: readonly TrackSamplePoint[],
  totalLength: number,
): {
  surfaceGeo: THREE.BufferGeometry;
  kerbGeo: THREE.BufferGeometry;
  guardrailGeo: THREE.BufferGeometry;
} {
  const n = samples.length;

  // 1. Roadbed surface + underside thickness
  const surfPositions: number[] = [];
  const surfUvs: number[] = [];
  const surfIndices: number[] = [];

  for (let i = 0; i < n; i += 1) {
    const s = samples[i]!;
    const halfW = s.width * 0.5;
    const vCoord = s.arcLength / 4.2;

    const lTop = new THREE.Vector3(
      s.position[0] + s.right[0] * halfW,
      s.position[1] + s.right[1] * halfW,
      s.position[2] + s.right[2] * halfW,
    );
    const rTop = new THREE.Vector3(
      s.position[0] - s.right[0] * halfW,
      s.position[1] - s.right[1] * halfW,
      s.position[2] - s.right[2] * halfW,
    );
    const lBot = lTop.clone().addScaledVector(new THREE.Vector3(...s.up), -0.35);
    const rBot = rTop.clone().addScaledVector(new THREE.Vector3(...s.up), -0.35);

    surfPositions.push(
      lTop.x, lTop.y, lTop.z,
      rTop.x, rTop.y, rTop.z,
      lBot.x, lBot.y, lBot.z,
      rBot.x, rBot.y, rBot.z,
    );
    surfUvs.push(0, vCoord, 1, vCoord, 0, vCoord, 1, vCoord);
  }

  for (let i = 0; i < n - 1; i += 1) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // Top face
    surfIndices.push(a, a + 1, b, a + 1, b + 1, b);
    // Underside face
    surfIndices.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
    // Outer left skirt
    surfIndices.push(a, b, a + 2, a + 2, b, b + 2);
    // Outer right skirt
    surfIndices.push(a + 1, a + 3, b + 1, a + 3, b + 3, b + 1);
  }

  const surfaceGeo = new THREE.BufferGeometry();
  surfaceGeo.setAttribute('position', new THREE.Float32BufferAttribute(surfPositions, 3));
  surfaceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(surfUvs, 2));
  surfaceGeo.setIndex(surfIndices);
  surfaceGeo.computeVertexNormals();

  // 2. Red-white MotoGP kerbs on corners & curbs
  const kerbPositions: number[] = [];
  const kerbColors: number[] = [];
  const kerbIndices: number[] = [];
  const kerbW = 0.34;
  const kerbH = 0.05;

  const pushStrip = (
    i: number,
    sideSign: 1 | -1,
    colorHex: number,
  ): void => {
    const s0 = samples[i]!;
    const s1 = samples[i + 1]!;
    const c = new THREE.Color(colorHex);
    const makePair = (s: TrackSamplePoint) => {
      const innerOffset = (s.width * 0.5 - kerbW * 0.35) * sideSign;
      const outerOffset = (s.width * 0.5 + kerbW * 0.65) * sideSign;
      const upVec = new THREE.Vector3(...s.up);
      const rightVec = new THREE.Vector3(...s.right);
      const center = new THREE.Vector3(...s.position);
      const pIn = center.clone().addScaledVector(rightVec, innerOffset).addScaledVector(upVec, 0.015);
      const pOut = center.clone().addScaledVector(rightVec, outerOffset).addScaledVector(upVec, kerbH);
      return [pIn, pOut] as const;
    };

    const [aIn, aOut] = makePair(s0);
    const [bIn, bOut] = makePair(s1);
    const base = kerbPositions.length / 3;
    kerbPositions.push(
      aIn.x, aIn.y, aIn.z,
      aOut.x, aOut.y, aOut.z,
      bIn.x, bIn.y, bIn.z,
      bOut.x, bOut.y, bOut.z,
    );
    for (let k = 0; k < 4; k += 1) {
      kerbColors.push(c.r, c.g, c.b);
    }
    if (sideSign === 1) {
      kerbIndices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    } else {
      kerbIndices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  };

  for (let i = 0; i < n - 1; i += 1) {
    const s = samples[i]!;
    const isRed = i % 2 === 0;
    const color = s.hasKerb ? (isRed ? 0xdc2626 : 0xf8fafc) : isRed ? 0x52525b : 0x71717a;
    pushStrip(i, 1, color);
    pushStrip(i, -1, color);
  }

  const kerbGeo = new THREE.BufferGeometry();
  kerbGeo.setAttribute('position', new THREE.Float32BufferAttribute(kerbPositions, 3));
  kerbGeo.setAttribute('color', new THREE.Float32BufferAttribute(kerbColors, 3));
  kerbGeo.setIndex(kerbIndices);
  kerbGeo.computeVertexNormals();

  // 3. Welded continuous curved-fillet Guardrails (left & right) with color cues for low-guardrail OOB danger zones
  const visualStrips: WeldedGuardrailStrip[] = [];
  for (const sideSign of [1, -1] as const) {
    for (const runSamples of collectGuardrailRuns(samples, sideSign)) {
      const strip = buildWeldedGuardrailStrip(runSamples, sideSign, { includeCaps: false });
      if (strip.vertices.length > 0 && strip.indices.length > 0) {
        visualStrips.push(strip);
      }
    }
  }

  let totalVertFloats = 0;
  let totalIndexCount = 0;
  for (const strip of visualStrips) {
    totalVertFloats += strip.vertices.length;
    totalIndexCount += strip.indices.length;
  }

  const railPositions = new Float32Array(totalVertFloats);
  const railColors = new Float32Array(totalVertFloats);
  const railIndices = new Uint32Array(totalIndexCount);
  let vertFloatOffset = 0;
  let indexOffset = 0;
  for (const strip of visualStrips) {
    const vStart = vertFloatOffset / 3;
    railPositions.set(strip.vertices, vertFloatOffset);
    railColors.set(strip.colors, vertFloatOffset);
    for (let k = 0; k < strip.indices.length; k += 1) {
      railIndices[indexOffset + k] = strip.indices[k]! + vStart;
    }
    vertFloatOffset += strip.vertices.length;
    indexOffset += strip.indices.length;
  }

  const guardrailGeo = new THREE.BufferGeometry();
  guardrailGeo.setAttribute('position', new THREE.BufferAttribute(railPositions, 3));
  guardrailGeo.setAttribute('color', new THREE.BufferAttribute(railColors, 3));
  guardrailGeo.setIndex(new THREE.BufferAttribute(railIndices, 1));
  guardrailGeo.computeVertexNormals();

  void totalLength;
  return { surfaceGeo, kerbGeo, guardrailGeo };
}

function computeBumperPinPositions(
  place: {
    readonly sample: TrackSamplePoint;
    readonly center: THREE.Vector3;
    readonly tangent: THREE.Vector3;
    readonly lateral: THREE.Vector3;
    readonly up: THREE.Vector3;
  },
  obs: TrackObstacle,
): { readonly pinRadius: number; readonly positions: readonly THREE.Vector3[] } {
  const pinCount = obs.count ?? 3;
  const pinRadius = Math.min(0.17, obs.radius ?? 0.17);
  let pattern: ReadonlyArray<readonly [number, number]>;
  if (pinCount <= 1) {
    pattern = [[0.08, 0]];
  } else if (pinCount === 2) {
    pattern = [
      [-0.14, -0.7],
      [0.14, 0.7],
    ];
  } else if (pinCount === 3) {
    pattern = [
      [-0.15, -1.0],
      [0.15, -1.0],
      [0.06, 1.0],
    ];
  } else {
    pattern = [
      [-0.16, -1.1],
      [0.16, -1.1],
      [-0.08, 1.1],
      [0.18, 1.1],
    ];
  }

  const positions = pattern.map(([latFrac, tanOffset]) =>
    place.center
      .clone()
      .addScaledVector(place.lateral, latFrac * place.sample.width)
      .addScaledVector(place.tangent, tanOffset)
      .addScaledVector(place.up, 0.36),
  );
  return { pinRadius, positions };
}

function getObstaclePlacement(
  sampled: SampledTrackData,
  obstacle: TrackObstacle,
): {
  sample: TrackSamplePoint;
  center: THREE.Vector3;
  tangent: THREE.Vector3;
  lateral: THREE.Vector3;
  up: THREE.Vector3;
} {
  const sample = samplePointAtT(sampled, obstacle.t);
  const tangent = new THREE.Vector3(...sample.tangent);
  const lateral = new THREE.Vector3(...sample.right);
  const up = new THREE.Vector3(...sample.up);
  const center = new THREE.Vector3(...sample.position).addScaledVector(
    lateral,
    obstacle.lateralRatio * (sample.width * 0.5),
  );
  return { sample, center, tangent, lateral, up };
}

export function buildTrackVisuals(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
  _theme: StadiumThemeConfig,
): BuiltTrackVisuals {
  const group = new THREE.Group();
  group.name = `track-${blueprint.id}`;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // 1. Track surface, kerbs, guardrails
  const { surfaceGeo, kerbGeo, guardrailGeo } = buildRoadbedAndKerbGeometry(
    sampled.samples,
    sampled.totalLength,
  );
  regGeo(surfaceGeo);
  regGeo(kerbGeo);
  regGeo(guardrailGeo);

  const asphaltTex = createAsphaltTexture();
  if (asphaltTex) {
    textures.push(asphaltTex);
  }

  const asphaltMat = regMat(
    new THREE.MeshStandardMaterial({
      color: asphaltTex ? '#FFFFFF' : '#272930',
      map: asphaltTex,
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
  );
  const kerbMat = regMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );
  const railMat = regMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.35,
      side: THREE.DoubleSide,
    }),
  );

  const surfaceMesh = new THREE.Mesh(surfaceGeo, asphaltMat);
  surfaceMesh.receiveShadow = true;
  surfaceMesh.castShadow = false;
  surfaceMesh.frustumCulled = true;

  const kerbMesh = new THREE.Mesh(kerbGeo, kerbMat);
  kerbMesh.receiveShadow = true;
  kerbMesh.castShadow = false;
  kerbMesh.frustumCulled = true;

  const guardrailMesh = new THREE.Mesh(guardrailGeo, railMat);
  guardrailMesh.receiveShadow = true;
  guardrailMesh.castShadow = false;
  guardrailMesh.frustumCulled = true;

  group.add(surfaceMesh, kerbMesh, guardrailMesh);

  // 1b. Sharp-Corner Racing-Line Entry Wedges (Apex Assist)
  const cornerWedges = detectSharpCornerEntryWedges(sampled, blueprint.obstacles);
  if (cornerWedges.length > 0) {
    const wedgeTex = createCornerWedgeTexture();
    if (wedgeTex) {
      textures.push(wedgeTex);
    }
    const wedgeMat = regMat(
      new THREE.MeshStandardMaterial({
        color: wedgeTex ? '#FFFFFF' : '#DC2626',
        map: wedgeTex,
        roughness: 0.42,
        metalness: 0.12,
      }),
    );
    const wedgeGroup = new THREE.Group();
    wedgeGroup.name = 'corner-entry-wedges';
    for (const wedge of cornerWedges) {
      const prism = buildCornerEntryWedgePrism(sampled, wedge);
      const geo = regGeo(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(prism.vertices, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(prism.uvs, 2));
      geo.setIndex(Array.from(prism.indices));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, wedgeMat);
      mesh.name = `corner-entry-wedge-${wedge.id}`;
      wedgeGroup.add(mesh);
    }
    group.add(wedgeGroup);
  }

  // 2. Start/Finish archway + checkered line
  const sf = sampled.startFinishGate;
  const sfQuat = makeBasisQuaternion(
    new THREE.Vector3(...sf.right),
    new THREE.Vector3(...sf.up),
    new THREE.Vector3(...sf.tangent),
  );
  const sfGroup = new THREE.Group();
  sfGroup.position.set(sf.position[0], sf.position[1], sf.position[2]);
  sfGroup.quaternion.copy(sfQuat);

  const checkTex = createCheckeredFinishTexture();
  if (checkTex) {
    textures.push(checkTex);
  }
  const checkLineMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      map: checkTex,
      roughness: 0.5,
    }),
  );
  const sfCheckStrip = new THREE.Mesh(regGeo(new THREE.BoxGeometry(sf.width, 0.03, 0.9)), checkLineMat);
  sfCheckStrip.position.set(0, 0.02, 0);
  sfGroup.add(sfCheckStrip);

  const gantryMat = regMat(
    new THREE.MeshStandardMaterial({ color: '#DC2626', roughness: 0.35, metalness: 0.3 }),
  );
  const pillarGeo = regGeo(new THREE.BoxGeometry(0.32, 2.8, 0.32));
  const bannerGeo = regGeo(new THREE.BoxGeometry(sf.width + 0.8, 0.55, 0.36));
  const leftPillar = new THREE.Mesh(pillarGeo, gantryMat);
  leftPillar.position.set(sf.width * 0.5 + 0.2, 1.4, 0);
  const rightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  rightPillar.position.set(-sf.width * 0.5 - 0.2, 1.4, 0);
  const topBanner = new THREE.Mesh(bannerGeo, gantryMat);
  topBanner.position.set(0, 2.75, 0);
  sfGroup.add(leftPillar, rightPillar, topBanner);
  group.add(sfGroup);

  // 2b. Downhill Finish Line strip before the conveyor funnel (Qualifying & Final Lap finish)
  const downhillFinish = samplePointAtT(sampled, RACE_PACING_TUNING.downhillFinishGateT);
  const dfQuat = makeBasisQuaternion(
    new THREE.Vector3(...downhillFinish.right),
    new THREE.Vector3(...downhillFinish.up),
    new THREE.Vector3(...downhillFinish.tangent),
  );
  const dfGroup = new THREE.Group();
  dfGroup.name = 'downhill-finish-line';
  dfGroup.position.set(
    downhillFinish.position[0],
    downhillFinish.position[1],
    downhillFinish.position[2],
  );
  dfGroup.quaternion.copy(dfQuat);
  const dfCheckStrip = new THREE.Mesh(
    regGeo(new THREE.BoxGeometry(downhillFinish.width, 0.03, 0.9)),
    checkLineMat,
  );
  dfCheckStrip.position.set(0, 0.02, 0);
  dfGroup.add(dfCheckStrip);
  const dfBannerGeo = regGeo(new THREE.BoxGeometry(downhillFinish.width + 0.8, 0.45, 0.32));
  const dfLeftPillar = new THREE.Mesh(pillarGeo, gantryMat);
  dfLeftPillar.position.set(downhillFinish.width * 0.5 + 0.2, 1.35, 0.56);
  const dfRightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  dfRightPillar.position.set(-downhillFinish.width * 0.5 - 0.2, 1.35, 0.56);
  const dfTopBanner = new THREE.Mesh(dfBannerGeo, gantryMat);
  dfTopBanner.position.set(0, 2.65, 0.56);
  dfGroup.add(dfLeftPillar, dfRightPillar, dfTopBanner);
  group.add(dfGroup);

  // 3. Checkpoint sector gates
  const cpMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#38BDF8',
      emissive: '#0284C7',
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.42,
    }),
  );
  const cpPillarMat = regMat(
    new THREE.MeshStandardMaterial({ color: '#0284C7', roughness: 0.4, metalness: 0.3 }),
  );
  for (const cp of sampled.checkpoints) {
    const cpQuat = makeBasisQuaternion(
      new THREE.Vector3(...cp.right),
      new THREE.Vector3(...cp.up),
      new THREE.Vector3(...cp.tangent),
    );
    const cpGroup = new THREE.Group();
    cpGroup.position.set(cp.position[0], cp.position[1], cp.position[2]);
    cpGroup.quaternion.copy(cpQuat);

    const cpStrip = new THREE.Mesh(
      regGeo(new THREE.BoxGeometry(cp.width * 0.94, 0.025, 0.26)),
      cpMat,
    );
    cpStrip.position.y = 0.015;

    const cpPostGeo = regGeo(new THREE.CylinderGeometry(0.08, 0.1, 1.8, 8));
    const postL = new THREE.Mesh(cpPostGeo, cpPillarMat);
    postL.position.set(cp.width * 0.5 + 0.18, 0.9, 0);
    const postR = new THREE.Mesh(cpPostGeo, cpPillarMat);
    postR.position.set(-cp.width * 0.5 - 0.18, 0.9, 0);
    const crossBar = new THREE.Mesh(
      regGeo(new THREE.BoxGeometry(cp.width + 0.4, 0.12, 0.14)),
      cpPillarMat,
    );
    crossBar.position.set(0, 1.8, 0);
    cpGroup.add(cpStrip, postL, postR, crossBar);
    group.add(cpGroup);
  }

  // 4. Obstacles visuals (including sweeper map for frame sync)
  const sweeperVisuals = new Map<string, THREE.Object3D>();
  const pinMat = regMat(
    new THREE.MeshStandardMaterial({ color: '#EF4444', roughness: 0.3, metalness: 0.2 }),
  );
  const dividerMat = regMat(
    new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.45, metalness: 0.15 }),
  );
  const rumbleMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#F59E0B',
      emissive: '#B45309',
      emissiveIntensity: 0.35,
      roughness: 0.35,
    }),
  );
  const sweeperMat = regMat(
    new THREE.MeshStandardMaterial({ color: '#FACC15', roughness: 0.28, metalness: 0.35 }),
  );

  for (const obs of blueprint.obstacles) {
    const place = getObstaclePlacement(sampled, obs);
    const baseQuat = makeBasisQuaternion(place.lateral, place.up, place.tangent);

    if (obs.type === 'bumper_pins') {
      const { pinRadius, positions } = computeBumperPinPositions(place, obs);
      const pinGeo = regGeo(new THREE.CylinderGeometry(pinRadius, pinRadius * 1.1, 0.72, 12));
      for (const pos of positions) {
        const pinMesh = new THREE.Mesh(pinGeo, pinMat);
        pinMesh.position.copy(pos);
        pinMesh.quaternion.copy(baseQuat);
        group.add(pinMesh);
      }
    } else if (obs.type === 'split_divider') {
      const len = obs.length ?? 6.5;
      const wallGeo = regGeo(new THREE.BoxGeometry(0.42, 0.7, len));
      const noseGeo = regGeo(new THREE.ConeGeometry(0.32, 0.9, 4));
      const wallMesh = new THREE.Mesh(wallGeo, dividerMat);
      wallMesh.position.copy(place.center).addScaledVector(place.up, 0.35);
      wallMesh.quaternion.copy(baseQuat);
      group.add(wallMesh);

      const noseMesh = new THREE.Mesh(noseGeo, pinMat);
      noseMesh.position
        .copy(place.center)
        .addScaledVector(place.tangent, -len * 0.5 - 0.35)
        .addScaledVector(place.up, 0.32);
      noseMesh.quaternion.copy(baseQuat);
      noseMesh.rotateX(-Math.PI / 2);
      group.add(noseMesh);
    } else if (obs.type === 'speed_rumble') {
      const len = obs.length ?? 3.6;
      const stripGeo = regGeo(
        new THREE.BoxGeometry(place.sample.width * 0.55, 0.04, len),
      );
      const stripMesh = new THREE.Mesh(stripGeo, rumbleMat);
      stripMesh.position.copy(place.center).addScaledVector(place.up, 0.025);
      stripMesh.quaternion.copy(baseQuat);
      group.add(stripMesh);
    } else if (obs.type === 'rotating_sweeper') {
      const armLen = (obs.radius ?? 1.15) * 2;
      const sweeperGroup = new THREE.Group();
      sweeperGroup.position.copy(place.center).addScaledVector(place.up, 0.38);
      sweeperGroup.quaternion.copy(baseQuat);

      const hub = new THREE.Mesh(
        regGeo(new THREE.CylinderGeometry(0.2, 0.24, 0.7, 12)),
        pinMat,
      );
      const bar = new THREE.Mesh(regGeo(new THREE.BoxGeometry(armLen, 0.26, 0.16)), sweeperMat);
      sweeperGroup.add(hub, bar);
      group.add(sweeperGroup);
      sweeperVisuals.set(obs.id, sweeperGroup);
    }
  }

  // 5. Conveyor belt, entry funnel, exit drop ramp, and InstancedMesh cleats
  const convSummary = computeConveyorSummary(blueprint, sampled);
  const entry = new THREE.Vector3(...blueprint.conveyor.entryPoint);
  const exit = new THREE.Vector3(...blueprint.conveyor.exitPoint);
  const beltMid = new THREE.Vector3().addVectors(entry, exit).multiplyScalar(0.5);
  const beltQuat = new THREE.Quaternion(...convSummary.beltQuaternion);
  const beltTex = createChevronBeltTexture();
  if (beltTex) {
    textures.push(beltTex);
  }

  const beltMat = regMat(
    new THREE.MeshStandardMaterial({
      color: beltTex ? '#FFFFFF' : '#27272A',
      map: beltTex,
      roughness: 0.65,
      metalness: 0.15,
    }),
  );
  const beltDeck = new THREE.Mesh(
    regGeo(new THREE.BoxGeometry(blueprint.conveyor.width, 0.32, convSummary.beltLength)),
    beltMat,
  );
  beltDeck.position
    .copy(beltMid)
    .addScaledVector(new THREE.Vector3(...convSummary.beltNormal), -0.16);
  beltDeck.quaternion.copy(beltQuat);
  group.add(beltDeck);

  // Translucent conveyor side walls
  const acrylicMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#93C5FD',
      transparent: true,
      opacity: 0.34,
      roughness: 0.2,
      metalness: 0.1,
    }),
  );
  const beltLat = new THREE.Vector3(...convSummary.beltLateral);
  const beltNorm = new THREE.Vector3(...convSummary.beltNormal);
  const wallGeo = regGeo(
    new THREE.BoxGeometry(0.14, blueprint.conveyor.sideWallHeight, convSummary.beltLength),
  );
  for (const sign of [-1, 1] as const) {
    const wall = new THREE.Mesh(wallGeo, acrylicMat);
    wall.position
      .copy(beltMid)
      .addScaledVector(beltLat, sign * (blueprint.conveyor.width * 0.5 + 0.08))
      .addScaledVector(beltNorm, blueprint.conveyor.sideWallHeight * 0.5);
    wall.quaternion.copy(beltQuat);
    group.add(wall);
  }

  // Entry funnel + exit drop ramp visual slabs
  const buildBridgeMesh = (from: THREE.Vector3, to: THREE.Vector3, width: number) => {
    const span = new THREE.Vector3().subVectors(to, from);
    const len = span.length();
    if (len < 0.05) return;
    const frame = buildOrthonormalFrame(span.clone().normalize(), 0);
    const mesh = new THREE.Mesh(
      regGeo(new THREE.BoxGeometry(Math.max(1.2, width - 0.04), 0.28, len + 0.4)),
      regMat(new THREE.MeshStandardMaterial({ color: '#3F3F46', roughness: 0.7 })),
    );
    mesh.position
      .addVectors(from, to)
      .multiplyScalar(0.5)
      .addScaledVector(frame.up, -0.155);
    mesh.quaternion.copy(makeBasisQuaternion(frame.lateral, frame.up, frame.forward));
    group.add(mesh);
  };

  buildBridgeMesh(
    new THREE.Vector3(...sampled.samples[sampled.samples.length - 1]!.position),
    entry,
    blueprint.conveyor.width,
  );
  buildBridgeMesh(
    exit,
    new THREE.Vector3(...sampled.samples[0]!.position),
    Math.max(blueprint.conveyor.width, 2.8),
  );

  // InstancedMesh for kinematic cleats
  const cleatGeo = regGeo(
    new THREE.BoxGeometry(
      blueprint.conveyor.width * 0.92,
      blueprint.conveyor.cleatHeight,
      blueprint.conveyor.cleatDepth,
    ),
  );
  const cleatMat = regMat(
    new THREE.MeshStandardMaterial({ color: '#F59E0B', roughness: 0.35, metalness: 0.25 }),
  );
  const cleatInstanced = new THREE.InstancedMesh(
    cleatGeo,
    cleatMat,
    blueprint.conveyor.cleatCount,
  );
  const dummyMat = new THREE.Matrix4();
  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < blueprint.conveyor.cleatCount; i += 1) {
    dummyMat.compose(entry, beltQuat, dummyScale);
    cleatInstanced.setMatrixAt(i, dummyMat);
  }
  cleatInstanced.instanceMatrix.needsUpdate = true;
  group.add(cleatInstanced);

  const syncVisuals = (state: ConveyorVisualSyncState, dt: number): void => {
    if (beltTex && !state.stopped) {
      beltTex.offset.y = (beltTex.offset.y - state.beltSpeed * dt * 0.16) % 1;
    }

    const count = Math.min(state.cleatTransforms.length, blueprint.conveyor.cleatCount);
    for (let i = 0; i < count; i += 1) {
      const tr = state.cleatTransforms[i]!;
      dummyPos.set(tr.position[0], tr.position[1], tr.position[2]);
      dummyQuat.set(tr.quaternion[0], tr.quaternion[1], tr.quaternion[2], tr.quaternion[3]);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      cleatInstanced.setMatrixAt(i, dummyMat);
    }
    cleatInstanced.instanceMatrix.needsUpdate = true;

    for (const swTr of state.sweeperTransforms) {
      const obj = sweeperVisuals.get(swTr.id);
      if (obj) {
        obj.position.set(swTr.position[0], swTr.position[1], swTr.position[2]);
        obj.quaternion.set(
          swTr.quaternion[0],
          swTr.quaternion[1],
          swTr.quaternion[2],
          swTr.quaternion[3],
        );
      }
    }
  };

  let disposed = false;

  return {
    group,
    syncVisuals,
    dispose() {
      if (disposed) return;
      disposed = true;
      cleatInstanced.dispose();
      for (const g of geometries) {
        g.dispose();
      }
      for (const m of materials) {
        m.dispose();
      }
      for (const t of textures) {
        t.dispose();
      }
      group.clear();
    },
  };
}

export function buildTrackPhysics(
  RAPIER: RapierModule,
  world: RAPIER_NS.World,
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
): BuiltTrackPhysics {
  // 1. Roadbed trimesh collider (continuous smooth surface with FIX_INTERNAL_EDGES to eliminate triangle seam bounces)
  const { vertices, indices } = buildTrackSurfaceVerticesAndIndices(sampled.samples, 0.12);
  const trackBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const trackColliderDesc = RAPIER.ColliderDesc.trimesh(
    vertices,
    indices,
    RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
  )
    .setFriction(WORLD_PHYSICS_TUNING.roadbedDefaultFriction)
    .setRestitution(WORLD_PHYSICS_TUNING.roadbedRestitution);
  const trackCollider = world.createCollider(trackColliderDesc, trackBody);

  // 2. Welded continuous curved-fillet guardrail trimeshes (left & right) with FIX_INTERNAL_EDGES
  // so marbles glide along curved outer walls with zero triangle-edge ghost collisions or snags.
  for (const sideSign of [1, -1] as const) {
    for (const runSamples of collectGuardrailRuns(sampled.samples, sideSign)) {
      const strip = buildWeldedGuardrailStrip(runSamples, sideSign, { includeCaps: true });
      if (strip.vertices.length === 0 || strip.indices.length === 0) continue;
      const railCol = RAPIER.ColliderDesc.trimesh(
        strip.vertices,
        strip.indices,
        RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
      )
        .setFriction(WORLD_PHYSICS_TUNING.guardrailFriction)
        .setRestitution(WORLD_PHYSICS_TUNING.guardrailRestitution);
      world.createCollider(railCol, trackBody);
    }
  }

  // 3. Obstacles (bumper pins, split dividers, rotating sweepers, speed rumbles)
  const sweepers: SweeperRuntime[] = [];
  const rumbles: SpeedRumbleZone[] = [];

  for (const obs of blueprint.obstacles) {
    const place = getObstaclePlacement(sampled, obs);
    const baseQuat = makeBasisQuaternion(place.lateral, place.up, place.tangent);

    if (obs.type === 'bumper_pins') {
      const { pinRadius, positions } = computeBumperPinPositions(place, obs);
      for (const pos of positions) {
        const col = RAPIER.ColliderDesc.cylinder(0.36, pinRadius)
          .setTranslation(pos.x, pos.y, pos.z)
          .setRotation({ x: baseQuat.x, y: baseQuat.y, z: baseQuat.z, w: baseQuat.w })
          .setRestitution(0.68)
          .setFriction(0.06);
        world.createCollider(col, trackBody);
      }
    } else if (obs.type === 'split_divider') {
      const len = obs.length ?? 6.5;
      const wallCenter = place.center.clone().addScaledVector(place.up, 0.35);
      const wallCol = RAPIER.ColliderDesc.cuboid(0.21, 0.35, len * 0.5)
        .setTranslation(wallCenter.x, wallCenter.y, wallCenter.z)
        .setRotation({ x: baseQuat.x, y: baseQuat.y, z: baseQuat.z, w: baseQuat.w })
        .setFriction(0.04)
        .setRestitution(0.2);
      world.createCollider(wallCol, trackBody);

      // Tapered nose cylinder with tiny 6 cm offset breaks dead-center equilibrium cleanly
      const nosePos = place.center
        .clone()
        .addScaledVector(place.tangent, -len * 0.5 - 0.25)
        .addScaledVector(place.lateral, 0.06)
        .addScaledVector(place.up, 0.35);
      const noseCol = RAPIER.ColliderDesc.cylinder(0.35, 0.22)
        .setTranslation(nosePos.x, nosePos.y, nosePos.z)
        .setRotation({ x: baseQuat.x, y: baseQuat.y, z: baseQuat.z, w: baseQuat.w })
        .setRestitution(0.35)
        .setFriction(0.02);
      world.createCollider(noseCol, trackBody);
    } else if (obs.type === 'rotating_sweeper') {
      const armHalf = obs.radius ?? 1.15;
      const origin = place.center.clone().addScaledVector(place.up, MARBLE_RADIUS + 0.14);
      const swBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(origin.x, origin.y, origin.z)
          .setRotation({ x: baseQuat.x, y: baseQuat.y, z: baseQuat.z, w: baseQuat.w }),
      );
      const barCol = RAPIER.ColliderDesc.cuboid(armHalf, 0.13, 0.08)
        .setRestitution(0.45)
        .setFriction(0.05);
      world.createCollider(barCol, swBody);

      sweepers.push({
        id: obs.id,
        body: swBody,
        origin,
        upAxis: place.up.clone().normalize(),
        baseQuat,
        angularSpeed: obs.angularSpeed ?? 2.2,
        angle: 0,
      });
    } else if (obs.type === 'speed_rumble') {
      rumbles.push({
        center: place.center,
        tangent: place.tangent,
        lateral: place.lateral,
        up: place.up,
        halfLength: (obs.length ?? 3.6) * 0.5,
        halfWidth: place.sample.width * 0.3,
        boostAccel: obs.boostAccel ?? CONVEYOR_PHYSICS_TUNING.defaultSpeedRumbleBoostAccel,
      });
    }
  }

  // 4. Conveyor Belt controller
  const conveyor = createConveyorAndObstacleController(
    RAPIER,
    world,
    blueprint,
    sampled,
    sweepers,
    rumbles,
  );

  // 5. Sharp-Corner Racing-Line Entry Wedge colliders (placed last to preserve base track collider ordering)
  const cornerWedges = detectSharpCornerEntryWedges(sampled, blueprint.obstacles);
  for (const wedge of cornerWedges) {
    const prism = buildCornerEntryWedgePrism(sampled, wedge, 'physics');
    const wedgeDesc =
      RAPIER.ColliderDesc.convexHull(prism.vertices) ??
      RAPIER.ColliderDesc.trimesh(prism.vertices, prism.indices);
    wedgeDesc
      .setFriction(0.012)
      .setRestitution(0.03);
    world.createCollider(wedgeDesc, trackBody);
  }

  const oobFloorY = sampled.bounds.min[1] - 4.5;

  return {
    conveyor,
    step(dt, marbleBodies) {
      return conveyor.step(dt, marbleBodies);
    },
    setConveyorStopped(stopped) {
      conveyor.setStopped(stopped);
    },
    isConveyorStopped() {
      return conveyor.isStopped();
    },
    resetConveyor() {
      conveyor.reset();
    },
    setRoadbedFriction(friction) {
      trackCollider.setFriction(friction);
    },
    isOutOfBounds(pos) {
      return pos[1] < oobFloorY;
    },
    isMarbleOnConveyor(pos) {
      return conveyor.isMarbleOnConveyor(pos);
    },
    isMarbleInConveyorZone(pos) {
      return conveyor.isMarbleInConveyorZone(pos);
    },
  };
}
