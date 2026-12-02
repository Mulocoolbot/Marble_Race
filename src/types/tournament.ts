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

const RegionIdSchema = z.enum(['africa', 'americas_oceania', 'asia', 'europe']);

const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-F]{6}$/, 'Warna bendera harus menggunakan format hex #RRGGBB.');

export const CountrySchema = z.object({
  code: z.string().regex(/^[A-Z]{3}$/, 'Kode negara harus ISO 3166-1 alpha-3 huruf besar.'),
  name: z.string().min(2),
  region: RegionIdSchema,
  flagColors: z.tuple([HexColorSchema, HexColorSchema]).rest(HexColorSchema),
});

export const RegionConfigSchema = z
  .object({
    id: RegionIdSchema,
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
