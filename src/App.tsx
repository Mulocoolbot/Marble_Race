import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { AuthModal } from './components/AuthModal';
import { LogoLoadingScreen } from './components/brand/LogoLoadingScreen';
import { LogoWipeTransition } from './components/brand/LogoWipeTransition';
import { CountryVerifierPanel } from './components/CountryVerifierPanel';
import { RegionSummaryGrid } from './components/RegionSummaryGrid';
import { COUNTRIES, getCountryCountsByRegion } from './data/countries';
import { REGIONS } from './data/regions';
import { ChampionshipHubPage } from './pages/ChampionshipHubPage';
import { GroupDrawPage } from './pages/GroupDrawPage';
import { HomePage } from './pages/HomePage';
import { SlotSelectPage } from './pages/SlotSelectPage';
import type { GameView } from './store/types';
import {
  useAuthSlice,
  useGameStore,
  useSeasonSlice,
  useSlotSlice,
  useUiSlice,
} from './store/useGameStore';
import { STAGE_LABELS } from './types/saveSlot';
import type { RegionId } from './types/tournament';

const TrackPreviewModal = lazy(() => import('./components/TrackPreviewModal'));
const LiveRacePage = lazy(() => import('./pages/LiveRacePage'));

const ALLOWED_QUERY_REGEX = /^[a-zA-Z0-9\s.'-]*$/;

const VIEW_TRANSITION_LABELS: Readonly<Record<GameView, string>> = {
  home: 'MARBLE GP — PADDOCK',
  slots: 'GARAGE SAVE SLOTS',
  group_draw: 'OFFICIAL GRID DRAW',
  championship_hub: 'CHAMPIONSHIP HUB',
  live_race: 'LIVE RACE BROADCAST',
  countries: '195-COUNTRY ROSTER',
};

export function App() {
  const [selectedRegion, setSelectedRegion] = useState<'all' | RegionId>('all');
  const [query, setQuery] = useState('');
  const [isRevalidating, setIsRevalidating] = useState(false);
  const [trackSandboxOpen, setTrackSandboxOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  const auth = useAuthSlice();
  const ui = useUiSlice();
  const slot = useSlotSlice();
  const season = useSeasonSlice();

  useEffect(() => {
    const unsubscribe = useGameStore.getState().initAuth();
    return () => {
      unsubscribe();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      try {
        window.scrollTo(0, 0);
      } catch {
        // Ignore unimplemented window.scrollTo in jsdom test environments.
      }
    }
  }, [ui.currentView]);

  const countsByRegion = useMemo(() => getCountryCountsByRegion(COUNTRIES), []);

  const queryError = useMemo(() => {
    if (!ALLOWED_QUERY_REGEX.test(query)) {
      return 'Use letters, numbers, spaces, periods, apostrophes, or hyphens only.';
    }
    return null;
  }, [query]);

  const visibleCountries = useMemo(() => {
    if (queryError) {
      return [];
    }
    const normalized = query.trim().toLowerCase();
    return COUNTRIES.filter((country) => {
      if (selectedRegion !== 'all' && country.region !== selectedRegion) {
        return false;
      }
      if (!normalized) {
        return true;
      }
      return (
        country.name.toLowerCase().includes(normalized) ||
        country.code.toLowerCase().includes(normalized)
      );
    });
  }, [query, queryError, selectedRegion]);

  const handleRevalidate = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setIsRevalidating(true);
    timerRef.current = window.setTimeout(() => {
      setIsRevalidating(false);
      timerRef.current = null;
    }, 150);
  };

  const { navigateTo } = ui;
  const { closeAuthModal } = auth;

  const handleGoHome = useCallback(() => {
    navigateTo('home');
  }, [navigateTo]);

  const handleBackToSlots = useCallback(() => {
    navigateTo('slots');
  }, [navigateTo]);

  const handleOpenCountries = useCallback(() => {
    navigateTo('countries');
  }, [navigateTo]);

  const handleProceedToSlots = useCallback(() => {
    closeAuthModal();
    navigateTo('slots');
  }, [closeAuthModal, navigateTo]);

  const activeStage = season.activeSeason?.currentStage ?? null;
  const globalTransitionKey =
    ui.currentView === 'championship_hub' && season.activeSeason && activeStage
      ? `championship_hub:${season.activeSeason.seasonId}:${activeStage}`
      : ui.currentView;
  const globalTransitionLabel =
    ui.currentView === 'championship_hub' && activeStage
      ? STAGE_LABELS[activeStage].toUpperCase()
      : VIEW_TRANSITION_LABELS[ui.currentView];

  return (
    <div className="mgp-carbon-canvas flex min-h-screen flex-col bg-[#0A0C10] text-[#F4F6FA]">
      <LogoWipeTransition
        triggerKey={globalTransitionKey}
        label={globalTransitionLabel}
        scope="global"
      />

      <AppHeader
        user={auth.user}
        authLoading={auth.authLoading}
        authBusy={auth.authBusy}
        onGoHome={handleGoHome}
        onOpenAuthModal={auth.openAuthModal}
        onSignOut={auth.signOutUser}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        {ui.currentView === 'home' && (
          <HomePage
            totalCountries={COUNTRIES.length}
            regions={REGIONS}
            countsByRegion={countsByRegion}
            isLoggedIn={auth.user !== null}
            onStart={ui.handleStartClick}
            onOpenCountries={handleOpenCountries}
            onOpenTrackPreview={() => setTrackSandboxOpen(true)}
          />
        )}

        {ui.currentView === 'slots' && (
          <SlotSelectPage
            user={auth.user}
            slots={slot.slots}
            slotsLoading={slot.slotsLoading}
            slotsError={slot.slotsError}
            busySlotId={slot.busySlotId}
            busyAction={slot.busyAction}
            activeSlotId={season.activeSlotId}
            notice={ui.notice}
            onBackHome={handleGoHome}
            onRefreshSlots={slot.refreshSlots}
            onNewChampionship={season.beginNewChampionshipDraw}
            onLoadSlot={slot.loadExistingSlot}
            onDeleteSlot={slot.deleteUserSlot}
            onClearNotice={ui.clearNotice}
          />
        )}

        {ui.currentView === 'group_draw' && season.pendingDraw && (
          <GroupDrawPage
            slotId={season.pendingDraw.slotId}
            seasonName={season.pendingDraw.seasonName}
            drawResult={season.pendingDraw.drawResult}
            isSaving={slot.busySlotId !== null}
            notice={ui.notice}
            onRunDraw={season.runPendingGroupDraw}
            onConfirmAndSave={season.confirmPendingDrawAndSave}
            onCancel={season.cancelPendingDraw}
            onClearNotice={ui.clearNotice}
          />
        )}

        {ui.currentView === 'championship_hub' &&
          season.activeSeason &&
          season.activeSlotId && (
            <ChampionshipHubPage
              user={auth.user}
              slotId={season.activeSlotId}
              seasonName={season.activeSeasonName ?? 'Championship'}
              season={season.activeSeason}
              runningRaceId={season.runningRaceId}
              saveSyncStatus={season.saveSyncStatus}
              saveSyncError={season.saveSyncError}
              lastRaceSummary={season.lastRaceSummary}
              pendingUnsavedRace={season.pendingUnsavedRace}
              notice={ui.notice}
              onSimulateNextRace={season.simulateNextRace}
              onLaunchLiveRace={season.launchLiveRace}
              onSaveProgress={season.saveActiveSeason}
              onRetryPendingRaceSave={season.retryPendingRaceSave}
              onDiscardPendingRaceSave={season.discardPendingRaceSave}
              onBackToSlots={handleBackToSlots}
              onClearNotice={ui.clearNotice}
            />
          )}

        {ui.currentView === 'live_race' &&
          season.activeLiveRaceRequest &&
          season.activeSeason &&
          season.activeSlotId && (
            <Suspense
              fallback={
                <LogoLoadingScreen
                  variant="panel"
                  status="Loading Live 3D Race Arena..."
                  detail="Preparing Three.js renderer, Rapier3D WASM physics & broadcast audio"
                />
              }
            >
              <LiveRacePage
                slotId={season.activeSlotId}
                request={season.activeLiveRaceRequest}
                seasonStandings={season.activeSeason.standings}
                isSaving={season.saveSyncStatus === 'saving'}
                onSubmitResult={season.submitLiveRaceResult}
                onCancel={season.cancelLiveRace}
              />
            </Suspense>
          )}

        {ui.currentView === 'countries' && (
          <div className="space-y-6">
            <button
              type="button"
              onClick={handleGoHome}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#11141B] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#171B24] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <ArrowLeft className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
              <span>Back to Home</span>
            </button>

            <RegionSummaryGrid
              regions={REGIONS}
              countsByRegion={countsByRegion}
              selectedRegion={selectedRegion}
              onSelectRegion={setSelectedRegion}
            />

            <CountryVerifierPanel
              countries={visibleCountries}
              totalCount={COUNTRIES.length}
              query={query}
              onQueryChange={setQuery}
              queryError={queryError}
              onSanitizeQuery={() => setQuery((prev) => prev.replace(/[^a-zA-Z0-9\s.'-]/g, ''))}
              onResetFilters={() => {
                setQuery('');
                setSelectedRegion('all');
              }}
              isRevalidating={isRevalidating}
              onRevalidate={handleRevalidate}
            />
          </div>
        )}
      </main>

      <AuthModal
        isOpen={auth.authModalOpen}
        isFirebaseConfigured={auth.isFirebaseConfigured}
        firebaseConfigError={auth.firebaseConfigError}
        missingEnvKeys={auth.missingEnvKeys}
        user={auth.user}
        authBusy={auth.authBusy}
        authError={auth.authError}
        onClose={auth.closeAuthModal}
        onSignInWithGoogle={auth.signInWithGoogle}
        onSignOut={auth.signOutUser}
        onProceedToSlots={handleProceedToSlots}
        onClearError={auth.clearAuthError}
      />

      {trackSandboxOpen && (
        <Suspense
          fallback={
            <LogoLoadingScreen
              variant="fullscreen"
              status="Loading 3D Track Sandbox..."
              detail="Preparing Three.js & Rapier3D WASM circuit engine"
            />
          }
        >
          <TrackPreviewModal
            isOpen={trackSandboxOpen}
            onClose={() => setTrackSandboxOpen(false)}
          />
        </Suspense>
      )}

      <footer className="border-t border-[#242A36] bg-[#0D1016] py-5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-[#9BA5B7] sm:px-6 lg:px-8">
          <span className="font-semibold text-[#F4F6FA]">
            Marble GP — Official 70-Race World Championship
          </span>
          <span className="tabular-nums">
            {COUNTRIES.length} Countries • {REGIONS.length} Qualification Regions
          </span>
        </div>
      </footer>
    </div>
  );
}
