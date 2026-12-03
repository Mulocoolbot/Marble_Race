import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Firestore } from 'firebase/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommentatorEngine } from '../../audio/commentatorEngine';
import { PostRaceResultFlow } from '../../components/race/PostRaceResultFlow';
import {
  findStandingForRace,
  resolveStandingQuota,
} from '../../components/race/roundStandingsHelpers';
import { COUNTRIES } from '../../data/countries';
import {
  createSeededRng,
  fisherYatesShuffle,
  generateRegionalGroupDraw,
} from '../../engine/draw';
import { createInitialSeason, recordRaceResult } from '../../engine/seasonManager';
import { HallOfFamePage } from '../../pages/HallOfFamePage';
import { ALL_TRACKS } from '../../racing3d/tracks';
import { createGameStore } from '../../store/useGameStore';
import {
  ChampionRecordSchema,
  createEmptyHallOfFame,
  formatTrackRecordTimeMs,
  HallOfFameDataSchema,
  NationMedalEntrySchema,
  sortMedalTally,
  TrackRecordEntrySchema,
  type HallOfFameData,
} from '../../types/career';
import { createEmptySaveSlots, SLOT_ID_TO_NUMBER, type SaveSlotId, type SaveSlotMetadata } from '../../types/saveSlot';
import type { RaceResultInput, SeasonState } from '../../types/tournament';
import type { AuthUser } from '../authService';

const mockDoc = vi.fn();
const mockGetDoc = vi.fn();
const mockSetDoc = vi.fn();
const mockServerTimestamp = vi.fn(() => ({ __type: 'serverTimestamp' }));

const fakeDb = { app: {} } as unknown as Firestore;

vi.mock('firebase/firestore', () => ({
  doc: (...args: unknown[]) => mockDoc(...args),
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  setDoc: (...args: unknown[]) => mockSetDoc(...args),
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

function simulateSeasonThroughRound(seed: string, stopAfterCompletedRaces = 70): SeasonState {
  const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng(seed), {
    seed,
    drawnAt: '2026-12-02T00:00:00.000Z',
  });
  let season = createInitialSeason(draw, { seasonId: `season-${seed}` });
  const raceRng = createSeededRng(`${seed}-races`);

  while (
    season.currentStage !== 'completed' &&
    season.completedRacesCount < stopAfterCompletedRaces
  ) {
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
      fastestLapMs: 15_500 + (nextRace.globalRound % 7) * 250,
    };

    season = recordRaceResult(season, nextRace.id, result, {
      completedAt: '2026-12-03T01:00:00.000Z',
    });
  }

  return season;
}

describe('Sprint 13 — careerService, Zod schemas, store safety & Hall of Fame', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDoc.mockImplementation((_db: unknown, ...segments: string[]) => ({
      path: segments.join('/'),
    }));
    mockSetDoc.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('validates Career Zod schemas and formats mm:ss.mmm lap times accurately', () => {
    expect(formatTrackRecordTimeMs(15_420)).toBe('00:15.420');
    expect(formatTrackRecordTimeMs(72_005)).toBe('01:12.005');
    expect(formatTrackRecordTimeMs(0)).toBeNull();
    expect(formatTrackRecordTimeMs(-120)).toBeNull();
    expect(formatTrackRecordTimeMs(null)).toBeNull();

    const empty = createEmptyHallOfFame('2026-12-03T00:00:00.000Z');
    expect(HallOfFameDataSchema.safeParse(empty).success).toBe(true);

    const validChampion = {
      seasonId: 'season-2026',
      seasonName: 'Marble GP 2026',
      completedAt: '2026-12-03T01:00:00.000Z',
      champion: { countryCode: 'IDN', racerName: 'Bima Pratama', points: 215 },
      runnerUp: { countryCode: 'JPN', racerName: 'Ren Takahashi', points: 198 },
      thirdPlace: { countryCode: 'ITA', racerName: 'Marco Bellini', points: 184 },
    };
    expect(ChampionRecordSchema.safeParse(validChampion).success).toBe(true);
    expect(
      NationMedalEntrySchema.safeParse({
        countryCode: 'IDN',
        gold: 1,
        silver: 0,
        bronze: 0,
        totalTitles: 1,
      }).success,
    ).toBe(true);
    expect(
      TrackRecordEntrySchema.safeParse({
        trackId: 'gs-af-atlas-pass',
        trackName: 'Atlas Canyon Pass',
        region: 'africa',
        fastestLapMs: 14_820,
        racerName: 'Youssef Benali',
        countryCode: 'MAR',
        weather: 'clear',
        recordedAt: '2026-12-03T01:00:00.000Z',
      }).success,
    ).toBe(true);

    expect(
      HallOfFameDataSchema.safeParse({
        ...empty,
        schemaVersion: 2,
      }).success,
    ).toBe(false);
    expect(
      TrackRecordEntrySchema.safeParse({
        trackId: 'BAD TRACK ID',
        trackName: 'Atlas Canyon Pass',
        region: 'africa',
        fastestLapMs: -500,
        racerName: 'X',
        countryCode: 'INVALID',
        weather: 'snow',
        recordedAt: 'not-a-date',
      }).success,
    ).toBe(false);
  });

  it('loadHallOfFame returns empty valid state if missing, parses Firestore timestamps, and rejects corrupt docs', async () => {
    mockGetDoc.mockResolvedValueOnce({ exists: () => false });
    const missing = await loadHallOfFame('uid-1');
    expect(HallOfFameDataSchema.safeParse(missing).success).toBe(true);
    expect(missing.champions).toEqual([]);
    expect(mockDoc).toHaveBeenCalledWith(fakeDb, 'users', 'uid-1', 'career', 'hallOfFame');

    const dataFn = vi.fn((_opts?: unknown) => ({
      schemaVersion: 1,
      champions: [],
      medalTally: {},
      trackRecords: {},
      updatedAt: { toDate: () => new Date('2026-12-03T02:00:00.000Z') },
    }));
    mockGetDoc.mockResolvedValueOnce({ exists: () => true, data: dataFn });

    const loaded = await loadHallOfFame('uid-1');
    expect(dataFn).toHaveBeenCalledWith({ serverTimestamps: 'estimate' });
    expect(loaded.updatedAt).toBe('2026-12-03T02:00:00.000Z');

    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ schemaVersion: 99, champions: 'corrupt' }),
    });
    await expect(loadHallOfFame('uid-1')).rejects.toThrow();
  });

  it('recordTrackFastestLapIfBroken handles inaugural, beaten, equal, and slower lap times accurately', async () => {
    // 1. Inaugural record (no doc yet)
    mockGetDoc.mockResolvedValueOnce({ exists: () => false });
    const first = await recordTrackFastestLapIfBroken('uid-1', 'gs-af-atlas-pass', {
      fastestLapMs: 16_250,
      racerName: 'Amina Diallo',
      countryCode: 'SEN',
      weather: 'clear',
      recordedAt: '2026-12-03T02:00:00.000Z',
    });

    expect(first.isNewRecord).toBe(true);
    expect(first.previousMs).toBeNull();
    expect(first.newMs).toBe(16_250);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);
    const [refArg, payloadArg] = mockSetDoc.mock.calls[0] as [
      { path: string },
      Record<string, unknown>,
    ];
    expect(refArg.path).toBe('users/uid-1/career/hallOfFame');
    expect(Object.keys(payloadArg).sort()).toEqual([
      'champions',
      'medalTally',
      'schemaVersion',
      'trackRecords',
      'updatedAt',
    ]);

    const storedDocAfterFirst = {
      schemaVersion: 1,
      champions: [],
      medalTally: {},
      trackRecords: {
        'gs-af-atlas-pass': {
          trackId: 'gs-af-atlas-pass',
          trackName: 'Atlas Canyon Pass',
          region: 'africa',
          fastestLapMs: 16_250,
          racerName: 'Amina Diallo',
          countryCode: 'SEN',
          weather: 'clear',
          recordedAt: '2026-12-03T02:00:00.000Z',
        },
      },
      updatedAt: { toDate: () => new Date('2026-12-03T02:00:00.000Z') },
    };

    // 2. Equal time -> NOT a new record, no write
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => storedDocAfterFirst,
    });
    const equalResult = await recordTrackFastestLapIfBroken('uid-1', 'gs-af-atlas-pass', {
      fastestLapMs: 16_250,
      racerName: 'Bima Pratama',
      countryCode: 'IDN',
      weather: 'rain',
    });
    expect(equalResult.isNewRecord).toBe(false);
    expect(equalResult.previousMs).toBe(16_250);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);

    // 3. Slower time -> NOT a new record, no write
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => storedDocAfterFirst,
    });
    const slowerResult = await recordTrackFastestLapIfBroken('uid-1', 'gs-af-atlas-pass', {
      fastestLapMs: 16_900,
      racerName: 'Bima Pratama',
      countryCode: 'IDN',
      weather: 'windy',
    });
    expect(slowerResult.isNewRecord).toBe(false);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);

    // 4. Faster time -> NEW RECORD, updates Firestore
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => storedDocAfterFirst,
    });
    const brokenResult = await recordTrackFastestLapIfBroken('uid-1', 'gs-af-atlas-pass', {
      fastestLapMs: 15_120,
      racerName: 'Bima Pratama',
      countryCode: 'IDN',
      weather: 'storm',
      recordedAt: '2026-12-03T03:00:00.000Z',
    });
    expect(brokenResult.isNewRecord).toBe(true);
    expect(brokenResult.previousMs).toBe(16_250);
    expect(brokenResult.newMs).toBe(15_120);
    expect(brokenResult.hallOfFame?.trackRecords['gs-af-atlas-pass']?.weather).toBe('storm');
    expect(mockSetDoc).toHaveBeenCalledTimes(2);
  });

  it('recordCompletedSeason updates champions & medalTally idempotently by seasonId', async () => {
    const completedA = simulateSeasonThroughRound('career-a', 70);
    const inProgress = simulateSeasonThroughRound('career-wip', 3);

    // In-progress season is ignored cleanly
    mockGetDoc.mockResolvedValueOnce({ exists: () => false });
    const wipRes = await recordCompletedSeason('uid-1', inProgress, 'WIP Cup');
    expect(wipRes.recorded).toBe(false);
    expect(mockSetDoc).not.toHaveBeenCalled();

    // Record completed season A
    mockGetDoc.mockResolvedValueOnce({ exists: () => false });
    const firstSave = await recordCompletedSeason('uid-1', completedA, 'Season Alpha');
    expect(firstSave.recorded).toBe(true);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);

    const wcRows = completedA.standings.worldChampionship!.rows;
    const p1 = wcRows[0]!.countryCode;
    const p2 = wcRows[1]!.countryCode;
    const p3 = wcRows[2]!.countryCode;

    expect(firstSave.hallOfFame.champions).toHaveLength(1);
    expect(firstSave.hallOfFame.champions[0]?.seasonId).toBe(completedA.seasonId);
    expect(firstSave.hallOfFame.medalTally[p1]?.gold).toBe(1);
    expect(firstSave.hallOfFame.medalTally[p1]?.totalTitles).toBe(1);
    expect(firstSave.hallOfFame.medalTally[p2]?.silver).toBe(1);
    expect(firstSave.hallOfFame.medalTally[p3]?.bronze).toBe(1);

    // Re-calling with the SAME seasonId must be strictly idempotent (no setDoc, no double medals)
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        ...firstSave.hallOfFame,
        updatedAt: { toDate: () => new Date(firstSave.hallOfFame.updatedAt) },
      }),
    });
    const duplicateSave = await recordCompletedSeason('uid-1', completedA, 'Season Alpha');
    expect(duplicateSave.recorded).toBe(false);
    expect(duplicateSave.hallOfFame.champions).toHaveLength(1);
    expect(duplicateSave.hallOfFame.medalTally[p1]?.gold).toBe(1);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);

    // Recording a second distinct season accumulates medals and sorts Gold -> Silver -> Bronze
    const completedB = simulateSeasonThroughRound('career-b', 70);
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        ...firstSave.hallOfFame,
        updatedAt: { toDate: () => new Date(firstSave.hallOfFame.updatedAt) },
      }),
    });
    const secondSave = await recordCompletedSeason('uid-1', completedB, 'Season Beta');
    expect(secondSave.recorded).toBe(true);
    expect(secondSave.hallOfFame.champions).toHaveLength(2);
    expect(mockSetDoc).toHaveBeenCalledTimes(2);

    const sorted = sortMedalTally(secondSave.hallOfFame.medalTally);
    expect(sorted[0]!.gold).toBeGreaterThanOrEqual(sorted[1]!.gold);
  });

  it('never blocks Save Slot completion on career network failure and auto-records completed season on round 70', async () => {
    const authUser: AuthUser = {
      uid: 'uid-store-test',
      displayName: 'Store Tester',
      email: 'tester@marblegp.test',
      photoURL: null,
    };
    const seasonAt69 = simulateSeasonThroughRound('store-70', 69);
    const race70 = seasonAt69.races.find((r) => r.globalRound === 70)!;
    const finishOrder = [...race70.participantCodes];
    const race70Result: RaceResultInput = {
      finishOrder,
      dnfCodes: [],
      fastestLapCode: finishOrder[0]!,
      lapsCompleted: 10,
      totalLaps: 10,
      redFlagged: false,
      fastestLapMs: 14_321,
    };

    const saveSlotMock = vi.fn(
      async (_uid: string, slotId: SaveSlotId, nextSeason: SeasonState): Promise<SaveSlotMetadata> => ({
        slotId,
        slotNumber: SLOT_ID_TO_NUMBER[slotId],
        seasonName: 'Grand Finale Season',
        seasonId: nextSeason.seasonId,
        currentStage: nextSeason.currentStage,
        completedRaces: nextSeason.completedRacesCount,
        totalRaces: 70,
        champion: nextSeason.champion,
        schemaVersion: 1,
        updatedAt: '2026-12-03T04:00:00.000Z',
      }),
    );

    const failingTrackRecord = vi.fn(async () => {
      throw new Error('Network unreachable');
    });
    const recordSeasonMock = vi.fn(async (_uid: string, nextSeason: SeasonState) => ({
      recorded: true,
      hallOfFame: {
        ...createEmptyHallOfFame(),
        champions: [
          {
            seasonId: nextSeason.seasonId,
            seasonName: 'Grand Finale Season',
            completedAt: '2026-12-03T04:00:00.000Z',
            champion: { countryCode: nextSeason.champion!, racerName: 'Champion', points: 200 },
            runnerUp: { countryCode: finishOrder[1]!, racerName: 'Runner', points: 180 },
            thirdPlace: { countryCode: finishOrder[2]!, racerName: 'Third', points: 160 },
          },
        ],
      },
    }));

    const store = createGameStore({
      isFirebaseConfigured: true,
      firebaseConfigError: null,
      missingEnvKeys: [],
      subscribeAuthState: (cb) => {
        cb(authUser);
        return () => {};
      },
      listUserSlots: async () => createEmptySaveSlots(),
      loadHallOfFame: async () => createEmptyHallOfFame(),
      saveSlot: saveSlotMock,
      recordTrackFastestLapIfBroken: failingTrackRecord,
      recordCompletedSeason: recordSeasonMock,
    });

    const unsub = store.getState().initAuth();
    await vi.waitFor(() => expect(store.getState().slotsLoading).toBe(false));
    store.setState({
      activeSlotId: 'slot_1',
      activeSeasonName: 'Grand Finale Season',
      activeSeason: seasonAt69,
    });

    await store.getState().completeRaceResult(race70.id, race70Result);

    expect(saveSlotMock).toHaveBeenCalledTimes(1);
    expect(failingTrackRecord).toHaveBeenCalledTimes(1);
    expect(recordSeasonMock).toHaveBeenCalledTimes(1);
    expect(store.getState().saveSyncStatus).toBe('saved');
    expect(store.getState().pendingUnsavedRace).toBeNull();
    expect(store.getState().activeSeason?.status).toBe('completed');
    expect(store.getState().hallOfFame?.champions[0]?.seasonId).toBe(seasonAt69.seasonId);
    unsub();
  });

  it('triggers Alex Mercer & Elena Vance commentary and ALL-TIME TRACK RECORD badge on record break', () => {
    vi.useFakeTimers();
    const spoken: { speaker: string; text: string }[] = [];
    const engine = createCommentatorEngine({
      trackName: 'Atlas Canyon Pass',
      hostLocation: 'Ouarzazate, Morocco',
      speechSink: {
        isSupported: () => true,
        speak(text, _vol, onEnd, opts) {
          spoken.push({ speaker: opts?.speaker ?? 'unknown', text });
          setTimeout(onEnd, 100);
        },
        cancel() {},
      },
    });

    engine.announceTrackRecord({
      trackName: 'Atlas Canyon Pass',
      racerCode: 'IDN',
      racerName: 'Bima Pratama',
      newMs: 14_820,
      previousMs: 15_400,
      weather: 'clear',
    });

    vi.advanceTimersByTime(1000);
    engine.tick();
    expect(spoken).toHaveLength(2);
    expect(spoken[0]?.speaker).toBe('alex');
    expect(spoken[0]?.text).toContain('ALL-TIME TRACK RECORD');
    expect(spoken[1]?.speaker).toBe('elena');
    expect(spoken[1]?.text).toContain('Hall of Fame');
    engine.dispose();

    const season = simulateSeasonThroughRound('badge-ui', 1);
    const race = season.races.find((r) => r.globalRound === 1)!;
    const standing = findStandingForRace(season, race)!;
    const quota = resolveStandingQuota(season, race);
    const flCode = race.result!.fastestLapCode!;

    render(
      createElement(PostRaceResultFlow, {
        race,
        updatedStanding: standing,
        preRoundRanks: {},
        quota,
        previousStage: 'group_stage',
        nextStage: 'group_stage',
        racerRoster: season.racerRoster,
        trackRecordBreak: {
          isNewRecord: true,
          trackId: 'gs-af-atlas-pass',
          trackName: 'Atlas Canyon Pass',
          previousMs: 16_100,
          newMs: 14_820,
          racerName: season.racerRoster?.[flCode] ?? flCode,
          countryCode: flCode,
          weather: 'clear',
        },
        autoAdvanceMs: null,
        onFinish: vi.fn(),
      }),
    );

    expect(screen.getByTestId('all-time-track-record-badge')).toHaveTextContent(
      'ALL-TIME TRACK RECORD',
    );
    const commentaryBox = screen.getByTestId('track-record-commentary');
    expect(within(commentaryBox).getByText('Alex Mercer')).toBeInTheDocument();
    expect(within(commentaryBox).getByText('Elena Vance')).toBeInTheDocument();
  });

  it('renders HallOfFamePage across all 3 tabs including all 70 tracks with filters and Unset status', () => {
    const hof: HallOfFameData = {
      schemaVersion: 1,
      champions: [
        {
          seasonId: 'season-2026',
          seasonName: 'Marble GP 2026',
          completedAt: '2026-12-03T01:00:00.000Z',
          champion: { countryCode: 'IDN', racerName: 'Bima Pratama', points: 210 },
          runnerUp: { countryCode: 'JPN', racerName: 'Ren Takahashi', points: 192 },
          thirdPlace: { countryCode: 'ITA', racerName: 'Marco Bellini', points: 175 },
        },
      ],
      medalTally: {
        IDN: { countryCode: 'IDN', gold: 1, silver: 0, bronze: 0, totalTitles: 1 },
        JPN: { countryCode: 'JPN', gold: 0, silver: 1, bronze: 0, totalTitles: 0 },
        ITA: { countryCode: 'ITA', gold: 0, silver: 0, bronze: 1, totalTitles: 0 },
      },
      trackRecords: {
        'gs-af-atlas-pass': {
          trackId: 'gs-af-atlas-pass',
          trackName: 'Atlas Canyon Pass',
          region: 'africa',
          fastestLapMs: 14_820,
          racerName: 'Bima Pratama',
          countryCode: 'IDN',
          weather: 'rain',
          recordedAt: '2026-12-03T01:00:00.000Z',
        },
      },
      updatedAt: '2026-12-03T01:00:00.000Z',
    };

    render(
      createElement(HallOfFamePage, {
        user: {
          uid: 'uid-ui',
          displayName: 'UI Tester',
          email: 'ui@marblegp.test',
          photoURL: null,
        },
        hallOfFame: hof,
        loading: false,
        error: null,
        returnLabel: 'Back to Home',
        onBack: vi.fn(),
        onRefresh: vi.fn(async () => {}),
        onOpenAuthModal: vi.fn(),
        onGoToChampionships: vi.fn(),
      }),
    );

    // Tab 1: World Champions
    expect(screen.getByText('Marble GP 2026')).toBeInTheDocument();
    expect(screen.getByText('Bima Pratama')).toBeInTheDocument();

    // Tab 2: Nation Medal Tally
    fireEvent.click(screen.getByRole('tab', { name: 'Nation Medal Tally' }));
    expect(screen.getByText('All-Time Nation Medal Standings')).toBeInTheDocument();
    expect(screen.getByText('Indonesia')).toBeInTheDocument();
    expect(screen.getByText('Japan')).toBeInTheDocument();

    // Tab 3: 70-Track Records
    fireEvent.click(screen.getByRole('tab', { name: '70-Track Records' }));
    expect(screen.getByText(/Showing 70 \/ 70 Circuits/i)).toBeInTheDocument();
    expect(screen.getByText('00:14.820')).toBeInTheDocument();
    expect(screen.getAllByText('Unset')).toHaveLength(ALL_TRACKS.length - 1);

    // Search filter narrows down to Atlas Canyon Pass
    fireEvent.change(screen.getByLabelText('Search Circuit or Record Holder'), {
      target: { value: 'Atlas Canyon' },
    });
    expect(screen.getByText(/Showing 1 \/ 70 Circuits/i)).toBeInTheDocument();
  });
});
