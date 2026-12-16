import * as THREE from 'three';
import { resolveCircuitBiome } from './biomeCatalog';
import { buildBiomeSceneryAndLandmarks } from './biomeScenery';
import {
  closestPointOnSegmentXZ,
  collectCameraSightlineSegments,
} from './cameraSightlines';
import type { StadiumThemeConfig } from './stadiumThemes';
import { samplePointAtT } from './trackSpline';
import type { SampledTrackData, TrackBlueprint } from './trackTypes';

export interface StadiumDecorUpdateContext {
  readonly phase?: string;
  readonly countdownSec?: number;
}

export interface StadiumDecorOptions {
  readonly terrainHeightAt?: (x: number, z: number) => number;
  readonly waterLevelY?: number | null;
  readonly sceneryDensityScale?: number;
}

export interface BuiltStadiumDecor {
  readonly group: THREE.Group;
  readonly spectatorCount: number;
  readonly spectatorMesh: THREE.InstancedMesh;
  setSceneryDensityScale?(scale: number): void;
  triggerCheer(intensity?: number, durationSec?: number): void;
  update(dt: number, elapsedSec: number, context?: StadiumDecorUpdateContext): void;
  dispose(): void;
}

const CROWD_PALETTE = [
  '#E10600',
  '#FACC15',
  '#2563EB',
  '#16A34A',
  '#F8FAFC',
  '#EA580C',
  '#38BDF8',
  '#A855F7',
] as const;

const BACKDROP_MARGIN = 22;
const STAND_STEP_WIDTH = 0.72;
const STAND_COL_SPACING = 0.56;

interface StandPlacement {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly lookX: number;
  readonly lookZ: number;
  readonly rows: number;
  readonly cols: number;
}

function computeRotatedAabbXZ(
  cx: number,
  cz: number,
  width: number,
  depth: number,
  rotY: number,
  pad = 0.5,
): THREE.Box3 {
  const cosA = Math.abs(Math.cos(rotY));
  const sinA = Math.abs(Math.sin(rotY));
  const hx = cosA * (width * 0.5) + sinA * (depth * 0.5) + pad;
  const hz = sinA * (width * 0.5) + cosA * (depth * 0.5) + pad;
  return new THREE.Box3(
    new THREE.Vector3(cx - hx, -1e4, cz - hz),
    new THREE.Vector3(cx + hx, 1e4, cz + hz),
  );
}

export function buildStadiumDecor(
  theme: StadiumThemeConfig,
  sampled: SampledTrackData,
  blueprint: TrackBlueprint,
  options?: StadiumDecorOptions,
): BuiltStadiumDecor {
  const group = new THREE.Group();
  group.name = `stadium-decor-${theme.id}`;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const regInstanced = <T extends THREE.InstancedMesh>(im: T): T => {
    instancedMeshes.push(im);
    return im;
  };

  const bounds = sampled.bounds;
  const centerX = (bounds.min[0] + bounds.max[0]) * 0.5;
  const centerZ = (bounds.min[2] + bounds.max[2]) * 0.5;
  const spanX = Math.max(40, bounds.max[0] - bounds.min[0]);
  const spanZ = Math.max(40, bounds.max[2] - bounds.min[2]);
  const backdropHalfX = spanX * 0.5 + BACKDROP_MARGIN;
  const backdropHalfZ = spanZ * 0.5 + BACKDROP_MARGIN;
  const innerMinX = centerX - backdropHalfX - 0.8;
  const innerMaxX = centerX + backdropHalfX + 0.8;
  const innerMinZ = centerZ - backdropHalfZ - 0.8;
  const innerMaxZ = centerZ + backdropHalfZ + 0.8;
  const outerX = backdropHalfX + 31.0;
  const outerZ = backdropHalfZ + 31.0;

  const floorY = bounds.min[1] - 6;
  const startY = sampled.samples[0]?.position[1] ?? 40;
  const terrainHeightAt = options?.terrainHeightAt;
  const groundYAt = (x: number, z: number): number =>
    terrainHeightAt ? terrainHeightAt(x, z) : floorY;
  const circuitBiome = resolveCircuitBiome(blueprint);
  const sightlines = collectCameraSightlineSegments(blueprint, sampled);
  const sceneryDensityScale = Math.max(0.25, Math.min(1.0, options?.sceneryDensityScale ?? 1.0));
  const waterLevelY =
    options?.waterLevelY !== undefined
      ? options.waterLevelY
      : circuitBiome.biome.hasWaterPlane || circuitBiome.landmarkPack === 'harbor_grand_prix'
        ? bounds.min[1] - circuitBiome.biome.waterLevelOffset
        : null;

  // Full vertical-column track & conveyor clearance boxes prevent overpass pier/deck overlap
  const roadBoxes: THREE.Box3[] = sampled.samples.map((s) => {
    const r = s.width * 0.5 + 0.9;
    return new THREE.Box3(
      new THREE.Vector3(s.position[0] - r, -1e4, s.position[2] - r),
      new THREE.Vector3(s.position[0] + r, 1e4, s.position[2] + r),
    );
  });

  const convBoxes: THREE.Box3[] = [];
  const convE = blueprint.conveyor.entryPoint;
  const convX = blueprint.conveyor.exitPoint;
  const convRadius = Math.max(blueprint.conveyor.width * 0.5 + 1.0, 1.6);
  for (let k = 0; k <= 40; k += 1) {
    const t = k / 40;
    const cx = convE[0] + (convX[0] - convE[0]) * t;
    const cz = convE[2] + (convX[2] - convE[2]) * t;
    convBoxes.push(
      new THREE.Box3(
        new THREE.Vector3(cx - convRadius, -1e4, cz - convRadius),
        new THREE.Vector3(cx + convRadius, 1e4, cz + convRadius),
      ),
    );
  }

  const placedFootprints: THREE.Box3[] = [];

  const isBoxClearOfSightlines = (box: THREE.Box3, topY: number): boolean => {
    for (let i = 0; i < sightlines.length; i += 1) {
      const seg = sightlines[i]!;
      // Sample along sightline segment against XZ box + height
      for (let k = 0; k <= 8; k += 1) {
        const t = k / 8;
        const sx = seg.from[0] + (seg.to[0] - seg.from[0]) * t;
        const sy = seg.from[1] + (seg.to[1] - seg.from[1]) * t;
        const sz = seg.from[2] + (seg.to[2] - seg.from[2]) * t;
        if (
          sx >= box.min.x - 0.8 &&
          sx <= box.max.x + 0.8 &&
          sz >= box.min.z - 0.8 &&
          sz <= box.max.z + 0.8 &&
          topY >= sy - 0.8
        ) {
          return false;
        }
      }
    }
    return true;
  };

  const isFootprintClear = (box: THREE.Box3, stayInsideBackdrop: boolean): boolean => {
    if (stayInsideBackdrop) {
      if (
        box.min.x < innerMinX ||
        box.max.x > innerMaxX ||
        box.min.z < innerMinZ ||
        box.max.z > innerMaxZ
      ) {
        return false;
      }
    }
    for (const rb of roadBoxes) {
      if (rb.intersectsBox(box)) return false;
    }
    for (const cb of convBoxes) {
      if (cb.intersectsBox(box)) return false;
    }
    for (const pb of placedFootprints) {
      if (pb.intersectsBox(box)) return false;
    }
    return true;
  };

  // Shared architectural materials
  const concreteMat = regMat(
    new THREE.MeshStandardMaterial({
      color: theme.grandstandBaseColor,
      roughness: 0.78,
      metalness: 0.12,
    }),
  );
  const deckMat = regMat(
    new THREE.MeshStandardMaterial({
      color: theme.grandstandTierColor,
      roughness: 0.7,
      metalness: 0.15,
    }),
  );
  const accentMat = regMat(
    new THREE.MeshStandardMaterial({
      color: theme.bannerColor,
      roughness: 0.45,
      metalness: 0.25,
    }),
  );
  const darkMetalMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#18181B',
      roughness: 0.42,
      metalness: 0.55,
    }),
  );
  const whiteMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#F4F6FA',
      roughness: 0.5,
      metalness: 0.1,
    }),
  );
  const redMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#E10600',
      roughness: 0.4,
      metalness: 0.2,
    }),
  );

  // =========================================================================
  // 1. PITSTOP / PIT LANE COMPLEX + START LIGHTS GANTRY + TIMING TOWER
  // =========================================================================
  const pitComplex = new THREE.Group();
  pitComplex.name = 'pit-lane-complex';

  const sf = sampled.startFinishGate;
  const turnBiasX = sampled.samples[Math.floor(sampled.samples.length * 0.25)]?.position[0] ?? 1;
  const preferredPitSide: 1 | -1 = turnBiasX >= 0 ? -1 : 1;

  let pitSide: 1 | -1 = preferredPitSide;
  let pitX = preferredPitSide * 10.2;
  let pitZ = 5.5;
  let pitPlaced = false;

  for (const side of [preferredPitSide, (preferredPitSide === 1 ? -1 : 1) as 1 | -1]) {
    for (const dist of [10.2, 11.8, 13.5, 15.5, 18.0, 21.0]) {
      for (const zCand of [5.5, 3.0, 8.0, 0.0, 11.0, -3.5]) {
        const candX = side * dist;
        const candBox = computeRotatedAabbXZ(candX, zCand, 7.4, 16.8, 0, 0.4);
        if (isFootprintClear(candBox, true) && isBoxClearOfSightlines(candBox, startY + 3.1)) {
          pitSide = side;
          pitX = candX;
          pitZ = zCand;
          placedFootprints.push(candBox);
          pitPlaced = true;
          break;
        }
      }
      if (pitPlaced) break;
    }
    if (pitPlaced) break;
  }

  if (!pitPlaced) {
    for (const cand of [
      [preferredPitSide * (backdropHalfX - 5.2), centerZ],
      [-preferredPitSide * (backdropHalfX - 5.2), centerZ],
      [centerX, centerZ + backdropHalfZ - 9.2],
    ] as const) {
      const candBox = computeRotatedAabbXZ(cand[0], cand[1], 7.4, 16.8, 0, 0.4);
      if (isFootprintClear(candBox, true)) {
        pitSide = cand[0] >= 0 ? 1 : -1;
        pitX = cand[0];
        pitZ = cand[1];
        placedFootprints.push(candBox);
        pitPlaced = true;
        break;
      }
    }
  }

  if (!pitPlaced) {
    placedFootprints.push(computeRotatedAabbXZ(pitX, pitZ, 7.4, 16.8, 0, 0.4));
  }

  const pitDeckY = startY - 0.5;
  const pitGroundY = Math.min(pitDeckY - 2.0, groundYAt(pitX, pitZ) - 1.5);
  const pitSupportH = Math.max(4, pitDeckY - pitGroundY);

  const pitPad = new THREE.Mesh(regGeo(new THREE.BoxGeometry(6.8, 0.45, 16.5)), concreteMat);
  pitPad.position.set(pitX, pitDeckY, pitZ);
  pitComplex.add(pitPad);

  const dummyMatrix = new THREE.Matrix4();
  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyEuler = new THREE.Euler();
  const dummyScale = new THREE.Vector3(1, 1, 1);

  const pierGeo = regGeo(new THREE.BoxGeometry(1.1, pitSupportH, 1.1));
  const pierInst = regInstanced(new THREE.InstancedMesh(pierGeo, darkMetalMat, 3));
  pierInst.name = 'pit-support-piers';
  const pierOffsets = [-6, 0, 6] as const;
  dummyQuat.identity();
  dummyScale.set(1, 1, 1);
  for (let i = 0; i < pierOffsets.length; i += 1) {
    dummyPos.set(pitX, pitDeckY - pitSupportH * 0.5, pitZ + pierOffsets[i]!);
    dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
    pierInst.setMatrixAt(i, dummyMatrix);
  }
  pierInst.instanceMatrix.needsUpdate = true;
  pitComplex.add(pierInst);

  const pitWall = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.32, 0.75, 16.2)), whiteMat);
  pitWall.position.set(pitX - pitSide * 3.1, pitDeckY + 0.6, pitZ);
  const pitWallStripe = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.36, 0.22, 16.26)), redMat);
  pitWallStripe.position.set(pitX - pitSide * 3.1, pitDeckY + 0.85, pitZ);
  pitComplex.add(pitWall, pitWallStripe);

  const garageBody = new THREE.Mesh(regGeo(new THREE.BoxGeometry(3.8, 2.6, 14.4)), deckMat);
  garageBody.position.set(pitX + pitSide * 1.1, pitDeckY + 1.5, pitZ);
  const garageCanopy = new THREE.Mesh(regGeo(new THREE.BoxGeometry(5.2, 0.3, 15.2)), darkMetalMat);
  garageCanopy.position.set(pitX + pitSide * 0.5, pitDeckY + 2.95, pitZ);
  const garageFascia = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.28, 0.58, 15.0)), accentMat);
  garageFascia.position.set(pitX - pitSide * 2.0, pitDeckY + 2.95, pitZ);
  pitComplex.add(garageBody, garageCanopy, garageFascia);

  const bayDoorGeo = regGeo(new THREE.BoxGeometry(0.12, 1.85, 2.5));
  const bayDoorInst = regInstanced(new THREE.InstancedMesh(bayDoorGeo, darkMetalMat, 4));
  bayDoorInst.name = 'pit-bay-doors';
  for (let b = 0; b < 4; b += 1) {
    dummyPos.set(pitX - pitSide * 0.87, pitDeckY + 1.15, pitZ - 5.25 + b * 3.5);
    dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
    bayDoorInst.setMatrixAt(b, dummyMatrix);
  }
  bayDoorInst.instanceMatrix.needsUpdate = true;
  pitComplex.add(bayDoorInst);
  group.add(pitComplex);

  // Timing Tower near pit exit
  const timingTower = new THREE.Group();
  timingTower.name = 'timing-tower';
  let towerX = pitX + pitSide * 1.6;
  let towerZ = pitZ + 10.8;
  let towerPlaced = false;

  const towerCandidates: readonly [number, number][] = [
    [pitX + pitSide * 1.6, pitZ + 10.8],
    [pitX + pitSide * 1.6, pitZ - 10.8],
    [pitX + pitSide * 5.6, pitZ + 6.0],
    [pitX + pitSide * 5.6, pitZ - 6.0],
    [pitX + pitSide * 5.6, pitZ],
    [pitX + pitSide * 1.6, pitZ + 13.5],
    [pitX + pitSide * 1.6, pitZ - 13.5],
    [pitSide * 9.5, -6.0],
    [-pitSide * 9.5, -6.0],
    [centerX - backdropHalfX + 3.0, centerZ - backdropHalfZ + 3.0],
    [centerX + backdropHalfX - 3.0, centerZ - backdropHalfZ + 3.0],
  ];
  for (const [cx, cz] of towerCandidates) {
    const tBox = computeRotatedAabbXZ(cx, cz, 2.6, 2.6, 0, 0.4);
    if (isFootprintClear(tBox, true)) {
      towerX = cx;
      towerZ = cz;
      placedFootprints.push(tBox);
      towerPlaced = true;
      break;
    }
  }
  if (!towerPlaced) {
    placedFootprints.push(computeRotatedAabbXZ(towerX, towerZ, 2.6, 2.6, 0, 0.4));
  }

  const towerGroundY = Math.min(pitDeckY - 2.0, groundYAt(towerX, towerZ) - 1.5);
  const towerTopY = Math.max(floorY + 12, pitDeckY + 8.5);
  const towerH = Math.max(12, towerTopY - towerGroundY);
  const towerShaft = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.1, towerH, 2.1)), darkMetalMat);
  towerShaft.position.set(towerX, towerGroundY + towerH * 0.5, towerZ);
  const towerStripMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#38BDF8',
      emissive: '#0284C7',
      emissiveIntensity: 0.75,
      roughness: 0.3,
    }),
  );
  const towerScreen = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.24, 4.6, 1.3)), towerStripMat);
  towerScreen.position.set(towerX, pitDeckY + 4.4, towerZ);
  const towerCrown = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(1.3, 1.5, 0.7, 12)), accentMat);
  towerCrown.position.set(towerX, towerTopY + 0.35, towerZ);
  timingTower.add(towerShaft, towerScreen, towerCrown);
  group.add(timingTower);

  // Start Lights Gantry (5 reactive light pods above Start/Finish gate)
  const startGantry = new THREE.Group();
  startGantry.name = 'start-lights-gantry';
  const sfPos = new THREE.Vector3(...sf.position);
  const sfRight = new THREE.Vector3(...sf.right);
  const sfUp = new THREE.Vector3(...sf.up);
  const sfFwd = new THREE.Vector3(...sf.tangent);
  const sfQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(sfRight, sfUp, sfFwd),
  );
  startGantry.position.copy(sfPos);
  startGantry.quaternion.copy(sfQuat);

  const podHousing = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.7, 0.42, 0.44)), darkMetalMat);
  podHousing.position.set(0, 2.38, 0.15);
  startGantry.add(podHousing);

  const lightPodMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#EF4444',
      emissive: '#EF4444',
      emissiveIntensity: 0.9,
      roughness: 0.25,
    }),
  );
  const podBulbGeo = regGeo(new THREE.SphereGeometry(0.11, 10, 8));
  const startPodMeshes: THREE.Mesh[] = [];
  for (let p = 0; p < 5; p += 1) {
    const bulb = new THREE.Mesh(podBulbGeo, lightPodMat);
    bulb.position.set((p - 2) * 0.48, 2.38, 0.39);
    startGantry.add(bulb);
    startPodMeshes.push(bulb);
  }
  group.add(startGantry);

  // =========================================================================
  // 2. GRANDSTANDS + SINGLE-INSTANCED-MESH MARBLE SPECTATOR CROWD
  // =========================================================================
  const stands: StandPlacement[] = [];

  const tryPlaceStand = (
    cx: number,
    cy: number,
    cz: number,
    lookX: number,
    lookZ: number,
    rows: number,
    cols: number,
    enforceSightlines = true,
  ): boolean => {
    const angleY = Math.atan2(lookX - cx, lookZ - cz);
    const standW = cols * STAND_COL_SPACING + 1.2;
    const standD = rows * STAND_STEP_WIDTH + 1.2;
    const box = computeRotatedAabbXZ(cx, cz, standW + 0.4, standD + 0.6, angleY, 0.45);
    if (!isFootprintClear(box, true)) {
      return false;
    }
    const standTopY = cy + 0.35 + (rows - 1) * 0.42 + 0.6;
    if (enforceSightlines && !isBoxClearOfSightlines(box, standTopY)) {
      return false;
    }
    placedFootprints.push(box);
    stands.push({ cx, cy, cz, lookX, lookZ, rows, cols });
    return true;
  };

  // Main straight grandstand opposite pit complex
  const crowdSide: 1 | -1 = pitSide === 1 ? -1 : 1;
  let mainPlaced = false;
  for (const cols of [28, 24] as const) {
    for (const side of [crowdSide, pitSide] as const) {
      for (const dist of [10.5, 12.2, 14.0, 16.5, 19.5, 22.5]) {
        for (const zCand of [5.5, 3.0, 8.0, 0.0, 10.5, -4.0]) {
          if (tryPlaceStand(side * dist, startY - 0.2, zCand, 0, zCand, 5, cols)) {
            mainPlaced = true;
            break;
          }
        }
        if (mainPlaced) break;
      }
      if (mainPlaced) break;
    }
    if (mainPlaced) break;
  }

  // Two corner stands along scenic spline fractions
  const cornerFractions = [0.34, 0.66, 0.22, 0.46, 0.56, 0.76, 0.16, 0.84, 0.28, 0.62, 0.4, 0.72];
  for (const cols of [24, 20] as const) {
    if (stands.length >= 3) break;
    for (const tCorner of cornerFractions) {
      if (stands.length >= 3) break;
      const sp = samplePointAtT(sampled, tCorner);
      let placedHere = false;
      for (const sign of [1, -1] as const) {
        for (const dist of [10.0, 12.5, 15.0, 18.0, 21.5]) {
          const candX = sp.position[0] + sp.right[0] * sign * dist;
          const candZ = sp.position[2] + sp.right[2] * sign * dist;
          if (
            tryPlaceStand(
              candX,
              sp.position[1] + 0.4,
              candZ,
              sp.position[0],
              sp.position[2],
              4,
              cols,
            )
          ) {
            placedHere = true;
            break;
          }
        }
        if (placedHere) break;
      }
    }
  }

  // Cardinal inner-apron fallback search (strictly clearance-gated) if fewer than 3 stands placed
  if (stands.length < 3) {
    const edgeOffsets = [-24, -12, 0, 12, 24] as const;
    const apronCandidates: Array<readonly [number, number]> = [];
    for (const d of edgeOffsets) {
      apronCandidates.push([centerX - backdropHalfX + 4.5, centerZ + d]);
      apronCandidates.push([centerX + backdropHalfX - 4.5, centerZ + d]);
      apronCandidates.push([centerX + d, centerZ - backdropHalfZ + 4.5]);
      apronCandidates.push([centerX + d, centerZ + backdropHalfZ - 4.5]);
    }
    for (const [cx, cz] of apronCandidates) {
      if (stands.length >= 3) break;
      tryPlaceStand(cx, floorY + 7.5, cz, centerX, centerZ, 4, 22);
    }
  }

  const spectatorPositions: Array<{ x: number; y: number; z: number; phase: number; speed: number }> = [];

  if (stands.length > 0) {
    const standSlabTransforms: Array<{ x: number; y: number; z: number; yaw: number; sx: number; sz: number }> = [];
    const standLegTransforms: Array<{ x: number; y: number; z: number; yaw: number; sy: number }> = [];
    const standBannerTransforms: Array<{ x: number; y: number; z: number; yaw: number; sx: number }> = [];
    const standStepTransforms: Array<{ x: number; y: number; z: number; yaw: number; sx: number }> = [];

    for (let standIdx = 0; standIdx < stands.length; standIdx += 1) {
      const st = stands[standIdx]!;
      const angleY = Math.atan2(st.lookX - st.cx, st.lookZ - st.cz);
      const standW = st.cols * STAND_COL_SPACING + 1.2;
      const standD = st.rows * STAND_STEP_WIDTH + 1.2;
      const standGroundY = Math.min(st.cy - 2.0, groundYAt(st.cx, st.cz) - 1.5);
      const standSupportH = Math.max(3.5, st.cy - standGroundY);
      const sinA = Math.sin(angleY);
      const cosA = Math.cos(angleY);

      standSlabTransforms.push({ x: st.cx, y: st.cy - 0.25, z: st.cz, yaw: angleY, sx: standW, sz: standD });

      for (const lx of [-standW * 0.4, standW * 0.4]) {
        standLegTransforms.push({
          x: st.cx + lx * cosA,
          y: st.cy - standSupportH * 0.5 - 0.5,
          z: st.cz - lx * sinA,
          yaw: angleY,
          sy: standSupportH,
        });
      }

      const bannerLocalZ = standD * 0.5 + 0.12;
      standBannerTransforms.push({
        x: st.cx + bannerLocalZ * sinA,
        y: st.cy + 0.28,
        z: st.cz + bannerLocalZ * cosA,
        yaw: angleY,
        sx: standW + 0.04,
      });

      for (let r = 0; r < st.rows; r += 1) {
        const tierY = 0.35 + r * 0.42;
        const tierLocalZ = standD * 0.5 - 0.8 - r * STAND_STEP_WIDTH;

        standStepTransforms.push({
          x: st.cx + tierLocalZ * sinA,
          y: st.cy + tierY - 0.17,
          z: st.cz + tierLocalZ * cosA,
          yaw: angleY,
          sx: standW - 0.4,
        });

        for (let c = 0; c < st.cols; c += 1) {
          const localX = (c - (st.cols - 1) * 0.5) * STAND_COL_SPACING;
          const worldX = st.cx + localX * cosA + tierLocalZ * sinA;
          const worldZ = st.cz - localX * sinA + tierLocalZ * cosA;
          const worldY = st.cy + tierY + 0.24;
          spectatorPositions.push({
            x: worldX,
            y: worldY,
            z: worldZ,
            phase: (r * 0.7 + c * 0.45) % (Math.PI * 2),
            speed: 2.8 + ((r + c) % 5) * 0.45,
          });
        }
      }
    }

    const slabInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.BoxGeometry(1, 0.5, 1)), concreteMat, standSlabTransforms.length),
    );
    slabInst.name = 'grandstand-base-slabs';
    for (let i = 0; i < standSlabTransforms.length; i += 1) {
      const tr = standSlabTransforms[i]!;
      dummyPos.set(tr.x, tr.y, tr.z);
      dummyEuler.set(0, tr.yaw, 0);
      dummyQuat.setFromEuler(dummyEuler);
      dummyScale.set(tr.sx, 1, tr.sz);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      slabInst.setMatrixAt(i, dummyMatrix);
    }
    slabInst.instanceMatrix.needsUpdate = true;

    const legInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.BoxGeometry(0.75, 1, 0.75)), darkMetalMat, standLegTransforms.length),
    );
    legInst.name = 'grandstand-support-legs';
    for (let i = 0; i < standLegTransforms.length; i += 1) {
      const tr = standLegTransforms[i]!;
      dummyPos.set(tr.x, tr.y, tr.z);
      dummyEuler.set(0, tr.yaw, 0);
      dummyQuat.setFromEuler(dummyEuler);
      dummyScale.set(1, tr.sy, 1);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      legInst.setMatrixAt(i, dummyMatrix);
    }
    legInst.instanceMatrix.needsUpdate = true;

    const bannerInst = regInstanced(
      new THREE.InstancedMesh(regGeo(new THREE.BoxGeometry(1, 0.52, 0.22)), accentMat, standBannerTransforms.length),
    );
    bannerInst.name = 'grandstand-front-banners';
    for (let i = 0; i < standBannerTransforms.length; i += 1) {
      const tr = standBannerTransforms[i]!;
      dummyPos.set(tr.x, tr.y, tr.z);
      dummyEuler.set(0, tr.yaw, 0);
      dummyQuat.setFromEuler(dummyEuler);
      dummyScale.set(tr.sx, 1, 1);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      bannerInst.setMatrixAt(i, dummyMatrix);
    }
    bannerInst.instanceMatrix.needsUpdate = true;

    const stepInst = regInstanced(
      new THREE.InstancedMesh(
        regGeo(new THREE.BoxGeometry(1, 0.34, STAND_STEP_WIDTH - 0.02)),
        deckMat,
        standStepTransforms.length,
      ),
    );
    stepInst.name = 'grandstand-tier-steps';
    for (let i = 0; i < standStepTransforms.length; i += 1) {
      const tr = standStepTransforms[i]!;
      dummyPos.set(tr.x, tr.y, tr.z);
      dummyEuler.set(0, tr.yaw, 0);
      dummyQuat.setFromEuler(dummyEuler);
      dummyScale.set(tr.sx, 1, 1);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      stepInst.setMatrixAt(i, dummyMatrix);
    }
    stepInst.instanceMatrix.needsUpdate = true;

    group.add(slabInst, legInst, bannerInst, stepInst);
  }

  const spectatorCount = spectatorPositions.length;
  const specGeo = regGeo(new THREE.SphereGeometry(0.24, 10, 8));
  const specMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.28,
      metalness: 0.08,
    }),
  );
  const spectatorMesh = regInstanced(new THREE.InstancedMesh(specGeo, specMat, spectatorCount));
  spectatorMesh.name = 'marble-spectator-crowd';

  const specBaseX = new Float32Array(spectatorCount);
  const specBaseY = new Float32Array(spectatorCount);
  const specBaseZ = new Float32Array(spectatorCount);
  const specPhase = new Float32Array(spectatorCount);
  const specSpeed = new Float32Array(spectatorCount);
  const tempColor = new THREE.Color();

  for (let i = 0; i < spectatorCount; i += 1) {
    const sp = spectatorPositions[i]!;
    specBaseX[i] = sp.x;
    specBaseY[i] = sp.y;
    specBaseZ[i] = sp.z;
    specPhase[i] = sp.phase;
    specSpeed[i] = sp.speed;
    tempColor.set(CROWD_PALETTE[i % CROWD_PALETTE.length]!);
    spectatorMesh.setColorAt(i, tempColor);
  }
  if (spectatorMesh.instanceColor) {
    spectatorMesh.instanceColor.needsUpdate = true;
  }
  group.add(spectatorMesh);

  // =========================================================================
  // 3. LIVING COUNTRY BIOMES (INSTANCED SCENERY + OUTER ICONIC LANDMARKS)
  // =========================================================================
  const firstPos = sampled.samples[0]?.position ?? convX;
  const lastPos = sampled.samples[sampled.samples.length - 1]?.position ?? convE;
  const allConvCorridorPts: Array<{ readonly x: number; readonly z: number; readonly halfW: number }> = [];
  const pushConvCorridor = (
    from: readonly [number, number, number],
    to: readonly [number, number, number],
    steps: number,
    halfW: number,
  ): void => {
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      allConvCorridorPts.push({
        x: from[0] + (to[0] - from[0]) * t,
        z: from[2] + (to[2] - from[2]) * t,
        halfW,
      });
    }
  };
  pushConvCorridor(lastPos, convE, 8, blueprint.conveyor.width * 0.5);
  pushConvCorridor(convE, convX, 24, blueprint.conveyor.width * 0.5);
  pushConvCorridor(convX, firstPos, 8, Math.max(blueprint.conveyor.width, 2.8) * 0.5);

  const isScenerySpotClear = (
    x: number,
    z: number,
    radius: number,
    propHeight: number,
  ): boolean => {
    if (!isFootprintClear(computeRotatedAabbXZ(x, z, radius * 2, radius * 2, 0, 0.35), false)) {
      return false;
    }

    // Protect Follow-Leader, 3rd-Person, and spline corridor from tall props
    const corridorPad = propHeight > 2.2 ? 7.2 : 2.0;
    for (let i = 0; i < sampled.samples.length; i += 2) {
      const s = sampled.samples[i]!;
      const minDist = s.width * 0.5 + corridorPad + radius;
      const dx = x - s.position[0];
      const dz = z - s.position[2];
      if (dx * dx + dz * dz < minDist * minDist) {
        return false;
      }
    }

    for (let k = 0; k < allConvCorridorPts.length; k += 1) {
      const c = allConvCorridorPts[k]!;
      const minDist = c.halfW + corridorPad + radius;
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz < minDist * minDist) {
        return false;
      }
    }

    // Protect Trackside, Start Grid, Conveyor, Finish, and TV Overview camera sightlines
    const propTopY = groundYAt(x, z) + propHeight;
    for (let i = 0; i < sightlines.length; i += 1) {
      const seg = sightlines[i]!;
      const mountDist = Math.hypot(x - seg.from[0], z - seg.from[2]);
      if (mountDist < 4.5 + radius) {
        return false;
      }
      const closest = closestPointOnSegmentXZ(x, z, seg.from, seg.to);
      if (closest.distXZ < 3.4 + radius && propTopY >= closest.y - 1.4) {
        return false;
      }
    }

    return true;
  };

  const biomeScenery = buildBiomeSceneryAndLandmarks({
    theme,
    blueprint,
    circuitBiome,
    bounds,
    centerX,
    centerZ,
    backdropHalfX,
    backdropHalfZ,
    outerX,
    outerZ,
    startY,
    floorY,
    waterLevelY,
    sightlines,
    sceneryDensityScale,
    groundYAt,
    isClearSpot: isScenerySpotClear,
    regGeo,
    regMat,
    regInstanced,
  });
  group.add(biomeScenery.sceneryGroup, biomeScenery.landmarksGroup);

  // Circuit-side instanced flag/banner poles along clear trackside shoulders
  const bannerTargetCount = Math.max(4, Math.round(14 * sceneryDensityScale));
  const bannerSpots: Array<{ readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }> = [];
  const stepSample = Math.max(4, Math.floor(sampled.samples.length / bannerTargetCount));
  for (let i = 4; i < sampled.samples.length - 4 && bannerSpots.length < bannerTargetCount; i += stepSample) {
    const s = sampled.samples[i]!;
    const sign: 1 | -1 = bannerSpots.length % 2 === 0 ? 1 : -1;
    const offset = s.width * 0.5 + 3.2;
    const bx = s.position[0] + s.right[0] * sign * offset;
    const bz = s.position[2] + s.right[2] * sign * offset;
    if (!isScenerySpotClear(bx, bz, 0.9, 3.2)) continue;
    const gy = groundYAt(bx, bz);
    if (waterLevelY !== null && gy < waterLevelY + 0.35) continue;
    bannerSpots.push({
      x: bx,
      y: gy,
      z: bz,
      yaw: Math.atan2(s.tangent[0], s.tangent[2]),
    });
  }
  let bannerPoleInst: THREE.InstancedMesh | null = null;
  let bannerFlagInst: THREE.InstancedMesh | null = null;
  const bannerMaxCount = bannerSpots.length;
  if (bannerSpots.length > 0) {
    const poleGeo = regGeo(new THREE.CylinderGeometry(0.06, 0.08, 3.0, 6));
    const flagGeo = regGeo(new THREE.BoxGeometry(0.06, 0.85, 1.35));
    bannerPoleInst = regInstanced(
      new THREE.InstancedMesh(poleGeo, darkMetalMat, bannerSpots.length),
    );
    bannerFlagInst = regInstanced(
      new THREE.InstancedMesh(flagGeo, accentMat, bannerSpots.length),
    );
    bannerPoleInst.name = 'trackside-banner-poles';
    bannerFlagInst.name = 'trackside-banner-flags';
    dummyScale.set(1, 1, 1);
    for (let i = 0; i < bannerSpots.length; i += 1) {
      const bs = bannerSpots[i]!;
      dummyEuler.set(0, bs.yaw, 0);
      dummyQuat.setFromEuler(dummyEuler);
      dummyPos.set(bs.x, bs.y + 1.4, bs.z);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      bannerPoleInst.setMatrixAt(i, dummyMatrix);

      dummyPos.set(bs.x, bs.y + 2.45, bs.z);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
      bannerFlagInst.setMatrixAt(i, dummyMatrix);
    }
    bannerPoleInst.instanceMatrix.needsUpdate = true;
    bannerFlagInst.instanceMatrix.needsUpdate = true;
    group.add(bannerPoleInst, bannerFlagInst);
  }

  group.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      if (
        obj.name !== 'marble-spectator-crowd' &&
        obj.name !== 'biome-birds' &&
        obj.name !== 'biome-sailboats'
      ) {
        obj.computeBoundingSphere();
      }
    } else if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.frustumCulled = true;
    }
  });

  // =========================================================================
  // 4. ANIMATION STATE (ZERO PER-FRAME ALLOCATION)
  // =========================================================================
  let cheerTimer = 0;
  let cheerIntensity = 0;
  let disposed = false;

  const dummyQuatAnim = new THREE.Quaternion();
  const dummyScaleAnim = new THREE.Vector3(1, 1, 1);

  const triggerCheer = (intensity = 1.0, durationSec = 2.6): void => {
    cheerIntensity = Math.max(cheerIntensity, Math.min(1.6, intensity));
    cheerTimer = Math.max(cheerTimer, durationSec);
  };

  const update = (
    dt: number,
    elapsedSec: number,
    context?: StadiumDecorUpdateContext,
  ): void => {
    if (disposed) return;

    const safeDt = Math.max(0, Math.min(0.1, dt));
    if (cheerTimer > 0) {
      cheerTimer = Math.max(0, cheerTimer - safeDt);
      if (cheerTimer === 0) {
        cheerIntensity = 0;
      }
    }

    const boost = cheerTimer > 0 ? cheerIntensity * Math.min(1, cheerTimer / 0.5) : 0;

    const activeSpectators = Math.min(spectatorCount, spectatorMesh.count);
    for (let i = 0; i < activeSpectators; i += 1) {
      const wave = Math.sin(elapsedSec * (specSpeed[i]! + boost * 4.5) + specPhase[i]!);
      const jump = Math.max(0, wave) * (0.06 + boost * 0.32);
      dummyPos.set(specBaseX[i]!, specBaseY[i]! + jump, specBaseZ[i]!);
      dummyMatrix.compose(dummyPos, dummyQuatAnim, dummyScaleAnim);
      spectatorMesh.setMatrixAt(i, dummyMatrix);
    }
    spectatorMesh.instanceMatrix.needsUpdate = true;

    if (context?.phase === 'GRID_READY') {
      const countdown = context.countdownSec ?? 3;
      const litCount = Math.min(5, Math.max(1, Math.ceil((3.2 - countdown) * 1.8)));
      lightPodMat.color.set('#EF4444');
      lightPodMat.emissive.set('#EF4444');
      lightPodMat.emissiveIntensity = 1.25;
      for (let p = 0; p < startPodMeshes.length; p += 1) {
        startPodMeshes[p]!.visible = p < litCount;
      }
    } else if (context?.phase === 'RACING_10_LAPS' || context?.phase === 'QUALIFYING_SPRINT') {
      lightPodMat.color.set('#22C55E');
      lightPodMat.emissive.set('#16A34A');
      lightPodMat.emissiveIntensity = 0.85;
      for (const pod of startPodMeshes) {
        pod.visible = true;
      }
    } else {
      lightPodMat.color.set('#334155');
      lightPodMat.emissive.set('#0F172A');
      lightPodMat.emissiveIntensity = 0.2;
      for (const pod of startPodMeshes) {
        pod.visible = true;
      }
    }

    biomeScenery.update(elapsedSec);
  };

  update(0, 0);

  const setSceneryDensityScale = (nextScale: number): void => {
    if (disposed) return;
    const clamped = Math.max(0.25, Math.min(1.0, nextScale));
    const ratio = Math.min(1.0, clamped / sceneryDensityScale);
    biomeScenery.setDensityScale(clamped);
    if (spectatorCount > 0) {
      spectatorMesh.count = Math.max(
        1,
        Math.min(spectatorCount, Math.round(spectatorCount * ratio)),
      );
    }
    if (bannerMaxCount > 0) {
      const scaledBanners = Math.max(
        1,
        Math.min(bannerMaxCount, Math.round(bannerMaxCount * ratio)),
      );
      if (bannerPoleInst) bannerPoleInst.count = scaledBanners;
      if (bannerFlagInst) bannerFlagInst.count = scaledBanners;
    }
  };

  return {
    group,
    spectatorCount,
    spectatorMesh,
    setSceneryDensityScale,
    triggerCheer,
    update,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const im of instancedMeshes) {
        im.dispose();
      }
      for (const geo of geometries) {
        geo.dispose();
      }
      for (const mat of materials) {
        for (const value of Object.values(mat as unknown as Record<string, unknown>)) {
          if (value && typeof value === 'object' && 'dispose' in value) {
            const tex = value as { isTexture?: boolean; dispose?: () => void };
            if (tex.isTexture && typeof tex.dispose === 'function') {
              tex.dispose();
            }
          }
        }
        mat.dispose();
      }
      group.clear();
    },
  };
}
