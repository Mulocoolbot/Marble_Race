import { COUNTRIES } from '../../data/countries';
import { generateRegionalGroupDraw } from '../../engine/draw';
import { createInitialSeason, recordRaceResult } from '../../engine/seasonManager';
import { mapFirestoreErrorMessage } from '../../services/saveSlotService';
import { RaceResultInputSchema } from '../../types/schemas';
import { SLOT_ID_TO_NUMBER } from '../../types/saveSlot';
import type { SeasonState } from '../../types/tournament';
import {
  replaceOccupiedSlot,
  resolveSeasonName,
  type GameSliceCreator,
  type ResolvedGameStoreDeps,
  type SeasonSlice,
} from '../types';

export function createSeasonSlice(deps: ResolvedGameStoreDeps): GameSliceCreator<SeasonSlice> {
  return (set, get) => ({
    activeSlotId: null,
    activeSeasonName: null,
    activeSeason: null,
    pendingDraw: null,
    pendingUnsavedRace: null,
    runningRaceId: null,
    saveSyncStatus: 'idle',
    saveSyncError: null,
    lastRaceSummary: null,

    beginNewChampionshipDraw(slotId, seasonName) {
      const { user, busySlotId, slotsLoading, runningRaceId } = get();
      if (busySlotId !== null || slotsLoading || runningRaceId !== null) {
        return;
      }
      if (!user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }

      const resolvedName = resolveSeasonName(slotId, seasonName);
      if (resolvedName.length < 1 || resolvedName.length > 80) {
        set({
          notice: {
            kind: 'error',
            message: 'Championship name is required (1–80 characters).',
          },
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
      const { user, pendingDraw, busySlotId, slotsLoading, runningRaceId } = get();
      if (busySlotId !== null || slotsLoading || runningRaceId !== null) {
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
            message: 'Run the random group draw first before saving to the slot.',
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
        const metadata = await deps.persistSlot(
          expectedUid,
          targetSlotId,
          season,
          targetSeasonName,
        );
        if (get().user?.uid !== expectedUid) {
          return;
        }

        set((state) => ({
          busySlotId: null,
          busyAction: null,
          slotsError: null,
          slots: replaceOccupiedSlot(state.slots, metadata),
          activeSlotId: targetSlotId,
          activeSeasonName: metadata.seasonName,
          activeSeason: season,
          pendingDraw: null,
          pendingUnsavedRace: null,
          runningRaceId: null,
          lastRaceSummary: null,
          saveSyncStatus: 'saved',
          saveSyncError: null,
          currentView: 'championship_hub',
          notice: {
            kind: 'success',
            message: `Championship "${metadata.seasonName}" saved to Slot ${metadata.slotNumber}.`,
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
      const { user, busySlotId, slotsLoading, runningRaceId } = get();
      if (busySlotId !== null || slotsLoading || runningRaceId !== null) {
        return;
      }
      if (!user) {
        set({ authModalOpen: true, pendingStartAfterAuth: true });
        return;
      }

      const resolvedName = resolveSeasonName(slotId, seasonName);
      if (resolvedName.length < 1 || resolvedName.length > 80) {
        set({
          notice: {
            kind: 'error',
            message: 'Championship name is required (1–80 characters).',
          },
        });
        return;
      }

      const expectedUid = user.uid;
      set({ busySlotId: slotId, busyAction: 'create', notice: null });
      try {
        const draw = generateRegionalGroupDraw(COUNTRIES);
        const season = createInitialSeason(draw);
        const metadata = await deps.persistSlot(expectedUid, slotId, season, resolvedName);
        if (get().user?.uid !== expectedUid) {
          return;
        }

        set((state) => ({
          busySlotId: null,
          busyAction: null,
          slotsError: null,
          slots: replaceOccupiedSlot(state.slots, metadata),
          activeSlotId: slotId,
          activeSeasonName: metadata.seasonName,
          activeSeason: season,
          pendingDraw: null,
          pendingUnsavedRace: null,
          runningRaceId: null,
          lastRaceSummary: null,
          saveSyncStatus: 'saved',
          saveSyncError: null,
          currentView: 'championship_hub',
          notice: {
            kind: 'success',
            message: `New Championship "${metadata.seasonName}" ready in Slot ${metadata.slotNumber}.`,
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
      const { user, activeSlotId, activeSeason, activeSeasonName, busySlotId, slotsLoading, runningRaceId } =
        get();
      if (busySlotId !== null || slotsLoading || runningRaceId !== null) {
        return;
      }
      if (!user || !activeSlotId || !activeSeason) {
        set({
          notice: { kind: 'error', message: 'No active season found to record this race.' },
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
            message: error instanceof Error ? error.message : 'Invalid race result.',
          },
        });
        return;
      }

      const completedRace = nextSeason.races.find((race) => race.id === raceId);
      if (!completedRace) {
        set({
          notice: { kind: 'error', message: `Race ${raceId} was not found.` },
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
        const metadata = await deps.persistSlot(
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
            message: `Round ${completedRace.globalRound}/70 complete — Saved to Slot ${metadata.slotNumber}.`,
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
            message: `Failed to save Round ${completedRace.globalRound}/70 to Firestore: ${message}. Click Retry Save to try again.`,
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
          notice: { kind: 'error', message: 'No active season available to simulate.' },
        });
        return;
      }
      if (pendingUnsavedRace !== null) {
        set({
          notice: {
            kind: 'error',
            message: `Save pending Round ${pendingUnsavedRace.globalRound}/70 via Retry Save first.`,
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
        const rawResult = await deps.raceAdapter.runRace({
          seasonId: activeSeason.seasonId,
          race: nextRace,
          totalLaps: 10,
          scenario,
          racerRoster: activeSeason.racerRoster,
        });
        if (get().user?.uid !== expectedUid || get().activeSlotId !== targetSlotId) {
          return;
        }
        const parsedResult = RaceResultInputSchema.parse(rawResult);
        set({ runningRaceId: null });
        await get().completeRaceResult(nextRace.id, parsedResult);
      } catch (error) {
        if (get().user?.uid === expectedUid && get().activeSlotId === targetSlotId) {
          set({
            runningRaceId: null,
            notice: {
              kind: 'error',
              message:
                error instanceof Error ? error.message : 'Failed to run race simulation.',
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
        runningRaceId,
      } = get();
      if (busySlotId !== null || slotsLoading || runningRaceId !== null) {
        return;
      }
      if (pendingUnsavedRace !== null && pendingUnsavedRace.slotId === activeSlotId) {
        await get().retryPendingRaceSave();
        return;
      }
      if (!user || !activeSlotId || !activeSeason) {
        set({
          notice: { kind: 'error', message: 'No active season to save.' },
        });
        return;
      }

      const expectedUid = user.uid;
      const targetSlotId = activeSlotId;
      set({
        busySlotId: targetSlotId,
        busyAction: 'save',
        saveSyncStatus: 'saving',
        saveSyncError: null,
        notice: null,
      });
      try {
        const metadata = await deps.persistSlot(
          expectedUid,
          targetSlotId,
          activeSeason,
          activeSeasonName ?? undefined,
        );
        if (get().user?.uid !== expectedUid || get().activeSlotId !== targetSlotId) {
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
            message: `Progress for "${metadata.seasonName}" saved to Slot ${metadata.slotNumber}.`,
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
          saveSyncStatus: 'error',
          saveSyncError: message,
          notice: {
            kind: 'error',
            message,
          },
        });
      }
    },
  });
}
