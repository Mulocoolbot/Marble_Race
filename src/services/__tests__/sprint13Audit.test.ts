import fs from 'node:fs';
import path from 'node:path';
import type { Firestore } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import {
  createSeededRng,
  fisherYatesShuffle,
  generateRegionalGroupDraw,
} from '../../engine/draw';
import { createInitialSeason, recordRaceResult } from '../../engine/seasonManager';
import { ALL_TRACKS } from '../../racing3d/tracks';
import { createGameStore } from '../../store/useGameStore';
import {
  CAREER_SCHEMA_VERSION,
  HallOfFameDataSchema,
  type ChampionRecord,
  type HallOfFameData,
  type NationMedalEntry,
  type TrackRecordEntry,
} from '../../types/career';
import {
  createEmptySaveSlots,
  estimateUtf8ByteSize,
  MAX_SAFE_PAYLOAD_BYTES,
  type SaveSlotMetadata,
} from '../../types/saveSlot';
import type { RaceResultInput, SeasonState } from '../../types/tournament';
import type { AuthUser } from '../authService';

let remoteHallDoc: Record<string, unknown> | null = null;
const mockDoc = vi.fn();
const mockGetDoc = vi.fn();
const mockSetDoc = vi.fn();
const mockServerTimestamp = vi.fn(() => ({ __type: 'serverTimestamp' }));

const fakeDb = { app: {} } as unknown as Firestore;

vi.mock('firebase/firestore', () => ({
  doc: (...args: unknown[]) => mockDoc(...args),
  getDoc: async () => {
    mockGetDoc();
    if (!remoteHallDoc) {
      return { exists: () => false };
    }
    const snapshotData = {
      ...(JSON.parse(JSON.stringify(remoteHallDoc)) as Record<string, unknown>),
      updatedAt: { toDate: () => new Date('2026-12-03T07:35:00.000Z') },
    };
    return {
      exists: () => true,
      data: () => snapshotData,
    };
  },
  setDoc: async (_ref: unknown, data: Record<string, unknown>) => {
    mockSetDoc(_ref, data);
    // Simulate async network latency so concurrent read-modify-write races are exposed without lock
    await new Promise((resolve) => setTimeout(resolve, 15));
    const { updatedAt: _serverTs, ...rest } = data;
    remoteHallDoc = JSON.parse(JSON.stringify(rest)) as Record<string, unknown>;
  },
  serverTimestamp: () => mockServerTimestamp(),
}));

vi.mock('../firebase', () => ({
  requireFirebaseDb: () => fakeDb,
  isFirebaseConfigured: false,
  firebaseConfigError: null,
  missingFirebaseEnvKeys: [],
}));

import {
  loadHallOfFame,
  recordCompletedSeason,
  recordTrackFastestLapIfBroken,
} from '../careerService';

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
    if (!nextRace) break;

    const finishOrder = fisherYatesShuffle(nextRace.participantCodes, raceRng);
    const result: RaceResultInput = {
      finishOrder,
      dnfCodes: [],
      fastestLapCode: finishOrder[0] ?? null,
      lapsCompleted: 10,
      totalLaps: 10,
      redFlagged: false,
      fastestLapMs: 15_250,
    };

    season = recordRaceResult(season, nextRace.id, result, {
      completedAt: '2026-12-03T06:00:00.000Z',
    });
  }

  return season;
}

describe('Sprint 13 — Debugging & Bug-Hunter Audit Suite', () => {
  beforeEach(() => {
    remoteHallDoc = null;
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segments: string[]) => ({
      path: segments.join('/'),
    }));
  });

  it('1. guarantees recordCompletedSeason idempotency across completed-slot reloads, whitespace seasonId, and concurrent calls', async () => {
    const completedSeason = buildCompletedSeason('audit-idempotent');
    const authUser: AuthUser = {
      uid: 'uid-audit-13',
      displayName: 'Audit Driver',
      email: 'audit13@marblegp.test',
      photoURL: null,
    };
    const slotMetadata: SaveSlotMetadata = {
      slotId: 'slot_1',
      slotNumber: 1,
      seasonName: 'Audit Completed Cup',
      seasonId: completedSeason.seasonId,
      currentStage: 'completed',
      completedRaces: 70,
      totalRaces: 70,
      champion: completedSeason.champion,
      schemaVersion: 1,
      updatedAt: '2026-12-03T06:00:00.000Z',
    };

    const store = createGameStore({
      isFirebaseConfigured: true,
      firebaseConfigError: null,
      missingEnvKeys: [],
      subscribeAuthState: (cb) => {
        cb(authUser);
        return () => {};
      },
      listUserSlots: async () => createEmptySaveSlots(),
      loadSlot: async () => ({ metadata: slotMetadata, seasonState: completedSeason }),
      loadHallOfFame,
      recordTrackFastestLapIfBroken,
      recordCompletedSeason,
    });

    const unsub = store.getState().initAuth();
    await vi.waitFor(() => expect(store.getState().slotsLoading).toBe(false));

    // Reload completed slot 3 consecutive times -> champions & medals must be recorded ONLY ONCE
    await store.getState().loadExistingSlot('slot_1');
    await store.getState().loadExistingSlot('slot_1');
    await store.getState().loadExistingSlot('slot_1');

    expect(mockSetDoc).toHaveBeenCalledTimes(1);
    const hofAfterReloads = store.getState().hallOfFame!;
    expect(hofAfterReloads.champions).toHaveLength(1);
    expect(hofAfterReloads.champions[0]?.seasonId).toBe(completedSeason.seasonId);

    const wcRows = completedSeason.standings.worldChampionship!.rows;
    expect(hofAfterReloads.medalTally[wcRows[0]!.countryCode]?.gold).toBe(1);
    expect(hofAfterReloads.medalTally[wcRows[1]!.countryCode]?.silver).toBe(1);
    expect(hofAfterReloads.medalTally[wcRows[2]!.countryCode]?.bronze).toBe(1);

    // Whitespace-padded duplicate seasonId must still be rejected idempotently
    const paddedDuplicate = await recordCompletedSeason(
      authUser.uid,
      { ...completedSeason, seasonId: `  ${completedSeason.seasonId}  ` },
      'Audit Completed Cup',
    );
    expect(paddedDuplicate.recorded).toBe(false);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);

    // Concurrent calls for a second distinct season must serialize via per-uid lock (only 1 write)
    const secondSeason = buildCompletedSeason('audit-concurrent');
    const [resA, resB] = await Promise.all([
      recordCompletedSeason(authUser.uid, secondSeason, 'Concurrent Cup'),
      recordCompletedSeason(authUser.uid, secondSeason, 'Concurrent Cup'),
    ]);
    expect([resA.recorded, resB.recorded].filter(Boolean)).toHaveLength(1);
    expect(mockSetDoc).toHaveBeenCalledTimes(2);

    const finalHof = await loadHallOfFame(authUser.uid);
    expect(finalHof.champions).toHaveLength(2);

    // HallOfFameDataSchema itself must reject duplicate seasonId entries
    const dupCheck = HallOfFameDataSchema.safeParse({
      ...finalHof,
      champions: [finalHof.champions[0]!, finalHof.champions[0]!],
    });
    expect(dupCheck.success).toBe(false);

    unsub();
  });

  it('2. verifies firestore.rules syntax integrity, owner isolation (request.auth.uid == userId), and Hall of Fame schema bounds', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rulesText = fs.readFileSync(rulesPath, 'utf8');

    expect(rulesText).toContain("rules_version = '2';");
    expect(rulesText).toMatch(/function\s+isOwner\s*\(\s*userId\s*\)\s*\{[\s\S]*request\.auth\.uid\s*==\s*userId/);

    // Balanced braces and parentheses
    const openBraces = (rulesText.match(/\{/g) ?? []).length;
    const closeBraces = (rulesText.match(/\}/g) ?? []).length;
    const openParens = (rulesText.match(/\(/g) ?? []).length;
    const closeParens = (rulesText.match(/\)/g) ?? []).length;
    expect(openBraces).toBe(closeBraces);
    expect(openParens).toBe(closeParens);

    // Existing saveSlots + payload rules preserved
    expect(rulesText).toContain('match /users/{userId}/saveSlots/{slotId}');
    expect(rulesText).toContain('match /payload/{payloadId}');
    expect(rulesText).toContain("payloadId == 'state'");

    // Career hallOfFame rules strictly scoped to owner + docId == 'hallOfFame' + no list + size caps
    expect(rulesText).toContain('match /users/{userId}/career/{docId}');
    expect(rulesText).toContain("allow get: if isOwner(userId) && docId == 'hallOfFame';");
    expect(rulesText).toContain('allow list: if false;');
    expect(rulesText).toContain('isValidHallOfFame(request.resource.data)');
    expect(rulesText).toContain("allow delete: if isOwner(userId) && docId == 'hallOfFame';");

    expect(rulesText).toContain('data.schemaVersion == 1');
    expect(rulesText).toContain('data.updatedAt == request.time');
    expect(rulesText).toContain('data.champions.size() <= 500');
    expect(rulesText).toContain('data.medalTally.size() <= 195');
    expect(rulesText).toContain('data.trackRecords.size() <= 70');

    // Default deny-all fallback intact
    expect(rulesText).toMatch(/match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;/);
  });

  it('3. verifies full hallOfFame document size (70 tracks + 50 seasons + 195 medaling nations) stays far below 1 MiB Firestore limit', () => {
    const trackRecords: Record<string, TrackRecordEntry> = {};
    ALL_TRACKS.forEach((track, idx) => {
      const holderCountry = COUNTRIES[idx % COUNTRIES.length]!;
      trackRecords[track.id] = {
        trackId: track.id,
        trackName: track.name,
        region: track.regionId ?? track.stadiumTheme,
        fastestLapMs: 14_250 + idx * 17,
        racerName: holderCountry.racerPool[idx % holderCountry.racerPool.length]!,
        countryCode: holderCountry.code,
        weather: 'heavy_rain',
        recordedAt: '2026-12-03T07:00:00.000Z',
      };
    });

    const champions: ChampionRecord[] = [];
    for (let s = 0; s < 50; s += 1) {
      const c1 = COUNTRIES[(s * 3) % COUNTRIES.length]!;
      const c2 = COUNTRIES[(s * 3 + 1) % COUNTRIES.length]!;
      const c3 = COUNTRIES[(s * 3 + 2) % COUNTRIES.length]!;
      champions.push({
        seasonId: `season-marble-gp-${2026 + s}-long-uuid-${String(s).padStart(4, '0')}`,
        seasonName: `Marble GP World Championship Season ${2026 + s}`,
        completedAt: '2026-12-03T07:00:00.000Z',
        champion: {
          countryCode: c1.code,
          racerName: c1.racerPool[0]!,
          points: 245.5,
        },
        runnerUp: {
          countryCode: c2.code,
          racerName: c2.racerPool[1]!,
          points: 218.0,
        },
        thirdPlace: {
          countryCode: c3.code,
          racerName: c3.racerPool[2]!,
          points: 196.5,
        },
      });
    }

    const medalTally: Record<string, NationMedalEntry> = {};
    for (const country of COUNTRIES) {
      medalTally[country.code] = {
        countryCode: country.code,
        gold: 2,
        silver: 3,
        bronze: 4,
        totalTitles: 2,
      };
    }

    const stressDoc: HallOfFameData = HallOfFameDataSchema.parse({
      schemaVersion: CAREER_SCHEMA_VERSION,
      champions,
      medalTally,
      trackRecords,
      updatedAt: '2026-12-03T07:00:00.000Z',
    });

    expect(Object.keys(stressDoc.trackRecords)).toHaveLength(70);
    expect(stressDoc.champions).toHaveLength(50);
    expect(Object.keys(stressDoc.medalTally)).toHaveLength(195);

    const payloadBytes = estimateUtf8ByteSize(stressDoc);
    // 70 tracks + 50 seasons + 195 nations should be ~40-50 KB — well under 100 KB and far below 1 MiB (1,048,576 bytes)
    expect(payloadBytes).toBeGreaterThan(10_000);
    expect(payloadBytes).toBeLessThan(100_000);
    expect(payloadBytes).toBeLessThan(MAX_SAFE_PAYLOAD_BYTES);
    expect(payloadBytes).toBeLessThan(1_048_576);
  });
});
