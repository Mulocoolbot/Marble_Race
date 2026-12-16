import * as THREE from 'three';
import type { ActiveStageId, RegionId } from '../types/tournament';
import type { StadiumThemeId, TrackBounds, Vec3Tuple } from './trackTypes';

export interface StadiumThemeConfig {
  readonly id: StadiumThemeId;
  readonly label: string;
  readonly skyColor: string;
  readonly fogColor: string;
  readonly fogDensity: number;
  readonly ambientColor: string;
  readonly ambientIntensity: number;
  readonly hemisphereSky: string;
  readonly hemisphereGround: string;
  readonly hemisphereIntensity: number;
  readonly sunColor: string;
  readonly sunIntensity: number;
  readonly sunPosition: Vec3Tuple;
  readonly infieldColor: string;
  readonly apronColor: string;
  readonly grandstandBaseColor: string;
  readonly grandstandTierColor: string;
  readonly bannerColor: string;
  readonly towerColor: string;
  readonly floodlightColor: string;
}

export const STADIUM_THEMES: Readonly<Record<StadiumThemeId, StadiumThemeConfig>> = {
  africa: {
    id: 'africa',
    label: 'Savanna Sunburst Arena',
    skyColor: '#E8C99B',
    fogColor: '#E2BE8C',
    fogDensity: 0.0022,
    ambientColor: '#FFF3DC',
    ambientIntensity: 0.65,
    hemisphereSky: '#FDE68A',
    hemisphereGround: '#7C4A2D',
    hemisphereIntensity: 0.75,
    sunColor: '#FFF0C2',
    sunIntensity: 1.9,
    sunPosition: [75, 110, 50],
    infieldColor: '#8B5A2B',
    apronColor: '#A16207',
    grandstandBaseColor: '#78350F',
    grandstandTierColor: '#B45309',
    bannerColor: '#D97706',
    towerColor: '#451A03',
    floodlightColor: '#FEF3C7',
  },
  americas_oceania: {
    id: 'americas_oceania',
    label: 'Pacific Canyon Colosseum',
    skyColor: '#93C5FD',
    fogColor: '#BAE6FD',
    fogDensity: 0.0018,
    ambientColor: '#EFF6FF',
    ambientIntensity: 0.68,
    hemisphereSky: '#93C5FD',
    hemisphereGround: '#334155',
    hemisphereIntensity: 0.78,
    sunColor: '#FFFFFF',
    sunIntensity: 1.85,
    sunPosition: [-65, 115, 70],
    infieldColor: '#1E5631',
    apronColor: '#64748B',
    grandstandBaseColor: '#475569',
    grandstandTierColor: '#94A3B8',
    bannerColor: '#0284C7',
    towerColor: '#1E293B',
    floodlightColor: '#F8FAFC',
  },
  asia: {
    id: 'asia',
    label: 'Eastern Skyline Circuit',
    skyColor: '#1E293B',
    fogColor: '#1E293B',
    fogDensity: 0.0026,
    ambientColor: '#CBD5E1',
    ambientIntensity: 0.6,
    hemisphereSky: '#60A5FA',
    hemisphereGround: '#0F172A',
    hemisphereIntensity: 0.7,
    sunColor: '#E2E8F0',
    sunIntensity: 1.7,
    sunPosition: [85, 95, -55],
    infieldColor: '#18181B',
    apronColor: '#27272A',
    grandstandBaseColor: '#1E293B',
    grandstandTierColor: '#334155',
    bannerColor: '#DC2626',
    towerColor: '#0F172A',
    floodlightColor: '#F1F5F9',
  },
  europe: {
    id: 'europe',
    label: 'Alpine Heritage Autodromo',
    skyColor: '#BFDBFE',
    fogColor: '#DBEAFE',
    fogDensity: 0.0016,
    ambientColor: '#F8FAFC',
    ambientIntensity: 0.72,
    hemisphereSky: '#DBEAFE',
    hemisphereGround: '#166534',
    hemisphereIntensity: 0.8,
    sunColor: '#FFFBEB',
    sunIntensity: 1.75,
    sunPosition: [50, 120, 80],
    infieldColor: '#14532D',
    apronColor: '#CBD5E1',
    grandstandBaseColor: '#E2E8F0',
    grandstandTierColor: '#94A3B8',
    bannerColor: '#DC2626',
    towerColor: '#334155',
    floodlightColor: '#FFFFFF',
  },
  playoff: {
    id: 'playoff',
    label: 'Elimination Floodlight Bowl',
    skyColor: '#0F172A',
    fogColor: '#0F172A',
    fogDensity: 0.0028,
    ambientColor: '#94A3B8',
    ambientIntensity: 0.62,
    hemisphereSky: '#93C5FD',
    hemisphereGround: '#18181B',
    hemisphereIntensity: 0.68,
    sunColor: '#F8FAFC',
    sunIntensity: 1.95,
    sunPosition: [-75, 115, -60],
    infieldColor: '#111827',
    apronColor: '#1F2937',
    grandstandBaseColor: '#1E293B',
    grandstandTierColor: '#374151',
    bannerColor: '#EA580C',
    towerColor: '#09090B',
    floodlightColor: '#FEF9C3',
  },
  world_championship: {
    id: 'world_championship',
    label: 'Grand Finale World Stadium',
    skyColor: '#1C2541',
    fogColor: '#1C2541',
    fogDensity: 0.0021,
    ambientColor: '#E2E8F0',
    ambientIntensity: 0.68,
    hemisphereSky: '#FCD34D',
    hemisphereGround: '#0F172A',
    hemisphereIntensity: 0.75,
    sunColor: '#FDE68A',
    sunIntensity: 2.05,
    sunPosition: [80, 125, 65],
    infieldColor: '#0B132B',
    apronColor: '#1F2937',
    grandstandBaseColor: '#1E293B',
    grandstandTierColor: '#334155',
    bannerColor: '#EAB308',
    towerColor: '#09090B',
    floodlightColor: '#FEF08A',
  },
};

export function resolveStadiumThemeId(
  stage: ActiveStageId,
  regionId?: RegionId,
): StadiumThemeId {
  if (stage === 'playoff') {
    return 'playoff';
  }
  if (stage === 'world_championship') {
    return 'world_championship';
  }
  if (regionId) {
    return regionId;
  }
  return 'europe';
}

export interface StadiumBackdropOptions {
  readonly includeFlatGround?: boolean;
  readonly includePerimeterStands?: boolean;
  readonly terrainHeightAt?: (x: number, z: number) => number;
  readonly shadowsEnabled?: boolean;
  readonly shadowMapSize?: number;
}

export interface BuiltStadiumBackdrop {
  readonly group: THREE.Group;
  readonly lights: THREE.Group;
  setShadowQuality?(enabled: boolean, mapSize: number): void;
  dispose(): void;
}

export function buildStadiumBackdrop(
  theme: StadiumThemeConfig,
  bounds: TrackBounds,
  options?: StadiumBackdropOptions,
): BuiltStadiumBackdrop {
  const includeFlatGround = options?.includeFlatGround ?? true;
  const includePerimeterStands = options?.includePerimeterStands ?? true;
  const terrainHeightAt = options?.terrainHeightAt;
  const shadowsEnabled = options?.shadowsEnabled ?? true;
  const shadowMapSize = Math.max(256, options?.shadowMapSize ?? 1024);

  const group = new THREE.Group();
  group.name = `stadium-${theme.id}`;

  const lights = new THREE.Group();
  lights.name = `lights-${theme.id}`;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackMaterial = <T extends THREE.Material>(mat: T): T => {
    materials.push(mat);
    return mat;
  };
  const trackGeometry = <T extends THREE.BufferGeometry>(geo: T): T => {
    geometries.push(geo);
    return geo;
  };

  const centerX = (bounds.min[0] + bounds.max[0]) * 0.5;
  const centerZ = (bounds.min[2] + bounds.max[2]) * 0.5;
  const spanX = Math.max(40, bounds.max[0] - bounds.min[0]);
  const spanZ = Math.max(40, bounds.max[2] - bounds.min[2]);
  const margin = 22;
  const halfX = spanX * 0.5 + margin;
  const halfZ = spanZ * 0.5 + margin;
  const floorY = bounds.min[1] - 6;

  if (includeFlatGround) {
    // Infield ground plane + stadium apron
    const infieldGeo = trackGeometry(new THREE.PlaneGeometry(halfX * 2.4, halfZ * 2.4));
    const infieldMat = trackMaterial(
      new THREE.MeshStandardMaterial({
        color: theme.infieldColor,
        roughness: 0.92,
        metalness: 0.02,
      }),
    );
    const infieldMesh = new THREE.Mesh(infieldGeo, infieldMat);
    infieldMesh.rotation.x = -Math.PI / 2;
    infieldMesh.position.set(centerX, floorY, centerZ);
    infieldMesh.receiveShadow = true;
    group.add(infieldMesh);

    const apronGeo = trackGeometry(new THREE.BoxGeometry(halfX * 2.1, 0.4, halfZ * 2.1));
    const apronMat = trackMaterial(
      new THREE.MeshStandardMaterial({
        color: theme.apronColor,
        roughness: 0.85,
        metalness: 0.05,
      }),
    );
    const apronMesh = new THREE.Mesh(apronGeo, apronMat);
    apronMesh.position.set(centerX, floorY - 0.18, centerZ);
    group.add(apronMesh);
  }

  if (includePerimeterStands) {
    const standBaseMat = trackMaterial(
      new THREE.MeshStandardMaterial({
        color: theme.grandstandBaseColor,
        roughness: 0.78,
        metalness: 0.1,
      }),
    );
    const standTierMat = trackMaterial(
      new THREE.MeshStandardMaterial({
        color: theme.grandstandTierColor,
        roughness: 0.72,
        metalness: 0.12,
      }),
    );
    const bannerMat = trackMaterial(
      new THREE.MeshStandardMaterial({
        color: theme.bannerColor,
        roughness: 0.5,
        metalness: 0.15,
      }),
    );

    // 4 perimeter grandstands well outside track bounds
    const standSides: ReadonlyArray<{
      readonly x: number;
      readonly z: number;
      readonly w: number;
      readonly d: number;
      readonly rotY: number;
    }> = [
      { x: centerX, z: centerZ + halfZ + 8, w: halfX * 1.9, d: 12, rotY: 0 },
      { x: centerX, z: centerZ - halfZ - 8, w: halfX * 1.9, d: 12, rotY: Math.PI },
      { x: centerX + halfX + 8, z: centerZ, w: halfZ * 1.9, d: 12, rotY: Math.PI / 2 },
      { x: centerX - halfX - 8, z: centerZ, w: halfZ * 1.9, d: 12, rotY: -Math.PI / 2 },
    ];

    const standHeight = Math.max(16, (bounds.max[1] - floorY) * 0.78);
    for (const side of standSides) {
      const standGroup = new THREE.Group();
      standGroup.position.set(side.x, floorY, side.z);
      standGroup.rotation.y = side.rotY;

      const baseGeo = trackGeometry(new THREE.BoxGeometry(side.w, standHeight * 0.45, side.d));
      const baseMesh = new THREE.Mesh(baseGeo, standBaseMat);
      baseMesh.position.set(0, standHeight * 0.225, 0);
      standGroup.add(baseMesh);

      const tierGeo = trackGeometry(new THREE.BoxGeometry(side.w * 0.96, standHeight * 0.45, side.d * 0.62));
      const tierMesh = new THREE.Mesh(tierGeo, standTierMat);
      tierMesh.position.set(0, standHeight * 0.65, side.d * 0.18);
      standGroup.add(tierMesh);

      const bannerGeo = trackGeometry(new THREE.BoxGeometry(side.w * 0.94, 1.4, 0.5));
      const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
      bannerMesh.position.set(0, standHeight * 0.46, -side.d * 0.51);
      standGroup.add(bannerMesh);

      group.add(standGroup);
    }
  }

  // Stadium floodlight towers at the 4 corners
  const towerTopY = Math.max(bounds.max[1] + 14, floorY + 38);
  const towerMat = trackMaterial(
    new THREE.MeshStandardMaterial({
      color: theme.towerColor,
      roughness: 0.6,
      metalness: 0.45,
    }),
  );
  const lampMat = trackMaterial(
    new THREE.MeshBasicMaterial({
      color: theme.floodlightColor,
    }),
  );
  const poleGeo = trackGeometry(new THREE.CylinderGeometry(0.65, 0.95, 1, 8));
  const headGeo = trackGeometry(new THREE.BoxGeometry(5.5, 2.2, 1.2));

  const corners: readonly [number, number][] = [
    [centerX - halfX - 10, centerZ - halfZ - 10],
    [centerX + halfX + 10, centerZ - halfZ - 10],
    [centerX - halfX - 10, centerZ + halfZ + 10],
    [centerX + halfX + 10, centerZ + halfZ + 10],
  ];

  for (const [cx, cz] of corners) {
    const baseGroundY = terrainHeightAt ? terrainHeightAt(cx, cz) - 1.0 : floorY;
    const h = Math.max(18, towerTopY - baseGroundY);
    const tower = new THREE.Group();
    tower.position.set(cx, baseGroundY, cz);

    const pole = new THREE.Mesh(poleGeo, towerMat);
    pole.scale.set(1, h, 1);
    pole.position.y = h * 0.5;
    tower.add(pole);

    const head = new THREE.Mesh(headGeo, lampMat);
    head.position.y = h + 0.5;
    head.lookAt(centerX, floorY + 12, centerZ);
    tower.add(head);

    group.add(tower);
  }

  // Lighting rig
  const ambientLight = new THREE.AmbientLight(theme.ambientColor, theme.ambientIntensity);
  const hemiLight = new THREE.HemisphereLight(
    theme.hemisphereSky,
    theme.hemisphereGround,
    theme.hemisphereIntensity,
  );
  const sunLight = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
  sunLight.position.set(
    centerX + theme.sunPosition[0],
    bounds.max[1] + theme.sunPosition[1],
    centerZ + theme.sunPosition[2],
  );
  sunLight.castShadow = shadowsEnabled;
  sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  const shadowExtent = Math.max(halfX, halfZ) * 1.15;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = bounds.max[1] + 240;

  lights.add(ambientLight, hemiLight, sunLight);

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.frustumCulled = true;
    }
  });

  const disposeShadowTargets = (): void => {
    sunLight.shadow.map?.dispose();
    sunLight.shadow.map = null;
    const shadowWithPass = sunLight.shadow as unknown as {
      mapPass?: THREE.WebGLRenderTarget | null;
    };
    if (shadowWithPass.mapPass) {
      shadowWithPass.mapPass.dispose();
      shadowWithPass.mapPass = null;
    }
  };

  return {
    group,
    lights,
    setShadowQuality(enabled: boolean, mapSize: number) {
      const nextSize = Math.max(0, mapSize);
      sunLight.castShadow = enabled;
      if (!enabled) {
        disposeShadowTargets();
        return;
      }
      if (
        nextSize > 0 &&
        (sunLight.shadow.mapSize.x !== nextSize || sunLight.shadow.mapSize.y !== nextSize)
      ) {
        sunLight.shadow.mapSize.set(nextSize, nextSize);
        disposeShadowTargets();
      }
    },
    dispose() {
      disposeShadowTargets();
      sunLight.dispose();
      hemiLight.dispose();
      ambientLight.dispose();
      for (const geo of geometries) {
        geo.dispose();
      }
      for (const mat of materials) {
        mat.dispose();
      }
      group.clear();
      lights.clear();
    },
  };
}
