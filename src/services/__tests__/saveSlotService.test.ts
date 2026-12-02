import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase/firestore';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { createInitialSeason } from '../../engine/seasonManager';
import { SeasonStateSchema } from '../../types/schemas';
import type { SaveSlotId } from '../../types/saveSlot';

const mockCollection = vi.fn();
const mockDoc = vi.fn();
const mockGetDoc = vi.fn();
const mockGetDocs = vi.fn();
const mockServerTimestamp = vi.fn(() => ({ __type: 'serverTimestamp' }));
const mockBatchSet = vi.fn();
const mockBatchDelete = vi.fn();
const mockBatchCommit = vi.fn();
const mockWriteBatch = vi.fn((_db: unknown) => ({
  set: mockBatchSet,
  delete: mockBatchDelete,
  commit: mockBatchCommit,
}));

const fakeDb = { app: {} } as unknown as Firestore;

vi.mock('firebase/firestore', () => ({
  collection: (...args: unknown[]) => mockCollection(...args),
  doc: (...args: unknown[]) => mockDoc(...args),
  getDoc: (...args: unknown[]) => mockGetDoc(...args),
  getDocs: (...args: unknown[]) => mockGetDocs(...args),
  serverTimestamp: () => mockServerTimestamp(),
  writeBatch: (dbInstance: unknown) => mockWriteBatch(dbInstance),
}));

vi.mock('../firebase', () => ({
  requireFirebaseDb: () => fakeDb,
}));

import {
  deleteSlot,
  listUserSlots,
  loadSlot,
  saveSlot,
} from '../saveSlotService';

describe('saveSlotService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCollection.mockImplementation((_db: unknown, ...segments: string[]) => ({
      path: segments.join('/'),
    }));
    mockDoc.mockImplementation((_db: unknown, ...segments: string[]) => ({
      path: segments.join('/'),
    }));
    mockBatchCommit.mockResolvedValue(undefined);
  });

  it('listUserSlots always returns exactly 3 ordered slots (slot_1..slot_3) and ignores corrupted or unknown docs', async () => {
    const slot2Data = vi.fn((_opts?: unknown) => ({
      slotNumber: 2,
      seasonName: 'Musim Kedua',
      seasonId: 'season-2',
      currentStage: 'regional_finals',
      completedRaces: 33,
      totalRaces: 70,
      champion: null,
      schemaVersion: 1,
      updatedAt: { toDate: () => new Date('2026-12-02T10:00:00.000Z') },
    }));

    mockGetDocs.mockResolvedValue({
      docs: [
        {
          id: 'slot_2',
          data: slot2Data,
        },
        {
          id: 'slot_3',
          data: () => ({
            // Corrupted metadata (completedRaces invalid)
            slotNumber: 3,
            completedRaces: -5,
          }),
        },
        {
          id: 'slot_99',
          data: () => ({ slotNumber: 99 }),
        },
      ],
    });

    const slots = await listUserSlots('uid-123');

    expect(mockCollection).toHaveBeenCalledWith(fakeDb, 'users', 'uid-123', 'saveSlots');
    expect(slot2Data).toHaveBeenCalledWith({ serverTimestamps: 'estimate' });
    expect(slots).toHaveLength(3);
    expect(slots[0]).toEqual({
      slotId: 'slot_1',
      slotNumber: 1,
      status: 'empty',
      metadata: null,
    });
    expect(slots[1]).toEqual({
      slotId: 'slot_2',
      slotNumber: 2,
      status: 'occupied',
      metadata: {
        slotId: 'slot_2',
        slotNumber: 2,
        seasonName: 'Musim Kedua',
        seasonId: 'season-2',
        currentStage: 'regional_finals',
        completedRaces: 33,
        totalRaces: 70,
        champion: null,
        schemaVersion: 1,
        updatedAt: '2026-12-02T10:00:00.000Z',
      },
    });
    expect(slots[2]).toEqual({
      slotId: 'slot_3',
      slotNumber: 3,
      status: 'empty',
      metadata: null,
    });
  });

  it('loadSlot validates SeasonState with Zod and rejects corrupted Firestore payloads', async () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('service-load-test'), {
      seed: 'service-load-test',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-service-load' });

    const metaDataFn = vi.fn((_opts?: unknown) => ({
      slotNumber: 1,
      seasonName: 'Musim Pertama',
      seasonId: 'season-service-load',
      currentStage: 'group_stage',
      completedRaces: 0,
      totalRaces: 70,
      champion: null,
      schemaVersion: 1,
      updatedAt: { toDate: () => new Date('2026-12-02T12:00:00.000Z') },
    }));
    const payloadDataFn = vi.fn((_opts?: unknown) => ({
      schemaVersion: 1,
      seasonState: season,
      updatedAt: null,
    }));

    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: metaDataFn,
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: payloadDataFn,
      });

    const loaded = await loadSlot('uid-abc', 'slot_1');
    expect(metaDataFn).toHaveBeenCalledWith({ serverTimestamps: 'estimate' });
    expect(payloadDataFn).toHaveBeenCalledWith({ serverTimestamps: 'estimate' });
    expect(loaded.metadata.slotId).toBe('slot_1');
    expect(loaded.seasonState.seasonId).toBe('season-service-load');
    expect(SeasonStateSchema.safeParse(loaded.seasonState).success).toBe(true);

    // Rejects invalid payload schemaVersion
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: metaDataFn,
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          schemaVersion: 99,
          seasonState: season,
          updatedAt: { toDate: () => new Date('2026-12-02T12:00:00.000Z') },
        }),
      });

    await expect(loadSlot('uid-abc', 'slot_1')).rejects.toThrow();

    // Simulate corrupted Firestore payload
    mockGetDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          slotNumber: 1,
          seasonName: 'Musim Korup',
          seasonId: 'season-corrupt',
          currentStage: 'group_stage',
          completedRaces: 0,
          totalRaces: 70,
          champion: null,
          schemaVersion: 1,
          updatedAt: { toDate: () => new Date('2026-12-02T12:00:00.000Z') },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          schemaVersion: 1,
          seasonState: { seasonId: 'broken-object', completedRacesCount: 999 },
        }),
      });

    await expect(loadSlot('uid-abc', 'slot_1')).rejects.toThrow();
  });

  it('rejects invalid slotId values across loadSlot, saveSlot, and deleteSlot', async () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('invalid-slot-test'), {
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-invalid-slot' });

    const invalidSlot = 'slot_4' as SaveSlotId;
    const traversalSlot = '../slot_1' as SaveSlotId;

    await expect(loadSlot('uid-abc', invalidSlot)).rejects.toThrow(/slotId/i);
    await expect(saveSlot('uid-abc', traversalSlot, season, 'Test')).rejects.toThrow(/slotId/i);
    await expect(deleteSlot('uid-abc', '' as SaveSlotId)).rejects.toThrow(/slotId/i);
    expect(mockGetDoc).not.toHaveBeenCalled();
    expect(mockWriteBatch).not.toHaveBeenCalled();
  });

  it('saveSlot and deleteSlot commit atomic writeBatch operations aligned with firestore.rules', async () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('service-save-test'), {
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-service-save' });

    const saved = await saveSlot('uid-abc', 'slot_3', season, 'Musim Ketiga');
    expect(saved.slotId).toBe('slot_3');
    expect(saved.slotNumber).toBe(3);
    expect(mockBatchSet).toHaveBeenCalledTimes(2);
    expect(mockBatchCommit).toHaveBeenCalledTimes(1);

    const [metaRef, metaPayload] = mockBatchSet.mock.calls[0] as [
      { path: string },
      Record<string, unknown>,
    ];
    expect(metaRef.path).toBe('users/uid-abc/saveSlots/slot_3');
    expect(Object.keys(metaPayload).sort()).toEqual([
      'champion',
      'completedRaces',
      'currentStage',
      'schemaVersion',
      'seasonId',
      'seasonName',
      'slotNumber',
      'totalRaces',
      'updatedAt',
    ]);

    const [payloadRef] = mockBatchSet.mock.calls[1] as [{ path: string }, unknown];
    expect(payloadRef.path).toBe('users/uid-abc/saveSlots/slot_3/payload/state');

    await deleteSlot('uid-abc', 'slot_3');
    expect(mockBatchDelete).toHaveBeenCalledTimes(2);
    expect(mockBatchDelete.mock.calls[0]?.[0]).toEqual({
      path: 'users/uid-abc/saveSlots/slot_3/payload/state',
    });
    expect(mockBatchDelete.mock.calls[1]?.[0]).toEqual({
      path: 'users/uid-abc/saveSlots/slot_3',
    });
  });
});
