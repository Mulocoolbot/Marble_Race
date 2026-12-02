import { z } from 'zod';

export type RegionId = 'africa' | 'americas_oceania' | 'asia' | 'europe';

export type FlagColors = readonly [string, string, ...string[]];

export interface Country {
  readonly code: string;
  readonly name: string;
  readonly region: RegionId;
  readonly flagColors: FlagColors;
}

export interface RegionConfig {
  readonly id: RegionId;
  readonly displayName: string;
  readonly expectedCount: number;
  readonly groupSizes: readonly number[];
  readonly qualifiersPerGroup: readonly number[];
  readonly hasFastestLapBonus: boolean;
}

const RegionIdSchemaInternal = z.enum(['africa', 'americas_oceania', 'asia', 'europe']);

const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-F]{6}$/, 'Warna bendera harus menggunakan format hex #RRGGBB.');

export const CountrySchema = z.object({
  code: z.string().regex(/^[A-Z]{3}$/, 'Kode negara harus ISO 3166-1 alpha-3 huruf besar.'),
  name: z.string().min(2),
  region: RegionIdSchemaInternal,
  flagColors: z.tuple([HexColorSchema, HexColorSchema]).rest(HexColorSchema),
});

export const RegionConfigSchema = z
  .object({
    id: RegionIdSchemaInternal,
    displayName: z.string().min(2),
    expectedCount: z.number().int().positive(),
    groupSizes: z.array(z.number().int().positive()).min(1),
    qualifiersPerGroup: z.array(z.number().int().positive()).min(1),
    hasFastestLapBonus: z.boolean(),
  })
  .superRefine((config, ctx) => {
    const groupSum = config.groupSizes.reduce((sum, size) => sum + size, 0);
    if (groupSum !== config.expectedCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['groupSizes'],
        message: `Total kapasitas grup (${groupSum}) harus sama dengan expectedCount (${config.expectedCount}).`,
      });
    }
    if (config.qualifiersPerGroup.length !== config.groupSizes.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['qualifiersPerGroup'],
        message: 'Jumlah entri qualifiersPerGroup harus sama dengan jumlah grup.',
      });
    }
  });

export type CountryCode = string;

export const STAGE_IDS = [
  'group_stage',
  'regional_finals',
  'playoff',
  'world_championship',
  'completed',
] as const;

export type StageId = (typeof STAGE_IDS)[number];

export type ActiveStageId = Exclude<StageId, 'completed'>;

export type RegionalGroupLabel = 'A' | 'B' | 'C';

export type PointScale = 'zero' | 'half' | 'full';

export type RaceStatus = 'scheduled' | 'completed';

export interface RaceResultInput {
  readonly finishOrder: readonly CountryCode[];
  readonly dnfCodes: readonly CountryCode[];
  readonly fastestLapCode: CountryCode | null;
  readonly lapsCompleted: number;
  readonly totalLaps: number;
  readonly redFlagged: boolean;
}

export interface RaceRecord {
  readonly id: string;
  readonly globalRound: number;
  readonly stage: ActiveStageId;
  readonly groupId: string;
  readonly regionId?: RegionId;
  readonly stageRound: number;
  readonly gridSize: number;
  readonly participantCodes: readonly CountryCode[];
  readonly status: RaceStatus;
  readonly result: RaceResultInput | null;
  readonly pointScale: PointScale | null;
  readonly pointsAwarded: Readonly<Record<CountryCode, number>>;
  readonly completedAt: string | null;
}

export interface StandingRow {
  readonly rank: number;
  readonly countryCode: CountryCode;
  readonly points: number;
  readonly racesCompleted: number;
  readonly wins: number;
  readonly podiums: number;
  readonly fastestLaps: number;
  readonly bestFinish: number | null;
  readonly dnfCount: number;
}

export interface GroupStanding {
  readonly groupId: string;
  readonly stage: ActiveStageId;
  readonly regionId?: RegionId;
  readonly label: string;
  readonly participantCodes: readonly CountryCode[];
  readonly rows: readonly StandingRow[];
  readonly completedRaces: number;
  readonly totalRaces: number;
}

export interface RegionalGroup {
  readonly id: string;
  readonly regionId: RegionId;
  readonly label: RegionalGroupLabel;
  readonly countryCodes: readonly CountryCode[];
  readonly gridSize: number;
  readonly qualifiersCount: number;
}

export interface GroupDrawResult {
  readonly seed?: string;
  readonly drawnAt: string;
  readonly regions: Readonly<Record<RegionId, readonly RegionalGroup[]>>;
}

export interface RegionalGroupQualificationResult {
  readonly regionId: RegionId;
  readonly qualifiedCodes: readonly CountryCode[];
  readonly directQualifiers: readonly CountryCode[];
  readonly fastestLapWinnerCode: CountryCode | null;
  readonly fastestLapBonusCode: CountryCode | null;
  readonly fastestLapOverflow: boolean;
  readonly overflowSourceGroupId: string | null;
  readonly eliminatedCodes: readonly CountryCode[];
}

export interface RegionalFinalRegionBreakdown {
  readonly regionId: RegionId;
  readonly directWorldChampionshipCodes: readonly CountryCode[];
  readonly playoffCodes: readonly CountryCode[];
  readonly eliminatedCodes: readonly CountryCode[];
}

export interface RegionalFinalsQualificationResult {
  readonly directWorldChampionshipCodes: readonly CountryCode[];
  readonly playoffCodes: readonly CountryCode[];
  readonly eliminatedCodes: readonly CountryCode[];
  readonly byRegion: Readonly<Record<RegionId, RegionalFinalRegionBreakdown>>;
}

export interface PlayoffQualificationResult {
  readonly qualifiedCodes: readonly CountryCode[];
  readonly eliminatedCodes: readonly CountryCode[];
}

export interface SeasonStandings {
  readonly groupStage: readonly GroupStanding[];
  readonly regionalFinals: readonly GroupStanding[];
  readonly playoff: GroupStanding | null;
  readonly worldChampionship: GroupStanding | null;
}

export interface SeasonQualifications {
  readonly regionalGroups: Readonly<Partial<Record<RegionId, RegionalGroupQualificationResult>>>;
  readonly regionalFinals: RegionalFinalsQualificationResult | null;
  readonly playoff: PlayoffQualificationResult | null;
  readonly worldChampionshipParticipants: readonly CountryCode[];
}

export interface SeasonState {
  readonly seasonId: string;
  readonly status: 'in_progress' | 'completed';
  readonly currentStage: StageId;
  readonly totalPlannedRaces: 70;
  readonly completedRacesCount: number;
  readonly groupDraw: GroupDrawResult;
  readonly races: readonly RaceRecord[];
  readonly standings: SeasonStandings;
  readonly qualifications: SeasonQualifications;
  readonly champion: CountryCode | null;
}
