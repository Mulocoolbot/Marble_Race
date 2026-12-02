import { REGIONS } from '../data/regions';
import { GroupDrawResultSchema } from '../types/schemas';
import type {
  Country,
  GroupDrawResult,
  RegionalGroup,
  RegionalGroupLabel,
  RegionId,
} from '../types/tournament';

export type RandomFn = () => number;

const REGIONAL_GROUP_LABELS: readonly RegionalGroupLabel[] = ['A', 'B', 'C'];

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Creates a deterministic Mulberry32 PRNG from a string or numeric seed for reproducible draws.
 */
export function createSeededRng(seed: string | number): RandomFn {
  let state = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Default production RNG using Web Crypto when available, falling back to `Math.random`.
 */
export function defaultRandom(): number {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    cryptoObj.getRandomValues(buffer);
    return buffer[0] / 4294967296;
  }
  return Math.random();
}

/**
 * Returns a new array shuffled via Fisher-Yates without mutating the input array.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: RandomFn = defaultRandom,
): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const sample = rng();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
      throw new RangeError(
        `RNG harus mengembalikan angka dalam rentang [0, 1), diterima ${sample}.`,
      );
    }
    const j = Math.floor(sample * (i + 1));
    const temp = copy[i];
    copy[i] = copy[j];
    copy[j] = temp;
  }
  return copy;
}

export interface GenerateRegionalDrawOptions {
  readonly seed?: string;
  readonly drawnAt?: string;
}

/**
 * Shuffles and partitions all 195 sovereign countries into their regional groups.
 * Country lists per region are ASCII-sorted prior to shuffling so seeded draws are
 * independent of input array ordering.
 */
export function generateRegionalGroupDraw(
  countries: readonly Country[],
  rng: RandomFn = defaultRandom,
  options: GenerateRegionalDrawOptions = {},
): GroupDrawResult {
  const uniqueCodes = new Set(countries.map((country) => country.code));
  if (countries.length !== 195 || uniqueCodes.size !== 195) {
    throw new Error(
      `Undian membutuhkan tepat 195 negara unik (diterima ${countries.length}, unik ${uniqueCodes.size}).`,
    );
  }

  const regionsRecord: Record<RegionId, RegionalGroup[]> = {
    africa: [],
    americas_oceania: [],
    asia: [],
    europe: [],
  };

  for (const regionConfig of REGIONS) {
    const regionCodes = countries
      .filter((country) => country.region === regionConfig.id)
      .map((country) => country.code)
      .sort(compareAscii);

    if (regionCodes.length !== regionConfig.expectedCount) {
      throw new Error(
        `Jumlah negara region ${regionConfig.id} (${regionCodes.length}) tidak sama dengan expectedCount (${regionConfig.expectedCount}).`,
      );
    }

    const shuffled = fisherYatesShuffle(regionCodes, rng);
    let offset = 0;

    regionsRecord[regionConfig.id] = regionConfig.groupSizes.map((size, idx) => {
      const label = REGIONAL_GROUP_LABELS[idx];
      const slice = shuffled.slice(offset, offset + size);
      offset += size;
      return {
        id: `${regionConfig.id}-${label}`,
        regionId: regionConfig.id,
        label,
        countryCodes: slice,
        gridSize: size,
        qualifiersCount: regionConfig.qualifiersPerGroup[idx],
      };
    });
  }

  const draw: GroupDrawResult = {
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    drawnAt: options.drawnAt ?? new Date().toISOString(),
    regions: regionsRecord,
  };

  return GroupDrawResultSchema.parse(draw);
}
