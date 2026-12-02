import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { COUNTRY_BY_CODE } from '../data/countries';
import type { RaceScenario } from '../engine/raceAdapter';
import type { Country, CountryCode, RaceResultInput, RaceWeather } from '../types/tournament';
import {
  createEmergencyMarbleMesh,
  createMarbleMesh,
  type BuiltMarbleMesh,
} from './marbleFactory';
import {
  createRaceSimulationController,
  type RaceSimulationController,
  type RaceTelemetrySnapshot,
} from './raceController';
import { buildStadiumBackdrop, STADIUM_THEMES } from './stadiumThemes';
import { buildTrackVisuals } from './trackBuilder';
import { PHYSICS_DT, type TrackBlueprint } from './trackTypes';
import { createWeatherVisuals, normalizeLiveWeather } from './weatherSystem';

export type LiveCameraMode = 'leader_chase' | 'tv_overview' | 'conveyor' | 'incident';

export interface LiveRaceEngineOptions {
  readonly container: HTMLElement;
  readonly blueprint: TrackBlueprint;
  readonly participantCodes: readonly CountryCode[];
  readonly gridSize: number;
  readonly totalLaps?: number;
  readonly weather?: RaceWeather;
  readonly scenario?: RaceScenario;
  readonly seed?: string;
  readonly signal?: AbortSignal;
  readonly onTelemetry?: (snapshot: RaceTelemetrySnapshot) => void;
  readonly onRaceComplete?: (result: RaceResultInput) => void;
  readonly onError?: (message: string) => void;
}

export interface LiveRaceEngine {
  setPaused(paused: boolean): void;
  setSpeedMultiplier(multiplier: 1 | 2): void;
  setCameraMode(mode: LiveCameraMode): void;
  skipCountdown(): void;
  resize(width: number, height: number): void;
  getSnapshot(): RaceTelemetrySnapshot;
  dispose(): void;
}

let rapierInitPromise: Promise<void> | null = null;
function ensureRapierInit(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

function buildFallbackCountry(code: CountryCode): Country {
  return {
    code,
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
  await ensureRapierInit();
  if (options.signal?.aborted) {
    throw new Error('Live 3D race initialization was aborted.');
  }

  const { container, blueprint, onTelemetry, onRaceComplete, onError } = options;
  const width = Math.max(320, container.clientWidth || 960);
  const height = Math.max(240, container.clientHeight || 540);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'WebGL initialization failed.';
    onError?.(message);
    throw err;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, width / height, 0.2, 520);

  const controller: RaceSimulationController = createRaceSimulationController(RAPIER, {
    blueprint,
    participantCodes: options.participantCodes,
    gridSize: options.gridSize,
    totalLaps: options.totalLaps ?? 10,
    weather: options.weather,
    scenario: options.scenario,
    seed: options.seed,
  });

  const theme = STADIUM_THEMES[blueprint.stadiumTheme];
  const fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);
  scene.background = new THREE.Color(theme.skyColor);
  scene.fog = fog;

  const stadiumBackdrop = buildStadiumBackdrop(theme, controller.sampled.bounds);
  const trackVisuals = buildTrackVisuals(blueprint, controller.sampled, theme);
  const weatherVisuals = createWeatherVisuals(
    normalizeLiveWeather(options.weather),
    controller.sampled.bounds,
    theme,
  );

  scene.add(
    stadiumBackdrop.lights,
    stadiumBackdrop.group,
    trackVisuals.group,
    weatherVisuals.group,
  );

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
  gateMesh.position.set(gateTr.position[0], gateTr.position[1], gateTr.position[2]);
  gateMesh.quaternion.set(
    gateTr.quaternion[0],
    gateTr.quaternion[1],
    gateTr.quaternion[2],
    gateTr.quaternion[3],
  );
  scene.add(gateMesh);

  // Participant marble meshes
  const marbleMeshes = new Map<CountryCode, BuiltMarbleMesh>();
  for (const code of options.participantCodes) {
    const country = COUNTRY_BY_CODE[code] ?? buildFallbackCountry(code);
    const built = createMarbleMesh(country);
    marbleMeshes.set(code, built);
    scene.add(built.mesh);
  }

  // Emergency Marble mesh (hidden until Yellow Flag activates)
  const emergencyVisual = createEmergencyMarbleMesh();
  emergencyVisual.mesh.visible = false;
  scene.add(emergencyVisual.mesh);

  controller.startQualifying();

  let paused = false;
  let speedMultiplier: 1 | 2 = 1;
  let cameraMode: LiveCameraMode = 'leader_chase';
  let disposed = false;
  let rafId = 0;
  let completionNotified = false;
  let lastTime = performance.now();
  let accumulator = 0;
  let lastTelemetryTime = 0;

  const smoothCamPos = new THREE.Vector3(0, 34, -12);
  const smoothLookAt = new THREE.Vector3(0, 26, 8);
  const skyColorTarget = new THREE.Color();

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

  const updateCamera = (snapshot: RaceTelemetrySnapshot): void => {
    if (cameraMode === 'tv_overview' || cameraMode === 'conveyor') {
      const role = cameraMode === 'tv_overview' ? 'tv_overview' : 'conveyor_cam';
      const mount = blueprint.cameras.find((c) => c.role === role) ?? blueprint.cameras[0];
      if (mount) {
        camera.fov = mount.fov;
        camera.updateProjectionMatrix();
        camera.position.set(mount.position[0], mount.position[1], mount.position[2]);
        camera.lookAt(mount.lookAt[0], mount.lookAt[1], mount.lookAt[2]);
        return;
      }
    }

    const transforms = controller.getMarbleTransforms();
    let focusPos: readonly [number, number, number] | null = null;

    if (cameraMode === 'incident') {
      if (snapshot.emergencyMarble.active && snapshot.emergencyMarble.position) {
        focusPos = snapshot.emergencyMarble.position;
      } else if (snapshot.activeStuckCodes.length > 0) {
        const stuckTr = transforms.find((t) => t.code === snapshot.activeStuckCodes[0]);
        focusPos = stuckTr?.position ?? null;
      }
    }

    if (!focusPos) {
      const leaderCode = snapshot.leaderboard[0]?.code;
      const leaderTr = transforms.find((t) => t.code === leaderCode) ?? transforms[0];
      focusPos = leaderTr?.position ?? controller.sampled.startFinishGate.position;
    }

    const desiredCam = new THREE.Vector3(focusPos[0] + 6.5, focusPos[1] + 5.2, focusPos[2] - 8.2);
    const desiredLook = new THREE.Vector3(focusPos[0], focusPos[1] - 0.3, focusPos[2] + 1.5);
    smoothCamPos.lerp(desiredCam, 0.1);
    smoothLookAt.lerp(desiredLook, 0.18);
    camera.fov = 54;
    camera.updateProjectionMatrix();
    camera.position.copy(smoothCamPos);
    camera.lookAt(smoothLookAt);
  };

  const syncSceneTransforms = (snapshot: RaceTelemetrySnapshot): void => {
    const activeSet = new Set<CountryCode>();
    for (const tr of controller.getMarbleTransforms()) {
      activeSet.add(tr.code);
      const built = marbleMeshes.get(tr.code);
      if (built) {
        built.mesh.visible = true;
        built.mesh.position.set(tr.position[0], tr.position[1], tr.position[2]);
        built.mesh.quaternion.set(
          tr.quaternion[0],
          tr.quaternion[1],
          tr.quaternion[2],
          tr.quaternion[3],
        );
      }
    }

    for (const [code, built] of marbleMeshes.entries()) {
      if (!activeSet.has(code)) {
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
      if (snapshot.emergencyMarble.quaternion) {
        emergencyVisual.mesh.quaternion.set(
          snapshot.emergencyMarble.quaternion[0],
          snapshot.emergencyMarble.quaternion[1],
          snapshot.emergencyMarble.quaternion[2],
          snapshot.emergencyMarble.quaternion[3],
        );
      }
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

  const tick = (now: number): void => {
    if (disposed) return;
    rafId = window.requestAnimationFrame(tick);

    const frameDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    if (!paused) {
      accumulator += frameDt * speedMultiplier;
      let subSteps = 0;
      while (accumulator >= PHYSICS_DT && subSteps < 6) {
        const syncState = controller.step(PHYSICS_DT);
        if (syncState) {
          trackVisuals.syncVisuals(syncState, PHYSICS_DT);
        }
        accumulator -= PHYSICS_DT;
        subSteps += 1;
      }
      if (accumulator > PHYSICS_DT * 4) {
        accumulator = 0;
      }
    }

    const snapshot = controller.getSnapshot();
    if (!paused) {
      weatherVisuals.update(frameDt * speedMultiplier, snapshot.weatherState);
    }
    updateAtmosphere(snapshot);
    syncSceneTransforms(snapshot);
    updateCamera(snapshot);
    renderer.render(scene, camera);

    if (onTelemetry && now - lastTelemetryTime >= 80) {
      lastTelemetryTime = now;
      onTelemetry(snapshot);
    }

    if (
      !completionNotified &&
      (snapshot.phase === 'FINISHED' || snapshot.phase === 'RED_FLAGGED') &&
      snapshot.result
    ) {
      completionNotified = true;
      onTelemetry?.(snapshot);
      onRaceComplete?.(snapshot.result);
    }
  };

  onTelemetry?.(controller.getSnapshot());
  rafId = window.requestAnimationFrame(tick);

  return {
    setPaused(nextPaused) {
      paused = nextPaused;
    },
    setSpeedMultiplier(mult) {
      speedMultiplier = mult;
    },
    setCameraMode(mode) {
      cameraMode = mode;
    },
    skipCountdown() {
      controller.skipCountdown();
    },
    resize(nextW, nextH) {
      const w = Math.max(320, nextW);
      const h = Math.max(240, nextH);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    },
    getSnapshot() {
      return controller.getSnapshot();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(rafId);

      gateGeo.dispose();
      gateMat.dispose();
      weatherVisuals.dispose();
      trackVisuals.dispose();
      stadiumBackdrop.dispose();
      emergencyVisual.dispose();
      for (const built of marbleMeshes.values()) {
        built.dispose();
      }
      marbleMeshes.clear();

      controller.dispose();
      renderer.renderLists.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
