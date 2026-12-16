import type RAPIER_NS from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { getWeatherFriction, WEATHER_PHYSICS_TUNING } from './physicsTuning';
import type { StadiumThemeConfig } from './stadiumThemes';
import type { BuiltTrackPhysics } from './trackBuilder';
import type { SampledTrackData, TrackBounds, Vec3Tuple } from './trackTypes';

import {
  LIVE_WEATHERS,
  LIVE_WEATHER_WEIGHTS,
  WEIGHTED_LIVE_WEATHERS,
  normalizeLiveWeather,
  pickWeightedRandomWeather,
  type LiveWeatherType,
} from './weatherWeights';

export {
  LIVE_WEATHERS,
  LIVE_WEATHER_WEIGHTS,
  WEIGHTED_LIVE_WEATHERS,
  normalizeLiveWeather,
  pickWeightedRandomWeather,
  type LiveWeatherType,
};

export interface WeatherPhysicsState {
  readonly weather: LiveWeatherType;
  readonly trackFriction: number;
  readonly windAccelX: number;
  readonly windAccelZ: number;
  readonly gustIntensity: number;
  readonly stormSeverity: number;
  readonly extremeStormDurationSec: number;
  readonly shouldTriggerRedFlag: boolean;
}

export interface WeatherControllerOptions {
  readonly seed?: string;
  readonly stormRedFlagThreshold?: number;
  readonly stormRedFlagDurationSec?: number;
  readonly stormRampDurationSec?: number;
}

export interface WeatherPhysicsController {
  applyStep(
    dt: number,
    simTimeSec: number,
    marbleBodies: readonly RAPIER_NS.RigidBody[],
    trackPhysics: Pick<BuiltTrackPhysics, 'isMarbleOnConveyor' | 'setRoadbedFriction'>,
    sampled: SampledTrackData,
  ): WeatherPhysicsState;
  getState(): WeatherPhysicsState;
  reset(): void;
}

export interface WeatherAtmosphereOverrides {
  readonly skyColor: string;
  readonly fogColor: string;
  readonly fogDensity: number;
  readonly sunIntensity: number;
  readonly ambientIntensity: number;
  readonly lightningBoost: number;
}

export interface WeatherVisualController {
  readonly group: THREE.Group;
  update(dt: number, state: WeatherPhysicsState): void;
  getAtmosphereOverrides(state: WeatherPhysicsState): WeatherAtmosphereOverrides;
  setDensityScale?(scale: number): void;
  dispose(): void;
}

function hashSeedPhase(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10_000) / 10_000 * Math.PI * 2;
}

function isInCoveredStartZone(pos: Vec3Tuple, sampled: SampledTrackData): boolean {
  const start = sampled.samples[0]!.position;
  const sf = sampled.startFinishGate.position;
  const dx = pos[0] - start[0];
  const dy = pos[1] - start[1];
  const dz = pos[2] - start[2];
  // Near conveyor exit drop ramp (z <= startFinishGate.z and high elevation)
  return dy > -1.2 && dy < 2.2 && Math.abs(dx) < 3.2 && pos[2] <= sf[2] && dz >= -6.5;
}

export function createWeatherPhysicsController(
  weather: LiveWeatherType,
  options: WeatherControllerOptions = {},
): WeatherPhysicsController {
  const seedPhase = hashSeedPhase(options.seed ?? weather);
  const stormRedFlagThreshold =
    options.stormRedFlagThreshold ?? WEATHER_PHYSICS_TUNING.stormRedFlagThreshold;
  const stormRedFlagDurationSec =
    options.stormRedFlagDurationSec ?? WEATHER_PHYSICS_TUNING.stormRedFlagDurationSec;
  const stormRampDurationSec = Math.max(
    4,
    options.stormRampDurationSec ?? WEATHER_PHYSICS_TUNING.stormRampDurationSec,
  );
  const trackFriction = getWeatherFriction(weather);

  let frictionApplied = false;
  let extremeStormDurationSec = 0;
  let state: WeatherPhysicsState = {
    weather,
    trackFriction,
    windAccelX: 0,
    windAccelZ: 0,
    gustIntensity: 0,
    stormSeverity: weather === 'storm' ? 0.35 : 0,
    extremeStormDurationSec: 0,
    shouldTriggerRedFlag: false,
  };

  return {
    applyStep(dt, simTimeSec, marbleBodies, trackPhysics, sampled) {
      if (!frictionApplied) {
        trackPhysics.setRoadbedFriction(trackFriction);
        frictionApplied = true;
      }

      let windAccelX = 0;
      let windAccelZ = 0;
      let gustIntensity = 0;
      let stormSeverity = 0;
      let shouldTriggerRedFlag = false;

      if (weather === 'windy') {
        const wave = Math.sin(simTimeSec * 0.85 + seedPhase);
        const pulse = Math.max(0, Math.sin(simTimeSec * 0.42 + seedPhase * 0.5));
        gustIntensity = Number((0.35 + 0.65 * pulse).toFixed(4));
        const baseAccel = WEATHER_PHYSICS_TUNING.windyBaseAccel * gustIntensity;
        windAccelX = baseAccel * wave;
        windAccelZ =
          baseAccel * WEATHER_PHYSICS_TUNING.windyZRatio * Math.cos(simTimeSec * 0.6 + seedPhase);
      } else if (weather === 'storm') {
        const progress = Math.min(1, simTimeSec / stormRampDurationSec);
        const squall = 0.08 * Math.sin(simTimeSec * 0.9 + seedPhase);
        stormSeverity = Math.max(0.35, Math.min(1, 0.35 + 0.65 * progress + squall));
        gustIntensity = Number((0.55 + 0.45 * stormSeverity).toFixed(4));
        const windAmp =
          (WEATHER_PHYSICS_TUNING.stormWindMinAmp +
            WEATHER_PHYSICS_TUNING.stormWindScaleAmp * stormSeverity) *
          gustIntensity;
        windAccelX = windAmp * Math.sin(simTimeSec * 1.15 + seedPhase);
        windAccelZ =
          windAmp * WEATHER_PHYSICS_TUNING.stormZRatio * Math.cos(simTimeSec * 0.78 + seedPhase);

        if (stormSeverity >= stormRedFlagThreshold) {
          extremeStormDurationSec += dt;
          if (extremeStormDurationSec >= stormRedFlagDurationSec) {
            shouldTriggerRedFlag = true;
          }
        } else {
          extremeStormDurationSec = Math.max(0, extremeStormDurationSec - dt * 0.5);
        }
      }

      if (windAccelX !== 0 || windAccelZ !== 0 || weather === 'storm') {
        for (const body of marbleBodies) {
          const p = body.translation();
          const pos: Vec3Tuple = [p.x, p.y, p.z];
          if (trackPhysics.isMarbleOnConveyor(pos) || isInCoveredStartZone(pos, sampled)) {
            continue;
          }
          const mass = body.mass();
          let fx = windAccelX * dt * mass;
          let fz = windAccelZ * dt * mass;
          if (weather === 'storm') {
            const v = body.linvel();
            const drag = WEATHER_PHYSICS_TUNING.stormDragCoeff * stormSeverity * dt * mass;
            fx -= v.x * drag;
            fz -= v.z * drag;
          }
          body.applyImpulse({ x: fx, y: 0, z: fz }, true);
        }
      }

      state = {
        weather,
        trackFriction,
        windAccelX,
        windAccelZ,
        gustIntensity,
        stormSeverity,
        extremeStormDurationSec,
        shouldTriggerRedFlag,
      };
      return state;
    },
    getState() {
      return state;
    },
    reset() {
      frictionApplied = false;
      extremeStormDurationSec = 0;
      state = {
        weather,
        trackFriction,
        windAccelX: 0,
        windAccelZ: 0,
        gustIntensity: 0,
        stormSeverity: weather === 'storm' ? 0.35 : 0,
        extremeStormDurationSec: 0,
        shouldTriggerRedFlag: false,
      };
    },
  };
}

export function createWeatherVisuals(
  weather: LiveWeatherType,
  bounds: TrackBounds,
  theme: StadiumThemeConfig,
  options?: { readonly particleDensityScale?: number },
): WeatherVisualController {
  const group = new THREE.Group();
  group.name = `weather-${weather}`;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const minX = bounds.min[0] - 18;
  const maxX = bounds.max[0] + 18;
  const minY = bounds.min[1] - 4;
  const maxY = bounds.max[1] + 24;
  const minZ = bounds.min[2] - 18;
  const maxZ = bounds.max[2] + 18;
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const spanZ = maxZ - minZ;

  let rainPoints: THREE.Points | null = null;
  let windPoints: THREE.Points | null = null;

  const seedRand = (idx: number, salt: number): number => {
    const x = Math.sin(idx * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };

  if (weather === 'rain' || weather === 'storm') {
    const count = weather === 'storm' ? 1800 : 900;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = minX + seedRand(i, 1) * spanX;
      positions[i * 3 + 1] = minY + seedRand(i, 2) * spanY;
      positions[i * 3 + 2] = minZ + seedRand(i, 3) * spanZ;
    }
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    const mat = new THREE.PointsMaterial({
      color: weather === 'storm' ? '#BAE6FD' : '#E0F2FE',
      size: weather === 'storm' ? 0.32 : 0.24,
      transparent: true,
      opacity: weather === 'storm' ? 0.72 : 0.55,
      depthWrite: false,
    });
    geometries.push(geo);
    materials.push(mat);
    rainPoints = new THREE.Points(geo, mat);
    group.add(rainPoints);
  }

  if (weather === 'windy' || weather === 'storm') {
    const count = 320;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = minX + seedRand(i, 4) * spanX;
      positions[i * 3 + 1] = minY + 4 + seedRand(i, 5) * (spanY - 6);
      positions[i * 3 + 2] = minZ + seedRand(i, 6) * spanZ;
    }
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    const mat = new THREE.PointsMaterial({
      color: '#F1F5F9',
      size: 0.22,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    geometries.push(geo);
    materials.push(mat);
    windPoints = new THREE.Points(geo, mat);
    group.add(windPoints);
  }

  let flashTimer = 0;
  let lightningBoost = 0;
  let densityScale = Math.max(0.25, Math.min(1.0, options?.particleDensityScale ?? 1.0));

  const applyParticleBudget = (): void => {
    if (rainPoints) {
      const total = rainPoints.geometry.getAttribute('position').count;
      rainPoints.geometry.setDrawRange(0, Math.max(16, Math.round(total * densityScale)));
    }
    if (windPoints) {
      const total = windPoints.geometry.getAttribute('position').count;
      windPoints.geometry.setDrawRange(0, Math.max(16, Math.round(total * densityScale)));
    }
  };
  applyParticleBudget();

  return {
    group,
    update(dt, state) {
      if (rainPoints) {
        const attr = rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const activeCount = Math.max(16, Math.round(attr.count * densityScale));
        const fallSpeed = weather === 'storm' ? 34 : 24;
        const driftX = state.windAccelX * 1.4;
        const driftZ = state.windAccelZ * 1.4;
        for (let i = 0; i < activeCount; i += 1) {
          const base = i * 3;
          let x = arr[base]! + driftX * dt;
          let y = arr[base + 1]! - fallSpeed * dt;
          let z = arr[base + 2]! + driftZ * dt;

          if (y < minY) y += spanY;
          if (x < minX) x += spanX;
          else if (x > maxX) x -= spanX;
          if (z < minZ) z += spanZ;
          else if (z > maxZ) z -= spanZ;

          arr[base] = x;
          arr[base + 1] = y;
          arr[base + 2] = z;
        }
        attr.needsUpdate = true;
      }

      if (windPoints) {
        const attr = windPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const activeCount = Math.max(16, Math.round(attr.count * densityScale));
        const vx = state.windAccelX * 3.2;
        const vz = state.windAccelZ * 3.2;
        for (let i = 0; i < activeCount; i += 1) {
          const base = i * 3;
          let x = arr[base]! + vx * dt;
          let z = arr[base + 2]! + vz * dt;
          if (x < minX) x += spanX;
          else if (x > maxX) x -= spanX;
          if (z < minZ) z += spanZ;
          else if (z > maxZ) z -= spanZ;
          arr[base] = x;
          arr[base + 2] = z;
        }
        attr.needsUpdate = true;
      }

      if (weather === 'storm') {
        flashTimer += dt;
        const cycle = flashTimer % 4.7;
        lightningBoost =
          state.stormSeverity > 0.65 && (cycle < 0.09 || (cycle > 0.16 && cycle < 0.24))
            ? 1.4
            : 0;
      } else {
        lightningBoost = 0;
      }
    },
    getAtmosphereOverrides(state) {
      if (weather === 'rain') {
        return {
          skyColor: '#475569',
          fogColor: '#475569',
          fogDensity: Math.max(theme.fogDensity, 0.0038),
          sunIntensity: theme.sunIntensity * 0.62,
          ambientIntensity: theme.ambientIntensity * 0.85,
          lightningBoost: 0,
        };
      }
      if (weather === 'storm') {
        const darkMix = 0.45 + 0.35 * state.stormSeverity;
        return {
          skyColor: '#1E293B',
          fogColor: '#1E293B',
          fogDensity: 0.0046 + 0.0018 * state.stormSeverity,
          sunIntensity: theme.sunIntensity * (1 - darkMix) + lightningBoost,
          ambientIntensity: theme.ambientIntensity * 0.72 + lightningBoost * 0.35,
          lightningBoost,
        };
      }
      if (weather === 'windy') {
        return {
          skyColor: theme.skyColor,
          fogColor: theme.fogColor,
          fogDensity: theme.fogDensity * 1.12,
          sunIntensity: theme.sunIntensity * 0.94,
          ambientIntensity: theme.ambientIntensity,
          lightningBoost: 0,
        };
      }
      return {
        skyColor: theme.skyColor,
        fogColor: theme.fogColor,
        fogDensity: theme.fogDensity,
        sunIntensity: theme.sunIntensity,
        ambientIntensity: theme.ambientIntensity,
        lightningBoost: 0,
      };
    },
    setDensityScale(scale: number) {
      densityScale = Math.max(0.25, Math.min(1.0, scale));
      applyParticleBudget();
    },
    dispose() {
      for (const geo of geometries) {
        geo.dispose();
      }
      for (const mat of materials) {
        mat.dispose();
      }
    },
  };
}
