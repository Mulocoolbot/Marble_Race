import { describe, expect, it } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { REGIONS } from '../../data/regions';
import { GroupDrawResultSchema } from '../../types/schemas';
import { createSeededRng, generateRegionalGroupDraw } from '../draw';

describe('Random Regional Group Draw Engine', () => {
  it('partitions all 195 unique countries into exact regional group sizes without missing any', () => {
    const draw = generateRegionalGroupDraw(
      COUNTRIES,
      createSeededRng('sprint2-draw'),
      { seed: 'sprint2-draw', drawnAt: '2026-12-02T00:00:00.000Z' },
    );

    expect(GroupDrawResultSchema.safeParse(draw).success).toBe(true);

    const countryRegionByCode = new Map(COUNTRIES.map((c) => [c.code, c.region]));
    const seenCodes = new Set<string>();

    for (const regionConfig of REGIONS) {
      const groups = draw.regions[regionConfig.id];
      expect(groups).toHaveLength(regionConfig.groupSizes.length);

      groups.forEach((group, idx) => {
        expect(group.gridSize).toBe(regionConfig.groupSizes[idx]);
        expect(group.countryCodes).toHaveLength(regionConfig.groupSizes[idx]);
        expect(group.qualifiersCount).toBe(regionConfig.qualifiersPerGroup[idx]);

        for (const code of group.countryCodes) {
          expect(countryRegionByCode.get(code)).toBe(regionConfig.id);
          seenCodes.add(code);
        }
      });
    }

    expect(seenCodes.size).toBe(195);
  });

  it('produces reproducible draws for the same seed regardless of input order and differs on another seed', () => {
    const drawA = generateRegionalGroupDraw(
      COUNTRIES,
      createSeededRng('alpha-seed'),
      { seed: 'alpha-seed', drawnAt: '2026-12-02T00:00:00.000Z' },
    );
    const drawB = generateRegionalGroupDraw(
      [...COUNTRIES].reverse(),
      createSeededRng('alpha-seed'),
      { seed: 'alpha-seed', drawnAt: '2026-12-02T00:00:00.000Z' },
    );
    const drawOther = generateRegionalGroupDraw(
      COUNTRIES,
      createSeededRng('beta-seed'),
      { seed: 'beta-seed', drawnAt: '2026-12-02T00:00:00.000Z' },
    );

    expect(drawA).toEqual(drawB);
    expect(drawA.regions.africa[0].countryCodes).not.toEqual(
      drawOther.regions.africa[0].countryCodes,
    );
  });

  it('supports default RNG in production mode without explicit rng argument', () => {
    const draw = generateRegionalGroupDraw(COUNTRIES);
    expect(GroupDrawResultSchema.safeParse(draw).success).toBe(true);
  });
});
