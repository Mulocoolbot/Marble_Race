import type { StateCreator } from 'zustand';
import type { PerformanceMode } from '../racing3d/performancePreset';
import type {
  Live3DRaceBridge,
  RaceEngineAdapter,
  RaceExecutionRequest,
  RaceScenario,
} from '../engine/raceAdapter';
import type { AuthUser } from '../services/authService';
import type { LoadedSaveSlot } from '../services/saveSlotService';
import type {
  HallOfFameData,
  RecordCompletedSeasonResult,
  TrackRecordBreakResult,
  TrackRecordCandidate,
} from '../types/career';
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
  RaceWeather,
  SeasonState,
  StageId,
} from '../types/tournament';

export type GameView =
  | 'home'
  | 'main_menu'
  | 'slots'
  | 'group_draw'
  | 'championship_hub'
  | 'live_race'
  | 'countries'
  | 'hall_of_fame';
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
  readonly trackRecordBreak?: TrackRecordBreakResult | null;
}

export interface PendingUnsavedRace {
  readonly slotId: SaveSlotId;
  readonly raceId: string;
  readonly globalRound: number;
  readonly result: RaceResultInput;
}

export interface AuthSlice {
  readonly user: AuthUser | null;
  readonly authLoading: boolean;
  readonly authBusy: boolean;
  readonly authError: string | null;
  readonly isFirebaseConfigured: boolean;
  readonly firebaseConfigError: string | null;
  readonly missingEnvKeys: readonly string[];
  readonly authModalOpen: boolean;
  readonly pendingStartAfterAuth: boolean;
  initAuth(): () => void;
  openAuthModal(): void;
  closeAuthModal(): void;
  signInWithGoogle(): Promise<void>;
  signOutUser(): Promise<void>;
  clearAuthError(): void;
}

export interface UiSlice {
  readonly currentView: GameView;
  readonly notice: GameNotice | null;
  handleStartClick(): void;
  navigateTo(view: GameView): void;
  clearNotice(): void;
}

export interface SlotSlice {
  readonly slots: readonly SaveSlotSummary[];
  readonly slotsLoading: boolean;
  readonly slotsError: string | null;
  readonly busySlotId: SaveSlotId | null;
  readonly busyAction: SlotBusyAction;
  refreshSlots(): Promise<void>;
  loadExistingSlot(slotId: SaveSlotId): Promise<void>;
  deleteUserSlot(slotId: SaveSlotId): Promise<void>;
}

export interface SeasonSlice {
  readonly activeSlotId: SaveSlotId | null;
  readonly activeSeasonName: string | null;
  readonly activeSeason: SeasonState | null;
  readonly pendingDraw: PendingDrawSession | null;
  readonly pendingUnsavedRace: PendingUnsavedRace | null;
  readonly runningRaceId: string | null;
  readonly activeLiveRaceRequest: RaceExecutionRequest | null;
  readonly saveSyncStatus: SaveSyncStatus;
  readonly saveSyncError: string | null;
  readonly lastRaceSummary: LastRaceSummary | null;
  beginNewChampionshipDraw(slotId: SaveSlotId, seasonName?: string): void;
  runPendingGroupDraw(): void;
  cancelPendingDraw(): void;
  confirmPendingDrawAndSave(): Promise<void>;
  startNewChampionship(slotId: SaveSlotId, seasonName?: string): Promise<void>;
  completeRaceResult(raceId: string, result: RaceResultInput): Promise<void>;
  retryPendingRaceSave(): Promise<void>;
  discardPendingRaceSave(): void;
  simulateNextRace(scenario?: RaceScenario): Promise<void>;
  launchLiveRace(options?: { readonly weather?: RaceWeather; readonly scenario?: RaceScenario }): Promise<void>;
  submitLiveRaceResult(result: RaceResultInput): void;
  cancelLiveRace(): void;
  saveActiveSeason(): Promise<void>;
}

export interface CareerSlice {
  readonly hallOfFame: HallOfFameData | null;
  readonly hallOfFameLoading: boolean;
  readonly hallOfFameError: string | null;
  loadUserHallOfFame(): Promise<void>;
}

export interface AudioSettingsPreferences {
  readonly masterMuted: boolean;
  readonly masterVolume: number;
  readonly commentatorEnabled: boolean;
  readonly commentatorVolume: number;
  readonly localAiCommentaryEnabled: boolean;
  readonly anthemEnabled: boolean;
  readonly anthemVolume: number;
  readonly crowdVolume: number;
  readonly marbleSfxVolume: number;
  readonly performanceMode: PerformanceMode;
}

export interface AudioSettingsSlice {
  readonly audioSettings: AudioSettingsPreferences;
  readonly settingsModalOpen: boolean;
  openSettingsModal(): void;
  closeSettingsModal(): void;
  updateAudioSettings(partial: Partial<AudioSettingsPreferences>): void;
  toggleMasterMute(): void;
  toggleCommentatorEnabled(): void;
  toggleLocalAiCommentary(): void;
  toggleAnthemEnabled(): void;
  resetAudioSettings(): void;
}

export type GameStoreState = AuthSlice &
  UiSlice &
  SlotSlice &
  SeasonSlice &
  CareerSlice &
  AudioSettingsSlice;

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
  readonly loadHallOfFame?: (uid: string) => Promise<HallOfFameData>;
  readonly recordTrackFastestLapIfBroken?: (
    uid: string,
    trackId: string,
    candidate: TrackRecordCandidate,
  ) => Promise<TrackRecordBreakResult>;
  readonly recordCompletedSeason?: (
    uid: string,
    seasonState: SeasonState,
    seasonName?: string,
    completedAt?: string,
  ) => Promise<RecordCompletedSeasonResult>;
  readonly raceAdapter?: RaceEngineAdapter;
  readonly live3DBridge?: Live3DRaceBridge;
}

export interface ResolvedGameStoreDeps {
  readonly configured: boolean;
  readonly configError: string | null;
  readonly missingKeys: readonly string[];
  readonly subscribeAuth: (callback: (user: AuthUser | null) => void) => () => void;
  readonly googleLogin: () => Promise<AuthUser>;
  readonly logout: () => Promise<void>;
  readonly fetchSlots: (uid: string) => Promise<readonly SaveSlotSummary[]>;
  readonly fetchSlotPayload: (uid: string, slotId: SaveSlotId) => Promise<LoadedSaveSlot>;
  readonly persistSlot: (
    uid: string,
    slotId: SaveSlotId,
    seasonState: SeasonState,
    seasonName?: string,
  ) => Promise<SaveSlotMetadata>;
  readonly removeSlot: (uid: string, slotId: SaveSlotId) => Promise<void>;
  readonly fetchHallOfFame: (uid: string) => Promise<HallOfFameData>;
  readonly persistTrackRecordIfBroken: (
    uid: string,
    trackId: string,
    candidate: TrackRecordCandidate,
  ) => Promise<TrackRecordBreakResult>;
  readonly persistCompletedSeason: (
    uid: string,
    seasonState: SeasonState,
    seasonName?: string,
    completedAt?: string,
  ) => Promise<RecordCompletedSeasonResult>;
  readonly raceAdapter: RaceEngineAdapter;
  readonly live3DBridge?: Live3DRaceBridge;
}

export interface StoreRuntimeContext {
  activeUnsubscribe: (() => void) | null;
  slotsRequestCounter: number;
  hallOfFameRequestCounter: number;
  live3DBridge: Live3DRaceBridge | null;
}

export type GameSliceCreator<T> = StateCreator<GameStoreState, [], [], T>;

export function isProtectedView(view: GameView): boolean {
  return (
    view === 'slots' ||
    view === 'group_draw' ||
    view === 'championship_hub' ||
    view === 'live_race'
  );
}

export function resolveSeasonName(slotId: SaveSlotId, seasonName?: string): string {
  return (seasonName ?? `Championship 2026 — Slot ${SLOT_ID_TO_NUMBER[slotId]}`).trim();
}

export function replaceOccupiedSlot(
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

export function clearSingleSlot(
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

export function createResetSessionFields() {
  return {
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
    activeLiveRaceRequest: null,
    saveSyncStatus: 'idle' as const,
    saveSyncError: null,
    lastRaceSummary: null,
    hallOfFame: null,
    hallOfFameLoading: false,
    hallOfFameError: null,
  };
}
