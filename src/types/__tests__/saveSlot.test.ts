import { describe, expect, it } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { simulateMockRace } from '../../engine/mockRaceSimulator';
import { createInitialSeason, recordRaceResult } from '../../engine/seasonManager';
import { SeasonStateSchema } from '../schemas';
import {
  estimateUtf8ByteSize,
  extractSaveSlotMetadata,
  MAX_SAFE_PAYLOAD_BYTES,
  normalizeFirestoreTimestamp,
  SAVE_SLOT_SCHEMA_VERSION,
  SaveSlotMetadataSchema,
  stripUndefinedDeep,
  timestampToEpochMs,
} from '../saveSlot';
import type { RaceResultInput, SeasonState } from '../tournament';

function buildCompletedSeason(seed: string): SeasonState {
  const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng(seed), {
    seed,
    drawnAt: '2026-12-02T00:00:00.000Z',
  });
  let season = createInitialSeason(draw, { seasonId: `season-${seed}` });
  const raceRng = createSeededRng(`${seed}-races`);

  while (season.currentStage !== 'completed') {
    const nextRace = season.races.find(
      (race) => race.status === 'scheduled' && race.stage === season.currentStage,
    );
    if (!nextRace) {
      throw new Error('Expected scheduled race');
    }
    const result: RaceResultInput = simulateMockRace(nextRace.participantCodes, 10, {
      rng: raceRng,
      scenario: nextRace.globalRound % 11 === 0 ? 'red_flag_under_half' : 'normal',
      dnfCount: nextRace.globalRound % 4 === 0 ? 2 : 0,
    });
    season = recordRaceResult(season, nextRace.id, result, {
      completedAt: '2026-12-02T00:00:00.000Z',
    });
  }

  return season;
}

describe('SaveSlot types, schemas, and serialization helpers', () => {
  it('validates SaveSlotMetadataSchema and rejects mismatched slotId/slotNumber', () => {
    const valid = SaveSlotMetadataSchema.safeParse({
      slotId: 'slot_2',
      slotNumber: 2,
      seasonName: 'Musim Uji 2026',
      seasonId: 'season-uji-2026',
      currentStage: 'group_stage',
      completedRaces: 5,
      totalRaces: 70,
      champion: null,
      schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
      updatedAt: '2026-12-02T12:00:00.000Z',
    });
    expect(valid.success).toBe(true);

    const mismatched = SaveSlotMetadataSchema.safeParse({
      slotId: 'slot_1',
      slotNumber: 3,
      seasonName: 'Musim Salah',
      seasonId: 'season-salah',
      currentStage: 'group_stage',
      completedRaces: 0,
      totalRaces: 70,
      champion: null,
      schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
      updatedAt: '2026-12-02T12:00:00.000Z',
    });
    expect(mismatched.success).toBe(false);
  });

  it('strips undefined fields deeply while preserving SeasonStateSchema validity', () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('strip-test'), {
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-strip-test' });
    const withUndefined = {
      ...season,
      groupDraw: {
        ...season.groupDraw,
        seed: undefined,
      },
      races: season.races.map((race, idx) =>
        idx === 0 ? { ...race, regionId: undefined } : race,
      ),
    };

    const stripped = stripUndefinedDeep(withUndefined);
    expect('seed' in stripped.groupDraw).toBe(false);
    expect('regionId' in stripped.races[0]!).toBe(false);
    expect(SeasonStateSchema.safeParse(stripped).success).toBe(true);
  });

  it('keeps full 70-race SeasonState JSON well below Firestore 1 MiB limit', () => {
    const completedSeason = buildCompletedSeason('size-budget-2026');
    const stripped = stripUndefinedDeep(completedSeason);
    const byteSize = estimateUtf8ByteSize(stripped);

    expect(byteSize).toBeGreaterThan(50_000);
    expect(byteSize).toBeLessThan(200_000);
    expect(byteSize).toBeLessThan(MAX_SAFE_PAYLOAD_BYTES);

    const metadata = extractSaveSlotMetadata(
      'slot_3',
      '  Musim Penuh 2026  ',
      stripped,
      '2026-12-02T15:00:00.000Z',
    );
    expect(metadata.slotNumber).toBe(3);
    expect(metadata.seasonName).toBe('Musim Penuh 2026');
    expect(metadata.completedRaces).toBe(70);
    expect(metadata.champion).toBe(completedSeason.champion);
  });

  it('normalizes Firestore Timestamps, serialized seconds, epoch ms, Dates, and pending sentinels consistently', () => {
    const fakeTimestamp = { toDate: () => new Date('2026-12-02T10:30:00.000Z') };
    const fakeMillisTimestamp = { toMillis: () => Date.parse('2026-12-02T10:45:00.000Z') };
    const plainSeconds = { seconds: 1764673200, nanoseconds: 0 };
    const underscoreSeconds = { _seconds: 1764673200, _nanoseconds: 500_000_000 };

    expect(normalizeFirestoreTimestamp(fakeTimestamp)).toBe('2026-12-02T10:30:00.000Z');
    expect(normalizeFirestoreTimestamp(fakeMillisTimestamp)).toBe('2026-12-02T10:45:00.000Z');
    expect(normalizeFirestoreTimestamp(plainSeconds)).toBe('2025-12-02T11:00:00.000Z');
    expect(normalizeFirestoreTimestamp(underscoreSeconds)).toBe('2025-12-02T11:00:00.500Z');
    expect(normalizeFirestoreTimestamp(Date.parse('2026-12-02T11:00:00.000Z'))).toBe(
      '2026-12-02T11:00:00.000Z',
    );
    expect(normalizeFirestoreTimestamp(new Date('2026-12-02T11:00:00.000Z'))).toBe(
      '2026-12-02T11:00:00.000Z',
    );
    expect(normalizeFirestoreTimestamp('2026-12-02T11:30:00.000Z')).toBe(
      '2026-12-02T11:30:00.000Z',
    );

    const pendingFallback = '2026-12-02T12:00:00.000Z';
    expect(normalizeFirestoreTimestamp(null, pendingFallback)).toBe(pendingFallback);
    expect(normalizeFirestoreTimestamp(undefined)).not.toBe('1970-01-01T00:00:00.000Z');
    expect(timestampToEpochMs(fakeTimestamp)).toBe(Date.parse('2026-12-02T10:30:00.000Z'));
  });
});
