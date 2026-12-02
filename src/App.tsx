import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { AuthModal } from './components/AuthModal';
import { CountryVerifierPanel } from './components/CountryVerifierPanel';
import { RegionSummaryGrid } from './components/RegionSummaryGrid';
import { COUNTRIES, getCountryCountsByRegion } from './data/countries';
import { REGIONS } from './data/regions';
import { ChampionshipHubPage } from './pages/ChampionshipHubPage';
import { GroupDrawPage } from './pages/GroupDrawPage';
import { HomePage } from './pages/HomePage';
import { SlotSelectPage } from './pages/SlotSelectPage';
import { useGameStore } from './store/useGameStore';
import type { RegionId } from './types/tournament';

const ALLOWED_QUERY_REGEX = /^[a-zA-Z0-9\s.'-]*$/;

export function App() {
  const [selectedRegion, setSelectedRegion] = useState<'all' | RegionId>('all');
  const [query, setQuery] = useState('');
  const [isRevalidating, setIsRevalidating] = useState(false);
  const timerRef = useRef<number | null>(null);
  const game = useGameStore();

  useEffect(() => {
    const unsubscribe = useGameStore.getState().initAuth();
    return () => {
      unsubscribe();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const countsByRegion = useMemo(() => getCountryCountsByRegion(COUNTRIES), []);

  const queryError = useMemo(() => {
    if (!ALLOWED_QUERY_REGEX.test(query)) {
      return 'Gunakan huruf, angka, spasi, titik, apostrof, atau tanda hubung saja.';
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

  const { navigateTo, closeAuthModal } = game;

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

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] text-zinc-900">
      <AppHeader
        user={game.user}
        authLoading={game.authLoading}
        authBusy={game.authBusy}
        onGoHome={handleGoHome}
        onOpenAuthModal={game.openAuthModal}
        onSignOut={game.signOutUser}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        {game.currentView === 'home' && (
          <HomePage
            totalCountries={COUNTRIES.length}
            regions={REGIONS}
            countsByRegion={countsByRegion}
            isLoggedIn={game.user !== null}
            onStart={game.handleStartClick}
            onOpenCountries={handleOpenCountries}
          />
        )}

        {game.currentView === 'slots' && (
          <SlotSelectPage
            user={game.user}
            slots={game.slots}
            slotsLoading={game.slotsLoading}
            slotsError={game.slotsError}
            busySlotId={game.busySlotId}
            busyAction={game.busyAction}
            activeSlotId={game.activeSlotId}
            notice={game.notice}
            onBackHome={handleGoHome}
            onRefreshSlots={game.refreshSlots}
            onNewChampionship={game.beginNewChampionshipDraw}
            onLoadSlot={game.loadExistingSlot}
            onDeleteSlot={game.deleteUserSlot}
            onClearNotice={game.clearNotice}
          />
        )}

        {game.currentView === 'group_draw' && game.pendingDraw && (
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
        )}

        {game.currentView === 'championship_hub' &&
          game.activeSeason &&
          game.activeSlotId && (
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
              onBackToSlots={handleBackToSlots}
              onClearNotice={game.clearNotice}
            />
          )}

        {game.currentView === 'countries' && (
          <div className="space-y-6">
            <button
              type="button"
              onClick={handleGoHome}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-white px-4 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Kembali ke Beranda</span>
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
        isOpen={game.authModalOpen}
        isFirebaseConfigured={game.isFirebaseConfigured}
        firebaseConfigError={game.firebaseConfigError}
        missingEnvKeys={game.missingEnvKeys}
        user={game.user}
        authBusy={game.authBusy}
        authError={game.authError}
        onClose={game.closeAuthModal}
        onSignInWithGoogle={game.signInWithGoogle}
        onSignOut={game.signOutUser}
        onProceedToSlots={handleProceedToSlots}
        onClearError={game.clearAuthError}
      />

      <footer className="border-t border-zinc-200/80 bg-white py-5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-zinc-500 sm:px-6 lg:px-8">
          <span>Marble Race Championship — Sprint 4</span>
          <span className="tabular-nums">
            {COUNTRIES.length} Negara • {REGIONS.length} Region Kualifikasi
          </span>
        </div>
      </footer>
    </div>
  );
}
