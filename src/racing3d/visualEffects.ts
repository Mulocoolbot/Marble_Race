import * as THREE from 'three';
import type { CountryCode } from '../types/tournament';
import { VISUAL_FX_TUNING } from './physicsTuning';
import type { MarbleTransformSnapshot } from './raceController';
import type { Vec3Tuple } from './trackTypes';

export interface VisualEffectsParticipantSpec {
  readonly code: CountryCode;
  readonly primaryColor: string;
  readonly secondaryColor?: string;
}

export interface RaceVisualEffectsOptions {
  readonly participants: readonly VisualEffectsParticipantSpec[];
  readonly sparkPoolSize?: number;
  readonly trailSegments?: number;
  readonly particleDensityScale?: number;
}

export interface VisualEffectsStats {
  readonly activeSparkCount: number;
  readonly sparkPoolSize: number;
  readonly activeTrailCount: number;
  readonly trailCount: number;
  readonly activeDrawCalls: number;
  readonly maxDrawCalls: number;
  readonly disposed: boolean;
}

export interface RaceVisualEffectsController {
  readonly group: THREE.Group;
  emitImpactSparks(position: Vec3Tuple, impulse: number, tintHex?: string): number;
  update(
    dt: number,
    transforms: readonly MarbleTransformSnapshot[],
    fastestLapCode: CountryCode | null,
    isActivePhase?: boolean,
  ): void;
  isTrailActive(code: CountryCode): boolean;
  reset(): void;
  setParticleDensityScale?(scale: number): void;
  getStats(): VisualEffectsStats;
  dispose(): void;
}

interface TrailRuntime {
  readonly code: CountryCode;
  readonly floatOffset: number;
  readonly history: Float32Array;
  readonly baseR: number;
  readonly baseG: number;
  readonly baseB: number;
  readonly secR: number;
  readonly secG: number;
  readonly secB: number;
  active: boolean;
  historyCount: number;
  sampleAccumSec: number;
  intensity: number;
  lastHeadX: number;
  lastHeadY: number;
  lastHeadZ: number;
  hasLastHead: boolean;
}

const PARK_Y = -9999;
const FASTEST_LAP_R = 0.659; // #A855F7
const FASTEST_LAP_G = 0.333;
const FASTEST_LAP_B = 0.969;

const SPARK_CORE_COLORS = [
  [1.0, 0.969, 0.929], // #FFF7ED warm white
  [0.992, 0.878, 0.278], // #FDE047 bright gold
  [0.984, 0.573, 0.235], // #FB923C ember orange
] as const;

export function createRaceVisualEffects(
  options: RaceVisualEffectsOptions,
): RaceVisualEffectsController {
  const sparkPoolSize = Math.max(8, options.sparkPoolSize ?? VISUAL_FX_TUNING.sparkPoolSize);
  const trailSegments = Math.max(4, options.trailSegments ?? VISUAL_FX_TUNING.trailSegments);
  const participantCount = options.participants.length;
  let densityScale = Math.max(0.25, Math.min(1.0, options.particleDensityScale ?? 1.0));
  let activeSparkBudget = Math.max(8, Math.round(sparkPoolSize * densityScale));

  const group = new THREE.Group();
  group.name = 'race-visual-effects';

  // --- 1. Pooled Collision Sparks (1 draw call, zero-GC fixed-size typed arrays) ---
  const sparkPositions = new Float32Array(sparkPoolSize * 3);
  const sparkColors = new Float32Array(sparkPoolSize * 3);
  const sparkBaseColors = new Float32Array(sparkPoolSize * 3);
  const sparkVelocities = new Float32Array(sparkPoolSize * 3);
  const sparkAges = new Float32Array(sparkPoolSize);
  const sparkLifetimes = new Float32Array(sparkPoolSize);
  const sparkActive = new Uint8Array(sparkPoolSize);

  for (let i = 0; i < sparkPoolSize; i += 1) {
    sparkPositions[i * 3 + 1] = PARK_Y;
  }

  const sparkGeo = new THREE.BufferGeometry();
  const sparkPosAttr = new THREE.BufferAttribute(sparkPositions, 3);
  sparkPosAttr.setUsage(THREE.DynamicDrawUsage);
  const sparkColAttr = new THREE.BufferAttribute(sparkColors, 3);
  sparkColAttr.setUsage(THREE.DynamicDrawUsage);
  sparkGeo.setAttribute('position', sparkPosAttr);
  sparkGeo.setAttribute('color', sparkColAttr);

  const sparkMat = new THREE.PointsMaterial({
    size: VISUAL_FX_TUNING.sparkSize,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.name = 'collision-sparks-pool';
  sparkPoints.frustumCulled = false;
  sparkPoints.visible = false;
  group.add(sparkPoints);

  let sparkCursor = 0;
  let activeSparkCount = 0;
  let rngState = 0x9e3779b9;

  const nextUnitRand = (): number => {
    rngState ^= rngState << 13;
    rngState ^= rngState >>> 17;
    rngState ^= rngState << 5;
    return (rngState >>> 0) / 4294967296;
  };

  const scratchColor = new THREE.Color();

  // --- 2. Single Batched Pre-Allocated Buffer for All Marble Trails (1 draw call) ---
  const vertsPerTrail = trailSegments * 2;
  const floatsPerTrail = vertsPerTrail * 3;
  const indicesPerTrail = (trailSegments - 1) * 6;
  const totalTrailVerts = participantCount * vertsPerTrail;

  const trailPositions = new Float32Array(totalTrailVerts * 3);
  const trailColors = new Float32Array(totalTrailVerts * 3);
  for (let i = 0; i < totalTrailVerts; i += 1) {
    trailPositions[i * 3 + 1] = PARK_Y;
  }

  const totalTrailIndices = participantCount * indicesPerTrail;
  const trailIndices =
    totalTrailVerts > 65535
      ? new Uint32Array(totalTrailIndices)
      : new Uint16Array(totalTrailIndices);

  for (let p = 0; p < participantCount; p += 1) {
    const vBase = p * vertsPerTrail;
    const iBase = p * indicesPerTrail;
    for (let s = 0; s < trailSegments - 1; s += 1) {
      const v = vBase + s * 2;
      const idx = iBase + s * 6;
      trailIndices[idx] = v;
      trailIndices[idx + 1] = v + 1;
      trailIndices[idx + 2] = v + 2;
      trailIndices[idx + 3] = v + 1;
      trailIndices[idx + 4] = v + 3;
      trailIndices[idx + 5] = v + 2;
    }
  }

  const trailsGeo = new THREE.BufferGeometry();
  const trailPosAttr = new THREE.BufferAttribute(trailPositions, 3);
  trailPosAttr.setUsage(THREE.DynamicDrawUsage);
  const trailColAttr = new THREE.BufferAttribute(trailColors, 3);
  trailColAttr.setUsage(THREE.DynamicDrawUsage);
  trailsGeo.setAttribute('position', trailPosAttr);
  trailsGeo.setAttribute('color', trailColAttr);
  if (totalTrailIndices > 0) {
    trailsGeo.setIndex(new THREE.BufferAttribute(trailIndices, 1));
  }

  const trailsMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: VISUAL_FX_TUNING.trailMaxOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const trailsMesh = new THREE.Mesh(trailsGeo, trailsMat);
  trailsMesh.name = 'marble-trails-pool';
  trailsMesh.frustumCulled = false;
  trailsMesh.visible = false;
  group.add(trailsMesh);

  const trailList: TrailRuntime[] = [];
  const trailByCode = new Map<CountryCode, TrailRuntime>();
  const transformByCode = new Map<CountryCode, MarbleTransformSnapshot>();

  for (let p = 0; p < participantCount; p += 1) {
    const spec = options.participants[p]!;
    scratchColor.set(spec.primaryColor);
    const baseR = scratchColor.r;
    const baseG = scratchColor.g;
    const baseB = scratchColor.b;

    if (spec.secondaryColor) {
      scratchColor.set(spec.secondaryColor);
    }
    const secR = scratchColor.r;
    const secG = scratchColor.g;
    const secB = scratchColor.b;

    const runtime: TrailRuntime = {
      code: spec.code,
      floatOffset: p * floatsPerTrail,
      history: new Float32Array(trailSegments * 3),
      baseR,
      baseG,
      baseB,
      secR,
      secG,
      secB,
      active: false,
      historyCount: 0,
      sampleAccumSec: 0,
      intensity: 0,
      lastHeadX: 0,
      lastHeadY: 0,
      lastHeadZ: 0,
      hasLastHead: false,
    };
    trailList.push(runtime);
    trailByCode.set(spec.code, runtime);
  }

  let disposed = false;
  let activeTrailCount = 0;

  const parkTrailSlice = (trail: TrailRuntime): boolean => {
    if (!trail.active) return false;
    trail.active = false;
    const base = trail.floatOffset;
    for (let i = 0; i < vertsPerTrail; i += 1) {
      const f = base + i * 3;
      trailPositions[f] = 0;
      trailPositions[f + 1] = PARK_Y;
      trailPositions[f + 2] = 0;
      trailColors[f] = 0;
      trailColors[f + 1] = 0;
      trailColors[f + 2] = 0;
    }
    return true;
  };

  const allocateSparkSlot = (): number => {
    const budget = Math.min(sparkPoolSize, activeSparkBudget);
    for (let step = 0; step < budget; step += 1) {
      const idx = (sparkCursor + step) % budget;
      if (sparkActive[idx] === 0) {
        sparkCursor = (idx + 1) % budget;
        return idx;
      }
    }
    const overwriteIdx = sparkCursor % budget;
    sparkCursor = (overwriteIdx + 1) % budget;
    return overwriteIdx;
  };

  const emitImpactSparks = (
    position: Vec3Tuple,
    impulse: number,
    tintHex?: string,
  ): number => {
    if (disposed || impulse < VISUAL_FX_TUNING.sparkImpactDvMin) {
      return 0;
    }

    const span = Math.max(
      0.5,
      VISUAL_FX_TUNING.sparkImpactDvHigh - VISUAL_FX_TUNING.sparkImpactDvMin,
    );
    const norm = Math.min(1, Math.max(0, (impulse - VISUAL_FX_TUNING.sparkImpactDvMin) / span));
    const rawCount =
      VISUAL_FX_TUNING.sparksPerImpactMin +
      norm * (VISUAL_FX_TUNING.sparksPerImpactMax - VISUAL_FX_TUNING.sparksPerImpactMin);
    const count = Math.max(2, Math.round(rawCount * densityScale));

    let hasTint = false;
    let tintR = 1;
    let tintG = 1;
    let tintB = 1;
    if (tintHex) {
      scratchColor.set(tintHex);
      tintR = scratchColor.r;
      tintG = scratchColor.g;
      tintB = scratchColor.b;
      hasTint = true;
    }

    const speedBase = 2.4 + norm * 3.8;
    for (let i = 0; i < count; i += 1) {
      const slot = allocateSparkSlot();
      if (sparkActive[slot] === 0) {
        sparkActive[slot] = 1;
        activeSparkCount += 1;
      }

      const i3 = slot * 3;
      const theta = nextUnitRand() * Math.PI * 2;
      const upVel = 1.2 + nextUnitRand() * 3.4;
      const radialSpeed = speedBase * (0.45 + nextUnitRand() * 0.75);

      sparkPositions[i3] = position[0];
      sparkPositions[i3 + 1] = position[1];
      sparkPositions[i3 + 2] = position[2];

      sparkVelocities[i3] = Math.cos(theta) * radialSpeed;
      sparkVelocities[i3 + 1] = upVel;
      sparkVelocities[i3 + 2] = Math.sin(theta) * radialSpeed;

      const core = SPARK_CORE_COLORS[i % SPARK_CORE_COLORS.length]!;
      const r = hasTint ? core[0] * 0.65 + tintR * 0.35 : core[0];
      const g = hasTint ? core[1] * 0.65 + tintG * 0.35 : core[1];
      const b = hasTint ? core[2] * 0.65 + tintB * 0.35 : core[2];

      sparkBaseColors[i3] = r;
      sparkBaseColors[i3 + 1] = g;
      sparkBaseColors[i3 + 2] = b;
      sparkColors[i3] = r;
      sparkColors[i3 + 1] = g;
      sparkColors[i3 + 2] = b;

      sparkAges[slot] = 0;
      sparkLifetimes[slot] = VISUAL_FX_TUNING.sparkLifetimeSec * (0.72 + nextUnitRand() * 0.48);
    }

    sparkPosAttr.needsUpdate = true;
    sparkColAttr.needsUpdate = true;
    sparkPoints.visible = activeSparkCount > 0;
    return count;
  };

  const reset = (): void => {
    if (disposed) return;

    activeSparkCount = 0;
    sparkCursor = 0;
    for (let i = 0; i < sparkPoolSize; i += 1) {
      sparkActive[i] = 0;
      sparkAges[i] = 0;
      const i3 = i * 3;
      sparkPositions[i3] = 0;
      sparkPositions[i3 + 1] = PARK_Y;
      sparkPositions[i3 + 2] = 0;
      sparkColors[i3] = 0;
      sparkColors[i3 + 1] = 0;
      sparkColors[i3 + 2] = 0;
    }
    sparkPosAttr.needsUpdate = true;
    sparkColAttr.needsUpdate = true;
    sparkPoints.visible = false;

    activeTrailCount = 0;
    let parkedAny = false;
    for (let i = 0; i < trailList.length; i += 1) {
      const trail = trailList[i]!;
      trail.historyCount = 0;
      trail.sampleAccumSec = 0;
      trail.intensity = 0;
      trail.hasLastHead = false;
      if (parkTrailSlice(trail)) {
        parkedAny = true;
      }
    }
    if (parkedAny) {
      trailPosAttr.needsUpdate = true;
      trailColAttr.needsUpdate = true;
    }
    trailsMesh.visible = false;
  };

  const updateSparks = (dt: number): void => {
    if (activeSparkCount === 0) {
      if (sparkPoints.visible) {
        sparkPoints.visible = false;
      }
      return;
    }

    const dragFactor = Math.max(0, 1 - VISUAL_FX_TUNING.sparkDrag * dt);
    const gravStep = VISUAL_FX_TUNING.sparkGravityY * dt;

    for (let i = 0; i < sparkPoolSize; i += 1) {
      if (sparkActive[i] === 0) continue;
      const age = sparkAges[i]! + dt;
      const life = sparkLifetimes[i]!;
      const i3 = i * 3;

      if (age >= life) {
        sparkActive[i] = 0;
        activeSparkCount -= 1;
        sparkPositions[i3] = 0;
        sparkPositions[i3 + 1] = PARK_Y;
        sparkPositions[i3 + 2] = 0;
        sparkColors[i3] = 0;
        sparkColors[i3 + 1] = 0;
        sparkColors[i3 + 2] = 0;
        continue;
      }

      sparkAges[i] = age;
      const vx = sparkVelocities[i3]! * dragFactor;
      const vy = (sparkVelocities[i3 + 1]! + gravStep) * dragFactor;
      const vz = sparkVelocities[i3 + 2]! * dragFactor;
      sparkVelocities[i3] = vx;
      sparkVelocities[i3 + 1] = vy;
      sparkVelocities[i3 + 2] = vz;

      sparkPositions[i3] = sparkPositions[i3]! + vx * dt;
      sparkPositions[i3 + 1] = sparkPositions[i3 + 1]! + vy * dt;
      sparkPositions[i3 + 2] = sparkPositions[i3 + 2]! + vz * dt;

      const fade = 1 - age / life;
      const fadeSq = fade * fade;
      sparkColors[i3] = sparkBaseColors[i3]! * fadeSq;
      sparkColors[i3 + 1] = sparkBaseColors[i3 + 1]! * fadeSq;
      sparkColors[i3 + 2] = sparkBaseColors[i3 + 2]! * fadeSq;
    }

    sparkPosAttr.needsUpdate = true;
    sparkColAttr.needsUpdate = true;
    sparkPoints.visible = activeSparkCount > 0;
  };

  const pushTrailSample = (
    trail: TrailRuntime,
    x: number,
    y: number,
    z: number,
    forceReset: boolean,
  ): void => {
    if (forceReset || trail.historyCount === 0) {
      trail.history[0] = x;
      trail.history[1] = y;
      trail.history[2] = z;
      trail.historyCount = 1;
      return;
    }

    const nextCount = Math.min(trailSegments, trail.historyCount + 1);
    for (let i = nextCount - 1; i >= 1; i -= 1) {
      const dst = i * 3;
      const src = (i - 1) * 3;
      trail.history[dst] = trail.history[src]!;
      trail.history[dst + 1] = trail.history[src + 1]!;
      trail.history[dst + 2] = trail.history[src + 2]!;
    }
    trail.history[0] = x;
    trail.history[1] = y;
    trail.history[2] = z;
    trail.historyCount = nextCount;
  };

  const writeTrailSlice = (trail: TrailRuntime, isFastestLap: boolean): boolean => {
    const count = trail.historyCount;
    if (count < 2) {
      return parkTrailSlice(trail);
    }

    trail.active = true;
    const base = trail.floatOffset;
    const baseHalfW = isFastestLap
      ? VISUAL_FX_TUNING.trailFastestLapWidth
      : VISUAL_FX_TUNING.trailBaseWidth;

    const headR = isFastestLap ? FASTEST_LAP_R * 0.65 + trail.baseR * 0.35 : trail.baseR;
    const headG = isFastestLap ? FASTEST_LAP_G * 0.65 + trail.baseG * 0.35 : trail.baseG;
    const headB = isFastestLap ? FASTEST_LAP_B * 0.65 + trail.baseB * 0.35 : trail.baseB;

    const tailR = isFastestLap ? FASTEST_LAP_R : trail.secR;
    const tailG = isFastestLap ? FASTEST_LAP_G : trail.secG;
    const tailB = isFastestLap ? FASTEST_LAP_B : trail.secB;

    for (let i = 0; i < trailSegments; i += 1) {
      const clampedIdx = i < count ? i : count - 1;
      const c3 = clampedIdx * 3;
      const px = trail.history[c3]!;
      const py = trail.history[c3 + 1]!;
      const pz = trail.history[c3 + 2]!;

      let tx = 0;
      let tz = 1;
      if (clampedIdx < count - 1) {
        const n3 = (clampedIdx + 1) * 3;
        tx = px - trail.history[n3]!;
        tz = pz - trail.history[n3 + 2]!;
      } else {
        const p3 = (clampedIdx - 1) * 3;
        tx = trail.history[p3]! - px;
        tz = trail.history[p3 + 2]! - pz;
      }

      let sx = -tz;
      let sz = tx;
      const sLen = Math.hypot(sx, sz);
      if (sLen > 1e-5) {
        sx /= sLen;
        sz /= sLen;
      } else {
        sx = 1;
        sz = 0;
      }

      const frac = count > 1 ? clampedIdx / (count - 1) : 1;
      const taper = i < count ? 1 - frac : 0;
      const halfW = baseHalfW * taper;

      const v6 = base + i * 6;
      trailPositions[v6] = px + sx * halfW;
      trailPositions[v6 + 1] = py;
      trailPositions[v6 + 2] = pz + sz * halfW;
      trailPositions[v6 + 3] = px - sx * halfW;
      trailPositions[v6 + 4] = py;
      trailPositions[v6 + 5] = pz - sz * halfW;

      const shade = taper * trail.intensity;
      const cr = (headR * (1 - frac) + tailR * frac) * shade;
      const cg = (headG * (1 - frac) + tailG * frac) * shade;
      const cb = (headB * (1 - frac) + tailB * frac) * shade;

      trailColors[v6] = cr;
      trailColors[v6 + 1] = cg;
      trailColors[v6 + 2] = cb;
      trailColors[v6 + 3] = cr;
      trailColors[v6 + 4] = cg;
      trailColors[v6 + 5] = cb;
    }

    return true;
  };

  const update = (
    dt: number,
    transforms: readonly MarbleTransformSnapshot[],
    fastestLapCode: CountryCode | null,
    isActivePhase = true,
  ): void => {
    if (disposed) return;

    const safeDt = Math.max(0, Math.min(0.1, dt));
    updateSparks(safeDt);

    transformByCode.clear();
    for (let i = 0; i < transforms.length; i += 1) {
      const candidate = transforms[i]!;
      transformByCode.set(candidate.code, candidate);
    }

    let trailsOn = 0;
    let buffersDirty = false;

    for (let i = 0; i < trailList.length; i += 1) {
      const trail = trailList[i]!;
      const tr = transformByCode.get(trail.code);

      if (!isActivePhase || !tr || tr.status !== 'racing') {
        trail.intensity = Math.max(0, trail.intensity - safeDt * 4.5);
        trail.hasLastHead = false;
        if (trail.intensity <= 0.01) {
          trail.historyCount = 0;
          if (parkTrailSlice(trail)) {
            buffersDirty = true;
          }
        } else {
          if (writeTrailSlice(trail, fastestLapCode === trail.code)) {
            buffersDirty = true;
          }
          if (trail.active) {
            trailsOn += 1;
          }
        }
        continue;
      }

      const px = tr.position[0];
      const py = tr.position[1];
      const pz = tr.position[2];

      let teleported = false;
      if (trail.hasLastHead) {
        const jump = Math.hypot(
          px - trail.lastHeadX,
          py - trail.lastHeadY,
          pz - trail.lastHeadZ,
        );
        if (jump > VISUAL_FX_TUNING.trailTeleportResetDist) {
          teleported = true;
          trail.historyCount = 0;
          trail.intensity = 0;
        }
      }
      trail.lastHeadX = px;
      trail.lastHeadY = py;
      trail.lastHeadZ = pz;
      trail.hasLastHead = true;

      const speed = Math.hypot(tr.velocity[0], tr.velocity[1], tr.velocity[2]);
      const isFastestLap = fastestLapCode !== null && tr.code === fastestLapCode;
      const onOpenCourse = tr.sampleT < 0.96;
      const qualifies =
        onOpenCourse &&
        (speed >= VISUAL_FX_TUNING.trailSpeedThreshold ||
          (isFastestLap && speed >= VISUAL_FX_TUNING.trailFastestLapMinSpeed));

      const targetIntensity = qualifies ? 1 : 0;
      const rate = qualifies ? 7.5 : 4.2;
      trail.intensity += (targetIntensity - trail.intensity) * Math.min(1, safeDt * rate);

      if (trail.intensity <= 0.01 && !qualifies) {
        trail.intensity = 0;
        trail.historyCount = 0;
        if (parkTrailSlice(trail)) {
          buffersDirty = true;
        }
        continue;
      }

      trail.sampleAccumSec += safeDt;
      if (
        teleported ||
        trail.historyCount === 0 ||
        trail.sampleAccumSec >= VISUAL_FX_TUNING.trailSampleIntervalSec
      ) {
        trail.sampleAccumSec = 0;
        pushTrailSample(trail, px, py, pz, teleported);
      } else {
        trail.history[0] = px;
        trail.history[1] = py;
        trail.history[2] = pz;
      }

      if (writeTrailSlice(trail, isFastestLap)) {
        buffersDirty = true;
      }
      if (trail.active) {
        trailsOn += 1;
      }
    }

    if (buffersDirty) {
      trailPosAttr.needsUpdate = true;
      trailColAttr.needsUpdate = true;
    }
    trailsMesh.visible = trailsOn > 0;
    activeTrailCount = trailsOn;
  };

  return {
    group,
    emitImpactSparks,
    update,
    isTrailActive(code: CountryCode) {
      return !disposed && Boolean(trailByCode.get(code)?.active);
    },
    reset,
    setParticleDensityScale(scale: number) {
      densityScale = Math.max(0.25, Math.min(1.0, scale));
      activeSparkBudget = Math.max(8, Math.round(sparkPoolSize * densityScale));
    },
    getStats() {
      const activeDrawCalls = (sparkPoints.visible ? 1 : 0) + (trailsMesh.visible ? 1 : 0);
      return {
        activeSparkCount,
        sparkPoolSize,
        activeTrailCount,
        trailCount: trailList.length,
        activeDrawCalls,
        maxDrawCalls: group.children.length,
        disposed,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      activeSparkCount = 0;
      activeTrailCount = 0;
      sparkPoints.visible = false;
      trailsMesh.visible = false;
      sparkGeo.dispose();
      sparkMat.dispose();
      trailsGeo.dispose();
      trailsMat.dispose();
      trailByCode.clear();
      transformByCode.clear();
      trailList.length = 0;
      group.clear();
    },
  };
}
