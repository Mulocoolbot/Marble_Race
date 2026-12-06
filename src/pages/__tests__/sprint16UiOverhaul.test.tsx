import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { COUNTRIES } from '../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../engine/draw';
import { createInitialSeason } from '../../engine/seasonManager';
import type { AuthUser } from '../../services/authService';
import { useGameStore } from '../../store/useGameStore';
import { createEmptyHallOfFame } from '../../types/career';
import { AuthModal } from '../../components/AuthModal';
import { ChampionshipHubPage } from '../ChampionshipHubPage';
import { HallOfFamePage } from '../HallOfFamePage';
import { HomePage } from '../HomePage';
import { MainMenuPage } from '../MainMenuPage';

const TEST_USER: AuthUser = {
  uid: 'secret-uid-99999',
  displayName: 'Raka Driver',
  email: 'private.driver@example.com',
  photoURL: null,
};

describe('Sprint 16 — Fullscreen Game UI Overhaul & Recording-Safe Privacy', () => {
  beforeEach(() => {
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
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('1. HomePage renders ONLY Marble GP logo, START button, and top-right Settings + Profile icon + safe Profile Popover', async () => {
    const onStart = vi.fn();
    const onOpenSettings = vi.fn();
    const onOpenAuth = vi.fn();
    const onSignOut = vi.fn(async () => {});

    const { container } = render(
      <HomePage
        user={TEST_USER}
        authLoading={false}
        authBusy={false}
        onStart={onStart}
        onOpenSettings={onOpenSettings}
        onOpenAuthModal={onOpenAuth}
        onSignOut={onSignOut}
      />,
    );

    expect(screen.getByRole('img', { name: 'Marble GP' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'START' })).toBeInTheDocument();
    expect(screen.getByTestId('menu-settings-button')).toBeInTheDocument();
    const profileBtn = screen.getByRole('button', { name: 'Profile' });
    expect(profileBtn).toBeInTheDocument();

    // Top-right Settings + Profile + center START only
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(screen.queryByText(/Championship Format/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/3D Track Sandbox/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Official Entries by Qualification Region/i)).not.toBeInTheDocument();
    expect(container.querySelector('footer')).toBeNull();

    // Open Profile Popover -> shows displayName, Audio Settings link, Logout, NEVER uid or email
    fireEvent.click(profileBtn);
    const popover = screen.getByRole('dialog', { name: 'Profile Menu' });
    expect(popover).toHaveTextContent('Raka Driver');
    expect(popover.textContent).not.toContain(TEST_USER.uid);
    expect(popover.textContent).not.toContain(TEST_USER.email!);

    fireEvent.click(within(popover).getByRole('button', { name: /Audio Settings/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('menu-settings-button'));
    expect(onOpenSettings).toHaveBeenCalledTimes(2);

    fireEvent.click(profileBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'START' }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('2. MainMenuPage highlights Begin Championship, shows Hall of Fame & Country Directory, top-right Back, and zero 3D Track Sandbox', () => {
    const onBegin = vi.fn();
    const onHof = vi.fn();
    const onCountries = vi.fn();
    const onBack = vi.fn();

    render(
      <MainMenuPage
        onBeginChampionship={onBegin}
        onOpenHallOfFame={onHof}
        onOpenCountries={onCountries}
        onBack={onBack}
      />,
    );

    expect(screen.getByRole('button', { name: /Begin Championship/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hall of Fame/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Country Directory/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByText(/3D Track Sandbox/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Begin Championship/i }));
    expect(onBegin).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Hall of Fame/i }));
    expect(onHof).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Country Directory/i }));
    expect(onCountries).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('3. App navigation flows Home -> START -> Main Menu -> Country Directory / Hall of Fame / Auth Gate without navbar or footer', () => {
    const initSpy = vi.spyOn(useGameStore.getState(), 'initAuth').mockImplementation(() => () => {});

    const { container } = render(<App />);
    expect(container.querySelector('header')).toBeNull();
    expect(container.querySelector('footer')).toBeNull();

    // Click START -> Main Menu
    fireEvent.click(screen.getByRole('button', { name: 'START' }));
    expect(screen.getByRole('heading', { name: 'Main Menu' })).toBeInTheDocument();

    // Country Directory & Back
    fireEvent.click(screen.getByRole('button', { name: /Country Directory/i }));
    expect(screen.getByRole('heading', { name: 'Country Directory' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Main Menu' })).toBeInTheDocument();

    // Hall of Fame & Back
    fireEvent.click(screen.getByRole('button', { name: /Hall of Fame/i }));
    expect(screen.getByRole('heading', { name: /Champions & Track Records/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Main Menu' })).toBeInTheDocument();

    // Begin Championship while logged out opens AuthModal
    fireEvent.click(screen.getByRole('button', { name: /Begin Championship/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    act(() => {
      useGameStore.getState().closeAuthModal();
    });
    initSpy.mockRestore();
  });

  it('4. Recording-safe privacy: AuthModal, ChampionshipHubPage, and HallOfFamePage never expose uid or email', () => {
    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('privacy-audit'), {
      seed: 'privacy-audit',
      drawnAt: '2026-12-03T00:00:00.000Z',
    });
    const season = createInitialSeason(draw, { seasonId: 'season-privacy' });

    const { container: modalContainer } = render(
      <AuthModal
        isOpen={true}
        isFirebaseConfigured={true}
        firebaseConfigError={null}
        missingEnvKeys={[]}
        user={TEST_USER}
        authBusy={false}
        authError={null}
        onClose={vi.fn()}
        onSignInWithGoogle={vi.fn(async () => {})}
        onSignOut={vi.fn(async () => {})}
        onProceedToSlots={vi.fn()}
        onClearError={vi.fn()}
      />,
    );
    expect(modalContainer.textContent).not.toContain(TEST_USER.uid);
    expect(modalContainer.textContent).not.toContain(TEST_USER.email!);
    cleanup();

    const { container: hubContainer } = render(
      <ChampionshipHubPage
        slotId="slot_1"
        seasonName="Season Privacy"
        season={season}
        runningRaceId={null}
        saveSyncStatus="saved"
        saveSyncError={null}
        pendingUnsavedRace={null}
        notice={null}
        onSimulateNextRace={vi.fn(async () => {})}
        onSaveProgress={vi.fn(async () => {})}
        onRetryPendingRaceSave={vi.fn(async () => {})}
        onDiscardPendingRaceSave={vi.fn()}
        onBackToSlots={vi.fn()}
        onClearNotice={vi.fn()}
      />,
    );
    expect(hubContainer.textContent).not.toContain(TEST_USER.uid);
    expect(hubContainer.textContent).not.toContain(TEST_USER.email!);
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    cleanup();

    const { container: hofContainer } = render(
      <HallOfFamePage
        user={TEST_USER}
        hallOfFame={createEmptyHallOfFame()}
        loading={false}
        error={null}
        returnLabel="Back"
        onBack={vi.fn()}
        onRefresh={vi.fn(async () => {})}
        onOpenAuthModal={vi.fn()}
        onGoToChampionships={vi.fn()}
      />,
    );
    expect(hofContainer.textContent).not.toContain(TEST_USER.uid);
    expect(hofContainer.textContent).not.toContain(TEST_USER.email!);
  });
});
