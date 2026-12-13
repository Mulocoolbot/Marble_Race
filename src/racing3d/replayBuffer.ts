import type { CountryCode } from '../types/tournament';
import type { Vec3Tuple } from './trackTypes';

export type QuatTuple = readonly [number, number, number, number];

export interface ReplayMarblePose {
  readonly position: Vec3Tuple;
  readonly quaternion: QuatTuple;
  readonly visible: boolean;
  readonly speed: number;
}

export interface ReplayEmergencyPose {
  readonly active: boolean;
  readonly position: Vec3Tuple | null;
  readonly quaternion: QuatTuple | null;
}

export interface ReplayGatePose {
  readonly position: Vec3Tuple;
  readonly quaternion: QuatTuple;
}

export interface ReplayFrame {
  readonly simTimeSec: number;
  readonly marbles: Readonly<Record<CountryCode, ReplayMarblePose>>;
  readonly emergency: ReplayEmergencyPose;
  readonly startGate: ReplayGatePose;
}

export interface ReplayBuffer {
  push(frame: ReplayFrame): void;
  beginCaptureFrame(
    simTimeSec: number,
    gatePx: number,
    gatePy: number,
    gatePz: number,
    gateQx: number,
    gateQy: number,
    gateQz: number,
    gateQw: number,
    emActive: boolean,
    emPx: number,
    emPy: number,
    emPz: number,
    emQx: number,
    emQy: number,
    emQz: number,
    emQw: number,
    hasEmPos: boolean,
    hasEmQuat: boolean,
  ): void;
  writeCaptureMarble(
    code: CountryCode,
    visible: boolean,
    px: number,
    py: number,
    pz: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    speed: number,
  ): void;
  endCaptureFrame(): void;
  clear(): void;
  size(): number;
  capacity(): number;
  getOldestTimeSec(): number | null;
  getLatestTimeSec(): number | null;
  getDurationSec(): number;
  getOrderedFrames(): readonly ReplayFrame[];
  sampleAtTime(simTimeSec: number): ReplayFrame | null;
  sampleAtTimeScratch(simTimeSec: number): ReplayFrame | null;
  sampleByProgress(progress01: number): ReplayFrame | null;
  getPreIncidentStartTime(incidentSimTimeSec: number, preRollSec?: number): number | null;
  samplePreIncident(incidentSimTimeSec: number, preRollSec?: number): ReplayFrame | null;
  pinTimeWindow(minSimTimeSec: number, maxSimTimeSec: number): number;
  samplePinnedScratch(simTimeSec: number): ReplayFrame | null;
  clearPinnedWindow(): void;
  getBackingByteLength(): number;
}

export const REPLAY_CAPTURE_HZ = 30;
export const REPLAY_TARGET_DURATION_SEC = 25;
export const REPLAY_CAPTURE_INTERVAL_SEC = 1 / REPLAY_CAPTURE_HZ;
export const DEFAULT_REPLAY_BUFFER_CAPACITY = REPLAY_CAPTURE_HZ * REPLAY_TARGET_DURATION_SEC;
export const DEFAULT_PRE_INCIDENT_ROLL_SEC = 10;

const INITIAL_MARBLE_CAPACITY = 32;
const PIN_CAPACITY = 64;
const HEADER_FLOATS = 17;
const MARBLE_FLOATS = 9;
const STATE_ABSENT = 0;
const STATE_HIDDEN = 1;
const STATE_VISIBLE = 2;

type MutableVec3 = [number, number, number];
type MutableQuat = [number, number, number, number];

interface MutableMarblePose {
  position: MutableVec3;
  quaternion: MutableQuat;
  visible: boolean;
  speed: number;
}

function slerpQuatInto(
  out: MutableQuat,
  ax: number,
  ay: number,
  az: number,
  aw: number,
  bxIn: number,
  byIn: number,
  bzIn: number,
  bwIn: number,
  t: number,
): void {
  let bx = bxIn;
  let by = byIn;
  let bz = bzIn;
  let bw = bwIn;

  let cosHalfTheta = ax * bx + ay * by + az * bz + aw * bw;
  if (cosHalfTheta < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
    cosHalfTheta = -cosHalfTheta;
  }

  if (cosHalfTheta >= 0.9995) {
    const nx = ax + (bx - ax) * t;
    const ny = ay + (by - ay) * t;
    const nz = az + (bz - az) * t;
    const nw = aw + (bw - aw) * t;
    const len = Math.hypot(nx, ny, nz, nw) || 1;
    out[0] = nx / len;
    out[1] = ny / len;
    out[2] = nz / len;
    out[3] = nw / len;
    return;
  }

  const clampedCos = Math.min(1, Math.max(-1, cosHalfTheta));
  const halfTheta = Math.acos(clampedCos);
  const sinHalfTheta = Math.sqrt(Math.max(1e-8, 1 - clampedCos * clampedCos));
  const ratioA = Math.sin((1 - t) * halfTheta) / sinHalfTheta;
  const ratioB = Math.sin(t * halfTheta) / sinHalfTheta;

  out[0] = ax * ratioA + bx * ratioB;
  out[1] = ay * ratioA + by * ratioB;
  out[2] = az * ratioA + bz * ratioB;
  out[3] = aw * ratioA + bw * ratioB;
}

function slerpQuatRaw(
  ax: number,
  ay: number,
  az: number,
  aw: number,
  bxIn: number,
  byIn: number,
  bzIn: number,
  bwIn: number,
  t: number,
): QuatTuple {
  const out: MutableQuat = [0, 0, 0, 1];
  slerpQuatInto(out, ax, ay, az, aw, bxIn, byIn, bzIn, bwIn, t);
  return out;
}

function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function createReplayBuffer(
  capacity = DEFAULT_REPLAY_BUFFER_CAPACITY,
): ReplayBuffer {
  const maxFrames = Math.max(2, Math.floor(capacity));
  let marbleCapacity = INITIAL_MARBLE_CAPACITY;
  let frameStride = HEADER_FLOATS + marbleCapacity * MARBLE_FLOATS;
  const timestamps = new Float64Array(maxFrames);
  let data = new Float32Array(maxFrames * frameStride);

  // Pre-allocated pin window for zero-GC Photo-Finish VAR playback
  const pinnedTimestamps = new Float64Array(PIN_CAPACITY);
  let pinnedData = new Float32Array(PIN_CAPACITY * frameStride);
  let pinnedCount = 0;

  let head = 0;
  let count = 0;
  let captureActive = false;
  let captureBase = 0;
  const codeToSlot = new Map<CountryCode, number>();
  const slotToCode: CountryCode[] = [];

  // Pre-allocated scratch structures for zero-GC 60Hz sampling
  const scratchGatePos: MutableVec3 = [0, 0, 0];
  const scratchGateQuat: MutableQuat = [0, 0, 0, 1];
  const scratchEmergencyPos: MutableVec3 = [0, 0, 0];
  const scratchEmergencyQuat: MutableQuat = [0, 0, 0, 1];
  const scratchEmergency: {
    active: boolean;
    position: Vec3Tuple | null;
    quaternion: QuatTuple | null;
  } = {
    active: false,
    position: null,
    quaternion: null,
  };
  const scratchGate: ReplayGatePose = {
    position: scratchGatePos,
    quaternion: scratchGateQuat,
  };
  const scratchMarbles: Record<CountryCode, ReplayMarblePose> = {};
  const scratchPosePool: MutableMarblePose[] = Array.from({ length: INITIAL_MARBLE_CAPACITY }, () => ({
    position: [0, 0, 0],
    quaternion: [0, 0, 0, 1],
    visible: false,
    speed: 0,
  }));
  const scratchFrame: {
    simTimeSec: number;
    marbles: Record<CountryCode, ReplayMarblePose>;
    emergency: ReplayEmergencyPose;
    startGate: ReplayGatePose;
  } = {
    simTimeSec: 0,
    marbles: scratchMarbles,
    emergency: scratchEmergency,
    startGate: scratchGate,
  };

  const getRawSlot = (orderedIdx: number): number => {
    const start = count < maxFrames ? 0 : head;
    return (start + orderedIdx) % maxFrames;
  };

  const ensureMarbleCapacity = (requiredSlots: number): void => {
    if (requiredSlots <= marbleCapacity) return;
    let nextCap = marbleCapacity;
    while (nextCap < requiredSlots) {
      nextCap *= 2;
    }
    const nextStride = HEADER_FLOATS + nextCap * MARBLE_FLOATS;
    const nextData = new Float32Array(maxFrames * nextStride);
    for (let i = 0; i < count; i += 1) {
      const rawIdx = getRawSlot(i);
      const srcOffset = rawIdx * frameStride;
      const dstOffset = rawIdx * nextStride;
      nextData.set(data.subarray(srcOffset, srcOffset + frameStride), dstOffset);
    }

    const nextPinnedData = new Float32Array(PIN_CAPACITY * nextStride);
    for (let i = 0; i < pinnedCount; i += 1) {
      const srcOffset = i * frameStride;
      const dstOffset = i * nextStride;
      nextPinnedData.set(pinnedData.subarray(srcOffset, srcOffset + frameStride), dstOffset);
    }

    while (scratchPosePool.length < nextCap) {
      scratchPosePool.push({
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
        visible: false,
        speed: 0,
      });
    }

    marbleCapacity = nextCap;
    frameStride = nextStride;
    data = nextData;
    pinnedData = nextPinnedData;
  };

  const registerMarbleCode = (code: CountryCode): number => {
    const existing = codeToSlot.get(code);
    if (existing !== undefined) return existing;
    const nextIdx = slotToCode.length;
    ensureMarbleCapacity(nextIdx + 1);
    codeToSlot.set(code, nextIdx);
    slotToCode.push(code);
    scratchMarbles[code] = scratchPosePool[nextIdx]!;
    return nextIdx;
  };

  const readSingleFrameFrom = (
    tsArray: Float64Array,
    buf: Float32Array,
    rawIdx: number,
  ): ReplayFrame => {
    const base = rawIdx * frameStride;
    const startGate: ReplayGatePose = {
      position: [buf[base]!, buf[base + 1]!, buf[base + 2]!],
      quaternion: [buf[base + 3]!, buf[base + 4]!, buf[base + 5]!, buf[base + 6]!],
    };

    const emActive = buf[base + 7]! > 0.5;
    const emHasPos = buf[base + 8]! > 0.5;
    const emHasQuat = buf[base + 9]! > 0.5;
    const emergency: ReplayEmergencyPose = {
      active: emActive,
      position: emHasPos ? [buf[base + 10]!, buf[base + 11]!, buf[base + 12]!] : null,
      quaternion: emHasQuat
        ? [buf[base + 13]!, buf[base + 14]!, buf[base + 15]!, buf[base + 16]!]
        : null,
    };

    const marbles: Record<CountryCode, ReplayMarblePose> = {};
    for (let m = 0; m < slotToCode.length; m += 1) {
      const mBase = base + HEADER_FLOATS + m * MARBLE_FLOATS;
      const state = buf[mBase]!;
      if (state === STATE_ABSENT) continue;
      marbles[slotToCode[m]!] = {
        position: [buf[mBase + 1]!, buf[mBase + 2]!, buf[mBase + 3]!],
        quaternion: [buf[mBase + 4]!, buf[mBase + 5]!, buf[mBase + 6]!, buf[mBase + 7]!],
        visible: state === STATE_VISIBLE,
        speed: buf[mBase + 8]!,
      };
    }

    return {
      simTimeSec: tsArray[rawIdx]!,
      marbles,
      emergency,
      startGate,
    };
  };

  const readInterpolatedFrameFrom = (
    tsArray: Float64Array,
    buf: Float32Array,
    rawA: number,
    rawB: number,
    t: number,
  ): ReplayFrame => {
    if (t <= 0) return readSingleFrameFrom(tsArray, buf, rawA);
    if (t >= 1) return readSingleFrameFrom(tsArray, buf, rawB);

    const baseA = rawA * frameStride;
    const baseB = rawB * frameStride;

    const startGate: ReplayGatePose = {
      position: [
        lerpScalar(buf[baseA]!, buf[baseB]!, t),
        lerpScalar(buf[baseA + 1]!, buf[baseB + 1]!, t),
        lerpScalar(buf[baseA + 2]!, buf[baseB + 2]!, t),
      ],
      quaternion: slerpQuatRaw(
        buf[baseA + 3]!,
        buf[baseA + 4]!,
        buf[baseA + 5]!,
        buf[baseA + 6]!,
        buf[baseB + 3]!,
        buf[baseB + 4]!,
        buf[baseB + 5]!,
        buf[baseB + 6]!,
        t,
      ),
    };

    const emActiveA = buf[baseA + 7]! > 0.5;
    const emActiveB = buf[baseB + 7]! > 0.5;
    const emHasPosA = buf[baseA + 8]! > 0.5;
    const emHasPosB = buf[baseB + 8]! > 0.5;
    const emHasQuatA = buf[baseA + 9]! > 0.5;
    const emHasQuatB = buf[baseB + 9]! > 0.5;

    let emergency: ReplayEmergencyPose;
    if (emActiveA && emActiveB && emHasPosA && emHasPosB) {
      emergency = {
        active: true,
        position: [
          lerpScalar(buf[baseA + 10]!, buf[baseB + 10]!, t),
          lerpScalar(buf[baseA + 11]!, buf[baseB + 11]!, t),
          lerpScalar(buf[baseA + 12]!, buf[baseB + 12]!, t),
        ],
        quaternion:
          emHasQuatA && emHasQuatB
            ? slerpQuatRaw(
                buf[baseA + 13]!,
                buf[baseA + 14]!,
                buf[baseA + 15]!,
                buf[baseA + 16]!,
                buf[baseB + 13]!,
                buf[baseB + 14]!,
                buf[baseB + 15]!,
                buf[baseB + 16]!,
                t,
              )
            : emHasQuatB
              ? [buf[baseB + 13]!, buf[baseB + 14]!, buf[baseB + 15]!, buf[baseB + 16]!]
              : emHasQuatA
                ? [buf[baseA + 13]!, buf[baseA + 14]!, buf[baseA + 15]!, buf[baseA + 16]!]
                : null,
      };
    } else {
      const pickBase = t < 0.5 ? baseA : baseB;
      const pickActive = buf[pickBase + 7]! > 0.5;
      const pickHasPos = buf[pickBase + 8]! > 0.5;
      const pickHasQuat = buf[pickBase + 9]! > 0.5;
      emergency = {
        active: pickActive,
        position: pickHasPos
          ? [buf[pickBase + 10]!, buf[pickBase + 11]!, buf[pickBase + 12]!]
          : null,
        quaternion: pickHasQuat
          ? [buf[pickBase + 13]!, buf[pickBase + 14]!, buf[pickBase + 15]!, buf[pickBase + 16]!]
          : null,
      };
    }

    const marbles: Record<CountryCode, ReplayMarblePose> = {};
    for (let m = 0; m < slotToCode.length; m += 1) {
      const mBaseA = baseA + HEADER_FLOATS + m * MARBLE_FLOATS;
      const mBaseB = baseB + HEADER_FLOATS + m * MARBLE_FLOATS;
      const stateA = buf[mBaseA]!;
      const stateB = buf[mBaseB]!;
      if (stateA === STATE_ABSENT && stateB === STATE_ABSENT) continue;

      if (stateA === STATE_VISIBLE && stateB === STATE_VISIBLE) {
        marbles[slotToCode[m]!] = {
          position: [
            lerpScalar(buf[mBaseA + 1]!, buf[mBaseB + 1]!, t),
            lerpScalar(buf[mBaseA + 2]!, buf[mBaseB + 2]!, t),
            lerpScalar(buf[mBaseA + 3]!, buf[mBaseB + 3]!, t),
          ],
          quaternion: slerpQuatRaw(
            buf[mBaseA + 4]!,
            buf[mBaseA + 5]!,
            buf[mBaseA + 6]!,
            buf[mBaseA + 7]!,
            buf[mBaseB + 4]!,
            buf[mBaseB + 5]!,
            buf[mBaseB + 6]!,
            buf[mBaseB + 7]!,
            t,
          ),
          visible: true,
          speed: lerpScalar(buf[mBaseA + 8]!, buf[mBaseB + 8]!, t),
        };
      } else {
        const pickM = stateA !== STATE_ABSENT && (stateB === STATE_ABSENT || t < 0.5) ? mBaseA : mBaseB;
        marbles[slotToCode[m]!] = {
          position: [buf[pickM + 1]!, buf[pickM + 2]!, buf[pickM + 3]!],
          quaternion: [buf[pickM + 4]!, buf[pickM + 5]!, buf[pickM + 6]!, buf[pickM + 7]!],
          visible: buf[pickM]! === STATE_VISIBLE,
          speed: buf[pickM + 8]!,
        };
      }
    }

    return {
      simTimeSec: lerpScalar(tsArray[rawA]!, tsArray[rawB]!, t),
      marbles,
      emergency,
      startGate,
    };
  };

  const readSingleIntoScratch = (
    tsArray: Float64Array,
    buf: Float32Array,
    rawIdx: number,
  ): ReplayFrame => {
    const base = rawIdx * frameStride;
    scratchFrame.simTimeSec = tsArray[rawIdx]!;
    scratchGatePos[0] = buf[base]!;
    scratchGatePos[1] = buf[base + 1]!;
    scratchGatePos[2] = buf[base + 2]!;
    scratchGateQuat[0] = buf[base + 3]!;
    scratchGateQuat[1] = buf[base + 4]!;
    scratchGateQuat[2] = buf[base + 5]!;
    scratchGateQuat[3] = buf[base + 6]!;

    scratchEmergency.active = buf[base + 7]! > 0.5;
    if (buf[base + 8]! > 0.5) {
      scratchEmergencyPos[0] = buf[base + 10]!;
      scratchEmergencyPos[1] = buf[base + 11]!;
      scratchEmergencyPos[2] = buf[base + 12]!;
      scratchEmergency.position = scratchEmergencyPos;
    } else {
      scratchEmergency.position = null;
    }
    if (buf[base + 9]! > 0.5) {
      scratchEmergencyQuat[0] = buf[base + 13]!;
      scratchEmergencyQuat[1] = buf[base + 14]!;
      scratchEmergencyQuat[2] = buf[base + 15]!;
      scratchEmergencyQuat[3] = buf[base + 16]!;
      scratchEmergency.quaternion = scratchEmergencyQuat;
    } else {
      scratchEmergency.quaternion = null;
    }

    for (let m = 0; m < slotToCode.length; m += 1) {
      const pose = scratchPosePool[m]!;
      const mBase = base + HEADER_FLOATS + m * MARBLE_FLOATS;
      const state = buf[mBase]!;
      if (state === STATE_ABSENT) {
        pose.visible = false;
        continue;
      }
      pose.visible = state === STATE_VISIBLE;
      pose.position[0] = buf[mBase + 1]!;
      pose.position[1] = buf[mBase + 2]!;
      pose.position[2] = buf[mBase + 3]!;
      pose.quaternion[0] = buf[mBase + 4]!;
      pose.quaternion[1] = buf[mBase + 5]!;
      pose.quaternion[2] = buf[mBase + 6]!;
      pose.quaternion[3] = buf[mBase + 7]!;
      pose.speed = buf[mBase + 8]!;
    }

    return scratchFrame;
  };

  const readInterpolatedIntoScratch = (
    tsArray: Float64Array,
    buf: Float32Array,
    rawA: number,
    rawB: number,
    t: number,
  ): ReplayFrame => {
    if (t <= 0) return readSingleIntoScratch(tsArray, buf, rawA);
    if (t >= 1) return readSingleIntoScratch(tsArray, buf, rawB);

    const baseA = rawA * frameStride;
    const baseB = rawB * frameStride;
    scratchFrame.simTimeSec = lerpScalar(tsArray[rawA]!, tsArray[rawB]!, t);

    scratchGatePos[0] = lerpScalar(buf[baseA]!, buf[baseB]!, t);
    scratchGatePos[1] = lerpScalar(buf[baseA + 1]!, buf[baseB + 1]!, t);
    scratchGatePos[2] = lerpScalar(buf[baseA + 2]!, buf[baseB + 2]!, t);
    slerpQuatInto(
      scratchGateQuat,
      buf[baseA + 3]!,
      buf[baseA + 4]!,
      buf[baseA + 5]!,
      buf[baseA + 6]!,
      buf[baseB + 3]!,
      buf[baseB + 4]!,
      buf[baseB + 5]!,
      buf[baseB + 6]!,
      t,
    );

    const emActiveA = buf[baseA + 7]! > 0.5;
    const emActiveB = buf[baseB + 7]! > 0.5;
    const emHasPosA = buf[baseA + 8]! > 0.5;
    const emHasPosB = buf[baseB + 8]! > 0.5;
    const emHasQuatA = buf[baseA + 9]! > 0.5;
    const emHasQuatB = buf[baseB + 9]! > 0.5;

    if (emActiveA && emActiveB && emHasPosA && emHasPosB) {
      scratchEmergency.active = true;
      scratchEmergencyPos[0] = lerpScalar(buf[baseA + 10]!, buf[baseB + 10]!, t);
      scratchEmergencyPos[1] = lerpScalar(buf[baseA + 11]!, buf[baseB + 11]!, t);
      scratchEmergencyPos[2] = lerpScalar(buf[baseA + 12]!, buf[baseB + 12]!, t);
      scratchEmergency.position = scratchEmergencyPos;
      if (emHasQuatA && emHasQuatB) {
        slerpQuatInto(
          scratchEmergencyQuat,
          buf[baseA + 13]!,
          buf[baseA + 14]!,
          buf[baseA + 15]!,
          buf[baseA + 16]!,
          buf[baseB + 13]!,
          buf[baseB + 14]!,
          buf[baseB + 15]!,
          buf[baseB + 16]!,
          t,
        );
        scratchEmergency.quaternion = scratchEmergencyQuat;
      } else if (emHasQuatB || emHasQuatA) {
        const qb = emHasQuatB ? baseB : baseA;
        scratchEmergencyQuat[0] = buf[qb + 13]!;
        scratchEmergencyQuat[1] = buf[qb + 14]!;
        scratchEmergencyQuat[2] = buf[qb + 15]!;
        scratchEmergencyQuat[3] = buf[qb + 16]!;
        scratchEmergency.quaternion = scratchEmergencyQuat;
      } else {
        scratchEmergency.quaternion = null;
      }
    } else {
      const pickBase = t < 0.5 ? baseA : baseB;
      scratchEmergency.active = buf[pickBase + 7]! > 0.5;
      if (buf[pickBase + 8]! > 0.5) {
        scratchEmergencyPos[0] = buf[pickBase + 10]!;
        scratchEmergencyPos[1] = buf[pickBase + 11]!;
        scratchEmergencyPos[2] = buf[pickBase + 12]!;
        scratchEmergency.position = scratchEmergencyPos;
      } else {
        scratchEmergency.position = null;
      }
      if (buf[pickBase + 9]! > 0.5) {
        scratchEmergencyQuat[0] = buf[pickBase + 13]!;
        scratchEmergencyQuat[1] = buf[pickBase + 14]!;
        scratchEmergencyQuat[2] = buf[pickBase + 15]!;
        scratchEmergencyQuat[3] = buf[pickBase + 16]!;
        scratchEmergency.quaternion = scratchEmergencyQuat;
      } else {
        scratchEmergency.quaternion = null;
      }
    }

    for (let m = 0; m < slotToCode.length; m += 1) {
      const pose = scratchPosePool[m]!;
      const mBaseA = baseA + HEADER_FLOATS + m * MARBLE_FLOATS;
      const mBaseB = baseB + HEADER_FLOATS + m * MARBLE_FLOATS;
      const stateA = buf[mBaseA]!;
      const stateB = buf[mBaseB]!;
      if (stateA === STATE_ABSENT && stateB === STATE_ABSENT) {
        pose.visible = false;
        continue;
      }

      if (stateA === STATE_VISIBLE && stateB === STATE_VISIBLE) {
        pose.visible = true;
        pose.position[0] = lerpScalar(buf[mBaseA + 1]!, buf[mBaseB + 1]!, t);
        pose.position[1] = lerpScalar(buf[mBaseA + 2]!, buf[mBaseB + 2]!, t);
        pose.position[2] = lerpScalar(buf[mBaseA + 3]!, buf[mBaseB + 3]!, t);
        slerpQuatInto(
          pose.quaternion,
          buf[mBaseA + 4]!,
          buf[mBaseA + 5]!,
          buf[mBaseA + 6]!,
          buf[mBaseA + 7]!,
          buf[mBaseB + 4]!,
          buf[mBaseB + 5]!,
          buf[mBaseB + 6]!,
          buf[mBaseB + 7]!,
          t,
        );
        pose.speed = lerpScalar(buf[mBaseA + 8]!, buf[mBaseB + 8]!, t);
      } else {
        const pickM = stateA !== STATE_ABSENT && (stateB === STATE_ABSENT || t < 0.5) ? mBaseA : mBaseB;
        pose.visible = buf[pickM]! === STATE_VISIBLE;
        pose.position[0] = buf[pickM + 1]!;
        pose.position[1] = buf[pickM + 2]!;
        pose.position[2] = buf[pickM + 3]!;
        pose.quaternion[0] = buf[pickM + 4]!;
        pose.quaternion[1] = buf[pickM + 5]!;
        pose.quaternion[2] = buf[pickM + 6]!;
        pose.quaternion[3] = buf[pickM + 7]!;
        pose.speed = buf[pickM + 8]!;
      }
    }

    return scratchFrame;
  };

  const findBracketIndices = (
    simTimeSec: number,
    totalCount: number,
    resolveRaw: (orderedIdx: number) => number,
    tsArray: Float64Array,
  ): { readonly rawA: number; readonly rawB: number; readonly frac: number } => {
    const firstIdx = resolveRaw(0);
    if (totalCount === 1 || simTimeSec <= tsArray[firstIdx]!) {
      return { rawA: firstIdx, rawB: firstIdx, frac: 0 };
    }
    const lastIdx = resolveRaw(totalCount - 1);
    if (simTimeSec >= tsArray[lastIdx]!) {
      return { rawA: lastIdx, rawB: lastIdx, frac: 0 };
    }

    let lo = 0;
    let hi = totalCount - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (tsArray[resolveRaw(mid)]! <= simTimeSec) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const rawA = resolveRaw(lo);
    const rawB = resolveRaw(hi);
    const span = tsArray[rawB]! - tsArray[rawA]!;
    if (span <= 1e-6) {
      return { rawA: rawB, rawB, frac: 0 };
    }
    return {
      rawA,
      rawB,
      frac: Math.min(1, Math.max(0, (simTimeSec - tsArray[rawA]!) / span)),
    };
  };

  const getOrderedFrames = (): readonly ReplayFrame[] => {
    if (count === 0) return [];
    const result = new Array<ReplayFrame>(count);
    for (let i = 0; i < count; i += 1) {
      result[i] = readSingleFrameFrom(timestamps, data, getRawSlot(i));
    }
    return result;
  };

  const sampleAtTime = (simTimeSec: number): ReplayFrame | null => {
    if (count === 0) return null;
    const { rawA, rawB, frac } = findBracketIndices(simTimeSec, count, getRawSlot, timestamps);
    if (rawA === rawB || frac <= 0) {
      return readSingleFrameFrom(timestamps, data, rawA);
    }
    return readInterpolatedFrameFrom(timestamps, data, rawA, rawB, frac);
  };

  const sampleAtTimeScratch = (simTimeSec: number): ReplayFrame | null => {
    if (count === 0) return null;
    const { rawA, rawB, frac } = findBracketIndices(simTimeSec, count, getRawSlot, timestamps);
    if (rawA === rawB || frac <= 0) {
      return readSingleIntoScratch(timestamps, data, rawA);
    }
    return readInterpolatedIntoScratch(timestamps, data, rawA, rawB, frac);
  };

  const getPreIncidentStartTime = (
    incidentSimTimeSec: number,
    preRollSec = DEFAULT_PRE_INCIDENT_ROLL_SEC,
  ): number | null => {
    if (count === 0) return null;
    const oldest = timestamps[getRawSlot(0)]!;
    const latest = timestamps[getRawSlot(count - 1)]!;
    const safePreRoll = Math.max(0, preRollSec);
    return Math.min(latest, Math.max(oldest, incidentSimTimeSec - safePreRoll));
  };

  const beginCaptureFrameImpl = (
    simTimeSec: number,
    gatePx: number,
    gatePy: number,
    gatePz: number,
    gateQx: number,
    gateQy: number,
    gateQz: number,
    gateQw: number,
    emActive: boolean,
    emPx: number,
    emPy: number,
    emPz: number,
    emQx: number,
    emQy: number,
    emQz: number,
    emQw: number,
    hasEmPos: boolean,
    hasEmQuat: boolean,
  ): void => {
    const rawIdx = head;
    timestamps[rawIdx] = simTimeSec;
    const base = rawIdx * frameStride;
    captureBase = base;
    captureActive = true;

    data[base] = gatePx;
    data[base + 1] = gatePy;
    data[base + 2] = gatePz;
    data[base + 3] = gateQx;
    data[base + 4] = gateQy;
    data[base + 5] = gateQz;
    data[base + 6] = gateQw;

    data[base + 7] = emActive ? 1 : 0;
    data[base + 8] = hasEmPos ? 1 : 0;
    data[base + 9] = hasEmQuat ? 1 : 0;
    data[base + 10] = emPx;
    data[base + 11] = emPy;
    data[base + 12] = emPz;
    data[base + 13] = emQx;
    data[base + 14] = emQy;
    data[base + 15] = emQz;
    data[base + 16] = emQw;

    for (let m = 0; m < marbleCapacity; m += 1) {
      data[base + HEADER_FLOATS + m * MARBLE_FLOATS] = STATE_ABSENT;
    }
  };

  const writeCaptureMarbleImpl = (
    code: CountryCode,
    visible: boolean,
    px: number,
    py: number,
    pz: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    speed: number,
  ): void => {
    if (!captureActive) return;
    const prevStride = frameStride;
    const slot = registerMarbleCode(code);
    if (frameStride !== prevStride) {
      captureBase = head * frameStride;
    }
    const mBase = captureBase + HEADER_FLOATS + slot * MARBLE_FLOATS;
    data[mBase] = visible ? STATE_VISIBLE : STATE_HIDDEN;
    data[mBase + 1] = px;
    data[mBase + 2] = py;
    data[mBase + 3] = pz;
    data[mBase + 4] = qx;
    data[mBase + 5] = qy;
    data[mBase + 6] = qz;
    data[mBase + 7] = qw;
    data[mBase + 8] = speed;
  };

  const endCaptureFrameImpl = (): void => {
    if (!captureActive) return;
    captureActive = false;
    head = (head + 1) % maxFrames;
    if (count < maxFrames) {
      count += 1;
    }
  };

  return {
    push(frame) {
      for (const code in frame.marbles) {
        if (Object.prototype.hasOwnProperty.call(frame.marbles, code)) {
          registerMarbleCode(code);
        }
      }

      const emPos = frame.emergency.position;
      const emQuat = frame.emergency.quaternion;
      beginCaptureFrameImpl(
        frame.simTimeSec,
        frame.startGate.position[0],
        frame.startGate.position[1],
        frame.startGate.position[2],
        frame.startGate.quaternion[0],
        frame.startGate.quaternion[1],
        frame.startGate.quaternion[2],
        frame.startGate.quaternion[3],
        frame.emergency.active,
        emPos ? emPos[0] : 0,
        emPos ? emPos[1] : 0,
        emPos ? emPos[2] : 0,
        emQuat ? emQuat[0] : 0,
        emQuat ? emQuat[1] : 0,
        emQuat ? emQuat[2] : 0,
        emQuat ? emQuat[3] : 1,
        emPos !== null,
        emQuat !== null,
      );

      for (const code in frame.marbles) {
        if (!Object.prototype.hasOwnProperty.call(frame.marbles, code)) continue;
        const pose = frame.marbles[code];
        if (!pose) continue;
        writeCaptureMarbleImpl(
          code,
          pose.visible,
          pose.position[0],
          pose.position[1],
          pose.position[2],
          pose.quaternion[0],
          pose.quaternion[1],
          pose.quaternion[2],
          pose.quaternion[3],
          pose.speed,
        );
      }

      endCaptureFrameImpl();
    },

    beginCaptureFrame: beginCaptureFrameImpl,
    writeCaptureMarble: writeCaptureMarbleImpl,
    endCaptureFrame: endCaptureFrameImpl,

    clear() {
      timestamps.fill(0);
      data.fill(0);
      pinnedTimestamps.fill(0);
      pinnedData.fill(0);
      pinnedCount = 0;
      head = 0;
      count = 0;
      captureActive = false;
    },

    size() {
      return count;
    },

    capacity() {
      return maxFrames;
    },

    getOldestTimeSec() {
      return count > 0 ? timestamps[getRawSlot(0)]! : null;
    },

    getLatestTimeSec() {
      return count > 0 ? timestamps[getRawSlot(count - 1)]! : null;
    },

    getDurationSec() {
      if (count < 2) return 0;
      return Math.max(0, timestamps[getRawSlot(count - 1)]! - timestamps[getRawSlot(0)]!);
    },

    getOrderedFrames,
    sampleAtTime,
    sampleAtTimeScratch,

    sampleByProgress(progress01) {
      if (count === 0) return null;
      if (count === 1) return readSingleFrameFrom(timestamps, data, getRawSlot(0));
      const clamped = Math.min(1, Math.max(0, progress01));
      const oldest = timestamps[getRawSlot(0)]!;
      const latest = timestamps[getRawSlot(count - 1)]!;
      const targetTime = oldest + (latest - oldest) * clamped;
      return sampleAtTime(targetTime);
    },

    getPreIncidentStartTime,

    samplePreIncident(incidentSimTimeSec, preRollSec = DEFAULT_PRE_INCIDENT_ROLL_SEC) {
      const targetTime = getPreIncidentStartTime(incidentSimTimeSec, preRollSec);
      return targetTime !== null ? sampleAtTime(targetTime) : null;
    },

    pinTimeWindow(minSimTimeSec, maxSimTimeSec) {
      pinnedCount = 0;
      if (count === 0) return 0;
      for (let i = 0; i < count && pinnedCount < PIN_CAPACITY; i += 1) {
        const rawIdx = getRawSlot(i);
        const ts = timestamps[rawIdx]!;
        if (ts >= minSimTimeSec && ts <= maxSimTimeSec) {
          pinnedTimestamps[pinnedCount] = ts;
          const srcOffset = rawIdx * frameStride;
          const dstOffset = pinnedCount * frameStride;
          pinnedData.set(data.subarray(srcOffset, srcOffset + frameStride), dstOffset);
          pinnedCount += 1;
        }
      }
      return pinnedCount;
    },

    samplePinnedScratch(simTimeSec) {
      if (pinnedCount < 2) {
        return sampleAtTimeScratch(simTimeSec);
      }
      const identitySlot = (idx: number) => idx;
      const { rawA, rawB, frac } = findBracketIndices(
        simTimeSec,
        pinnedCount,
        identitySlot,
        pinnedTimestamps,
      );
      if (rawA === rawB || frac <= 0) {
        return readSingleIntoScratch(pinnedTimestamps, pinnedData, rawA);
      }
      return readInterpolatedIntoScratch(pinnedTimestamps, pinnedData, rawA, rawB, frac);
    },

    clearPinnedWindow() {
      pinnedCount = 0;
    },

    getBackingByteLength() {
      return (
        timestamps.byteLength +
        data.byteLength +
        pinnedTimestamps.byteLength +
        pinnedData.byteLength
      );
    },
  };
}
