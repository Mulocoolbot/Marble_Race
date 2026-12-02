import type { CountryCode } from '../../types/tournament';
import { AFRICA_RACER_POOLS } from './africa';
import { AMERICAS_OCEANIA_RACER_POOLS } from './americasOceania';
import { ASIA_RACER_POOLS } from './asia';
import { EUROPE_RACER_POOLS } from './europe';

export const RACER_POOLS: Readonly<Record<CountryCode, readonly string[]>> = {
  ...AFRICA_RACER_POOLS,
  ...AMERICAS_OCEANIA_RACER_POOLS,
  ...ASIA_RACER_POOLS,
  ...EUROPE_RACER_POOLS,
};
