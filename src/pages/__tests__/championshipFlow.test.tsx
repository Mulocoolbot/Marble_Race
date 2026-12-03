import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockRaceAdapter } from '../../engine/mockRaceSimulator';
import type { AuthUser } from '../../services/authService';
import { createGameStore } from '../../store/useGameStore';
import { createEmptyHallOfFame } from '../../types/career';
import {
  createEmptySaveSlots,
  SLOT_ID_TO_NUMBER,
  type SaveSlotId,
  type SaveSlotMetadata,
  type SaveSlotSummary,
} from '../../types/saveSlot';
import type { SeasonState } from '../../types/tournament';
import { ChampionshipHubPage } from '../ChampionshipHubPage';
import { GroupDrawPage } from '../GroupDrawPage';
import { SlotSelectPage } from '../SlotSelectPage';

function makeUser(uid = 'uid-flow-1'): AuthUser {
  return {
    uid,
    displayName: 'Arif Racer',
    email: 'arif@gmail.com',
    photoURL: null,
  };
}

function createFlowHarness() {
  let authListener: ((user: AuthUser | null) => void) | null = null;
  const persistedSlots = new Map<
    SaveSlotId,
    { metadata: SaveSlotMetadata; seasonState: SeasonState }
  >();

  const listUserSlots = vi.fn(async (): Promise<readonly SaveSlotSummary[]> => {
    return createEmptySaveSlots().map((slot) => {
      const saved = persistedSlots.get(slot.slotId);
      if (!saved) {
        return slot;
      }
      return {
        slotId: slot.slotId,
        slotNumber: slot.slotNumber,
        status: 'occupied',
        metadata: saved.metadata,
      };
    });
  });

  const saveSlot = vi.fn(
    async (
      _uid: string,
      slotId: SaveSlotId,
      seasonState: SeasonState,
      seasonName?: string,
    ): Promise<SaveSlotMetadata> => {
      const metadata: SaveSlotMetadata = {
        slotId,
        slotNumber: SLOT_ID_TO_NUMBER[slotId],
        seasonName: seasonName ?? `Championship 2026 — Slot ${SLOT_ID_TO_NUMBER[slotId]}`,
        seasonId: seasonState.seasonId,
        currentStage: seasonState.currentStage,
        completedRaces: seasonState.completedRacesCount,
        totalRaces: seasonState.totalPlannedRaces,
        champion: seasonState.champion,
        schemaVersion: 1,
        updatedAt: '2026-12-02T15:00:00.000Z',
      };
      persistedSlots.set(slotId, { metadata, seasonState });
      return metadata;
    },
  );

  const loadSlot = vi.fn(async (_uid: string, slotId: SaveSlotId) => {
    const saved = persistedSlots.get(slotId);
    if (!saved) {
      throw new Error(`Slot ${slotId} kosong.`);
    }
    return saved;
  });

  const deleteSlot = vi.fn(async (_uid: string, slotId: SaveSlotId) => {
    persistedSlots.delete(slotId);
  });

  const store = createGameStore({
    isFirebaseConfigured: true,
    firebaseConfigError: null,
    missingEnvKeys: [],
    subscribeAuthState: (cb) => {
      authListener = cb;
      return () => {
        authListener = null;
      };
    },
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
    raceAdapter: createMockRaceAdapter({ seed: 'sprint4-flow' }),
  });

  function FlowHost() {
    const game = store();

    if (game.currentView === 'slots') {
      return (
        <SlotSelectPage
          user={game.user}
          slots={game.slots}
          slotsLoading={game.slotsLoading}
          slotsError={game.slotsError}
          busySlotId={game.busySlotId}
          busyAction={game.busyAction}
          activeSlotId={game.activeSlotId}
          notice={game.notice}
          onBackHome={() => game.navigateTo('home')}
          onRefreshSlots={game.refreshSlots}
          onNewChampionship={game.beginNewChampionshipDraw}
          onLoadSlot={game.loadExistingSlot}
          onDeleteSlot={game.deleteUserSlot}
          onClearNotice={game.clearNotice}
        />
      );
    }

    if (game.currentView === 'group_draw' && game.pendingDraw) {
      return (
        <GroupDrawPage
          slotId={game.pendingDraw.slotId}
          seasonName={game.pendingDraw.seasonName}
          drawResult={game.pendingDraw.drawResult}
          isSaving={game.busySlotId !== null}
          notice={game.notice}
          onRunDraw={game.runPendingGroupDraw}
          onConfirmAndSave={game.confirmPendingDrawAndSave}
          onCancel={game.cancelPendingDraw}
          onClearNotice={game.clearNotice}
        />
      );
    }

    if (game.currentView === 'championship_hub' && game.activeSeason && game.activeSlotId) {
      return (
        <ChampionshipHubPage
          user={game.user}
          slotId={game.activeSlotId}
          seasonName={game.activeSeasonName ?? 'Championship'}
          season={game.activeSeason}
          runningRaceId={game.runningRaceId}
          saveSyncStatus={game.saveSyncStatus}
          saveSyncError={game.saveSyncError}
          lastRaceSummary={game.lastRaceSummary}
          pendingUnsavedRace={game.pendingUnsavedRace}
          notice={game.notice}
          onSimulateNextRace={game.simulateNextRace}
          onSaveProgress={game.saveActiveSeason}
          onRetryPendingRaceSave={game.retryPendingRaceSave}
          onDiscardPendingRaceSave={game.discardPendingRaceSave}
          onBackToSlots={() => game.navigateTo('slots')}
          onClearNotice={game.clearNotice}
        />
      );
    }

    return <div data-testid="fallback-view">{game.currentView}</div>;
  }

  return {
    store,
    saveSlot,
    FlowHost,
    async bootIntoSlots() {
      const unsub = store.getState().initAuth();
      await act(async () => {
        authListener?.(makeUser());
      });
      await waitFor(() => {
        expect(store.getState().slotsLoading).toBe(false);
      });
      act(() => {
        store.getState().navigateTo('slots');
      });
      return unsub;
    },
  };
}

describe('Sprint 4 Championship Flow Integration', () => {
  afterEach(() => {
    cleanup();
  });

  it('completes Random Draw -> Re-Draw -> Confirm & Save -> Simulate Next Race -> updates standings & Firestore', async () => {
    const harness = createFlowHarness();
    render(<harness.FlowHost />);
    const unsub = await harness.bootIntoSlots();

    const newButtons = screen.getAllByRole('button', { name: 'New Championship' });
    fireEvent.click(newButtons[0]!);

    expect(screen.getByRole('heading', { name: /Random Group Draw/i })).toBeInTheDocument();
    expect(harness.saveSlot).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Run Random Group Draw' })[0]!);

    // Verify all 4 region group sizes across tabs: 18/18/18, 17/16/16, 16/16/16, 22/22
    expect(screen.getAllByText('18 Countries • Top 7 Advance')).toHaveLength(3);

    fireEvent.click(screen.getByRole('tab', { name: /Americas & Oceania/i }));
    expect(screen.getByText('17 Countries • Top 8 Advance')).toBeInTheDocument();
    expect(screen.getAllByText('16 Countries • Top 7 Advance')).toHaveLength(2);

    fireEvent.click(screen.getByRole('tab', { name: /^Asia/i }));
    expect(screen.getAllByText('16 Countries • Top 7 Advance')).toHaveLength(3);

    fireEvent.click(screen.getByRole('tab', { name: /^Europe/i }));
    expect(screen.getAllByText('22 Countries • Top 11 Advance')).toHaveLength(2);

    // Re-draw keeps us on GroupDrawPage before confirming
    fireEvent.click(screen.getByRole('button', { name: 'Re-Draw' }));
    expect(harness.saveSlot).not.toHaveBeenCalled();

    // Confirm & Save to Slot 1
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Save to Slot' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Championship 2026 — Slot 1/i })).toBeInTheDocument();
    });

    expect(harness.saveSlot).toHaveBeenCalledTimes(1);
    expect(harness.saveSlot).toHaveBeenLastCalledWith(
      'uid-flow-1',
      'slot_1',
      expect.objectContaining({ completedRacesCount: 0, currentStage: 'group_stage' }),
      'Championship 2026 — Slot 1',
    );
    expect(screen.getByText('0 / 70 Races')).toBeInTheDocument();

    // Simulate Next Race (Skeleton Mode) -> 1 / 70 Races & Firestore updated
    fireEvent.click(screen.getByRole('button', { name: /Simulate Next Race/i }));

    await waitFor(() => {
      expect(screen.getByText('1 / 70 Races')).toBeInTheDocument();
    });

    expect(harness.saveSlot).toHaveBeenCalledTimes(2);
    expect(harness.saveSlot).toHaveBeenLastCalledWith(
      'uid-flow-1',
      'slot_1',
      expect.objectContaining({ completedRacesCount: 1 }),
      'Championship 2026 — Slot 1',
    );
    expect(screen.getAllByText('Saved to Slot 1').length).toBeGreaterThanOrEqual(1);

    const groupATable = screen.getByRole('article', { name: 'Group A Standings' });
    expect(within(groupATable).getByText('1 / 3 Races')).toBeInTheDocument();
    expect(within(groupATable).getByText('25')).toBeInTheDocument();
    unsub();
  });

  it('supports Red Flag <50% simulation yielding .5 half-points in StandingsTable and Firestore', async () => {
    const harness = createFlowHarness();
    render(<harness.FlowHost />);
    const unsub = await harness.bootIntoSlots();

    fireEvent.click(screen.getAllByRole('button', { name: 'New Championship' })[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Run Random Group Draw' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Save to Slot' }));

    await waitFor(() => {
      expect(screen.getByLabelText('Race Test Scenario')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Race Test Scenario'), {
      target: { value: 'red_flag_under_half' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simulate Next Race/i }));

    await waitFor(() => {
      expect(screen.getByText('1 / 70 Races')).toBeInTheDocument();
    });

    expect(screen.getByText(/Half Points \(0\.5x\)/i)).toBeInTheDocument();
    const groupATable = screen.getByRole('article', { name: 'Group A Standings' });
    expect(within(groupATable).getByText('12.5')).toBeInTheDocument();
    expect(harness.saveSlot).toHaveBeenCalledTimes(2);
    unsub();
  });

  it('progresses through all 70 races and renders World Champion Podium (#1, #2, #3)', async () => {
    const harness = createFlowHarness();
    render(<harness.FlowHost />);
    const unsub = await harness.bootIntoSlots();

    fireEvent.click(screen.getAllByRole('button', { name: 'New Championship' })[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Run Random Group Draw' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Save to Slot' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Simulate Next Race/i })).toBeInTheDocument();
    });

    // Simulate 69 races cleanly through store, then run race #70 via UI button
    await act(async () => {
      for (let i = 0; i < 69; i += 1) {
        await harness.store.getState().simulateNextRace('normal');
      }
    });

    expect(harness.store.getState().activeSeason?.completedRacesCount).toBe(69);
    expect(harness.store.getState().activeSeason?.currentStage).toBe('world_championship');

    fireEvent.click(screen.getByRole('button', { name: /Simulate Next Race/i }));

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'World Champion Podium' })).toBeInTheDocument();
    });

    expect(screen.getByText('70 / 70 Races')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: /Podium #1:/i })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: /Podium #2:/i })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: /Podium #3:/i })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'World Championship Standings' })).toBeInTheDocument();
    expect(harness.saveSlot).toHaveBeenCalledTimes(71);
    unsub();
  }, 30000);
});
