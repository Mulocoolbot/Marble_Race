import { z } from 'zod';
import {
  CountrySchema,
  DNF_REASONS,
  MARBLE_PATTERNS,
  RACE_WEATHERS,
  RED_FLAG_REASONS,
  RegionConfigSchema,
  STAGE_IDS,
  type RegionalGroupLabel,
  type RegionId,
} from './tournament';

export { CountrySchema, RegionConfigSchema };

export const RegionIdSchema = z.enum(['africa', 'americas_oceania', 'asia', 'europe']);

export const CountryCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/, 'Country code must be uppercase ISO 3166-1 alpha-3.');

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

export const MarblePatternSchema = z.enum(MARBLE_PATTERNS);

export const RaceWeatherSchema = z.enum(RACE_WEATHERS);

export const DnfReasonSchema = z.enum(DNF_REASONS);

export const DnfDetailSchema = z.object({
  reason: DnfReasonSchema,
  lap: z.number().int().min(1),
});

export const RedFlagReasonSchema = z.enum(RED_FLAG_REASONS);

export const TrackIdSchema = z
  .string()
  .regex(/^[a-z0-9_-]{2,48}$/, 'trackId must be a 2-48 character lowercase slug.');

export const RacerNameSchema = z.string().trim().min(2).max(48);

export const RacerRosterSchema = z.record(CountryCodeSchema, RacerNameSchema);

function validateParticipantPermutation(
  candidate: readonly string[],
  expectedSet: ReadonlySet<string>,
  fieldName: string,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (const code of candidate) {
    if (seen.has(code)) {
      ctx.addIssue({
        code: 'custom',
        path: [fieldName],
        message: `${fieldName} contains duplicate country code: ${code}.`,
      });
      return;
    }
    if (!expectedSet.has(code)) {
      ctx.addIssue({
        code: 'custom',
        path: [fieldName],
        message: `${fieldName} contains unknown participant code: ${code}.`,
      });
      return;
    }
    seen.add(code);
  }
  if (seen.size !== expectedSet.size) {
    ctx.addIssue({
      code: 'custom',
      path: [fieldName],
      message: `${fieldName} length (${seen.size}) must match participant count (${expectedSet.size}).`,
    });
  }
}

export const RaceResultInputSchema = z
  .object({
    finishOrder: z.array(CountryCodeSchema),
    dnfCodes: z.array(CountryCodeSchema),
    fastestLapCode: CountryCodeSchema.nullable(),
    lapsCompleted: z.number().int().nonnegative(),
    totalLaps: z.number().int().positive(),
    redFlagged: z.boolean(),
    trackId: TrackIdSchema.optional(),
    weather: RaceWeatherSchema.optional(),
    qualifyingGrid: z.array(CountryCodeSchema).min(1).optional(),
    dnfDetails: z.record(CountryCodeSchema, DnfDetailSchema).optional(),
    redFlagReason: RedFlagReasonSchema.nullable().optional(),
    fastestLapMs: z.number().int().positive().max(600_000).nullable().optional(),
  })
  .superRefine((input, ctx) => {
    if (input.lapsCompleted > input.totalLaps) {
      ctx.addIssue({
        code: 'custom',
        path: ['lapsCompleted'],
        message: 'lapsCompleted cannot exceed totalLaps.',
      });
    }

    if (!input.redFlagged && input.lapsCompleted !== input.totalLaps) {
      ctx.addIssue({
        code: 'custom',
        path: ['lapsCompleted'],
        message: 'A race without a red flag must complete all totalLaps.',
      });
    }

    if (input.redFlagged && input.lapsCompleted >= input.totalLaps) {
      ctx.addIssue({
        code: 'custom',
        path: ['redFlagged'],
        message: 'A red-flagged race must have lapsCompleted < totalLaps.',
      });
    }

    if (!input.redFlagged && input.redFlagReason !== undefined && input.redFlagReason !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['redFlagReason'],
        message: 'redFlagReason must be null or omitted when redFlagged is false.',
      });
    }

    const finishSet = new Set<string>();
    for (const code of input.finishOrder) {
      if (finishSet.has(code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['finishOrder'],
          message: `finishOrder contains duplicate country code: ${code}.`,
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
          message: `dnfCodes contains duplicate country code: ${code}.`,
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
          message: `Country ${code} cannot appear in both finishOrder and dnfCodes.`,
        });
      }
    }

    if (finishSet.size + dnfSet.size === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['finishOrder'],
        message: 'A race must have at least 1 participant.',
      });
    }

    if (input.qualifyingGrid !== undefined) {
      const participantSet = new Set([...finishSet, ...dnfSet]);
      validateParticipantPermutation(input.qualifyingGrid, participantSet, 'qualifyingGrid', ctx);
    }

    if (input.dnfDetails !== undefined) {
      for (const [code, detail] of Object.entries(input.dnfDetails)) {
        if (!dnfSet.has(code)) {
          ctx.addIssue({
            code: 'custom',
            path: ['dnfDetails', code],
            message: `dnfDetails key ${code} must be listed in dnfCodes.`,
          });
        }
        if (detail.lap > input.totalLaps) {
          ctx.addIssue({
            code: 'custom',
            path: ['dnfDetails', code, 'lap'],
            message: `DNF lap (${detail.lap}) for ${code} cannot exceed totalLaps (${input.totalLaps}).`,
          });
        }
      }
    }

    if (input.lapsCompleted === 0 && input.fastestLapCode !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['fastestLapCode'],
        message: 'fastestLapCode must be null when zero laps have been completed.',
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
        message: 'fastestLapCode must belong to a race participant.',
      });
    }

    if (
      input.fastestLapCode === null &&
      input.fastestLapMs !== undefined &&
      input.fastestLapMs !== null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['fastestLapMs'],
        message: 'fastestLapMs must be null or omitted when fastestLapCode is null.',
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
    trackId: TrackIdSchema.optional(),
    weather: RaceWeatherSchema.optional(),
    qualifyingGrid: z.array(CountryCodeSchema).min(1).optional(),
    dnfDetails: z.record(CountryCodeSchema, DnfDetailSchema).optional(),
    redFlagReason: RedFlagReasonSchema.nullable().optional(),
    fastestLapMs: z.number().int().positive().max(600_000).nullable().optional(),
  })
  .superRefine((race, ctx) => {
    if (race.qualifyingGrid !== undefined) {
      validateParticipantPermutation(
        race.qualifyingGrid,
        new Set(race.participantCodes),
        'qualifyingGrid',
        ctx,
      );
    }

    if (race.status === 'completed' && (race.result === null || race.pointScale === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'A completed race must include result and pointScale.',
      });
    }
    if (race.status === 'scheduled') {
      if (race.result !== null || race.pointScale !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['status'],
          message: 'A scheduled race cannot include result or pointScale.',
        });
      }
      if (
        race.dnfDetails !== undefined ||
        (race.redFlagReason !== undefined && race.redFlagReason !== null) ||
        (race.fastestLapMs !== undefined && race.fastestLapMs !== null)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['status'],
          message: 'A scheduled race cannot include post-race details.',
        });
      }
    }

    if (race.status === 'completed' && race.result !== null) {
      if (race.dnfDetails !== undefined) {
        const dnfSet = new Set(race.result.dnfCodes);
        for (const code of Object.keys(race.dnfDetails)) {
          if (!dnfSet.has(code)) {
            ctx.addIssue({
              code: 'custom',
              path: ['dnfDetails', code],
              message: `dnfDetails key ${code} must belong to result.dnfCodes.`,
            });
          }
        }
      }
      if (race.redFlagReason !== undefined && race.redFlagReason !== null && !race.result.redFlagged) {
        ctx.addIssue({
          code: 'custom',
          path: ['redFlagReason'],
          message: 'redFlagReason requires result.redFlagged to be true.',
        });
      }
      if (
        race.fastestLapMs !== undefined &&
        race.fastestLapMs !== null &&
        race.result.fastestLapCode === null
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['fastestLapMs'],
          message: 'fastestLapMs requires a non-null result.fastestLapCode.',
        });
      }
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
          message: `Region ${constraint.id} must have ${constraint.groupSizes.length} groups.`,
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
            message: `Group regionId must be ${constraint.id}.`,
          });
        }
        if (group.label !== expectedLabel) {
          ctx.addIssue({
            code: 'custom',
            path: ['regions', constraint.id, idx, 'label'],
            message: `Group label must be ${expectedLabel}.`,
          });
        }
        if (group.countryCodes.length !== expectedSize || group.gridSize !== expectedSize) {
          ctx.addIssue({
            code: 'custom',
            path: ['regions', constraint.id, idx, 'countryCodes'],
            message: `Group ${group.id} must contain exactly ${expectedSize} countries.`,
          });
        }
        if (group.qualifiersCount !== expectedQualifiers) {
          ctx.addIssue({
            code: 'custom',
            path: ['regions', constraint.id, idx, 'qualifiersCount'],
            message: `qualifiersCount for group ${group.id} must be ${expectedQualifiers}.`,
          });
        }

        for (const code of group.countryCodes) {
          if (uniqueCodes.has(code)) {
            ctx.addIssue({
              code: 'custom',
              path: ['regions', constraint.id, idx, 'countryCodes'],
              message: `Duplicate country code found: ${code}.`,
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
        message: `Total unique countries in draw (${uniqueCodes.size}) must equal 195.`,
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
        message: 'qualifiedCodes must not contain duplicate country codes.',
      });
    }
    for (const code of qual.eliminatedCodes) {
      if (qualifiedSet.has(code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['eliminatedCodes'],
          message: `Country ${code} cannot appear in both qualifiedCodes and eliminatedCodes.`,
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
        message: 'Total unique Regional Finals entries (20 WC + 20 Play-off + 48 eliminated) must equal 88.',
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
        message: 'Total unique Play-off entries (2 qualified + 18 eliminated) must equal 20.',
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
    racerRoster: RacerRosterSchema.optional(),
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
    if (season.racerRoster !== undefined) {
      const drawnCodes = new Set<string>();
      for (const regionGroups of Object.values(season.groupDraw.regions)) {
        for (const group of regionGroups) {
          for (const code of group.countryCodes) {
            drawnCodes.add(code);
          }
        }
      }
      const rosterCodes = Object.keys(season.racerRoster);
      if (rosterCodes.length !== drawnCodes.size) {
        ctx.addIssue({
          code: 'custom',
          path: ['racerRoster'],
          message: `racerRoster must contain exactly ${drawnCodes.size} countries (received ${rosterCodes.length}).`,
        });
      } else {
        for (const code of rosterCodes) {
          if (!drawnCodes.has(code)) {
            ctx.addIssue({
              code: 'custom',
              path: ['racerRoster', code],
              message: `racerRoster entry ${code} is not part of the season groupDraw.`,
            });
            break;
          }
        }
      }
    }

    const actualCompleted = season.races.filter((race) => race.status === 'completed').length;
    if (season.completedRacesCount !== actualCompleted) {
      ctx.addIssue({
        code: 'custom',
        path: ['completedRacesCount'],
        message: `completedRacesCount (${season.completedRacesCount}) does not match completed races (${actualCompleted}).`,
      });
    }

    const isCompletedStatus = season.status === 'completed';
    const isCompletedStage = season.currentStage === 'completed';
    if (isCompletedStatus !== isCompletedStage) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'status === "completed" must stay synchronized with currentStage === "completed".',
      });
    }

    if (isCompletedStatus) {
      if (season.completedRacesCount !== 70) {
        ctx.addIssue({
          code: 'custom',
          path: ['completedRacesCount'],
          message: 'A completed season must finish all 70 races.',
        });
      }
      if (season.champion === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['champion'],
          message: 'A completed season must assign a champion.',
        });
      }
    } else if (season.champion !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['champion'],
        message: 'Champion cannot be assigned before the season is completed.',
      });
    }
  });
