import * as THREE from 'three';
import type { Country, CountryCode, FlagColors } from '../types/tournament';
import {
  createMarbleMesh,
  preloadCountryFlagTextures,
  type BuiltMarbleMesh,
} from './marbleFactory';

export type PodiumCameraMode = 'orbit' | 'cinematic_ceremony';

export interface PodiumWinnerEntry {
  readonly rank: 1 | 2 | 3;
  readonly countryCode: CountryCode;
  readonly iso2?: string;
  readonly countryName: string;
  readonly racerName?: string;
  readonly flagColors: FlagColors;
  readonly marblePattern: Country['marblePattern'];
  readonly points: number;
  readonly finishTimeLabel?: string;
}

export interface PodiumStageOptions {
  readonly enableSpotlights?: boolean;
}

export interface PodiumSceneOptions {
  readonly container: HTMLElement;
  readonly winners: readonly PodiumWinnerEntry[];
  readonly cameraMode?: PodiumCameraMode;
  readonly enableSpotlights?: boolean;
  readonly onError?: (message: string) => void;
  readonly rendererFactory?: (width: number, height: number) => THREE.WebGLRenderer;
}

export interface PodiumSceneController {
  resize(width: number, height: number): void;
  isDisposed(): boolean;
  dispose(): void;
}

export interface BuiltPodiumStage {
  readonly group: THREE.Group;
  readonly podiumTopYByRank: Readonly<Record<1 | 2 | 3, number>>;
  readonly marbleMeshes: readonly THREE.Mesh[];
  update(dt: number, elapsedSec: number): void;
  dispose(): void;
}

const PODIUM_SPECS: Readonly<
  Record<
    1 | 2 | 3,
    {
      readonly x: number;
      readonly height: number;
      readonly width: number;
      readonly depth: number;
      readonly trimColor: string;
      readonly marbleRadius: number;
    }
  >
> = {
  1: {
    x: 0,
    height: 2.1,
    width: 1.85,
    depth: 1.65,
    trimColor: '#FACC15',
    marbleRadius: 0.56,
  },
  2: {
    x: -2.15,
    height: 1.45,
    width: 1.65,
    depth: 1.5,
    trimColor: '#E2E8F0',
    marbleRadius: 0.46,
  },
  3: {
    x: 2.15,
    height: 1.05,
    width: 1.65,
    depth: 1.5,
    trimColor: '#D97706',
    marbleRadius: 0.46,
  },
};

const FIREWORK_COUNT = 180;
const CONFETTI_COUNT = 90;

export function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ??
      canvas.getContext('webgl') ??
      canvas.getContext('experimental-webgl');
    if (gl === null) {
      return false;
    }
    const ext = (
      gl as { getExtension?: (name: string) => { loseContext?: () => void } | null }
    ).getExtension?.('WEBGL_lose_context');
    ext?.loseContext?.();
    return true;
  } catch {
    return false;
  }
}

function createRankPlaqueTexture(
  rank: 1 | 2 | 3,
  code: CountryCode,
  accentHex: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) {
    return null;
  }

  ctx.fillStyle = '#0D1016';
  ctx.fillRect(0, 0, 256, 128);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 256, 12);

  ctx.fillStyle = '#E10600';
  ctx.fillRect(0, 118, 256, 10);

  ctx.fillStyle = rank === 1 ? '#FACC15' : '#F4F6FA';
  ctx.font = 'bold 52px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${rank}`, 128, 52);

  ctx.fillStyle = '#9BA5B7';
  ctx.font = 'bold 26px monospace';
  ctx.fillText(code, 128, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface PodiumCameraPose {
  readonly position: readonly [number, number, number];
  readonly lookAt: readonly [number, number, number];
  readonly phase: 'dolly_in' | 'low_angle_sweep' | 'orbit_showcase';
}

export function evaluatePodiumCameraPose(
  tSec: number,
  mode: PodiumCameraMode = 'cinematic_ceremony',
  reducedMotion = false,
): PodiumCameraPose {
  if (reducedMotion) {
    const orbitAngle = 0.22;
    const radius = 8.4;
    return {
      position: [Math.sin(orbitAngle) * radius, 3.45, Math.cos(orbitAngle) * radius],
      lookAt: [0, 1.9, 0],
      phase: 'orbit_showcase',
    };
  }

  if (mode === 'orbit') {
    const orbitAngle = Math.sin(tSec * 0.28) * 0.68;
    const radius = 8.4;
    const camY = 3.45 + Math.sin(tSec * 0.42) * 0.32;
    return {
      position: [Math.sin(orbitAngle) * radius, camY, Math.cos(orbitAngle) * radius],
      lookAt: [0, 1.85, 0],
      phase: 'orbit_showcase',
    };
  }

  const t = Math.max(0, tSec);
  if (t < 3.5) {
    const u = Math.min(1, t / 3.5);
    const ease = 1 - Math.pow(1 - u, 3);
    return {
      position: [0, 5.2 + (2.9 - 5.2) * ease, 13.5 + (7.6 - 13.5) * ease],
      lookAt: [0, 2.15, 0],
      phase: 'dolly_in',
    };
  }

  if (t < 7.5) {
    const u = (t - 3.5) / 4.0;
    const smooth = u * u * (3 - 2 * u);
    const x = -4.2 + 8.4 * smooth;
    const y = 1.55 + 0.65 * Math.sin(smooth * Math.PI * 0.7);
    const z = 6.3 + 0.55 * Math.sin(smooth * Math.PI);
    return {
      position: [x, y, z],
      lookAt: [0, 2.25, 0],
      phase: 'low_angle_sweep',
    };
  }

  const orbitT = t - 7.5;
  const startAngle = Math.atan2(4.2, 6.3);
  const angle = startAngle + Math.sin(orbitT * 0.35) * 0.85 + orbitT * 0.14;
  const radius = 8.1;
  const camY = 3.15 + Math.sin(orbitT * 0.48) * 0.35;
  return {
    position: [Math.sin(angle) * radius, camY, Math.cos(angle) * radius],
    lookAt: [0, 1.95, 0],
    phase: 'orbit_showcase',
  };
}

export function buildPodiumStageGroup(
  winners: readonly PodiumWinnerEntry[],
  stageOptions: PodiumStageOptions = {},
): BuiltPodiumStage {
  const group = new THREE.Group();
  group.name = 'world-champion-podium-stage';

  void preloadCountryFlagTextures(
    winners.map((w) => w.countryCode),
    800,
  );

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const lights: THREE.Light[] = [];
  const builtMarbles: BuiltMarbleMesh[] = [];

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // 1. Stadium lighting
  const hemiLight = new THREE.HemisphereLight('#E2E8F0', '#0A0C10', 1.15);
  const keyLight = new THREE.DirectionalLight('#FFFFFF', 1.8);
  keyLight.position.set(5, 9, 7);
  const rimLight = new THREE.DirectionalLight('#E10600', 0.9);
  rimLight.position.set(-6, 5, -5);
  const championGlow = new THREE.PointLight('#FACC15', 2.4, 12, 1.5);
  championGlow.position.set(0, 4.4, 1.5);
  lights.push(hemiLight, keyLight, rimLight, championGlow);
  group.add(hemiLight, keyLight, rimLight, championGlow);

  // 2. MotoGP circular night stage deck + red rim accent + backdrop arch
  const stageFloor = new THREE.Mesh(
    regGeo(new THREE.CylinderGeometry(5.8, 6.2, 0.36, 48)),
    regMat(
      new THREE.MeshStandardMaterial({
        color: '#11141B',
        roughness: 0.45,
        metalness: 0.35,
      }),
    ),
  );
  stageFloor.position.y = -0.18;
  group.add(stageFloor);

  const outerRim = new THREE.Mesh(
    regGeo(new THREE.TorusGeometry(5.85, 0.08, 12, 64)),
    regMat(
      new THREE.MeshStandardMaterial({
        color: '#E10600',
        emissive: '#991B1B',
        emissiveIntensity: 0.65,
        roughness: 0.3,
      }),
    ),
  );
  outerRim.rotation.x = Math.PI / 2;
  outerRim.position.y = 0.02;
  group.add(outerRim);

  const innerRing = new THREE.Mesh(
    regGeo(new THREE.RingGeometry(3.7, 3.85, 48)),
    regMat(
      new THREE.MeshBasicMaterial({
        color: '#F4F6FA',
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
      }),
    ),
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.015;
  group.add(innerRing);

  // Backdrop gantry arch behind podium
  const pillarGeo = regGeo(new THREE.BoxGeometry(0.28, 4.6, 0.28));
  const gantryMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#1F2633',
      roughness: 0.4,
      metalness: 0.6,
    }),
  );
  const gantryAccentMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#E10600',
      emissive: '#7F1D1D',
      emissiveIntensity: 0.5,
      roughness: 0.3,
    }),
  );
  const leftPillar = new THREE.Mesh(pillarGeo, gantryMat);
  leftPillar.position.set(-3.7, 2.3, -1.75);
  const rightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  rightPillar.position.set(3.7, 2.3, -1.75);
  const headerBar = new THREE.Mesh(
    regGeo(new THREE.BoxGeometry(7.9, 0.36, 0.34)),
    gantryAccentMat,
  );
  headerBar.position.set(0, 4.5, -1.75);
  group.add(leftPillar, rightPillar, headerBar);

  // Rotating stadium spotlight beams mounted on gantry corners
  const beamGeo = regGeo(new THREE.ConeGeometry(1.55, 8.8, 24, 1, true));
  beamGeo.translate(0, -4.4, 0);
  const leftBeamMat = regMat(
    new THREE.MeshBasicMaterial({
      color: '#FEF3C7',
      transparent: true,
      opacity: 0.13,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const rightBeamMat = regMat(
    new THREE.MeshBasicMaterial({
      color: '#FCA5A5',
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const leftBeam = new THREE.Mesh(beamGeo, leftBeamMat);
  leftBeam.name = 'podium-spotlight-beam-left';
  leftBeam.position.set(-3.6, 4.7, -1.55);
  leftBeam.rotation.set(0.38, 0, 0.34);

  const rightBeam = new THREE.Mesh(beamGeo, rightBeamMat);
  rightBeam.name = 'podium-spotlight-beam-right';
  rightBeam.position.set(3.6, 4.7, -1.55);
  rightBeam.rotation.set(0.38, 0, -0.34);
  group.add(leftBeam, rightBeam);

  let leftSpot: THREE.SpotLight | null = null;
  let rightSpot: THREE.SpotLight | null = null;
  if (stageOptions.enableSpotlights) {
    leftSpot = new THREE.SpotLight('#FEF3C7', 22, 22, Math.PI / 5, 0.55, 1.2);
    leftSpot.position.set(-4.0, 6.2, 2.2);
    leftSpot.target.position.set(0, 1.8, 0);
    rightSpot = new THREE.SpotLight('#FCA5A5', 18, 22, Math.PI / 5, 0.55, 1.2);
    rightSpot.position.set(4.0, 6.2, 2.2);
    rightSpot.target.position.set(0, 1.8, 0);
    lights.push(leftSpot, rightSpot);
    group.add(leftSpot, leftSpot.target, rightSpot, rightSpot.target);
  }

  // 3. Stepped podium blocks + 3 Winner Marbles
  const bodyMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#171B24',
      roughness: 0.38,
      metalness: 0.48,
    }),
  );

  const podiumTopYByRank: Record<1 | 2 | 3, number> = {
    1: PODIUM_SPECS[1].height,
    2: PODIUM_SPECS[2].height,
    3: PODIUM_SPECS[3].height,
  };

  const marbleEntries: Array<{
    readonly rank: 1 | 2 | 3;
    readonly mesh: THREE.Mesh;
    readonly baseY: number;
  }> = [];

  for (const rank of [1, 2, 3] as const) {
    const spec = PODIUM_SPECS[rank];
    const winner = winners.find((w) => w.rank === rank);

    const block = new THREE.Mesh(
      regGeo(new THREE.BoxGeometry(spec.width, spec.height, spec.depth)),
      bodyMat,
    );
    block.position.set(spec.x, spec.height * 0.5, 0);
    group.add(block);

    const trimMat = regMat(
      new THREE.MeshStandardMaterial({
        color: spec.trimColor,
        emissive: spec.trimColor,
        emissiveIntensity: rank === 1 ? 0.35 : 0.16,
        roughness: 0.22,
        metalness: 0.8,
      }),
    );
    const cap = new THREE.Mesh(
      regGeo(new THREE.BoxGeometry(spec.width + 0.08, 0.11, spec.depth + 0.08)),
      trimMat,
    );
    cap.position.set(spec.x, spec.height - 0.04, 0);
    group.add(cap);

    const cradleRing = new THREE.Mesh(
      regGeo(new THREE.TorusGeometry(spec.marbleRadius * 0.72, 0.045, 10, 32)),
      trimMat,
    );
    cradleRing.rotation.x = Math.PI / 2;
    cradleRing.position.set(spec.x, spec.height + 0.04, 0);
    group.add(cradleRing);

    const plaqueTex = createRankPlaqueTexture(
      rank,
      winner?.countryCode ?? `P${rank}`,
      spec.trimColor,
    );
    if (plaqueTex) {
      textures.push(plaqueTex);
    }
    const plaqueMat = regMat(
      new THREE.MeshStandardMaterial({
        color: plaqueTex ? '#FFFFFF' : spec.trimColor,
        map: plaqueTex,
        roughness: 0.35,
      }),
    );
    const plaque = new THREE.Mesh(
      regGeo(new THREE.PlaneGeometry(spec.width * 0.78, Math.min(0.86, spec.height * 0.58))),
      plaqueMat,
    );
    plaque.position.set(spec.x, spec.height * 0.52, spec.depth * 0.5 + 0.015);
    group.add(plaque);

    if (winner) {
      const builtMarble = createMarbleMesh(
        {
          code: winner.countryCode,
          iso2: winner.iso2,
          flagColors: winner.flagColors,
          marblePattern: winner.marblePattern,
        },
        spec.marbleRadius,
      );
      const baseY = spec.height + spec.marbleRadius + 0.04;
      builtMarble.mesh.position.set(spec.x, baseY, 0);
      // Face camera initially so country flag center is visible
      builtMarble.mesh.rotation.y = -Math.PI * 0.5;
      group.add(builtMarble.mesh);
      builtMarbles.push(builtMarble);
      marbleEntries.push({ rank, mesh: builtMarble.mesh, baseY });
    }
  }

  // 4. Pooled Fireworks & Confetti tinted in World Champion flag colors
  const champion = winners.find((w) => w.rank === 1) ?? winners[0];
  const championColors = champion?.flagColors ?? ['#E10600', '#F4F6FA'];
  const paletteColors: THREE.Color[] = [
    new THREE.Color(championColors[0]),
    new THREE.Color(championColors[1]),
    new THREE.Color(championColors[2] ?? '#FACC15'),
    new THREE.Color('#FACC15'),
  ];

  // 4a. Fireworks (THREE.Points)
  const fwPositions = new Float32Array(FIREWORK_COUNT * 3);
  const fwColors = new Float32Array(FIREWORK_COUNT * 3);
  const fwVelocities = new Float32Array(FIREWORK_COUNT * 3);
  const fwAges = new Float32Array(FIREWORK_COUNT);
  const fwLifetimes = new Float32Array(FIREWORK_COUNT);

  let rngState = 0x13579bdf;
  const nextRand = (): number => {
    rngState ^= rngState << 13;
    rngState ^= rngState >>> 17;
    rngState ^= rngState << 5;
    return (rngState >>> 0) / 4294967296;
  };

  const burstOrigins = [
    [-2.4, 4.4, -1.0],
    [0.0, 5.1, -1.2],
    [2.4, 4.3, -1.0],
  ] as const;

  const resetFireworkSlot = (i: number, initialPhase: boolean): void => {
    const origin = burstOrigins[i % burstOrigins.length]!;
    const theta = nextRand() * Math.PI * 2;
    const phi = Math.acos(2 * nextRand() - 1);
    const speed = 1.4 + nextRand() * 2.6;

    const i3 = i * 3;
    fwPositions[i3] = origin[0];
    fwPositions[i3 + 1] = origin[1];
    fwPositions[i3 + 2] = origin[2];

    fwVelocities[i3] = Math.sin(phi) * Math.cos(theta) * speed;
    fwVelocities[i3 + 1] = Math.cos(phi) * speed + 0.8;
    fwVelocities[i3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;

    const col = paletteColors[i % paletteColors.length]!;
    fwColors[i3] = col.r;
    fwColors[i3 + 1] = col.g;
    fwColors[i3 + 2] = col.b;

    const life = 1.1 + nextRand() * 0.9;
    fwLifetimes[i] = life;
    fwAges[i] = initialPhase ? nextRand() * life : 0;
  };

  for (let i = 0; i < FIREWORK_COUNT; i += 1) {
    resetFireworkSlot(i, true);
  }

  const fwGeo = regGeo(new THREE.BufferGeometry());
  const fwPosAttr = new THREE.BufferAttribute(fwPositions, 3);
  fwPosAttr.setUsage(THREE.DynamicDrawUsage);
  const fwColAttr = new THREE.BufferAttribute(fwColors, 3);
  fwColAttr.setUsage(THREE.DynamicDrawUsage);
  fwGeo.setAttribute('position', fwPosAttr);
  fwGeo.setAttribute('color', fwColAttr);

  const fwMat = regMat(
    new THREE.PointsMaterial({
      size: 0.16,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const fireworksPoints = new THREE.Points(fwGeo, fwMat);
  fireworksPoints.name = 'podium-fireworks';
  group.add(fireworksPoints);

  // 4b. Confetti (InstancedMesh)
  const confettiGeo = regGeo(new THREE.PlaneGeometry(0.14, 0.08));
  const confettiMat = regMat(
    new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      side: THREE.DoubleSide,
    }),
  );
  const confettiInstanced = new THREE.InstancedMesh(confettiGeo, confettiMat, CONFETTI_COUNT);
  confettiInstanced.name = 'podium-confetti';

  const confX = new Float32Array(CONFETTI_COUNT);
  const confY = new Float32Array(CONFETTI_COUNT);
  const confZ = new Float32Array(CONFETTI_COUNT);
  const confFall = new Float32Array(CONFETTI_COUNT);
  const confSpin = new Float32Array(CONFETTI_COUNT);
  const confPhase = new Float32Array(CONFETTI_COUNT);

  const dummyPos = new THREE.Vector3();
  const dummyEuler = new THREE.Euler();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3(1, 1, 1);
  const dummyMat = new THREE.Matrix4();

  for (let i = 0; i < CONFETTI_COUNT; i += 1) {
    confX[i] = (nextRand() - 0.5) * 8.2;
    confY[i] = 0.6 + nextRand() * 5.6;
    confZ[i] = (nextRand() - 0.5) * 4.2;
    confFall[i] = 0.9 + nextRand() * 1.1;
    confSpin[i] = 2.0 + nextRand() * 4.5;
    confPhase[i] = nextRand() * Math.PI * 2;
    confettiInstanced.setColorAt(i, paletteColors[i % paletteColors.length]!);
  }
  if (confettiInstanced.instanceColor) {
    confettiInstanced.instanceColor.needsUpdate = true;
  }
  group.add(confettiInstanced);

  let stageDisposed = false;

  const update = (dt: number, elapsedSec: number): void => {
    if (stageDisposed) return;
    const safeDt = Math.max(0, Math.min(0.1, dt));

    for (const m of marbleEntries) {
      m.mesh.rotation.y += safeDt * (m.rank === 1 ? 0.85 : 0.55);
      if (m.rank === 1) {
        m.mesh.position.y = m.baseY + Math.sin(elapsedSec * 2.4) * 0.05;
      }
    }

    // Sweep stadium spotlights across the podium
    leftBeam.rotation.z = 0.34 + Math.sin(elapsedSec * 1.1) * 0.24;
    leftBeam.rotation.x = 0.38 + Math.cos(elapsedSec * 0.8) * 0.12;
    rightBeam.rotation.z = -0.34 - Math.sin(elapsedSec * 1.1 + 0.9) * 0.24;
    rightBeam.rotation.x = 0.38 + Math.cos(elapsedSec * 0.8 + 0.6) * 0.12;
    if (leftSpot && rightSpot) {
      leftSpot.target.position.set(Math.sin(elapsedSec * 0.9) * 1.8, 1.8, 0);
      rightSpot.target.position.set(-Math.sin(elapsedSec * 0.9 + 0.8) * 1.8, 1.8, 0);
    }

    for (let i = 0; i < FIREWORK_COUNT; i += 1) {
      let age = fwAges[i]! + safeDt;
      const life = fwLifetimes[i]!;
      if (age >= life) {
        resetFireworkSlot(i, false);
        age = 0;
      } else {
        fwAges[i] = age;
        const i3 = i * 3;
        fwVelocities[i3 + 1] = fwVelocities[i3 + 1]! - 2.6 * safeDt;
        fwPositions[i3] = fwPositions[i3]! + fwVelocities[i3]! * safeDt;
        fwPositions[i3 + 1] = fwPositions[i3 + 1]! + fwVelocities[i3 + 1]! * safeDt;
        fwPositions[i3 + 2] = fwPositions[i3 + 2]! + fwVelocities[i3 + 2]! * safeDt;

        const fade = Math.max(0, 1 - age / life);
        const col = paletteColors[i % paletteColors.length]!;
        fwColors[i3] = col.r * fade;
        fwColors[i3 + 1] = col.g * fade;
        fwColors[i3 + 2] = col.b * fade;
      }
    }
    fwPosAttr.needsUpdate = true;
    fwColAttr.needsUpdate = true;

    for (let i = 0; i < CONFETTI_COUNT; i += 1) {
      let y = confY[i]! - confFall[i]! * safeDt;
      if (y < 0.08) {
        y = 6.0;
      }
      confY[i] = y;
      const sway = Math.sin(elapsedSec * 2.2 + confPhase[i]!) * 0.25;
      dummyPos.set(confX[i]! + sway, y, confZ[i]!);
      dummyEuler.set(
        elapsedSec * confSpin[i]!,
        confPhase[i]! + elapsedSec * 1.8,
        elapsedSec * 0.9,
      );
      dummyQuat.setFromEuler(dummyEuler);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      confettiInstanced.setMatrixAt(i, dummyMat);
    }
    confettiInstanced.instanceMatrix.needsUpdate = true;
  };

  // Run one initial tick so confetti matrices are valid on frame 0
  update(0, 0);

  return {
    group,
    podiumTopYByRank,
    marbleMeshes: builtMarbles.map((b) => b.mesh),
    update,
    dispose() {
      if (stageDisposed) return;
      stageDisposed = true;
      confettiInstanced.dispose();
      for (const b of builtMarbles) {
        b.dispose();
      }
      for (const l of lights) {
        l.dispose();
      }
      for (const g of geometries) {
        g.dispose();
      }
      for (const m of materials) {
        m.dispose();
      }
      for (const t of textures) {
        t.dispose();
      }
      group.clear();
    },
  };
}

export function createPodiumScene(
  options: PodiumSceneOptions,
): PodiumSceneController | null {
  if (!options.rendererFactory && !isWebGLAvailable()) {
    return null;
  }

  const {
    container,
    winners,
    cameraMode = 'cinematic_ceremony',
    enableSpotlights = true,
    onError,
    rendererFactory,
  } = options;
  const initWidth = Math.max(240, container.clientWidth || 640);
  const initHeight = Math.max(180, container.clientHeight || 340);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = rendererFactory
      ? rendererFactory(initWidth, initHeight)
      : new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    onError?.(err instanceof Error ? err.message : 'WebGL podium initialization failed.');
    return null;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#090B10');
  scene.fog = new THREE.FogExp2('#090B10', 0.032);

  const camera = new THREE.PerspectiveCamera(42, initWidth / initHeight, 0.2, 120);
  let stage: BuiltPodiumStage | null = null;
  let disposed = false;
  let contextLost = false;
  let rafId = 0;
  let resizeObserver: ResizeObserver | null = null;

  const updateCamera = (tSec: number, reducedMotion: boolean): void => {
    const pose = evaluatePodiumCameraPose(tSec, cameraMode, reducedMotion);
    camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    camera.lookAt(pose.lookAt[0], pose.lookAt[1], pose.lookAt[2]);
  };

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    contextLost = true;
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    onError?.('WebGL context lost during podium ceremony.');
  };

  let disposeFn: () => void = () => {};
  const handlePageHide = (): void => {
    disposeFn();
  };

  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initWidth, initHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    stage = buildPodiumStageGroup(winners, { enableSpotlights });
    scene.add(stage.group);

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let lastTime = performance.now();
    let elapsedSec = 0;

    const renderFrame = (now: number): void => {
      if (disposed || contextLost || !stage) {
        rafId = 0;
        return;
      }

      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      elapsedSec += dt;

      if (!reducedMotion) {
        stage.update(dt, elapsedSec);
      }
      updateCamera(elapsedSec, reducedMotion);
      renderer.render(scene, camera);

      if (!disposed && !contextLost) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    window.addEventListener('pagehide', handlePageHide);

    updateCamera(0, reducedMotion);
    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(renderFrame);

    const resize = (nextW: number, nextH: number): void => {
      if (disposed || contextLost) return;
      const w = Math.max(240, nextW);
      const h = Math.max(180, nextH);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => {
        resize(container.clientWidth, container.clientHeight);
      });
      resizeObserver.observe(container);
    }

    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      resizeObserver?.disconnect();
      resizeObserver = null;
      window.removeEventListener('pagehide', handlePageHide);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      stage?.dispose();
      stage = null;
      scene.clear();
      renderer.renderLists?.dispose();
      renderer.dispose();
      (renderer as { forceContextLoss?: () => void }).forceContextLoss?.();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    disposeFn = dispose;

    return {
      resize,
      isDisposed() {
        return disposed;
      },
      dispose,
    };
  } catch (err) {
    disposed = true;
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    resizeObserver?.disconnect();
    window.removeEventListener('pagehide', handlePageHide);
    renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
    stage?.dispose();
    scene.clear();
    renderer.renderLists?.dispose();
    renderer.dispose();
    (renderer as { forceContextLoss?: () => void }).forceContextLoss?.();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
    onError?.(err instanceof Error ? err.message : 'WebGL podium setup failed.');
    return null;
  }
}
