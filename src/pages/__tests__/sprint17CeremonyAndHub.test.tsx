import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { resetAudioMasterBusForTest } from '../../audio/audioMasterBus';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { createInitialSeason } from '../../engine/seasonManager';
import { useGameStore } from '../../store/useGameStore';
import { ChampionshipHubPage } from '../ChampionshipHubPage';
import { GroupDrawPage } from '../GroupDrawPage';

function installMockAudioContext() {
  let oscStartedCount = 0;

  class MockAudioNode {
    connect() {
      return this;
    }
    disconnect() {}
  }

  class MockGainNode extends MockAudioNode {
    gain = {
      value: 1,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    };
  }

  class MockOscillatorNode extends MockAudioNode {
    type: OscillatorType = 'sine';
    frequency = {
      value: 440,
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    };
    onended: (() => void) | null = null;
    start = vi.fn(() => {
      oscStartedCount += 1;
    });
    stop = vi.fn(() => {
      this.onended?.();
    });
  }

  class MockCompressorNode extends MockAudioNode {
    threshold = { value: -10 };
    knee = { value: 16 };
    ratio = { value: 4 };
    attack = { value: 0.004 };
    release = { value: 0.16 };
  }

  class MockAudioContext {
    state: AudioContextState = 'running';
    currentTime = 0;
    sampleRate = 44100;
    destination = new MockAudioNode();
    createGain = () => new MockGainNode();
    createOscillator = () => new MockOscillatorNode();
    createDynamicsCompressor = () => new MockCompressorNode();
    resume = vi.fn(async () => {
      this.state = 'running';
    });
    close = vi.fn(async () => {
      this.state = 'closed';
    });
  }

  vi.stubGlobal('AudioContext', MockAudioContext);
  return {
    getOscStartedCount: () => oscStartedCount,
  };
}

describe('Sprint 17 — Dramatic Group Draw Ceremony & Simplified MotoGP Hub', () => {
  afterEach(() => {
    vi.useRealTimers();
    resetAudioMasterBusForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useGameStore.setState({
      user: null,
      authLoading: false,
      authBusy: false,
      authError: null,
      authModalOpen: false,
      pendingStartAfterAuth: false,
      currentView: 'home',
      notice: null,
      activeSlotId: null,
      activeSeasonName: null,
      activeSeason: null,
      pendingDraw: null,
      runningRaceId: null,
      activeLiveRaceRequest: null,
      lastRaceSummary: null,
      pendingUnsavedRace: null,
    });
    cleanup();
  });

  it('1. renders clean GroupDrawPage ceremony stage and executes staggered pot reveal with red/gold highlights & Web Audio chimes', () => {
    vi.useFakeTimers();
    const audioStats = installMockAudioContext();

    const firstDraw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('ceremony-1'), {
      seed: 'ceremony-1',
      drawnAt: '2026-12-03T00:00:00.000Z',
    });
    const secondDraw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('ceremony-2'), {
      seed: 'ceremony-2',
      drawnAt: '2026-12-03T00:01:00.000Z',
    });

    const onRunDraw = vi.fn();
    const onConfirm = vi.fn(async () => {});
    const onCancel = vi.fn();
    const onClearNotice = vi.fn();

    const { container, rerender } = render(
      <GroupDrawPage
        slotId="slot_1"
        seasonName="Sprint 17 GP"
        drawResult={null}
        isSaving={false}
        notice={null}
        onRunDraw={onRunDraw}
        onConfirmAndSave={onConfirm}
        onCancel={onCancel}
        onClearNotice={onClearNotice}
      />,
    );

    expect(screen.getByRole('button', { name: 'Run Draw' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByText(/Active region:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Qualification Quota:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Draw 195 Countries into 11 Regional Groups/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run Draw' }));
    expect(onRunDraw).toHaveBeenCalledTimes(1);

    // Transition from null -> drawn grid triggers dramatic ceremony cascade + audio
    rerender(
      <GroupDrawPage
        slotId="slot_1"
        seasonName="Sprint 17 GP"
        drawResult={firstDraw}
        isSaving={false}
        notice={null}
        onRunDraw={onRunDraw}
        onConfirmAndSave={onConfirm}
        onCancel={onCancel}
        onClearNotice={onClearNotice}
      />,
    );

    expect(screen.getByTestId('draw-ceremony-spotlight')).toHaveTextContent('LIVE DRAW');
    expect(container.querySelectorAll('[data-reveal-state="active"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-reveal-state="pending"]')).toHaveLength(51);
    expect(audioStats.getOscStartedCount()).toBeGreaterThanOrEqual(3);

    // Advance 5 pot steps -> 6 pots * 3 Africa groups = 18 revealed slots
    act(() => {
      vi.advanceTimersByTime(75 * 5);
    });
    expect(container.querySelectorAll('[data-reveal-state="active"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-reveal-state="revealed"]')).toHaveLength(15);
    expect(container.querySelectorAll('[data-reveal-state="pending"]')).toHaveLength(36);

    // Complete remaining pots cleanly
    act(() => {
      vi.advanceTimersByTime(75 * 14);
    });
    expect(screen.queryByTestId('draw-ceremony-spotlight')).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-reveal-state="pending"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-reveal-state="revealed"]')).toHaveLength(54);

    // Re-Draw starts ceremony again, and Skip Reveal unlocks all immediately
    rerender(
      <GroupDrawPage
        slotId="slot_1"
        seasonName="Sprint 17 GP"
        drawResult={secondDraw}
        isSaving={false}
        notice={null}
        onRunDraw={onRunDraw}
        onConfirmAndSave={onConfirm}
        onCancel={onCancel}
        onClearNotice={onClearNotice}
      />,
    );
    expect(screen.getByTestId('draw-ceremony-spotlight')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Skip Reveal/i }));
    expect(screen.queryByTestId('draw-ceremony-spotlight')).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-reveal-state="pending"]')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm & Enter Championship' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('2. renders clean MotoGP ChampionshipHubPage with Regional/Group nav, standings, START RACE CTA, REC Event & Back', () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('hub-s17'), {
      seed: 'hub-s17',
      drawnAt: '2026-12-03T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-s17-hub' });
    const onLaunchLiveRace = vi.fn(async () => {});
    const onBackToSlots = vi.fn();

    render(
      <ChampionshipHubPage
        slotId="slot_1"
        seasonName="Marble GP 2026"
        season={season}
        runningRaceId={null}
        saveSyncStatus="saved"
        saveSyncError={null}
        pendingUnsavedRace={null}
        notice={null}
        onLaunchLiveRace={onLaunchLiveRace}
        onRetryPendingRaceSave={vi.fn(async () => {})}
        onDiscardPendingRaceSave={vi.fn()}
        onBackToSlots={onBackToSlots}
        onClearNotice={vi.fn()}
      />,
    );

    // Focused MotoGP Next Race Hero + START RACE
    const startButton = screen.getByRole('button', { name: /START RACE/i });
    expect(startButton).toBeInTheDocument();
    expect(screen.getByTestId('rec-full-event-button')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();

    // Removed legacy clutter & manual test controls
    expect(screen.queryByLabelText('Race Test Scenario')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Weather')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Simulate Next Race/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Last Race Summary')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save to Cloud/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hall of Fame/i })).not.toBeInTheDocument();

    // Active group highlighted & group filter switches smoothly
    expect(screen.getAllByRole('article', { name: /Group .* Standings/i })).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Group B' }));
    expect(screen.getAllByRole('article', { name: /Group .* Standings/i })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'All Groups' }));
    expect(screen.getAllByRole('article', { name: /Group .* Standings/i })).toHaveLength(3);

    fireEvent.click(startButton);
    expect(onLaunchLiveRace).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBackToSlots).toHaveBeenCalledTimes(1);
  });

  it('3. clears all GroupDrawPage interval timers on rapid Re-Draw and unmount with zero duplicate entries', () => {
    vi.useFakeTimers();
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    const audioStats = installMockAudioContext();

    const drawSeeds = ['rapid-1', 'rapid-2', 'rapid-3', 'rapid-4', 'rapid-unmount'].map((seed) =>
      generateRegionalGroupDraw(COUNTRIES, createSeededRng(seed), {
        seed,
        drawnAt: '2026-12-03T00:00:00.000Z',
      }),
    );

    const onRunDraw = vi.fn();
    const { container, rerender, unmount } = render(
      <GroupDrawPage
        slotId="slot_2"
        seasonName="Timer Audit GP"
        drawResult={null}
        isSaving={false}
        notice={null}
        onRunDraw={onRunDraw}
        onConfirmAndSave={vi.fn(async () => {})}
        onCancel={vi.fn()}
        onClearNotice={vi.fn()}
      />,
    );

    // 3 rapid Re-Draws mid-animation
    for (let i = 0; i < 4; i += 1) {
      if (i > 0) {
        fireEvent.click(screen.getByRole('button', { name: 'Re-Draw' }));
      }
      rerender(
        <GroupDrawPage
          slotId="slot_2"
          seasonName="Timer Audit GP"
          drawResult={drawSeeds[i]!}
          isSaving={false}
          notice={null}
          onRunDraw={onRunDraw}
          onConfirmAndSave={vi.fn(async () => {})}
          onCancel={vi.fn()}
          onClearNotice={vi.fn()}
        />,
      );
      act(() => {
        vi.advanceTimersByTime(75 * 2);
      });
    }

    // Complete Africa reveal for draw #4 and verify zero duplicate codes across all 3 Africa groups
    act(() => {
      vi.advanceTimersByTime(75 * 20);
    });
    expect(container.querySelectorAll('[data-reveal-state="pending"]')).toHaveLength(0);
    const groupCards = screen.getAllByRole('article', { name: /Africa Group /i });
    expect(groupCards).toHaveLength(3);
    const seenAfricaCodes = new Set<string>();
    for (const card of groupCards) {
      const items = card.querySelectorAll('li[data-reveal-state="revealed"]');
      expect(items).toHaveLength(18);
      items.forEach((item) => {
        const codeMatch = item.textContent?.match(/[A-Z]{3}$/);
        expect(codeMatch).not.toBeNull();
        if (codeMatch) {
          seenAfricaCodes.add(codeMatch[0]);
        }
      });
    }
    expect(seenAfricaCodes.size).toBe(54);

    // Switch to Europe mid-animation, then start a fresh draw and unmount cleanly mid-stream
    fireEvent.click(screen.getByRole('tab', { name: /^Europe/i }));
    act(() => {
      vi.advanceTimersByTime(75 * 3);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Re-Draw' }));
    rerender(
      <GroupDrawPage
        slotId="slot_2"
        seasonName="Timer Audit GP"
        drawResult={drawSeeds[4]!}
        isSaving={false}
        notice={null}
        onRunDraw={onRunDraw}
        onConfirmAndSave={vi.fn(async () => {})}
        onCancel={vi.fn()}
        onClearNotice={vi.fn()}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(75 * 2);
    });

    unmount();
    const oscAtUnmount = audioStats.getOscStartedCount();
    expect(setIntervalSpy.mock.calls.length).toBeGreaterThan(0);
    expect(clearIntervalSpy.mock.calls.length).toBeGreaterThanOrEqual(
      setIntervalSpy.mock.calls.length,
    );

    // Advancing fake timers after unmount triggers zero lingering timer callbacks
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(audioStats.getOscStartedCount()).toBe(oscAtUnmount);
  });

  it('4. App START RACE flows straight into broadcast flow (Pre-Round -> Track Opening -> Race) without manual weather/scenario forms', async () => {
    vi.spyOn(useGameStore.getState(), 'initAuth').mockImplementation(() => () => {});
    const launchSpy = vi
      .spyOn(useGameStore.getState(), 'launchLiveRace')
      .mockResolvedValue(undefined);

    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('app-flow-s17'), {
      seed: 'app-flow-s17',
      drawnAt: '2026-12-03T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-app-flow-s17' });

    act(() => {
      useGameStore.setState({
        user: {
          uid: 'audit-user',
          displayName: 'Audit Driver',
          email: 'audit@example.com',
          photoURL: null,
        },
        authLoading: false,
        currentView: 'championship_hub',
        activeSlotId: 'slot_1',
        activeSeasonName: 'Audit GP 2026',
        activeSeason: season,
        runningRaceId: null,
        saveSyncStatus: 'saved',
        saveSyncError: null,
        pendingUnsavedRace: null,
      });
    });

    const { container } = render(<App />);
    expect(container.querySelectorAll('select')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /START RACE/i }));
    const preRoundView = screen.getByTestId('pre-round-standings-view');
    expect(preRoundView).toBeInTheDocument();
    expect(container.querySelectorAll('select')).toHaveLength(0);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Enter 3D Track Opening/i }));
    });

    expect(launchSpy).toHaveBeenCalledTimes(1);
    expect(launchSpy).toHaveBeenCalledWith({
      weather: expect.stringMatching(/^(clear|windy|rain|storm)$/),
      scenario: 'normal',
    });
  });
});
