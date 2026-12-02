import { create } from 'zustand';
import { COUNTRIES } from '../data/countries';
import { generateRegionalGroupDraw } from '../engine/draw';
import { createInitialSeason } from '../engine/seasonManager';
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
import {
  createEmptySaveSlots,
  SLOT_ID_TO_NUMBER,
  type SaveSlotId,
  type SaveSlotMetadata,
  type SaveSlotSummary,
} from '../types/saveSlot';
import type { SeasonState } from '../types/tournament';

export type GameView = 'home' | 'slots' | 'season_ready' | 'countries';
export type SlotBusyAction = 'create' | 'load' | 'save' | 'delete' | null;

export interface GameNotice {
  readonly kind: 'success' | 'error';
  readonly message: string;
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
  readonly notice: GameNotice | null;

  initAuth(): () => void;
  handleStartClick(): void;
  openAuthModal(): void;
  closeAuthModal(): void;
  navigateTo(view: GameView): void;
  signInWithGoogle(): Promise<void>;
  signOutUser(): Promise<void>;
  refreshSlots(): Promise<void>;
  startNewChampionship(slotId: SaveSlotId, seasonName?: string): Promise<void>;
  loadExistingSlot(slotId: SaveSlotId): Promise<void>;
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

  let activeUnsubscribe: (() => void) | null = null;
  let authEventCounter = 0;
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
        authEventCounter += 1;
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
            currentView:
              state.currentView === 'slots' || state.currentView === 'season_ready'
                ? 'home'
                : state.currentView,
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
        authEventCounter += 1;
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
      if ((view === 'slots' || view === 'season_ready') && !get().user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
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

    async startNewChampionship(slotId, seasonName) {
      const { user, busySlotId, slotsLoading } = get();
      if (busySlotId !== null || slotsLoading) {
        return;
      }
      if (!user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }

      const resolvedName = (
        seasonName ?? `Championship 2026 — Slot ${SLOT_ID_TO_NUMBER[slotId]}`
      ).trim();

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
          currentView: 'season_ready',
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
          currentView: 'season_ready',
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

    async saveActiveSeason() {
      const { user, activeSlotId, activeSeason, activeSeasonName, busySlotId, slotsLoading } = get();
      if (busySlotId !== null || slotsLoading) {
        return;
      }
      if (!user || !activeSlotId || !activeSeason) {
        set({
          notice: { kind: 'error', message: 'Belum ada musim aktif untuk disimpan.' },
        });
        return;
      }

      const expectedUid = user.uid;
      set({ busySlotId: activeSlotId, busyAction: 'save', notice: null });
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
          notice: {
            kind: 'success',
            message: `Progres "${metadata.seasonName}" tersimpan di Slot ${metadata.slotNumber}.`,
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
          return {
            busySlotId: null,
            busyAction: null,
            slots: clearSingleSlot(state.slots, slotId),
            activeSlotId: deletingActive ? null : state.activeSlotId,
            activeSeasonName: deletingActive ? null : state.activeSeasonName,
            activeSeason: deletingActive ? null : state.activeSeason,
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
