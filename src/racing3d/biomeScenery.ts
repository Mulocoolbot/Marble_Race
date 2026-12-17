import * as THREE from 'three';
import type { ResolvedCircuitBiome } from './biomeCatalog';
import {
  closestPointOnSegmentXZ,
  isPointInsideSightlineCorridor,
  type CameraSightlineSegment,
  type SightlineExclusionCorridor,
} from './cameraSightlines';
import type { StadiumThemeConfig } from './stadiumThemes';
import type { TrackBlueprint, TrackBounds } from './trackTypes';

export interface BiomeSceneryInput {
  readonly theme: StadiumThemeConfig;
  readonly blueprint: TrackBlueprint;
  readonly circuitBiome: ResolvedCircuitBiome;
  readonly bounds: TrackBounds;
  readonly centerX: number;
  readonly centerZ: number;
  readonly backdropHalfX: number;
  readonly backdropHalfZ: number;
  readonly outerX: number;
  readonly outerZ: number;
  readonly startY: number;
  readonly floorY: number;
  readonly waterLevelY: number | null;
  readonly sightlines: readonly CameraSightlineSegment[];
  readonly corridors?: readonly SightlineExclusionCorridor[];
  readonly sceneryDensityScale?: number;
  readonly groundYAt: (x: number, z: number) => number;
  readonly isClearSpot: (x: number, z: number, radius: number, propHeight: number) => boolean;
  readonly regGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  readonly regMat: <T extends THREE.Material>(m: T) => T;
  readonly regInstanced: <T extends THREE.InstancedMesh>(im: T) => T;
}

export interface BuiltBiomeScenery {
  readonly sceneryGroup: THREE.Group;
  readonly landmarksGroup: THREE.Group;
  setDensityScale(scale: number): void;
  update(elapsedSec: number): void;
}

interface BirdFlight {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly rx: number;
  readonly rz: number;
  readonly speed: number;
  readonly phase: number;
  readonly flapSpeed: number;
  readonly scale: number;
}

interface BoatBob {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly phase: number;
  readonly scale: number;
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function collectScatterSpots(
  count: number,
  minRadiusPad: number,
  maxRadiusPad: number,
  clearanceR: number,
  propHeight: number,
  input: BiomeSceneryInput,
  rng: () => number,
  predicate?: (x: number, z: number, gy: number) => boolean,
  allowInfield = true,
): Array<{ readonly x: number; readonly y: number; readonly z: number }> {
  const spots: Array<{ readonly x: number; readonly y: number; readonly z: number }> = [];
  const baseRx = input.backdropHalfX;
  const baseRz = input.backdropHalfZ;
  const maxAttempts = count * 18;

  for (let attempt = 0; attempt < maxAttempts && spots.length < count; attempt += 1) {
    const useInfield = allowInfield && attempt % 4 === 0;
    let x: number;
    let z: number;
    if (useInfield) {
      x = input.centerX + (rng() * 2 - 1) * (baseRx - 2);
      z = input.centerZ + (rng() * 2 - 1) * (baseRz - 2);
    } else {
      const angle = rng() * Math.PI * 2;
      const radialPad = minRadiusPad + rng() * (maxRadiusPad - minRadiusPad);
      x = input.centerX + Math.cos(angle) * (baseRx + radialPad);
      z = input.centerZ + Math.sin(angle) * (baseRz + radialPad);
    }

    if (!input.isClearSpot(x, z, clearanceR, propHeight)) continue;
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < clearanceR * 1.45)) continue;

    const gy = input.groundYAt(x, z);
    if (predicate && !predicate(x, z, gy)) continue;

    spots.push({ x, y: gy, z });
  }

  return spots;
}

export function buildBiomeSceneryAndLandmarks(input: BiomeSceneryInput): BuiltBiomeScenery {
  const {
    theme,
    blueprint,
    circuitBiome,
    centerX,
    centerZ,
    backdropHalfX,
    backdropHalfZ,
    outerX,
    outerZ,
    startY,
    floorY,
    waterLevelY,
    groundYAt,
    regGeo,
    regMat,
    regInstanced,
  } = input;
  const { biome, landmarkPack } = circuitBiome;
  const rng = createMulberry32(blueprint.globalRound * 7919 + 1337);
  const densityScale = Math.max(0.25, Math.min(1.0, input.sceneryDensityScale ?? 1.0));
  const scaleCount = (base: number): number => Math.max(2, Math.round(base * densityScale));
  const scalableMeshes: Array<{ readonly mesh: THREE.InstancedMesh; readonly maxCount: number }> =
    [];
  const regScalableInstanced = <T extends THREE.InstancedMesh>(im: T): T => {
    regInstanced(im);
    scalableMeshes.push({ mesh: im, maxCount: im.count });
    return im;
  };

  const sceneryGroup = new THREE.Group();
  sceneryGroup.name = `biome-scenery-${biome.id}`;

  const landmarksGroup = new THREE.Group();
  landmarksGroup.name = 'regional-landmarks';

  const onDryLand = (_x: number, _z: number, gy: number): boolean =>
    waterLevelY === null || gy >= waterLevelY + 0.55;

  const dummyMatrix = new THREE.Matrix4();
  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyEuler = new THREE.Euler();
  const dummyScale = new THREE.Vector3(1, 1, 1);
  const colorHelper = new THREE.Color();

  // =========================================================================
  // 1. INSTANCED BIOME PROPS (60FPS INSTANCED MESHES)
  // =========================================================================
  const birds: BirdFlight[] = [];
  let birdsMesh: THREE.InstancedMesh | null = null;
  const boats: BoatBob[] = [];
  let boatsMesh: THREE.InstancedMesh | null = null;

  if (biome.id === 'urban_gp') {
    const bldgSpots = collectScatterSpots(scaleCount(72), 16, 76, 4.6, 33, input, rng, onDryLand, false);
    if (bldgSpots.length > 0) {
      const bldgGeo = regGeo(new THREE.BoxGeometry(1, 1, 1));
      const bldgMat = regMat(
        new THREE.MeshStandardMaterial({
          color: '#FFFFFF',
          roughness: 0.42,
          metalness: 0.45,
        }),
      );
      const bldgMesh = regScalableInstanced(
        new THREE.InstancedMesh(bldgGeo, bldgMat, bldgSpots.length),
      );
      bldgMesh.name = 'biome-city-buildings';
      const cityPalette = ['#1E293B', '#334155', '#475569', '#0F172A', '#27303F'] as const;
      for (let i = 0; i < bldgSpots.length; i += 1) {
        const s = bldgSpots[i]!;
        const w = 3.2 + rng() * 4.4;
        const d = 3.2 + rng() * 4.4;
        const h = 9 + rng() * 24;
        dummyPos.set(s.x, s.y + h * 0.5 - 0.5, s.z);
        dummyEuler.set(0, rng() * Math.PI * 0.5, 0);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(w, h, d);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        bldgMesh.setMatrixAt(i, dummyMatrix);
        colorHelper.set(cityPalette[i % cityPalette.length]!);
        bldgMesh.setColorAt(i, colorHelper);
      }
      if (bldgMesh.instanceColor) bldgMesh.instanceColor.needsUpdate = true;
      bldgMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(bldgMesh);
    }

    const lampSpots = collectScatterSpots(scaleCount(36), 3, 28, 1.5, 5.0, input, rng, onDryLand);
    if (lampSpots.length > 0) {
      const lampGeo = regGeo(new THREE.CylinderGeometry(0.12, 0.18, 4.4, 6));
      const lampMat = regMat(
        new THREE.MeshStandardMaterial({
          color: '#E2E8F0',
          emissive: '#FDE68A',
          emissiveIntensity: 0.35,
          roughness: 0.35,
        }),
      );
      const lampMesh = regScalableInstanced(
        new THREE.InstancedMesh(lampGeo, lampMat, lampSpots.length),
      );
      lampMesh.name = 'biome-street-lamps';
      for (let i = 0; i < lampSpots.length; i += 1) {
        const s = lampSpots[i]!;
        dummyPos.set(s.x, s.y + 2.1, s.z);
        dummyQuat.identity();
        dummyScale.set(1, 1, 1);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        lampMesh.setMatrixAt(i, dummyMatrix);
      }
      lampMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(lampMesh);
    }
  } else if (biome.id === 'forest_rainforest') {
    const treeSpots = collectScatterSpots(scaleCount(130), 3, 76, 2.4, 9.8, input, rng, onDryLand);
    if (treeSpots.length > 0) {
      const trunkGeo = regGeo(new THREE.CylinderGeometry(0.24, 0.38, 1, 6));
      const trunkMat = regMat(new THREE.MeshStandardMaterial({ color: '#5C3D28', roughness: 0.9 }));
      const canopyGeo = regGeo(new THREE.DodecahedronGeometry(1.45, 0));
      const canopyMat = regMat(new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.82 }));
      const trunkMesh = regScalableInstanced(
        new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length),
      );
      const canopyMesh = regScalableInstanced(
        new THREE.InstancedMesh(canopyGeo, canopyMat, treeSpots.length),
      );
      trunkMesh.name = 'biome-tree-trunks';
      canopyMesh.name = 'biome-tree-canopies';
      const leafPalette = ['#15803D', '#166534', '#22C55E', '#3F6212', '#14532D'] as const;

      for (let i = 0; i < treeSpots.length; i += 1) {
        const s = treeSpots[i]!;
        const sc = 0.85 + rng() * 1.15;
        const trunkH = 3.2 * sc;
        dummyPos.set(s.x, s.y + trunkH * 0.5 - 0.3, s.z);
        dummyQuat.identity();
        dummyScale.set(sc, trunkH, sc);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        trunkMesh.setMatrixAt(i, dummyMatrix);

        dummyPos.set(s.x, s.y + trunkH + 0.55 * sc, s.z);
        dummyEuler.set(rng() * 0.2, rng() * Math.PI * 2, rng() * 0.2);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(sc * 1.15, sc * 1.35, sc * 1.15);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        canopyMesh.setMatrixAt(i, dummyMatrix);

        colorHelper.set(leafPalette[i % leafPalette.length]!);
        canopyMesh.setColorAt(i, colorHelper);
      }
      if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
      trunkMesh.instanceMatrix.needsUpdate = true;
      canopyMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(trunkMesh, canopyMesh);
    }

    const rockSpots = collectScatterSpots(scaleCount(48), 4, 68, 1.8, 2.2, input, rng, onDryLand);
    if (rockSpots.length > 0) {
      const rockGeo = regGeo(new THREE.DodecahedronGeometry(1.1, 0));
      const rockMat = regMat(new THREE.MeshStandardMaterial({ color: '#4B5548', roughness: 0.92 }));
      const rockMesh = regScalableInstanced(
        new THREE.InstancedMesh(rockGeo, rockMat, rockSpots.length),
      );
      rockMesh.name = 'biome-moss-rocks';
      for (let i = 0; i < rockSpots.length; i += 1) {
        const s = rockSpots[i]!;
        const sc = 0.7 + rng() * 1.25;
        dummyPos.set(s.x, s.y + 0.25 * sc, s.z);
        dummyEuler.set(rng() * 2, rng() * 2, rng() * 2);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(sc * 1.3, sc * 0.85, sc);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        rockMesh.setMatrixAt(i, dummyMatrix);
      }
      rockMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(rockMesh);
    }

    const wildlifeSpots = collectScatterSpots(scaleCount(10), 6, 46, 2.2, 1.4, input, rng, onDryLand);
    if (wildlifeSpots.length > 0) {
      const animalGeo = regGeo(new THREE.BoxGeometry(0.9, 0.75, 1.45));
      const animalMat = regMat(new THREE.MeshStandardMaterial({ color: '#92400E', roughness: 0.85 }));
      const animalMesh = regScalableInstanced(
        new THREE.InstancedMesh(animalGeo, animalMat, wildlifeSpots.length),
      );
      animalMesh.name = 'biome-wildlife-silhouettes';
      for (let i = 0; i < wildlifeSpots.length; i += 1) {
        const s = wildlifeSpots[i]!;
        dummyPos.set(s.x, s.y + 0.42, s.z);
        dummyEuler.set(0, rng() * Math.PI * 2, 0);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(1, 1, 1);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        animalMesh.setMatrixAt(i, dummyMatrix);
      }
      animalMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(animalMesh);
    }
  } else if (biome.id === 'desert_canyon') {
    const boulderSpots = collectScatterSpots(scaleCount(56), 4, 74, 2.6, 3.8, input, rng);
    if (boulderSpots.length > 0) {
      const rockGeo = regGeo(new THREE.DodecahedronGeometry(1.4, 0));
      const rockMat = regMat(new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.9 }));
      const rockMesh = regScalableInstanced(
        new THREE.InstancedMesh(rockGeo, rockMat, boulderSpots.length),
      );
      rockMesh.name = 'biome-canyon-rocks';
      const rockCols = ['#B45309', '#9A3412', '#C2410C', '#D97706'] as const;
      for (let i = 0; i < boulderSpots.length; i += 1) {
        const s = boulderSpots[i]!;
        const sc = 0.9 + rng() * 1.9;
        dummyPos.set(s.x, s.y + sc * 0.4, s.z);
        dummyEuler.set(rng(), rng() * 3, rng());
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(sc * 1.4, sc * 0.95, sc * 1.2);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        rockMesh.setMatrixAt(i, dummyMatrix);
        colorHelper.set(rockCols[i % rockCols.length]!);
        rockMesh.setColorAt(i, colorHelper);
      }
      if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
      rockMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(rockMesh);
    }

    const floraSpots = collectScatterSpots(scaleCount(54), 4, 68, 1.9, 6.2, input, rng);
    if (floraSpots.length > 0) {
      const cactusGeo = regGeo(new THREE.CylinderGeometry(0.28, 0.34, 3.4, 7));
      const cactusMat = regMat(new THREE.MeshStandardMaterial({ color: '#4D7C0F', roughness: 0.85 }));
      const cactusMesh = regScalableInstanced(
        new THREE.InstancedMesh(cactusGeo, cactusMat, floraSpots.length),
      );
      cactusMesh.name = 'biome-desert-flora';
      for (let i = 0; i < floraSpots.length; i += 1) {
        const s = floraSpots[i]!;
        const sc = 0.75 + rng() * 1.15;
        dummyPos.set(s.x, s.y + 1.5 * sc, s.z);
        dummyQuat.identity();
        dummyScale.set(sc, sc, sc);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        cactusMesh.setMatrixAt(i, dummyMatrix);
      }
      cactusMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(cactusMesh);
    }

    const tentSpots = collectScatterSpots(scaleCount(14), 6, 44, 3.0, 3.4, input, rng);
    if (tentSpots.length > 0) {
      const tentGeo = regGeo(new THREE.ConeGeometry(2.3, 2.8, 4));
      const tentMat = regMat(new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.78 }));
      const tentMesh = regScalableInstanced(
        new THREE.InstancedMesh(tentGeo, tentMat, tentSpots.length),
      );
      tentMesh.name = 'biome-desert-tents';
      const tentCols = ['#F59E0B', '#DC2626', '#F8FAFC', '#0EA5E9'] as const;
      for (let i = 0; i < tentSpots.length; i += 1) {
        const s = tentSpots[i]!;
        dummyPos.set(s.x, s.y + 1.25, s.z);
        dummyEuler.set(0, Math.PI * 0.25 + rng(), 0);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(1, 1, 1);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        tentMesh.setMatrixAt(i, dummyMatrix);
        colorHelper.set(tentCols[i % tentCols.length]!);
        tentMesh.setColorAt(i, colorHelper);
      }
      if (tentMesh.instanceColor) tentMesh.instanceColor.needsUpdate = true;
      tentMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(tentMesh);
    }
  } else if (biome.id === 'coastal_tropical') {
    const palmSpots = collectScatterSpots(scaleCount(82), 4, 72, 2.2, 9.2, input, rng, onDryLand);
    if (palmSpots.length > 0) {
      const trunkGeo = regGeo(new THREE.CylinderGeometry(0.18, 0.34, 1, 6));
      const trunkMat = regMat(new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.88 }));
      const frondGeo = regGeo(new THREE.ConeGeometry(2.4, 1.4, 7));
      const frondMat = regMat(new THREE.MeshStandardMaterial({ color: '#16A34A', roughness: 0.75 }));
      const trunkMesh = regScalableInstanced(
        new THREE.InstancedMesh(trunkGeo, trunkMat, palmSpots.length),
      );
      const frondMesh = regScalableInstanced(
        new THREE.InstancedMesh(frondGeo, frondMat, palmSpots.length),
      );
      trunkMesh.name = 'biome-palm-trunks';
      frondMesh.name = 'biome-palm-fronds';
      for (let i = 0; i < palmSpots.length; i += 1) {
        const s = palmSpots[i]!;
        const h = 4.6 + rng() * 3.4;
        const tiltX = (rng() - 0.5) * 0.22;
        const tiltZ = (rng() - 0.5) * 0.22;
        dummyEuler.set(tiltX, rng() * Math.PI * 2, tiltZ);
        dummyQuat.setFromEuler(dummyEuler);
        dummyPos.set(s.x, s.y + h * 0.5 - 0.3, s.z);
        dummyScale.set(1, h, 1);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        trunkMesh.setMatrixAt(i, dummyMatrix);

        dummyPos.set(s.x + tiltZ * 1.4, s.y + h + 0.1, s.z - tiltX * 1.4);
        dummyScale.set(1.1, 1.0, 1.1);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        frondMesh.setMatrixAt(i, dummyMatrix);
      }
      trunkMesh.instanceMatrix.needsUpdate = true;
      frondMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(trunkMesh, frondMesh);
    }
  } else if (biome.id === 'alpine_snow') {
    const pineSpots = collectScatterSpots(scaleCount(125), 4, 76, 2.2, 9.2, input, rng);
    if (pineSpots.length > 0) {
      const trunkGeo = regGeo(new THREE.CylinderGeometry(0.18, 0.3, 2.2, 6));
      const trunkMat = regMat(new THREE.MeshStandardMaterial({ color: '#451A03', roughness: 0.9 }));
      const coneGeo = regGeo(new THREE.ConeGeometry(1.75, 5.4, 7));
      const coneMat = regMat(new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.8 }));
      const trunkMesh = regScalableInstanced(
        new THREE.InstancedMesh(trunkGeo, trunkMat, pineSpots.length),
      );
      const coneMesh = regScalableInstanced(
        new THREE.InstancedMesh(coneGeo, coneMat, pineSpots.length),
      );
      trunkMesh.name = 'biome-alpine-trunks';
      coneMesh.name = 'biome-snow-pines';
      const pineCols = ['#14532D', '#166534', '#1E3A2F', '#D9E4EC'] as const;
      for (let i = 0; i < pineSpots.length; i += 1) {
        const s = pineSpots[i]!;
        const sc = 0.85 + rng() * 1.15;
        dummyPos.set(s.x, s.y + 0.9 * sc, s.z);
        dummyQuat.identity();
        dummyScale.set(sc, sc, sc);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        trunkMesh.setMatrixAt(i, dummyMatrix);

        dummyPos.set(s.x, s.y + 3.6 * sc, s.z);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        coneMesh.setMatrixAt(i, dummyMatrix);
        colorHelper.set(pineCols[i % pineCols.length]!);
        coneMesh.setColorAt(i, colorHelper);
      }
      if (coneMesh.instanceColor) coneMesh.instanceColor.needsUpdate = true;
      trunkMesh.instanceMatrix.needsUpdate = true;
      coneMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(trunkMesh, coneMesh);
    }

    const boulderSpots = collectScatterSpots(scaleCount(44), 4, 70, 2.2, 3.0, input, rng);
    if (boulderSpots.length > 0) {
      const rockGeo = regGeo(new THREE.DodecahedronGeometry(1.3, 0));
      const rockMat = regMat(new THREE.MeshStandardMaterial({ color: '#64748B', roughness: 0.88 }));
      const rockMesh = regScalableInstanced(
        new THREE.InstancedMesh(rockGeo, rockMat, boulderSpots.length),
      );
      rockMesh.name = 'biome-alpine-boulders';
      for (let i = 0; i < boulderSpots.length; i += 1) {
        const s = boulderSpots[i]!;
        const sc = 0.8 + rng() * 1.5;
        dummyPos.set(s.x, s.y + sc * 0.35, s.z);
        dummyEuler.set(rng(), rng(), rng());
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(sc * 1.2, sc * 0.9, sc);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        rockMesh.setMatrixAt(i, dummyMatrix);
      }
      rockMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(rockMesh);
    }

    const chaletSpots = collectScatterSpots(scaleCount(12), 8, 48, 3.2, 3.4, input, rng);
    if (chaletSpots.length > 0) {
      const chaletGeo = regGeo(new THREE.BoxGeometry(3.6, 2.4, 2.8));
      const chaletMat = regMat(new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.82 }));
      const chaletMesh = regScalableInstanced(
        new THREE.InstancedMesh(chaletGeo, chaletMat, chaletSpots.length),
      );
      chaletMesh.name = 'biome-alpine-chalets';
      for (let i = 0; i < chaletSpots.length; i += 1) {
        const s = chaletSpots[i]!;
        dummyPos.set(s.x, s.y + 1.0, s.z);
        dummyEuler.set(0, rng() * Math.PI * 2, 0);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(1, 1, 1);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        chaletMesh.setMatrixAt(i, dummyMatrix);
      }
      chaletMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(chaletMesh);
    }
  } else {
    // historic_colosseum
    const cypressSpots = collectScatterSpots(scaleCount(68), 4, 72, 2.0, 8.6, input, rng);
    if (cypressSpots.length > 0) {
      const cypressGeo = regGeo(new THREE.ConeGeometry(1.05, 6.2, 8));
      const cypressMat = regMat(new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.82 }));
      const cypressMesh = regScalableInstanced(
        new THREE.InstancedMesh(cypressGeo, cypressMat, cypressSpots.length),
      );
      cypressMesh.name = 'biome-cypress-trees';
      for (let i = 0; i < cypressSpots.length; i += 1) {
        const s = cypressSpots[i]!;
        const sc = 0.85 + rng() * 0.7;
        dummyPos.set(s.x, s.y + 2.8 * sc, s.z);
        dummyQuat.identity();
        dummyScale.set(sc, sc, sc);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        cypressMesh.setMatrixAt(i, dummyMatrix);
      }
      cypressMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(cypressMesh);
    }

    const archSpots = collectScatterSpots(scaleCount(28), 12, 58, 3.4, 6.0, input, rng, undefined, false);
    if (archSpots.length > 0) {
      const archGeo = regGeo(new THREE.BoxGeometry(3.4, 5.2, 1.4));
      const archMat = regMat(new THREE.MeshStandardMaterial({ color: '#D6D3D1', roughness: 0.75 }));
      const archMesh = regScalableInstanced(
        new THREE.InstancedMesh(archGeo, archMat, archSpots.length),
      );
      archMesh.name = 'biome-colosseum-arches';
      for (let i = 0; i < archSpots.length; i += 1) {
        const s = archSpots[i]!;
        dummyPos.set(s.x, s.y + 2.3, s.z);
        dummyEuler.set(0, Math.atan2(centerX - s.x, centerZ - s.z), 0);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(1, 1, 1);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        archMesh.setMatrixAt(i, dummyMatrix);
      }
      archMesh.instanceMatrix.needsUpdate = true;
      sceneryGroup.add(archMesh);
    }
  }

  // Water sailboats for coastal_tropical & harbor_grand_prix
  if (waterLevelY !== null && (biome.id === 'coastal_tropical' || landmarkPack === 'harbor_grand_prix')) {
    const boatSpots = collectScatterSpots(
      scaleCount(12),
      10,
      74,
      3.5,
      4.2,
      input,
      rng,
      (_x, _z, gy) => gy < waterLevelY - 0.35,
    );
    if (boatSpots.length > 0) {
      const boatGeo = regGeo(new THREE.ConeGeometry(1.25, 3.6, 4));
      const boatMat = regMat(
        new THREE.MeshStandardMaterial({
          color: '#F8FAFC',
          roughness: 0.35,
          metalness: 0.1,
        }),
      );
      boatsMesh = regScalableInstanced(new THREE.InstancedMesh(boatGeo, boatMat, boatSpots.length));
      boatsMesh.name = 'biome-sailboats';
      for (let i = 0; i < boatSpots.length; i += 1) {
        const b = boatSpots[i]!;
        boats.push({
          x: b.x,
          z: b.z,
          yaw: rng() * Math.PI * 2,
          phase: rng() * Math.PI * 2,
          scale: 0.85 + rng() * 0.55,
        });
      }
      sceneryGroup.add(boatsMesh);
    }
  }

  // Circling aerial birds (forest, desert, coastal, historic)
  if (biome.id !== 'urban_gp') {
    const birdCount = scaleCount(
      biome.id === 'forest_rainforest' ? 20 : biome.id === 'coastal_tropical' ? 18 : 14,
    );
    const birdGeo = regGeo(new THREE.ConeGeometry(0.28, 0.9, 3));
    const birdColor =
      biome.id === 'coastal_tropical'
        ? '#F8FAFC'
        : biome.id === 'desert_canyon'
          ? '#451A03'
          : '#1E293B';
    const birdMat = regMat(new THREE.MeshStandardMaterial({ color: birdColor, roughness: 0.6 }));
    birdsMesh = regScalableInstanced(new THREE.InstancedMesh(birdGeo, birdMat, birdCount));
    birdsMesh.name = 'biome-birds';
    const baseSkyY = Math.max(startY + 14, input.bounds.max[1] + 10);
    for (let i = 0; i < birdCount; i += 1) {
      birds.push({
        cx: centerX + (rng() - 0.5) * backdropHalfX * 0.8,
        cy: baseSkyY + rng() * 14,
        cz: centerZ + (rng() - 0.5) * backdropHalfZ * 0.8,
        rx: 14 + rng() * 26,
        rz: 12 + rng() * 24,
        speed: 0.25 + rng() * 0.22,
        phase: rng() * Math.PI * 2,
        flapSpeed: 6 + rng() * 4,
        scale: 0.8 + rng() * 0.5,
      });
    }
    sceneryGroup.add(birdsMesh);
  }

  // =========================================================================
  // 2. OUTER SKYLINE ICONIC COUNTRY LANDMARKS (CLEARANCE & SIGHTLINE-SAFE RING)
  // =========================================================================
  const shiftClearOfSightlines = (rawX: number, rawZ: number, radius: number, height: number): readonly [number, number] => {
    let px = rawX;
    let pz = rawZ;
    for (let step = 0; step < 6; step += 1) {
      const blocked = input.corridors
        ? isPointInsideSightlineCorridor(px, pz, groundYAt(px, pz), height, radius, input.corridors)
        : input.sightlines.some((seg) => {
            const c = closestPointOnSegmentXZ(px, pz, seg.from, seg.to);
            return c.distXZ < radius + 3.4 && groundYAt(px, pz) + height >= c.y - 1.4;
          });
      if (!blocked) break;
      const dx = px - centerX;
      const dz = pz - centerZ;
      const len = Math.max(1, Math.hypot(dx, dz));
      px += (dx / len) * 12;
      pz += (dz / len) * 12;
    }
    return [px, pz];
  };

  const perimeterSpots: readonly (readonly [number, number])[] = (
    [
      [centerX - outerX, centerZ - backdropHalfZ * 0.55],
      [centerX + outerX, centerZ - backdropHalfZ * 0.55],
      [centerX - outerX, centerZ + backdropHalfZ * 0.55],
      [centerX + outerX, centerZ + backdropHalfZ * 0.55],
      [centerX - backdropHalfX * 0.65, centerZ + outerZ],
      [centerX + backdropHalfX * 0.65, centerZ + outerZ],
    ] as const
  ).map(([sx, sz]) => shiftClearOfSightlines(sx, sz, 11.5, 28));

  const darkMetalMat = regMat(
    new THREE.MeshStandardMaterial({ color: '#18181B', roughness: 0.42, metalness: 0.55 }),
  );
  const whiteMat = regMat(new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.45 }));

  let blimpGroup: THREE.Group | null = null;
  let windmillBlades: THREE.Group | null = null;
  const searchlightBeams: THREE.Mesh[] = [];

  if (landmarkPack === 'skyline_tower' || landmarkPack === 'harbor_grand_prix') {
    const towerMat = regMat(
      new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.35, metalness: 0.65 }),
    );
    const neonMat = regMat(
      new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#0284C7',
        emissiveIntensity: 0.85,
      }),
    );
    const [tx, tz] = perimeterSpots[0]!;
    const ty = groundYAt(tx, tz);
    const spireShaft = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(1.1, 2.8, 28, 10)), towerMat);
    spireShaft.position.set(tx, ty + 14, tz);
    const spireDeck = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(4.4, 3.8, 2.6, 12)), neonMat);
    spireDeck.position.set(tx, ty + 22, tz);
    const spirePin = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.18, 0.5, 11, 8)), whiteMat);
    spirePin.position.set(tx, ty + 32, tz);
    landmarksGroup.add(spireShaft, spireDeck, spirePin);

    const towerInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.BoxGeometry(6.2, 1, 6.2)), towerMat, 3),
    );
    towerInst.name = 'landmark-skyline-towers';
    const bandInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.BoxGeometry(6.4, 0.7, 6.4)), neonMat, 3),
    );
    bandInst.name = 'landmark-skyline-bands';
    dummyQuat.identity();
    for (let i = 1; i < 4; i += 1) {
      const [bx, bz] = perimeterSpots[i]!;
      const by = groundYAt(bx, bz);
      const h = 16 + i * 5;
      dummyPos.set(bx, by + h * 0.5, bz);
      dummyScale.set(1, h, 1);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      towerInst.setMatrixAt(i - 1, dummyMatrix);

      dummyPos.set(bx, by + h * 0.8, bz);
      dummyScale.set(1, 1, 1);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      bandInst.setMatrixAt(i - 1, dummyMatrix);
    }
    towerInst.instanceMatrix.needsUpdate = true;
    bandInst.instanceMatrix.needsUpdate = true;
    landmarksGroup.add(towerInst, bandInst);
  } else if (landmarkPack === 'pagoda_torii') {
    const vermilionMat = regMat(new THREE.MeshStandardMaterial({ color: '#DC2626', roughness: 0.45 }));
    const [pgX, pgZ] = perimeterSpots[0]!;
    const pgY = groundYAt(pgX, pgZ);
    const bodyInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.BoxGeometry(1, 3.0, 1)), vermilionMat, 3),
    );
    bodyInst.name = 'landmark-pagoda-bodies';
    const roofInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.ConeGeometry(1, 1.5, 4)), darkMetalMat, 3),
    );
    roofInst.name = 'landmark-pagoda-roofs';
    for (let tier = 0; tier < 3; tier += 1) {
      const bw = 5.2 - tier * 1.1;
      dummyPos.set(pgX, pgY + 1.5 + tier * 3.8, pgZ);
      dummyQuat.identity();
      dummyScale.set(bw, 1, bw);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      bodyInst.setMatrixAt(tier, dummyMatrix);

      const rw = 4.8 - tier * 1.0;
      dummyPos.set(pgX, pgY + 3.75 + tier * 3.8, pgZ);
      dummyEuler.set(0, Math.PI * 0.25, 0);
      dummyQuat.setFromEuler(dummyEuler);
      dummyScale.set(rw, 1, rw);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      roofInst.setMatrixAt(tier, dummyMatrix);
    }
    bodyInst.instanceMatrix.needsUpdate = true;
    roofInst.instanceMatrix.needsUpdate = true;
    landmarksGroup.add(bodyInst, roofInst);

    const [tx, tz] = perimeterSpots[4]!;
    const ty = groundYAt(tx, tz);
    const toriiPillars = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.CylinderGeometry(0.5, 0.65, 9.5, 8)), vermilionMat, 2),
    );
    toriiPillars.name = 'landmark-torii-pillars';
    dummyQuat.identity();
    dummyScale.set(1, 1, 1);
    dummyPos.set(tx - 3.6, ty + 4.75, tz);
    dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
    toriiPillars.setMatrixAt(0, dummyMatrix);
    dummyPos.set(tx + 3.6, ty + 4.75, tz);
    dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
    toriiPillars.setMatrixAt(1, dummyMatrix);
    toriiPillars.instanceMatrix.needsUpdate = true;

    const toriiTop = new THREE.Mesh(regGeo(new THREE.BoxGeometry(11.4, 1.1, 1.4)), vermilionMat);
    toriiTop.position.set(tx, ty + 9.6, tz);
    landmarksGroup.add(toriiPillars, toriiTop);
  } else if (landmarkPack === 'pyramid_oasis' || landmarkPack === 'red_canyon_mesa') {
    const sandstoneMat = regMat(new THREE.MeshStandardMaterial({ color: '#D97706', roughness: 0.85 }));
    const mesaMat = regMat(new THREE.MeshStandardMaterial({ color: '#B45309', roughness: 0.84 }));
    const monGeo =
      landmarkPack === 'pyramid_oasis'
        ? regGeo(new THREE.ConeGeometry(10.5, 16, 4))
        : regGeo(new THREE.CylinderGeometry(6.8, 9.8, 14, 7));
    const monMat = landmarkPack === 'pyramid_oasis' ? sandstoneMat : mesaMat;
    const monInst = regInstanced(new THREE.InstancedMesh(monGeo, monMat, 2));
    monInst.name = landmarkPack === 'pyramid_oasis' ? 'landmark-pyramids' : 'landmark-mesas';
    dummyScale.set(1, 1, 1);
    for (let i = 0; i < 2; i += 1) {
      const [px, pz] = perimeterSpots[i]!;
      const py = groundYAt(px, pz);
      if (landmarkPack === 'pyramid_oasis') {
        dummyPos.set(px, py + 8, pz);
        dummyEuler.set(0, Math.PI * 0.25, 0);
        dummyQuat.setFromEuler(dummyEuler);
      } else {
        dummyPos.set(px, py + 7, pz);
        dummyQuat.identity();
      }
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      monInst.setMatrixAt(i, dummyMatrix);
    }
    monInst.instanceMatrix.needsUpdate = true;
    landmarksGroup.add(monInst);

    const [ax, az] = perimeterSpots[4]!;
    const ay = groundYAt(ax, az);
    const archPillars = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.BoxGeometry(2.0, 9, 2.0)), mesaMat, 2),
    );
    archPillars.name = 'landmark-canyon-arch-pillars';
    dummyQuat.identity();
    dummyPos.set(ax - 4.2, ay + 4.5, az);
    dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
    archPillars.setMatrixAt(0, dummyMatrix);
    dummyPos.set(ax + 4.2, ay + 4.5, az);
    dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
    archPillars.setMatrixAt(1, dummyMatrix);
    archPillars.instanceMatrix.needsUpdate = true;

    const archTop = new THREE.Mesh(regGeo(new THREE.BoxGeometry(11.5, 2.0, 2.4)), mesaMat);
    archTop.position.set(ax, ay + 9.8, az);
    landmarksGroup.add(archPillars, archTop);
  } else if (landmarkPack === 'tropical_lighthouse') {
    const redMat = regMat(new THREE.MeshStandardMaterial({ color: '#DC2626', roughness: 0.45 }));
    const beaconMat = regMat(
      new THREE.MeshStandardMaterial({
        color: '#FEF08A',
        emissive: '#FACC15',
        emissiveIntensity: 1.1,
      }),
    );
    const [lx, lz] = perimeterSpots[4]!;
    const ly = Math.max(waterLevelY ?? floorY, groundYAt(lx, lz));
    const base = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(2.1, 2.9, 8, 10)), whiteMat);
    base.position.set(lx, ly + 4, lz);
    const stripe = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(1.75, 2.1, 5, 10)), redMat);
    stripe.position.set(lx, ly + 10.5, lz);
    const lantern = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(1.3, 1.3, 2.2, 10)), beaconMat);
    lantern.position.set(lx, ly + 14.1, lz);
    landmarksGroup.add(base, stripe, lantern);
  } else if (landmarkPack === 'alpine_chalet' || landmarkPack === 'rainforest_canopy' || landmarkPack === 'temperate_woodland') {
    const mountainMat = regMat(
      new THREE.MeshStandardMaterial({
        color: biome.id === 'alpine_snow' ? '#475569' : '#2D5A36',
        roughness: 0.86,
      }),
    );
    const capMat = regMat(
      new THREE.MeshStandardMaterial({
        color: biome.id === 'alpine_snow' ? '#F8FAFC' : '#15803D',
        roughness: 0.55,
      }),
    );
    const peakInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.ConeGeometry(11.5, 22, 6)), mountainMat, 3),
    );
    peakInst.name = 'landmark-mountain-peaks';
    const capInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.ConeGeometry(4.4, 8.2, 6)), capMat, 3),
    );
    capInst.name = 'landmark-mountain-caps';
    dummyQuat.identity();
    dummyScale.set(1, 1, 1);
    for (let i = 0; i < 3; i += 1) {
      const [ax, az] = perimeterSpots[i]!;
      const ay = groundYAt(ax, az);
      dummyPos.set(ax, ay + 11, az);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      peakInst.setMatrixAt(i, dummyMatrix);
      dummyPos.set(ax, ay + 18.6, az);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      capInst.setMatrixAt(i, dummyMatrix);
    }
    peakInst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    landmarksGroup.add(peakInst, capInst);
  } else if (landmarkPack === 'windmill_arena') {
    const brickMat = regMat(new THREE.MeshStandardMaterial({ color: '#9A3412', roughness: 0.8 }));
    const [wx, wz] = perimeterSpots[0]!;
    const wy = groundYAt(wx, wz);
    const millBody = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(2.1, 3.4, 13, 10)), brickMat);
    millBody.position.set(wx, wy + 6.5, wz);
    const millCap = new THREE.Mesh(regGeo(new THREE.ConeGeometry(2.5, 2.4, 10)), darkMetalMat);
    millCap.position.set(wx, wy + 14.2, wz);
    windmillBlades = new THREE.Group();
    windmillBlades.name = 'landmark-windmill-blades';
    windmillBlades.position.set(wx, wy + 11.5, wz + 2.4);
    const bladeGeo = regGeo(new THREE.BoxGeometry(1.1, 10.5, 0.25));
    const b1 = new THREE.Mesh(bladeGeo, whiteMat);
    const b2 = new THREE.Mesh(bladeGeo, whiteMat);
    b2.rotation.z = Math.PI * 0.5;
    windmillBlades.add(b1, b2);
    landmarksGroup.add(millBody, millCap, windmillBlades);
  } else if (landmarkPack === 'clock_tower_arena') {
    const stoneMat = regMat(new THREE.MeshStandardMaterial({ color: '#D6D3D1', roughness: 0.72 }));
    const clockMat = regMat(
      new THREE.MeshStandardMaterial({
        color: '#FEF3C7',
        emissive: '#F59E0B',
        emissiveIntensity: 0.55,
      }),
    );
    const [cx, cz] = perimeterSpots[0]!;
    const cy = groundYAt(cx, cz);
    const shaft = new THREE.Mesh(regGeo(new THREE.BoxGeometry(4.4, 22, 4.4)), stoneMat);
    shaft.position.set(cx, cy + 11, cz);
    const dial = new THREE.Mesh(regGeo(new THREE.BoxGeometry(4.7, 3.2, 4.7)), clockMat);
    dial.position.set(cx, cy + 18.5, cz);
    const spire = new THREE.Mesh(regGeo(new THREE.ConeGeometry(3.3, 6.5, 4)), darkMetalMat);
    spire.position.set(cx, cy + 25.2, cz);
    spire.rotation.y = Math.PI * 0.25;
    landmarksGroup.add(shaft, dial, spire);
  } else {
    // grand_colosseum
    const travertineMat = regMat(new THREE.MeshStandardMaterial({ color: '#D6D3D1', roughness: 0.78 }));
    const goldMat = regMat(
      new THREE.MeshStandardMaterial({
        color: '#FACC15',
        emissive: '#CA8A04',
        emissiveIntensity: 0.35,
        roughness: 0.25,
        metalness: 0.8,
      }),
    );
    const colWalls = regInstanced(
      new THREE.InstancedMesh(
        regGeo(new THREE.CylinderGeometry(7.5, 8.2, 11, 14, 1, true)),
        travertineMat,
        2,
      ),
    );
    colWalls.name = 'landmark-colosseum-walls';
    dummyQuat.identity();
    dummyScale.set(1, 1, 1);
    for (let i = 0; i < 2; i += 1) {
      const [cx, cz] = perimeterSpots[i]!;
      const cy = groundYAt(cx, cz);
      dummyPos.set(cx, cy + 5.5, cz);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      colWalls.setMatrixAt(i, dummyMatrix);
    }
    colWalls.instanceMatrix.needsUpdate = true;
    landmarksGroup.add(colWalls);

    const [tx, tz] = perimeterSpots[4]!;
    const ty = groundYAt(tx, tz);
    const plinth = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(3.2, 3.8, 5, 12)), darkMetalMat);
    plinth.position.set(tx, ty + 2.5, tz);
    const cup = new THREE.Mesh(regGeo(new THREE.SphereGeometry(3.4, 14, 10)), goldMat);
    cup.position.set(tx, ty + 8.5, tz);
    landmarksGroup.add(plinth, cup);
  }

  // Sweeping searchlight pylons for evening/playoff/urban/championship circuits
  if (circuitBiome.hasSearchlights) {
    const trussMat = regMat(
      new THREE.MeshStandardMaterial({ color: theme.bannerColor, roughness: 0.4, metalness: 0.5 }),
    );
    const beamMat = regMat(
      new THREE.MeshBasicMaterial({
        color: '#FEF08A',
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
    );
    const beamGeo = regGeo(new THREE.CylinderGeometry(5.6, 0.85, 28, 12, 1, true));
    const pylonInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.BoxGeometry(1.5, 18, 1.5)), trussMat, 2),
    );
    pylonInst.name = 'landmark-searchlight-pylons';
    dummyQuat.identity();
    dummyScale.set(1, 1, 1);
    for (let i = 2; i < 4; i += 1) {
      const [px, pz] = perimeterSpots[i]!;
      const py = groundYAt(px, pz);
      dummyPos.set(px, py + 9, pz);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      pylonInst.setMatrixAt(i - 2, dummyMatrix);

      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(px, py + 31, pz);
      beam.rotation.x = pz > centerZ ? -0.18 : 0.18;
      landmarksGroup.add(beam);
      searchlightBeams.push(beam);
    }
    pylonInst.instanceMatrix.needsUpdate = true;
    landmarksGroup.add(pylonInst);
  }

  // Orbiting blimp for World Championship & Historic Colosseum circuits
  const blimpAltitudeY = Math.max(startY + 26, input.bounds.max[1] + 24, floorY + 46);
  const blimpRx = Math.min(backdropHalfX * 0.55, Math.max(40, input.bounds.max[0] - input.bounds.min[0]) * 0.45);
  const blimpRz = Math.min(backdropHalfZ * 0.55, Math.max(40, input.bounds.max[2] - input.bounds.min[2]) * 0.45);

  if (circuitBiome.hasBlimp) {
    const goldMat = regMat(
      new THREE.MeshStandardMaterial({
        color: '#FACC15',
        emissive: '#CA8A04',
        emissiveIntensity: 0.35,
        roughness: 0.25,
        metalness: 0.8,
      }),
    );
    blimpGroup = new THREE.Group();
    blimpGroup.name = 'championship-blimp';
    const hull = new THREE.Mesh(regGeo(new THREE.SphereGeometry(3.4, 16, 12)), whiteMat);
    hull.scale.set(1, 0.72, 2.35);
    const gondola = new THREE.Mesh(regGeo(new THREE.BoxGeometry(1.4, 0.9, 3.6)), darkMetalMat);
    gondola.position.set(0, -2.85, 0);
    const finStripe = new THREE.Mesh(regGeo(new THREE.BoxGeometry(3.8, 0.5, 6.2)), goldMat);
    finStripe.position.set(0, 0.1, -1.2);
    blimpGroup.add(hull, gondola, finStripe);
    blimpGroup.position.set(centerX, blimpAltitudeY, centerZ);
    landmarksGroup.add(blimpGroup);
  }

  const setDensityScale = (nextScale: number): void => {
    const clamped = Math.max(0.25, Math.min(1.0, nextScale));
    const ratio = Math.min(1.0, clamped / densityScale);
    for (let i = 0; i < scalableMeshes.length; i += 1) {
      const entry = scalableMeshes[i]!;
      if (entry.maxCount <= 0) continue;
      entry.mesh.count = Math.max(1, Math.min(entry.maxCount, Math.round(entry.maxCount * ratio)));
    }
  };

  const update = (elapsedSec: number): void => {
    if (birdsMesh && birds.length > 0) {
      const activeBirds = Math.min(birds.length, birdsMesh.count);
      for (let i = 0; i < activeBirds; i += 1) {
        const b = birds[i]!;
        const ang = elapsedSec * b.speed + b.phase;
        const x = b.cx + Math.cos(ang) * b.rx;
        const z = b.cz + Math.sin(ang) * b.rz;
        const y = b.cy + Math.sin(elapsedSec * b.flapSpeed + b.phase) * 0.35;
        dummyPos.set(x, y, z);
        dummyEuler.set(Math.PI * 0.5, -ang, 0);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(b.scale, b.scale, b.scale);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        birdsMesh.setMatrixAt(i, dummyMatrix);
      }
      birdsMesh.instanceMatrix.needsUpdate = true;
    }

    if (boatsMesh && boats.length > 0 && waterLevelY !== null) {
      const activeBoats = Math.min(boats.length, boatsMesh.count);
      for (let i = 0; i < activeBoats; i += 1) {
        const bt = boats[i]!;
        const bobY = waterLevelY + 0.95 + Math.sin(elapsedSec * 1.6 + bt.phase) * 0.14;
        const roll = Math.sin(elapsedSec * 1.3 + bt.phase) * 0.06;
        dummyPos.set(bt.x, bobY, bt.z);
        dummyEuler.set(roll, bt.yaw, roll * 0.5);
        dummyQuat.setFromEuler(dummyEuler);
        dummyScale.set(bt.scale, bt.scale, bt.scale);
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
        boatsMesh.setMatrixAt(i, dummyMatrix);
      }
      boatsMesh.instanceMatrix.needsUpdate = true;
    }

    if (windmillBlades) {
      windmillBlades.rotation.z = elapsedSec * 0.85;
    }

    if (blimpGroup) {
      const orbitA = elapsedSec * 0.14;
      blimpGroup.position.set(
        centerX + Math.cos(orbitA) * blimpRx,
        blimpAltitudeY + Math.sin(elapsedSec * 0.6) * 1.2,
        centerZ + Math.sin(orbitA) * blimpRz,
      );
      blimpGroup.rotation.y = -orbitA;
    }

    for (let i = 0; i < searchlightBeams.length; i += 1) {
      searchlightBeams[i]!.rotation.z = Math.sin(elapsedSec * 0.7 + i * 1.4) * 0.22;
    }
  };

  update(0);

  const finalizeDecorativeGroup = (grp: THREE.Group): void => {
    grp.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        if (obj.name !== 'biome-birds' && obj.name !== 'biome-sailboats') {
          obj.computeBoundingSphere();
        }
      } else if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.frustumCulled = true;
      }
    });
  };
  finalizeDecorativeGroup(sceneryGroup);
  finalizeDecorativeGroup(landmarksGroup);

  return {
    sceneryGroup,
    landmarksGroup,
    setDensityScale,
    update,
  };
}
