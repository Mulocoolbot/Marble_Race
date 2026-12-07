import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { CountrySchema, RegionConfigSchema } from '../../types/tournament';
import { COUNTRIES, COUNTRY_BY_CODE, getCountriesByRegion, getCountryCountsByRegion } from '../countries';
import { getOfficialFlagUrl, OFFICIAL_FLAG_ASSET_COUNT } from '../flagAssets';
import { REGIONS, getRegionQualifierCount } from '../regions';

describe('Marble GP — 195 Countries Database', () => {
  afterEach(() => {
    cleanup();
  });

  it('contains exactly 195 sovereign countries', () => {
    expect(COUNTRIES).toHaveLength(195);
  });

  it('has exact per-region counts (54, 49, 48, 44)', () => {
    const counts = getCountryCountsByRegion(COUNTRIES);
    expect(counts).toEqual({
      africa: 54,
      americas_oceania: 49,
      asia: 48,
      europe: 44,
    });

    for (const region of REGIONS) {
      expect(getCountriesByRegion(region.id)).toHaveLength(region.expectedCount);
    }
  });

  it('places transcontinental and UN observer states in their designated regions without duplicates', () => {
    const byCode = new Map(COUNTRIES.map((country) => [country.code, country]));

    for (const code of ['TUR', 'KAZ', 'ARM', 'AZE', 'GEO', 'CYP', 'PSE']) {
      expect(byCode.get(code)?.region).toBe('asia');
    }

    for (const code of ['RUS', 'VAT']) {
      expect(byCode.get(code)?.region).toBe('europe');
    }

    expect(byCode.get('EGY')?.region).toBe('africa');
  });

  it('guarantees unique ISO codes, unique names, valid hex flagColors, marblePattern, and 10 unique racer names for all 195 countries', () => {
    const codes = new Set<string>();
    const names = new Set<string>();
    const globalRacerNames = new Set<string>();
    const hexRegex = /^#[0-9A-F]{6}$/;
    const asciiNameRegex = /^[A-Za-z' -]+$/;
    const forbiddenStubRegex = /\b(racer|driver|player|test|john doe|sample)\b|\d/i;
    const colorGroups = new Map<string, Set<string>>();

    for (const country of COUNTRIES) {
      expect(CountrySchema.safeParse(country).success).toBe(true);
      codes.add(country.code);
      names.add(country.name);
      expect(country.flagColors.length).toBeGreaterThanOrEqual(2);
      for (const hex of country.flagColors) {
        expect(hex).toMatch(hexRegex);
      }

      const colorKey = [...country.flagColors].sort().join(',');
      const patternsInGroup = colorGroups.get(colorKey) ?? new Set<string>();
      expect(patternsInGroup.has(country.marblePattern)).toBe(false);
      patternsInGroup.add(country.marblePattern);
      colorGroups.set(colorKey, patternsInGroup);

      expect(country.racerPool).toHaveLength(10);
      for (const racerName of country.racerPool) {
        expect(racerName.trim()).toBe(racerName);
        expect(racerName).toMatch(asciiNameRegex);
        expect(racerName).not.toMatch(forbiddenStubRegex);
        const normalized = racerName.toLowerCase();
        expect(globalRacerNames.has(normalized)).toBe(false);
        globalRacerNames.add(normalized);
      }
    }

    expect(codes.size).toBe(195);
    expect(names.size).toBe(195);
    expect(globalRacerNames.size).toBe(1950);

    const byCode = new Map(COUNTRIES.map((country) => [country.code, country]));
    const similarFlagPatterns = new Set([
      byCode.get('IDN')?.marblePattern,
      byCode.get('MCO')?.marblePattern,
      byCode.get('POL')?.marblePattern,
    ]);
    expect(similarFlagPatterns.size).toBe(3);
  });

  it('maps 195/195 countries to unique lowercase ISO 3166-1 alpha-2 codes with real flag-icons SVG files', () => {
    const iso2Set = new Set<string>();
    const flagDir = resolve(process.cwd(), 'node_modules/flag-icons/flags/4x3');

    expect(OFFICIAL_FLAG_ASSET_COUNT).toBeGreaterThanOrEqual(195);

    for (const country of COUNTRIES) {
      expect(country.iso2).toMatch(/^[a-z]{2}$/);
      expect(iso2Set.has(country.iso2)).toBe(false);
      iso2Set.add(country.iso2);

      const svgPath = resolve(flagDir, `${country.iso2}.svg`);
      expect(existsSync(svgPath)).toBe(true);
      expect(getOfficialFlagUrl(country.iso2)).toBeTruthy();
    }

    expect(iso2Set.size).toBe(195);
    expect(COUNTRY_BY_CODE.IDN?.iso2).toBe('id');
    expect(COUNTRY_BY_CODE.JPN?.iso2).toBe('jp');
    expect(COUNTRY_BY_CODE.BRA?.iso2).toBe('br');
    expect(COUNTRY_BY_CODE.GBR?.iso2).toBe('gb');
    expect(COUNTRY_BY_CODE.VAT?.iso2).toBe('va');
    expect(COUNTRY_BY_CODE.PSE?.iso2).toBe('ps');
  });

  it('validates all 4 RegionConfig entries and rejects inconsistent group sums', () => {
    expect(REGIONS).toHaveLength(4);
    const totalExpected = REGIONS.reduce((sum, region) => sum + region.expectedCount, 0);
    expect(totalExpected).toBe(195);

    for (const region of REGIONS) {
      expect(RegionConfigSchema.safeParse(region).success).toBe(true);
      const groupSum = region.groupSizes.reduce((sum, size) => sum + size, 0);
      expect(groupSum).toBe(region.expectedCount);
      expect(getRegionQualifierCount(region)).toBe(22);
    }

    const invalidRegion = {
      ...REGIONS[0],
      groupSizes: [18, 18, 17],
    };
    expect(RegionConfigSchema.safeParse(invalidRegion).success).toBe(false);
  });

  it('renders Marble GP title screen and per-region counts inside Country Directory', () => {
    render(createElement(App));
    expect(screen.getByRole('img', { name: 'Marble GP' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'START' }));
    fireEvent.click(screen.getByRole('button', { name: /Country Directory/i }));
    expect(screen.getByText('Show All (195)')).toBeInTheDocument();
    expect(screen.getByText('54')).toBeInTheDocument();
    expect(screen.getByText('49')).toBeInTheDocument();
    expect(screen.getByText('48')).toBeInTheDocument();
    expect(screen.getByText('44')).toBeInTheDocument();
  });
});
