import { COUNTRY_BY_CODE } from '../../data/countries';
import type { QualifyingEntrySnapshot } from '../../racing3d/raceController';
import type { CountryCode, FlagColors } from '../../types/tournament';

export const FALLBACK_SWATCH_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

export interface ResolvedGridSlot {
  readonly gridPosition: number;
  readonly code: CountryCode;
  readonly racerName: string;
  readonly countryName: string;
  readonly flagColors: FlagColors;
  readonly marblePattern: 'split' | 'stripe' | 'band' | 'tri';
  readonly isPole: boolean;
  readonly isDnf: boolean;
  readonly formattedTime: string;
  readonly formattedGap: string;
}

export function formatQualifyingTimeMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return 'NO TIME';
  return `${(ms / 1000).toFixed(3)}s`;
}

export function formatQualifyingGap(
  entry: QualifyingEntrySnapshot,
  gridPosition: number,
): string {
  if (entry.status === 'dnf' || entry.qualifyingTimeMs === null) {
    return entry.status === 'dnf' ? 'DNF • BACK ROW' : 'GRID ORDER';
  }
  if (gridPosition === 1) return 'POLE';
  const gapMs = entry.gapToPoleMs ?? 0;
  return `+${(gapMs / 1000).toFixed(3)}s`;
}

export function resolveGridSlots(
  entries: readonly QualifyingEntrySnapshot[],
  racerRoster?: Readonly<Record<CountryCode, string>>,
): readonly ResolvedGridSlot[] {
  return entries.map((entry, idx) => {
    const gridPosition = idx + 1;
    const country = COUNTRY_BY_CODE[entry.code];
    const countryName = country?.name ?? entry.code;
    const racerName = racerRoster?.[entry.code] ?? countryName;
    const isDnf = entry.status === 'dnf';
    return {
      gridPosition,
      code: entry.code,
      racerName,
      countryName,
      flagColors: country?.flagColors ?? FALLBACK_SWATCH_COLORS,
      marblePattern: country?.marblePattern ?? 'tri',
      isPole: gridPosition === 1,
      isDnf,
      formattedTime: isDnf ? 'DNF' : formatQualifyingTimeMs(entry.qualifyingTimeMs),
      formattedGap: formatQualifyingGap(entry, gridPosition),
    };
  });
}

export function getStaggerOffsetClass(gridPosition: number): string {
  const col = (gridPosition - 1) % 3;
  if (col === 1) return 'sm:translate-y-2.5 lg:translate-y-3';
  if (col === 2) return 'sm:translate-y-0 lg:translate-y-6';
  return '';
}
