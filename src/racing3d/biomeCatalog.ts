import type { TrackBlueprint } from './trackTypes';

export type BiomeId =
  | 'urban_gp'
  | 'forest_rainforest'
  | 'desert_canyon'
  | 'coastal_tropical'
  | 'alpine_snow'
  | 'historic_colosseum';

export type LandmarkPackId =
  | 'skyline_tower'
  | 'harbor_grand_prix'
  | 'pagoda_torii'
  | 'rainforest_canopy'
  | 'temperate_woodland'
  | 'pyramid_oasis'
  | 'red_canyon_mesa'
  | 'tropical_lighthouse'
  | 'alpine_chalet'
  | 'grand_colosseum'
  | 'windmill_arena'
  | 'clock_tower_arena';

export interface BiomeProfile {
  readonly id: BiomeId;
  readonly label: string;
  readonly groundLowColor: string;
  readonly groundMidColor: string;
  readonly groundHighColor: string;
  readonly trackShoulderColor: string;
  readonly terrainRoughness: number;
  readonly terrainMetalness: number;
  readonly hillAmplitude: number;
  readonly valleyDrop: number;
  readonly hasWaterPlane: boolean;
  readonly waterColor: string;
  readonly waterLevelOffset: number;
  readonly pillarColor: string;
}

export interface CircuitBiomeAssignment {
  readonly biomeId: BiomeId;
  readonly landmarkPack: LandmarkPackId;
}

export interface ResolvedCircuitBiome {
  readonly biome: BiomeProfile;
  readonly landmarkPack: LandmarkPackId;
  readonly hasBlimp: boolean;
  readonly hasSearchlights: boolean;
}

export const ALL_BIOME_IDS: readonly BiomeId[] = [
  'urban_gp',
  'forest_rainforest',
  'desert_canyon',
  'coastal_tropical',
  'alpine_snow',
  'historic_colosseum',
];

export const BIOME_PROFILES: Readonly<Record<BiomeId, BiomeProfile>> = {
  urban_gp: {
    id: 'urban_gp',
    label: 'Urban Street Grand Prix',
    groundLowColor: '#2B303B',
    groundMidColor: '#3A4150',
    groundHighColor: '#4B5568',
    trackShoulderColor: '#232730',
    terrainRoughness: 0.86,
    terrainMetalness: 0.08,
    hillAmplitude: 5,
    valleyDrop: 3,
    hasWaterPlane: false,
    waterColor: '#0E5B84',
    waterLevelOffset: 2.4,
    pillarColor: '#64748B',
  },
  forest_rainforest: {
    id: 'forest_rainforest',
    label: 'Tropical Rainforest & Woodland',
    groundLowColor: '#1F4D2B',
    groundMidColor: '#2F6E3B',
    groundHighColor: '#4A5D46',
    trackShoulderColor: '#4E4335',
    terrainRoughness: 0.92,
    terrainMetalness: 0.02,
    hillAmplitude: 18,
    valleyDrop: 6,
    hasWaterPlane: true,
    waterColor: '#1D6F8A',
    waterLevelOffset: 2.8,
    pillarColor: '#57534E',
  },
  desert_canyon: {
    id: 'desert_canyon',
    label: 'Desert Dunes & Red Canyon',
    groundLowColor: '#D4A359',
    groundMidColor: '#B96A34',
    groundHighColor: '#8C3F23',
    trackShoulderColor: '#9C7A54',
    terrainRoughness: 0.94,
    terrainMetalness: 0.02,
    hillAmplitude: 20,
    valleyDrop: 5,
    hasWaterPlane: false,
    waterColor: '#0E7AA8',
    waterLevelOffset: 2.5,
    pillarColor: '#A88B6C',
  },
  coastal_tropical: {
    id: 'coastal_tropical',
    label: 'Coastal Bay & Tropical Beach',
    groundLowColor: '#E2CC97',
    groundMidColor: '#4A8B4B',
    groundHighColor: '#5F6659',
    trackShoulderColor: '#C8B48A',
    terrainRoughness: 0.88,
    terrainMetalness: 0.03,
    hillAmplitude: 16,
    valleyDrop: 10,
    hasWaterPlane: true,
    waterColor: '#0E7AA8',
    waterLevelOffset: 2.3,
    pillarColor: '#94A3B8',
  },
  alpine_snow: {
    id: 'alpine_snow',
    label: 'Alpine Peaks & Snow Glaciers',
    groundLowColor: '#566A5E',
    groundMidColor: '#8A99A8',
    groundHighColor: '#EEF4FA',
    trackShoulderColor: '#7B8794',
    terrainRoughness: 0.84,
    terrainMetalness: 0.04,
    hillAmplitude: 28,
    valleyDrop: 6,
    hasWaterPlane: false,
    waterColor: '#2E6F95',
    waterLevelOffset: 2.5,
    pillarColor: '#64748B',
  },
  historic_colosseum: {
    id: 'historic_colosseum',
    label: 'Grand Colosseum & Heritage Arena',
    groundLowColor: '#2D5F35',
    groundMidColor: '#6E745E',
    groundHighColor: '#B6AC97',
    trackShoulderColor: '#8C8577',
    terrainRoughness: 0.86,
    terrainMetalness: 0.05,
    hillAmplitude: 12,
    valleyDrop: 4,
    hasWaterPlane: false,
    waterColor: '#1E6091',
    waterLevelOffset: 2.5,
    pillarColor: '#A8A29E',
  },
};

export const TRACK_BIOME_MAP: Readonly<Record<string, CircuitBiomeAssignment>> = {
  // Group Stage (Rounds 1–33)
  'gs-af-atlas-pass': { biomeId: 'desert_canyon', landmarkPack: 'pyramid_oasis' },
  'gs-af-serengeti-sweep': { biomeId: 'desert_canyon', landmarkPack: 'red_canyon_mesa' },
  'gs-af-kilimanjaro-chute': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'gs-ao-atacama-run': { biomeId: 'desert_canyon', landmarkPack: 'red_canyon_mesa' },
  'gs-ao-blue-mountains': { biomeId: 'forest_rainforest', landmarkPack: 'temperate_woodland' },
  'gs-ao-yosemite-bowl': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'gs-as-fuji-switchback': { biomeId: 'alpine_snow', landmarkPack: 'pagoda_torii' },
  'gs-as-zhangjiajie-sky': { biomeId: 'forest_rainforest', landmarkPack: 'rainforest_canopy' },
  'gs-as-batur-caldera': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'gs-eu-stelvio-hairpins': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'gs-eu-spa-cascade': { biomeId: 'forest_rainforest', landmarkPack: 'temperate_woodland' },
  'gs-af-victoria-gorge': { biomeId: 'forest_rainforest', landmarkPack: 'rainforest_canopy' },
  'gs-af-drakensberg-crest': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'gs-af-simien-spiral': { biomeId: 'desert_canyon', landmarkPack: 'red_canyon_mesa' },
  'gs-ao-milford-fjord': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'gs-ao-interlagos-slope': { biomeId: 'forest_rainforest', landmarkPack: 'rainforest_canopy' },
  'gs-ao-banff-glacier': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'gs-as-suzuka-crossover': { biomeId: 'historic_colosseum', landmarkPack: 'pagoda_torii' },
  'gs-as-himalaya-step': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'gs-as-sepang-double': { biomeId: 'forest_rainforest', landmarkPack: 'rainforest_canopy' },
  'gs-eu-silverstone-maggotts': { biomeId: 'historic_colosseum', landmarkPack: 'clock_tower_arena' },
  'gs-eu-mugello-arrabbiata': { biomeId: 'historic_colosseum', landmarkPack: 'grand_colosseum' },
  'gs-af-sahara-dune-drop': { biomeId: 'desert_canyon', landmarkPack: 'pyramid_oasis' },
  'gs-af-namib-canyon': { biomeId: 'desert_canyon', landmarkPack: 'red_canyon_mesa' },
  'gs-af-tsingy-labyrinth': { biomeId: 'forest_rainforest', landmarkPack: 'rainforest_canopy' },
  'gs-ao-patagonia-gale': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'gs-ao-phillip-island-turn': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'gs-ao-laguna-corkscrew': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'gs-as-marina-bay-chicane': { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' },
  'gs-as-yeongam-harbor': { biomeId: 'urban_gp', landmarkPack: 'harbor_grand_prix' },
  'gs-as-petra-sandstone': { biomeId: 'desert_canyon', landmarkPack: 'pyramid_oasis' },
  'gs-eu-monza-parabolica': { biomeId: 'historic_colosseum', landmarkPack: 'grand_colosseum' },
  'gs-eu-spielberg-ring': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },

  // Regional Finals (Rounds 34–53)
  'rf-af-r1-cairo-citadel': { biomeId: 'desert_canyon', landmarkPack: 'pyramid_oasis' },
  'rf-ao-r1-bathurst-chase': { biomeId: 'desert_canyon', landmarkPack: 'red_canyon_mesa' },
  'rf-as-r1-motegi-oval': { biomeId: 'urban_gp', landmarkPack: 'pagoda_torii' },
  'rf-eu-r1-portimao-crest': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'rf-af-r2-rwanda-virunga': { biomeId: 'forest_rainforest', landmarkPack: 'rainforest_canopy' },
  'rf-ao-r2-watkins-glen': { biomeId: 'forest_rainforest', landmarkPack: 'temperate_woodland' },
  'rf-as-r2-losail-floodlight': { biomeId: 'desert_canyon', landmarkPack: 'pyramid_oasis' },
  'rf-eu-r2-assen-cathedral': { biomeId: 'historic_colosseum', landmarkPack: 'windmill_arena' },
  'rf-af-r3-table-mountain': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'rf-ao-r3-machu-switchback': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'rf-as-r3-mandalika-coast': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'rf-eu-r3-nordschleife-karussell': { biomeId: 'forest_rainforest', landmarkPack: 'temperate_woodland' },
  'rf-af-r4-zanzibar-shoal': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'rf-ao-r4-mexico-peraltada': { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' },
  'rf-as-r4-yas-marina-twist': { biomeId: 'urban_gp', landmarkPack: 'harbor_grand_prix' },
  'rf-eu-r4-jerez-curva': { biomeId: 'desert_canyon', landmarkPack: 'red_canyon_mesa' },
  'rf-af-r5-marrakech-finale': { biomeId: 'desert_canyon', landmarkPack: 'pyramid_oasis' },
  'rf-ao-r5-austin-cota': { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' },
  'rf-as-r5-macau-guia': { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' },
  'rf-eu-r5-imola-tamburello': { biomeId: 'historic_colosseum', landmarkPack: 'grand_colosseum' },

  // Play-off (Rounds 54–58)
  'po-r1-istanbul-turn8': { biomeId: 'coastal_tropical', landmarkPack: 'harbor_grand_prix' },
  'po-r2-baku-castle': { biomeId: 'urban_gp', landmarkPack: 'harbor_grand_prix' },
  'po-r3-montreal-wall': { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' },
  'po-r4-zandvoort-huggenholtz': { biomeId: 'coastal_tropical', landmarkPack: 'windmill_arena' },
  'po-r5-singapore-sling': { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' },

  // World Championship (Rounds 59–70)
  'wc-r01-silver-apex': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'wc-r02-kyoto-bamboo': { biomeId: 'forest_rainforest', landmarkPack: 'pagoda_torii' },
  'wc-r03-sao-paulo-thunder': { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' },
  'wc-r04-serengeti-gold': { biomeId: 'desert_canyon', landmarkPack: 'red_canyon_mesa' },
  'wc-r05-monaco-harbor': { biomeId: 'urban_gp', landmarkPack: 'harbor_grand_prix' },
  'wc-r06-silverstone-copse': { biomeId: 'historic_colosseum', landmarkPack: 'clock_tower_arena' },
  'wc-r07-seoul-han-river': { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' },
  'wc-r08-queenstown-remarkables': { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' },
  'wc-r09-spa-eau-rouge': { biomeId: 'forest_rainforest', landmarkPack: 'temperate_woodland' },
  'wc-r10-suzuka-130r': { biomeId: 'historic_colosseum', landmarkPack: 'pagoda_torii' },
  'wc-r11-monza-temple': { biomeId: 'historic_colosseum', landmarkPack: 'grand_colosseum' },
  'wc-r12-sovereign-grand-finale': { biomeId: 'historic_colosseum', landmarkPack: 'grand_colosseum' },
};

function inferFallbackAssignment(
  blueprint: Pick<TrackBlueprint, 'stage' | 'regionId' | 'hostLocation' | 'stadiumTheme'>,
): CircuitBiomeAssignment {
  const loc = blueprint.hostLocation.toLowerCase();
  if (loc.includes('singapore') || loc.includes('monaco') || loc.includes('seoul')) {
    return { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' };
  }
  if (blueprint.stage === 'world_championship') {
    return { biomeId: 'historic_colosseum', landmarkPack: 'grand_colosseum' };
  }
  if (blueprint.stage === 'playoff') {
    return { biomeId: 'urban_gp', landmarkPack: 'skyline_tower' };
  }
  if (blueprint.regionId === 'africa') {
    return { biomeId: 'desert_canyon', landmarkPack: 'pyramid_oasis' };
  }
  if (blueprint.regionId === 'americas_oceania') {
    return { biomeId: 'coastal_tropical', landmarkPack: 'tropical_lighthouse' };
  }
  if (blueprint.regionId === 'asia') {
    return { biomeId: 'forest_rainforest', landmarkPack: 'rainforest_canopy' };
  }
  return { biomeId: 'alpine_snow', landmarkPack: 'alpine_chalet' };
}

/**
 * Resolves the grounded terrain biome, country-specific landmark pack,
 * and aerial lighting profile for a given circuit blueprint.
 */
export function resolveCircuitBiome(
  blueprint: Pick<TrackBlueprint, 'id' | 'stage' | 'regionId' | 'hostLocation' | 'stadiumTheme'>,
): ResolvedCircuitBiome {
  const assignment = TRACK_BIOME_MAP[blueprint.id] ?? inferFallbackAssignment(blueprint);
  const biome = BIOME_PROFILES[assignment.biomeId];
  return {
    biome,
    landmarkPack: assignment.landmarkPack,
    hasBlimp: blueprint.stage === 'world_championship' || assignment.biomeId === 'historic_colosseum',
    hasSearchlights:
      blueprint.stage === 'playoff' ||
      blueprint.stage === 'world_championship' ||
      assignment.biomeId === 'urban_gp' ||
      assignment.biomeId === 'historic_colosseum',
  };
}
