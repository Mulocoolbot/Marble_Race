import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { createInitialSeason } from '../../engine/seasonManager';
import { SlotSelectPage } from '../../pages/SlotSelectPage';
import type { AuthUser } from '../../services/authService';
import { createGameStore, useGameStore } from '../../store/useGameStore';
import { createEmptyHallOfFame } from '../../types/career';
import {
  createEmptySaveSlots,
  type SaveSlotId,
  type SaveSlotMetadata,
  type SaveSlotSummary,
} from '../../types/saveSlot';
import { App } from '../../App';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeUser(uid = 'uid-audit-1'): AuthUser {
  return {
    uid,
    displayName: 'Audit User',
    email: 'audit@gmail.com',
    photoURL: null,
  };
}

describe('Sprint 3 Audit & Bug-Hunter Regression Tests', () => {
  afterEach(() => {
    cleanup();
  });

  it('1. unsubscribes auth listener on App unmount and ignores stale post-cleanup callbacks', () => {
    const mockUnsub = vi.fn();
    const appSub: { cb: ((user: AuthUser | null) => void) | null } = { cb: null };

    const initSpy = vi.spyOn(useGameStore.getState(), 'initAuth').mockImplementation(() => {
      let disposed = false;
      appSub.cb = (nextUser) => {
        if (!disposed) {
          useGameStore.setState({ user: nextUser });
        }
      };
      return () => {
        disposed = true;
        mockUnsub();
      };
    });

    const { unmount } = render(createElement(App));
    expect(initSpy).toHaveBeenCalledTimes(1);
    unmount();
    expect(mockUnsub).toHaveBeenCalledTimes(1);

    appSub.cb?.(makeUser('stale-uid'));
    expect(useGameStore.getState().user).toBeNull();
    initSpy.mockRestore();

    // Direct store unit check for initAuth() listener disposal
    const storeSub: { cb: ((u: AuthUser | null) => void) | null } = { cb: null };
    const directUnsub = vi.fn();
    const store = createGameStore({
      isFirebaseConfigured: true,
      firebaseConfigError: null,
      missingEnvKeys: [],
      subscribeAuthState: (cb) => {
        storeSub.cb = cb;
        return directUnsub;
      },
      listUserSlots: vi.fn(async () => createEmptySaveSlots()),
      loadHallOfFame: vi.fn(async () => createEmptyHallOfFame()),
      recordTrackFastestLapIfBroken: vi.fn(async (_uid, trackId, candidate) => ({
        isNewRecord: false,
        trackId,
        trackName: candidate.trackName ?? trackId,
        previousMs: null,
        newMs: candidate.fastestLapMs,
        racerName: candidate.racerName,
        countryCode: candidate.countryCode,
        weather: candidate.weather,
        hallOfFame: createEmptyHallOfFame(),
      })),
      recordCompletedSeason: vi.fn(async () => ({
        recorded: false,
        hallOfFame: createEmptyHallOfFame(),
      })),
    });

    const cleanup = store.getState().initAuth();
    cleanup();
    expect(directUnsub).toHaveBeenCalledTimes(1);

    storeSub.cb?.(makeUser('after-cleanup'));
    expect(store.getState().user).toBeNull();
  });

  it('2. prevents race conditions on rapid double clicks, cross-slot actions, and in-flight logout', async () => {
    const authSub: { cb: ((u: AuthUser | null) => void) | null } = { cb: null };
    const saveDeferred = createDeferred<SaveSlotMetadata>();
    const loadDeferred = createDeferred<{
      metadata: SaveSlotMetadata;
      seasonState: ReturnType<typeof createInitialSeason>;
    }>();

    const saveSlot = vi.fn(() => saveDeferred.promise);
    const loadSlot = vi.fn(() => loadDeferred.promise);
    const deleteSlot = vi.fn(async () => undefined);
    const listUserSlots = vi.fn(async () => createEmptySaveSlots());

    const store = createGameStore({
      isFirebaseConfigured: true,
      firebaseConfigError: null,
      missingEnvKeys: [],
      subscribeAuthState: (cb) => {
        authSub.cb = cb;
        return () => {
          authSub.cb = null;
        };
      },
      signOutUser: vi.fn(async () => {
        authSub.cb?.(null);
      }),
      listUserSlots,
      saveSlot,
      loadSlot,
      deleteSlot,
      loadHallOfFame: vi.fn(async () => createEmptyHallOfFame()),
      recordTrackFastestLapIfBroken: vi.fn(async (_uid, trackId, candidate) => ({
        isNewRecord: false,
        trackId,
        trackName: candidate.trackName ?? trackId,
        previousMs: null,
        newMs: candidate.fastestLapMs,
        racerName: candidate.racerName,
        countryCode: candidate.countryCode,
        weather: candidate.weather,
        hallOfFame: createEmptyHallOfFame(),
      })),
      recordCompletedSeason: vi.fn(async () => ({
        recorded: false,
        hallOfFame: createEmptyHallOfFame(),
      })),
    });

    const unsub = store.getState().initAuth();
    authSub.cb?.(makeUser('uid-race-1'));
    await vi.waitFor(() => expect(store.getState().slotsLoading).toBe(false));

    // Rapid double click on New Championship + competing load/delete
    const firstCreate = store.getState().startNewChampionship('slot_1', 'Race 1');
    const secondCreate = store.getState().startNewChampionship('slot_1', 'Race 1 Dup');
    const crossSlotLoad = store.getState().loadExistingSlot('slot_2');
    const crossSlotDelete = store.getState().deleteUserSlot('slot_3');

    expect(store.getState().busySlotId).toBe('slot_1');
    expect(store.getState().busyAction).toBe('create');
    expect(saveSlot).toHaveBeenCalledTimes(1);
    expect(loadSlot).not.toHaveBeenCalled();
    expect(deleteSlot).not.toHaveBeenCalled();

    saveDeferred.resolve({
      slotId: 'slot_1',
      slotNumber: 1,
      seasonName: 'Race 1',
      seasonId: 'season-1',
      currentStage: 'group_stage',
      completedRaces: 0,
      totalRaces: 70,
      champion: null,
      schemaVersion: 1,
      updatedAt: '2026-12-02T12:00:00.000Z',
    });

    await Promise.all([firstCreate, secondCreate, crossSlotLoad, crossSlotDelete]);
    expect(store.getState().busySlotId).toBeNull();
    expect(store.getState().busyAction).toBeNull();

    // Logout while loadExistingSlot is still in-flight must discard stale payload
    store.getState().navigateTo('slots');
    const inflightLoad = store.getState().loadExistingSlot('slot_2');
    expect(store.getState().busySlotId).toBe('slot_2');

    await store.getState().signOutUser();
    expect(store.getState().user).toBeNull();
    expect(store.getState().currentView).toBe('home');

    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('stale-load'), {
      seed: 'stale-load',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const staleSeason = createInitialSeason(draw, { seasonId: 'season-stale-load' });
    loadDeferred.resolve({
      metadata: {
        slotId: 'slot_2',
        slotNumber: 2,
        seasonName: 'Stale Load',
        seasonId: staleSeason.seasonId,
        currentStage: staleSeason.currentStage,
        completedRaces: 0,
        totalRaces: 70,
        champion: null,
        schemaVersion: 1,
        updatedAt: '2026-12-02T12:00:00.000Z',
      },
      seasonState: staleSeason,
    });

    await inflightLoad;
    expect(store.getState().activeSeason).toBeNull();
    expect(store.getState().activeSlotId).toBeNull();
    expect(store.getState().currentView).toBe('home');
    unsub();
  });

  it('3. drops overlapping slower refreshSlots responses', async () => {
    const authSub: { cb: ((u: AuthUser | null) => void) | null } = { cb: null };
    const firstList = createDeferred<readonly SaveSlotSummary[]>();
    const secondList = createDeferred<readonly SaveSlotSummary[]>();

    const listUserSlots = vi
      .fn<() => Promise<readonly SaveSlotSummary[]>>()
      .mockImplementationOnce(() => firstList.promise)
      .mockImplementationOnce(() => secondList.promise);

    const store = createGameStore({
      isFirebaseConfigured: true,
      firebaseConfigError: null,
      missingEnvKeys: [],
      subscribeAuthState: (cb) => {
        authSub.cb = cb;
        return () => {
          authSub.cb = null;
        };
      },
      listUserSlots,
      loadHallOfFame: vi.fn(async () => createEmptyHallOfFame()),
      recordTrackFastestLapIfBroken: vi.fn(async (_uid, trackId, candidate) => ({
        isNewRecord: false,
        trackId,
        trackName: candidate.trackName ?? trackId,
        previousMs: null,
        newMs: candidate.fastestLapMs,
        racerName: candidate.racerName,
        countryCode: candidate.countryCode,
        weather: candidate.weather,
        hallOfFame: createEmptyHallOfFame(),
      })),
      recordCompletedSeason: vi.fn(async () => ({
        recorded: false,
        hallOfFame: createEmptyHallOfFame(),
      })),
    });

    const unsub = store.getState().initAuth();
    authSub.cb?.(makeUser('uid-overlap'));

    const p2 = store.getState().refreshSlots();
    const freshSlots = createEmptySaveSlots().map((s, idx) =>
      idx === 0
        ? {
            slotId: 'slot_1' as SaveSlotId,
            slotNumber: 1 as const,
            status: 'occupied' as const,
            metadata: {
              slotId: 'slot_1' as SaveSlotId,
              slotNumber: 1 as const,
              seasonName: 'Fresh Slot',
              seasonId: 'season-fresh',
              currentStage: 'group_stage' as const,
              completedRaces: 3,
              totalRaces: 70 as const,
              champion: null,
              schemaVersion: 1 as const,
              updatedAt: '2026-12-02T14:00:00.000Z',
            },
          }
        : s,
    );

    secondList.resolve(freshSlots);
    await p2;
    expect(store.getState().slots[0]?.status).toBe('occupied');

    // Older slower call resolves with empty slots -> must NOT overwrite freshSlots
    firstList.resolve(createEmptySaveSlots());
    await Promise.resolve();
    expect(store.getState().slots[0]?.status).toBe('occupied');
    expect(store.getState().slots[0]?.metadata?.seasonName).toBe('Fresh Slot');
    unsub();
  });

  it('4. disables all 3 slot cards and refresh button while one slot operation is in progress', () => {
    const slots: readonly SaveSlotSummary[] = createEmptySaveSlots().map((slot, idx) =>
      idx === 0
        ? {
            slotId: 'slot_1',
            slotNumber: 1,
            status: 'occupied',
            metadata: {
              slotId: 'slot_1',
              slotNumber: 1,
              seasonName: 'Musim Sibuk',
              seasonId: 'season-busy',
              currentStage: 'group_stage',
              completedRaces: 12,
              totalRaces: 70,
              champion: null,
              schemaVersion: 1,
              updatedAt: '2026-12-02T12:00:00.000Z',
            },
          }
        : slot,
    );

    render(
      createElement(SlotSelectPage, {
        slots,
        slotsLoading: false,
        slotsError: null,
        busySlotId: 'slot_1',
        busyAction: 'delete',
        activeSlotId: null,
        notice: null,
        onBackHome: vi.fn(),
        onRefreshSlots: vi.fn(async () => {}),
        onNewChampionship: vi.fn(async () => {}),
        onLoadSlot: vi.fn(async () => {}),
        onDeleteSlot: vi.fn(async () => {}),
        onClearNotice: vi.fn(),
      }),
    );

    expect(screen.getByRole('button', { name: 'Deleting...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Load Slot 1: Musim Sibuk' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    for (const btn of screen.getAllByRole('button', { name: /Empty Slot/i })) {
      expect(btn).toBeDisabled();
    }
  });
});
