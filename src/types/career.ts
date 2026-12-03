import { z } from 'zod';
import { CountryCodeSchema, RaceWeatherSchema, TrackIdSchema } from './schemas';
import type { CountryCode, RaceWeather } from './tournament';

export const CAREER_SCHEMA_VERSION = 1 as const;
export const HALL_OF_FAME_DOC_ID = 'hallOfFame' as const;
export const MAX_HALL_OF_FAME_CHAMPIONS = 500 as const;

export const TRACK_RECORD_REGIONS = [
  'africa',
  'americas_oceania',
  'asia',
  'europe',
  'playoff',
  'world_championship',
] as const;

export type TrackRecordRegion = (typeof TRACK_RECORD_REGIONS)[number];

export const TrackRecordRegionSchema = z.enum(TRACK_RECORD_REGIONS);

export const TRACK_RECORD_REGION_LABELS: Readonly<Record<TrackRecordRegion, string>> = {
  africa: 'Africa',
  americas_oceania: 'Americas & Oceania',
  asia: 'Asia',
  europe: 'Europe',
  playoff: 'Play-off',
  world_championship: 'World Championship',
};

export interface PodiumEntry {
  readonly countryCode: CountryCode;
  readonly racerName: string;
  readonly points: number;
}

export const PodiumEntrySchema: z.ZodType<PodiumEntry> = z.object({
  countryCode: CountryCodeSchema,
  racerName: z.string().trim().min(1).max(64),
  points: z.number().nonnegative(),
});

export interface ChampionRecord {
  readonly seasonId: string;
  readonly seasonName: string;
  readonly completedAt: string;
  readonly champion: PodiumEntry;
  readonly runnerUp: PodiumEntry;
  readonly thirdPlace: PodiumEntry;
}

export const ChampionRecordSchema: z.ZodType<ChampionRecord> = z.object({
  seasonId: z.string().trim().min(1).max(128),
  seasonName: z.string().trim().min(1).max(80),
  completedAt: z.iso.datetime(),
  champion: PodiumEntrySchema,
  runnerUp: PodiumEntrySchema,
  thirdPlace: PodiumEntrySchema,
});

export interface NationMedalEntry {
  readonly countryCode: CountryCode;
  readonly gold: number;
  readonly silver: number;
  readonly bronze: number;
  readonly totalTitles: number;
}

export const NationMedalEntrySchema: z.ZodType<NationMedalEntry> = z.object({
  countryCode: CountryCodeSchema,
  gold: z.number().int().nonnegative(),
  silver: z.number().int().nonnegative(),
  bronze: z.number().int().nonnegative(),
  totalTitles: z.number().int().nonnegative(),
});

export interface TrackRecordEntry {
  readonly trackId: string;
  readonly trackName: string;
  readonly region: TrackRecordRegion;
  readonly fastestLapMs: number;
  readonly racerName: string;
  readonly countryCode: CountryCode;
  readonly weather: RaceWeather;
  readonly recordedAt: string;
}

export const TrackRecordEntrySchema: z.ZodType<TrackRecordEntry> = z.object({
  trackId: TrackIdSchema,
  trackName: z.string().trim().min(1).max(100),
  region: TrackRecordRegionSchema,
  fastestLapMs: z.number().int().positive().max(600_000),
  racerName: z.string().trim().min(1).max(64),
  countryCode: CountryCodeSchema,
  weather: RaceWeatherSchema,
  recordedAt: z.iso.datetime(),
});

export interface HallOfFameData {
  readonly schemaVersion: 1;
  readonly champions: readonly ChampionRecord[];
  readonly medalTally: Readonly<Record<string, NationMedalEntry>>;
  readonly trackRecords: Readonly<Record<string, TrackRecordEntry>>;
  readonly updatedAt: string;
}

export const HallOfFameDataSchema: z.ZodType<HallOfFameData> = z
  .object({
    schemaVersion: z.literal(CAREER_SCHEMA_VERSION),
    champions: z.array(ChampionRecordSchema).max(MAX_HALL_OF_FAME_CHAMPIONS),
    medalTally: z.record(CountryCodeSchema, NationMedalEntrySchema),
    trackRecords: z.record(TrackIdSchema, TrackRecordEntrySchema),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((data, ctx) => {
    const seenSeasonIds = new Set<string>();
    data.champions.forEach((entry, idx) => {
      const normalized = entry.seasonId.trim();
      if (seenSeasonIds.has(normalized)) {
        ctx.addIssue({
          code: 'custom',
          path: ['champions', idx, 'seasonId'],
          message: `Duplicate seasonId "${normalized}" in champions.`,
        });
      }
      seenSeasonIds.add(normalized);
    });
  });

export interface TrackRecordCandidate {
  readonly trackName?: string;
  readonly region?: TrackRecordRegion;
  readonly fastestLapMs: number;
  readonly racerName: string;
  readonly countryCode: CountryCode;
  readonly weather: RaceWeather;
  readonly recordedAt?: string;
}

export interface TrackRecordBreakResult {
  readonly isNewRecord: boolean;
  readonly trackId: string;
  readonly trackName: string;
  readonly previousMs: number | null;
  readonly newMs: number;
  readonly racerName: string;
  readonly countryCode: CountryCode;
  readonly weather: RaceWeather;
  readonly hallOfFame?: HallOfFameData;
}

export interface RecordCompletedSeasonResult {
  readonly recorded: boolean;
  readonly hallOfFame: HallOfFameData;
}

export function createEmptyHallOfFame(
  updatedAt: string = new Date().toISOString(),
): HallOfFameData {
  return {
    schemaVersion: CAREER_SCHEMA_VERSION,
    champions: [],
    medalTally: {},
    trackRecords: {},
    updatedAt,
  };
}

export function formatTrackRecordTimeMs(ms: number | null | undefined): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
    return null;
  }
  const rounded = Math.round(ms);
  const totalSeconds = Math.floor(rounded / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const millis = rounded % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function sortMedalTally(
  medalTally: Readonly<Record<string, NationMedalEntry>>,
): readonly NationMedalEntry[] {
  return Object.values(medalTally).sort((a, b) => {
    if (b.gold !== a.gold) return b.gold - a.gold;
    if (b.silver !== a.silver) return b.silver - a.silver;
    if (b.bronze !== a.bronze) return b.bronze - a.bronze;
    return a.countryCode.localeCompare(b.countryCode);
  });
}
