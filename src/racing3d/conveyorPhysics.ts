import type RAPIER_NS from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONVEYOR_PHYSICS_TUNING } from './physicsTuning';
import { buildOrthonormalFrame } from './trackSpline';
import { MARBLE_RADIUS, type SampledTrackData, type TrackBlueprint, type Vec3Tuple } from './trackTypes';

export type RapierModule = typeof RAPIER_NS;

export interface CleatTransform {
  readonly position: Vec3Tuple;
  readonly quaternion: readonly [number, number, number, number];
}

export interface SweeperTransform {
  readonly id: string;
  readonly position: Vec3Tuple;
  readonly quaternion: readonly [number, number, number, number];
}

export interface ConveyorVisualSyncState {
  readonly phase: number;
  readonly beltSpeed: number;
  readonly stopped: boolean;
  readonly cleatTransforms: readonly CleatTransform[];
  readonly sweeperTransforms: readonly SweeperTransform[];
}

export interface ConveyorGeometrySummary {
  readonly beltDirection: Vec3Tuple;
  readonly beltLateral: Vec3Tuple;
  readonly beltNormal: Vec3Tuple;
  readonly beltLength: number;
  readonly beltQuaternion: readonly [number, number, number, number];
  readonly funnelStart: Vec3Tuple;
  readonly exitEnd: Vec3Tuple;
}

export interface ConveyorPhysicsController {
  readonly summary: ConveyorGeometrySummary;
  step(dt: number, marbleBodies: readonly RAPIER_NS.RigidBody[]): ConveyorVisualSyncState;
  setStopped(stopped: boolean): void;
  isStopped(): boolean;
  reset(): void;
  isMarbleOnConveyor(pos: Vec3Tuple): boolean;
  isMarbleInConveyorZone(pos: Vec3Tuple): boolean;
  getSyncState(): ConveyorVisualSyncState;
}

interface SweeperRuntime {
  readonly id: string;
  readonly body: RAPIER_NS.RigidBody;
  readonly origin: THREE.Vector3;
  readonly upAxis: THREE.Vector3;
  readonly baseQuat: THREE.Quaternion;
  readonly angularSpeed: number;
  angle: number;
}

interface SpeedRumbleZone {
  readonly center: THREE.Vector3;
  readonly tangent: THREE.Vector3;
  readonly lateral: THREE.Vector3;
  readonly up: THREE.Vector3;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly boostAccel: number;
}

function toVec3(t: Vec3Tuple): THREE.Vector3 {
  return new THREE.Vector3(t[0], t[1], t[2]);
}

function makeBasisQuat(
  lateral: THREE.Vector3,
  up: THREE.Vector3,
  forward: THREE.Vector3,
): THREE.Quaternion {
  const mat = new THREE.Matrix4().makeBasis(lateral, up, forward);
  return new THREE.Quaternion().setFromRotationMatrix(mat);
}

function addStaticBridgePlate(
  RAPIER: RapierModule,
  world: RAPIER_NS.World,
  startPos: THREE.Vector3,
  endPos: THREE.Vector3,
  width: number,
  wallHeight: number,
  options: {
    readonly friction: number;
    readonly wallFriction: number;
    readonly addCeiling?: boolean;
    readonly includeWalls?: boolean;
    readonly overlapStart?: number;
    readonly overlapEnd?: number;
  },
): void {
  const overlapStart = options.overlapStart ?? 0.35;
  const overlapEnd = options.overlapEnd ?? 0.35;
  const includeWalls = options.includeWalls ?? true;
  const span = new THREE.Vector3().subVectors(endPos, startPos);
  const length = span.length();
  if (length < 0.05) {
    return;
  }

  const forward = span.clone().normalize();
  const frame = buildOrthonormalFrame(forward, 0);
  const quat = makeBasisQuat(frame.lateral, frame.up, frame.forward);
  const mid = new THREE.Vector3()
    .addVectors(startPos, endPos)
    .multiplyScalar(0.5)
    .addScaledVector(forward, (overlapEnd - overlapStart) * 0.5);
  const halfLen = (length + overlapStart + overlapEnd) * 0.5;

  const thickness = 0.36;
  const floorOffset = frame.up.clone().multiplyScalar(-thickness * 0.5);
  const floorCenter = mid.clone().add(floorOffset);

  const floorBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(floorCenter.x, floorCenter.y, floorCenter.z),
  );
  const floorCollider = RAPIER.ColliderDesc.cuboid(width * 0.5, thickness * 0.5, halfLen)
    .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
    .setFriction(options.friction)
    .setRestitution(0.02);
  world.createCollider(floorCollider, floorBody);

  if (includeWalls) {
    const wallThickness = 0.24;
    const halfSpan = width * 0.5 + wallThickness * 0.45;
    for (const sign of [-1, 1] as const) {
      const wallCenter = mid
        .clone()
        .addScaledVector(frame.lateral, sign * halfSpan)
        .addScaledVector(frame.up, wallHeight * 0.5 - 0.1);
      const wallBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(wallCenter.x, wallCenter.y, wallCenter.z),
      );
      const wallCollider = RAPIER.ColliderDesc.cuboid(
        wallThickness * 0.5,
        wallHeight * 0.5 + 0.1,
        halfLen,
      )
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        .setFriction(options.wallFriction)
        .setRestitution(0.04);
      world.createCollider(wallCollider, wallBody);
    }
  }

  if (options.addCeiling) {
    const ceilCenter = mid.clone().addScaledVector(frame.up, wallHeight + 0.14);
    const ceilBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(ceilCenter.x, ceilCenter.y, ceilCenter.z),
    );
    const ceilCollider = RAPIER.ColliderDesc.cuboid(width * 0.52, 0.12, halfLen)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      .setFriction(0.02)
      .setRestitution(0.0);
    world.createCollider(ceilCollider, ceilBody);
  }
}

export function computeConveyorSummary(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
): ConveyorGeometrySummary {
  const entry = toVec3(blueprint.conveyor.entryPoint);
  const exit = toVec3(blueprint.conveyor.exitPoint);
  const span = new THREE.Vector3().subVectors(exit, entry);
  const beltLength = span.length();
  const beltDir = span.clone().normalize();
  const frame = buildOrthonormalFrame(beltDir, 0);
  const quat = makeBasisQuat(frame.lateral, frame.up, frame.forward);

  const trackEnd = sampled.samples[sampled.samples.length - 1]!.position;
  const trackStart = sampled.samples[0]!.position;

  return {
    beltDirection: [beltDir.x, beltDir.y, beltDir.z],
    beltLateral: [frame.lateral.x, frame.lateral.y, frame.lateral.z],
    beltNormal: [frame.up.x, frame.up.y, frame.up.z],
    beltLength,
    beltQuaternion: [quat.x, quat.y, quat.z, quat.w],
    funnelStart: trackEnd,
    exitEnd: trackStart,
  };
}

export function createConveyorAndObstacleController(
  RAPIER: RapierModule,
  world: RAPIER_NS.World,
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
  sweepers: readonly SweeperRuntime[],
  rumbles: readonly SpeedRumbleZone[],
): ConveyorPhysicsController {
  const summary = computeConveyorSummary(blueprint, sampled);
  const entry = toVec3(blueprint.conveyor.entryPoint);
  const exit = toVec3(blueprint.conveyor.exitPoint);
  const beltDir = toVec3(summary.beltDirection);
  const beltLateral = toVec3(summary.beltLateral);
  const beltNormal = toVec3(summary.beltNormal);
  const beltQuat = new THREE.Quaternion(...summary.beltQuaternion);
  const beltLength = summary.beltLength;
  const beltWidth = blueprint.conveyor.width;
  const effectiveBeltSpeed =
    blueprint.conveyor.beltSpeed * CONVEYOR_PHYSICS_TUNING.beltSpeedMultiplier;

  const trackLastSample = sampled.samples[sampled.samples.length - 1]!;
  const trackFirstSample = sampled.samples[0]!;
  const funnelStart = toVec3(trackLastSample.position);
  const exitEnd = toVec3(trackFirstSample.position);

  // Entry funnel bridging track end -> conveyor entry (recessed slightly so no upward lip catches marbles)
  const funnelWidth = beltWidth;
  const funnelDir = new THREE.Vector3().subVectors(entry, funnelStart).normalize();
  const funnelStartSeated = funnelStart.clone().add(new THREE.Vector3(0, -0.03, 0));
  const funnelEntrySeated = entry.clone().add(new THREE.Vector3(0, -0.02, 0));
  addStaticBridgePlate(RAPIER, world, funnelStartSeated, funnelEntrySeated, funnelWidth, 1.25, {
    friction: CONVEYOR_PHYSICS_TUNING.funnelFriction,
    wallFriction: CONVEYOR_PHYSICS_TUNING.wallFriction,
    overlapStart: 0.12,
    overlapEnd: 0.05,
  });

  // Entry bevel wedge smoothing the angle transition into the inclined conveyor bed
  const bevelStart = entry.clone().addScaledVector(funnelDir, -0.35).add(new THREE.Vector3(0, -0.02, 0));
  const bevelEnd = entry.clone().addScaledVector(beltDir, 0.35);
  addStaticBridgePlate(RAPIER, world, bevelStart, bevelEnd, beltWidth, 0.5, {
    friction: CONVEYOR_PHYSICS_TUNING.funnelFriction,
    wallFriction: CONVEYOR_PHYSICS_TUNING.wallFriction,
    includeWalls: false,
    overlapStart: 0.05,
    overlapEnd: 0.05,
  });

  // Main inclined conveyor bed + side walls + containment ceiling (terminates cleanly at exit)
  addStaticBridgePlate(RAPIER, world, entry, exit, beltWidth, blueprint.conveyor.sideWallHeight, {
    friction: CONVEYOR_PHYSICS_TUNING.beltFriction,
    wallFriction: CONVEYOR_PHYSICS_TUNING.wallFriction,
    addCeiling: true,
    overlapStart: 0.05,
    overlapEnd: 0.0,
  });

  // Covered downward exit drop ramp from conveyor exit -> track start (prevents crest bounce/launch)
  const exitRampWidth = Math.max(beltWidth, 2.8);
  addStaticBridgePlate(RAPIER, world, exit, exitEnd, exitRampWidth, 1.15, {
    friction: CONVEYOR_PHYSICS_TUNING.exitRampFriction,
    wallFriction: CONVEYOR_PHYSICS_TUNING.wallFriction,
    addCeiling: true,
    overlapStart: 0.0,
    overlapEnd: 0.5,
  });

  // Kinematic pusher cleats with submerged return loop & disabled collider when submerged
  const cleatCount = blueprint.conveyor.cleatCount;
  const cleatHeight = blueprint.conveyor.cleatHeight;
  const cleatDepth = blueprint.conveyor.cleatDepth;
  const loopDistance = beltLength + 1.2;

  const cleats: Array<{
    readonly body: RAPIER_NS.RigidBody;
    readonly collider: RAPIER_NS.Collider;
  }> = [];
  const computeCleatPose = (
    uLoop: number,
  ): { pos: THREE.Vector3; quat: THREE.Quaternion; active: boolean } => {
    const u = ((uLoop % 1) + 1) % 1;
    let sAlong: number;
    let normalOffset: number;
    const active = u <= 0.84;

    if (active) {
      const climbT = u / 0.84;
      sAlong = -0.45 + climbT * (beltLength + 0.5);
      normalOffset = cleatHeight * 0.5 + 0.02;
    } else if (u <= 0.89) {
      const retractT = (u - 0.84) / 0.05;
      sAlong = beltLength + 0.05;
      normalOffset = THREE.MathUtils.lerp(cleatHeight * 0.5 + 0.02, -0.75, retractT);
    } else if (u <= 0.96) {
      const returnT = (u - 0.89) / 0.07;
      sAlong = THREE.MathUtils.lerp(beltLength + 0.05, -0.45, returnT);
      normalOffset = -0.75;
    } else {
      const riseT = (u - 0.96) / 0.04;
      sAlong = -0.45;
      normalOffset = THREE.MathUtils.lerp(-0.75, cleatHeight * 0.5 + 0.02, riseT);
    }

    const pos = entry
      .clone()
      .addScaledVector(beltDir, sAlong)
      .addScaledVector(beltNormal, normalOffset);

    return { pos, quat: beltQuat, active };
  };

  for (let i = 0; i < cleatCount; i += 1) {
    const initialPose = computeCleatPose(i / cleatCount);
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(initialPose.pos.x, initialPose.pos.y, initialPose.pos.z)
        .setRotation({
          x: initialPose.quat.x,
          y: initialPose.quat.y,
          z: initialPose.quat.z,
          w: initialPose.quat.w,
        }),
    );
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      beltWidth * 0.46,
      cleatHeight * 0.5,
      cleatDepth * 0.5,
    )
      .setFriction(CONVEYOR_PHYSICS_TUNING.cleatFriction)
      .setRestitution(0.0)
      .setEnabled(initialPose.active);
    const collider = world.createCollider(colliderDesc, body);
    cleats.push({ body, collider });
  }

  let phase = 0;
  let stopped = false;
  let lastSyncState: ConveyorVisualSyncState = {
    phase: 0,
    beltSpeed: effectiveBeltSpeed,
    stopped: false,
    cleatTransforms: cleats.map((_, idx) => {
      const pose = computeCleatPose(idx / cleatCount);
      return {
        position: [pose.pos.x, pose.pos.y, pose.pos.z],
        quaternion: [pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w],
      };
    }),
    sweeperTransforms: sweepers.map((sw) => ({
      id: sw.id,
      position: [sw.origin.x, sw.origin.y, sw.origin.z],
      quaternion: [sw.baseQuat.x, sw.baseQuat.y, sw.baseQuat.z, sw.baseQuat.w],
    })),
  };

  const exitRampVec = new THREE.Vector3().subVectors(exitEnd, exit);
  const exitRampLen = Math.max(0.5, exitRampVec.length());
  const exitRampDir = exitRampVec.clone().normalize();
  const funnelVec = new THREE.Vector3().subVectors(entry, funnelStart);
  const funnelLen = Math.max(0.5, funnelVec.length());

  const tempRel = new THREE.Vector3();
  const tempVel = new THREE.Vector3();
  const rotDelta = new THREE.Quaternion();
  const targetQuat = new THREE.Quaternion();

  const isMarbleOnConveyor = (pos: Vec3Tuple): boolean => {
    tempRel.set(pos[0] - entry.x, pos[1] - entry.y, pos[2] - entry.z);
    const sAlong = tempRel.dot(beltDir);
    const lateral = Math.abs(tempRel.dot(beltLateral));
    const normal = tempRel.dot(beltNormal);
    return (
      sAlong >= -1.2 &&
      sAlong <= beltLength + 0.6 &&
      lateral <= beltWidth * 0.58 &&
      normal >= -0.25 &&
      normal <= blueprint.conveyor.sideWallHeight + 0.4
    );
  };

  const isMarbleInConveyorZone = (pos: Vec3Tuple): boolean => {
    // 1. Main inclined conveyor bed
    tempRel.set(pos[0] - entry.x, pos[1] - entry.y, pos[2] - entry.z);
    const sAlong = tempRel.dot(beltDir);
    const latBelt = Math.abs(tempRel.dot(beltLateral));
    const normBelt = tempRel.dot(beltNormal);
    if (
      sAlong >= -1.2 &&
      sAlong <= beltLength + 0.8 &&
      latBelt <= beltWidth * 0.65 &&
      normBelt >= -0.35 &&
      normBelt <= blueprint.conveyor.sideWallHeight + 0.7
    ) {
      return true;
    }

    // 2. Entry funnel (track end -> conveyor mouth)
    tempRel.set(pos[0] - funnelStart.x, pos[1] - funnelStart.y, pos[2] - funnelStart.z);
    const sFunnel = tempRel.dot(funnelDir);
    const latFunnel = Math.abs(tempRel.dot(beltLateral));
    if (
      sFunnel >= -0.6 &&
      sFunnel <= funnelLen + 0.6 &&
      latFunnel <= funnelWidth * 0.65 &&
      Math.abs(pos[1] - entry.y) < 2.2
    ) {
      return true;
    }

    // 3. Exit drop ramp (conveyor crest -> track start)
    tempRel.set(pos[0] - exit.x, pos[1] - exit.y, pos[2] - exit.z);
    const sExit = tempRel.dot(exitRampDir);
    const latExit = Math.abs(tempRel.dot(beltLateral));
    return (
      sExit >= -0.6 &&
      sExit <= exitRampLen + 0.6 &&
      latExit <= exitRampWidth * 0.68 &&
      Math.abs(pos[1] - exit.y) < 2.6
    );
  };

  const step = (
    dt: number,
    marbleBodies: readonly RAPIER_NS.RigidBody[],
  ): ConveyorVisualSyncState => {
    const applySpeedRumbles = () => {
      for (const marble of marbleBodies) {
        const p = marble.translation();
        for (const rumble of rumbles) {
          tempRel.set(
            p.x - rumble.center.x,
            p.y - rumble.center.y,
            p.z - rumble.center.z,
          );
          const along = Math.abs(tempRel.dot(rumble.tangent));
          const lat = Math.abs(tempRel.dot(rumble.lateral));
          const up = tempRel.dot(rumble.up);
          if (along <= rumble.halfLength && lat <= rumble.halfWidth && up >= -0.2 && up <= 0.75) {
            const impulse = rumble.boostAccel * dt * marble.mass();
            marble.applyImpulse(
              {
                x: rumble.tangent.x * impulse,
                y: rumble.tangent.y * impulse,
                z: rumble.tangent.z * impulse,
              },
              true,
            );
          }
        }
      }
    };

    if (stopped) {
      const cleatTransforms: CleatTransform[] = [];
      for (let i = 0; i < cleats.length; i += 1) {
        const pose = computeCleatPose(phase + i / cleatCount);
        const { body, collider } = cleats[i]!;
        collider.setEnabled(pose.active);
        body.setNextKinematicTranslation({ x: pose.pos.x, y: pose.pos.y, z: pose.pos.z });
        body.setNextKinematicRotation({
          x: pose.quat.x,
          y: pose.quat.y,
          z: pose.quat.z,
          w: pose.quat.w,
        });
        cleatTransforms.push({
          position: [pose.pos.x, pose.pos.y, pose.pos.z],
          quaternion: [pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w],
        });
      }
      applySpeedRumbles();
      lastSyncState = {
        phase,
        beltSpeed: 0,
        stopped: true,
        cleatTransforms,
        sweeperTransforms: lastSyncState.sweeperTransforms,
      };
      return lastSyncState;
    }

    phase = (phase + (effectiveBeltSpeed * dt) / loopDistance) % 1;

    const cleatTransforms: CleatTransform[] = [];
    for (let i = 0; i < cleats.length; i += 1) {
      const pose = computeCleatPose(phase + i / cleatCount);
      const { body, collider } = cleats[i]!;
      collider.setEnabled(pose.active);
      body.setNextKinematicTranslation({ x: pose.pos.x, y: pose.pos.y, z: pose.pos.z });
      body.setNextKinematicRotation({
        x: pose.quat.x,
        y: pose.quat.y,
        z: pose.quat.z,
        w: pose.quat.w,
      });
      cleatTransforms.push({
        position: [pose.pos.x, pose.pos.y, pose.pos.z],
        quaternion: [pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w],
      });
    }

    const sweeperTransforms: SweeperTransform[] = [];
    for (const sw of sweepers) {
      sw.angle += sw.angularSpeed * dt;
      rotDelta.setFromAxisAngle(sw.upAxis, sw.angle);
      targetQuat.copy(rotDelta).multiply(sw.baseQuat);
      sw.body.setNextKinematicRotation({
        x: targetQuat.x,
        y: targetQuat.y,
        z: targetQuat.z,
        w: targetQuat.w,
      });
      sweeperTransforms.push({
        id: sw.id,
        position: [sw.origin.x, sw.origin.y, sw.origin.z],
        quaternion: [targetQuat.x, targetQuat.y, targetQuat.z, targetQuat.w],
      });
    }

    for (const marble of marbleBodies) {
      const p = marble.translation();
      const v = marble.linvel();
      tempVel.set(v.x, v.y, v.z);

      // 1. Entry funnel feed assist (keeps slow marbles feeding smoothly into conveyor mouth)
      tempRel.set(p.x - funnelStart.x, p.y - funnelStart.y, p.z - funnelStart.z);
      const sFunnel = tempRel.dot(funnelDir);
      if (sFunnel >= -2.5 && sFunnel <= funnelLen + 0.5) {
        const latFunnel = Math.abs(tempRel.dot(beltLateral));
        if (latFunnel <= funnelWidth * 0.62 && Math.abs(p.y - entry.y) < 2.2) {
          const forwardSpeed = tempVel.dot(funnelDir);
          if (forwardSpeed < CONVEYOR_PHYSICS_TUNING.funnelMinSpeed) {
            const boost =
              (CONVEYOR_PHYSICS_TUNING.funnelMinSpeed - forwardSpeed) *
              CONVEYOR_PHYSICS_TUNING.funnelBoostGain;
            marble.setLinvel(
              {
                x: v.x + funnelDir.x * boost,
                y: v.y + funnelDir.y * boost,
                z: v.z + funnelDir.z * boost,
              },
              true,
            );
          }
        }
      }

      // 2. Main conveyor surface velocity assist + light bed hold
      tempRel.set(p.x - entry.x, p.y - entry.y, p.z - entry.z);
      const sAlong = tempRel.dot(beltDir);
      const latBelt = Math.abs(tempRel.dot(beltLateral));
      const normBelt = tempRel.dot(beltNormal);

      if (
        sAlong >= -0.6 &&
        sAlong <= beltLength + 0.4 &&
        latBelt <= beltWidth * 0.55 &&
        normBelt >= -0.2 &&
        normBelt <= blueprint.conveyor.sideWallHeight + 0.2
      ) {
        const currentParallel = tempVel.dot(beltDir);
        const targetSpeed = effectiveBeltSpeed;
        const speedDelta =
          (targetSpeed - currentParallel) * Math.min(1, dt * CONVEYOR_PHYSICS_TUNING.beltTrackingGain);
        const pressDown =
          normBelt > MARBLE_RADIUS + 0.14 ? -CONVEYOR_PHYSICS_TUNING.beltPressDownRate * dt : 0;

        marble.setLinvel(
          {
            x: v.x + beltDir.x * speedDelta + beltNormal.x * pressDown,
            y: v.y + beltDir.y * speedDelta + beltNormal.y * pressDown,
            z: v.z + beltDir.z * speedDelta + beltNormal.z * pressDown,
          },
          true,
        );
      }

      // 3. Exit crest & drop ramp release assist
      tempRel.set(p.x - exit.x, p.y - exit.y, p.z - exit.z);
      const sExit = tempRel.dot(exitRampDir);
      const latExit = Math.abs(tempRel.dot(beltLateral));
      if (sExit >= -0.35 && sExit <= exitRampLen * 0.65 && latExit <= beltWidth * 0.65) {
        if (Math.abs(p.y - exit.y) < 2.2) {
          const exitSpeed = tempVel.dot(exitRampDir);
          if (exitSpeed < CONVEYOR_PHYSICS_TUNING.exitMinSpeed) {
            const nudge =
              (CONVEYOR_PHYSICS_TUNING.exitMinSpeed - exitSpeed) *
              CONVEYOR_PHYSICS_TUNING.exitBoostGain;
            marble.setLinvel(
              {
                x: v.x + exitRampDir.x * nudge,
                y: v.y + exitRampDir.y * nudge,
                z: v.z + exitRampDir.z * nudge,
              },
              true,
            );
          }
        }
      }

    }

    applySpeedRumbles();

    lastSyncState = {
      phase,
      beltSpeed: effectiveBeltSpeed,
      stopped: false,
      cleatTransforms,
      sweeperTransforms,
    };
    return lastSyncState;
  };

  return {
    summary,
    step,
    setStopped(nextStopped) {
      stopped = nextStopped;
      if (stopped) {
        lastSyncState = {
          ...lastSyncState,
          beltSpeed: 0,
          stopped: true,
        };
      } else {
        lastSyncState = {
          ...lastSyncState,
          beltSpeed: effectiveBeltSpeed,
          stopped: false,
        };
      }
    },
    isStopped() {
      return stopped;
    },
    reset() {
      phase = 0;
      stopped = false;
      const cleatTransforms: CleatTransform[] = [];
      for (let i = 0; i < cleats.length; i += 1) {
        const pose = computeCleatPose(i / cleatCount);
        const { body, collider } = cleats[i]!;
        collider.setEnabled(pose.active);
        body.setTranslation({ x: pose.pos.x, y: pose.pos.y, z: pose.pos.z }, true);
        body.setRotation({
          x: pose.quat.x,
          y: pose.quat.y,
          z: pose.quat.z,
          w: pose.quat.w,
        }, true);
        body.setNextKinematicTranslation({ x: pose.pos.x, y: pose.pos.y, z: pose.pos.z });
        body.setNextKinematicRotation({
          x: pose.quat.x,
          y: pose.quat.y,
          z: pose.quat.z,
          w: pose.quat.w,
        });
        cleatTransforms.push({
          position: [pose.pos.x, pose.pos.y, pose.pos.z],
          quaternion: [pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w],
        });
      }
      const sweeperTransforms: SweeperTransform[] = [];
      for (const sw of sweepers) {
        sw.angle = 0;
        sw.body.setRotation({
          x: sw.baseQuat.x,
          y: sw.baseQuat.y,
          z: sw.baseQuat.z,
          w: sw.baseQuat.w,
        }, true);
        sw.body.setNextKinematicRotation({
          x: sw.baseQuat.x,
          y: sw.baseQuat.y,
          z: sw.baseQuat.z,
          w: sw.baseQuat.w,
        });
        sweeperTransforms.push({
          id: sw.id,
          position: [sw.origin.x, sw.origin.y, sw.origin.z],
          quaternion: [sw.baseQuat.x, sw.baseQuat.y, sw.baseQuat.z, sw.baseQuat.w],
        });
      }
      lastSyncState = {
        phase: 0,
        beltSpeed: effectiveBeltSpeed,
        stopped: false,
        cleatTransforms,
        sweeperTransforms,
      };
    },
    isMarbleOnConveyor,
    isMarbleInConveyorZone,
    getSyncState() {
      return lastSyncState;
    },
  };
}

export type { SweeperRuntime, SpeedRumbleZone };
