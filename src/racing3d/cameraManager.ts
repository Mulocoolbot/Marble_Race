import * as THREE from 'three';
import type { CountryCode } from '../types/tournament';
import {
  createCameraDirector,
  getBroadcastPovBadge,
  isReplayEligibleIncident,
  type CameraDirector,
  type DirectorPipMode,
  type DirectorShotReason,
} from './cameraDirector';
import {
  bakeSectorCameraRigs,
  buildSectorCameraRigs,
  checkRigSightlineOcclusion,
  collectOccluderMeshes,
  computeQualifyingLaunchCamPose,
  computeSideOnFinishCamPose,
  recheckRigSightlineAtCut,
  resolveClearCameraRig,
  type SectorCameraArchetype,
  type SectorCameraRig,
} from './cameraSightlines';
import { CAMERA_DIRECTOR_TUNING } from './physicsTuning';
import type {
  MarbleTransformSnapshot,
  PhotoFinishSnapshot,
  RaceTelemetrySnapshot,
} from './raceController';
import {
  createReplayBuffer,
  DEFAULT_REPLAY_BUFFER_CAPACITY,
  type ReplayBuffer,
  type ReplayFrame,
} from './replayBuffer';
import {
  sampleTrackFrameInto,
  type MutableTrackFrameScratch,
} from './trackSpline';
import type {
  CameraMountRole,
  SampledTrackData,
  SlopeZoneType,
  TrackBlueprint,
  TrackCameraMount,
  Vec3Tuple,
} from './trackTypes';

export type CameraPovMode =
  | 'spectator'
  | 'drone'
  | 'trackside'
  | 'follow_leader'
  | 'incident_replay'
  | 'racer_3rd_person'
  | 'finish_cam';

export type PipCorner = 'bottom-right' | 'bottom-left';

export type ActiveIncidentKind =
  | 'yellow_flag'
  | 'emergency_marble'
  | 'dnf_oob'
  | 'dnf_stuck'
  | 'red_flag'
  | 'collision';

export interface ActiveIncidentInfo {
  readonly kind: ActiveIncidentKind;
  readonly primaryCode: CountryCode | null;
  readonly secondaryCodes: readonly CountryCode[];
  readonly position: Vec3Tuple;
  readonly lap: number;
  readonly startedAtSec: number;
}

export type PhotoFinishVarStage =
  | 'idle'
  | 'slow_mo'
  | 'freeze_frame'
  | 'winner_confirmed'
  | 'completed';

export interface PhotoFinishVarState {
  readonly active: boolean;
  readonly stage: PhotoFinishVarStage;
  readonly winnerCode: CountryCode;
  readonly runnerUpCode: CountryCode;
  readonly gapSec: number;
  readonly gapMs: number;
  readonly formattedGap: string;
  readonly playbackSpeed: number;
  readonly freezeFrame: boolean;
  readonly laserScreenXPercent: number;
}

export interface CameraFocusContext {
  readonly activePov: CameraPovMode;
  readonly broadcastBadge: string;
  readonly directorReason?: DirectorShotReason;
  readonly isReplayActive: boolean;
  readonly isReplayPendingDelay?: boolean;
  readonly replayProgress: number;
  readonly replayStartSimTimeSec?: number | null;
  readonly replayCursorSimTimeSec?: number | null;
  readonly pipVisible: boolean;
  readonly pipCorner: PipCorner;
  readonly pipMode?: DirectorPipMode;
  readonly pipTargetRacerCode?: CountryCode | null;
  readonly pipRemainingMs?: number;
  readonly focusedRacerCode: CountryCode | null;
  readonly visibleRacerCodes: readonly CountryCode[];
  readonly closestVisibleBattle: {
    readonly aheadCode: CountryCode;
    readonly behindCode: CountryCode;
    readonly gapSec: number;
  } | null;
  readonly activeSector: {
    readonly checkpointIndex: number;
    readonly slopeZone: SlopeZoneType;
    readonly inConveyorZone: boolean;
    readonly mountRole: CameraMountRole | null;
    readonly sectorIndex?: number | null;
    readonly sectorArchetype?: SectorCameraArchetype | null;
    readonly sectorRigId?: string | null;
  };
  readonly activeIncident: ActiveIncidentInfo | null;
  readonly photoFinishVar?: PhotoFinishVarState | null;
}

export interface PipRectNormalized {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly visible: boolean;
}

export interface CameraManagerOptions {
  readonly blueprint: TrackBlueprint;
  readonly sampled: SampledTrackData;
  readonly width: number;
  readonly height: number;
  readonly replayCapacity?: number;
  readonly autoReplayOnIncident?: boolean;
  readonly enableAutoDirector?: boolean;
  readonly sectorRigs?: readonly SectorCameraRig[];
}

export interface CameraManagerUpdateInput {
  readonly dt: number;
  readonly wallNowMs: number;
  readonly snapshot: RaceTelemetrySnapshot;
  readonly transforms: readonly MarbleTransformSnapshot[];
}

export interface BakedSightlineSummary {
  readonly totalRigs: number;
  readonly clearRigs: number;
  readonly finishCamClear: boolean;
  readonly launchCamClear: boolean;
  readonly launchCamBlocker?: string | null;
}
export interface CameraManager {
  readonly mainCamera: THREE.PerspectiveCamera;
  readonly pipCamera: THREE.PerspectiveCamera;
  setMode(mode: CameraPovMode): void;
  getMode(): CameraPovMode;
  selectRacer(code: CountryCode): void;
  getSelectedRacer(): CountryCode | null;
  setAutoReplayEnabled(enabled: boolean): void;
  setPipVisible(visible: boolean): void;
  togglePip(): boolean;
  setPipCorner(corner: PipCorner): void;
  triggerManualReplay(): boolean;
  dismissReplay(): void;
  triggerPhotoFinishVar?(photoFinish: PhotoFinishSnapshot): boolean;
  recordFrame(frame: ReplayFrame): void;
  beginReplayCapture?(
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
  writeReplayMarble?(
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
  endReplayCapture?(): void;
  getReplayBufferBackingByteLength?(): number;
  notifyIncident(incident: ActiveIncidentInfo): void;
  resize(width: number, height: number): void;
  update(input: CameraManagerUpdateInput): CameraFocusContext;
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    applyReplayFrame: (frame: ReplayFrame) => void,
    restoreLiveFrame: () => void,
  ): void;
  getFocusContext(): CameraFocusContext;
  getPipRectNormalized(): PipRectNormalized;
  getPipPixelRect(): { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly visible: boolean };
  getReplayBuffer?(): ReplayBuffer;
  clearReplayBuffer(): void;
  bakeSightlines?(occluderRoots: readonly THREE.Object3D[]): readonly SectorCameraRig[];
  getBakedSightlineSummary?(): BakedSightlineSummary;
  getSectorRigs?(): readonly SectorCameraRig[];
  getActiveSectorRig?(): SectorCameraRig | null;
}

interface GrandstandBay {
  readonly id: string;
  readonly position: THREE.Vector3;
}

interface SectorMount {
  readonly id: string;
  readonly role: CameraMountRole;
  readonly position: THREE.Vector3;
  readonly lookAt: THREE.Vector3;
  readonly fov: number;
  readonly triggerT?: readonly [number, number];
}

const REPLAY_PLAYBACK_SPEED = CAMERA_DIRECTOR_TUNING.replayPlaybackSpeed;
const REPLAY_PRE_ROLL_SPEED = 1.25;
const REPLAY_PRE_INCIDENT_SEC = CAMERA_DIRECTOR_TUNING.incidentReplayPreRollSec;
const REPLAY_POST_INCIDENT_SEC = CAMERA_DIRECTOR_TUNING.incidentReplayPostRollSec;
const REPLAY_MAX_DURATION_SEC = CAMERA_DIRECTOR_TUNING.incidentReplayDurationSec;
const AUTO_REPLAY_COOLDOWN_SEC = CAMERA_DIRECTOR_TUNING.autoReplayCooldownSec;
const PHOTO_FINISH_SLOW_MO_SPEED = CAMERA_DIRECTOR_TUNING.photoFinishSlowMoSpeed;
const PHOTO_FINISH_PRE_ROLL_SEC = CAMERA_DIRECTOR_TUNING.photoFinishPreRollSec;
const PHOTO_FINISH_FREEZE_SEC = CAMERA_DIRECTOR_TUNING.photoFinishFreezeDurationSec;
const PHOTO_FINISH_CONFIRM_SEC = CAMERA_DIRECTOR_TUNING.photoFinishConfirmDurationSec;
const PHOTO_FINISH_MAX_SLOW_MO_WALL_SEC =
  PHOTO_FINISH_PRE_ROLL_SEC / PHOTO_FINISH_SLOW_MO_SPEED + 0.5;
const TRACKSIDE_MIN_DWELL_SEC = CAMERA_DIRECTOR_TUNING.tracksideMinDwellSec;
const SPECTATOR_MIN_DWELL_SEC = CAMERA_DIRECTOR_TUNING.spectatorMinDwellSec;
const FRUSTUM_CHECK_INTERVAL_MS = 200;

export function computePipPixelRectForViewport(
  viewWidth: number,
  viewHeight: number,
  pipCorner: PipCorner,
): { x: number; y: number; w: number; h: number } {
  const safeW = Math.max(320, viewWidth);
  const safeH = Math.max(240, viewHeight);
  const margin = safeW < 480 ? 8 : 12;
  const maxW = Math.max(1, safeW - margin * 2);
  const maxH = Math.max(1, Math.round(safeH * 0.32));
  const minPipW = safeW < 480 ? 128 : 156;
  const targetFrac = safeW < 480 ? 0.34 : 0.28;
  let pipW = Math.round(clamp(safeW * targetFrac, minPipW, Math.min(320, maxW)));
  let pipH = Math.max(1, Math.round(pipW * (9 / 16)));
  if (pipH > maxH) {
    pipH = maxH;
    pipW = Math.max(1, Math.min(maxW, Math.round(pipH * (16 / 9))));
  }
  const x = pipCorner === 'bottom-right' ? Math.max(margin, safeW - pipW - margin) : margin;
  // WebGL viewport/scissor y = 0 is at the bottom edge of the canvas; lift PiP above the mobile subtitle bar on narrow screens
  const mobileSubtitleClearance = safeW < 768 ? 120 : 0;
  const maxY = Math.max(margin, safeH - pipH - 108);
  const y = Math.min(margin + mobileSubtitleClearance, maxY);
  return { x, y, w: pipW, h: pipH };
}

function dampAlpha(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * Math.max(0.001, dt));
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function setCameraFovIfChanged(cam: THREE.PerspectiveCamera, targetFov: number): void {
  if (Math.abs(cam.fov - targetFov) > 1e-4) {
    cam.fov = targetFov;
    cam.updateProjectionMatrix();
  }
}

function buildGrandstandBays(sampled: SampledTrackData): readonly GrandstandBay[] {
  const { bounds } = sampled;
  const centerX = (bounds.min[0] + bounds.max[0]) * 0.5;
  const centerZ = (bounds.min[2] + bounds.max[2]) * 0.5;
  const spanX = Math.max(40, bounds.max[0] - bounds.min[0]);
  const spanZ = Math.max(40, bounds.max[2] - bounds.min[2]);
  const margin = 22;
  const halfX = spanX * 0.5 + margin;
  const halfZ = spanZ * 0.5 + margin;
  const floorY = bounds.min[1] - 6;
  const standHeight = Math.max(16, (bounds.max[1] - floorY) * 0.78);
  const eyeY = Math.max(bounds.max[1] + 5.5, floorY + standHeight * 0.68);

  return [
    { id: 'north_stand', position: new THREE.Vector3(centerX, eyeY, centerZ + halfZ + 1.5) },
    { id: 'south_stand', position: new THREE.Vector3(centerX, eyeY, centerZ - halfZ - 1.5) },
    { id: 'east_stand', position: new THREE.Vector3(centerX + halfX + 1.5, eyeY, centerZ) },
    { id: 'west_stand', position: new THREE.Vector3(centerX - halfX - 1.5, eyeY, centerZ) },
  ];
}

function buildTracksideMounts(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
): readonly SectorMount[] {
  const mounts: SectorMount[] = blueprint.cameras.map((cam: TrackCameraMount) => ({
    id: cam.id,
    role: cam.role,
    position: new THREE.Vector3(cam.position[0], cam.position[1], cam.position[2]),
    lookAt: new THREE.Vector3(cam.lookAt[0], cam.lookAt[1], cam.lookAt[2]),
    fov: cam.fov,
    triggerT: cam.triggerT,
  }));

  // Ensure every hairpin, s_chicane, or split_path has at least one nearby trackside mount
  const zonesToCover: readonly SlopeZoneType[] = ['hairpin', 's_chicane', 'split_path'];
  for (const zone of zonesToCover) {
    const matching = sampled.samples.filter((s) => s.slopeZone === zone);
    if (matching.length === 0) continue;
    const mid = matching[Math.floor(matching.length * 0.5)]!;
    const alreadyCovered = mounts.some(
      (m) => m.triggerT && mid.t >= m.triggerT[0] && mid.t <= m.triggerT[1],
    );
    if (alreadyCovered) continue;

    const sideOffset = zone === 'hairpin' ? 8.5 : 7.5;
    mounts.push({
      id: `${blueprint.id}-auto-${zone}`,
      role: 'apex_trackside',
      position: new THREE.Vector3(
        mid.position[0] + mid.right[0] * sideOffset,
        mid.position[1] + 4.8,
        mid.position[2] + mid.right[2] * sideOffset,
      ),
      lookAt: new THREE.Vector3(mid.position[0], mid.position[1], mid.position[2]),
      fov: 48,
      triggerT: [Math.max(0.05, mid.t - 0.1), Math.min(0.95, mid.t + 0.1)],
    });
  }

  return mounts;
}

export function createCameraManager(options: CameraManagerOptions): CameraManager {
  const { blueprint, sampled } = options;
  let viewWidth = Math.max(320, options.width);
  let viewHeight = Math.max(240, options.height);

  const mainCamera = new THREE.PerspectiveCamera(52, viewWidth / viewHeight, 0.2, 560);
  const pipCamera = new THREE.PerspectiveCamera(52, viewWidth / viewHeight, 0.2, 560);

  const replayBuffer: ReplayBuffer = createReplayBuffer(
    options.replayCapacity ?? DEFAULT_REPLAY_BUFFER_CAPACITY,
  );
  const grandstands = buildGrandstandBays(sampled);
  const tracksideMounts = buildTracksideMounts(blueprint, sampled);
  let sectorRigs: SectorCameraRig[] = [
    ...(options.sectorRigs ?? buildSectorCameraRigs(blueprint, sampled)),
  ];
  let cachedOccluders: THREE.Object3D[] = [];
  let activeSectorRigIndex = 0;
  let prevRenderedSectorRigId: string | null = null;
  let finishCamBakedClear = true;
  let launchCamBakedClear = true;
  let launchCamBlocker: string | null = null;

  const trackCenter = new THREE.Vector3(
    (sampled.bounds.min[0] + sampled.bounds.max[0]) * 0.5,
    (sampled.bounds.min[1] + sampled.bounds.max[1]) * 0.5,
    (sampled.bounds.min[2] + sampled.bounds.max[2]) * 0.5,
  );

  // Side-on perpendicular Finish Line Camera (tangent offset = 0) for MotoGP/F1 photo-finish clarity
  const sideOnFinishPose = computeSideOnFinishCamPose(sampled);
  const finishCamPos = new THREE.Vector3(...sideOnFinishPose.from);
  const finishCamLookAt = new THREE.Vector3(...sideOnFinishPose.to);
  const finishGateWorldPos = new THREE.Vector3(...sideOnFinishPose.gatePosition);
  const FINISH_CAM_FOV = sideOnFinishPose.fov;

  let mode: CameraPovMode = options.enableAutoDirector ? 'drone' : 'follow_leader';
  let previousMode: CameraPovMode = mode;
  let prevRenderedMode: CameraPovMode = mode;
  let selectedRacerCode: CountryCode | null = null;
  let autoReplayEnabled = options.autoReplayOnIncident ?? true;
  let pipVisible = true;
  let pipCorner: PipCorner = 'bottom-right';
  const director: CameraDirector | null = options.enableAutoDirector ? createCameraDirector() : null;
  let directorReason: DirectorShotReason | undefined;
  let directorStartMs: number | null = null;
  let pendingIncident: ActiveIncidentInfo | null = null;
  let isReplayPendingDelay = false;

  // Replay playback state
  let replayActive = false;
  let replayJustStarted = false;
  let replayCursorSec = 0;
  let replayStartTimeSec = 0;
  let replayEndTimeSec = 0;
  let replayAnchorTimeSec = 0;
  let replayWallElapsedSec = 0;
  let replayCooldownUntilSec = -999;
  let activeIncident: ActiveIncidentInfo | null = null;
  let latestIncident: ActiveIncidentInfo | null = null;
  let sampledReplayFrame: ReplayFrame | null = null;

  // Qualifying 5-second Launch Cam PiP state
  let qualifyingPipActive = false;
  let qualifyingPipCode: CountryCode | null = null;
  let qualifyingPipRemainingMs = 0;
  let prevQualifyingPipCode: CountryCode | null = null;

  // Photo-Finish VAR state (< 0.050s)
  let pinnedFinishCount = 0;
  let varActive = false;
  let varStage: PhotoFinishVarStage = 'idle';
  let varInfo: PhotoFinishSnapshot | null = null;
  let varStageElapsedSec = 0;
  let varCursorSimSec = 0;
  let varSampledFrame: ReplayFrame | null = null;
  let varLaserScreenXPercent = 50;

  // Smoothing vectors
  const smoothMainPos = new THREE.Vector3(0, sampled.bounds.max[1] + 8, -10);
  const smoothMainLook = new THREE.Vector3(0, sampled.bounds.max[1] - 2, 10);
  const smoothPipPos = new THREE.Vector3(0, sampled.bounds.max[1] + 8, -10);
  const smoothPipLook = new THREE.Vector3(0, sampled.bounds.max[1] - 2, 10);
  const smoothFollowDir = new THREE.Vector3(0, 0, 1);
  const smoothPipDir = new THREE.Vector3(0, 0, 1);
  const smoothThirdDir = new THREE.Vector3(0, 0, 1);
  let droneAngleRad = 0.4;
  let spectatorElapsedSec = 0;
  let activeSpectatorIdx = 0;
  let spectatorDwellSec = 0;
  let activeMountId: string | null = null;
  let mountDwellSec = 0;

  // Frustum visibility (throttled to ~5Hz)
  let lastFrustumCheckMs = -1000;
  let visibleRacerCodes: readonly CountryCode[] = [];
  const frustum = new THREE.Frustum();
  const projScreenMatrix = new THREE.Matrix4();
  const tmpVec = new THREE.Vector3();
  const tmpVec2 = new THREE.Vector3();
  const tmpDesiredPos = new THREE.Vector3();
  const tmpDesiredLook = new THREE.Vector3();
  const tmpPipDesiredPos = new THREE.Vector3();
  const tmpPipDesiredLook = new THREE.Vector3();
  const scratchCamFrame: MutableTrackFrameScratch = {
    t: 0,
    width: 4,
    slopeZone: 'steep_straight',
    position: [0, 0, 0],
    tangent: [0, 0, 1],
    right: [1, 0, 0],
    up: [0, 1, 0],
  };
  const scratchLookFrame: MutableTrackFrameScratch = {
    t: 0,
    width: 4,
    slopeZone: 'steep_straight',
    position: [0, 0, 0],
    tangent: [0, 0, 1],
    right: [1, 0, 0],
    up: [0, 1, 0],
  };
  const visSetScratch = new Set<CountryCode>();
  const visibleScoreScratch: Array<{ code: CountryCode; score: number }> = [];
  const visibleCodesScratch: CountryCode[] = [];

  let latestSnapshot: RaceTelemetrySnapshot | null = null;
  let latestTransforms: readonly MarbleTransformSnapshot[] = [];

  const getLeaderTransform = (
    snapshot: RaceTelemetrySnapshot,
    transforms: readonly MarbleTransformSnapshot[],
  ): MarbleTransformSnapshot | undefined => {
    if (snapshot.phase === 'QUALIFYING_SPRINT') {
      const soloCode = snapshot.qualifyingState?.currentRunnerCode;
      if (soloCode) {
        for (let i = 0; i < transforms.length; i += 1) {
          if (transforms[i]!.code === soloCode) return transforms[i];
        }
      }
      let bestQual: MarbleTransformSnapshot | undefined;
      for (let i = 0; i < transforms.length; i += 1) {
        const cur = transforms[i]!;
        if (cur.status === 'qualifying' && (!bestQual || cur.sampleT > bestQual.sampleT)) {
          bestQual = cur;
        }
      }
      if (bestQual) return bestQual;
    }
    for (let i = 0; i < snapshot.leaderboard.length; i += 1) {
      const entry = snapshot.leaderboard[i]!;
      if (entry.status === 'dnf') continue;
      for (let j = 0; j < transforms.length; j += 1) {
        if (transforms[j]!.code === entry.code) return transforms[j];
      }
    }
    return transforms[0];
  };

  const computeDesiredFollowPose = (
    target: MarbleTransformSnapshot,
    dirAccumulator: THREE.Vector3,
    dt: number,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
  ): number => {
    const sample = sampleTrackFrameInto(sampled, target.sampleT, scratchCamFrame);
    const speed = Math.hypot(target.velocity[0], target.velocity[1], target.velocity[2]);
    const dir = tmpVec.set(sample.tangent[0], sample.tangent[1] * 0.35, sample.tangent[2]);
    if (speed > 1.8) {
      tmpVec2.set(target.velocity[0], target.velocity[1] * 0.25, target.velocity[2]).normalize();
      dir.lerp(tmpVec2, 0.55);
    }
    if (dir.lengthSq() < 1e-5) {
      dir.set(0, 0, 1);
    } else {
      dir.normalize();
    }
    dirAccumulator.lerp(dir, dampAlpha(4.5, dt)).normalize();

    outPos.set(
      target.position[0] - dirAccumulator.x * 5.8,
      target.position[1] + 3.6 - dirAccumulator.y * 1.4,
      target.position[2] - dirAccumulator.z * 5.8,
    );
    outLook.set(
      target.position[0] + dirAccumulator.x * 2.2,
      target.position[1] - 0.15,
      target.position[2] + dirAccumulator.z * 2.2,
    );
    return 53;
  };

  const clearQualifyingPipState = (): void => {
    qualifyingPipActive = false;
    qualifyingPipCode = null;
    qualifyingPipRemainingMs = 0;
    prevQualifyingPipCode = null;
  };

  const startReplaySession = (incident: ActiveIncidentInfo | null): boolean => {
    const oldest = replayBuffer.getOldestTimeSec();
    const latest = replayBuffer.getLatestTimeSec();
    if (replayBuffer.size() < 4 || oldest === null || latest === null) {
      return false;
    }
    clearQualifyingPipState();
    const resolvedIncident = incident ?? latestIncident;
    const anchorTime = resolvedIncident?.startedAtSec ?? latest;
    replayAnchorTimeSec = anchorTime;
    replayStartTimeSec =
      replayBuffer.getPreIncidentStartTime(anchorTime, REPLAY_PRE_INCIDENT_SEC) ??
      Math.max(oldest, anchorTime - REPLAY_PRE_INCIDENT_SEC);
    replayEndTimeSec = Math.min(
      latest,
      Math.max(replayStartTimeSec + 0.5, anchorTime + REPLAY_POST_INCIDENT_SEC),
    );
    replayCursorSec = replayStartTimeSec;
    replayWallElapsedSec = 0;
    activeIncident = resolvedIncident;
    if (mode !== 'incident_replay') {
      previousMode = mode;
    }
    mode = 'incident_replay';
    replayActive = true;
    replayJustStarted = true;
    sampledReplayFrame = replayBuffer.sampleAtTimeScratch(replayCursorSec);
    return true;
  };

  const endReplaySession = (): void => {
    if (!replayActive) return;
    replayActive = false;
    replayJustStarted = false;
    replayWallElapsedSec = 0;
    sampledReplayFrame = null;
    if (!director) {
      const nowSec = latestSnapshot?.raceClockSec ?? 0;
      replayCooldownUntilSec = Math.max(
        replayCooldownUntilSec,
        nowSec + AUTO_REPLAY_COOLDOWN_SEC,
      );
    }
    if (mode === 'incident_replay') {
      mode = previousMode === 'incident_replay' ? 'follow_leader' : previousMode;
    }
  };

  const samplePinnedOrBufferFrame = (simTimeSec: number): ReplayFrame | null => {
    if (pinnedFinishCount >= 2) {
      return replayBuffer.samplePinnedScratch(simTimeSec);
    }
    return replayBuffer.sampleAtTimeScratch(simTimeSec);
  };

  const computeFinishLaserScreenXPercent = (): number => {
    setCameraFovIfChanged(mainCamera, FINISH_CAM_FOV);
    mainCamera.position.copy(finishCamPos);
    mainCamera.lookAt(finishCamLookAt);
    mainCamera.updateMatrixWorld(true);
    tmpVec.copy(finishGateWorldPos).project(mainCamera);
    if (!Number.isFinite(tmpVec.x)) return 50;
    return Number(clamp((tmpVec.x * 0.5 + 0.5) * 100, 15, 85).toFixed(2));
  };

  const startPhotoFinishVarSession = (photoFinish: PhotoFinishSnapshot): boolean => {
    if (!photoFinish.triggered || varStage !== 'idle') return false;
    clearQualifyingPipState();
    if (pinnedFinishCount < 2 && replayBuffer.size() >= 2) {
      const minT = photoFinish.winnerFinishTimeSec - 0.85;
      const maxT = photoFinish.runnerUpFinishTimeSec + 0.6;
      pinnedFinishCount = replayBuffer.pinTimeWindow(minT, maxT);
    }
    endReplaySession();
    isReplayPendingDelay = false;
    pendingIncident = null;
    varInfo = photoFinish;
    varActive = true;
    varStage = 'slow_mo';
    varStageElapsedSec = 0;
    varCursorSimSec = Math.max(0, photoFinish.winnerFinishTimeSec - PHOTO_FINISH_PRE_ROLL_SEC);
    varLaserScreenXPercent = computeFinishLaserScreenXPercent();
    varSampledFrame = samplePinnedOrBufferFrame(varCursorSimSec);
    return true;
  };

  const findSectorIndexForSampleT = (sampleT: number): number => {
    if (sectorRigs.length === 0) return 0;
    const clampedT = clamp(sampleT, 0, 0.9999);
    for (let i = 0; i < sectorRigs.length; i += 1) {
      const rig = sectorRigs[i]!;
      if (clampedT >= rig.triggerT[0] && clampedT <= rig.triggerT[1]) {
        return i;
      }
    }
    const maxEndT = sectorRigs[sectorRigs.length - 1]!.triggerT[1] || 0.94;
    return clamp(Math.floor((clampedT / Math.max(0.01, maxEndT)) * sectorRigs.length), 0, sectorRigs.length - 1);
  };

  const chooseTracksideMount = (
    snapshot: RaceTelemetrySnapshot,
    leader: MarbleTransformSnapshot | undefined,
    dt: number,
  ): SectorMount | null => {
    if (tracksideMounts.length === 0) return null;
    mountDwellSec += dt;

    let desired: SectorMount | undefined;
    if (snapshot.phase === 'GRID_READY' || (snapshot.phaseClockSec < 2.4 && snapshot.leaderCompletedLaps === 0)) {
      desired = tracksideMounts.find((m) => m.role === 'start_grid');
    } else if (leader) {
      if (leader.sampleT > 0.94 && snapshot.phase === 'RACING_10_LAPS') {
        desired = tracksideMounts.find((m) => m.role === 'conveyor_cam');
      } else if (
        snapshot.leaderCompletedLaps >= snapshot.totalLaps - 1 &&
        leader.sampleT > 0.01 &&
        leader.sampleT < 0.12
      ) {
        desired = tracksideMounts.find((m) => m.role === 'finish_line_cam');
      }

      if (!desired) {
        for (let i = 0; i < tracksideMounts.length; i += 1) {
          const m = tracksideMounts[i]!;
          if (m.triggerT && leader.sampleT >= m.triggerT[0] && leader.sampleT <= m.triggerT[1]) {
            desired = m;
            break;
          }
        }
      }
    }

    if (!desired) {
      // Nearest mount to leader position
      const refPos = leader?.position ?? sampled.startFinishGate.position;
      let bestDistSq = Number.POSITIVE_INFINITY;
      for (const m of tracksideMounts) {
        const dSq =
          (m.position.x - refPos[0]) ** 2 +
          (m.position.y - refPos[1]) ** 2 +
          (m.position.z - refPos[2]) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          desired = m;
        }
      }
    }

    const current = tracksideMounts.find((m) => m.id === activeMountId) ?? null;
    if (!current || (desired && desired.id !== current.id && mountDwellSec >= TRACKSIDE_MIN_DWELL_SEC)) {
      activeMountId = desired?.id ?? tracksideMounts[0]!.id;
      mountDwellSec = 0;
      return desired ?? tracksideMounts[0]!;
    }
    return current;
  };

  const updateVisibleMarbles = (
    wallNowMs: number,
    transforms: readonly MarbleTransformSnapshot[],
  ): void => {
    if (wallNowMs - lastFrustumCheckMs < FRUSTUM_CHECK_INTERVAL_MS) {
      return;
    }
    lastFrustumCheckMs = wallNowMs;
    mainCamera.updateMatrixWorld();
    projScreenMatrix.multiplyMatrices(mainCamera.projectionMatrix, mainCamera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreenMatrix);

    visibleScoreScratch.length = 0;
    for (let i = 0; i < transforms.length; i += 1) {
      const tr = transforms[i]!;
      tmpVec.set(tr.position[0], tr.position[1], tr.position[2]);
      if (!frustum.containsPoint(tmpVec)) continue;
      const dist = tmpVec.distanceTo(mainCamera.position);
      if (dist > 135) continue;
      tmpVec.project(mainCamera);
      const centerDist = Math.hypot(tmpVec.x, tmpVec.y);
      visibleScoreScratch.push({ code: tr.code, score: centerDist + dist * 0.005 });
    }
    visibleScoreScratch.sort((a, b) => a.score - b.score);
    visibleCodesScratch.length = 0;
    for (let i = 0; i < visibleScoreScratch.length; i += 1) {
      visibleCodesScratch.push(visibleScoreScratch[i]!.code);
    }
    visibleRacerCodes = visibleCodesScratch;
  };

  const computeClosestVisibleBattle = (
    snapshot: RaceTelemetrySnapshot,
  ): CameraFocusContext['closestVisibleBattle'] => {
    if (visibleRacerCodes.length < 2) return null;
    visSetScratch.clear();
    for (let i = 0; i < visibleRacerCodes.length; i += 1) {
      visSetScratch.add(visibleRacerCodes[i]!);
    }

    let prevActive: (typeof snapshot.leaderboard)[number] | null = null;
    let bestPair: CameraFocusContext['closestVisibleBattle'] = null;
    for (let i = 0; i < snapshot.leaderboard.length; i += 1) {
      const entry = snapshot.leaderboard[i]!;
      if (entry.status !== 'racing' || !visSetScratch.has(entry.code)) continue;
      if (prevActive && prevActive.lapsDown === entry.lapsDown) {
        const gapA = prevActive.gapToLeaderSec ?? 0;
        const gapB = entry.gapToLeaderSec ?? 0;
        const delta = Math.max(0, Number((gapB - gapA).toFixed(2)));
        if (!bestPair || delta < bestPair.gapSec) {
          bestPair = { aheadCode: prevActive.code, behindCode: entry.code, gapSec: delta };
        }
      }
      prevActive = entry;
    }
    return bestPair;
  };

  const computePipPixelRect = (): { x: number; y: number; w: number; h: number } =>
    computePipPixelRectForViewport(viewWidth, viewHeight, pipCorner);

  const getPipRectNormalized = (): PipRectNormalized => {
    const isPipShown = (replayActive || qualifyingPipActive) && pipVisible && !varActive;
    if (!isPipShown) {
      return { left: 0, top: 0, width: 0, height: 0, visible: false };
    }
    const { x, y, w, h } = computePipPixelRect();
    // Convert WebGL bottom-up y to CSS top-down top fraction
    const cssTopPx = viewHeight - y - h;
    return {
      left: x / viewWidth,
      top: cssTopPx / viewHeight,
      width: w / viewWidth,
      height: h / viewHeight,
      visible: true,
    };
  };

  const buildFocusContext = (): CameraFocusContext => {
    const snapshot = latestSnapshot;
    const leader = snapshot ? getLeaderTransform(snapshot, latestTransforms) : undefined;
    const effectivePov: CameraPovMode =
      varActive ? 'finish_cam' : snapshot?.phase === 'TRACK_INTRO' ? 'drone' : mode;
    const targetTr =
      selectedRacerCode &&
      (effectivePov === 'racer_3rd_person' || effectivePov === 'trackside')
        ? latestTransforms.find((t) => t.code === selectedRacerCode) ?? leader
        : leader;
    const sampleT = targetTr?.sampleT ?? sampled.startFinishGate.t;
    const sample = sampleTrackFrameInto(sampled, sampleT, scratchCamFrame);
    const activeMount = tracksideMounts.find((m) => m.id === activeMountId) ?? null;
    const activeSectorRig =
      effectivePov === 'trackside' && prevRenderedSectorRigId
        ? sectorRigs.find((r) => r.id === prevRenderedSectorRigId) ?? null
        : null;

    let focusedCode: CountryCode | null = leader?.code ?? null;
    if ((effectivePov === 'racer_3rd_person' || effectivePov === 'trackside') && selectedRacerCode) {
      focusedCode = selectedRacerCode;
    } else if (replayActive && activeIncident?.primaryCode) {
      focusedCode = activeIncident.primaryCode;
    }

    const totalReplaySpan = Math.max(0.001, replayEndTimeSec - replayStartTimeSec);
    const replayProgress = replayActive
      ? clamp((replayCursorSec - replayStartTimeSec) / totalReplaySpan, 0, 1)
      : 0;
    const activePipMode: DirectorPipMode = varActive
      ? 'none'
      : replayActive
        ? 'live_during_replay'
        : qualifyingPipActive
          ? 'qualifying_launch'
          : 'none';
    const pipShown = activePipMode !== 'none' && pipVisible;

    return {
      activePov: effectivePov,
      broadcastBadge: varActive
        ? 'PHOTO FINISH VAR'
        : getBroadcastPovBadge(effectivePov, replayActive),
      directorReason,
      isReplayActive: replayActive,
      isReplayPendingDelay,
      replayProgress,
      replayStartSimTimeSec: replayActive ? replayStartTimeSec : null,
      replayCursorSimTimeSec: replayActive ? replayCursorSec : null,
      pipVisible: pipShown,
      pipCorner,
      pipMode: activePipMode,
      pipTargetRacerCode:
        activePipMode === 'qualifying_launch'
          ? qualifyingPipCode
          : activePipMode === 'live_during_replay'
            ? (leader?.code ?? null)
            : null,
      pipRemainingMs: activePipMode === 'qualifying_launch' ? qualifyingPipRemainingMs : 0,
      focusedRacerCode: focusedCode,
      visibleRacerCodes,
      closestVisibleBattle: snapshot ? computeClosestVisibleBattle(snapshot) : null,
      activeSector: {
        checkpointIndex: snapshot?.leaderboard[0]?.checkpointIndex ?? 0,
        slopeZone: sample.slopeZone,
        inConveyorZone: sampleT > 0.94,
        mountRole:
          effectivePov === 'trackside'
            ? (activeSectorRig?.role ?? activeMount?.role ?? null)
            : null,
        sectorIndex:
          effectivePov === 'trackside' && activeSectorRig ? activeSectorRig.sectorIndex : null,
        sectorArchetype:
          effectivePov === 'trackside' && activeSectorRig ? activeSectorRig.archetype : null,
        sectorRigId:
          effectivePov === 'trackside' && activeSectorRig ? activeSectorRig.id : null,
      },
      activeIncident: replayActive ? activeIncident : latestIncident,
      photoFinishVar:
        varInfo && (varActive || varStage === 'completed')
          ? {
              active: varActive,
              stage: varStage,
              winnerCode: varInfo.winnerCode,
              runnerUpCode: varInfo.runnerUpCode,
              gapSec: varInfo.gapSec,
              gapMs: varInfo.gapMs,
              formattedGap: varInfo.formattedGap,
              playbackSpeed: varActive && varStage === 'slow_mo' ? PHOTO_FINISH_SLOW_MO_SPEED : 0,
              freezeFrame:
                varActive && (varStage === 'freeze_frame' || varStage === 'winner_confirmed'),
              laserScreenXPercent: varLaserScreenXPercent,
            }
          : null,
    };
  };

  return {
    mainCamera,
    pipCamera,

    setMode(nextMode) {
      if (nextMode === 'incident_replay') {
        if (!replayActive) {
          const started = startReplaySession(latestIncident);
          if (!started) {
            mode = 'incident_replay';
          }
        }
        return;
      }
      if (replayActive) {
        replayActive = false;
        sampledReplayFrame = null;
      }
      previousMode = nextMode;
      mode = nextMode;
    },

    getMode() {
      return mode;
    },

    selectRacer(code) {
      selectedRacerCode = code;
      if (replayActive) {
        replayActive = false;
        sampledReplayFrame = null;
      }
      previousMode = 'racer_3rd_person';
      mode = 'racer_3rd_person';
    },

    getSelectedRacer() {
      return selectedRacerCode;
    },

    setAutoReplayEnabled(enabled) {
      autoReplayEnabled = enabled;
    },

    setPipVisible(visible) {
      pipVisible = visible;
    },

    togglePip() {
      pipVisible = !pipVisible;
      return pipVisible;
    },

    setPipCorner(corner) {
      pipCorner = corner;
    },

    triggerManualReplay() {
      return startReplaySession(latestIncident);
    },

    dismissReplay() {
      endReplaySession();
    },

    triggerPhotoFinishVar(photoFinish) {
      return startPhotoFinishVarSession(photoFinish);
    },

    recordFrame(frame) {
      replayBuffer.push(frame);
    },

    beginReplayCapture(
      simTimeSec,
      gatePx,
      gatePy,
      gatePz,
      gateQx,
      gateQy,
      gateQz,
      gateQw,
      emActive,
      emPx,
      emPy,
      emPz,
      emQx,
      emQy,
      emQz,
      emQw,
      hasEmPos,
      hasEmQuat,
    ) {
      replayBuffer.beginCaptureFrame(
        simTimeSec,
        gatePx,
        gatePy,
        gatePz,
        gateQx,
        gateQy,
        gateQz,
        gateQw,
        emActive,
        emPx,
        emPy,
        emPz,
        emQx,
        emQy,
        emQz,
        emQw,
        hasEmPos,
        hasEmQuat,
      );
    },

    writeReplayMarble(code, visible, px, py, pz, qx, qy, qz, qw, speed) {
      replayBuffer.writeCaptureMarble(code, visible, px, py, pz, qx, qy, qz, qw, speed);
    },

    endReplayCapture() {
      replayBuffer.endCaptureFrame();
    },

    getReplayBufferBackingByteLength() {
      return replayBuffer.getBackingByteLength();
    },

    notifyIncident(incident) {
      if (!isReplayEligibleIncident(incident.kind)) {
        return;
      }
      if (
        latestSnapshot &&
        latestSnapshot.phase !== 'RACING_10_LAPS' &&
        latestSnapshot.phase !== 'RED_FLAGGED'
      ) {
        return;
      }
      latestIncident = incident;
      const nowSec = latestSnapshot?.raceClockSec ?? incident.startedAtSec;
      const isFinalLapNow =
        latestSnapshot?.phase === 'RACING_10_LAPS' &&
        (latestSnapshot.totalLaps > 1
          ? latestSnapshot.leaderCompletedLaps >= latestSnapshot.totalLaps - 1
          : false);

      if (director) {
        pendingIncident = incident;
        return;
      }

      if (
        autoReplayEnabled &&
        !replayActive &&
        !isFinalLapNow &&
        (nowSec >= replayCooldownUntilSec || incident.kind === 'red_flag') &&
        replayBuffer.getDurationSec() >= 1.2
      ) {
        const started = startReplaySession(incident);
        if (started) {
          replayCooldownUntilSec = nowSec + AUTO_REPLAY_COOLDOWN_SEC;
        }
      }
    },

    resize(width, height) {
      viewWidth = Math.max(320, width);
      viewHeight = Math.max(240, height);
      mainCamera.aspect = viewWidth / viewHeight;
      mainCamera.updateProjectionMatrix();
      const pipRect = computePipPixelRect();
      pipCamera.aspect = pipRect.w / pipRect.h;
      pipCamera.updateProjectionMatrix();
    },

    update(input) {
      const { dt, wallNowMs, snapshot, transforms } = input;
      latestSnapshot = snapshot;
      latestTransforms = transforms;

      const leader = getLeaderTransform(snapshot, transforms);
      const leaderPos = leader?.position ?? sampled.startFinishGate.position;

      if (snapshot.phase !== 'QUALIFYING_SPRINT' || snapshot.isCooldownActive) {
        clearQualifyingPipState();
      }

      if (snapshot.phase === 'FINISHED') {
        pendingIncident = null;
        isReplayPendingDelay = false;
        if (replayActive) {
          endReplaySession();
        }
      }

      if (snapshot.photoFinish?.triggered && pinnedFinishCount === 0 && replayBuffer.size() >= 2) {
        const pf = snapshot.photoFinish;
        pinnedFinishCount = replayBuffer.pinTimeWindow(
          pf.winnerFinishTimeSec - 0.85,
          pf.runnerUpFinishTimeSec + 0.6,
        );
      }

      if (snapshot.phase === 'FINISHED' && snapshot.photoFinish?.triggered && varStage === 'idle') {
        if (snapshot.phaseClockSec >= 1.4) {
          startPhotoFinishVarSession(snapshot.photoFinish);
        }
      }

      if (varActive && varInfo) {
        varStageElapsedSec += dt;
        if (varStage === 'slow_mo') {
          varCursorSimSec += dt * PHOTO_FINISH_SLOW_MO_SPEED;
          if (
            varCursorSimSec >= varInfo.winnerFinishTimeSec ||
            varStageElapsedSec >= PHOTO_FINISH_MAX_SLOW_MO_WALL_SEC
          ) {
            varCursorSimSec = varInfo.winnerFinishTimeSec;
            varStage = 'freeze_frame';
            varStageElapsedSec = 0;
          }
          varSampledFrame = samplePinnedOrBufferFrame(varCursorSimSec);
        } else if (varStage === 'freeze_frame') {
          varSampledFrame = samplePinnedOrBufferFrame(varInfo.winnerFinishTimeSec);
          if (varStageElapsedSec >= PHOTO_FINISH_FREEZE_SEC) {
            varStage = 'winner_confirmed';
            varStageElapsedSec = 0;
          }
        } else if (varStage === 'winner_confirmed') {
          varSampledFrame = samplePinnedOrBufferFrame(varInfo.winnerFinishTimeSec);
          if (varStageElapsedSec >= PHOTO_FINISH_CONFIRM_SEC) {
            varStage = 'completed';
            varActive = false;
            varSampledFrame = null;
          }
        }
        setCameraFovIfChanged(mainCamera, FINISH_CAM_FOV);
        mainCamera.position.copy(finishCamPos);
        mainCamera.lookAt(finishCamLookAt);
        smoothMainPos.copy(finishCamPos);
        smoothMainLook.copy(finishCamLookAt);
        updateVisibleMarbles(wallNowMs, transforms);
        return buildFocusContext();
      }

      if (replayActive) {
        replayWallElapsedSec += dt;
        const speedMultiplier =
          replayCursorSec < replayAnchorTimeSec - 2.0
            ? REPLAY_PRE_ROLL_SPEED
            : REPLAY_PLAYBACK_SPEED;
        replayCursorSec += dt * speedMultiplier;
        if (
          replayCursorSec >= replayEndTimeSec ||
          replayWallElapsedSec >= REPLAY_MAX_DURATION_SEC
        ) {
          endReplaySession();
        } else {
          sampledReplayFrame = replayBuffer.sampleAtTimeScratch(replayCursorSec);
        }
      }

      if (director) {
        if (directorStartMs === null) {
          directorStartMs = wallNowMs;
        }
        const elapsedSec = Math.max(0, (wallNowMs - directorStartMs) / 1000);
        const leaderSampleT = leader?.sampleT ?? sampled.startFinishGate.t;
        const matchedSectorIdx = findSectorIndexForSampleT(leaderSampleT);
        const decision = director.evaluate({
          nowSec: elapsedSec,
          phase: snapshot.phase,
          raceClockSec: snapshot.raceClockSec,
          phaseClockSec: snapshot.phaseClockSec,
          leaderCompletedLaps: snapshot.leaderCompletedLaps,
          totalLaps: snapshot.totalLaps,
          leaderSampleT,
          leaderFinished: snapshot.leaderboard.some((e) => e.status === 'finished'),
          flagStatus: snapshot.flagStatus,
          leaderboard: snapshot.leaderboard,
          isReplayActive: replayActive,
          replayAvailable: replayBuffer.getDurationSec() >= 1.2,
          hasPendingIncident: pendingIncident !== null,
          activeIncident: pendingIncident ?? activeIncident ?? latestIncident,
          sectorCount: sectorRigs.length,
          activeSectorIndex: matchedSectorIdx,
          qualifyingActiveRunnerCodes: snapshot.qualifyingState?.activeRunnerCodes,
          qualifyingLatestLaunchCode: snapshot.qualifyingState?.latestLaunchedCode,
          qualifyingLaunchIndex: snapshot.qualifyingState?.latestLaunchIndex,
          isQualifyingCooldown:
            snapshot.phase === 'QUALIFYING_SPRINT' && Boolean(snapshot.isCooldownActive),
        });
        directorReason = decision.reason;
        isReplayPendingDelay = Boolean(decision.isReplayPendingDelay);
        if (decision.sectorIndex !== undefined && sectorRigs.length > 0) {
          activeSectorRigIndex = clamp(decision.sectorIndex, 0, sectorRigs.length - 1);
        }

        if (
          snapshot.phase === 'QUALIFYING_SPRINT' &&
          decision.pipMode === 'qualifying_launch' &&
          decision.pipActive &&
          decision.pipTargetRacerCode
        ) {
          qualifyingPipActive = true;
          qualifyingPipCode = decision.pipTargetRacerCode;
          qualifyingPipRemainingMs = decision.pipRemainingMs ?? 0;
          const pipTarget = transforms.find((t) => t.code === qualifyingPipCode);
          if (pipTarget) {
            const pipFov = computeDesiredFollowPose(
              pipTarget,
              smoothPipDir,
              dt,
              tmpPipDesiredPos,
              tmpPipDesiredLook,
            );
            // Offset laterally outside the Start/Finish gantry during early launch (t < 0.10)
            if (pipTarget.sampleT < 0.1) {
              const gateBlend = 1 - clamp((pipTarget.sampleT - 0.03) / 0.07, 0, 1);
              const sfSample = sampleTrackFrameInto(sampled, pipTarget.sampleT, scratchCamFrame);
              const latOffset = (sfSample.width * 0.5 + 2.6) * gateBlend;
              tmpPipDesiredPos.x += sfSample.right[0] * latOffset;
              tmpPipDesiredPos.y += sfSample.right[1] * latOffset;
              tmpPipDesiredPos.z += sfSample.right[2] * latOffset;
            }
            if (qualifyingPipCode !== prevQualifyingPipCode) {
              smoothPipPos.copy(tmpPipDesiredPos);
              smoothPipLook.copy(tmpPipDesiredLook);
            } else {
              smoothPipPos.lerp(tmpPipDesiredPos, dampAlpha(7.5, dt));
              smoothPipLook.lerp(tmpPipDesiredLook, dampAlpha(10.0, dt));
            }
            setCameraFovIfChanged(pipCamera, pipFov);
            pipCamera.position.copy(smoothPipPos);
            pipCamera.lookAt(smoothPipLook);
          }
          prevQualifyingPipCode = qualifyingPipCode;
        } else {
          qualifyingPipActive = false;
          qualifyingPipCode = null;
          qualifyingPipRemainingMs = 0;
          prevQualifyingPipCode = null;
        }

        if (decision.pov === 'finish_cam') {
          if (replayActive) {
            endReplaySession();
          }
          pendingIncident = null;
          isReplayPendingDelay = false;
          mode = 'finish_cam';
          previousMode = 'finish_cam';
          selectedRacerCode = decision.targetRacerCode;
        } else if (decision.shouldTriggerReplay && autoReplayEnabled && !replayActive) {
          pipVisible = true;
          isReplayPendingDelay = false;
          const started = startReplaySession(decision.incident ?? pendingIncident);
          pendingIncident = null;
          if (!started && decision.targetRacerCode) {
            selectedRacerCode = decision.targetRacerCode;
            mode = 'trackside';
          }
        } else {
          if (replayActive && decision.pov !== 'incident_replay') {
            endReplaySession();
          }
          if (!replayActive) {
            if (
              pendingIncident &&
              !decision.shouldTriggerReplay &&
              !decision.isReplayPendingDelay &&
              (snapshot.phase === 'RACING_10_LAPS' || snapshot.phase === 'RED_FLAGGED')
            ) {
              pendingIncident = null;
            }
            mode = decision.pov;
            previousMode = decision.pov;
            selectedRacerCode = decision.targetRacerCode;
          }
        }
      }

      if (snapshot.phase === 'TRACK_INTRO') {
        const totalIntroSec = Math.max(1.0, snapshot.phaseClockSec + snapshot.countdownSec);
        const progress = clamp(snapshot.phaseClockSec / totalIntroSec, 0, 1);

        if (progress < 0.74) {
          // Sweep along corners, steep drops, hairpins & chicanes
          const splineProgress = progress / 0.74;
          const camT = clamp(0.04 + splineProgress * 0.9, 0.02, 0.97);
          const lookT = clamp(camT + 0.075, 0.05, 0.995);
          const spCam = sampleTrackFrameInto(sampled, camT, scratchCamFrame);
          const spLook = sampleTrackFrameInto(sampled, lookT, scratchLookFrame);
          const sideSwing = Math.sin(splineProgress * Math.PI * 2.5) * 4.8;

          tmpDesiredPos.set(
            spCam.position[0] + spCam.right[0] * sideSwing - spCam.tangent[0] * 3.8,
            spCam.position[1] + 5.6 + Math.cos(splineProgress * Math.PI * 2) * 1.4,
            spCam.position[2] + spCam.right[2] * sideSwing - spCam.tangent[2] * 3.8,
          );
          tmpDesiredLook.set(spLook.position[0], spLook.position[1] + 0.25, spLook.position[2]);
        } else {
          // Showcase the active inclined conveyor belt climbing back to Start/Finish
          const convProgress = clamp((progress - 0.74) / 0.26, 0, 1);
          const entry = blueprint.conveyor.entryPoint;
          const exit = blueprint.conveyor.exitPoint;
          const beltX = entry[0] + (exit[0] - entry[0]) * convProgress;
          const beltY = entry[1] + (exit[1] - entry[1]) * convProgress;
          const beltZ = entry[2] + (exit[2] - entry[2]) * convProgress;

          tmpVec.set(exit[0] - entry[0], 0, exit[2] - entry[2]);
          if (tmpVec.lengthSq() < 1e-4) {
            tmpVec.set(0, 0, 1);
          } else {
            tmpVec.normalize();
          }
          // Lateral vector perpendicular to conveyor travel
          tmpVec2.set(-tmpVec.z, 0, tmpVec.x);

          tmpDesiredPos.set(
            beltX + tmpVec2.x * 7.5 - tmpVec.x * 4.2,
            beltY + 5.4,
            beltZ + tmpVec2.z * 7.5 - tmpVec.z * 4.2,
          );
          tmpDesiredLook.set(
            beltX + tmpVec.x * 3.5,
            beltY + 0.6,
            beltZ + tmpVec.z * 3.5,
          );
        }

        const flyAlpha = snapshot.phaseClockSec < 0.08 ? 1.0 : dampAlpha(4.8, dt);
        smoothMainPos.lerp(tmpDesiredPos, flyAlpha);
        smoothMainLook.lerp(tmpDesiredLook, dampAlpha(6.2, dt));
        setCameraFovIfChanged(mainCamera, 50);
        mainCamera.position.copy(smoothMainPos);
        mainCamera.lookAt(smoothMainLook);
        return buildFocusContext();
      }

      if (replayActive && sampledReplayFrame) {
        const incidentCode = activeIncident?.primaryCode;
        const replayPose = incidentCode ? sampledReplayFrame.marbles[incidentCode] : undefined;
        const focusPos =
          replayPose && replayPose.visible
            ? replayPose.position
            : (activeIncident?.position ?? leaderPos);

        const angle = 0.65 + (replayCursorSec - replayStartTimeSec) * 0.35;
        tmpDesiredPos.set(
          focusPos[0] + Math.cos(angle) * 4.4,
          focusPos[1] + 2.6,
          focusPos[2] + Math.sin(angle) * 4.4,
        );
        tmpDesiredLook.set(focusPos[0], focusPos[1], focusPos[2]);
        smoothMainPos.lerp(tmpDesiredPos, dampAlpha(7.5, dt));
        smoothMainLook.lerp(tmpDesiredLook, dampAlpha(10.0, dt));
        setCameraFovIfChanged(mainCamera, 44);
        mainCamera.position.copy(smoothMainPos);
        mainCamera.lookAt(smoothMainLook);

        // PiP always tracks live race leader (snap on first replay frame so Qualifying PiP never bleeds over)
        if (leader) {
          const pipFov = computeDesiredFollowPose(
            leader,
            smoothPipDir,
            dt,
            tmpPipDesiredPos,
            tmpPipDesiredLook,
          );
          if (replayJustStarted) {
            smoothPipPos.copy(tmpPipDesiredPos);
            smoothPipLook.copy(tmpPipDesiredLook);
            replayJustStarted = false;
          } else {
            smoothPipPos.lerp(tmpPipDesiredPos, dampAlpha(6.5, dt));
            smoothPipLook.lerp(tmpPipDesiredLook, dampAlpha(9.0, dt));
          }
          setCameraFovIfChanged(pipCamera, pipFov);
          pipCamera.position.copy(smoothPipPos);
          pipCamera.lookAt(smoothPipLook);
        } else {
          replayJustStarted = false;
        }
      } else if (mode === 'spectator') {
        spectatorElapsedSec += dt;
        spectatorDwellSec += dt;
        if (spectatorDwellSec >= SPECTATOR_MIN_DWELL_SEC) {
          let bestIdx = activeSpectatorIdx;
          let bestDist = Number.POSITIVE_INFINITY;
          grandstands.forEach((bay, idx) => {
            const d = Math.hypot(
              bay.position.x - leaderPos[0],
              bay.position.z - leaderPos[2],
            );
            if (d < bestDist) {
              bestDist = d;
              bestIdx = idx;
            }
          });
          if (bestIdx !== activeSpectatorIdx) {
            activeSpectatorIdx = bestIdx;
            spectatorDwellSec = 0;
          }
        }

        const bay = grandstands[activeSpectatorIdx] ?? grandstands[0]!;
        const swayX = Math.sin(spectatorElapsedSec * 1.1) * 0.04;
        const swayY = Math.cos(spectatorElapsedSec * 0.85) * 0.03;
        tmpDesiredPos.set(
          bay.position.x + swayX,
          bay.position.y + swayY,
          bay.position.z,
        );
        tmpDesiredLook.set(leaderPos[0], leaderPos[1], leaderPos[2]);
        smoothMainPos.lerp(tmpDesiredPos, dampAlpha(4.0, dt));
        smoothMainLook.lerp(tmpDesiredLook, dampAlpha(5.5, dt));
        setCameraFovIfChanged(mainCamera, 40);
        mainCamera.position.copy(smoothMainPos);
        mainCamera.lookAt(smoothMainLook);
      } else if (mode === 'drone') {
        const p1Gap = snapshot.leaderboard[1]?.gapToLeaderSec ?? 99;
        const isTightDuel = p1Gap > 0 && p1Gap < 0.25;
        const isFinalLap = snapshot.leaderCompletedLaps >= snapshot.totalLaps - 1;
        const orbitRadius = isTightDuel || isFinalLap ? 13.5 : 21.0;
        const orbitHeight = isTightDuel ? 9.5 : 15.0 + Math.sin(droneAngleRad * 1.2) * 3.0;
        droneAngleRad += dt * (isTightDuel ? 0.38 : 0.24);

        const anchorX = leaderPos[0] * 0.72 + trackCenter.x * 0.28;
        const anchorY = leaderPos[1];
        const anchorZ = leaderPos[2] * 0.72 + trackCenter.z * 0.28;

        tmpDesiredPos.set(
          anchorX + Math.cos(droneAngleRad) * orbitRadius,
          anchorY + orbitHeight,
          anchorZ + Math.sin(droneAngleRad) * orbitRadius,
        );
        tmpDesiredLook.set(leaderPos[0], leaderPos[1] - 0.5, leaderPos[2]);
        smoothMainPos.lerp(tmpDesiredPos, dampAlpha(3.4, dt));
        smoothMainLook.lerp(tmpDesiredLook, dampAlpha(5.2, dt));
        setCameraFovIfChanged(mainCamera, 54);
        mainCamera.position.copy(smoothMainPos);
        mainCamera.lookAt(smoothMainLook);
      } else if (mode === 'finish_cam') {
        smoothMainPos.copy(finishCamPos);
        smoothMainLook.copy(finishCamLookAt);
        setCameraFovIfChanged(mainCamera, FINISH_CAM_FOV);
        mainCamera.position.copy(finishCamPos);
        mainCamera.lookAt(finishCamLookAt);
      } else if (mode === 'trackside') {
        const focusTarget =
          (selectedRacerCode ? transforms.find((t) => t.code === selectedRacerCode) : undefined) ??
          leader;
        const focusPos = focusTarget?.position ?? leaderPos;
        const useLegacyMount =
          snapshot.phase === 'GRID_READY' ||
          directorReason === 'race_start_grid' ||
          directorReason === 'qualifying_grid' ||
          (focusTarget && focusTarget.sampleT > 0.94 && snapshot.phase === 'RACING_10_LAPS');

        if (useLegacyMount || sectorRigs.length === 0) {
          prevRenderedSectorRigId = null;
          const mount = chooseTracksideMount(snapshot, focusTarget, dt);
          if (mount) {
            smoothMainPos.copy(mount.position);
            tmpDesiredLook.set(
              focusPos[0] * 0.7 + mount.lookAt.x * 0.3,
              focusPos[1] * 0.7 + mount.lookAt.y * 0.3,
              focusPos[2] * 0.7 + mount.lookAt.z * 0.3,
            );
            if (prevRenderedMode !== 'trackside') {
              smoothMainLook.copy(tmpDesiredLook);
            } else {
              smoothMainLook.lerp(tmpDesiredLook, dampAlpha(6.5, dt));
            }
            setCameraFovIfChanged(mainCamera, mount.fov);
            mainCamera.position.copy(smoothMainPos);
            mainCamera.lookAt(smoothMainLook);
          }
        } else {
          if (!director) {
            mountDwellSec += dt;
            const desiredIdx = findSectorIndexForSampleT(
              focusTarget?.sampleT ?? sampled.startFinishGate.t,
            );
            if (desiredIdx !== activeSectorRigIndex && mountDwellSec >= TRACKSIDE_MIN_DWELL_SEC) {
              activeSectorRigIndex = desiredIdx;
              mountDwellSec = 0;
            }
          }
          let rig = sectorRigs[activeSectorRigIndex] ?? sectorRigs[0]!;
          const isNewCut = prevRenderedMode !== 'trackside' || prevRenderedSectorRigId !== rig.id;
          if (isNewCut && cachedOccluders.length > 0) {
            const cutCheck = recheckRigSightlineAtCut(rig, focusPos, cachedOccluders);
            if (!cutCheck.clear) {
              rig = resolveClearCameraRig(rig, sampled, cachedOccluders);
              sectorRigs[activeSectorRigIndex] = rig;
            }
          }

          tmpDesiredLook.set(
            focusPos[0] * 0.82 + rig.lookAt[0] * 0.18,
            focusPos[1] * 0.82 + rig.lookAt[1] * 0.18,
            focusPos[2] * 0.82 + rig.lookAt[2] * 0.18,
          );
          const camDist = Math.hypot(
            rig.position[0] - focusPos[0],
            rig.position[1] - focusPos[1],
            rig.position[2] - focusPos[2],
          );
          const farRatio = clamp((camDist - 9) / 23, 0, 1);
          const targetTelephotoFov =
            rig.maxTelephotoFov - farRatio * (rig.maxTelephotoFov - rig.minTelephotoFov);

          smoothMainPos.set(rig.position[0], rig.position[1], rig.position[2]);
          if (isNewCut) {
            // Crisp MotoGP/F1 broadcast cut directly to the new sector camera rig
            smoothMainLook.copy(tmpDesiredLook);
            setCameraFovIfChanged(mainCamera, targetTelephotoFov);
          } else {
            smoothMainLook.lerp(tmpDesiredLook, dampAlpha(7.5, dt));
            setCameraFovIfChanged(
              mainCamera,
              mainCamera.fov + (targetTelephotoFov - mainCamera.fov) * dampAlpha(3.8, dt),
            );
          }
          mainCamera.position.copy(smoothMainPos);
          mainCamera.lookAt(smoothMainLook);
          prevRenderedSectorRigId = rig.id;
        }
      } else if (mode === 'racer_3rd_person') {
        const chosenCode = selectedRacerCode ?? leader?.code ?? null;
        const target =
          (chosenCode ? transforms.find((t) => t.code === chosenCode) : undefined) ?? leader;
        if (target) {
          const sample = sampleTrackFrameInto(sampled, target.sampleT, scratchCamFrame);
          const speed = Math.hypot(target.velocity[0], target.velocity[1], target.velocity[2]);
          const dir = tmpVec.set(sample.tangent[0], sample.tangent[1] * 0.3, sample.tangent[2]);
          if (speed > 1.5) {
            tmpVec2.set(target.velocity[0], target.velocity[1] * 0.2, target.velocity[2]).normalize();
            dir.lerp(tmpVec2, 0.52);
          }
          if (dir.lengthSq() < 1e-5) dir.set(0, 0, 1);
          else dir.normalize();

          smoothThirdDir.lerp(dir, dampAlpha(5.0, dt)).normalize();
          tmpDesiredPos.set(
            target.position[0] - smoothThirdDir.x * 2.65,
            target.position[1] + 1.38 - smoothThirdDir.y * 0.7,
            target.position[2] - smoothThirdDir.z * 2.65,
          );
          tmpDesiredLook.set(
            target.position[0] + smoothThirdDir.x * 4.4,
            target.position[1] + 0.05,
            target.position[2] + smoothThirdDir.z * 4.4,
          );
          smoothMainPos.lerp(tmpDesiredPos, dampAlpha(9.5, dt));
          smoothMainLook.lerp(tmpDesiredLook, dampAlpha(11.0, dt));
          const dynamicFov = clamp(56 + (speed / 18) * 12, 56, 68);
          setCameraFovIfChanged(
            mainCamera,
            mainCamera.fov + (dynamicFov - mainCamera.fov) * dampAlpha(5.0, dt),
          );
          mainCamera.position.copy(smoothMainPos);
          mainCamera.lookAt(smoothMainLook);
        }
      } else {
        // follow_leader (and idle incident_replay fallback when no buffer yet)
        if (leader) {
          const fov = computeDesiredFollowPose(
            leader,
            smoothFollowDir,
            dt,
            tmpDesiredPos,
            tmpDesiredLook,
          );
          smoothMainPos.lerp(tmpDesiredPos, dampAlpha(6.8, dt));
          smoothMainLook.lerp(tmpDesiredLook, dampAlpha(9.2, dt));
          setCameraFovIfChanged(mainCamera, fov);
          mainCamera.position.copy(smoothMainPos);
          mainCamera.lookAt(smoothMainLook);
        }
      }

      prevRenderedMode = varActive ? 'finish_cam' : mode;
      if (prevRenderedMode !== 'trackside') {
        prevRenderedSectorRigId = null;
      }

      updateVisibleMarbles(wallNowMs, transforms);
      return buildFocusContext();
    },

    render(renderer, scene, applyReplayFrame, restoreLiveFrame) {
      if (varActive) {
        let appliedVar = false;
        let restoredVar = false;
        try {
          if (varSampledFrame) {
            applyReplayFrame(varSampledFrame);
            appliedVar = true;
          }
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, viewWidth, viewHeight);
          renderer.render(scene, mainCamera);
          if (appliedVar) {
            restoreLiveFrame();
            restoredVar = true;
          }
        } finally {
          if (appliedVar && !restoredVar) {
            restoreLiveFrame();
          }
          renderer.setScissorTest(false);
          renderer.setScissor(0, 0, viewWidth, viewHeight);
          renderer.setViewport(0, 0, viewWidth, viewHeight);
        }
        return;
      }

      if (replayActive && sampledReplayFrame) {
        const prevAutoClear = renderer.autoClear;
        renderer.autoClear = false;
        let appliedReplay = false;
        let restoredLive = false;

        try {
          // Pass 1: Main Incident Replay Viewport
          applyReplayFrame(sampledReplayFrame);
          appliedReplay = true;
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, viewWidth, viewHeight);
          renderer.clear(true, true, true);
          renderer.render(scene, mainCamera);

          // Always restore live scene transforms immediately after replay pass
          restoreLiveFrame();
          restoredLive = true;

          // Pass 2: Live Race PiP Viewport in corner
          if (pipVisible) {
            const rect = computePipPixelRect();
            const pipAspect = rect.w / rect.h;
            if (Math.abs(pipCamera.aspect - pipAspect) > 1e-4) {
              pipCamera.aspect = pipAspect;
              pipCamera.updateProjectionMatrix();
            }

            renderer.setScissorTest(true);
            renderer.setViewport(rect.x, rect.y, rect.w, rect.h);
            renderer.setScissor(rect.x, rect.y, rect.w, rect.h);
            renderer.clear(true, true, true);
            renderer.render(scene, pipCamera);
          }
        } finally {
          if (appliedReplay && !restoredLive) {
            restoreLiveFrame();
          }
          renderer.setScissorTest(false);
          renderer.setScissor(0, 0, viewWidth, viewHeight);
          renderer.setViewport(0, 0, viewWidth, viewHeight);
          renderer.autoClear = prevAutoClear;
        }
        return;
      }

      if (qualifyingPipActive && pipVisible) {
        const prevAutoClear = renderer.autoClear;
        renderer.autoClear = false;
        try {
          // Pass 1: Main Qualifying Follow Viewport
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, viewWidth, viewHeight);
          renderer.clear(true, true, true);
          renderer.render(scene, mainCamera);

          // Pass 2: Qualifying Launch Cam PiP Viewport (bottom-right)
          const rect = computePipPixelRect();
          const pipAspect = rect.w / rect.h;
          if (Math.abs(pipCamera.aspect - pipAspect) > 1e-4) {
            pipCamera.aspect = pipAspect;
            pipCamera.updateProjectionMatrix();
          }
          renderer.setScissorTest(true);
          renderer.setViewport(rect.x, rect.y, rect.w, rect.h);
          renderer.setScissor(rect.x, rect.y, rect.w, rect.h);
          renderer.clear(true, true, true);
          renderer.render(scene, pipCamera);
        } finally {
          renderer.setScissorTest(false);
          renderer.setScissor(0, 0, viewWidth, viewHeight);
          renderer.setViewport(0, 0, viewWidth, viewHeight);
          renderer.autoClear = prevAutoClear;
        }
        return;
      }

      try {
        renderer.setScissorTest(false);
        renderer.setScissor(0, 0, viewWidth, viewHeight);
        renderer.setViewport(0, 0, viewWidth, viewHeight);
        renderer.render(scene, mainCamera);
      } finally {
        renderer.setScissorTest(false);
        renderer.setScissor(0, 0, viewWidth, viewHeight);
        renderer.setViewport(0, 0, viewWidth, viewHeight);
      }
    },

    getFocusContext: buildFocusContext,
    getPipRectNormalized,
    getPipPixelRect() {
      const rect = computePipPixelRect();
      return {
        ...rect,
        visible: (replayActive || qualifyingPipActive) && pipVisible && !varActive,
      };
    },

    getReplayBuffer() {
      return replayBuffer;
    },

    bakeSightlines(occluderRoots) {
      cachedOccluders = collectOccluderMeshes(occluderRoots);
      sectorRigs = [...bakeSectorCameraRigs(sectorRigs, sampled, cachedOccluders)];
      const finishCheck = checkRigSightlineOcclusion(
        sideOnFinishPose.from,
        [sideOnFinishPose.to],
        cachedOccluders,
      );
      finishCamBakedClear = finishCheck.clear;
      const launchPose = computeQualifyingLaunchCamPose(sampled);
      const launchCheck = checkRigSightlineOcclusion(
        launchPose.from,
        [launchPose.gateTarget, launchPose.midTarget, launchPose.exitTarget],
        cachedOccluders,
      );
      launchCamBakedClear = launchCheck.clear;
      launchCamBlocker = launchCheck.firstBlockerName;
      return sectorRigs;
    },

    getBakedSightlineSummary() {
      const clearRigs = sectorRigs.filter((r) => r.sightlineClear !== false).length;
      return {
        totalRigs: sectorRigs.length,
        clearRigs,
        finishCamClear: finishCamBakedClear,
        launchCamClear: launchCamBakedClear,
        launchCamBlocker,
      };
    },

    getSectorRigs() {
      return sectorRigs;
    },

    getActiveSectorRig() {
      return sectorRigs[activeSectorRigIndex] ?? null;
    },

    clearReplayBuffer() {
      replayBuffer.clear();
      endReplaySession();
      replayWallElapsedSec = 0;
      visibleRacerCodes = [];
      replayCooldownUntilSec = -999;
      latestIncident = null;
      activeIncident = null;
      pendingIncident = null;
      isReplayPendingDelay = false;
      clearQualifyingPipState();
      pinnedFinishCount = 0;
      varActive = false;
      varStage = 'idle';
      varInfo = null;
      varStageElapsedSec = 0;
      varSampledFrame = null;
      activeSectorRigIndex = 0;
      prevRenderedSectorRigId = null;
      director?.reset();
      directorStartMs = null;
    },
  };
}
