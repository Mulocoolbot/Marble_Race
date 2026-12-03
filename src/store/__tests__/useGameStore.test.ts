import { describe, expect, it, vi } from 'vitest';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { createMockRaceAdapter } from '../../engine/mockRaceSimulator';
import { createLive3DRaceAdapter } from '../../engine/raceAdapter';
import { createInitialSeason } from '../../engine/seasonManager';
import type { AuthUser } from '../../services/authService';
import { createEmptyHallOfFame } from '../../types/career';
import { createEmptySaveSlots, type SaveSlotMetadata, type SaveSlotSummary } from '../../types/saveSlot';
import { createGameStore } from '../useGameStore';

function createFakeUser(uid = 'uid-google-1'): AuthUser {
  return {
    uid,
    displayName: 'Racer Indonesia',
    email: 'racer@gmail.com',
    photoURL: 'https://example.com/avatar.png',
  };
}

function createTestHarness() {
  let listener: ((user: AuthUser | null) => void) | null = null;
  const user = createFakeUser();

  const subscribeAuthState = vi.fn((cb: (nextUser: AuthUser | null) => void) => {
    listener = cb;
    return () => {
      listener = null;
    };
  });
  const signInWithGoogle = vi.fn(async () => {
    listener?.(user);
    return user;
  });
  const signOutUser = vi.fn(async () => {
    listener?.(null);
  });
  const listUserSlots = vi.fn(async (): Promise<readonly SaveSlotSummary[]> => createEmptySaveSlots());
  const loadSlot = vi.fn(async (_uid: string, slotId: 'slot_1' | 'slot_2' | 'slot_3') => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('game-store-load'), {
      seed: 'game-store-load',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-loaded' });
    const metadata: SaveSlotMetadata = {
      slotId,
      slotNumber: slotId === 'slot_1' ? 1 : slotId === 'slot_2' ? 2 : 3,
      seasonName: 'Saved Season',
      seasonId: season.seasonId,
      currentStage: season.currentStage,
      completedRaces: 0,
      totalRaces: 70,
      champion: null,
      schemaVersion: 1,
      updatedAt: '2026-12-02T12:00:00.000Z',
    };
    return { metadata, seasonState: season };
  });
  const saveSlot = vi.fn(
    async (
      _uid: string,
      slotId: 'slot_1' | 'slot_2' | 'slot_3',
      seasonState: ReturnType<typeof createInitialSeason>,
      seasonName?: string,
    ): Promise<SaveSlotMetadata> => ({
      slotId,
      slotNumber: slotId === 'slot_1' ? 1 : slotId === 'slot_2' ? 2 : 3,
      seasonName: seasonName ?? 'Championship',
      seasonId: seasonState.seasonId,
      currentStage: seasonState.currentStage,
      completedRaces: seasonState.completedRacesCount,
      totalRaces: 70,
      champion: seasonState.champion,
      schemaVersion: 1,
      updatedAt: '2026-12-02T12:30:00.000Z',
    }),
  );
  const deleteSlot = vi.fn(async () => undefined);

  const store = createGameStore({
    isFirebaseConfigured: true,
    firebaseConfigError: null,
    missingEnvKeys: [],
    subscribeAuthState,
    signInWithGoogle,
    signOutUser,
    listUserSlots,
    loadSlot,
    saveSlot,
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
    raceAdapter: createMockRaceAdapter({ seed: 'store-test-seed' }),
  });

  return {
    store,
    signInWithGoogle,
    listUserSlots,
    loadSlot,
    saveSlot,
    deleteSlot,
    emitAuth: (nextUser: AuthUser | null) => listener?.(nextUser),
  };
}

describe('useGameStore Steps 1-3 workflow', () => {
  it('opens AuthModal when Start is clicked while logged out, then routes to SlotSelectPage after Google login', async () => {
    const { store, emitAuth, listUserSlots } = createTestHarness();
    const unsub = store.getState().initAuth();

    emitAuth(null);
    expect(store.getState().currentView).toBe('home');

    store.getState().handleStartClick();
    expect(store.getState().authModalOpen).toBe(true);
    expect(store.getState().pendingStartAfterAuth).toBe(true);

    await store.getState().signInWithGoogle();
    await vi.waitFor(() => {
      expect(store.getState().currentView).toBe('slots');
      expect(store.getState().authModalOpen).toBe(false);
    });
    expect(listUserSlots).toHaveBeenCalledWith('uid-google-1');
    unsub();
  });

  it('creates a new championship, loads an occupied slot, deletes slot, and resets on logout', async () => {
    const { store, emitAuth, saveSlot, loadSlot, deleteSlot } = createTestHarness();
    const unsub = store.getState().initAuth();

    emitAuth(createFakeUser());
    await vi.waitFor(() => {
      expect(store.getState().slotsLoading).toBe(false);
    });

    await store.getState().startNewChampionship('slot_1', 'Musim Nusantara');
    expect(saveSlot).toHaveBeenCalledTimes(1);
    expect(store.getState().activeSlotId).toBe('slot_1');
    expect(store.getState().currentView).toBe('championship_hub');
    expect(store.getState().slots[0]?.status).toBe('occupied');

    await store.getState().loadExistingSlot('slot_2');
    expect(loadSlot).toHaveBeenCalledWith('uid-google-1', 'slot_2');
    expect(store.getState().activeSlotId).toBe('slot_2');
    expect(store.getState().activeSeasonName).toBe('Saved Season');

    await store.getState().deleteUserSlot('slot_2');
    expect(deleteSlot).toHaveBeenCalledWith('uid-google-1', 'slot_2');
    expect(store.getState().activeSlotId).toBeNull();
    expect(store.getState().activeSeason).toBeNull();

    await store.getState().signOutUser();
    expect(store.getState().user).toBeNull();
    expect(store.getState().currentView).toBe('home');
    unsub();
  });

  it('supports Random Draw draft -> confirm & save -> simulateNextRace (normal & half-points) with Firestore sync', async () => {
    const { store, emitAuth, saveSlot } = createTestHarness();
    const unsub = store.getState().initAuth();

    emitAuth(createFakeUser());
    await vi.waitFor(() => {
      expect(store.getState().slotsLoading).toBe(false);
    });

    store.getState().beginNewChampionshipDraw('slot_3', 'Musim Sprint 4');
    expect(store.getState().currentView).toBe('group_draw');
    expect(saveSlot).not.toHaveBeenCalled();

    store.getState().runPendingGroupDraw();
    expect(store.getState().pendingDraw?.drawResult).not.toBeNull();

    await store.getState().confirmPendingDrawAndSave();
    expect(saveSlot).toHaveBeenCalledTimes(1);
    expect(saveSlot).toHaveBeenLastCalledWith(
      'uid-google-1',
      'slot_3',
      expect.objectContaining({ completedRacesCount: 0 }),
      'Musim Sprint 4',
    );
    expect(store.getState().currentView).toBe('championship_hub');

    await store.getState().simulateNextRace('normal');
    expect(saveSlot).toHaveBeenCalledTimes(2);
    expect(store.getState().activeSeason?.completedRacesCount).toBe(1);
    expect(store.getState().saveSyncStatus).toBe('saved');

    await store.getState().simulateNextRace('red_flag_under_half');
    expect(saveSlot).toHaveBeenCalledTimes(3);
    expect(store.getState().activeSeason?.completedRacesCount).toBe(2);
    expect(store.getState().lastRaceSummary?.race.pointScale).toBe('half');
    unsub();
  });

  it('clears stale sync errors on slot switch and guards slot actions while a live_3d race is running', async () => {
    const liveBridge = createLive3DRaceAdapter();
    const authSub: { cb: ((user: AuthUser | null) => void) | null } = { cb: null };
    const user = createFakeUser('uid-sync-audit');

    const loadSlot = vi.fn(async (_uid: string, slotId: 'slot_1' | 'slot_2' | 'slot_3') => {
      const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng(`load-${slotId}`), {
        seed: `load-${slotId}`,
        drawnAt: '2026-12-02T00:00:00.000Z',
      });
      const season = createInitialSeason(draw, { seasonId: `season-${slotId}` });
      const metadata: SaveSlotMetadata = {
        slotId,
        slotNumber: slotId === 'slot_1' ? 1 : slotId === 'slot_2' ? 2 : 3,
        seasonName: `Season ${slotId}`,
        seasonId: season.seasonId,
        currentStage: season.currentStage,
        completedRaces: 0,
        totalRaces: 70,
        champion: null,
        schemaVersion: 1,
        updatedAt: '2026-12-02T12:00:00.000Z',
      };
      return { metadata, seasonState: season };
    });

    let failSave = true;
    const saveSlot = vi.fn(
      async (
        _uid: string,
        slotId: 'slot_1' | 'slot_2' | 'slot_3',
        seasonState: ReturnType<typeof createInitialSeason>,
        seasonName?: string,
      ): Promise<SaveSlotMetadata> => {
        if (failSave) {
          throw new Error('Temporary network outage');
        }
        return {
          slotId,
          slotNumber: slotId === 'slot_1' ? 1 : slotId === 'slot_2' ? 2 : 3,
          seasonName: seasonName ?? 'Championship',
          seasonId: seasonState.seasonId,
          currentStage: seasonState.currentStage,
          completedRaces: seasonState.completedRacesCount,
          totalRaces: 70,
          champion: seasonState.champion,
          schemaVersion: 1,
          updatedAt: '2026-12-02T12:30:00.000Z',
        };
      },
    );

    const deleteSlot = vi.fn(async () => undefined);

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
      listUserSlots: vi.fn(async () => createEmptySaveSlots()),
      loadSlot,
      saveSlot,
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
      raceAdapter: liveBridge.adapter,
    });

    const unsub = store.getState().initAuth();
    authSub.cb?.(user);
    await vi.waitFor(() => expect(store.getState().slotsLoading).toBe(false));

    // Load Slot 1 and trigger a save failure
    await store.getState().loadExistingSlot('slot_1');
    await store.getState().saveActiveSeason();
    expect(store.getState().saveSyncStatus).toBe('error');
    expect(store.getState().saveSyncError).toContain('Temporary network outage');

    // Switching to Slot 2 must cleanly reset stale error/sync flags from Slot 1
    await store.getState().loadExistingSlot('slot_2');
    expect(store.getState().activeSlotId).toBe('slot_2');
    expect(store.getState().saveSyncStatus).toBe('saved');
    expect(store.getState().saveSyncError).toBeNull();
    expect(store.getState().slotsError).toBeNull();
    expect(store.getState().pendingUnsavedRace).toBeNull();

    // Start an async live_3d race and verify slot actions are guarded while runningRaceId != null
    failSave = false;
    const raceRun = store.getState().simulateNextRace('normal');
    expect(store.getState().runningRaceId).not.toBeNull();

    await store.getState().loadExistingSlot('slot_3');
    await store.getState().deleteUserSlot('slot_2');
    await store.getState().startNewChampionship('slot_3', 'Blocked During Race');
    expect(loadSlot).toHaveBeenCalledTimes(2);
    expect(deleteSlot).not.toHaveBeenCalled();

    // Sign out while live_3d race is pending, then reject -> stale error must not pollute state
    await store.getState().signOutUser();
    liveBridge.cancel('User left race.');
    await raceRun;
    expect(store.getState().user).toBeNull();
    expect(store.getState().notice).toBeNull();
    expect(store.getState().runningRaceId).toBeNull();
    unsub();
  });
});
