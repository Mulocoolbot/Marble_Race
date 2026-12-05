import * as THREE from 'three';
import type { StadiumThemeConfig } from './stadiumThemes';
import { samplePointAtT } from './trackSpline';
import type { SampledTrackData, TrackBlueprint } from './trackTypes';

export interface StadiumDecorUpdateContext {
  readonly phase?: string;
  readonly countdownSec?: number;
}

export interface BuiltStadiumDecor {
  readonly group: THREE.Group;
  readonly spectatorCount: number;
  readonly spectatorMesh: THREE.InstancedMesh;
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
): BuiltStadiumDecor {
  const group = new THREE.Group();
  group.name = `stadium-decor-${theme.id}`;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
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
        if (isFootprintClear(candBox, true)) {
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
  const pitSupportH = Math.max(4, pitDeckY - floorY);

  const pitPad = new THREE.Mesh(regGeo(new THREE.BoxGeometry(6.8, 0.45, 16.5)), concreteMat);
  pitPad.position.set(pitX, pitDeckY, pitZ);
  pitComplex.add(pitPad);

  const pierGeo = regGeo(new THREE.BoxGeometry(1.1, pitSupportH, 1.1));
  for (const dz of [-6, 0, 6]) {
    const pier = new THREE.Mesh(pierGeo, darkMetalMat);
    pier.position.set(pitX, floorY + pitSupportH * 0.5, pitZ + dz);
    pitComplex.add(pier);
  }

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
  for (let b = 0; b < 4; b += 1) {
    const bayDoor = new THREE.Mesh(bayDoorGeo, darkMetalMat);
    bayDoor.position.set(pitX - pitSide * 0.87, pitDeckY + 1.15, pitZ - 5.25 + b * 3.5);
    pitComplex.add(bayDoor);
  }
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

  const towerH = Math.max(12, pitDeckY - floorY + 8.5);
  const towerShaft = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.1, towerH, 2.1)), darkMetalMat);
  towerShaft.position.set(towerX, floorY + towerH * 0.5, towerZ);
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
  towerCrown.position.set(towerX, floorY + towerH + 0.35, towerZ);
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
  ): boolean => {
    const angleY = Math.atan2(lookX - cx, lookZ - cz);
    const standW = cols * STAND_COL_SPACING + 1.2;
    const standD = rows * STAND_STEP_WIDTH + 1.2;
    const box = computeRotatedAabbXZ(cx, cz, standW + 0.4, standD + 0.6, angleY, 0.45);
    if (!isFootprintClear(box, true)) {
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

  for (let standIdx = 0; standIdx < stands.length; standIdx += 1) {
    const st = stands[standIdx]!;
    const standGroup = new THREE.Group();
    standGroup.name = `spectator-grandstand-${standIdx}`;
    standGroup.position.set(st.cx, st.cy, st.cz);
    const angleY = Math.atan2(st.lookX - st.cx, st.lookZ - st.cz);
    standGroup.rotation.y = angleY;

    const standW = st.cols * STAND_COL_SPACING + 1.2;
    const standD = st.rows * STAND_STEP_WIDTH + 1.2;
    const standSupportH = Math.max(3.5, st.cy - floorY);

    const baseSlab = new THREE.Mesh(regGeo(new THREE.BoxGeometry(standW, 0.5, standD)), concreteMat);
    baseSlab.position.set(0, -0.25, 0);
    standGroup.add(baseSlab);

    const legGeo = regGeo(new THREE.BoxGeometry(0.75, standSupportH, 0.75));
    for (const lx of [-standW * 0.4, standW * 0.4]) {
      const leg = new THREE.Mesh(legGeo, darkMetalMat);
      leg.position.set(lx, -standSupportH * 0.5 - 0.5, 0);
      standGroup.add(leg);
    }

    const frontBanner = new THREE.Mesh(
      regGeo(new THREE.BoxGeometry(standW + 0.04, 0.52, 0.22)),
      accentMat,
    );
    frontBanner.position.set(0, 0.28, standD * 0.5 + 0.12);
    standGroup.add(frontBanner);

    const sinA = Math.sin(angleY);
    const cosA = Math.cos(angleY);

    for (let r = 0; r < st.rows; r += 1) {
      const tierY = 0.35 + r * 0.42;
      const tierLocalZ = standD * 0.5 - 0.8 - r * STAND_STEP_WIDTH;

      const stepMesh = new THREE.Mesh(
        regGeo(new THREE.BoxGeometry(standW - 0.4, 0.34, STAND_STEP_WIDTH - 0.02)),
        deckMat,
      );
      stepMesh.position.set(0, tierY - 0.17, tierLocalZ);
      standGroup.add(stepMesh);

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

    group.add(standGroup);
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
  const spectatorMesh = new THREE.InstancedMesh(specGeo, specMat, spectatorCount);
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
  // 3. PROCEDURAL LOW-POLY REGIONAL LANDMARKS (OUTER SKYLINE RING — 6 THEMES)
  // =========================================================================
  const landmarksGroup = new THREE.Group();
  landmarksGroup.name = 'regional-landmarks';

  const perimeterSpots: readonly [number, number][] = [
    [centerX - outerX, centerZ - backdropHalfZ * 0.55],
    [centerX + outerX, centerZ - backdropHalfZ * 0.55],
    [centerX - outerX, centerZ + backdropHalfZ * 0.55],
    [centerX + outerX, centerZ + backdropHalfZ * 0.55],
    [centerX - backdropHalfX * 0.65, centerZ + outerZ],
    [centerX + backdropHalfX * 0.65, centerZ + outerZ],
  ];

  let blimpGroup: THREE.Group | null = null;
  const searchlightBeams: THREE.Mesh[] = [];

  if (theme.id === 'africa') {
    const sandstoneMat = regMat(new THREE.MeshStandardMaterial({ color: '#D97706', roughness: 0.85 }));
    const terracottaMat = regMat(new THREE.MeshStandardMaterial({ color: '#B45309', roughness: 0.82 }));
    const trunkMat = regMat(new THREE.MeshStandardMaterial({ color: '#5C3A21', roughness: 0.9 }));
    const canopyMat = regMat(new THREE.MeshStandardMaterial({ color: '#4D7C0F', roughness: 0.8 }));

    for (let i = 0; i < 2; i += 1) {
      const [px, pz] = perimeterSpots[i]!;
      const pyr = new THREE.Mesh(regGeo(new THREE.ConeGeometry(11, 16, 4)), sandstoneMat);
      pyr.position.set(px, floorY + 8, pz);
      pyr.rotation.y = Math.PI * 0.25;
      landmarksGroup.add(pyr);
    }
    for (let i = 2; i < perimeterSpots.length; i += 1) {
      const [tx, tz] = perimeterSpots[i]!;
      const trunk = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.45, 0.7, 7, 7)), trunkMat);
      trunk.position.set(tx, floorY + 3.5, tz);
      const canopy = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(4.8, 2.2, 1.4, 9)), canopyMat);
      canopy.position.set(tx, floorY + 7.7, tz);
      landmarksGroup.add(trunk, canopy);
    }
    const archL = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.2, 9, 2.2)), terracottaMat);
    archL.position.set(centerX - 6, floorY + 4.5, centerZ + outerZ);
    const archR = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.2, 9, 2.2)), terracottaMat);
    archR.position.set(centerX + 6, floorY + 4.5, centerZ + outerZ);
    const archTop = new THREE.Mesh(regGeo(new THREE.BoxGeometry(15, 2.2, 2.6)), terracottaMat);
    archTop.position.set(centerX, floorY + 10.1, centerZ + outerZ);
    landmarksGroup.add(archL, archR, archTop);
  } else if (theme.id === 'americas_oceania') {
    const mesaMat = regMat(new THREE.MeshStandardMaterial({ color: '#C2410C', roughness: 0.86 }));
    const palmMat = regMat(new THREE.MeshStandardMaterial({ color: '#15803D', roughness: 0.75 }));
    const trunkMat = regMat(new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.88 }));
    const sailMat = regMat(new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.35 }));

    for (let i = 0; i < 2; i += 1) {
      const [mx, mz] = perimeterSpots[i]!;
      const mesa = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(7, 10, 14, 7)), mesaMat);
      mesa.position.set(mx, floorY + 7, mz);
      landmarksGroup.add(mesa);
    }
    for (let i = 2; i < 4; i += 1) {
      const [px, pz] = perimeterSpots[i]!;
      const trunk = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.35, 0.55, 8.5, 7)), trunkMat);
      trunk.position.set(px, floorY + 4.25, pz);
      const fronds = new THREE.Mesh(regGeo(new THREE.ConeGeometry(3.8, 2.4, 7)), palmMat);
      fronds.position.set(px, floorY + 9.7, pz);
      landmarksGroup.add(trunk, fronds);
    }
    for (let s = 0; s < 3; s += 1) {
      const sailH = 13 - s * 2;
      const sail = new THREE.Mesh(regGeo(new THREE.ConeGeometry(4.2, sailH, 4)), sailMat);
      sail.position.set(centerX + (s - 1) * 5.5, floorY + sailH * 0.5, centerZ + outerZ);
      sail.scale.set(0.45, 1, 1.3);
      landmarksGroup.add(sail);
    }
  } else if (theme.id === 'asia') {
    const vermilionMat = regMat(new THREE.MeshStandardMaterial({ color: '#DC2626', roughness: 0.45 }));
    const skyTowerMat = regMat(new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.35, metalness: 0.6 }));
    const neonMat = regMat(
      new THREE.MeshStandardMaterial({
        color: '#38BDF8',
        emissive: '#0EA5E9',
        emissiveIntensity: 0.85,
      }),
    );

    const [pgX, pgZ] = perimeterSpots[0]!;
    for (let tier = 0; tier < 3; tier += 1) {
      const body = new THREE.Mesh(
        regGeo(new THREE.BoxGeometry(5.2 - tier * 1.1, 3.0, 5.2 - tier * 1.1)),
        vermilionMat,
      );
      body.position.set(pgX, floorY + 1.5 + tier * 3.8, pgZ);
      const roof = new THREE.Mesh(
        regGeo(new THREE.ConeGeometry(4.8 - tier * 1.0, 1.5, 4)),
        darkMetalMat,
      );
      roof.position.set(pgX, floorY + 3.75 + tier * 3.8, pgZ);
      roof.rotation.y = Math.PI * 0.25;
      landmarksGroup.add(body, roof);
    }

    for (let i = 1; i < perimeterSpots.length; i += 1) {
      const [sx, sz] = perimeterSpots[i]!;
      const h = 18 + (i % 3) * 7;
      const bldg = new THREE.Mesh(regGeo(new THREE.BoxGeometry(6.5, h, 6.5)), skyTowerMat);
      bldg.position.set(sx, floorY + h * 0.5, sz);
      const band = new THREE.Mesh(regGeo(new THREE.BoxGeometry(6.7, 0.7, 6.7)), neonMat);
      band.position.set(sx, floorY + h * 0.78, sz);
      landmarksGroup.add(bldg, band);
    }
  } else if (theme.id === 'europe') {
    const alpineMat = regMat(new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.85 }));
    const snowMat = regMat(new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.5 }));
    const pineMat = regMat(new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.82 }));

    for (let i = 0; i < 3; i += 1) {
      const [ax, az] = perimeterSpots[i]!;
      const peak = new THREE.Mesh(regGeo(new THREE.ConeGeometry(12, 22, 6)), alpineMat);
      peak.position.set(ax, floorY + 11, az);
      const snowCap = new THREE.Mesh(regGeo(new THREE.ConeGeometry(4.4, 8.2, 6)), snowMat);
      snowCap.position.set(ax, floorY + 18.6, az);
      landmarksGroup.add(peak, snowCap);
    }
    for (let i = 3; i < perimeterSpots.length; i += 1) {
      const [tx, tz] = perimeterSpots[i]!;
      const tree = new THREE.Mesh(regGeo(new THREE.ConeGeometry(2.2, 9, 7)), pineMat);
      tree.position.set(tx, floorY + 4.5, tz);
      landmarksGroup.add(tree);
    }
  } else if (theme.id === 'playoff') {
    const trussMat = regMat(new THREE.MeshStandardMaterial({ color: '#EA580C', roughness: 0.4, metalness: 0.5 }));
    const beamMat = regMat(
      new THREE.MeshBasicMaterial({
        color: '#FEF08A',
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
    );

    const beamGeo = regGeo(new THREE.CylinderGeometry(5.8, 0.85, 28, 12, 1, true));
    for (let i = 0; i < 4; i += 1) {
      const [px, pz] = perimeterSpots[i]!;
      const pylon = new THREE.Mesh(regGeo(new THREE.BoxGeometry(1.6, 22, 1.6)), trussMat);
      pylon.position.set(px, floorY + 11, pz);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(px, floorY + 36, pz);
      beam.rotation.x = pz > centerZ ? -0.18 : 0.18;
      landmarksGroup.add(pylon, beam);
      searchlightBeams.push(beam);
    }
  } else {
    const goldMat = regMat(
      new THREE.MeshStandardMaterial({
        color: '#FACC15',
        emissive: '#CA8A04',
        emissiveIntensity: 0.35,
        roughness: 0.25,
        metalness: 0.8,
      }),
    );
    const beamMat = regMat(
      new THREE.MeshBasicMaterial({
        color: '#FDE68A',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }),
    );

    const beamGeo = regGeo(new THREE.CylinderGeometry(6.4, 0.9, 30, 14, 1, true));
    for (let i = 0; i < 4; i += 1) {
      const [sx, sz] = perimeterSpots[i]!;
      const pillar = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(1.0, 1.4, 24, 10)), goldMat);
      pillar.position.set(sx, floorY + 12, sz);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(sx, floorY + 39, sz);
      beam.rotation.x = sz > centerZ ? -0.18 : 0.18;
      landmarksGroup.add(pillar, beam);
      searchlightBeams.push(beam);
    }

    const [tx, tz] = perimeterSpots[4]!;
    const plinth = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(3.2, 3.8, 5, 12)), darkMetalMat);
    plinth.position.set(tx, floorY + 2.5, tz);
    const cup = new THREE.Mesh(regGeo(new THREE.SphereGeometry(3.4, 14, 10)), goldMat);
    cup.position.set(tx, floorY + 8.5, tz);
    landmarksGroup.add(plinth, cup);

    blimpGroup = new THREE.Group();
    blimpGroup.name = 'championship-blimp';
    const hull = new THREE.Mesh(regGeo(new THREE.SphereGeometry(3.4, 16, 12)), whiteMat);
    hull.scale.set(1, 0.72, 2.35);
    const gondola = new THREE.Mesh(regGeo(new THREE.BoxGeometry(1.4, 0.9, 3.6)), darkMetalMat);
    gondola.position.set(0, -2.85, 0);
    const finStripe = new THREE.Mesh(regGeo(new THREE.BoxGeometry(3.8, 0.5, 6.2)), goldMat);
    finStripe.position.set(0, 0.1, -1.2);
    blimpGroup.add(hull, gondola, finStripe);
    const blimpBaseY = Math.max(startY + 26, bounds.max[1] + 24, floorY + 46);
    blimpGroup.position.set(centerX, blimpBaseY, centerZ);
    landmarksGroup.add(blimpGroup);
  }

  group.add(landmarksGroup);

  // =========================================================================
  // 4. ANIMATION STATE (ZERO PER-FRAME ALLOCATION)
  // =========================================================================
  let cheerTimer = 0;
  let cheerIntensity = 0;
  let disposed = false;

  const blimpAltitudeY = Math.max(startY + 26, bounds.max[1] + 24, floorY + 46);
  const blimpRx = Math.min(backdropHalfX * 0.55, spanX * 0.45);
  const blimpRz = Math.min(backdropHalfZ * 0.55, spanZ * 0.45);

  const dummyMatrix = new THREE.Matrix4();
  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3(1, 1, 1);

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

    for (let i = 0; i < spectatorCount; i += 1) {
      const wave = Math.sin(elapsedSec * (specSpeed[i]! + boost * 4.5) + specPhase[i]!);
      const jump = Math.max(0, wave) * (0.06 + boost * 0.32);
      dummyPos.set(specBaseX[i]!, specBaseY[i]! + jump, specBaseZ[i]!);
      dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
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

  update(0, 0);

  return {
    group,
    spectatorCount,
    spectatorMesh,
    triggerCheer,
    update,
    dispose() {
      if (disposed) return;
      disposed = true;
      spectatorMesh.dispose();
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
