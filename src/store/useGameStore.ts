import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { createMockRaceAdapter } from '../engine/mockRaceSimulator';
import {
  signInWithGoogle as defaultSignInWithGoogle,
  signOutUser as defaultSignOutUser,
  subscribeAuthState as defaultSubscribeAuthState,
} from '../services/authService';
import {
  firebaseConfigError as defaultFirebaseConfigError,
  isFirebaseConfigured as defaultIsFirebaseConfigured,
  missingFirebaseEnvKeys as defaultMissingFirebaseEnvKeys,
} from '../services/firebase';
import {
  createE2eMockStoreDeps,
  isE2eMockModeEnabled,
} from '../services/e2eMockProvider';
import {
  loadHallOfFame as defaultLoadHallOfFame,
  recordCompletedSeason as defaultRecordCompletedSeason,
  recordTrackFastestLapIfBroken as defaultRecordTrackFastestLapIfBroken,
} from '../services/careerService';
import {
  deleteSlot as defaultDeleteSlot,
  listUserSlots as defaultListUserSlots,
  loadSlot as defaultLoadSlot,
  saveSlot as defaultSaveSlot,
} from '../services/saveSlotService';
import { createAudioSettingsSlice } from './slices/audioSettingsSlice';
import { createAuthSlice } from './slices/authSlice';
import { createCareerSlice } from './slices/careerSlice';
import { createSeasonSlice } from './slices/seasonSlice';
import { createSlotSlice } from './slices/slotSlice';
import { createUiSlice } from './slices/uiSlice';
import type {
  AudioSettingsSlice,
  AuthSlice,
  CareerSlice,
  GameStoreDeps,
  GameStoreState,
  ResolvedGameStoreDeps,
  SeasonSlice,
  SlotSlice,
  StoreRuntimeContext,
  UiSlice,
} from './types';

export * from './types';

function resolveStoreDeps(deps: GameStoreDeps): ResolvedGameStoreDeps {
  const mockDefaults = isE2eMockModeEnabled() ? createE2eMockStoreDeps() : {};
  return {
    configured:
      deps.isFirebaseConfigured ?? mockDefaults.isFirebaseConfigured ?? defaultIsFirebaseConfigured,
    configError:
      deps.firebaseConfigError ?? mockDefaults.firebaseConfigError ?? defaultFirebaseConfigError,
    missingKeys:
      deps.missingEnvKeys ?? mockDefaults.missingEnvKeys ?? defaultMissingFirebaseEnvKeys,
    subscribeAuth:
      deps.subscribeAuthState ?? mockDefaults.subscribeAuthState ?? defaultSubscribeAuthState,
    googleLogin:
      deps.signInWithGoogle ?? mockDefaults.signInWithGoogle ?? defaultSignInWithGoogle,
    logout: deps.signOutUser ?? mockDefaults.signOutUser ?? defaultSignOutUser,
    fetchSlots: deps.listUserSlots ?? mockDefaults.listUserSlots ?? defaultListUserSlots,
    fetchSlotPayload: deps.loadSlot ?? mockDefaults.loadSlot ?? defaultLoadSlot,
    persistSlot: deps.saveSlot ?? mockDefaults.saveSlot ?? defaultSaveSlot,
    removeSlot: deps.deleteSlot ?? mockDefaults.deleteSlot ?? defaultDeleteSlot,
    fetchHallOfFame: deps.loadHallOfFame ?? mockDefaults.loadHallOfFame ?? defaultLoadHallOfFame,
    persistTrackRecordIfBroken:
      deps.recordTrackFastestLapIfBroken ??
      mockDefaults.recordTrackFastestLapIfBroken ??
      defaultRecordTrackFastestLapIfBroken,
    persistCompletedSeason:
      deps.recordCompletedSeason ??
      mockDefaults.recordCompletedSeason ??
      defaultRecordCompletedSeason,
    raceAdapter: deps.raceAdapter ?? createMockRaceAdapter(),
  };
}

export function createGameStore(deps: GameStoreDeps = {}) {
  const resolved = resolveStoreDeps(deps);
  const runtime: StoreRuntimeContext = {
    activeUnsubscribe: null,
    slotsRequestCounter: 0,
    hallOfFameRequestCounter: 0,
    live3DBridge: deps.live3DBridge ?? null,
  };

  return create<GameStoreState>()((set, get, api) => ({
    ...createAuthSlice(resolved, runtime)(set, get, api),
    ...createUiSlice()(set, get, api),
    ...createSlotSlice(resolved, runtime)(set, get, api),
    ...createSeasonSlice(resolved, runtime)(set, get, api),
    ...createCareerSlice(resolved, runtime)(set, get, api),
    ...createAudioSettingsSlice()(set, get, api),
  }));
}

export const useGameStore = createGameStore();

export function useAuthSlice(): AuthSlice {
  return useGameStore(
    useShallow((state) => ({
      user: state.user,
      authLoading: state.authLoading,
      authBusy: state.authBusy,
      authError: state.authError,
      isFirebaseConfigured: state.isFirebaseConfigured,
      firebaseConfigError: state.firebaseConfigError,
      missingEnvKeys: state.missingEnvKeys,
      authModalOpen: state.authModalOpen,
      pendingStartAfterAuth: state.pendingStartAfterAuth,
      initAuth: state.initAuth,
      openAuthModal: state.openAuthModal,
      closeAuthModal: state.closeAuthModal,
      signInWithGoogle: state.signInWithGoogle,
      signOutUser: state.signOutUser,
      clearAuthError: state.clearAuthError,
    })),
  );
}

export function useUiSlice(): UiSlice {
  return useGameStore(
    useShallow((state) => ({
      currentView: state.currentView,
      notice: state.notice,
      handleStartClick: state.handleStartClick,
      navigateTo: state.navigateTo,
      clearNotice: state.clearNotice,
    })),
  );
}

export function useSlotSlice(): SlotSlice {
  return useGameStore(
    useShallow((state) => ({
      slots: state.slots,
      slotsLoading: state.slotsLoading,
      slotsError: state.slotsError,
      busySlotId: state.busySlotId,
      busyAction: state.busyAction,
      refreshSlots: state.refreshSlots,
      loadExistingSlot: state.loadExistingSlot,
      deleteUserSlot: state.deleteUserSlot,
    })),
  );
}

export function useSeasonSlice(): SeasonSlice {
  return useGameStore(
    useShallow((state) => ({
      activeSlotId: state.activeSlotId,
      activeSeasonName: state.activeSeasonName,
      activeSeason: state.activeSeason,
      pendingDraw: state.pendingDraw,
      pendingUnsavedRace: state.pendingUnsavedRace,
      runningRaceId: state.runningRaceId,
      activeLiveRaceRequest: state.activeLiveRaceRequest,
      saveSyncStatus: state.saveSyncStatus,
      saveSyncError: state.saveSyncError,
      lastRaceSummary: state.lastRaceSummary,
      beginNewChampionshipDraw: state.beginNewChampionshipDraw,
      runPendingGroupDraw: state.runPendingGroupDraw,
      cancelPendingDraw: state.cancelPendingDraw,
      confirmPendingDrawAndSave: state.confirmPendingDrawAndSave,
      startNewChampionship: state.startNewChampionship,
      completeRaceResult: state.completeRaceResult,
      retryPendingRaceSave: state.retryPendingRaceSave,
      discardPendingRaceSave: state.discardPendingRaceSave,
      simulateNextRace: state.simulateNextRace,
      launchLiveRace: state.launchLiveRace,
      submitLiveRaceResult: state.submitLiveRaceResult,
      cancelLiveRace: state.cancelLiveRace,
      saveActiveSeason: state.saveActiveSeason,
    })),
  );
}

export function useCareerSlice(): CareerSlice {
  return useGameStore(
    useShallow((state) => ({
      hallOfFame: state.hallOfFame,
      hallOfFameLoading: state.hallOfFameLoading,
      hallOfFameError: state.hallOfFameError,
      loadUserHallOfFame: state.loadUserHallOfFame,
    })),
  );
}

export function useAudioSettingsSlice(): AudioSettingsSlice {
  return useGameStore(
    useShallow((state) => ({
      audioSettings: state.audioSettings,
      settingsModalOpen: state.settingsModalOpen,
      openSettingsModal: state.openSettingsModal,
      closeSettingsModal: state.closeSettingsModal,
      updateAudioSettings: state.updateAudioSettings,
      toggleMasterMute: state.toggleMasterMute,
      toggleCommentatorEnabled: state.toggleCommentatorEnabled,
      toggleLocalAiCommentary: state.toggleLocalAiCommentary,
      toggleAnthemEnabled: state.toggleAnthemEnabled,
      resetAudioSettings: state.resetAudioSettings,
    })),
  );
}
