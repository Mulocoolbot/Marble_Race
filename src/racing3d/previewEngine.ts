import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Country } from '../types/tournament';
import { createMarbleMesh, type BuiltMarbleMesh } from './marbleFactory';
import {
  buildStadiumBackdrop,
  STADIUM_THEMES,
  type BuiltStadiumBackdrop,
} from './stadiumThemes';
import {
  buildTrackPhysics,
  buildTrackVisuals,
  createMarbleRigidBody,
  createPhysicsWorld,
  type BuiltTrackPhysics,
  type BuiltTrackVisuals,
} from './trackBuilder';
import {
  createLapProgressTracker,
  sampleTrackBlueprint,
  type LapProgressTracker,
} from './trackSpline';
import {
  PHYSICS_DT,
  type SampledTrackData,
  type TrackBlueprint,
  type Vec3Tuple,
} from './trackTypes';

export type PreviewCameraMode = 'chase' | 'tv_overview' | 'conveyor' | 'orbit';

export interface PreviewTelemetry {
  readonly lap: number;
  readonly checkpointIndex: number;
  readonly checkpointCount: number;
  readonly speedMs: number;
  readonly elevationM: number;
  readonly onConveyor: boolean;
  readonly trackLengthM: number;
  readonly verticalDropM: number;
}

export interface PreviewEngineOptions {
  readonly container: HTMLElement;
  readonly initialTrack: TrackBlueprint;
  readonly initialCountry: Country;
  readonly signal?: AbortSignal;
  readonly onTelemetry?: (telemetry: PreviewTelemetry) => void;
  readonly onError?: (message: string) => void;
}

export interface TrackPreviewEngine {
  loadTrack(track: TrackBlueprint, country?: Country): void;
  setCountry(country: Country): void;
  respawnMarble(): void;
  setPaused(paused: boolean): void;
  setSpeedMultiplier(multiplier: 1 | 2): void;
  setCameraMode(mode: PreviewCameraMode): void;
  orbitDrag(deltaX: number, deltaY: number): void;
  orbitZoom(delta: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

let rapierInitPromise: Promise<void> | null = null;
function ensureRapierInit(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

export async function createTrackPreviewEngine(
  options: PreviewEngineOptions,
): Promise<TrackPreviewEngine> {
  await ensureRapierInit();
  if (options.signal?.aborted) {
    throw new Error('Track preview initialization was aborted.');
  }

  const { container, onTelemetry, onError } = options;
  const width = Math.max(320, container.clientWidth || 800);
  const height = Math.max(240, container.clientHeight || 480);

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
  const camera = new THREE.PerspectiveCamera(52, width / height, 0.2, 500);

  let currentTrack = options.initialTrack;
  let currentCountry = options.initialCountry;
  let sampled: SampledTrackData | null = null;
  let stadiumBackdrop: BuiltStadiumBackdrop | null = null;
  let trackVisuals: BuiltTrackVisuals | null = null;
  let trackPhysics: BuiltTrackPhysics | null = null;
  let marbleVisual: BuiltMarbleMesh | null = null;
  let world: RAPIER.World | null = null;
  let marbleBody: RAPIER.RigidBody | null = null;
  let lapTracker: LapProgressTracker | null = null;

  let paused = false;
  let speedMultiplier: 1 | 2 = 1;
  let cameraMode: PreviewCameraMode = 'chase';
  let orbitYaw = 0.7;
  let orbitPitch = 0.55;
  let orbitRadius = 62;
  let disposed = false;
  let rafId = 0;

  const smoothCamPos = new THREE.Vector3(0, 32, -12);
  const smoothLookAt = new THREE.Vector3(0, 24, 10);

  const clearSceneObjects = (): void => {
    if (stadiumBackdrop) {
      scene.remove(stadiumBackdrop.group, stadiumBackdrop.lights);
      stadiumBackdrop.dispose();
      stadiumBackdrop = null;
    }
    if (trackVisuals) {
      scene.remove(trackVisuals.group);
      trackVisuals.dispose();
      trackVisuals = null;
    }
    if (marbleVisual) {
      scene.remove(marbleVisual.mesh);
      marbleVisual.dispose();
      marbleVisual = null;
    }
    if (world) {
      world.free();
      world = null;
    }
    marbleBody = null;
    trackPhysics = null;
    lapTracker = null;
  };

  const spawnMarble = (resetCamera = false): void => {
    if (!world || !sampled) return;
    if (marbleBody) {
      world.removeRigidBody(marbleBody);
      marbleBody = null;
    }
    const spawn = sampled.startSpawnPoints[0] ?? [0, currentTrack.controlPoints[0]!.position[1] + 0.35, 1];
    marbleBody = createMarbleRigidBody(RAPIER, world, spawn);
    lapTracker?.reset();

    if (resetCamera) {
      smoothCamPos.set(spawn[0], spawn[1] + 4.5, spawn[2] - 7.5);
      smoothLookAt.set(spawn[0], spawn[1] - 0.5, spawn[2] + 6);
    }
  };

  let lastTime = performance.now();
  let accumulator = 0;
  let lastTelemetryTime = 0;

  const rebuildAll = (track: TrackBlueprint, country: Country): void => {
    clearSceneObjects();
    accumulator = 0;
    lastTime = performance.now();
    currentTrack = track;
    currentCountry = country;

    const theme = STADIUM_THEMES[track.stadiumTheme];
    scene.background = new THREE.Color(theme.skyColor);
    scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);

    sampled = sampleTrackBlueprint(track);
    stadiumBackdrop = buildStadiumBackdrop(theme, sampled.bounds);
    trackVisuals = buildTrackVisuals(track, sampled, theme);
    scene.add(stadiumBackdrop.lights, stadiumBackdrop.group, trackVisuals.group);

    world = createPhysicsWorld(RAPIER);
    trackPhysics = buildTrackPhysics(RAPIER, world, track, sampled);
    lapTracker = createLapProgressTracker(sampled);

    marbleVisual = createMarbleMesh(country);
    scene.add(marbleVisual.mesh);
    spawnMarble(true);
  };

  const updateCamera = (): void => {
    if (!sampled) return;

    if (cameraMode === 'orbit') {
      const cx = (sampled.bounds.min[0] + sampled.bounds.max[0]) * 0.5;
      const cy = (sampled.bounds.min[1] + sampled.bounds.max[1]) * 0.45;
      const cz = (sampled.bounds.min[2] + sampled.bounds.max[2]) * 0.5;
      camera.position.set(
        cx + orbitRadius * Math.cos(orbitPitch) * Math.sin(orbitYaw),
        cy + orbitRadius * Math.sin(orbitPitch),
        cz + orbitRadius * Math.cos(orbitPitch) * Math.cos(orbitYaw),
      );
      camera.lookAt(cx, cy, cz);
      return;
    }

    if (cameraMode === 'tv_overview' || cameraMode === 'conveyor') {
      const targetRole = cameraMode === 'tv_overview' ? 'tv_overview' : 'conveyor_cam';
      const mount =
        currentTrack.cameras.find((c) => c.role === targetRole) ?? currentTrack.cameras[0];
      if (mount) {
        camera.fov = mount.fov;
        camera.updateProjectionMatrix();
        camera.position.set(mount.position[0], mount.position[1], mount.position[2]);
        camera.lookAt(mount.lookAt[0], mount.lookAt[1], mount.lookAt[2]);
        return;
      }
    }

    if (marbleBody && trackPhysics) {
      const p = marbleBody.translation();
      const v = marbleBody.linvel();
      const onConv = trackPhysics.isMarbleOnConveyor([p.x, p.y, p.z]);
      const horizSpeed = Math.hypot(v.x, v.z);

      let desiredCam: THREE.Vector3;
      if (onConv) {
        desiredCam = new THREE.Vector3(p.x + 8.5, p.y + 3.5, p.z - 5.5);
      } else if (horizSpeed > 1.2) {
        const inv = 1 / horizSpeed;
        desiredCam = new THREE.Vector3(
          p.x - v.x * inv * 6.5,
          p.y + 3.8,
          p.z - v.z * inv * 6.5,
        );
      } else {
        desiredCam = new THREE.Vector3(p.x, p.y + 4.2, p.z - 6.8);
      }

      smoothCamPos.lerp(desiredCam, 0.12);
      smoothLookAt.lerp(new THREE.Vector3(p.x, p.y - 0.3, p.z), 0.22);
      camera.fov = 54;
      camera.updateProjectionMatrix();
      camera.position.copy(smoothCamPos);
      camera.lookAt(smoothLookAt);
    }
  };

  rebuildAll(currentTrack, currentCountry);

  const tick = (now: number): void => {
    if (disposed) return;
    rafId = window.requestAnimationFrame(tick);

    const frameDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    if (!paused && world && trackPhysics && marbleBody && trackVisuals && sampled && lapTracker) {
      accumulator += frameDt * speedMultiplier;
      let subSteps = 0;
      while (accumulator >= PHYSICS_DT && subSteps < 6) {
        const syncState = trackPhysics.step(PHYSICS_DT, [marbleBody]);
        world.step();
        trackVisuals.syncVisuals(syncState, PHYSICS_DT);

        const t = marbleBody.translation();
        const pos: Vec3Tuple = [t.x, t.y, t.z];
        lapTracker.update(pos);
        if (trackPhysics.isOutOfBounds(pos)) {
          spawnMarble(false);
        }

        accumulator -= PHYSICS_DT;
        subSteps += 1;
      }
      if (accumulator > PHYSICS_DT * 4) {
        accumulator = 0;
      }
    }

    if (marbleBody && marbleVisual) {
      const t = marbleBody.translation();
      const r = marbleBody.rotation();
      marbleVisual.mesh.position.set(t.x, t.y, t.z);
      marbleVisual.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }

    updateCamera();
    renderer.render(scene, camera);

    if (onTelemetry && now - lastTelemetryTime >= 85 && marbleBody && sampled && trackPhysics && lapTracker) {
      lastTelemetryTime = now;
      const t = marbleBody.translation();
      const v = marbleBody.linvel();
      const lapState = lapTracker.getState();
      onTelemetry({
        lap: lapState.lap,
        checkpointIndex: lapState.nextCheckpointIndex,
        checkpointCount: lapState.totalCheckpoints,
        speedMs: Math.hypot(v.x, v.y, v.z),
        elevationM: t.y,
        onConveyor: trackPhysics.isMarbleOnConveyor([t.x, t.y, t.z]),
        trackLengthM: sampled.totalLength,
        verticalDropM: sampled.verticalDrop,
      });
    }
  };

  rafId = window.requestAnimationFrame(tick);

  return {
    loadTrack(track, country) {
      rebuildAll(track, country ?? currentCountry);
    },
    setCountry(country) {
      currentCountry = country;
      if (marbleVisual) {
        scene.remove(marbleVisual.mesh);
        marbleVisual.dispose();
      }
      marbleVisual = createMarbleMesh(country);
      if (marbleBody) {
        const t = marbleBody.translation();
        const r = marbleBody.rotation();
        marbleVisual.mesh.position.set(t.x, t.y, t.z);
        marbleVisual.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      }
      scene.add(marbleVisual.mesh);
    },
    respawnMarble() {
      spawnMarble(false);
    },
    setPaused(nextPaused) {
      paused = nextPaused;
    },
    setSpeedMultiplier(mult) {
      speedMultiplier = mult;
    },
    setCameraMode(mode) {
      cameraMode = mode;
    },
    orbitDrag(dx, dy) {
      orbitYaw -= dx * 0.008;
      orbitPitch = Math.max(0.15, Math.min(1.42, orbitPitch + dy * 0.008));
    },
    orbitZoom(delta) {
      orbitRadius = Math.max(22, Math.min(130, orbitRadius + delta * 0.06));
    },
    resize(nextW, nextH) {
      const w = Math.max(320, nextW);
      const h = Math.max(240, nextH);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(rafId);
      clearSceneObjects();
      renderer.renderLists.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
