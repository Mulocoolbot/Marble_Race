import * as THREE from 'three';
import type { ResolvedCircuitBiome } from './biomeCatalog';
import {
  collectSightlineExclusionCorridors,
  isPointInsideSightlineCorridor,
  type SightlineExclusionCorridor,
} from './cameraSightlines';
import type { SampledTrackData, TrackBlueprint } from './trackTypes';

export interface BuildTrackTerrainOptions {
  readonly sightlineCorridors?: readonly SightlineExclusionCorridor[];
}

export interface BuiltTrackTerrain {
  readonly group: THREE.Group;
  readonly terrainMesh: THREE.Mesh;
  readonly waterMesh: THREE.Mesh | null;
  readonly pillarMesh: THREE.InstancedMesh | null;
  readonly pillarCount: number;
  readonly waterLevelY: number | null;
  getHeightAt(x: number, z: number): number;
  update(elapsedSec: number): void;
  dispose(): void;
}

interface SpineSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly halfW: number;
  readonly minEdgeY: number;
}

interface SightlinePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface PillarSpec {
  readonly x: number;
  readonly z: number;
  readonly bottomY: number;
  readonly topY: number;
}

const TERRAIN_SEGS_X = 56;
const TERRAIN_SEGS_Z = 56;
const TERRAIN_MARGIN = 88;
const TRACK_INFLUENCE_PAD = 15.0;
const CONVEYOR_INFLUENCE_PAD = 11.0;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function buildSpineSamples(sampled: SampledTrackData): readonly SpineSample[] {
  const result: SpineSample[] = [];
  for (let i = 0; i < sampled.samples.length; i += 1) {
    const s = sampled.samples[i]!;
    const halfW = s.width * 0.5;
    const bankDrop = Math.abs(s.right[1]) * (halfW + 0.35);
    result.push({
      x: s.position[0],
      y: s.position[1],
      z: s.position[2],
      halfW,
      minEdgeY: s.position[1] - bankDrop,
    });
  }
  return result;
}

function buildConveyorSpine(
  blueprint: TrackBlueprint,
  sampled: SampledTrackData,
): {
  readonly all: readonly SpineSample[];
  readonly mainBeltStart: number;
  readonly mainBeltEnd: number;
} {
  const convE = blueprint.conveyor.entryPoint;
  const convX = blueprint.conveyor.exitPoint;
  const firstPos = sampled.samples[0]?.position ?? convX;
  const lastPos = sampled.samples[sampled.samples.length - 1]?.position ?? convE;

  const result: SpineSample[] = [];
  const pushSpan = (
    from: readonly [number, number, number],
    to: readonly [number, number, number],
    steps: number,
    halfW: number,
  ): void => {
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      const y = from[1] + (to[1] - from[1]) * t;
      result.push({
        x: from[0] + (to[0] - from[0]) * t,
        y,
        z: from[2] + (to[2] - from[2]) * t,
        halfW,
        minEdgeY: y,
      });
    }
  };

  // Entry funnel + Main conveyor belt + Exit drop ramp
  pushSpan(lastPos, convE, 8, blueprint.conveyor.width * 0.5 + 1.25);
  const mainBeltStart = result.length;
  pushSpan(convE, convX, 28, blueprint.conveyor.width * 0.5 + 1.1);
  const mainBeltEnd = result.length;
  pushSpan(convX, firstPos, 8, Math.max(blueprint.conveyor.width, 2.8) * 0.5 + 1.25);

  return { all: result, mainBeltStart, mainBeltEnd };
}

function buildCameraSightlinePoints(
  corridors: readonly SightlineExclusionCorridor[],
): readonly SightlinePoint[] {
  const pts: SightlinePoint[] = [];
  for (const corridor of corridors) {
    for (const target of corridor.targets) {
      for (let k = 0; k <= 8; k += 1) {
        const t = k / 8;
        pts.push({
          x: corridor.origin[0] + (target[0] - corridor.origin[0]) * t,
          y: corridor.origin[1] + (target[1] - corridor.origin[1]) * t,
          z: corridor.origin[2] + (target[2] - corridor.origin[2]) * t,
        });
      }
    }
  }
  return pts;
}

function computeMacroAmbientY(
  wx: number,
  wz: number,
  centerX: number,
  centerZ: number,
  spanX: number,
  spanZ: number,
  baseFloorY: number,
  waterLevelY: number | null,
  outerFactor: number,
  circuitBiome: ResolvedCircuitBiome,
  seed: number,
): number {
  const { biome, landmarkPack } = circuitBiome;
  const nx = (wx - centerX) / Math.max(30, spanX * 0.5);
  const nz = (wz - centerZ) / Math.max(30, spanZ * 0.5);
  const phaseA = (seed * 0.37) % (Math.PI * 2);
  const phaseB = (seed * 0.71) % (Math.PI * 2);

  const wave1 = Math.sin(wx * 0.032 + phaseA) * Math.cos(wz * 0.029 + phaseB);
  const wave2 = Math.sin((wx + wz) * 0.055 + phaseB) * 0.5;
  const ridge = Math.abs(Math.sin(wx * 0.021 - wz * 0.024 + phaseA));

  let relief = 0;
  if (biome.id === 'coastal_tropical' || landmarkPack === 'harbor_grand_prix') {
    const bayMask = smoothstep(0.15, 0.95, nx * 0.65 + nz * 0.55);
    const hillMask = smoothstep(-0.05, -0.95, nx * 0.65 + nz * 0.55);
    const oceanDepth = waterLevelY !== null ? waterLevelY - 4.4 - baseFloorY : -biome.valleyDrop;
    const coastalHills = (0.45 + 0.55 * ridge + 0.2 * wave1) * biome.hillAmplitude * 1.15;
    relief = bayMask * oceanDepth + hillMask * coastalHills + (1 - bayMask) * wave1 * 2.2;
  } else if (biome.id === 'alpine_snow') {
    const rimDist = Math.max(0, Math.hypot(nx, nz) - 0.85);
    relief = (ridge * 0.85 + Math.max(0, wave1) * 0.45) * biome.hillAmplitude + rimDist * 8.5;
  } else if (biome.id === 'desert_canyon') {
    const dunes = wave1 * 0.55 + wave2 * 0.35;
    const mesaStep = Math.floor(Math.max(0, ridge + 0.2) * 3.0) / 3.0;
    relief = (dunes * 0.45 + mesaStep * 0.85) * biome.hillAmplitude;
  } else if (biome.id === 'urban_gp') {
    const terrace = Math.round((wave1 * 0.5 + 0.5) * 3) / 3;
    relief = terrace * biome.hillAmplitude - 1.2;
  } else if (biome.id === 'forest_rainforest') {
    const hills = (0.4 + 0.55 * wave1 + 0.3 * wave2 + 0.35 * ridge) * biome.hillAmplitude;
    const riverChannel = Math.exp(-Math.pow(nx * 0.7 - nz * 0.65 + 0.95, 2) * 3.8);
    const valleyFloor = waterLevelY !== null ? waterLevelY - 1.9 - baseFloorY : -biome.valleyDrop;
    relief = hills * (1 - riverChannel) + valleyFloor * riverChannel;
  } else {
    // historic_colosseum: terraced bowl embankment
    const rimDist = Math.max(0, Math.hypot(nx, nz) - 0.9);
    const terrace = Math.min(1.2, rimDist * 0.65);
    relief = terrace * biome.hillAmplitude + wave1 * 1.8;
  }

  return baseFloorY + relief * (0.25 + 0.75 * outerFactor);
}

/**
 * Generates a continuous 3D terrain grid sculpted beneath and around the circuit,
 * automatic overpass/conveyor support pillars via InstancedMesh, and optional water plane.
 */
export function buildTrackTerrain(
  sampled: SampledTrackData,
  blueprint: TrackBlueprint,
  circuitBiome: ResolvedCircuitBiome,
  options?: BuildTrackTerrainOptions,
): BuiltTrackTerrain {
  const { biome, landmarkPack } = circuitBiome;
  const group = new THREE.Group();
  group.name = `terrain-${blueprint.id}-${biome.id}`;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bounds = sampled.bounds;
  const centerX = (bounds.min[0] + bounds.max[0]) * 0.5;
  const centerZ = (bounds.min[2] + bounds.max[2]) * 0.5;
  const spanX = Math.max(40, bounds.max[0] - bounds.min[0]);
  const spanZ = Math.max(40, bounds.max[2] - bounds.min[2]);
  const halfX = spanX * 0.5 + TERRAIN_MARGIN;
  const halfZ = spanZ * 0.5 + TERRAIN_MARGIN;
  const minGridX = centerX - halfX;
  const maxGridX = centerX + halfX;
  const minGridZ = centerZ - halfZ;
  const maxGridZ = centerZ + halfZ;
  const stepX = (maxGridX - minGridX) / TERRAIN_SEGS_X;
  const stepZ = (maxGridZ - minGridZ) / TERRAIN_SEGS_Z;
  const cellDiagHalf = Math.hypot(stepX, stepZ) * 0.52;

  const hasWater = biome.hasWaterPlane || landmarkPack === 'harbor_grand_prix';
  const waterLevelY = hasWater ? bounds.min[1] - biome.waterLevelOffset : null;
  const baseFloorY = bounds.min[1] - 1.15;

  const trackSpine = buildSpineSamples(sampled);
  const { all: convSpine, mainBeltStart, mainBeltEnd } = buildConveyorSpine(blueprint, sampled);
  const sightlineCorridors =
    options?.sightlineCorridors ?? collectSightlineExclusionCorridors(blueprint, sampled);
  const camSightlinePts = buildCameraSightlinePoints(sightlineCorridors);

  const maxTrackInfR = 4.0 + TRACK_INFLUENCE_PAD + cellDiagHalf;
  const trackMinX = bounds.min[0] - maxTrackInfR;
  const trackMaxX = bounds.max[0] + maxTrackInfR;
  const trackMinZ = bounds.min[2] - maxTrackInfR;
  const trackMaxZ = bounds.max[2] + maxTrackInfR;

  const convHalfMax =
    Math.max(blueprint.conveyor.width, 2.8) * 0.5 + 1.25 + CONVEYOR_INFLUENCE_PAD + cellDiagHalf;
  let convMinX = Number.POSITIVE_INFINITY;
  let convMaxX = Number.NEGATIVE_INFINITY;
  let convMinZ = Number.POSITIVE_INFINITY;
  let convMaxZ = Number.NEGATIVE_INFINITY;
  for (const c of convSpine) {
    if (c.x < convMinX) convMinX = c.x;
    if (c.x > convMaxX) convMaxX = c.x;
    if (c.z < convMinZ) convMinZ = c.z;
    if (c.z > convMaxZ) convMaxZ = c.z;
  }
  convMinX -= convHalfMax;
  convMaxX += convHalfMax;
  convMinZ -= convHalfMax;
  convMaxZ += convHalfMax;

  const camCoverR = 3.8 + cellDiagHalf;
  let camMinX = Number.POSITIVE_INFINITY;
  let camMaxX = Number.NEGATIVE_INFINITY;
  let camMinZ = Number.POSITIVE_INFINITY;
  let camMaxZ = Number.NEGATIVE_INFINITY;
  for (const p of camSightlinePts) {
    if (p.x < camMinX) camMinX = p.x;
    if (p.x > camMaxX) camMaxX = p.x;
    if (p.z < camMinZ) camMinZ = p.z;
    if (p.z > camMaxZ) camMaxZ = p.z;
  }
  camMinX -= camCoverR;
  camMaxX += camCoverR;
  camMinZ -= camCoverR;
  camMaxZ += camCoverR;

  const cols = TERRAIN_SEGS_X + 1;
  const rows = TERRAIN_SEGS_Z + 1;
  const vertexCount = cols * rows;

  const heights = new Float32Array(vertexCount);
  const trackInfluences = new Float32Array(vertexCount);
  const positions = new Float32Array(vertexCount * 3);

  for (let gz = 0; gz < rows; gz += 1) {
    const wz = minGridZ + gz * stepZ;
    const inTrackZ = wz >= trackMinZ && wz <= trackMaxZ;
    const inConvZ = wz >= convMinZ && wz <= convMaxZ;
    const inCamZ = wz >= camMinZ && wz <= camMaxZ;
    for (let gx = 0; gx < cols; gx += 1) {
      const wx = minGridX + gx * stepX;
      const idx = gz * cols + gx;

      let minTrackDist = Number.POSITIVE_INFINITY;
      let lowestCoveringY = Number.POSITIVE_INFINITY;
      let weightedSum = 0;
      let weightTotal = 0;
      let maxTrackInfluence = 0;

      if (inTrackZ && wx >= trackMinX && wx <= trackMaxX) {
        for (let i = 0; i < trackSpine.length; i += 1) {
          const s = trackSpine[i]!;
          const dx = wx - s.x;
          const dz = wz - s.z;
          const d2 = dx * dx + dz * dz;
          const infR = s.halfW + TRACK_INFLUENCE_PAD;
          if (d2 > infR * infR) continue;

          const d = Math.sqrt(d2);
          if (d < minTrackDist) {
            minTrackDist = d;
          }
          const coverR = s.halfW + 3.2 + cellDiagHalf;
          if (d <= coverR && s.minEdgeY < lowestCoveringY) {
            lowestCoveringY = s.minEdgeY;
          }

          const localInf = 1 - smoothstep(s.halfW + 1.2, infR, d);
          if (localInf > maxTrackInfluence) {
            maxTrackInfluence = localInf;
          }

          // Favor lower decks near Figure-8 crossings so terrain follows the underpass
          const elevationBias = 1 / (1 + Math.max(0, s.y - bounds.min[1]) * 0.14);
          const w = (localInf + 0.02) * elevationBias;
          weightedSum += (s.minEdgeY - 0.85) * w;
          weightTotal += w;
        }
      }

      let lowestConvY = Number.POSITIVE_INFINITY;
      let convWeightedSum = 0;
      let convWeightTotal = 0;
      let maxConvInfluence = 0;

      if (inConvZ && wx >= convMinX && wx <= convMaxX) {
        for (let k = 0; k < convSpine.length; k += 1) {
          const c = convSpine[k]!;
          const dx = wx - c.x;
          const dz = wz - c.z;
          const d2 = dx * dx + dz * dz;
          const infR = c.halfW + CONVEYOR_INFLUENCE_PAD;
          if (d2 > infR * infR) continue;

          const d = Math.sqrt(d2);
          const coverR = c.halfW + 2.6 + cellDiagHalf;
          if (d <= coverR && c.y < lowestConvY) {
            lowestConvY = c.y;
          }
          const localInf = 1 - smoothstep(c.halfW + 0.8, infR, d);
          if (localInf > maxConvInfluence) {
            maxConvInfluence = localInf;
          }
          convWeightedSum += (c.y - 0.96) * (localInf + 0.02);
          convWeightTotal += localInf + 0.02;
        }
      }

      const outerDist = Math.max(0, minTrackDist - 4.0);
      const outerFactor = Number.isFinite(outerDist) ? smoothstep(0, 26, outerDist) : 1.0;

      const ambientY = computeMacroAmbientY(
        wx,
        wz,
        centerX,
        centerZ,
        spanX,
        spanZ,
        baseFloorY,
        waterLevelY,
        outerFactor,
        circuitBiome,
        blueprint.globalRound,
      );

      let targetY = ambientY;
      const combinedInfluence = Math.max(maxTrackInfluence, maxConvInfluence * 0.85);
      if (weightTotal > 0 || convWeightTotal > 0) {
        const trackTargetY = weightTotal > 0 ? weightedSum / weightTotal : ambientY;
        const convTargetY = convWeightTotal > 0 ? convWeightedSum / convWeightTotal : ambientY;
        const blendTarget =
          weightTotal > 0 && convWeightTotal > 0
            ? Math.min(trackTargetY, convTargetY)
            : weightTotal > 0
              ? trackTargetY
              : convTargetY;
        targetY = ambientY * (1 - combinedInfluence) + blendTarget * combinedInfluence;
      }

      if (lowestCoveringY < Number.POSITIVE_INFINITY) {
        targetY = Math.min(targetY, lowestCoveringY - 0.82);
      }
      if (lowestConvY < Number.POSITIVE_INFINITY) {
        targetY = Math.min(targetY, lowestConvY - 0.92);
      }
      if (inCamZ && wx >= camMinX && wx <= camMaxX) {
        const camCoverSq = camCoverR * camCoverR;
        for (let pIdx = 0; pIdx < camSightlinePts.length; pIdx += 1) {
          const cp = camSightlinePts[pIdx]!;
          const dx = wx - cp.x;
          const dz = wz - cp.z;
          if (dx * dx + dz * dz <= camCoverSq) {
            targetY = Math.min(targetY, cp.y - 1.25);
          }
        }
      }

      heights[idx] = targetY;
      trackInfluences[idx] = maxTrackInfluence;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = targetY;
      positions[idx * 3 + 2] = wz;
    }
  }

  const indices: number[] = [];
  for (let gz = 0; gz < TERRAIN_SEGS_Z; gz += 1) {
    for (let gx = 0; gx < TERRAIN_SEGS_X; gx += 1) {
      const a = gz * cols + gx;
      const b = a + 1;
      const c = (gz + 1) * cols + gx;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrainGeo.setIndex(indices);
  terrainGeo.computeVertexNormals();
  geometries.push(terrainGeo);

  // Vertex coloring by biome elevation, slope, water shoreline, and track shoulder
  const normals = terrainGeo.getAttribute('normal');
  const colors = new Float32Array(vertexCount * 3);
  const lowCol = new THREE.Color(biome.groundLowColor);
  const midCol = new THREE.Color(biome.groundMidColor);
  const highCol = new THREE.Color(biome.groundHighColor);
  const shoulderCol = new THREE.Color(biome.trackShoulderColor);
  const shoreCol = new THREE.Color(biome.id === 'coastal_tropical' ? '#E2CC97' : '#5A5243');
  const workCol = new THREE.Color();

  let minH = Number.POSITIVE_INFINITY;
  let maxH = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < vertexCount; i += 1) {
    const h = heights[i]!;
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
  }
  const hSpan = Math.max(1, maxH - minH);

  for (let i = 0; i < vertexCount; i += 1) {
    const h = heights[i]!;
    const normH = Math.max(0, Math.min(1, (h - minH) / hSpan));
    const ny = normals ? Math.max(0, Math.min(1, normals.getY(i))) : 1;
    const slope = 1 - ny;

    if (normH < 0.45) {
      workCol.copy(lowCol).lerp(midCol, normH / 0.45);
    } else {
      workCol.copy(midCol).lerp(highCol, (normH - 0.45) / 0.55);
    }

    if (slope > 0.22 && biome.id !== 'alpine_snow') {
      workCol.lerp(highCol, Math.min(0.65, (slope - 0.22) * 1.4));
    }

    if (waterLevelY !== null && h < waterLevelY + 1.9) {
      const shoreBlend = smoothstep(waterLevelY - 1.5, waterLevelY + 1.9, h);
      workCol.lerp(shoreCol, 0.72 * (1 - shoreBlend * 0.45));
      if (h < waterLevelY) {
        workCol.multiplyScalar(0.75);
      }
    }

    const shoulderInf = trackInfluences[i]!;
    if (shoulderInf > 0.45) {
      workCol.lerp(shoulderCol, smoothstep(0.45, 0.95, shoulderInf) * 0.78);
    }

    const microVar = ((i * 19 + blueprint.globalRound * 7) % 11 - 5) * 0.0055;
    colors[i * 3] = Math.max(0, Math.min(1, workCol.r + microVar));
    colors[i * 3 + 1] = Math.max(0, Math.min(1, workCol.g + microVar));
    colors[i * 3 + 2] = Math.max(0, Math.min(1, workCol.b + microVar));
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: biome.terrainRoughness,
    metalness: biome.terrainMetalness,
  });
  materials.push(terrainMat);

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.name = 'grounded-terrain-mesh';
  terrainMesh.castShadow = false;
  terrainMesh.receiveShadow = true;
  terrainMesh.frustumCulled = true;
  group.add(terrainMesh);

  const getHeightAt = (x: number, z: number): number => {
    const fx = Math.max(0, Math.min(TERRAIN_SEGS_X, (x - minGridX) / stepX));
    const fz = Math.max(0, Math.min(TERRAIN_SEGS_Z, (z - minGridZ) / stepZ));
    const ix = Math.min(TERRAIN_SEGS_X - 1, Math.floor(fx));
    const iz = Math.min(TERRAIN_SEGS_Z - 1, Math.floor(fz));
    const tx = fx - ix;
    const tz = fz - iz;

    const h00 = heights[iz * cols + ix]!;
    const h10 = heights[iz * cols + ix + 1]!;
    const h01 = heights[(iz + 1) * cols + ix]!;
    const h11 = heights[(iz + 1) * cols + ix + 1]!;

    const hx0 = h00 + (h10 - h00) * tx;
    const hx1 = h01 + (h11 - h01) * tx;
    return hx0 + (hx1 - hx0) * tz;
  };

  // Water plane for coastal/harbor/rainforest valley biomes
  let waterMesh: THREE.Mesh | null = null;
  if (hasWater && waterLevelY !== null) {
    const waterGeo = new THREE.PlaneGeometry(halfX * 2, halfZ * 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: biome.waterColor,
      roughness: 0.16,
      metalness: 0.35,
      transparent: true,
      opacity: 0.86,
    });
    geometries.push(waterGeo);
    materials.push(waterMat);
    waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.name = 'terrain-water-plane';
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.set(centerX, waterLevelY, centerZ);
    waterMesh.castShadow = false;
    waterMesh.receiveShadow = true;
    waterMesh.frustumCulled = true;
    group.add(waterMesh);
  }

  // Automatic support pillars beneath elevated spans & Figure-8 overpasses
  const pillars: PillarSpec[] = [];
  const isPillarClearOfLowerTrack = (px: number, pz: number, deckY: number): boolean => {
    for (let i = 0; i < trackSpine.length; i += 1) {
      const other = trackSpine[i]!;
      if (other.y >= deckY - 0.9) continue;
      const dist = Math.hypot(px - other.x, pz - other.z);
      if (dist < other.halfW + 0.8) {
        return false;
      }
    }
    return true;
  };

  const isPillarClearOfConveyor = (px: number, pz: number): boolean => {
    for (let k = 0; k < convSpine.length; k += 1) {
      const c = convSpine[k]!;
      if (Math.hypot(px - c.x, pz - c.z) < c.halfW + 0.65) {
        return false;
      }
    }
    return true;
  };

  let lastPillarArc = -10;
  for (let i = 3; i < sampled.samples.length - 3; i += 1) {
    const s = sampled.samples[i]!;
    if (s.arcLength - lastPillarArc < 5.4) continue;

    const centerGroundY = getHeightAt(s.position[0], s.position[2]);
    if (s.position[1] - 0.35 - centerGroundY <= 1.85) continue;

    let placedForSlice = false;
    const latOffset = s.width * 0.44;
    for (const sign of [1, -1] as const) {
      const px = s.position[0] + s.right[0] * sign * latOffset;
      const pz = s.position[2] + s.right[2] * sign * latOffset;
      if (
        isPillarClearOfLowerTrack(px, pz, s.position[1]) &&
        isPillarClearOfConveyor(px, pz)
      ) {
        const gY = getHeightAt(px, pz);
        const topY = s.position[1] + s.right[1] * sign * latOffset - 0.28;
        const bottomY = gY - 1.2;
        if (
          topY - bottomY > 1.2 &&
          !isPointInsideSightlineCorridor(
            px,
            pz,
            bottomY,
            topY - bottomY,
            0.45,
            sightlineCorridors,
          )
        ) {
          pillars.push({ x: px, z: pz, bottomY, topY });
          placedForSlice = true;
        }
      }
    }
    if (placedForSlice) {
      lastPillarArc = s.arcLength;
    }
  }

  // Also support elevated conveyor spans where clear of the track
  for (let k = mainBeltStart + 2; k < mainBeltEnd - 2; k += 4) {
    const c = convSpine[k]!;
    const gY = getHeightAt(c.x, c.z);
    if (c.y - 0.3 - gY <= 2.0) continue;
    const convDx = blueprint.conveyor.exitPoint[0] - blueprint.conveyor.entryPoint[0];
    const convDz = blueprint.conveyor.exitPoint[2] - blueprint.conveyor.entryPoint[2];
    const convLen = Math.max(1e-4, Math.hypot(convDx, convDz));
    const rightX = convDz / convLen;
    const rightZ = -convDx / convLen;
    const lat = blueprint.conveyor.width * 0.52;
    for (const sign of [1, -1] as const) {
      const px = c.x + rightX * sign * lat;
      const pz = c.z + rightZ * sign * lat;
      if (isPillarClearOfLowerTrack(px, pz, c.y + 4.0)) {
        const pgY = getHeightAt(px, pz);
        const topY = c.y - 0.2;
        const bottomY = pgY - 1.2;
        if (
          topY - bottomY > 1.2 &&
          !isPointInsideSightlineCorridor(
            px,
            pz,
            bottomY,
            topY - bottomY,
            0.45,
            sightlineCorridors,
          )
        ) {
          pillars.push({ x: px, z: pz, bottomY, topY });
        }
      }
    }
  }

  let pillarMesh: THREE.InstancedMesh | null = null;
  if (pillars.length > 0) {
    const pillarGeo = new THREE.CylinderGeometry(0.32, 0.42, 1, 8);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: biome.pillarColor,
      roughness: 0.72,
      metalness: 0.25,
    });
    geometries.push(pillarGeo);
    materials.push(pillarMat);

    pillarMesh = new THREE.InstancedMesh(pillarGeo, pillarMat, pillars.length);
    pillarMesh.name = 'terrain-bridge-pillars';
    pillarMesh.castShadow = false;
    pillarMesh.receiveShadow = true;

    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();

    for (let i = 0; i < pillars.length; i += 1) {
      const spec = pillars[i]!;
      const h = spec.topY - spec.bottomY;
      p.set(spec.x, spec.bottomY + h * 0.5, spec.z);
      sc.set(1, h, 1);
      m.compose(p, q, sc);
      pillarMesh.setMatrixAt(i, m);
    }
    pillarMesh.instanceMatrix.needsUpdate = true;
    pillarMesh.computeBoundingSphere();
    group.add(pillarMesh);
  }

  let disposed = false;

  return {
    group,
    terrainMesh,
    waterMesh,
    pillarMesh,
    pillarCount: pillars.length,
    waterLevelY,
    getHeightAt,
    update(elapsedSec: number) {
      if (disposed || !waterMesh || waterLevelY === null) return;
      waterMesh.position.y = waterLevelY + Math.sin(elapsedSec * 1.4) * 0.08;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pillarMesh?.dispose();
      for (const geo of geometries) {
        geo.dispose();
      }
      for (const mat of materials) {
        mat.dispose();
      }
      group.clear();
    },
  };
}
