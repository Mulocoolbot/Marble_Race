import { mapFirestoreErrorMessage } from '../../services/saveSlotService';
import type { HallOfFameData } from '../../types/career';
import { createEmptySaveSlots, SLOT_ID_TO_NUMBER } from '../../types/saveSlot';
import {
  clearSingleSlot,
  replaceOccupiedSlot,
  type GameSliceCreator,
  type ResolvedGameStoreDeps,
  type SlotSlice,
  type StoreRuntimeContext,
} from '../types';

export function createSlotSlice(
  deps: ResolvedGameStoreDeps,
  runtime: StoreRuntimeContext,
): GameSliceCreator<SlotSlice> {
  return (set, get) => ({
    slots: createEmptySaveSlots(),
    slotsLoading: false,
    slotsError: null,
    busySlotId: null,
    busyAction: null,

    async refreshSlots() {
      const { user } = get();
      if (!user) {
        return;
      }

      const expectedUid = user.uid;
      runtime.slotsRequestCounter += 1;
      const requestId = runtime.slotsRequestCounter;
      set({ slotsLoading: true, slotsError: null });
      try {
        const slots = await deps.fetchSlots(expectedUid);
        if (requestId !== runtime.slotsRequestCounter || get().user?.uid !== expectedUid) {
          return;
        }
        set({
          slotsLoading: false,
          slots,
          slotsError: null,
        });
      } catch (error) {
        if (requestId !== runtime.slotsRequestCounter || get().user?.uid !== expectedUid) {
          return;
        }
        set({
          slotsLoading: false,
          slotsError: mapFirestoreErrorMessage(error),
        });
      }
    },

    async loadExistingSlot(slotId) {
      const { user, busySlotId, slotsLoading, runningRaceId } = get();
      if (busySlotId !== null || slotsLoading || runningRaceId !== null) {
        return;
      }
      if (!user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }

      const expectedUid = user.uid;
      set({ busySlotId: slotId, busyAction: 'load', notice: null });
      try {
        const loaded = await deps.fetchSlotPayload(expectedUid, slotId);
        if (get().user?.uid !== expectedUid) {
          return;
        }

        let updatedHallOfFame: HallOfFameData | null = null;
        if (loaded.seasonState.status === 'completed') {
          try {
            const careerRes = await deps.persistCompletedSeason(
              expectedUid,
              loaded.seasonState,
              loaded.metadata.seasonName,
            );
            updatedHallOfFame = careerRes.hallOfFame;
          } catch {
            // Career persistence must never block loading a completed save slot.
          }
          if (get().user?.uid !== expectedUid) {
            return;
          }
        }

        set((state) => ({
          busySlotId: null,
          busyAction: null,
          slotsError: null,
          slots: replaceOccupiedSlot(state.slots, loaded.metadata),
          activeSlotId: slotId,
          activeSeasonName: loaded.metadata.seasonName,
          activeSeason: loaded.seasonState,
          pendingDraw: null,
          pendingUnsavedRace: null,
          runningRaceId: null,
          lastRaceSummary: null,
          saveSyncStatus: 'saved',
          saveSyncError: null,
          ...(updatedHallOfFame !== null ? { hallOfFame: updatedHallOfFame } : {}),
          currentView: 'championship_hub',
          notice: {
            kind: 'success',
            message: `Slot ${loaded.metadata.slotNumber} ("${loaded.metadata.seasonName}") loaded successfully.`,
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
      const { user, busySlotId, slotsLoading, runningRaceId } = get();
      if (!user || busySlotId !== null || slotsLoading || runningRaceId !== null) {
        return;
      }

      const expectedUid = user.uid;
      set({ busySlotId: slotId, busyAction: 'delete', notice: null });
      try {
        await deps.removeSlot(expectedUid, slotId);
        if (get().user?.uid !== expectedUid) {
          return;
        }

        set((state) => {
          const deletingActive = state.activeSlotId === slotId;
          const deletingPending = state.pendingDraw?.slotId === slotId;
          return {
            busySlotId: null,
            busyAction: null,
            slotsError: null,
            slots: clearSingleSlot(state.slots, slotId),
            activeSlotId: deletingActive ? null : state.activeSlotId,
            activeSeasonName: deletingActive ? null : state.activeSeasonName,
            activeSeason: deletingActive ? null : state.activeSeason,
            pendingDraw: deletingPending ? null : state.pendingDraw,
            pendingUnsavedRace: deletingActive ? null : state.pendingUnsavedRace,
            runningRaceId: deletingActive ? null : state.runningRaceId,
            lastRaceSummary: deletingActive ? null : state.lastRaceSummary,
            saveSyncStatus: deletingActive ? 'idle' : state.saveSyncStatus,
            saveSyncError: deletingActive ? null : state.saveSyncError,
            notice: {
              kind: 'success',
              message: `Slot ${SLOT_ID_TO_NUMBER[slotId]} deleted and ready for a new Championship.`,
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
  });
}
