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
  clear(): void;
  size(): number;
  capacity(): number;
  getOldestTimeSec(): number | null;
  getLatestTimeSec(): number | null;
  getDurationSec(): number;
  getOrderedFrames(): readonly ReplayFrame[];
  sampleAtTime(simTimeSec: number): ReplayFrame | null;
  sampleByProgress(progress01: number): ReplayFrame | null;
}

export const DEFAULT_REPLAY_BUFFER_CAPACITY = 300;

function lerpVec3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function slerpQuat(a: QuatTuple, b: QuatTuple, t: number): QuatTuple {
  let bx = b[0];
  let by = b[1];
  let bz = b[2];
  let bw = b[3];

  let cosHalfTheta = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cosHalfTheta < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
    cosHalfTheta = -cosHalfTheta;
  }

  if (cosHalfTheta >= 0.9995) {
    const nx = a[0] + (bx - a[0]) * t;
    const ny = a[1] + (by - a[1]) * t;
    const nz = a[2] + (bz - a[2]) * t;
    const nw = a[3] + (bw - a[3]) * t;
    const len = Math.hypot(nx, ny, nz, nw) || 1;
    return [nx / len, ny / len, nz / len, nw / len];
  }

  const clampedCos = Math.min(1, Math.max(-1, cosHalfTheta));
  const halfTheta = Math.acos(clampedCos);
  const sinHalfTheta = Math.sqrt(Math.max(1e-8, 1 - clampedCos * clampedCos));
  const ratioA = Math.sin((1 - t) * halfTheta) / sinHalfTheta;
  const ratioB = Math.sin(t * halfTheta) / sinHalfTheta;

  return [
    a[0] * ratioA + bx * ratioB,
    a[1] * ratioA + by * ratioB,
    a[2] * ratioA + bz * ratioB,
    a[3] * ratioA + bw * ratioB,
  ];
}

function interpolateFrames(a: ReplayFrame, b: ReplayFrame, t: number): ReplayFrame {
  if (t <= 0) return a;
  if (t >= 1) return b;

  const marbles: Record<CountryCode, ReplayMarblePose> = {};
  const codes = new Set<CountryCode>([
    ...Object.keys(a.marbles),
    ...Object.keys(b.marbles),
  ]);

  for (const code of codes) {
    const pa = a.marbles[code];
    const pb = b.marbles[code];
    if (pa && pb) {
      if (!pa.visible && !pb.visible) {
        marbles[code] = t < 0.5 ? pa : pb;
      } else if (!pa.visible || !pb.visible) {
        marbles[code] = t < 0.5 ? pa : pb;
      } else {
        marbles[code] = {
          position: lerpVec3(pa.position, pb.position, t),
          quaternion: slerpQuat(pa.quaternion, pb.quaternion, t),
          visible: true,
          speed: pa.speed + (pb.speed - pa.speed) * t,
        };
      }
    } else if (pa) {
      marbles[code] = pa;
    } else if (pb) {
      marbles[code] = pb;
    }
  }

  let emergency: ReplayEmergencyPose;
  if (a.emergency.active && b.emergency.active && a.emergency.position && b.emergency.position) {
    emergency = {
      active: true,
      position: lerpVec3(a.emergency.position, b.emergency.position, t),
      quaternion:
        a.emergency.quaternion && b.emergency.quaternion
          ? slerpQuat(a.emergency.quaternion, b.emergency.quaternion, t)
          : (b.emergency.quaternion ?? a.emergency.quaternion),
    };
  } else {
    emergency = t < 0.5 ? a.emergency : b.emergency;
  }

  return {
    simTimeSec: a.simTimeSec + (b.simTimeSec - a.simTimeSec) * t,
    marbles,
    emergency,
    startGate: {
      position: lerpVec3(a.startGate.position, b.startGate.position, t),
      quaternion: slerpQuat(a.startGate.quaternion, b.startGate.quaternion, t),
    },
  };
}

export function createReplayBuffer(
  capacity = DEFAULT_REPLAY_BUFFER_CAPACITY,
): ReplayBuffer {
  const maxFrames = Math.max(2, Math.floor(capacity));
  const slots = new Array<ReplayFrame | undefined>(maxFrames);
  let head = 0; // next write slot
  let count = 0;

  const getAtOrderedIndex = (orderedIdx: number): ReplayFrame => {
    const start = count < maxFrames ? 0 : head;
    const rawIdx = (start + orderedIdx) % maxFrames;
    return slots[rawIdx]!;
  };

  const getOrderedFrames = (): readonly ReplayFrame[] => {
    if (count === 0) return [];
    const result = new Array<ReplayFrame>(count);
    for (let i = 0; i < count; i += 1) {
      result[i] = getAtOrderedIndex(i);
    }
    return result;
  };

  const sampleAtTime = (simTimeSec: number): ReplayFrame | null => {
    if (count === 0) return null;
    if (count === 1) return getAtOrderedIndex(0);

    const first = getAtOrderedIndex(0);
    if (simTimeSec <= first.simTimeSec) return first;

    const last = getAtOrderedIndex(count - 1);
    if (simTimeSec >= last.simTimeSec) return last;

    let lo = 0;
    let hi = count - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      const midFrame = getAtOrderedIndex(mid);
      if (midFrame.simTimeSec <= simTimeSec) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const a = getAtOrderedIndex(lo);
    const b = getAtOrderedIndex(hi);
    const span = b.simTimeSec - a.simTimeSec;
    if (span <= 1e-6) return b;
    const frac = Math.min(1, Math.max(0, (simTimeSec - a.simTimeSec) / span));
    return interpolateFrames(a, b, frac);
  };

  return {
    push(frame) {
      slots[head] = frame;
      head = (head + 1) % maxFrames;
      if (count < maxFrames) {
        count += 1;
      }
    },

    clear() {
      slots.fill(undefined);
      head = 0;
      count = 0;
    },

    size() {
      return count;
    },

    capacity() {
      return maxFrames;
    },

    getOldestTimeSec() {
      return count > 0 ? getAtOrderedIndex(0).simTimeSec : null;
    },

    getLatestTimeSec() {
      return count > 0 ? getAtOrderedIndex(count - 1).simTimeSec : null;
    },

    getDurationSec() {
      if (count < 2) return 0;
      return Math.max(
        0,
        getAtOrderedIndex(count - 1).simTimeSec - getAtOrderedIndex(0).simTimeSec,
      );
    },

    getOrderedFrames,
    sampleAtTime,

    sampleByProgress(progress01) {
      if (count === 0) return null;
      if (count === 1) return getAtOrderedIndex(0);
      const clamped = Math.min(1, Math.max(0, progress01));
      const oldest = getAtOrderedIndex(0).simTimeSec;
      const latest = getAtOrderedIndex(count - 1).simTimeSec;
      const targetTime = oldest + (latest - oldest) * clamped;
      return sampleAtTime(targetTime);
    },
  };
}
