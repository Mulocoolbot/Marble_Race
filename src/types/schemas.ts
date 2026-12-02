import { z } from 'zod';
import {
  CountrySchema,
  RegionConfigSchema,
  STAGE_IDS,
  type RegionalGroupLabel,
  type RegionId,
} from './tournament';

export { CountrySchema, RegionConfigSchema };

export const RegionIdSchema = z.enum(['africa', 'americas_oceania', 'asia', 'europe']);

export const CountryCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/, 'Kode negara harus ISO 3166-1 alpha-3 huruf besar.');

export const StageIdSchema = z.enum(STAGE_IDS);

export const ActiveStageIdSchema = z.enum([
  'group_stage',
  'regional_finals',
  'playoff',
  'world_championship',
]);

export const RegionalGroupLabelSchema = z.enum(['A', 'B', 'C']);

export const PointScaleSchema = z.enum(['zero', 'half', 'full']);

export const RaceStatusSchema = z.enum(['scheduled', 'completed']);

export const RaceResultInputSchema = z
  .object({
    finishOrder: z.array(CountryCodeSchema),
    dnfCodes: z.array(CountryCodeSchema),
    fastestLapCode: CountryCodeSchema.nullable(),
    lapsCompleted: z.number().int().nonnegative(),
    totalLaps: z.number().int().positive(),
    redFlagged: z.boolean(),
  })
  .superRefine((input, ctx) => {
    if (input.lapsCompleted > input.totalLaps) {
      ctx.addIssue({
        code: 'custom',
        path: ['lapsCompleted'],
        message: 'lapsCompleted tidak boleh melebihi totalLaps.',
      });
    }

    if (!input.redFlagged && input.lapsCompleted !== input.totalLaps) {
      ctx.addIssue({
        code: 'custom',
        path: ['lapsCompleted'],
        message: 'Balapan tanpa red flag harus menyelesaikan seluruh totalLaps.',
      });
    }

    if (input.redFlagged && input.lapsCompleted >= input.totalLaps) {
      ctx.addIssue({
        code: 'custom',
        path: ['redFlagged'],
        message: 'Balapan red flag harus memiliki lapsCompleted < totalLaps.',
      });
    }

    const finishSet = new Set<string>();
    for (const code of input.finishOrder) {
      if (finishSet.has(code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['finishOrder'],
          message: `finishOrder mengandung kode negara duplikat: ${code}.`,
        });
        break;
      }
      finishSet.add(code);
    }

    const dnfSet = new Set<string>();
    for (const code of input.dnfCodes) {
      if (dnfSet.has(code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['dnfCodes'],
          message: `dnfCodes mengandung kode negara duplikat: ${code}.`,
        });
        break;
      }
      dnfSet.add(code);
    }

    for (const code of dnfSet) {
      if (finishSet.has(code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['dnfCodes'],
          message: `Negara ${code} tidak boleh berada di finishOrder dan dnfCodes sekaligus.`,
        });
      }
    }

    if (finishSet.size + dnfSet.size === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['finishOrder'],
        message: 'Balapan wajib memiliki minimal 1 peserta.',
      });
    }

    if (input.lapsCompleted === 0 && input.fastestLapCode !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['fastestLapCode'],
        message: 'fastestLapCode harus null jika belum ada lap yang selesai.',
      });
    }

    if (
      input.fastestLapCode !== null &&
      !finishSet.has(input.fastestLapCode) &&
      !dnfSet.has(input.fastestLapCode)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['fastestLapCode'],
        message: 'fastestLapCode harus merupakan peserta balapan.',
      });
    }
  });

export const RaceRecordSchema = z
  .object({
    id: z.string().min(1),
    globalRound: z.number().int().min(1).max(70),
    stage: ActiveStageIdSchema,
    groupId: z.string().min(1),
    regionId: RegionIdSchema.optional(),
    stageRound: z.number().int().min(1),
    gridSize: z.number().int().positive(),
    participantCodes: z.array(CountryCodeSchema).min(1),
    status: RaceStatusSchema,
    result: RaceResultInputSchema.nullable(),
    pointScale: PointScaleSchema.nullable(),
    pointsAwarded: z.record(CountryCodeSchema, z.number().nonnegative()),
    completedAt: z.iso.datetime().nullable(),
  })
  .superRefine((race, ctx) => {
    if (race.status === 'completed' && (race.result === null || race.pointScale === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'Balapan completed wajib memiliki result dan pointScale.',
      });
    }
    if (race.status === 'scheduled' && (race.result !== null || race.pointScale !== null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'Balapan scheduled tidak boleh memiliki result atau pointScale.',
      });
    }
  });

export const StandingRowSchema = z.object({
  rank: z.number().int().positive(),
  countryCode: CountryCodeSchema,
  points: z.number().nonnegative(),
  racesCompleted: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  podiums: z.number().int().nonnegative(),
  fastestLaps: z.number().int().nonnegative(),
  bestFinish: z.number().int().positive().nullable(),
  dnfCount: z.number().int().nonnegative(),
});

export const GroupStandingSchema = z.object({
  groupId: z.string().min(1),
  stage: ActiveStageIdSchema,
  regionId: RegionIdSchema.optional(),
  label: z.string().min(1),
  participantCodes: z.array(CountryCodeSchema).min(1),
  rows: z.array(StandingRowSchema),
  completedRaces: z.number().int().nonnegative(),
  totalRaces: z.number().int().positive(),
});

export const RegionalGroupSchema = z.object({
  id: z.string().min(3),
  regionId: RegionIdSchema,
  label: RegionalGroupLabelSchema,
  countryCodes: z.array(CountryCodeSchema).min(1),
  gridSize: z.number().int().positive(),
  qualifiersCount: z.number().int().positive(),
});

const REGION_DRAW_CONSTRAINTS: readonly {
  readonly id: RegionId;
  readonly groupSizes: readonly number[];
  readonly qualifiersPerGroup: readonly number[];
}[] = [
  { id: 'africa', groupSizes: [18, 18, 18], qualifiersPerGroup: [7, 7, 7] },
  { id: 'americas_oceania', groupSizes: [17, 16, 16], qualifiersPerGroup: [8, 7, 7] },
  { id: 'asia', groupSizes: [16, 16, 16], qualifiersPerGroup: [7, 7, 7] },
  { id: 'europe', groupSizes: [22, 22], qualifiersPerGroup: [11, 11] },
];

const REGIONAL_LABELS: readonly RegionalGroupLabel[] = ['A', 'B', 'C'];

export const GroupDrawResultSchema = z
  .object({
    seed: z.string().min(1).optional(),
    drawnAt: z.iso.datetime(),
    regions: z.object({
      africa: z.array(RegionalGroupSchema),
      americas_oceania: z.array(RegionalGroupSchema),
      asia: z.array(RegionalGroupSchema),
      europe: z.array(RegionalGroupSchema),
    }),
  })
  .superRefine((draw, ctx) => {
    const uniqueCodes = new Set<string>();

    for (const constraint of REGION_DRAW_CONSTRAINTS) {
      const groups = draw.regions[constraint.id];
      if (groups.length !== constraint.groupSizes.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['regions', constraint.id],
          message: `Region ${constraint.id} harus memiliki ${constraint.groupSizes.length} grup.`,
        });
        continue;
      }

      groups.forEach((group, idx) => {
        const expectedSize = constraint.groupSizes[idx];
        const expectedQualifiers = constraint.qualifiersPerGroup[idx];
        const expectedLabel = REGIONAL_LABELS[idx];

        if (group.regionId !== constraint.id) {
          ctx.addIssue({
            code: 'custom',
            path: ['regions', constraint.id, idx, 'regionId'],
            message: `regionId grup harus ${constraint.id}.`,
          });
        }
        if (group.label !== expectedLabel) {
          ctx.addIssue({
            code: 'custom',
            path: ['regions', constraint.id, idx, 'label'],
            message: `Label grup harus ${expectedLabel}.`,
          });
        }
        if (group.countryCodes.length !== expectedSize || group.gridSize !== expectedSize) {
          ctx.addIssue({
            code: 'custom',
            path: ['regions', constraint.id, idx, 'countryCodes'],
            message: `Grup ${group.id} harus berisi tepat ${expectedSize} negara.`,
          });
        }
        if (group.qualifiersCount !== expectedQualifiers) {
          ctx.addIssue({
            code: 'custom',
            path: ['regions', constraint.id, idx, 'qualifiersCount'],
            message: `qualifiersCount grup ${group.id} harus ${expectedQualifiers}.`,
          });
        }

        for (const code of group.countryCodes) {
          if (uniqueCodes.has(code)) {
            ctx.addIssue({
              code: 'custom',
              path: ['regions', constraint.id, idx, 'countryCodes'],
              message: `Kode negara duplikat ditemukan: ${code}.`,
            });
          }
          uniqueCodes.add(code);
        }
      });
    }

    if (uniqueCodes.size !== 195) {
      ctx.addIssue({
        code: 'custom',
        path: ['regions'],
        message: `Total negara unik hasil draw (${uniqueCodes.size}) harus tepat 195.`,
      });
    }
  });

export const RegionalGroupQualificationResultSchema = z
  .object({
    regionId: RegionIdSchema,
    qualifiedCodes: z.array(CountryCodeSchema).length(22),
    directQualifiers: z.array(CountryCodeSchema),
    fastestLapWinnerCode: CountryCodeSchema.nullable(),
    fastestLapBonusCode: CountryCodeSchema.nullable(),
    fastestLapOverflow: z.boolean(),
    overflowSourceGroupId: z.string().min(1).nullable(),
    eliminatedCodes: z.array(CountryCodeSchema),
  })
  .superRefine((qual, ctx) => {
    const qualifiedSet = new Set(qual.qualifiedCodes);
    if (qualifiedSet.size !== qual.qualifiedCodes.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['qualifiedCodes'],
        message: 'qualifiedCodes tidak boleh mengandung kode negara duplikat.',
      });
    }
    for (const code of qual.eliminatedCodes) {
      if (qualifiedSet.has(code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['eliminatedCodes'],
          message: `Negara ${code} tidak boleh muncul di qualifiedCodes dan eliminatedCodes sekaligus.`,
        });
      }
    }
  });

export const RegionalFinalRegionBreakdownSchema = z.object({
  regionId: RegionIdSchema,
  directWorldChampionshipCodes: z.array(CountryCodeSchema).length(5),
  playoffCodes: z.array(CountryCodeSchema).length(5),
  eliminatedCodes: z.array(CountryCodeSchema).length(12),
});

export const RegionalFinalsQualificationResultSchema = z
  .object({
    directWorldChampionshipCodes: z.array(CountryCodeSchema).length(20),
    playoffCodes: z.array(CountryCodeSchema).length(20),
    eliminatedCodes: z.array(CountryCodeSchema).length(48),
    byRegion: z.object({
      africa: RegionalFinalRegionBreakdownSchema,
      americas_oceania: RegionalFinalRegionBreakdownSchema,
      asia: RegionalFinalRegionBreakdownSchema,
      europe: RegionalFinalRegionBreakdownSchema,
    }),
  })
  .superRefine((finals, ctx) => {
    const allCodes = [
      ...finals.directWorldChampionshipCodes,
      ...finals.playoffCodes,
      ...finals.eliminatedCodes,
    ];
    if (new Set(allCodes).size !== 88) {
      ctx.addIssue({
        code: 'custom',
        path: ['directWorldChampionshipCodes'],
        message: 'Total peserta unik Regional Finals (20 WC + 20 Play-off + 48 gugur) harus tepat 88.',
      });
    }
  });

export const PlayoffQualificationResultSchema = z
  .object({
    qualifiedCodes: z.array(CountryCodeSchema).length(2),
    eliminatedCodes: z.array(CountryCodeSchema).length(18),
  })
  .superRefine((playoff, ctx) => {
    const allCodes = [...playoff.qualifiedCodes, ...playoff.eliminatedCodes];
    if (new Set(allCodes).size !== 20) {
      ctx.addIssue({
        code: 'custom',
        path: ['qualifiedCodes'],
        message: 'Total peserta unik Play-off (2 lolos + 18 gugur) harus tepat 20.',
      });
    }
  });

export const SeasonStateSchema = z
  .object({
    seasonId: z.string().min(1),
    status: z.enum(['in_progress', 'completed']),
    currentStage: StageIdSchema,
    totalPlannedRaces: z.literal(70),
    completedRacesCount: z.number().int().min(0).max(70),
    groupDraw: GroupDrawResultSchema,
    races: z.array(RaceRecordSchema).max(70),
    standings: z.object({
      groupStage: z.array(GroupStandingSchema),
      regionalFinals: z.array(GroupStandingSchema),
      playoff: GroupStandingSchema.nullable(),
      worldChampionship: GroupStandingSchema.nullable(),
    }),
    qualifications: z.object({
      regionalGroups: z.object({
        africa: RegionalGroupQualificationResultSchema.optional(),
        americas_oceania: RegionalGroupQualificationResultSchema.optional(),
        asia: RegionalGroupQualificationResultSchema.optional(),
        europe: RegionalGroupQualificationResultSchema.optional(),
      }),
      regionalFinals: RegionalFinalsQualificationResultSchema.nullable(),
      playoff: PlayoffQualificationResultSchema.nullable(),
      worldChampionshipParticipants: z.array(CountryCodeSchema),
    }),
    champion: CountryCodeSchema.nullable(),
  })
  .superRefine((season, ctx) => {
    const actualCompleted = season.races.filter((race) => race.status === 'completed').length;
    if (season.completedRacesCount !== actualCompleted) {
      ctx.addIssue({
        code: 'custom',
        path: ['completedRacesCount'],
        message: `completedRacesCount (${season.completedRacesCount}) tidak cocok dengan jumlah balapan completed (${actualCompleted}).`,
      });
    }

    const isCompletedStatus = season.status === 'completed';
    const isCompletedStage = season.currentStage === 'completed';
    if (isCompletedStatus !== isCompletedStage) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'status === "completed" harus sinkron dengan currentStage === "completed".',
      });
    }

    if (isCompletedStatus) {
      if (season.completedRacesCount !== 70) {
        ctx.addIssue({
          code: 'custom',
          path: ['completedRacesCount'],
          message: 'Musim completed harus menyelesaikan seluruh 70 balapan.',
        });
      }
      if (season.champion === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['champion'],
          message: 'Musim completed wajib menetapkan champion.',
        });
      }
    } else if (season.champion !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['champion'],
        message: 'Champion tidak boleh ditetapkan sebelum musim selesai.',
      });
    }
  });
