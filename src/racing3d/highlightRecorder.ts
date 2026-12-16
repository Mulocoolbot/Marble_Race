import type { CountryCode } from '../types/tournament';
import type { RaceTelemetrySnapshot } from './raceController';
import type {
  QuatTuple,
  ReplayBuffer,
  ReplayEmergencyPose,
  ReplayFrame,
  ReplayGatePose,
  ReplayMarblePose,
} from './replayBuffer';
import type { Vec3Tuple } from './trackTypes';

export const HIGHLIGHT_MIN_CLIPS = 4;
export const HIGHLIGHT_MAX_CLIPS = 6;
export const HIGHLIGHT_MIN_CLIP_SEC = 7;
export const HIGHLIGHT_MAX_CLIP_SEC = 10;
export const HIGHLIGHT_MIN_TOTAL_SEC = 30;
export const HIGHLIGHT_MAX_TOTAL_SEC = 60;
export const HIGHLIGHT_SAMPLE_HZ = 15;
export const HIGHLIGHT_BATTLE_GAP_THRESHOLD_SEC = 0.35;

const HEADER_FLOATS = 17;
const MARBLE_FLOATS = 9;
const STATE_ABSENT = 0;
const STATE_HIDDEN = 1;
const STATE_VISIBLE = 2;

export type HighlightClipCategory = 'epic_battle' | 'yellow_flag' | 'red_flag' | 'finish_cam';
export type HighlightCameraStyle = 'battle_chase' | 'incident_orbit' | 'finish_cam';

export interface HighlightPlaybackState {
  readonly active: boolean;
  readonly clipIndex: number;
  readonly totalClips: number;
  readonly clipId: string;
  readonly category: HighlightClipCategory;
  readonly segmentLabel: string;
  readonly subtitle: string;
  readonly lap: number;
  readonly clipProgress01: number;
  readonly totalProgress01: number;
  readonly elapsedSec: number;
  readonly totalDurationSec: number;
  readonly primaryCode: CountryCode | null;
  readonly secondaryCode: CountryCode | null;
  readonly cameraStyle: HighlightCameraStyle;
}

export interface HighlightSampledPlayback {
  readonly state: HighlightPlaybackState;
  readonly frame: ReplayFrame;
  readonly done: boolean;
}

export interface HighlightRecorderOptions {
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly maxClips?: number;
}

export interface ExternalHighlightClipParams {
  readonly category: HighlightClipCategory;
  readonly segmentLabel?: string;
  readonly subtitle?: string;
  readonly lap: number;
  readonly primaryCode: CountryCode | null;
  readonly secondaryCode?: CountryCode | null;
  readonly startSimTimeSec: number;
  readonly endSimTimeSec: number;
  readonly replayBuffer: ReplayBuffer;
  readonly priority?: number;
}

export interface CompiledHighlightClip {
  readonly id: string;
  readonly category: HighlightClipCategory;
  readonly segmentLabel: string;
  readonly subtitle: string;
  readonly lap: number;
  readonly primaryCode: CountryCode | null;
  readonly secondaryCode: CountryCode | null;
  readonly cameraStyle: HighlightCameraStyle;
  readonly startSimTimeSec: number;
  readonly endSimTimeSec: number;
  readonly playbackDurationSec: number;
  readonly playbackSpeed: number;
  readonly frameCount: number;
}

export interface HighlightRecorder {
  observeTelemetry(snapshot: RaceTelemetrySnapshot, replayBuffer: ReplayBuffer): void;
  recordExternalClip(params: ExternalHighlightClipParams): boolean;
  compileReel(): readonly CompiledHighlightClip[];
  hasClips(): boolean;
  getClipCount(): number;
  getTotalDurationSec(): number;
  samplePlayback(elapsedSec: number): HighlightSampledPlayback | null;
  getBackingByteLength(): number;
  clear(): void;
}

interface StoredClip {
  readonly id: string;
  readonly category: HighlightClipCategory;
  readonly segmentLabel: string;
  readonly subtitle: string;
  readonly lap: number;
  readonly primaryCode: CountryCode | null;
  readonly secondaryCode: CountryCode | null;
  readonly cameraStyle: HighlightCameraStyle;
  readonly priority: number;
  readonly startSimTimeSec: number;
  readonly endSimTimeSec: number;
  readonly playbackDurationSec: number;
  readonly playbackSpeed: number;
  readonly timestamps: Float64Array;
  readonly data: Float32Array;
  readonly frameCount: number;
  readonly slotToCode: readonly CountryCode[];
  readonly frameStride: number;
}

interface PendingWindow {
  readonly id: string;
  readonly category: HighlightClipCategory;
  readonly segmentLabel: string;
  readonly subtitle: string;
  readonly lap: number;
  readonly primaryCode: CountryCode | null;
  readonly secondaryCode: CountryCode | null;
  readonly cameraStyle: HighlightCameraStyle;
  readonly priority: number;
  readonly startSimTimeSec: number;
  readonly endSimTimeSec: number;
}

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

function defaultCameraStyleForCategory(category: HighlightClipCategory): HighlightCameraStyle {
  if (category === 'finish_cam') return 'finish_cam';
  if (category === 'yellow_flag' || category === 'red_flag') return 'incident_orbit';
  return 'battle_chase';
}

function defaultLabelForCategory(
  category: HighlightClipCategory,
  isLeadBattle: boolean,
): string {
  switch (category) {
    case 'yellow_flag':
      return 'YELLOW FLAG INCIDENT';
    case 'red_flag':
      return 'RED FLAG INCIDENT';
    case 'finish_cam':
      return 'FINISH LINE';
    case 'epic_battle':
      return isLeadBattle ? 'BATTLE FOR THE LEAD' : 'TOP 5 DUEL';
  }
}

function calibrateClipDurations(clips: readonly StoredClip[]): readonly StoredClip[] {
  if (clips.length === 0) return [];
  const count = clips.length;

  // Target per-clip durations within [7, 10]s so 4–6 clips span strictly 30–60s
  const baseTargetTotal =
    count >= HIGHLIGHT_MIN_CLIPS
      ? Math.min(HIGHLIGHT_MAX_TOTAL_SEC, Math.max(HIGHLIGHT_MIN_TOTAL_SEC, count * 8.4))
      : count * 8.0;

  const rawWeights = clips.map((clip) => {
    if (clip.category === 'finish_cam') return 1.12;
    if (clip.category === 'red_flag' || clip.category === 'yellow_flag') return 1.05;
    return 0.96;
  });
  const weightSum = rawWeights.reduce((acc, w) => acc + w, 0) || 1;

  const durations = clips.map((_, idx) => {
    const weighted = (rawWeights[idx]! / weightSum) * baseTargetTotal;
    return Math.min(HIGHLIGHT_MAX_CLIP_SEC, Math.max(HIGHLIGHT_MIN_CLIP_SEC, weighted));
  });

  if (count >= HIGHLIGHT_MIN_CLIPS) {
    const sum = durations.reduce((acc, d) => acc + d, 0);
    if (sum < HIGHLIGHT_MIN_TOTAL_SEC || sum > HIGHLIGHT_MAX_TOTAL_SEC) {
      const target = Math.min(HIGHLIGHT_MAX_TOTAL_SEC, Math.max(HIGHLIGHT_MIN_TOTAL_SEC, sum));
      const factor = target / (sum || 1);
      for (let i = 0; i < durations.length; i += 1) {
        durations[i] = Math.min(
          HIGHLIGHT_MAX_CLIP_SEC,
          Math.max(HIGHLIGHT_MIN_CLIP_SEC, durations[i]! * factor),
        );
      }
    }
  }

  return clips.map((clip, idx) => {
    const dur = Number(durations[idx]!.toFixed(3));
    const simSpan = Math.max(0.25, clip.endSimTimeSec - clip.startSimTimeSec);
    return {
      ...clip,
      playbackDurationSec: dur,
      playbackSpeed: simSpan / dur,
    };
  });
}

export function createHighlightRecorder(
  options: HighlightRecorderOptions = {},
): HighlightRecorder {
  const maxClips = Math.min(
    HIGHLIGHT_MAX_CLIPS,
    Math.max(1, options.maxClips ?? HIGHLIGHT_MAX_CLIPS),
  );
  const racerRoster = options.racerRoster;

  let clipSeq = 0;
  let candidateClips: StoredClip[] = [];
  let pendingWindows: PendingWindow[] = [];
  let compiledClips: readonly StoredClip[] = [];
  let compiledClipStarts: number[] = [];
  let totalDurationSec = 0;
  let lastReplayRef: ReplayBuffer | null = null;

  let prevYellow = false;
  let prevRedFlag = false;
  let finishCaptured = false;
  let prevTop5Order: CountryCode[] = [];
  let lastBattleCaptureSimTime = -999;
  let capturedLaunchAction = false;
  let capturedMidRaceLap = 0;
  let capturedLateRaceLap = 0;

  // Pre-allocated scratch structures for zero-GC playback sampling
  const scratchGatePos: MutableVec3 = [0, 0, 0];
  const scratchGateQuat: MutableQuat = [0, 0, 0, 1];
  const scratchEmPos: MutableVec3 = [0, 0, 0];
  const scratchEmQuat: MutableQuat = [0, 0, 0, 1];
  const scratchEmergency: {
    active: boolean;
    position: Vec3Tuple | null;
    quaternion: QuatTuple | null;
  } = { active: false, position: null, quaternion: null };
  const scratchGate: ReplayGatePose = {
    position: scratchGatePos,
    quaternion: scratchGateQuat,
  };
  const scratchMarbles: Record<CountryCode, ReplayMarblePose> = {};
  const scratchPosePool: MutableMarblePose[] = [];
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

  const resolveDisplay = (code: CountryCode | null | undefined): string => {
    if (!code) return 'Field';
    return racerRoster?.[code] ? `${racerRoster[code]} (${code})` : code;
  };

  const sampleTimesScratch: number[] = [];

  const extractClipFromBuffer = (
    replayBuffer: ReplayBuffer,
    win: PendingWindow,
  ): StoredClip | null => {
    const oldest = replayBuffer.getOldestTimeSec();
    const latest = replayBuffer.getLatestTimeSec();
    if (oldest === null || latest === null) return null;

    const startT = Math.max(oldest, win.startSimTimeSec);
    const endT = Math.min(latest, win.endSimTimeSec);
    if (endT - startT < 0.25) return null;

    const stepSec = 1 / HIGHLIGHT_SAMPLE_HZ;
    sampleTimesScratch.length = 0;
    for (let t = startT; t <= endT + 1e-5; t += stepSec) {
      sampleTimesScratch.push(Math.min(endT, t));
    }
    if (sampleTimesScratch.length < 2) {
      sampleTimesScratch.push(endT);
    }

    const first = replayBuffer.sampleAtTimeScratch(sampleTimesScratch[0]!);
    if (!first) return null;

    const slotToCode: CountryCode[] = [];
    for (const code in first.marbles) {
      if (Object.prototype.hasOwnProperty.call(first.marbles, code)) {
        slotToCode.push(code);
      }
    }

    const frameStride = HEADER_FLOATS + Math.max(1, slotToCode.length) * MARBLE_FLOATS;
    const frameCount = sampleTimesScratch.length;
    const timestamps = new Float64Array(frameCount);
    const data = new Float32Array(frameCount * frameStride);

    let written = 0;
    for (let i = 0; i < frameCount; i += 1) {
      const f = i === 0 ? first : replayBuffer.sampleAtTimeScratch(sampleTimesScratch[i]!);
      if (!f) continue;

      timestamps[written] = f.simTimeSec;
      const base = written * frameStride;

      data[base] = f.startGate.position[0];
      data[base + 1] = f.startGate.position[1];
      data[base + 2] = f.startGate.position[2];
      data[base + 3] = f.startGate.quaternion[0];
      data[base + 4] = f.startGate.quaternion[1];
      data[base + 5] = f.startGate.quaternion[2];
      data[base + 6] = f.startGate.quaternion[3];

      const emPos = f.emergency.position;
      const emQuat = f.emergency.quaternion;
      data[base + 7] = f.emergency.active ? 1 : 0;
      data[base + 8] = emPos ? 1 : 0;
      data[base + 9] = emQuat ? 1 : 0;
      data[base + 10] = emPos ? emPos[0] : 0;
      data[base + 11] = emPos ? emPos[1] : 0;
      data[base + 12] = emPos ? emPos[2] : 0;
      data[base + 13] = emQuat ? emQuat[0] : 0;
      data[base + 14] = emQuat ? emQuat[1] : 0;
      data[base + 15] = emQuat ? emQuat[2] : 0;
      data[base + 16] = emQuat ? emQuat[3] : 1;

      for (let m = 0; m < slotToCode.length; m += 1) {
        const mBase = base + HEADER_FLOATS + m * MARBLE_FLOATS;
        const pose = f.marbles[slotToCode[m]!];
        if (!pose) {
          data[mBase] = STATE_ABSENT;
          continue;
        }
        data[mBase] = pose.visible ? STATE_VISIBLE : STATE_HIDDEN;
        data[mBase + 1] = pose.position[0];
        data[mBase + 2] = pose.position[1];
        data[mBase + 3] = pose.position[2];
        data[mBase + 4] = pose.quaternion[0];
        data[mBase + 5] = pose.quaternion[1];
        data[mBase + 6] = pose.quaternion[2];
        data[mBase + 7] = pose.quaternion[3];
        data[mBase + 8] = pose.speed;
      }
      written += 1;
    }

    if (written === 0) return null;
    const finalTimestamps = written === frameCount ? timestamps : timestamps.subarray(0, written);
    const finalData = written === frameCount ? data : data.subarray(0, written * frameStride);
    const actualStartT = finalTimestamps[0]!;
    const actualEndT = finalTimestamps[written - 1]!;
    const rawSpan = Math.max(0.4, actualEndT - actualStartT);
    const defaultDur = 8.0;

    return {
      id: win.id,
      category: win.category,
      segmentLabel: win.segmentLabel,
      subtitle: win.subtitle,
      lap: win.lap,
      primaryCode: win.primaryCode,
      secondaryCode: win.secondaryCode,
      cameraStyle: win.cameraStyle,
      priority: win.priority,
      startSimTimeSec: actualStartT,
      endSimTimeSec: actualEndT,
      playbackDurationSec: defaultDur,
      playbackSpeed: rawSpan / defaultDur,
      timestamps: finalTimestamps,
      data: finalData,
      frameCount: written,
      slotToCode,
      frameStride,
    };
  };

  const pushCandidateClip = (clip: StoredClip | null): void => {
    if (!clip) return;
    candidateClips.push(clip);
    // Cap candidate pool to avoid unbounded memory in marathon races
    if (candidateClips.length > 18) {
      candidateClips.sort((a, b) => b.priority - a.priority || a.startSimTimeSec - b.startSimTimeSec);
      candidateClips.length = 14;
    }
  };

  const scheduleOrExtract = (
    replayBuffer: ReplayBuffer,
    win: PendingWindow,
    immediateOnly = false,
  ): boolean => {
    const latest = replayBuffer.getLatestTimeSec();
    if (latest !== null && latest >= win.endSimTimeSec) {
      const clip = extractClipFromBuffer(replayBuffer, win);
      pushCandidateClip(clip);
      return clip !== null;
    }
    if (immediateOnly) {
      const clip = extractClipFromBuffer(replayBuffer, win);
      pushCandidateClip(clip);
      return clip !== null;
    }
    pendingWindows.push(win);
    return true;
  };

  const flushReadyPending = (replayBuffer: ReplayBuffer, forceAll = false): void => {
    if (pendingWindows.length === 0) return;
    const latest = replayBuffer.getLatestTimeSec();
    if (latest === null) return;

    const remaining: PendingWindow[] = [];
    for (const win of pendingWindows) {
      if (forceAll || latest >= win.endSimTimeSec) {
        pushCandidateClip(extractClipFromBuffer(replayBuffer, win));
      } else {
        remaining.push(win);
      }
    }
    pendingWindows = remaining;
  };

  const sampleClipIntoScratch = (clip: StoredClip, simTimeSec: number): ReplayFrame => {
    const { timestamps, data, frameCount, frameStride, slotToCode } = clip;
    while (scratchPosePool.length < slotToCode.length) {
      scratchPosePool.push({
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
        visible: false,
        speed: 0,
      });
    }
    for (const key in scratchMarbles) {
      if (Object.prototype.hasOwnProperty.call(scratchMarbles, key)) {
        delete scratchMarbles[key];
      }
    }
    for (let m = 0; m < slotToCode.length; m += 1) {
      scratchMarbles[slotToCode[m]!] = scratchPosePool[m]!;
    }

    let idxA = 0;
    let idxB = 0;
    let frac = 0;
    if (frameCount > 1) {
      if (simTimeSec <= timestamps[0]!) {
        idxA = 0;
        idxB = 0;
      } else if (simTimeSec >= timestamps[frameCount - 1]!) {
        idxA = frameCount - 1;
        idxB = frameCount - 1;
      } else {
        let lo = 0;
        let hi = frameCount - 1;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (timestamps[mid]! <= simTimeSec) lo = mid;
          else hi = mid;
        }
        idxA = lo;
        idxB = hi;
        const span = timestamps[idxB]! - timestamps[idxA]!;
        frac = span > 1e-6 ? Math.min(1, Math.max(0, (simTimeSec - timestamps[idxA]!) / span)) : 0;
      }
    }

    const baseA = idxA * frameStride;
    const baseB = idxB * frameStride;
    scratchFrame.simTimeSec =
      idxA === idxB
        ? timestamps[idxA]!
        : timestamps[idxA]! + (timestamps[idxB]! - timestamps[idxA]!) * frac;

    scratchGatePos[0] = data[baseA]! + (data[baseB]! - data[baseA]!) * frac;
    scratchGatePos[1] = data[baseA + 1]! + (data[baseB + 1]! - data[baseA + 1]!) * frac;
    scratchGatePos[2] = data[baseA + 2]! + (data[baseB + 2]! - data[baseA + 2]!) * frac;
    slerpQuatInto(
      scratchGateQuat,
      data[baseA + 3]!,
      data[baseA + 4]!,
      data[baseA + 5]!,
      data[baseA + 6]!,
      data[baseB + 3]!,
      data[baseB + 4]!,
      data[baseB + 5]!,
      data[baseB + 6]!,
      frac,
    );

    const pickBase = frac < 0.5 ? baseA : baseB;
    scratchEmergency.active = data[pickBase + 7]! > 0.5;
    if (data[pickBase + 8]! > 0.5) {
      scratchEmPos[0] = data[pickBase + 10]!;
      scratchEmPos[1] = data[pickBase + 11]!;
      scratchEmPos[2] = data[pickBase + 12]!;
      scratchEmergency.position = scratchEmPos;
    } else {
      scratchEmergency.position = null;
    }
    if (data[pickBase + 9]! > 0.5) {
      scratchEmQuat[0] = data[pickBase + 13]!;
      scratchEmQuat[1] = data[pickBase + 14]!;
      scratchEmQuat[2] = data[pickBase + 15]!;
      scratchEmQuat[3] = data[pickBase + 16]!;
      scratchEmergency.quaternion = scratchEmQuat;
    } else {
      scratchEmergency.quaternion = null;
    }

    for (let m = 0; m < slotToCode.length; m += 1) {
      const pose = scratchPosePool[m]!;
      const mBaseA = baseA + HEADER_FLOATS + m * MARBLE_FLOATS;
      const mBaseB = baseB + HEADER_FLOATS + m * MARBLE_FLOATS;
      const stateA = data[mBaseA]!;
      const stateB = data[mBaseB]!;
      if (stateA === STATE_ABSENT && stateB === STATE_ABSENT) {
        pose.visible = false;
        continue;
      }

      if (stateA === STATE_VISIBLE && stateB === STATE_VISIBLE && idxA !== idxB) {
        pose.visible = true;
        pose.position[0] = data[mBaseA + 1]! + (data[mBaseB + 1]! - data[mBaseA + 1]!) * frac;
        pose.position[1] = data[mBaseA + 2]! + (data[mBaseB + 2]! - data[mBaseA + 2]!) * frac;
        pose.position[2] = data[mBaseA + 3]! + (data[mBaseB + 3]! - data[mBaseA + 3]!) * frac;
        slerpQuatInto(
          pose.quaternion,
          data[mBaseA + 4]!,
          data[mBaseA + 5]!,
          data[mBaseA + 6]!,
          data[mBaseA + 7]!,
          data[mBaseB + 4]!,
          data[mBaseB + 5]!,
          data[mBaseB + 6]!,
          data[mBaseB + 7]!,
          frac,
        );
        pose.speed = data[mBaseA + 8]! + (data[mBaseB + 8]! - data[mBaseA + 8]!) * frac;
      } else {
        const pickM = stateA !== STATE_ABSENT && (stateB === STATE_ABSENT || frac < 0.5) ? mBaseA : mBaseB;
        pose.visible = data[pickM]! === STATE_VISIBLE;
        pose.position[0] = data[pickM + 1]!;
        pose.position[1] = data[pickM + 2]!;
        pose.position[2] = data[pickM + 3]!;
        pose.quaternion[0] = data[pickM + 4]!;
        pose.quaternion[1] = data[pickM + 5]!;
        pose.quaternion[2] = data[pickM + 6]!;
        pose.quaternion[3] = data[pickM + 7]!;
        pose.speed = data[pickM + 8]!;
      }
    }

    return scratchFrame;
  };

  return {
    observeTelemetry(snapshot, replayBuffer) {
      lastReplayRef = replayBuffer;
      if (
        snapshot.phase !== 'RACING_10_LAPS' &&
        snapshot.phase !== 'FINISHED' &&
        snapshot.phase !== 'RED_FLAGGED'
      ) {
        return;
      }

      flushReadyPending(replayBuffer, false);

      const simTime = snapshot.raceClockSec;
      const leader = snapshot.leaderboard[0];
      const currentLap = Math.max(1, leader?.lap ?? snapshot.leaderCompletedLaps + 1);

      if (snapshot.phase === 'RACING_10_LAPS') {
        const isYellow = snapshot.flagStatus === 'YELLOW';
        if (isYellow && !prevYellow) {
          const targetCode = snapshot.emergencyMarble.targetCode ?? snapshot.activeStuckCodes[0] ?? null;
          scheduleOrExtract(replayBuffer, {
            id: `hl-${++clipSeq}`,
            category: 'yellow_flag',
            segmentLabel: 'YELLOW FLAG INCIDENT',
            subtitle: `Emergency Marble deployed for ${resolveDisplay(targetCode)} on Lap ${currentLap}`,
            lap: currentLap,
            primaryCode: targetCode,
            secondaryCode: null,
            cameraStyle: 'incident_orbit',
            priority: 90,
            startSimTimeSec: Math.max(0, simTime - 5.0),
            endSimTimeSec: simTime + 2.5,
          });
        }
        prevYellow = isYellow;

        // Top-5 battle & overtake detector (< 0.35s gap) — zero per-frame array allocations
        const leaderboard = snapshot.leaderboard;
        const top5Count = Math.min(5, leaderboard.length);
        let overtakeDetected = false;
        let overtakePrimary: CountryCode | null = null;
        let overtakeSecondary: CountryCode | null = null;
        let overtakeLead = false;

        if (prevTop5Order.length > 0 && simTime >= 3.0) {
          for (let idx = 0; idx < top5Count; idx += 1) {
            const entry = leaderboard[idx]!;
            const prevIdx = prevTop5Order.indexOf(entry.code);
            if (prevIdx !== -1 && idx < prevIdx) {
              overtakeDetected = true;
              overtakePrimary = entry.code;
              overtakeSecondary = prevTop5Order[idx] ?? leaderboard[idx + 1]?.code ?? null;
              overtakeLead = idx === 0;
              break;
            }
          }
        }
        prevTop5Order.length = 0;
        for (let idx = 0; idx < top5Count; idx += 1) {
          prevTop5Order.push(leaderboard[idx]!.code);
        }

        let closePairAhead: CountryCode | null = null;
        let closePairBehind: CountryCode | null = null;
        let closePairGapSec = 0;
        let closePairIsLead = false;

        if (!overtakeDetected && simTime >= 3.0) {
          for (let idx = 1; idx < top5Count; idx += 1) {
            const ahead = leaderboard[idx - 1]!;
            const behind = leaderboard[idx]!;
            if (
              ahead.status !== 'racing' ||
              behind.status !== 'racing' ||
              ahead.gapToLeaderSec === null ||
              behind.gapToLeaderSec === null
            ) {
              continue;
            }
            const pairGap = Math.max(0, behind.gapToLeaderSec - ahead.gapToLeaderSec);
            if (pairGap > 0 && pairGap < HIGHLIGHT_BATTLE_GAP_THRESHOLD_SEC) {
              if (!closePairAhead || pairGap < closePairGapSec || idx === 1) {
                closePairAhead = ahead.code;
                closePairBehind = behind.code;
                closePairGapSec = pairGap;
                closePairIsLead = idx === 1;
              }
            }
          }
        }

        if (simTime - lastBattleCaptureSimTime >= 8.5) {
          if (overtakeDetected && overtakePrimary) {
            lastBattleCaptureSimTime = simTime;
            scheduleOrExtract(replayBuffer, {
              id: `hl-${++clipSeq}`,
              category: 'epic_battle',
              segmentLabel: overtakeLead ? 'BATTLE FOR THE LEAD' : 'TOP 5 DUEL',
              subtitle: overtakeLead
                ? `${resolveDisplay(overtakePrimary)} overtakes ${resolveDisplay(overtakeSecondary)} for P1!`
                : `${resolveDisplay(overtakePrimary)} battles past ${resolveDisplay(overtakeSecondary)} in the Top 5`,
              lap: currentLap,
              primaryCode: overtakePrimary,
              secondaryCode: overtakeSecondary,
              cameraStyle: 'battle_chase',
              priority: overtakeLead ? 88 : 74,
              startSimTimeSec: Math.max(0, simTime - 4.5),
              endSimTimeSec: simTime + 2.5,
            });
          } else if (closePairAhead && closePairBehind) {
            lastBattleCaptureSimTime = simTime;
            scheduleOrExtract(replayBuffer, {
              id: `hl-${++clipSeq}`,
              category: 'epic_battle',
              segmentLabel: closePairIsLead ? 'BATTLE FOR THE LEAD' : 'TOP 5 DUEL',
              subtitle: `${resolveDisplay(closePairAhead)} vs ${resolveDisplay(closePairBehind)} separated by ${closePairGapSec.toFixed(2)}s`,
              lap: currentLap,
              primaryCode: closePairAhead,
              secondaryCode: closePairBehind,
              cameraStyle: 'battle_chase',
              priority: closePairIsLead ? 82 : 66,
              startSimTimeSec: Math.max(0, simTime - 4.2),
              endSimTimeSec: simTime + 2.5,
            });
          }
        }

        // Low-priority fallback action checkpoints so sparse races still compile 4-6 clips (30-60s)
        if (!capturedLaunchAction && simTime >= 7.2) {
          capturedLaunchAction = true;
          scheduleOrExtract(
            replayBuffer,
            {
              id: `hl-${++clipSeq}`,
              category: 'epic_battle',
              segmentLabel: 'OPENING LAP CHARGE',
              subtitle: `${resolveDisplay(leader?.code)} leads the field out of Lap 1`,
              lap: 1,
              primaryCode: leader?.code ?? null,
              secondaryCode: leaderboard[1]?.code ?? null,
              cameraStyle: 'battle_chase',
              priority: 28,
              startSimTimeSec: Math.max(0, simTime - 6.5),
              endSimTimeSec: simTime,
            },
            true,
          );
        }

        const midTargetLap = Math.max(2, Math.floor(snapshot.totalLaps * 0.4));
        if (capturedMidRaceLap === 0 && currentLap >= midTargetLap && simTime >= 15) {
          capturedMidRaceLap = currentLap;
          scheduleOrExtract(
            replayBuffer,
            {
              id: `hl-${++clipSeq}`,
              category: 'epic_battle',
              segmentLabel: 'MID-RACE PACE',
              subtitle: `${resolveDisplay(leader?.code)} sets the tempo on Lap ${currentLap}`,
              lap: currentLap,
              primaryCode: leader?.code ?? null,
              secondaryCode: leaderboard[1]?.code ?? null,
              cameraStyle: 'battle_chase',
              priority: 24,
              startSimTimeSec: Math.max(0, simTime - 6.5),
              endSimTimeSec: simTime,
            },
            true,
          );
        }

        const lateTargetLap = Math.max(3, Math.floor(snapshot.totalLaps * 0.75));
        if (capturedLateRaceLap === 0 && currentLap >= lateTargetLap && simTime >= 22) {
          capturedLateRaceLap = currentLap;
          scheduleOrExtract(
            replayBuffer,
            {
              id: `hl-${++clipSeq}`,
              category: 'epic_battle',
              segmentLabel: 'CLOSING STAGES',
              subtitle: `${resolveDisplay(leader?.code)} defends the lead entering Lap ${currentLap}`,
              lap: currentLap,
              primaryCode: leader?.code ?? null,
              secondaryCode: leaderboard[1]?.code ?? null,
              cameraStyle: 'battle_chase',
              priority: 26,
              startSimTimeSec: Math.max(0, simTime - 6.5),
              endSimTimeSec: simTime,
            },
            true,
          );
        }
      }

      if (snapshot.phase === 'RED_FLAGGED' && !prevRedFlag) {
        prevRedFlag = true;
        const latest = replayBuffer.getLatestTimeSec() ?? simTime;
        const reason =
          snapshot.redFlagReason === 'extreme_weather'
            ? 'Extreme storm forces Red Flag stoppage'
            : 'Multi-marble track incident forces Red Flag';
        scheduleOrExtract(
          replayBuffer,
          {
            id: `hl-${++clipSeq}`,
            category: 'red_flag',
            segmentLabel: 'RED FLAG INCIDENT',
            subtitle: reason,
            lap: currentLap,
            primaryCode: snapshot.activeStuckCodes[0] ?? leader?.code ?? null,
            secondaryCode: null,
            cameraStyle: 'incident_orbit',
            priority: 95,
            startSimTimeSec: Math.max(0, latest - 7.0),
            endSimTimeSec: latest,
          },
          true,
        );
      }

      const leaderFinished = leader?.status === 'finished';
      if ((snapshot.phase === 'FINISHED' || leaderFinished) && !finishCaptured) {
        finishCaptured = true;
        const latest = replayBuffer.getLatestTimeSec() ?? simTime;
        const winnerCode = leader?.code ?? snapshot.result?.finishOrder[0] ?? null;
        const runnerUpCode =
          snapshot.leaderboard[1]?.code ?? snapshot.result?.finishOrder[1] ?? null;
        scheduleOrExtract(
          replayBuffer,
          {
            id: `hl-${++clipSeq}`,
            category: 'finish_cam',
            segmentLabel: 'FINISH LINE',
            subtitle: `${resolveDisplay(winnerCode)} takes the chequered flag!`,
            lap: snapshot.totalLaps,
            primaryCode: winnerCode,
            secondaryCode: runnerUpCode,
            cameraStyle: 'finish_cam',
            priority: 100,
            startSimTimeSec: Math.max(0, latest - 6.5),
            endSimTimeSec: latest + 0.6,
          },
          snapshot.phase === 'FINISHED',
        );
      }
    },

    recordExternalClip(params) {
      lastReplayRef = params.replayBuffer;
      const isLeadBattle = params.primaryCode !== null && params.category === 'epic_battle';
      const win: PendingWindow = {
        id: `hl-${++clipSeq}`,
        category: params.category,
        segmentLabel:
          params.segmentLabel ?? defaultLabelForCategory(params.category, isLeadBattle),
        subtitle:
          params.subtitle ??
          `${resolveDisplay(params.primaryCode)}${params.secondaryCode ? ` vs ${resolveDisplay(params.secondaryCode)}` : ''}`,
        lap: Math.max(1, params.lap),
        primaryCode: params.primaryCode,
        secondaryCode: params.secondaryCode ?? null,
        cameraStyle: defaultCameraStyleForCategory(params.category),
        priority: params.priority ?? (params.category === 'finish_cam' ? 100 : 80),
        startSimTimeSec: params.startSimTimeSec,
        endSimTimeSec: params.endSimTimeSec,
      };
      const clip = extractClipFromBuffer(params.replayBuffer, win);
      pushCandidateClip(clip);
      return clip !== null;
    },

    compileReel() {
      if (lastReplayRef) {
        flushReadyPending(lastReplayRef, true);
      }

      if (candidateClips.length === 0) {
        compiledClips = [];
        compiledClipStarts = [];
        totalDurationSec = 0;
        return [];
      }

      const prioritized = [...candidateClips].sort(
        (a, b) => b.priority - a.priority || a.startSimTimeSec - b.startSimTimeSec,
      );

      const selected: StoredClip[] = [];
      for (const candidate of prioritized) {
        if (selected.length >= maxClips) break;
        const overlapsHeavily = selected.some((existing) => {
          if (candidate.category === 'finish_cam' && existing.category !== 'finish_cam') {
            return false;
          }
          const overlapStart = Math.max(existing.startSimTimeSec, candidate.startSimTimeSec);
          const overlapEnd = Math.min(existing.endSimTimeSec, candidate.endSimTimeSec);
          const overlap = Math.max(0, overlapEnd - overlapStart);
          return overlap > 3.5;
        });
        if (!overlapsHeavily) {
          selected.push(candidate);
        }
      }

      // If strict overlap filtering left < 4 clips, top up from remaining candidates
      if (selected.length < Math.min(HIGHLIGHT_MIN_CLIPS, candidateClips.length)) {
        for (const candidate of prioritized) {
          if (selected.length >= maxClips) break;
          if (!selected.some((c) => c.id === candidate.id)) {
            selected.push(candidate);
          }
        }
      }

      // Order chronologically, keeping finish_cam strictly at the end
      selected.sort((a, b) => {
        if (a.category === 'finish_cam' && b.category !== 'finish_cam') return 1;
        if (b.category === 'finish_cam' && a.category !== 'finish_cam') return -1;
        return a.startSimTimeSec - b.startSimTimeSec;
      });

      const calibrated = calibrateClipDurations(selected);
      compiledClips = calibrated;
      compiledClipStarts = [];
      let cursor = 0;
      for (const clip of calibrated) {
        compiledClipStarts.push(cursor);
        cursor += clip.playbackDurationSec;
      }
      totalDurationSec = Number(cursor.toFixed(3));

      return compiledClips.map((c) => ({
        id: c.id,
        category: c.category,
        segmentLabel: c.segmentLabel,
        subtitle: c.subtitle,
        lap: c.lap,
        primaryCode: c.primaryCode,
        secondaryCode: c.secondaryCode,
        cameraStyle: c.cameraStyle,
        startSimTimeSec: c.startSimTimeSec,
        endSimTimeSec: c.endSimTimeSec,
        playbackDurationSec: c.playbackDurationSec,
        playbackSpeed: c.playbackSpeed,
        frameCount: c.frameCount,
      }));
    },

    hasClips() {
      return candidateClips.length > 0 || pendingWindows.length > 0 || compiledClips.length > 0;
    },

    getClipCount() {
      return compiledClips.length > 0 ? compiledClips.length : candidateClips.length;
    },

    getTotalDurationSec() {
      return totalDurationSec;
    },

    samplePlayback(elapsedSec) {
      if (compiledClips.length === 0) return null;
      const clampedElapsed = Math.max(0, Math.min(totalDurationSec, elapsedSec));
      const done = elapsedSec >= totalDurationSec;

      let activeIdx = compiledClips.length - 1;
      for (let i = 0; i < compiledClips.length; i += 1) {
        const start = compiledClipStarts[i]!;
        const end = start + compiledClips[i]!.playbackDurationSec;
        if (clampedElapsed < end || i === compiledClips.length - 1) {
          activeIdx = i;
          break;
        }
      }

      const clip = compiledClips[activeIdx]!;
      const clipStart = compiledClipStarts[activeIdx]!;
      const localElapsed = Math.max(0, Math.min(clip.playbackDurationSec, clampedElapsed - clipStart));
      const clipProgress01 =
        clip.playbackDurationSec > 0 ? Math.min(1, localElapsed / clip.playbackDurationSec) : 1;
      const targetSimTime = clip.startSimTimeSec + localElapsed * clip.playbackSpeed;
      const frame = sampleClipIntoScratch(clip, targetSimTime);

      return {
        state: {
          active: !done,
          clipIndex: activeIdx,
          totalClips: compiledClips.length,
          clipId: clip.id,
          category: clip.category,
          segmentLabel: clip.segmentLabel,
          subtitle: clip.subtitle,
          lap: clip.lap,
          clipProgress01,
          totalProgress01: totalDurationSec > 0 ? Math.min(1, clampedElapsed / totalDurationSec) : 1,
          elapsedSec: clampedElapsed,
          totalDurationSec,
          primaryCode: clip.primaryCode,
          secondaryCode: clip.secondaryCode,
          cameraStyle: clip.cameraStyle,
        },
        frame,
        done,
      };
    },

    getBackingByteLength() {
      const seen = new Set<StoredClip>();
      let bytes = 0;
      for (const c of candidateClips) {
        if (!seen.has(c)) {
          seen.add(c);
          bytes += c.timestamps.byteLength + c.data.byteLength;
        }
      }
      for (const c of compiledClips) {
        if (!seen.has(c)) {
          seen.add(c);
          bytes += c.timestamps.byteLength + c.data.byteLength;
        }
      }
      return bytes;
    },

    clear() {
      candidateClips = [];
      pendingWindows = [];
      compiledClips = [];
      compiledClipStarts = [];
      totalDurationSec = 0;
      lastReplayRef = null;
      prevYellow = false;
      prevRedFlag = false;
      finishCaptured = false;
      prevTop5Order = [];
      lastBattleCaptureSimTime = -999;
      capturedLaunchAction = false;
      capturedMidRaceLap = 0;
      capturedLateRaceLap = 0;
      for (const key in scratchMarbles) {
        if (Object.prototype.hasOwnProperty.call(scratchMarbles, key)) {
          delete scratchMarbles[key];
        }
      }
      scratchPosePool.length = 0;
    },
  };
}
