import { create } from 'zustand';
import { COUNTRIES } from '../data/countries';
import { generateRegionalGroupDraw } from '../engine/draw';
import { createMockRaceAdapter } from '../engine/mockRaceSimulator';
import type { RaceEngineAdapter, RaceScenario } from '../engine/raceAdapter';
import { createInitialSeason, recordRaceResult } from '../engine/seasonManager';
import {
  mapAuthErrorMessage,
  signInWithGoogle as defaultSignInWithGoogle,
  signOutUser as defaultSignOutUser,
  subscribeAuthState as defaultSubscribeAuthState,
  type AuthUser,
} from '../services/authService';
import {
  firebaseConfigError as defaultFirebaseConfigError,
  isFirebaseConfigured as defaultIsFirebaseConfigured,
  missingFirebaseEnvKeys as defaultMissingFirebaseEnvKeys,
} from '../services/firebase';
import {
  deleteSlot as defaultDeleteSlot,
  listUserSlots as defaultListUserSlots,
  loadSlot as defaultLoadSlot,
  mapFirestoreErrorMessage,
  saveSlot as defaultSaveSlot,
  type LoadedSaveSlot,
} from '../services/saveSlotService';
import { RaceResultInputSchema } from '../types/schemas';
import {
  createEmptySaveSlots,
  SLOT_ID_TO_NUMBER,
  type SaveSlotId,
  type SaveSlotMetadata,
  type SaveSlotNumber,
  type SaveSlotSummary,
} from '../types/saveSlot';
import type {
  GroupDrawResult,
  RaceRecord,
  RaceResultInput,
  SeasonState,
  StageId,
} from '../types/tournament';

export type GameView = 'home' | 'slots' | 'group_draw' | 'championship_hub' | 'countries';
export type SlotBusyAction = 'create' | 'load' | 'save' | 'delete' | null;
export type SaveSyncStatus = 'idle' | 'saving' | 'saved' | 'unsaved' | 'error';

export interface GameNotice {
  readonly kind: 'success' | 'error';
  readonly message: string;
}

export interface PendingDrawSession {
  readonly slotId: SaveSlotId;
  readonly seasonName: string;
  readonly drawResult: GroupDrawResult | null;
}

export interface LastRaceSummary {
  readonly race: RaceRecord;
  readonly previousStage: StageId;
  readonly nextStage: StageId;
  readonly savedSlotNumber: SaveSlotNumber;
}

export interface PendingUnsavedRace {
  readonly slotId: SaveSlotId;
  readonly raceId: string;
  readonly globalRound: number;
  readonly result: RaceResultInput;
}

export interface GameStoreState {
  readonly user: AuthUser | null;
  readonly authLoading: boolean;
  readonly authBusy: boolean;
  readonly authError: string | null;
  readonly isFirebaseConfigured: boolean;
  readonly firebaseConfigError: string | null;
  readonly missingEnvKeys: readonly string[];
  readonly currentView: GameView;
  readonly authModalOpen: boolean;
  readonly pendingStartAfterAuth: boolean;
  readonly slots: readonly SaveSlotSummary[];
  readonly slotsLoading: boolean;
  readonly slotsError: string | null;
  readonly busySlotId: SaveSlotId | null;
  readonly busyAction: SlotBusyAction;
  readonly activeSlotId: SaveSlotId | null;
  readonly activeSeasonName: string | null;
  readonly activeSeason: SeasonState | null;
  readonly pendingDraw: PendingDrawSession | null;
  readonly pendingUnsavedRace: PendingUnsavedRace | null;
  readonly runningRaceId: string | null;
  readonly saveSyncStatus: SaveSyncStatus;
  readonly saveSyncError: string | null;
  readonly lastRaceSummary: LastRaceSummary | null;
  readonly notice: GameNotice | null;

  initAuth(): () => void;
  handleStartClick(): void;
  openAuthModal(): void;
  closeAuthModal(): void;
  navigateTo(view: GameView): void;
  signInWithGoogle(): Promise<void>;
  signOutUser(): Promise<void>;
  refreshSlots(): Promise<void>;
  beginNewChampionshipDraw(slotId: SaveSlotId, seasonName?: string): void;
  runPendingGroupDraw(): void;
  cancelPendingDraw(): void;
  confirmPendingDrawAndSave(): Promise<void>;
  startNewChampionship(slotId: SaveSlotId, seasonName?: string): Promise<void>;
  loadExistingSlot(slotId: SaveSlotId): Promise<void>;
  completeRaceResult(raceId: string, result: RaceResultInput): Promise<void>;
  retryPendingRaceSave(): Promise<void>;
  discardPendingRaceSave(): void;
  simulateNextRace(scenario?: RaceScenario): Promise<void>;
  saveActiveSeason(): Promise<void>;
  deleteUserSlot(slotId: SaveSlotId): Promise<void>;
  clearAuthError(): void;
  clearNotice(): void;
}

export interface GameStoreDeps {
  readonly isFirebaseConfigured?: boolean;
  readonly firebaseConfigError?: string | null;
  readonly missingEnvKeys?: readonly string[];
  readonly subscribeAuthState?: (callback: (user: AuthUser | null) => void) => () => void;
  readonly signInWithGoogle?: () => Promise<AuthUser>;
  readonly signOutUser?: () => Promise<void>;
  readonly listUserSlots?: (uid: string) => Promise<readonly SaveSlotSummary[]>;
  readonly loadSlot?: (uid: string, slotId: SaveSlotId) => Promise<LoadedSaveSlot>;
  readonly saveSlot?: (
    uid: string,
    slotId: SaveSlotId,
    seasonState: SeasonState,
    seasonName?: string,
  ) => Promise<SaveSlotMetadata>;
  readonly deleteSlot?: (uid: string, slotId: SaveSlotId) => Promise<void>;
  readonly raceAdapter?: RaceEngineAdapter;
}

function replaceOccupiedSlot(
  slots: readonly SaveSlotSummary[],
  metadata: SaveSlotMetadata,
): readonly SaveSlotSummary[] {
  return slots.map((slot) =>
    slot.slotId === metadata.slotId
      ? {
          slotId: metadata.slotId,
          slotNumber: metadata.slotNumber,
          status: 'occupied',
          metadata,
        }
      : slot,
  );
}

function clearSingleSlot(
  slots: readonly SaveSlotSummary[],
  slotId: SaveSlotId,
): readonly SaveSlotSummary[] {
  return slots.map((slot) =>
    slot.slotId === slotId
      ? {
          slotId,
          slotNumber: SLOT_ID_TO_NUMBER[slotId],
          status: 'empty',
          metadata: null,
        }
      : slot,
  );
}

function isProtectedView(view: GameView): boolean {
  return view === 'slots' || view === 'group_draw' || view === 'championship_hub';
}

function resolveSeasonName(slotId: SaveSlotId, seasonName?: string): string {
  return (seasonName ?? `Championship 2026 — Slot ${SLOT_ID_TO_NUMBER[slotId]}`).trim();
}

export function createGameStore(deps: GameStoreDeps = {}) {
  const configured = deps.isFirebaseConfigured ?? defaultIsFirebaseConfigured;
  const configError = deps.firebaseConfigError ?? defaultFirebaseConfigError;
  const missingKeys = deps.missingEnvKeys ?? defaultMissingFirebaseEnvKeys;
  const subscribeAuth = deps.subscribeAuthState ?? defaultSubscribeAuthState;
  const googleLogin = deps.signInWithGoogle ?? defaultSignInWithGoogle;
  const logout = deps.signOutUser ?? defaultSignOutUser;
  const fetchSlots = deps.listUserSlots ?? defaultListUserSlots;
  const fetchSlotPayload = deps.loadSlot ?? defaultLoadSlot;
  const persistSlot = deps.saveSlot ?? defaultSaveSlot;
  const removeSlot = deps.deleteSlot ?? defaultDeleteSlot;
  const raceAdapter = deps.raceAdapter ?? createMockRaceAdapter();

  let activeUnsubscribe: (() => void) | null = null;
  let slotsRequestCounter = 0;

  return create<GameStoreState>()((set, get) => ({
    user: null,
    authLoading: configured,
    authBusy: false,
    authError: null,
    isFirebaseConfigured: configured,
    firebaseConfigError: configError,
    missingEnvKeys: missingKeys,
    currentView: 'home',
    authModalOpen: false,
    pendingStartAfterAuth: false,
    slots: createEmptySaveSlots(),
    slotsLoading: false,
    slotsError: null,
    busySlotId: null,
    busyAction: null,
    activeSlotId: null,
    activeSeasonName: null,
    activeSeason: null,
    pendingDraw: null,
    pendingUnsavedRace: null,
    runningRaceId: null,
    saveSyncStatus: 'idle',
    saveSyncError: null,
    lastRaceSummary: null,
    notice: null,

    initAuth() {
      if (activeUnsubscribe) {
        activeUnsubscribe();
        activeUnsubscribe = null;
      }

      if (!configured) {
        set({
          authLoading: false,
          user: null,
          slots: createEmptySaveSlots(),
        });
        return () => {};
      }

      let disposed = false;
      set({ authLoading: true });
      const unsub = subscribeAuth((nextUser) => {
        if (disposed) {
          return;
        }
        slotsRequestCounter += 1;

        if (!nextUser) {
          set((state) => ({
            user: null,
            authLoading: false,
            authBusy: false,
            slots: createEmptySaveSlots(),
            slotsLoading: false,
            slotsError: null,
            busySlotId: null,
            busyAction: null,
            activeSlotId: null,
            activeSeasonName: null,
            activeSeason: null,
            pendingDraw: null,
            pendingUnsavedRace: null,
            runningRaceId: null,
            saveSyncStatus: 'idle',
            saveSyncError: null,
            lastRaceSummary: null,
            currentView: isProtectedView(state.currentView) ? 'home' : state.currentView,
          }));
          return;
        }

        set((state) => ({
          user: nextUser,
          authLoading: false,
          authBusy: false,
          authError: null,
          authModalOpen: state.pendingStartAfterAuth ? false : state.authModalOpen,
          pendingStartAfterAuth: false,
          currentView: state.pendingStartAfterAuth ? 'slots' : state.currentView,
        }));

        void get().refreshSlots();
      });

      activeUnsubscribe = unsub;
      return () => {
        disposed = true;
        slotsRequestCounter += 1;
        unsub();
        if (activeUnsubscribe === unsub) {
          activeUnsubscribe = null;
        }
      };
    },

    handleStartClick() {
      const { user } = get();
      if (user) {
        set({ currentView: 'slots', authModalOpen: false, pendingStartAfterAuth: false });
        void get().refreshSlots();
        return;
      }
      set({ authModalOpen: true, pendingStartAfterAuth: true, authError: null });
    },

    openAuthModal() {
      set({ authModalOpen: true, authError: null });
    },

    closeAuthModal() {
      set({ authModalOpen: false, pendingStartAfterAuth: false, authError: null });
    },

    navigateTo(view) {
      if (isProtectedView(view) && !get().user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }
      if (view === 'group_draw' && !get().pendingDraw) {
        set({ currentView: 'slots', notice: null });
        return;
      }
      if (view === 'championship_hub' && (!get().activeSeason || !get().activeSlotId)) {
        set({ currentView: 'slots', notice: null });
        return;
      }
      set({ currentView: view, notice: null });
    },

    async signInWithGoogle() {
      if (get().authBusy) {
        return;
      }
      if (!configured) {
        set({
          authError: configError ?? 'Konfigurasi Firebase belum lengkap di .env.local.',
        });
        return;
      }

      set({ authBusy: true, authError: null, notice: null });
      try {
        await googleLogin();
        set({ authBusy: false });
      } catch (error) {
        set({
          authBusy: false,
          authError: mapAuthErrorMessage(error),
        });
      }
    },

    async signOutUser() {
      if (!configured || get().authBusy) {
        return;
      }
      set({ authBusy: true, authError: null, notice: null });
      try {
        await logout();
        slotsRequestCounter += 1;
        set({
          authBusy: false,
          authModalOpen: false,
          pendingStartAfterAuth: false,
          user: null,
          slots: createEmptySaveSlots(),
          slotsLoading: false,
          slotsError: null,
          busySlotId: null,
          busyAction: null,
          activeSlotId: null,
          activeSeasonName: null,
          activeSeason: null,
          pendingDraw: null,
          pendingUnsavedRace: null,
          runningRaceId: null,
          saveSyncStatus: 'idle',
          saveSyncError: null,
          lastRaceSummary: null,
          currentView: 'home',
        });
      } catch (error) {
        set({
          authBusy: false,
          authError: mapAuthErrorMessage(error),
        });
      }
    },

    async refreshSlots() {
      const { user } = get();
      if (!user) {
        return;
      }

      const expectedUid = user.uid;
      slotsRequestCounter += 1;
      const requestId = slotsRequestCounter;
      set({ slotsLoading: true, slotsError: null });
      try {
        const slots = await fetchSlots(expectedUid);
        if (requestId !== slotsRequestCounter || get().user?.uid !== expectedUid) {
          return;
        }
        set({
          slotsLoading: false,
          slots,
          slotsError: null,
        });
      } catch (error) {
        if (requestId !== slotsRequestCounter || get().user?.uid !== expectedUid) {
          return;
        }
        set({
          slotsLoading: false,
          slotsError: mapFirestoreErrorMessage(error),
        });
      }
    },

    beginNewChampionshipDraw(slotId, seasonName) {
      const { user, busySlotId, slotsLoading } = get();
      if (busySlotId !== null || slotsLoading) {
        return;
      }
      if (!user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }

      const resolvedName = resolveSeasonName(slotId, seasonName);
      if (resolvedName.length < 1 || resolvedName.length > 80) {
        set({
          notice: { kind: 'error', message: 'Nama Championship wajib diisi (1–80 karakter).' },
        });
        return;
      }

      set({
        pendingDraw: {
          slotId,
          seasonName: resolvedName,
          drawResult: null,
        },
        currentView: 'group_draw',
        notice: null,
      });
    },

    runPendingGroupDraw() {
      const { pendingDraw, busySlotId } = get();
      if (!pendingDraw || busySlotId !== null) {
        return;
      }
      const drawResult = generateRegionalGroupDraw(COUNTRIES);
      set({
        pendingDraw: {
          ...pendingDraw,
          drawResult,
        },
        notice: null,
      });
    },

    cancelPendingDraw() {
      if (get().busySlotId !== null) {
        return;
      }
      set({
        pendingDraw: null,
        currentView: 'slots',
        notice: null,
      });
    },

    async confirmPendingDrawAndSave() {
      const { user, pendingDraw, busySlotId, slotsLoading } = get();
      if (busySlotId !== null || slotsLoading) {
        return;
      }
      if (!user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }
      if (!pendingDraw || !pendingDraw.drawResult) {
        set({
          notice: {
            kind: 'error',
            message: 'Jalankan undian grup acak terlebih dahulu sebelum menyimpan ke slot.',
          },
        });
        return;
      }

      const expectedUid = user.uid;
      const targetSlotId = pendingDraw.slotId;
      const targetSeasonName = pendingDraw.seasonName;
      const drawResult = pendingDraw.drawResult;

      set({ busySlotId: targetSlotId, busyAction: 'create', notice: null });
      try {
        const season = createInitialSeason(drawResult);
        const metadata = await persistSlot(expectedUid, targetSlotId, season, targetSeasonName);
        if (get().user?.uid !== expectedUid) {
          return;
        }

        set((state) => ({
          busySlotId: null,
          busyAction: null,
          slots: replaceOccupiedSlot(state.slots, metadata),
          activeSlotId: targetSlotId,
          activeSeasonName: metadata.seasonName,
          activeSeason: season,
          pendingDraw: null,
          pendingUnsavedRace: null,
          lastRaceSummary: null,
          saveSyncStatus: 'saved',
          saveSyncError: null,
          currentView: 'championship_hub',
          notice: {
            kind: 'success',
            message: `Championship "${metadata.seasonName}" tersimpan di Slot ${metadata.slotNumber}.`,
          },
        }));
      } catch (error) {
        if (get().user?.uid !== expectedUid) {
          return;
        }
        set({
          busySlotId: null,
          busyAction: null,
          notice: {
            kind: 'error',
            message: mapFirestoreErrorMessage(error),
          },
        });
      }
    },

    async startNewChampionship(slotId, seasonName) {
      const { user, busySlotId, slotsLoading } = get();
      if (busySlotId !== null || slotsLoading) {
        return;
      }
      if (!user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }

      const resolvedName = resolveSeasonName(slotId, seasonName);
      if (resolvedName.length < 1 || resolvedName.length > 80) {
        set({
          notice: { kind: 'error', message: 'Nama Championship wajib diisi (1–80 karakter).' },
        });
        return;
      }

      const expectedUid = user.uid;
      set({ busySlotId: slotId, busyAction: 'create', notice: null });
      try {
        const draw = generateRegionalGroupDraw(COUNTRIES);
        const season = createInitialSeason(draw);
        const metadata = await persistSlot(expectedUid, slotId, season, resolvedName);
        if (get().user?.uid !== expectedUid) {
          return;
        }

        set((state) => ({
          busySlotId: null,
          busyAction: null,
          slots: replaceOccupiedSlot(state.slots, metadata),
          activeSlotId: slotId,
          activeSeasonName: metadata.seasonName,
          activeSeason: season,
          pendingDraw: null,
          pendingUnsavedRace: null,
          lastRaceSummary: null,
          saveSyncStatus: 'saved',
          saveSyncError: null,
          currentView: 'championship_hub',
          notice: {
            kind: 'success',
            message: `Championship baru "${metadata.seasonName}" siap di Slot ${metadata.slotNumber}.`,
          },
        }));
      } catch (error) {
        if (get().user?.uid !== expectedUid) {
          return;
        }
        set({
          busySlotId: null,
          busyAction: null,
          notice: {
            kind: 'error',
            message: mapFirestoreErrorMessage(error),
          },
        });
      }
    },

    async loadExistingSlot(slotId) {
      const { user, busySlotId, slotsLoading } = get();
      if (busySlotId !== null || slotsLoading) {
        return;
      }
      if (!user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }

      const expectedUid = user.uid;
      set({ busySlotId: slotId, busyAction: 'load', notice: null });
      try {
        const loaded = await fetchSlotPayload(expectedUid, slotId);
        if (get().user?.uid !== expectedUid) {
          return;
        }

        set((state) => ({
          busySlotId: null,
          busyAction: null,
          slots: replaceOccupiedSlot(state.slots, loaded.metadata),
          activeSlotId: slotId,
          activeSeasonName: loaded.metadata.seasonName,
          activeSeason: loaded.seasonState,
          pendingDraw: null,
          pendingUnsavedRace: null,
          lastRaceSummary: null,
          saveSyncStatus: 'saved',
          saveSyncError: null,
          currentView: 'championship_hub',
          notice: {
            kind: 'success',
            message: `Slot ${loaded.metadata.slotNumber} ("${loaded.metadata.seasonName}") berhasil dimuat.`,
          },
        }));
      } catch (error) {
        if (get().user?.uid !== expectedUid) {
          return;
        }
        set({
          busySlotId: null,
          busyAction: null,
          notice: {
            kind: 'error',
            message: mapFirestoreErrorMessage(error),
          },
        });
      }
    },

    async completeRaceResult(raceId, result) {
      const { user, activeSlotId, activeSeason, activeSeasonName, busySlotId, slotsLoading } = get();
      if (busySlotId !== null || slotsLoading) {
        return;
      }
      if (!user || !activeSlotId || !activeSeason) {
        set({
          notice: { kind: 'error', message: 'Belum ada musim aktif untuk mencatat balapan.' },
        });
        return;
      }

      const expectedUid = user.uid;
      const targetSlotId = activeSlotId;
      const previousStage = activeSeason.currentStage;
      let nextSeason: SeasonState;
      try {
        nextSeason = recordRaceResult(activeSeason, raceId, result);
      } catch (error) {
        set({
          notice: {
            kind: 'error',
            message:
              error instanceof Error ? error.message : 'Hasil balapan tidak valid.',
          },
        });
        return;
      }

      const completedRace = nextSeason.races.find((race) => race.id === raceId);
      if (!completedRace) {
        set({
          notice: { kind: 'error', message: `Balapan ${raceId} tidak ditemukan.` },
        });
        return;
      }

      const slotNumber = SLOT_ID_TO_NUMBER[targetSlotId];
      set({
        busySlotId: targetSlotId,
        busyAction: 'save',
        saveSyncStatus: 'saving',
        saveSyncError: null,
        notice: null,
      });

      try {
        const metadata = await persistSlot(
          expectedUid,
          targetSlotId,
          nextSeason,
          activeSeasonName ?? undefined,
        );
        if (get().user?.uid !== expectedUid || get().activeSlotId !== targetSlotId) {
          return;
        }

        set((state) => ({
          busySlotId: null,
          busyAction: null,
          slots: replaceOccupiedSlot(state.slots, metadata),
          activeSeason: nextSeason,
          activeSeasonName: metadata.seasonName,
          pendingUnsavedRace: null,
          saveSyncStatus: 'saved',
          saveSyncError: null,
          lastRaceSummary: {
            race: completedRace,
            previousStage,
            nextStage: nextSeason.currentStage,
            savedSlotNumber: slotNumber,
          },
          notice: {
            kind: 'success',
            message: `Ronde ${completedRace.globalRound}/70 selesai — Saved to Slot ${metadata.slotNumber}.`,
          },
        }));
      } catch (error) {
        if (get().user?.uid !== expectedUid || get().activeSlotId !== targetSlotId) {
          return;
        }
        const message = mapFirestoreErrorMessage(error);
        set({
          busySlotId: null,
          busyAction: null,
          pendingUnsavedRace: {
            slotId: targetSlotId,
            raceId,
            globalRound: completedRace.globalRound,
            result,
          },
          saveSyncStatus: 'error',
          saveSyncError: message,
          notice: {
            kind: 'error',
            message: `Gagal menyimpan hasil Ronde ${completedRace.globalRound}/70 ke Firestore: ${message}. Klik Retry Save untuk mencoba lagi.`,
          },
        });
      }
    },

    async retryPendingRaceSave() {
      const { pendingUnsavedRace, activeSlotId } = get();
      if (!pendingUnsavedRace || pendingUnsavedRace.slotId !== activeSlotId) {
        return;
      }
      await get().completeRaceResult(pendingUnsavedRace.raceId, pendingUnsavedRace.result);
    },

    discardPendingRaceSave() {
      if (get().busySlotId !== null) {
        return;
      }
      set({
        pendingUnsavedRace: null,
        saveSyncStatus: get().activeSeason ? 'saved' : 'idle',
        saveSyncError: null,
        notice: null,
      });
    },

    async simulateNextRace(scenario = 'normal') {
      const {
        user,
        activeSlotId,
        activeSeason,
        pendingUnsavedRace,
        runningRaceId,
        busySlotId,
        slotsLoading,
      } = get();
      if (runningRaceId !== null || busySlotId !== null || slotsLoading) {
        return;
      }
      if (!user || !activeSlotId || !activeSeason) {
        set({
          notice: { kind: 'error', message: 'Belum ada musim aktif untuk disimulasikan.' },
        });
        return;
      }
      if (pendingUnsavedRace !== null) {
        set({
          notice: {
            kind: 'error',
            message: `Simpan hasil Ronde ${pendingUnsavedRace.globalRound}/70 yang tertunda melalui Retry Save terlebih dahulu.`,
          },
        });
        return;
      }
      if (activeSeason.status === 'completed' || activeSeason.currentStage === 'completed') {
        return;
      }

      const nextRace = activeSeason.races.find(
        (race) => race.stage === activeSeason.currentStage && race.status === 'scheduled',
      );
      if (!nextRace) {
        return;
      }

      const expectedUid = user.uid;
      const targetSlotId = activeSlotId;
      set({ runningRaceId: nextRace.id, notice: null });
      try {
        const rawResult = await raceAdapter.runRace({
          seasonId: activeSeason.seasonId,
          race: nextRace,
          totalLaps: 10,
          scenario,
        });
        if (get().user?.uid !== expectedUid || get().activeSlotId !== targetSlotId) {
          return;
        }
        const parsedResult = RaceResultInputSchema.parse(rawResult);
        set({ runningRaceId: null });
        await get().completeRaceResult(nextRace.id, parsedResult);
      } catch (error) {
        if (get().user?.uid === expectedUid) {
          set({
            runningRaceId: null,
            notice: {
              kind: 'error',
              message:
                error instanceof Error ? error.message : 'Gagal menjalankan simulasi balapan.',
            },
          });
        }
      }
    },

    async saveActiveSeason() {
      const {
        user,
        activeSlotId,
        activeSeason,
        activeSeasonName,
        pendingUnsavedRace,
        busySlotId,
        slotsLoading,
      } = get();
      if (busySlotId !== null || slotsLoading) {
        return;
      }
      if (pendingUnsavedRace !== null && pendingUnsavedRace.slotId === activeSlotId) {
        await get().retryPendingRaceSave();
        return;
      }
      if (!user || !activeSlotId || !activeSeason) {
        set({
          notice: { kind: 'error', message: 'Belum ada musim aktif untuk disimpan.' },
        });
        return;
      }

      const expectedUid = user.uid;
      set({
        busySlotId: activeSlotId,
        busyAction: 'save',
        saveSyncStatus: 'saving',
        saveSyncError: null,
        notice: null,
      });
      try {
        const metadata = await persistSlot(
          expectedUid,
          activeSlotId,
          activeSeason,
          activeSeasonName ?? undefined,
        );
        if (get().user?.uid !== expectedUid) {
          return;
        }

        set((state) => ({
          busySlotId: null,
          busyAction: null,
          slots: replaceOccupiedSlot(state.slots, metadata),
          activeSeasonName: metadata.seasonName,
          saveSyncStatus: 'saved',
          saveSyncError: null,
          notice: {
            kind: 'success',
            message: `Progres "${metadata.seasonName}" tersimpan di Slot ${metadata.slotNumber}.`,
          },
        }));
      } catch (error) {
        if (get().user?.uid !== expectedUid) {
          return;
        }
        const message = mapFirestoreErrorMessage(error);
        set({
          busySlotId: null,
          busyAction: null,
          saveSyncStatus: 'error',
          saveSyncError: message,
          notice: {
            kind: 'error',
            message,
          },
        });
      }
    },

    async deleteUserSlot(slotId) {
      const { user, busySlotId, slotsLoading } = get();
      if (!user || busySlotId !== null || slotsLoading) {
        return;
      }

      const expectedUid = user.uid;
      set({ busySlotId: slotId, busyAction: 'delete', notice: null });
      try {
        await removeSlot(expectedUid, slotId);
        if (get().user?.uid !== expectedUid) {
          return;
        }

        set((state) => {
          const deletingActive = state.activeSlotId === slotId;
          const deletingPending = state.pendingDraw?.slotId === slotId;
          return {
            busySlotId: null,
            busyAction: null,
            slots: clearSingleSlot(state.slots, slotId),
            activeSlotId: deletingActive ? null : state.activeSlotId,
            activeSeasonName: deletingActive ? null : state.activeSeasonName,
            activeSeason: deletingActive ? null : state.activeSeason,
            pendingDraw: deletingPending ? null : state.pendingDraw,
            pendingUnsavedRace: deletingActive ? null : state.pendingUnsavedRace,
            lastRaceSummary: deletingActive ? null : state.lastRaceSummary,
            saveSyncStatus: deletingActive ? 'idle' : state.saveSyncStatus,
            saveSyncError: deletingActive ? null : state.saveSyncError,
            notice: {
              kind: 'success',
              message: `Slot ${SLOT_ID_TO_NUMBER[slotId]} berhasil dihapus dan siap untuk Championship baru.`,
            },
          };
        });
      } catch (error) {
        if (get().user?.uid !== expectedUid) {
          return;
        }
        set({
          busySlotId: null,
          busyAction: null,
          notice: {
            kind: 'error',
            message: mapFirestoreErrorMessage(error),
          },
        });
      }
    },

    clearAuthError() {
      set({ authError: null });
    },

    clearNotice() {
      set({ notice: null });
    },
  }));
}

export const useGameStore = createGameStore();
