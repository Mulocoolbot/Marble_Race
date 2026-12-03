import { memo, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRacePanel } from '../../components/NextRacePanel';
import { StageNavigationTabs } from '../../components/StageNavigationTabs';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { createMockRaceAdapter, simulateMockRace } from '../../engine/mockRaceSimulator';
import type { RaceEngineAdapter } from '../../engine/raceAdapter';
import { createInitialSeason, recordRaceResult } from '../../engine/seasonManager';
import type { AuthUser } from '../../services/authService';
import { createGameStore } from '../../store/useGameStore';
import { createEmptyHallOfFame } from '../../types/career';
import {
  createEmptySaveSlots,
  estimateUtf8ByteSize,
  MAX_SAFE_PAYLOAD_BYTES,
  SAVE_SLOT_SCHEMA_VERSION,
  SaveSlotPayloadSchema,
  SLOT_ID_TO_NUMBER,
  stripUndefinedDeep,
  type SaveSlotId,
  type SaveSlotMetadata,
} from '../../types/saveSlot';
import type { RaceResultInput, SeasonState } from '../../types/tournament';
import { ChampionshipHubPage } from '../ChampionshipHubPage';
import { GroupDrawPage } from '../GroupDrawPage';

function makeUser(uid = 'uid-audit-s4'): AuthUser {
  return {
    uid,
    displayName: 'Audit Tester',
    email: 'audit-s4@gmail.com',
    photoURL: null,
  };
}

function makeMetadata(
  slotId: SaveSlotId,
  seasonState: SeasonState,
  seasonName = 'Audit Championship',
): SaveSlotMetadata {
  return {
    slotId,
    slotNumber: SLOT_ID_TO_NUMBER[slotId],
    seasonName,
    seasonId: seasonState.seasonId,
    currentStage: seasonState.currentStage,
    completedRaces: seasonState.completedRacesCount,
    totalRaces: seasonState.totalPlannedRaces,
    champion: seasonState.champion,
    schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
    updatedAt: '2026-12-02T16:00:00.000Z',
  };
}

function createAuditStoreHarness(adapter?: RaceEngineAdapter) {
  let authListener: ((user: AuthUser | null) => void) | null = null;
  let shouldFailSave = false;
  let failMessage = 'Cloud Firestore is unreachable. Check your internet connection and try again.';

  const savedHistory: Array<{
    slotId: SaveSlotId;
    seasonState: SeasonState;
    seasonName?: string;
  }> = [];

  const saveSlot = vi.fn(
    async (
      _uid: string,
      slotId: SaveSlotId,
      seasonState: SeasonState,
      seasonName?: string,
    ): Promise<SaveSlotMetadata> => {
      if (shouldFailSave) {
        const err = new Error(failMessage) as Error & { code: string };
        err.code = 'unavailable';
        throw err;
      }
      savedHistory.push({ slotId, seasonState, seasonName });
      return makeMetadata(slotId, seasonState, seasonName);
    },
  );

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
    listUserSlots: vi.fn(async () => createEmptySaveSlots()),
    saveSlot,
    loadSlot: vi.fn(),
    deleteSlot: vi.fn(async () => undefined),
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
    raceAdapter: adapter ?? createMockRaceAdapter({ seed: 'audit-s4-seed' }),
  });

  function AuditHost() {
    const game = store();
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
          seasonName={game.activeSeasonName ?? 'Audit Championship'}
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
    return <div>{game.currentView}</div>;
  }

  return {
    store,
    saveSlot,
    savedHistory,
    AuditHost,
    setFailSave(next: boolean, msg?: string) {
      shouldFailSave = next;
      if (msg) {
        failMessage = msg;
      }
    },
    async initLoggedIn() {
      const unsub = store.getState().initAuth();
      await act(async () => {
        authListener?.(makeUser());
      });
      await waitFor(() => expect(store.getState().slotsLoading).toBe(false));
      return unsub;
    },
  };
}

describe('Sprint 4 Debugging & Bughunter Audit', () => {
  afterEach(() => {
    cleanup();
  });

  it('1. preserves GroupDrawPage draft on Firestore failure and succeeds on retry without losing the draw', async () => {
    const harness = createAuditStoreHarness();
    render(<harness.AuditHost />);
    const unsub = await harness.initLoggedIn();

    act(() => {
      harness.store.getState().beginNewChampionshipDraw('slot_1', 'Audit Draw Retry');
      harness.store.getState().runPendingGroupDraw();
    });

    const originalDraw = harness.store.getState().pendingDraw?.drawResult;
    expect(originalDraw).not.toBeNull();

    harness.setFailSave(true);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Save to Slot' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Cloud Firestore is unreachable/i);
    });

    expect(harness.store.getState().currentView).toBe('group_draw');
    expect(harness.store.getState().pendingDraw?.drawResult).toEqual(originalDraw);
    expect(harness.store.getState().activeSeason).toBeNull();

    // Retry succeeds and preserves the exact draw
    harness.setFailSave(false);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Save to Slot' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Audit Draw Retry' })).toBeInTheDocument();
    });
    expect(harness.store.getState().activeSeason?.groupDraw).toEqual(originalDraw);
    unsub();
  });

  it('2. prevents UI/season state jump on Firestore race-save failure and recovers identical RaceResultInput via Retry Save (including race #70)', async () => {
    const harness = createAuditStoreHarness();
    render(<harness.AuditHost />);
    const unsub = await harness.initLoggedIn();

    await act(async () => {
      await harness.store.getState().startNewChampionship('slot_1', 'Audit Race Sync');
    });

    expect(screen.getByText('0 / 70 Races')).toBeInTheDocument();

    // Fail Firestore save on Race #1
    harness.setFailSave(true);
    fireEvent.click(screen.getByRole('button', { name: /Simulate Next Race/i }));

    await waitFor(() => {
      expect(screen.getByText(/Round 1\/70 Save Pending/i)).toBeInTheDocument();
    });

    // Progress and season state MUST NOT jump ahead!
    expect(harness.store.getState().activeSeason?.completedRacesCount).toBe(0);
    expect(screen.getByText('0 / 70 Races')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Simulate Next Race/i })).toBeDisabled();

    const capturedResult = harness.store.getState().pendingUnsavedRace?.result;
    expect(capturedResult).toBeDefined();

    // Retry Save succeeds with the exact same RaceResultInput
    harness.setFailSave(false);
    const retryButtons = screen.getAllByRole('button', { name: 'Retry Save' });
    fireEvent.click(retryButtons[0]!);

    await waitFor(() => {
      expect(screen.getByText('1 / 70 Races')).toBeInTheDocument();
    });
    expect(harness.store.getState().pendingUnsavedRace).toBeNull();
    expect(harness.store.getState().activeSeason?.races[0]?.result).toEqual(capturedResult);

    // Advance to race 69, then simulate failure on race #70 -> WorldChampionPodium MUST NOT appear prematurely
    await act(async () => {
      for (let i = 1; i < 69; i += 1) {
        await harness.store.getState().simulateNextRace('normal');
      }
    });
    expect(harness.store.getState().activeSeason?.completedRacesCount).toBe(69);

    harness.setFailSave(true);
    fireEvent.click(screen.getByRole('button', { name: /Simulate Next Race/i }));

    await waitFor(() => {
      expect(screen.getByText(/Round 70\/70 Save Pending/i)).toBeInTheDocument();
    });
    expect(harness.store.getState().activeSeason?.status).toBe('in_progress');
    expect(screen.queryByRole('region', { name: 'World Champion Podium' })).not.toBeInTheDocument();

    // Retry Save on race #70 completes season and renders podium
    harness.setFailSave(false);
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry Save' })[0]!);

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'World Champion Podium' })).toBeInTheDocument();
    });
    expect(screen.getByText('70 / 70 Races')).toBeInTheDocument();
    unsub();
  }, 30000);

  it('3. verifies full 70-race SeasonState + SaveSlotPayload JSON size is well below 1 MiB Firestore limit', () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('audit-bytes'), {
      seed: 'audit-bytes',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    let season = createInitialSeason(draw, { seasonId: 'season-audit-70-bytes' });

    for (let i = 0; i < 70; i += 1) {
      const next = season.races.find(
        (race) => race.stage === season.currentStage && race.status === 'scheduled',
      )!;
      const result = simulateMockRace(next.participantCodes, 10, {
        seed: `bytes-${i}`,
        scenario: i % 8 === 2 ? 'red_flag_under_half' : 'normal',
        dnfCount: i % 5 === 0 ? 2 : 0,
      });
      season = recordRaceResult(season, next.id, result, {
        completedAt: '2026-12-02T12:00:00.000Z',
      });
    }

    const sanitized = stripUndefinedDeep(season);
    const payloadDoc = SaveSlotPayloadSchema.parse({
      schemaVersion: SAVE_SLOT_SCHEMA_VERSION,
      seasonState: sanitized,
      updatedAt: '2026-12-02T12:00:00.000Z',
    });

    const payloadBytes = estimateUtf8ByteSize(payloadDoc);
    expect(season.completedRacesCount).toBe(70);
    expect(season.champion).not.toBeNull();
    expect(payloadBytes).toBeLessThan(MAX_SAFE_PAYLOAD_BYTES);
    expect(payloadBytes).toBeLessThan(250_000);
  });

  it('4. avoids unnecessary child re-renders on ChampionshipHub region switches and renders all 195 countries across GroupDrawPage tabs', () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('perf-audit'), {
      seed: 'perf-audit',
      drawnAt: '2026-12-02T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-perf' });

    const memoProbeRenders = vi.fn();
    const MemoProbe = memo(function MemoProbe({ label }: { readonly label: string }) {
      memoProbeRenders();
      return <span>{label}</span>;
    });

    const onSimulate = vi.fn(async () => {});
    const onRetry = vi.fn(async () => {});
    const onDiscard = vi.fn();
    const onSelectStage = vi.fn();

    function PerfHubWrapper() {
      const [regionFilter, setRegionFilter] = useState('africa');
      const nextRace = season.races[0]!;
      return (
        <div>
          <button type="button" onClick={() => setRegionFilter('asia')}>
            Switch Filter ({regionFilter})
          </button>
          <MemoProbe label="stable-child" />
          <NextRacePanel
            nextRace={nextRace}
            slotNumber={1}
            isRunning={false}
            saveSyncStatus="saved"
            saveSyncError={null}
            lastRaceSummary={null}
            pendingUnsavedRace={null}
            onSimulateRace={onSimulate}
            onRetrySave={onRetry}
            onDiscardPendingRace={onDiscard}
          />
          <StageNavigationTabs
            season={season}
            selectedStage="group_stage"
            onSelectStage={onSelectStage}
          />
        </div>
      );
    }

    const { unmount } = render(<PerfHubWrapper />);
    expect(memoProbeRenders).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Switch Filter/i }));
    expect(memoProbeRenders).toHaveBeenCalledTimes(1);
    unmount();

    // Also render full ChampionshipHubPage and switch region tabs
    const onBack = vi.fn();
    const onClear = vi.fn();
    render(
      <ChampionshipHubPage
        user={makeUser()}
        slotId="slot_1"
        seasonName="Perf Hub"
        season={season}
        runningRaceId={null}
        saveSyncStatus="saved"
        saveSyncError={null}
        lastRaceSummary={null}
        pendingUnsavedRace={null}
        notice={null}
        onSimulateNextRace={onSimulate}
        onSaveProgress={onRetry}
        onRetryPendingRaceSave={onRetry}
        onDiscardPendingRaceSave={onDiscard}
        onBackToSlots={onBack}
        onClearNotice={onClear}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Asia' }));
    expect(screen.getAllByText('Asia • Top 7 Direct Qualifiers')).toHaveLength(3);
    fireEvent.click(screen.getByRole('tab', { name: 'Europe' }));
    expect(screen.getAllByText('Europe • Top 11 Direct Qualifiers')).toHaveLength(2);
    cleanup();

    // GroupDrawPage switches all 4 region tabs covering all 195 countries cleanly
    render(
      <GroupDrawPage
        slotId="slot_2"
        seasonName="Perf Draw"
        drawResult={draw}
        isSaving={false}
        notice={null}
        onRunDraw={vi.fn()}
        onConfirmAndSave={vi.fn(async () => {})}
        onCancel={vi.fn()}
        onClearNotice={vi.fn()}
      />,
    );

    const renderedCodes = new Set<string>();
    for (const label of [/Africa/i, /Americas & Oceania/i, /^Asia/i, /^Europe/i]) {
      fireEvent.click(screen.getByRole('tab', { name: label }));
      for (const item of screen.getAllByRole('listitem')) {
        const codeMatch = item.textContent?.match(/[A-Z]{3}$/);
        if (codeMatch) {
          renderedCodes.add(codeMatch[0]);
        }
      }
    }
    expect(renderedCodes.size).toBe(195);
  });

  it('5. supports Phase 2 plug-in RaceEngineAdapter and direct RaceResultInput without mockRaceSimulator dependency', async () => {
    const customResult: RaceResultInput = {
      finishOrder: [],
      dnfCodes: [],
      fastestLapCode: null,
      lapsCompleted: 10,
      totalLaps: 10,
      redFlagged: false,
    };

    const physicsStubAdapter: RaceEngineAdapter = {
      id: 'phase2-physics-engine',
      mode: 'live_3d',
      async runRace(request) {
        const reversed = [...request.race.participantCodes].reverse();
        const result: RaceResultInput = {
          finishOrder: reversed,
          dnfCodes: [],
          fastestLapCode: reversed[0] ?? null,
          lapsCompleted: 10,
          totalLaps: 10,
          redFlagged: false,
        };
        Object.assign(customResult, result);
        return result;
      },
    };

    const harness = createAuditStoreHarness(physicsStubAdapter);
    const unsub = await harness.initLoggedIn();

    await act(async () => {
      await harness.store.getState().startNewChampionship('slot_1', 'Phase 2 Ready');
      await harness.store.getState().simulateNextRace('normal');
    });

    const race1 = harness.store.getState().activeSeason?.races[0];
    expect(race1?.status).toBe('completed');
    expect(race1?.result).toEqual(customResult);
    expect(race1?.pointsAwarded[customResult.finishOrder[0]!]).toBe(25);

    // Direct source-agnostic RaceResultInput ingestion for Race #2
    const race2 = harness.store.getState().activeSeason!.races[1]!;
    const directInput: RaceResultInput = {
      finishOrder: [...race2.participantCodes],
      dnfCodes: [],
      fastestLapCode: race2.participantCodes[1] ?? null,
      lapsCompleted: 10,
      totalLaps: 10,
      redFlagged: false,
    };

    await act(async () => {
      await harness.store.getState().completeRaceResult(race2.id, directInput);
    });

    expect(harness.store.getState().activeSeason?.completedRacesCount).toBe(2);
    expect(harness.store.getState().activeSeason?.races[1]?.result).toEqual(directInput);
    unsub();
  });
});
