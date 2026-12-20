import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { getAnthemEngine } from '../audio/anthemEngine';
import { getAudioMasterBus } from '../audio/audioMasterBus';
import {
  DEFAULT_TRANSITION_MAX_WAIT_MS,
  DEFAULT_TRANSITION_MIN_BUFFER_MS,
  getGlobalCommentatorController,
  type CommentatorState,
  type CommentatorUserAbortReason,
  type GlobalCommentatorController,
  type RacerSeasonStats,
  type WaitForUtteranceOptions,
} from '../audio/commentatorEngine';
import { getSharedLlmCommentatorEngine } from '../audio/llmCommentatorEngine';
import {
  createNeuralTtsEngine,
  getGlobalNeuralTtsEngine,
  type NeuralTtsEngine,
  type NeuralTtsEngineOptions,
  type NeuralTtsLoadProgress,
} from '../audio/neuralTtsEngine';
import {
  createRaceAudioEngine,
  type AudioChannelVolumes,
  type RaceAudioState,
} from '../audio/raceAudioEngine';
import { COUNTRY_BY_CODE } from '../data/countries';
import type { RaceScenario } from '../engine/raceAdapter';
import type { Country, CountryCode, RaceResultInput, RaceWeather } from '../types/tournament';
import {
  createCameraManager,
  type CameraFocusContext,
  type CameraPovMode,
  type PipRectNormalized,
} from './cameraManager';
import {
  createEmergencyMarbleMesh,
  createMarbleMesh,
  preloadCountryFlagTextures,
  type BuiltMarbleMesh,
} from './marbleFactory';
import { advanceMarbleRollQuaternion } from './marbleRolling';
import {
  createRaceSimulationController,
  type QualifyingEntrySnapshot,
  type RacePhase,
  type RaceSimulationController,
  type RaceTelemetrySnapshot,
} from './raceController';
import { resolveCircuitBiome } from './biomeCatalog';
import {
  buildSectorCameraRigs,
  collectSightlineExclusionCorridors,
  computeSideOnFinishCamPose,
} from './cameraSightlines';
import {
  createHighlightRecorder,
  type HighlightPlaybackState,
  type HighlightRecorder,
} from './highlightRecorder';
import {
  REPLAY_CAPTURE_INTERVAL_SEC,
  type ReplayFrame,
} from './replayBuffer';
import { buildStadiumDecor } from './stadiumDecor';
import { buildStadiumBackdrop, STADIUM_THEMES } from './stadiumThemes';
import { buildTrackTerrain } from './terrainBuilder';
import { buildTrackVisuals } from './trackBuilder';
import { sampleTrackUpInto } from './trackSpline';
import {
  isLocalAiAllowedForProfile,
  resolvePerformanceProfile,
  type PerformanceMode,
} from './performancePreset';
import { MARBLE_RADIUS, PHYSICS_DT, type TrackBlueprint } from './trackTypes';
import {
  createRaceVisualEffects,
  type VisualEffectsParticipantSpec,
} from './visualEffects';
import { createWeatherVisuals, normalizeLiveWeather } from './weatherSystem';

export type LiveCameraMode = CameraPovMode;

export type BroadcastBannerKind =
  | 'qualifying_pole'
  | 'yellow_flag'
  | 'fastest_lap'
  | 'dnf'
  | 'weather_alert'
  | 'final_lap'
  | 'photo_finish'
  | 'red_flag';

export interface BroadcastBanner {
  readonly id: string;
  readonly kind: BroadcastBannerKind;
  readonly title: string;
  readonly subtitle: string;
  readonly expiresAtMs: number;
}

export interface LiveHudSnapshot {
  readonly telemetry: RaceTelemetrySnapshot;
  readonly cameraFocus: CameraFocusContext;
  readonly pipRect: PipRectNormalized;
  readonly banner: BroadcastBanner | null;
  readonly commentary: CommentatorState;
  readonly audio: RaceAudioState;
  readonly highlights?: HighlightPlaybackState | null;
}

export interface LiveRaceEngineOptions {
  readonly container: HTMLElement;
  readonly blueprint: TrackBlueprint;
  readonly participantCodes: readonly CountryCode[];
  readonly gridSize: number;
  readonly totalLaps?: number;
  readonly weather?: RaceWeather;
  readonly scenario?: RaceScenario;
  readonly seed?: string;
  readonly skipTrackIntro?: boolean;
  readonly trackIntroDurationSec?: number;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly seasonStatsByCode?: Readonly<Record<CountryCode, RacerSeasonStats>>;
  readonly existingTrackRecordMs?: number | null;
  readonly signal?: AbortSignal;
  readonly rendererFactory?: () => THREE.WebGLRenderer;
  readonly neuralTtsOptions?: Partial<NeuralTtsEngineOptions>;
  readonly performanceMode?: PerformanceMode;
  readonly initialAudioSettings?: {
    readonly masterMuted: boolean;
    readonly masterVolume: number;
    readonly commentatorEnabled: boolean;
    readonly commentatorVolume: number;
    readonly localAiCommentaryEnabled?: boolean;
    readonly crowdVolume: number;
    readonly marbleSfxVolume: number;
  };
  readonly onLoadingProgress?: (progress: NeuralTtsLoadProgress) => void;
  readonly onTelemetry?: (snapshot: RaceTelemetrySnapshot) => void;
  readonly onHudUpdate?: (hud: LiveHudSnapshot) => void;
  readonly onStartingGridReady?: (entries: readonly QualifyingEntrySnapshot[]) => void;
  readonly onRaceComplete?: (result: RaceResultInput) => void;
  readonly onError?: (message: string) => void;
}

export interface LiveRaceEngine {
  unlockAudio(): void;
  setMuted(muted: boolean): void;
  setAudioVolumes(volumes: Partial<AudioChannelVolumes>): void;
  resetAudioVolumes(): void;
  setTtsEnabled(enabled: boolean): void;
  setLocalAiEnabled?(enabled: boolean): void;
  setPerformanceMode?(mode: PerformanceMode): void;
  proceedFromStartingGrid?(): void;
  isPostRaceSequenceActive?(): boolean;
  hasHighlightClips?(): boolean;
  playHighlightsReel?(options?: { readonly maxDurationSec?: number }): Promise<void>;
  getHighlightRecorderBackingBytes?(): number;
  getPodiumFinishTimings?(): Readonly<
    Record<
      CountryCode,
      { readonly finishTimeSec: number | null; readonly gapToLeaderSec: number | null }
    >
  >;
  waitForCurrentUtteranceToFinish?(options?: WaitForUtteranceOptions): Promise<void>;
  isCommentatorSpeaking?(): boolean;
  waitForCurrentSpeechToFinish(maxWaitMs?: number): Promise<void>;
  waitForSpeechFinishWithBuffer?(minPauseMs?: number, maxWaitMs?: number): Promise<void>;
  getMasterAudioStream(): MediaStream | null;
  resize(width: number, height: number): void;
  getSnapshot(): RaceTelemetrySnapshot;
  dispose(options?: { readonly abortSpeechReason?: CommentatorUserAbortReason }): void;
}

export const MAX_FRAME_DT = 0.05;
export const MAX_PHYSICS_SUBSTEPS = 4;

const HUD_THROTTLE_MS = 125; // ~8 Hz (strictly within 5–10 Hz)

const MATERIAL_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'envMap',
  'lightMap',
  'clearcoatNormalMap',
  'specularMap',
] as const;

function disposeMaterialAndTextures(material: THREE.Material): void {
  const matRecord = material as unknown as Record<string, unknown>;
  for (const key of MATERIAL_TEXTURE_KEYS) {
    const candidate = matRecord[key];
    if (candidate && typeof candidate === 'object' && 'dispose' in candidate) {
      const disposable = candidate as { dispose?: () => void };
      if (typeof disposable.dispose === 'function') {
        disposable.dispose();
      }
    }
  }
  material.dispose();
}

function disposeSceneResources(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh && typeof obj.dispose === 'function') {
      obj.dispose();
    }
    const meshLike = obj as unknown as {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (meshLike.geometry && typeof meshLike.geometry.dispose === 'function') {
      meshLike.geometry.dispose();
    }
    if (Array.isArray(meshLike.material)) {
      for (const mat of meshLike.material) {
        if (mat) disposeMaterialAndTextures(mat);
      }
    } else if (meshLike.material) {
      disposeMaterialAndTextures(meshLike.material);
    }
  });
  scene.background = null;
  scene.environment = null;
  scene.fog = null;
  scene.clear();
}

let rapierInitPromise: Promise<void> | null = null;
export function ensureRapierInit(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

function buildFallbackCountry(code: CountryCode): Country {
  return {
    code,
    iso2: code.slice(0, 2).toLowerCase(),
    name: code,
    region: 'europe',
    flagColors: ['#3F3F46', '#F4F4F5'],
    marblePattern: 'split',
    racerPool: [
      'Alex Uno',
      'Blake Dos',
      'Casey Tres',
      'Devon Four',
      'Ellis Five',
      'Flynn Six',
      'Gray Seven',
      'Harper Eight',
      'Indigo Nine',
      'Jules Ten',
    ],
  };
}

export async function createLiveRaceEngine(
  options: LiveRaceEngineOptions,
): Promise<LiveRaceEngine> {
  options.onLoadingProgress?.({
    status: 'loading',
    backend: 'none',
    progressPercent: 10,
    message: 'Initializing Rapier3D physics engine...',
  });
  await ensureRapierInit();
  if (options.signal?.aborted) {
    throw new Error('Live 3D race initialization was aborted.');
  }
  options.onLoadingProgress?.({
    status: 'loading',
    backend: 'none',
    progressPercent: 25,
    message: 'Building 3D circuit & stadium arena...',
  });

  const { container, blueprint, onTelemetry, onHudUpdate, onRaceComplete, onError } = options;
  let viewportWidth = Math.max(320, container.clientWidth || 960);
  let viewportHeight = Math.max(240, container.clientHeight || 540);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = options.rendererFactory
      ? options.rendererFactory()
      : new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'WebGL initialization failed.';
    onError?.(message);
    throw err;
  }

  let currentPerfMode: PerformanceMode = options.performanceMode ?? 'auto';
  let activePerfProfile = resolvePerformanceProfile(currentPerfMode);
  let userLocalAiEnabled = options.initialAudioSettings?.localAiCommentaryEnabled ?? true;
  let contextLost = false;

  const isRendererContextLost = (): boolean => {
    if (contextLost) return true;
    const gl =
      typeof (renderer as unknown as { getContext?: () => unknown }).getContext === 'function'
        ? (renderer as unknown as { getContext: () => { isContextLost?: () => boolean } | null }).getContext()
        : null;
    return Boolean(gl && typeof gl.isContextLost === 'function' && gl.isContextLost());
  };

  const handleContextLost = (event: Event): void => {
    event.preventDefault?.();
    contextLost = true;
  };
  const handleContextRestored = (): void => {
    contextLost = false;
    renderer.shadowMap.needsUpdate = true;
  };
  const rendererCanvas = renderer.domElement as
    | (HTMLCanvasElement & { addEventListener?: typeof window.addEventListener; removeEventListener?: typeof window.removeEventListener })
    | undefined;
  if (rendererCanvas && typeof rendererCanvas.addEventListener === 'function') {
    rendererCanvas.addEventListener('webglcontextlost', handleContextLost);
    rendererCanvas.addEventListener('webglcontextrestored', handleContextRestored);
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePerfProfile.maxPixelRatio));
  renderer.setSize(viewportWidth, viewportHeight);
  renderer.shadowMap.enabled = activePerfProfile.shadowsEnabled;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  const controller: RaceSimulationController = createRaceSimulationController(RAPIER, {
    blueprint,
    participantCodes: options.participantCodes,
    gridSize: options.gridSize,
    totalLaps: options.totalLaps ?? 10,
    weather: options.weather,
    scenario: options.scenario,
    seed: options.seed,
    deferPhaseTransitions: true,
  });

  const sectorCameraRigs = buildSectorCameraRigs(blueprint, controller.sampled);
  const sightlineCorridors = collectSightlineExclusionCorridors(
    blueprint,
    controller.sampled,
    sectorCameraRigs,
  );

  const cameraManager = createCameraManager({
    blueprint,
    sampled: controller.sampled,
    width: viewportWidth,
    height: viewportHeight,
    autoReplayOnIncident: true,
    enableAutoDirector: true,
    sectorRigs: sectorCameraRigs,
  });

  const theme = STADIUM_THEMES[blueprint.stadiumTheme];
  const fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);
  scene.background = new THREE.Color(theme.skyColor);
  scene.fog = fog;

  const circuitBiome = resolveCircuitBiome(blueprint);
  const terrain = buildTrackTerrain(controller.sampled, blueprint, circuitBiome, {
    sightlineCorridors,
  });
  const stadiumBackdrop = buildStadiumBackdrop(theme, controller.sampled.bounds, {
    includeFlatGround: false,
    includePerimeterStands: false,
    terrainHeightAt: terrain.getHeightAt,
    shadowsEnabled: activePerfProfile.shadowsEnabled,
    shadowMapSize: activePerfProfile.shadowMapSize,
  });
  const stadiumDecor = buildStadiumDecor(theme, controller.sampled, blueprint, {
    terrainHeightAt: terrain.getHeightAt,
    waterLevelY: terrain.waterLevelY,
    sceneryDensityScale: activePerfProfile.sceneryDensityScale,
    sightlineCorridors,
  });
  const trackVisuals = buildTrackVisuals(blueprint, controller.sampled, theme);
  const weatherVisuals = createWeatherVisuals(
    normalizeLiveWeather(options.weather),
    controller.sampled.bounds,
    theme,
    { particleDensityScale: activePerfProfile.particleDensityScale },
  );

  scene.add(
    stadiumBackdrop.lights,
    terrain.group,
    stadiumBackdrop.group,
    stadiumDecor.group,
    trackVisuals.group,
    weatherVisuals.group,
  );
  scene.updateMatrixWorld(true);
  cameraManager.bakeSightlines?.([
    terrain.group,
    stadiumDecor.group,
    stadiumBackdrop.group,
    trackVisuals.group,
  ]);

  // Start gate visual bar
  const gateTr = controller.getStartGateTransform();
  const gateGeo = new THREE.BoxGeometry(gateTr.width + 0.2, 0.42, 0.16);
  const gateMat = new THREE.MeshStandardMaterial({
    color: '#DC2626',
    emissive: '#991B1B',
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  const gateMesh = new THREE.Mesh(gateGeo, gateMat);
  gateMesh.frustumCulled = true;
  gateMesh.castShadow = false;
  gateMesh.position.set(gateTr.position[0], gateTr.position[1], gateTr.position[2]);
  gateMesh.quaternion.set(
    gateTr.quaternion[0],
    gateTr.quaternion[1],
    gateTr.quaternion[2],
    gateTr.quaternion[3],
  );
  scene.add(gateMesh);

  // Participant marble meshes + pooled 3D Visual FX (sparks & speed/FL trails)
  void preloadCountryFlagTextures(options.participantCodes, 1200);
  const marbleMeshes = new Map<CountryCode, BuiltMarbleMesh>();
  const marbleRollQuats = new Map<CountryCode, THREE.Quaternion>();
  const fxParticipants: VisualEffectsParticipantSpec[] = [];
  const participantPrimaryColor = new Map<CountryCode, string>();
  const scratchInitRollAxis = new THREE.Vector3(0, 1, 0);
  for (const code of options.participantCodes) {
    const country = COUNTRY_BY_CODE[code] ?? buildFallbackCountry(code);
    const built = createMarbleMesh(country);
    marbleMeshes.set(code, built);
    marbleRollQuats.set(code, new THREE.Quaternion().setFromAxisAngle(scratchInitRollAxis, -Math.PI * 0.5));
    scene.add(built.mesh);
    fxParticipants.push({
      code,
      primaryColor: country.flagColors[0],
      secondaryColor: country.flagColors[1],
    });
    participantPrimaryColor.set(code, country.flagColors[0]);
  }

  const visualEffects = createRaceVisualEffects({
    participants: fxParticipants,
    particleDensityScale: activePerfProfile.particleDensityScale,
  });
  scene.add(visualEffects.group);

  // Emergency Marble mesh (hidden until Yellow Flag activates)
  const emergencyVisual = createEmergencyMarbleMesh();
  const emergencyRollQuat = new THREE.Quaternion();
  emergencyVisual.mesh.visible = false;
  scene.add(emergencyVisual.mesh);

  let hudDirty = true;

  const audioEngine = createRaceAudioEngine({
    initialMuted: options.initialAudioSettings?.masterMuted,
    initialVolumes: options.initialAudioSettings
      ? {
          master: options.initialAudioSettings.masterVolume,
          commentator: options.initialAudioSettings.commentatorVolume,
          crowd: options.initialAudioSettings.crowdVolume,
          marbleSfx: options.initialAudioSettings.marbleSfxVolume,
        }
      : undefined,
    onStateChange: () => {
      hudDirty = true;
    },
  });
  if (getAudioMasterBus().getState().unlocked) {
    audioEngine.unlock();
  }

  const hasCustomNeuralTts = Boolean(
    options.neuralTtsOptions?.loader || options.neuralTtsOptions?.workerFactory,
  );
  const neuralTts: NeuralTtsEngine = hasCustomNeuralTts
    ? createNeuralTtsEngine({
        ...options.neuralTtsOptions,
        audioEngine,
        onProgress: options.onLoadingProgress,
      })
    : getGlobalNeuralTtsEngine({
        ...options.neuralTtsOptions,
        audioEngine,
        onProgress: options.onLoadingProgress,
      });

  let disposed = false;
  let rafId = 0;
  let commentator: GlobalCommentatorController | null = null;
  let unsubscribeCommentator: (() => void) | null = null;
  let awaitingTransitionKey: string | null = null;
  const highlightRecorder: HighlightRecorder = createHighlightRecorder({
    racerRoster: options.racerRoster,
  });
  let highlightsPlaying = false;
  let highlightsElapsedSec = 0;
  let highlightsMaxDurationSec: number | null = null;
  let currentHighlightClipIndex: number | null = null;
  let waitingHighlightClipGate = false;
  let activeHighlightsState: HighlightPlaybackState | null = null;
  let highlightsClosingCommentTriggered = false;
  let resolveHighlightsReel: (() => void) | null = null;
  const finishHighlightCamPose = computeSideOnFinishCamPose(controller.sampled);
  const highlightCamPos = new THREE.Vector3();
  const highlightCamLook = new THREE.Vector3();

  const finishHighlightsSession = (): void => {
    const resolver = resolveHighlightsReel;
    resolveHighlightsReel = null;
    waitingHighlightClipGate = false;
    currentHighlightClipIndex = null;
    if (highlightsPlaying) {
      highlightsPlaying = false;
      activeHighlightsState = null;
      getAnthemEngine().stopHighlightMusic(0.35);
      hudDirty = true;
    }
    highlightRecorder.clear();
    resolver?.();
  };

  const cleanupAllResources = (abortSpeechReason?: CommentatorUserAbortReason): void => {
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }

    awaitingTransitionKey = null;
    finishHighlightsSession();
    unsubscribeCommentator?.();
    unsubscribeCommentator = null;
    if (commentator) {
      if (abortSpeechReason) {
        commentator.abortForUserAction(abortSpeechReason);
      } else {
        commentator.detachSession();
      }
      commentator = null;
    }
    neuralTts.dispose({ preserveActivePlayback: !abortSpeechReason });
    audioEngine.dispose();
    cameraManager.clearReplayBuffer();

    gateGeo.dispose();
    gateMat.dispose();
    weatherVisuals.dispose();
    trackVisuals.dispose();
    stadiumDecor.dispose();
    stadiumBackdrop.dispose();
    terrain.dispose();
    visualEffects.dispose();
    scene.remove(emergencyVisual.mesh);
    emergencyVisual.dispose();
    for (const built of marbleMeshes.values()) {
      scene.remove(built.mesh);
      built.dispose();
    }
    marbleMeshes.clear();

    disposeSceneResources(scene);
    scene.clear();
    controller.dispose();
    if (rendererCanvas && typeof rendererCanvas.removeEventListener === 'function') {
      rendererCanvas.removeEventListener('webglcontextlost', handleContextLost);
      rendererCanvas.removeEventListener('webglcontextrestored', handleContextRestored);
    }
    renderer.renderLists?.dispose();
    renderer.dispose();
    renderer.forceContextLoss?.();
    if (renderer.domElement?.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  await neuralTts.initialize(options.onLoadingProgress, options.signal);
  if (options.signal?.aborted) {
    disposed = true;
    cleanupAllResources();
    throw new Error('Live 3D race initialization was aborted.');
  }

  const sharedLlm = getSharedLlmCommentatorEngine();
  const effectiveInitialLocalAi = isLocalAiAllowedForProfile(activePerfProfile, userLocalAiEnabled);
  sharedLlm.setEnabled(effectiveInitialLocalAi);

  commentator = getGlobalCommentatorController();
  commentator.configureSession({
    trackName: blueprint.name,
    hostLocation: blueprint.hostLocation,
    biomeLabel: circuitBiome.biome.label,
    racerRoster: options.racerRoster,
    seasonStatsByCode: options.seasonStatsByCode,
    existingTrackRecordMs: options.existingTrackRecordMs,
    llmEngine: sharedLlm,
    localAiEnabled: effectiveInitialLocalAi,
    speechSink: neuralTts.asSpeechSink(),
    getVolume: () => audioEngine.getEffectiveCommentatorVolume(),
    onSpeakingChange: (speaking) => {
      audioEngine.setCommentatorSpeaking(speaking);
    },
  });
  unsubscribeCommentator = commentator.subscribe(() => {
    hudDirty = true;
  });
  if (options.initialAudioSettings) {
    commentator.setMuted(options.initialAudioSettings.masterMuted);
    commentator.setTtsEnabled(options.initialAudioSettings.commentatorEnabled);
  }

  if (options.skipTrackIntro) {
    controller.startQualifying();
  } else {
    controller.startTrackIntro(options.trackIntroDurationSec ?? 9.0);
  }

  let completionNotified = false;
  let lastTime = performance.now();
  let elapsedSec = 0;
  let accumulator = 0;
  let lastHudEmitTime = 0;

  let activeBanner: BroadcastBanner | null = null;
  let bannerSeq = 0;

  // Transition trackers for banners, incidents & audio reactions
  let prevPhase: RacePhase = controller.getPhase();
  let prevCountdownWhole = 99;
  let prevYellow = false;
  let prevFastestMs: number | null = null;
  let knownTrackRecordMs: number | null = options.existingTrackRecordMs ?? null;
  let prevDnfCodes = new Set<CountryCode>();
  let prevLeaderCode: CountryCode | null = null;
  let weatherAlertShown = false;
  let finalLapShown = false;
  let qualifyingCooldownBannerShown = false;
  let photoFinishBannerShown = false;
  let photoFinishConfirmedShown = false;
  let lastRecordedSimTime = -999;
  let lastRecordedPhase: RacePhase | null = null;
  let latestFocus: CameraFocusContext = cameraManager.getFocusContext();

  const skyColorTarget = new THREE.Color();

  const resolveRacerDisplay = (code: CountryCode | null | undefined): string => {
    if (!code) return 'Field';
    const racerName = options.racerRoster?.[code];
    return racerName ? `${racerName} (${code})` : code;
  };

  const pushBanner = (
    kind: BroadcastBannerKind,
    title: string,
    subtitle: string,
    durationMs = 4500,
  ): void => {
    activeBanner = {
      id: `banner-${++bannerSeq}`,
      kind,
      title,
      subtitle,
      expiresAtMs: performance.now() + durationMs,
    };
    hudDirty = true;
  };

  const captureReplayFrameZeroGc = (simTimeSec: number): void => {
    if (
      !cameraManager.beginReplayCapture ||
      !cameraManager.writeReplayMarble ||
      !cameraManager.endReplayCapture
    ) {
      return;
    }
    const emergency = controller.getEmergencyMarbleSnapshot();
    const gate = controller.getStartGateTransform();
    const emPos = emergency.position;
    const emQuat = emergency.quaternion;

    cameraManager.beginReplayCapture(
      simTimeSec,
      gate.position[0],
      gate.position[1],
      gate.position[2],
      gate.quaternion[0],
      gate.quaternion[1],
      gate.quaternion[2],
      gate.quaternion[3],
      emergency.active,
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

    const codes = options.participantCodes;
    for (let i = 0; i < codes.length; i += 1) {
      const code = codes[i]!;
      const body = controller.getMarbleBody(code);
      if (body) {
        const p = body.translation();
        const v = body.linvel();
        const rq = marbleRollQuats.get(code);
        const r = rq ?? body.rotation();
        cameraManager.writeReplayMarble(
          code,
          true,
          p.x,
          p.y,
          p.z,
          r.x,
          r.y,
          r.z,
          r.w,
          Math.hypot(v.x, v.y, v.z),
        );
      } else {
        cameraManager.writeReplayMarble(code, false, 0, 0, 0, 0, 0, 0, 1, 0);
      }
    }

    cameraManager.endReplayCapture();
  };

  const applyFrameToScene = (frame: ReplayFrame): void => {
    visualEffects.group.visible = false;
    for (const [code, built] of marbleMeshes.entries()) {
      const pose = frame.marbles[code];
      if (pose && pose.visible) {
        built.mesh.visible = true;
        built.mesh.position.set(pose.position[0], pose.position[1], pose.position[2]);
        built.mesh.quaternion.set(
          pose.quaternion[0],
          pose.quaternion[1],
          pose.quaternion[2],
          pose.quaternion[3],
        );
      } else {
        built.mesh.visible = false;
      }
    }

    if (frame.emergency.active && frame.emergency.position) {
      emergencyVisual.mesh.visible = true;
      emergencyVisual.mesh.position.set(
        frame.emergency.position[0],
        frame.emergency.position[1],
        frame.emergency.position[2],
      );
      if (frame.emergency.quaternion) {
        emergencyVisual.mesh.quaternion.set(
          frame.emergency.quaternion[0],
          frame.emergency.quaternion[1],
          frame.emergency.quaternion[2],
          frame.emergency.quaternion[3],
        );
      }
    } else {
      emergencyVisual.mesh.visible = false;
    }

    gateMesh.position.set(
      frame.startGate.position[0],
      frame.startGate.position[1],
      frame.startGate.position[2],
    );
    gateMesh.quaternion.set(
      frame.startGate.quaternion[0],
      frame.startGate.quaternion[1],
      frame.startGate.quaternion[2],
      frame.startGate.quaternion[3],
    );
  };

  const activeLiveSet = new Set<CountryCode>();
  let hasPrevEmPos = false;
  const scratchPrevEmPos: [number, number, number] = [0, 0, 0];
  const scratchEmVel: [number, number, number] = [0, 0, 0];
  const scratchUpTuple: [number, number, number] = [0, 1, 0];
  const WORLD_UP_TUPLE = [0, 1, 0] as const;

  const advanceRollingOrientations = (
    frameDt: number,
    snapshot: RaceTelemetrySnapshot,
    transforms: readonly ReturnType<RaceSimulationController['getMarbleTransforms']>[number][],
  ): void => {
    if (frameDt <= 0) return;

    for (let i = 0; i < transforms.length; i += 1) {
      const tr = transforms[i]!;
      const rq = marbleRollQuats.get(tr.code);
      if (!rq) continue;
      sampleTrackUpInto(controller.sampled, tr.sampleT, scratchUpTuple);
      advanceMarbleRollQuaternion(rq, tr.velocity, scratchUpTuple, frameDt, MARBLE_RADIUS);
    }

    if (snapshot.emergencyMarble.active && snapshot.emergencyMarble.position) {
      const emPos = snapshot.emergencyMarble.position;
      if (hasPrevEmPos) {
        scratchEmVel[0] = (emPos[0] - scratchPrevEmPos[0]) / frameDt;
        scratchEmVel[1] = (emPos[1] - scratchPrevEmPos[1]) / frameDt;
        scratchEmVel[2] = (emPos[2] - scratchPrevEmPos[2]) / frameDt;
        advanceMarbleRollQuaternion(
          emergencyRollQuat,
          scratchEmVel,
          WORLD_UP_TUPLE,
          frameDt,
          MARBLE_RADIUS * 1.12,
        );
      }
      scratchPrevEmPos[0] = emPos[0];
      scratchPrevEmPos[1] = emPos[1];
      scratchPrevEmPos[2] = emPos[2];
      hasPrevEmPos = true;
    } else {
      hasPrevEmPos = false;
    }
  };

  const syncLiveTransforms = (
    snapshot: RaceTelemetrySnapshot,
    transforms: readonly ReturnType<RaceSimulationController['getMarbleTransforms']>[number][],
  ): void => {
    visualEffects.group.visible = true;
    activeLiveSet.clear();
    for (const tr of transforms) {
      activeLiveSet.add(tr.code);
      const built = marbleMeshes.get(tr.code);
      if (built) {
        built.mesh.visible = true;
        built.mesh.position.set(tr.position[0], tr.position[1], tr.position[2]);
        const rq = marbleRollQuats.get(tr.code);
        if (rq) {
          built.mesh.quaternion.copy(rq);
        } else {
          built.mesh.quaternion.set(
            tr.quaternion[0],
            tr.quaternion[1],
            tr.quaternion[2],
            tr.quaternion[3],
          );
        }
      }
    }

    for (const [code, built] of marbleMeshes.entries()) {
      if (!activeLiveSet.has(code)) {
        built.mesh.visible = false;
      }
    }

    if (snapshot.emergencyMarble.active && snapshot.emergencyMarble.position) {
      emergencyVisual.mesh.visible = true;
      emergencyVisual.mesh.position.set(
        snapshot.emergencyMarble.position[0],
        snapshot.emergencyMarble.position[1],
        snapshot.emergencyMarble.position[2],
      );
      emergencyVisual.mesh.quaternion.copy(emergencyRollQuat);
    } else {
      emergencyVisual.mesh.visible = false;
    }

    const gate = controller.getStartGateTransform();
    gateMesh.position.set(gate.position[0], gate.position[1], gate.position[2]);
    gateMesh.quaternion.set(
      gate.quaternion[0],
      gate.quaternion[1],
      gate.quaternion[2],
      gate.quaternion[3],
    );
  };

  const updateAtmosphere = (snapshot: RaceTelemetrySnapshot): void => {
    const atmo = weatherVisuals.getAtmosphereOverrides(snapshot.weatherState);
    skyColorTarget.set(atmo.skyColor);
    if (scene.background instanceof THREE.Color) {
      scene.background.lerp(skyColorTarget, 0.1);
    }
    fog.color.set(atmo.fogColor);
    fog.density = atmo.fogDensity;

    for (const light of stadiumBackdrop.lights.children) {
      if (light instanceof THREE.DirectionalLight) {
        light.intensity = atmo.sunIntensity;
      } else if (light instanceof THREE.AmbientLight) {
        light.intensity = atmo.ambientIntensity;
      }
    }
  };

  const processEventsAndBanners = (
    snapshot: RaceTelemetrySnapshot,
    transforms: readonly ReturnType<RaceSimulationController['getMarbleTransforms']>[number][],
    focus: CameraFocusContext,
    nowMs: number,
  ): void => {
    if (activeBanner && nowMs >= activeBanner.expiresAtMs) {
      activeBanner = null;
      hudDirty = true;
    }

    // Track Intro -> Qualifying Sprint cheer
    if (prevPhase === 'TRACK_INTRO' && snapshot.phase === 'QUALIFYING_SPRINT') {
      qualifyingCooldownBannerShown = false;
      audioEngine.triggerCrowdReaction('cheer');
      hudDirty = true;
    }

    // Post-Qualifying cool-down Pole Position spotlight banner
    if (
      snapshot.phase === 'QUALIFYING_SPRINT' &&
      snapshot.isCooldownActive &&
      !qualifyingCooldownBannerShown
    ) {
      qualifyingCooldownBannerShown = true;
      const poleCode =
        snapshot.qualifyingResults?.[0]?.code ??
        snapshot.qualifyingState?.provisionalPoleCode ??
        snapshot.qualifyingGrid[0];
      pushBanner(
        'qualifying_pole',
        'POLE POSITION LOCKED',
        `${resolveRacerDisplay(poleCode)} leads the grid for the ${snapshot.totalLaps}-lap main race`,
        5600,
      );
      audioEngine.triggerCrowdReaction('cheer');
    }

    // Qualifying -> Grid Ready Pole Position banner (when not already shown during cooldown)
    if (prevPhase === 'QUALIFYING_SPRINT' && snapshot.phase === 'GRID_READY') {
      visualEffects.reset();
      if (!qualifyingCooldownBannerShown) {
        const poleCode = snapshot.qualifyingGrid[0];
        pushBanner(
          'qualifying_pole',
          'POLE POSITION LOCKED',
          `${resolveRacerDisplay(poleCode)} starts P1 for the ${snapshot.totalLaps}-lap main race`,
          4800,
        );
        audioEngine.triggerCrowdReaction('cheer');
      }
    }

    // Grid countdown ticks & Lights Out
    if (snapshot.phase === 'GRID_READY') {
      const whole = Math.ceil(snapshot.countdownSec);
      if (whole > 0 && whole <= 3 && whole < prevCountdownWhole) {
        audioEngine.triggerBroadcastChime('countdown_tick');
      }
      prevCountdownWhole = whole;
    }

    if (prevPhase === 'GRID_READY' && snapshot.phase === 'RACING_10_LAPS') {
      visualEffects.reset();
      cameraManager.clearReplayBuffer();
      highlightRecorder.clear();
      prevDnfCodes.clear();
      prevYellow = false;
      prevFastestMs = null;
      prevLeaderCode = null;
      weatherAlertShown = false;
      finalLapShown = false;
      qualifyingCooldownBannerShown = false;
      photoFinishBannerShown = false;
      photoFinishConfirmedShown = false;
      lastRecordedSimTime = -999;
      audioEngine.triggerBroadcastChime('lights_out');
      audioEngine.triggerCrowdReaction('roar');
      stadiumDecor.triggerCheer(1.3, 3.2);
      hudDirty = true;
    }

    if (snapshot.photoFinish?.triggered && !photoFinishBannerShown) {
      photoFinishBannerShown = true;
      const pf = snapshot.photoFinish;
      pushBanner(
        'photo_finish',
        'PHOTO FINISH • VAR REVIEW IN PROGRESS',
        `${resolveRacerDisplay(pf.winnerCode)} vs ${resolveRacerDisplay(pf.runnerUpCode)} (${pf.formattedGap})`,
        7200,
      );
      commentator?.enqueue({
        text: `Photo finish at the line! Less than fifty milliseconds separate ${resolveRacerDisplay(pf.winnerCode)} and ${resolveRacerDisplay(pf.runnerUpCode)} — going to slow-motion VAR review!`,
        priority: 1,
        kind: 'photo_finish',
        pov: 'finish_cam',
        focusedRacerCode: pf.winnerCode,
        speaker: 'alex',
        emotion: 'explosive',
        ttlMs: 8000,
        dedupeKey: 'race:photo_finish_var',
      });
    }

    if (focus.photoFinishVar?.stage === 'winner_confirmed' && !photoFinishConfirmedShown) {
      photoFinishConfirmedShown = true;
      const pf = focus.photoFinishVar;
      pushBanner(
        'photo_finish',
        'PHOTO FINISH • OFFICIAL WINNER CONFIRMED',
        `${resolveRacerDisplay(pf.winnerCode)} takes P1 by ${pf.formattedGap}!`,
        4500,
      );
    }

    // Yellow Flag + Emergency Marble
    const isYellow = snapshot.flagStatus === 'YELLOW';
    if (isYellow && !prevYellow && snapshot.phase === 'RACING_10_LAPS') {
      const targetCode = snapshot.emergencyMarble.targetCode ?? snapshot.activeStuckCodes[0] ?? null;
      const targetTr = transforms.find((t) => t.code === targetCode);
      const pos =
        snapshot.emergencyMarble.position ??
        targetTr?.position ??
        controller.sampled.startFinishGate.position;
      const entry = snapshot.leaderboard.find((e) => e.code === targetCode);

      pushBanner(
        'yellow_flag',
        'YELLOW FLAG — EMERGENCY MARBLE DEPLOYED',
        `Incident involving ${resolveRacerDisplay(targetCode)} on Lap ${entry?.lap || 1}`,
        5200,
      );
      audioEngine.triggerBroadcastChime('yellow_flag');
      audioEngine.triggerCrowdReaction('gasp');
      cameraManager.notifyIncident({
        kind: snapshot.emergencyMarble.active ? 'emergency_marble' : 'yellow_flag',
        primaryCode: targetCode,
        secondaryCodes: snapshot.activeStuckCodes,
        position: pos,
        lap: entry?.lap || 1,
        startedAtSec: snapshot.raceClockSec,
      });
    }
    prevYellow = isYellow;

    // DNF events
    for (const entry of snapshot.leaderboard) {
      if (entry.status === 'dnf' && !prevDnfCodes.has(entry.code)) {
        prevDnfCodes.add(entry.code);
        if (snapshot.phase === 'RACING_10_LAPS') {
          const reasonLabel =
            entry.dnfReason === 'stuck_timeout' ? 'Stuck > 1 Lap Timeout' : 'Out of Bounds';
          pushBanner(
            'dnf',
            `RETIREMENT — ${entry.code} DNF`,
            `${resolveRacerDisplay(entry.code)} out on Lap ${entry.dnfLap ?? Math.max(1, entry.lap)} (${reasonLabel})`,
            4600,
          );
          audioEngine.triggerCrowdReaction('gasp');

          if (entry.dnfReason !== 'stuck_timeout') {
            const livePos =
              transforms.find((t) => t.code === entry.code)?.position ??
              controller.sampled.startFinishGate.position;
            cameraManager.notifyIncident({
              kind: 'dnf_oob',
              primaryCode: entry.code,
              secondaryCodes: [],
              position: livePos,
              lap: entry.dnfLap ?? Math.max(1, entry.lap),
              startedAtSec: snapshot.raceClockSec,
            });
          }
        }
      }
    }

    // Fastest Lap / All-Time Track Record
    if (
      snapshot.phase === 'RACING_10_LAPS' &&
      snapshot.fastestLapCode &&
      snapshot.fastestLapMs !== null &&
      snapshot.fastestLapMs !== prevFastestMs
    ) {
      const isAllTimeRecord =
        knownTrackRecordMs !== null && snapshot.fastestLapMs < knownTrackRecordMs;
      if (isAllTimeRecord) {
        knownTrackRecordMs = snapshot.fastestLapMs;
      }
      pushBanner(
        'fastest_lap',
        isAllTimeRecord ? 'ALL-TIME TRACK RECORD' : 'NEW FASTEST LAP',
        `${resolveRacerDisplay(snapshot.fastestLapCode)} • ${(snapshot.fastestLapMs / 1000).toFixed(3)}s`,
        isAllTimeRecord ? 5200 : 4200,
      );
      audioEngine.triggerBroadcastChime('fastest_lap');
      stadiumDecor.triggerCheer(1.1, 2.5);
      prevFastestMs = snapshot.fastestLapMs;
    }

    // Lead change cheer
    const leaderCodeNow = snapshot.leaderboard[0]?.code ?? null;
    if (
      snapshot.phase === 'RACING_10_LAPS' &&
      snapshot.raceClockSec >= 1.8 &&
      prevLeaderCode &&
      leaderCodeNow &&
      leaderCodeNow !== prevLeaderCode
    ) {
      audioEngine.triggerCrowdReaction('cheer');
      stadiumDecor.triggerCheer(1.0, 2.2);
    }
    prevLeaderCode = leaderCodeNow;

    // Weather Alert (severe storm / heavy gusts)
    if (
      snapshot.phase === 'RACING_10_LAPS' &&
      !weatherAlertShown &&
      (snapshot.weatherState.stormSeverity >= 0.72 || snapshot.weatherState.gustIntensity >= 0.85)
    ) {
      weatherAlertShown = true;
      pushBanner(
        'weather_alert',
        'WEATHER ALERT',
        `Severe ${snapshot.weatherState.weather} conditions affecting track grip & crosswinds`,
        4800,
      );
    }

    // Final Lap
    if (
      snapshot.phase === 'RACING_10_LAPS' &&
      !finalLapShown &&
      snapshot.totalLaps > 1 &&
      snapshot.leaderCompletedLaps >= snapshot.totalLaps - 1
    ) {
      finalLapShown = true;
      pushBanner(
        'final_lap',
        'FINAL LAP',
        `${resolveRacerDisplay(leaderCodeNow)} leads into the final lap!`,
        5000,
      );
      audioEngine.triggerCrowdReaction('roar');
      stadiumDecor.triggerCheer(1.4, 3.5);
    }

    // Red Flag / Finish
    if (prevPhase !== 'RED_FLAGGED' && snapshot.phase === 'RED_FLAGGED') {
      const reason =
        snapshot.redFlagReason === 'extreme_weather'
          ? 'Extreme Storm Conditions'
          : 'Mass Track Incident';
      pushBanner('red_flag', 'RED FLAG — RACE STOPPED', reason, 6000);
      audioEngine.triggerBroadcastChime('red_flag');
      audioEngine.triggerCrowdReaction('gasp');
      cameraManager.notifyIncident({
        kind: 'red_flag',
        primaryCode: leaderCodeNow,
        secondaryCodes: snapshot.activeStuckCodes,
        position: transforms[0]?.position ?? controller.sampled.startFinishGate.position,
        lap: Math.max(1, snapshot.leaderCompletedLaps),
        startedAtSec: snapshot.raceClockSec,
      });
    }

    if (prevPhase !== 'FINISHED' && snapshot.phase === 'FINISHED') {
      audioEngine.triggerBroadcastChime('chequered');
      audioEngine.triggerCrowdReaction('applause');
      stadiumDecor.triggerCheer(1.5, 4.5);
    }

    prevPhase = snapshot.phase;
  };

  const emitHudNow = (
    snapshot: RaceTelemetrySnapshot,
    focus: CameraFocusContext,
    nowMs: number,
  ): void => {
    lastHudEmitTime = nowMs;
    hudDirty = false;
    onTelemetry?.(snapshot);
    onHudUpdate?.({
      telemetry: snapshot,
      cameraFocus: focus,
      pipRect: cameraManager.getPipRectNormalized(),
      banner: activeBanner,
      commentary: commentator
        ? commentator.getState()
        : {
            currentLine: null,
            activeSpeaker: null,
            isSpeaking: false,
            ttsEnabled: true,
            queueDepth: 0,
            voiceFallbackReason: null,
            ttsBackend: 'none',
          },
      audio: audioEngine.getState(),
      highlights: activeHighlightsState,
    });
  };

  const positionHighlightCamera = (
    frame: ReplayFrame,
    state: HighlightPlaybackState,
    dt: number,
  ): void => {
    const cam = cameraManager.mainCamera;
    if (state.cameraStyle === 'finish_cam') {
      cam.position.set(
        finishHighlightCamPose.from[0],
        finishHighlightCamPose.from[1],
        finishHighlightCamPose.from[2],
      );
      cam.lookAt(
        finishHighlightCamPose.to[0],
        finishHighlightCamPose.to[1],
        finishHighlightCamPose.to[2],
      );
      const nextFov = Math.max(33, finishHighlightCamPose.fov - state.clipProgress01 * 5.0);
      if (Math.abs(cam.fov - nextFov) > 1e-3) {
        cam.fov = nextFov;
        cam.updateProjectionMatrix();
      }
      return;
    }

    const primaryPose = state.primaryCode ? frame.marbles[state.primaryCode] : undefined;
    const secondaryPose = state.secondaryCode ? frame.marbles[state.secondaryCode] : undefined;
    let targetX = finishHighlightCamPose.gatePosition[0];
    let targetY = finishHighlightCamPose.gatePosition[1];
    let targetZ = finishHighlightCamPose.gatePosition[2];
    if (primaryPose?.visible && secondaryPose?.visible) {
      targetX = (primaryPose.position[0] + secondaryPose.position[0]) * 0.5;
      targetY = (primaryPose.position[1] + secondaryPose.position[1]) * 0.5;
      targetZ = (primaryPose.position[2] + secondaryPose.position[2]) * 0.5;
    } else if (primaryPose?.visible) {
      targetX = primaryPose.position[0];
      targetY = primaryPose.position[1];
      targetZ = primaryPose.position[2];
    }

    const angle =
      state.cameraStyle === 'incident_orbit'
        ? 0.55 + state.clipProgress01 * 1.9
        : -0.65 + state.clipProgress01 * 1.1;
    const radius = state.cameraStyle === 'incident_orbit' ? 4.6 : 5.4;
    const height = state.cameraStyle === 'incident_orbit' ? 2.75 : 2.95;

    highlightCamPos.set(
      targetX + Math.cos(angle) * radius,
      targetY + height,
      targetZ + Math.sin(angle) * radius,
    );
    highlightCamLook.set(targetX, targetY, targetZ);
    const alpha = Math.min(1, dt * 8.5);
    if (cam.position.lengthSq() < 1e-4) {
      cam.position.copy(highlightCamPos);
    } else {
      cam.position.lerp(highlightCamPos, alpha);
    }
    cam.lookAt(highlightCamLook);
    if (Math.abs(cam.fov - 46) > 1e-3) {
      cam.fov = 46;
      cam.updateProjectionMatrix();
    }
  };

  const decorUpdateCtx: { phase: RacePhase; countdownSec: number } = {
    phase: prevPhase,
    countdownSec: 0,
  };
  let latestLiveSnapshot: RaceTelemetrySnapshot = controller.getSnapshot();
  let latestLiveTransforms: ReturnType<RaceSimulationController['getMarbleTransforms']> = [];
  const camUpdateInput: {
    dt: number;
    wallNowMs: number;
    snapshot: RaceTelemetrySnapshot;
    transforms: ReturnType<RaceSimulationController['getMarbleTransforms']>;
  } = {
    dt: 0,
    wallNowMs: 0,
    snapshot: latestLiveSnapshot,
    transforms: latestLiveTransforms,
  };
  const audioFrameInput: {
    averageSpeed: number;
    focusedSpeed: number;
    activePov: CameraPovMode;
    weatherState: RaceTelemetrySnapshot['weatherState'];
    isRacing: boolean;
  } = {
    averageSpeed: 0,
    focusedSpeed: 0,
    activePov: 'follow_leader',
    weatherState: latestLiveSnapshot.weatherState,
    isRacing: false,
  };
  const restoreLiveFrameCallback = (): void => {
    syncLiveTransforms(latestLiveSnapshot, latestLiveTransforms);
  };

  const tick = (now: number): void => {
    if (disposed) return;

    const rawDt = Math.max(0, (now - lastTime) / 1000);
    const dt = Math.min(rawDt, MAX_FRAME_DT);
    lastTime = now;
    elapsedSec += dt;

    if (highlightsPlaying) {
      if (!waitingHighlightClipGate) {
        const nextElapsed = highlightsElapsedSec + dt;
        const reachedCap =
          highlightsMaxDurationSec !== null && nextElapsed >= highlightsMaxDurationSec;
        const previewSample = highlightRecorder.samplePlayback(nextElapsed);
        const crossingClipBoundary =
          previewSample !== null &&
          currentHighlightClipIndex !== null &&
          (previewSample.done || previewSample.state.clipIndex !== currentHighlightClipIndex);

        if (
          (crossingClipBoundary || reachedCap) &&
          commentator?.getState().isSpeaking
        ) {
          waitingHighlightClipGate = true;
          void commentator
            .waitForCurrentUtteranceToFinish({
              minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
              maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
            })
            .catch(() => undefined)
            .then(() => {
              if (disposed || !highlightsPlaying) return;
              waitingHighlightClipGate = false;
              if (reachedCap || previewSample?.done) {
                const snapNow = controller.getSnapshot();
                finishHighlightsSession();
                emitHudNow(snapNow, latestFocus, performance.now());
                return;
              }
              highlightsElapsedSec = nextElapsed;
              currentHighlightClipIndex = previewSample ? previewSample.state.clipIndex : null;
            });
        } else {
          highlightsElapsedSec = nextElapsed;
        }
      }

      const reachedCapNow =
        !waitingHighlightClipGate &&
        highlightsMaxDurationSec !== null &&
        highlightsElapsedSec >= highlightsMaxDurationSec;
      const sampled = highlightRecorder.samplePlayback(highlightsElapsedSec);

      if (!waitingHighlightClipGate && (!sampled || sampled.done || reachedCapNow)) {
        const snapshot = controller.getSnapshot();
        finishHighlightsSession();
        emitHudNow(snapshot, latestFocus, now);
      } else if (sampled) {
        currentHighlightClipIndex = sampled.state.clipIndex;
        activeHighlightsState = sampled.state;
        applyFrameToScene(sampled.frame);
        positionHighlightCamera(sampled.frame, sampled.state, dt);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, viewportWidth, viewportHeight);
        if (!isRendererContextLost()) {
          renderer.render(scene, cameraManager.mainCamera);
        }

        if (
          !highlightsClosingCommentTriggered &&
          sampled.state.clipIndex >= Math.max(0, sampled.state.totalClips - 1)
        ) {
          highlightsClosingCommentTriggered = true;
          const winnerCode = controller.getSnapshot().result?.finishOrder[0] ?? null;
          commentator?.enqueue({
            text: `What a race! ${resolveRacerDisplay(winnerCode)} sealed victory after surviving every duel on ${blueprint.name} — podium ceremony coming up next!`,
            priority: 1,
            kind: 'race_highlights',
            pov: 'finish_cam',
            focusedRacerCode: winnerCode,
            speaker: 'elena',
            emotion: 'excited',
            ttlMs: 8000,
            dedupeKey: 'race:highlights_closing',
          });
        }

        commentator?.tick(now);
        if (hudDirty || now - lastHudEmitTime >= HUD_THROTTLE_MS) {
          emitHudNow(controller.getSnapshot(), latestFocus, now);
        }
      }

      if (!disposed) {
        rafId = window.requestAnimationFrame(tick);
      }
      return;
    }

    if (controller.getPhase() === 'TRACK_INTRO') {
      const introDt = Math.min(rawDt, 1.0);
      const syncState = controller.step(introDt);
      if (syncState) {
        trackVisuals.syncVisuals(syncState, introDt);
      }
      accumulator = 0;
    } else {
      accumulator += dt;
      let subSteps = 0;
      while (accumulator >= PHYSICS_DT && subSteps < MAX_PHYSICS_SUBSTEPS) {
        const syncState = controller.step(PHYSICS_DT);
        if (syncState) {
          trackVisuals.syncVisuals(syncState, PHYSICS_DT);
        }

        const clockState = controller.getClockState();
        const phaseNow = clockState.phase;
        if (phaseNow !== lastRecordedPhase) {
          lastRecordedPhase = phaseNow;
          lastRecordedSimTime = -999;
        }
        if (
          phaseNow === 'RACING_10_LAPS' ||
          phaseNow === 'QUALIFYING_SPRINT' ||
          phaseNow === 'FINISHED' ||
          phaseNow === 'RED_FLAGGED'
        ) {
          const simTime =
            phaseNow === 'QUALIFYING_SPRINT' ? clockState.phaseClockSec : clockState.raceClockSec;
          if (simTime - lastRecordedSimTime >= REPLAY_CAPTURE_INTERVAL_SEC - 1e-4) {
            lastRecordedSimTime = simTime;
            captureReplayFrameZeroGc(simTime);
          }
        }

        const impacts = controller.consumeImpactEvents();
        for (const imp of impacts) {
          audioEngine.triggerMarbleCollision(imp.impulse);
          visualEffects.emitImpactSparks(
            imp.position,
            imp.impulse,
            participantPrimaryColor.get(imp.code),
          );
        }

        accumulator -= PHYSICS_DT;
        subSteps += 1;
      }
      if (subSteps >= MAX_PHYSICS_SUBSTEPS || accumulator > PHYSICS_DT * MAX_PHYSICS_SUBSTEPS) {
        accumulator = 0;
      }
    }

    const snapshot = controller.getSnapshot();
    const transforms = controller.getMarbleTransforms();
    const replayBuf = cameraManager.getReplayBuffer?.();
    if (replayBuf) {
      highlightRecorder.observeTelemetry(snapshot, replayBuf);
    }

    weatherVisuals.update(dt, snapshot.weatherState);
    terrain.update(elapsedSec);
    decorUpdateCtx.phase = snapshot.phase;
    decorUpdateCtx.countdownSec = snapshot.countdownSec;
    stadiumDecor.update(dt, elapsedSec, decorUpdateCtx);
    updateAtmosphere(snapshot);
    advanceRollingOrientations(dt, snapshot, transforms);
    syncLiveTransforms(snapshot, transforms);
    visualEffects.update(
      dt,
      transforms,
      snapshot.fastestLapCode,
      snapshot.phase === 'RACING_10_LAPS' || snapshot.phase === 'QUALIFYING_SPRINT',
    );

    latestLiveSnapshot = snapshot;
    latestLiveTransforms = transforms;
    camUpdateInput.dt = dt;
    camUpdateInput.wallNowMs = now;
    camUpdateInput.snapshot = snapshot;
    camUpdateInput.transforms = transforms;
    const focus = cameraManager.update(camUpdateInput);
    latestFocus = focus;
    processEventsAndBanners(snapshot, transforms, focus, now);

    if (!isRendererContextLost()) {
      cameraManager.render(
        renderer,
        scene,
        applyFrameToScene,
        restoreLiveFrameCallback,
      );
    }

    // Update procedural audio rolling friction & weather ambience
    let speedSum = 0;
    let focusedSpeed = 0;
    for (let i = 0; i < transforms.length; i += 1) {
      const tr = transforms[i]!;
      const spd = Math.hypot(tr.velocity[0], tr.velocity[1], tr.velocity[2]);
      speedSum += spd;
      if (tr.code === focus.focusedRacerCode) {
        focusedSpeed = spd;
      }
    }
    audioFrameInput.averageSpeed = transforms.length > 0 ? speedSum / transforms.length : 0;
    audioFrameInput.focusedSpeed = focusedSpeed;
    audioFrameInput.activePov = focus.activePov;
    audioFrameInput.weatherState = snapshot.weatherState;
    audioFrameInput.isRacing =
      snapshot.phase === 'RACING_10_LAPS' || snapshot.phase === 'QUALIFYING_SPRINT';
    audioEngine.updateFrame(audioFrameInput);

    commentator?.ingestTelemetry(snapshot, focus);
    commentator?.tick(now);

    const pendingTransition = controller.getPendingPhaseTransition();
    if (pendingTransition) {
      const transitionKey = `${pendingTransition.from}->${pendingTransition.to}`;
      if (awaitingTransitionKey !== transitionKey) {
        awaitingTransitionKey = transitionKey;
        const guard = commentator
          ? commentator.waitForCurrentUtteranceToFinish({
              minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
              maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
            })
          : Promise.resolve();
        void guard
          .catch(() => undefined)
          .then(() => {
            if (disposed) return;
            const isQualToGrid =
              pendingTransition.from === 'QUALIFYING_SPRINT' &&
              pendingTransition.to === 'GRID_READY' &&
              typeof options.onStartingGridReady === 'function';
            if (isQualToGrid) {
              controller.setGridHold?.(true);
            }
            controller.confirmPendingPhaseTransition();
            awaitingTransitionKey = null;
            hudDirty = true;
            if (isQualToGrid) {
              const snapNow = controller.getSnapshot();
              const gridEntries = snapNow.qualifyingResults ?? [];
              const poleCode = gridEntries[0]?.code ?? snapNow.qualifyingGrid[0] ?? null;
              const p2Code = gridEntries[1]?.code ?? snapNow.qualifyingGrid[1] ?? null;
              commentator?.enqueue({
                text: `Starting grid is set! ${resolveRacerDisplay(poleCode)} claims Pole Position${p2Code ? ` ahead of ${resolveRacerDisplay(p2Code)} on the front row` : ''}.`,
                priority: 1,
                kind: 'starting_grid',
                pov: 'trackside',
                focusedRacerCode: poleCode,
                speaker: 'alex',
                emotion: 'excited',
                ttlMs: 8000,
                dedupeKey: 'phase:starting_grid_lineup',
              });
              options.onStartingGridReady?.(gridEntries);
            }
          });
      }
    }

    if (hudDirty || now - lastHudEmitTime >= HUD_THROTTLE_MS) {
      emitHudNow(snapshot, focus, now);
    }

    if (
      !completionNotified &&
      (snapshot.phase === 'FINISHED' || snapshot.phase === 'RED_FLAGGED') &&
      snapshot.result
    ) {
      completionNotified = true;
      emitHudNow(snapshot, focus, now);
      onRaceComplete?.(snapshot.result);
    }

    if (!disposed) {
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const initialSnap = controller.getSnapshot();
  const initialFocus = cameraManager.getFocusContext();
  emitHudNow(initialSnap, initialFocus, performance.now());
  rafId = window.requestAnimationFrame(tick);

  return {
    unlockAudio() {
      audioEngine.unlock();
      hudDirty = true;
    },
    setMuted(muted) {
      audioEngine.setMuted(muted);
      commentator?.setMuted(muted);
      hudDirty = true;
    },
    setAudioVolumes(volumes) {
      audioEngine.setVolumes(volumes);
      hudDirty = true;
    },
    resetAudioVolumes() {
      audioEngine.resetDefaultVolumes();
      hudDirty = true;
    },
    setTtsEnabled(enabled) {
      commentator?.setTtsEnabled(enabled);
      hudDirty = true;
    },
    setLocalAiEnabled(enabled) {
      if (disposed) return;
      userLocalAiEnabled = enabled;
      const effective = isLocalAiAllowedForProfile(activePerfProfile, userLocalAiEnabled);
      sharedLlm.setEnabled(effective);
      commentator?.setLocalAiEnabled(effective);
      hudDirty = true;
    },
    setPerformanceMode(mode) {
      if (disposed) return;
      const nextProfile = resolvePerformanceProfile(mode);
      if (
        mode === currentPerfMode &&
        nextProfile.tier === activePerfProfile.tier &&
        nextProfile.maxPixelRatio === activePerfProfile.maxPixelRatio &&
        nextProfile.shadowsEnabled === activePerfProfile.shadowsEnabled &&
        nextProfile.shadowMapSize === activePerfProfile.shadowMapSize &&
        nextProfile.sceneryDensityScale === activePerfProfile.sceneryDensityScale &&
        nextProfile.particleDensityScale === activePerfProfile.particleDensityScale &&
        nextProfile.allowLocalLlm === activePerfProfile.allowLocalLlm
      ) {
        return;
      }
      currentPerfMode = mode;
      activePerfProfile = nextProfile;
      if (!isRendererContextLost() && viewportWidth > 0 && viewportHeight > 0) {
        renderer.setPixelRatio(
          Math.min(window.devicePixelRatio || 1, activePerfProfile.maxPixelRatio),
        );
        renderer.setSize(viewportWidth, viewportHeight);
      }
      renderer.shadowMap.enabled = activePerfProfile.shadowsEnabled;
      renderer.shadowMap.needsUpdate = true;
      stadiumBackdrop.setShadowQuality?.(
        activePerfProfile.shadowsEnabled,
        activePerfProfile.shadowMapSize,
      );
      stadiumDecor.setSceneryDensityScale?.(activePerfProfile.sceneryDensityScale);
      weatherVisuals.setDensityScale?.(activePerfProfile.particleDensityScale);
      visualEffects.setParticleDensityScale?.(activePerfProfile.particleDensityScale);
      const effective = isLocalAiAllowedForProfile(activePerfProfile, userLocalAiEnabled);
      sharedLlm.setEnabled(effective);
      commentator?.setLocalAiEnabled(effective);
      hudDirty = true;
    },
    proceedFromStartingGrid() {
      controller.setGridHold?.(false);
      hudDirty = true;
    },
    isPostRaceSequenceActive() {
      const snapNow = controller.getSnapshot();
      const varStageNow = latestFocus.photoFinishVar?.stage;
      const waitingVar =
        snapNow.phase === 'FINISHED' &&
        Boolean(snapNow.photoFinish?.triggered) &&
        varStageNow !== 'completed';
      return Boolean(
        highlightsPlaying ||
          latestFocus.photoFinishVar?.active ||
          waitingVar ||
          latestFocus.isReplayActive ||
          latestFocus.isReplayPendingDelay,
      );
    },
    hasHighlightClips() {
      return highlightRecorder.hasClips();
    },
    playHighlightsReel(reelOpts) {
      if (disposed) {
        highlightRecorder.clear();
        return Promise.resolve();
      }
      if (highlightsPlaying) {
        finishHighlightsSession();
      }
      const clips = highlightRecorder.compileReel();
      if (clips.length === 0) {
        highlightRecorder.clear();
        return Promise.resolve();
      }

      highlightsPlaying = true;
      highlightsElapsedSec = 0;
      currentHighlightClipIndex = 0;
      waitingHighlightClipGate = false;
      highlightsMaxDurationSec = reelOpts?.maxDurationSec ?? null;
      highlightsClosingCommentTriggered = false;
      const firstSample = highlightRecorder.samplePlayback(0);
      activeHighlightsState = firstSample?.state ?? null;
      hudDirty = true;

      if (!audioEngine.getState().muted) {
        getAnthemEngine().startHighlightMusic(0.55);
      }

      const winnerCode = controller.getSnapshot().result?.finishOrder[0] ?? null;
      commentator?.enqueue({
        text: `Welcome to the official Race Highlights from ${blueprint.name}, featuring the decisive battles and moments from today's Grand Prix!`,
        priority: 1,
        kind: 'race_highlights',
        pov: 'drone',
        focusedRacerCode: winnerCode,
        speaker: 'alex',
        emotion: 'excited',
        ttlMs: 8000,
        dedupeKey: 'race:highlights_intro',
      });

      return new Promise<void>((resolve) => {
        resolveHighlightsReel = resolve;
      });
    },
    getHighlightRecorderBackingBytes() {
      return highlightRecorder.getBackingByteLength();
    },
    getPodiumFinishTimings() {
      const snapNow = controller.getSnapshot();
      const map: Record<
        CountryCode,
        { readonly finishTimeSec: number | null; readonly gapToLeaderSec: number | null }
      > = {};
      for (const entry of snapNow.leaderboard) {
        map[entry.code] = {
          finishTimeSec: entry.finishTimeSec ?? null,
          gapToLeaderSec: entry.gapToLeaderSec ?? null,
        };
      }
      return map;
    },
    waitForCurrentUtteranceToFinish(waitOptions) {
      return commentator
        ? commentator.waitForCurrentUtteranceToFinish(waitOptions)
        : Promise.resolve();
    },
    isCommentatorSpeaking() {
      return Boolean(commentator?.getState().isSpeaking);
    },
    waitForCurrentSpeechToFinish(maxWaitMs = DEFAULT_TRANSITION_MAX_WAIT_MS) {
      return commentator ? commentator.waitForCurrentSpeechToFinish(maxWaitMs) : Promise.resolve();
    },
    waitForSpeechFinishWithBuffer(
      minPauseMs = DEFAULT_TRANSITION_MIN_BUFFER_MS,
      maxWaitMs = DEFAULT_TRANSITION_MAX_WAIT_MS,
    ) {
      return commentator
        ? commentator.waitForSpeechFinishWithBuffer(minPauseMs, maxWaitMs)
        : Promise.resolve();
    },
    getMasterAudioStream() {
      return audioEngine.getMasterAudioStream();
    },
    resize(nextW, nextH) {
      if (disposed) return;
      const w = Math.max(320, nextW);
      const h = Math.max(240, nextH);
      viewportWidth = w;
      viewportHeight = h;
      cameraManager.resize(w, h);
      if (!isRendererContextLost()) {
        renderer.setSize(w, h);
      }
    },
    getSnapshot() {
      return controller.getSnapshot();
    },
    dispose(disposeOptions) {
      if (disposed) return;
      disposed = true;
      cleanupAllResources(disposeOptions?.abortSpeechReason);
    },
  };
}
