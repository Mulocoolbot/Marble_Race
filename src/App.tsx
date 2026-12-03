import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { getAnthemEngine } from './audio/anthemEngine';
import { getVideoRecorder } from './services/videoRecorder';
import { AppHeader } from './components/AppHeader';
import { AuthModal } from './components/AuthModal';
import { LogoLoadingScreen } from './components/brand/LogoLoadingScreen';
import { LogoWipeTransition } from './components/brand/LogoWipeTransition';
import { ChampionshipOpeningModal } from './components/cinematic/ChampionshipOpeningModal';
import { CountryVerifierPanel } from './components/CountryVerifierPanel';
import { PostRaceResultFlow } from './components/race/PostRaceResultFlow';
import { PreRoundStandingsView } from './components/race/PreRoundStandingsView';
import {
  captureRankMap,
  findStandingForRace,
  resolveStandingQuota,
  type StandingQuotaConfig,
} from './components/race/roundStandingsHelpers';
import { RegionSummaryGrid } from './components/RegionSummaryGrid';
import { COUNTRIES, getCountryCountsByRegion } from './data/countries';
import { REGIONS } from './data/regions';
import type { RaceScenario } from './engine';
import { ChampionshipHubPage } from './pages/ChampionshipHubPage';
import { GroupDrawPage } from './pages/GroupDrawPage';
import { HallOfFamePage } from './pages/HallOfFamePage';
import { HomePage } from './pages/HomePage';
import { SlotSelectPage } from './pages/SlotSelectPage';
import { getTrackForRace } from './racing3d/tracks';
import type { LiveWeatherType } from './racing3d/weatherSystem';
import type { GameView } from './store/types';
import {
  useAuthSlice,
  useCareerSlice,
  useGameStore,
  useSeasonSlice,
  useSlotSlice,
  useUiSlice,
} from './store/useGameStore';
import type { TrackRecordBreakResult } from './types/career';
import { STAGE_LABELS, type SaveSlotId } from './types/saveSlot';
import type { CountryCode, GroupStanding, RaceRecord, RegionId, StageId } from './types/tournament';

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
  hall_of_fame: 'HALL OF FAME — CAREER ARCHIVE',
};

type BroadcastRoundFlowState =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'pre_round';
      readonly race: RaceRecord;
      readonly standing: GroupStanding;
      readonly quota: StandingQuotaConfig;
      readonly preRoundRanks: Readonly<Record<CountryCode, number>>;
      readonly weather: LiveWeatherType;
      readonly scenario: RaceScenario;
    }
  | {
      readonly kind: 'post_race';
      readonly race: RaceRecord;
      readonly updatedStanding: GroupStanding;
      readonly preRoundRanks: Readonly<Record<CountryCode, number>>;
      readonly quota: StandingQuotaConfig;
      readonly previousStage: StageId;
      readonly nextStage: StageId;
      readonly trackRecordBreak?: TrackRecordBreakResult | null;
    };

export function App() {
  const [selectedRegion, setSelectedRegion] = useState<'all' | RegionId>('all');
  const [query, setQuery] = useState('');
  const [isRevalidating, setIsRevalidating] = useState(false);
  const [trackSandboxOpen, setTrackSandboxOpen] = useState(false);
  const [hallOfFameReturnView, setHallOfFameReturnView] = useState<'home' | 'championship_hub'>('home');
  const [pendingOpening, setPendingOpening] = useState<{
    readonly slotId: SaveSlotId;
    readonly seasonName: string;
  } | null>(null);
  const [broadcastFlow, setBroadcastFlow] = useState<BroadcastRoundFlowState>({ kind: 'idle' });
  const anthemEngine = useMemo(() => getAnthemEngine(), []);
  const [anthemState, setAnthemState] = useState(() => anthemEngine.getState());
  const timerRef = useRef<number | null>(null);

  const auth = useAuthSlice();
  const ui = useUiSlice();
  const slot = useSlotSlice();
  const season = useSeasonSlice();
  const career = useCareerSlice();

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
    const unsub = anthemEngine.subscribe(setAnthemState);
    return () => {
      unsub();
    };
  }, [anthemEngine]);

  const isMenuView =
    ui.currentView === 'home' ||
    ui.currentView === 'slots' ||
    ui.currentView === 'group_draw' ||
    ui.currentView === 'championship_hub' ||
    ui.currentView === 'countries' ||
    ui.currentView === 'hall_of_fame';

  const shouldPlayMenuAnthem =
    isMenuView && !trackSandboxOpen && pendingOpening === null;

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleFirstGesture = () => {
      if (useGameStore.getState().currentView === 'live_race') {
        return;
      }
      anthemEngine.unlock();
      if (shouldPlayMenuAnthem && !anthemEngine.getState().playing) {
        anthemEngine.startMenuAnthem(0.9);
      }
    };

    const handlePageHide = () => {
      anthemEngine.stop();
      getVideoRecorder().abortAndReleaseStreams();
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        anthemEngine.fadeOut(0.35);
      } else if (
        shouldPlayMenuAnthem &&
        anthemEngine.getState().unlocked &&
        useGameStore.getState().currentView !== 'live_race'
      ) {
        anthemEngine.fadeIn(0.6);
      }
    };

    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [anthemEngine, shouldPlayMenuAnthem]);

  useEffect(() => {
    if (pendingOpening !== null) {
      return;
    }
    if (ui.currentView === 'live_race' || trackSandboxOpen) {
      anthemEngine.fadeOut(0.45);
      return;
    }
    if (shouldPlayMenuAnthem && anthemState.unlocked) {
      anthemEngine.fadeIn(0.9);
    }
  }, [
    anthemEngine,
    anthemState.unlocked,
    pendingOpening,
    shouldPlayMenuAnthem,
    trackSandboxOpen,
    ui.currentView,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handlePopState = () => {
      if (pendingOpening !== null) {
        anthemEngine.stopOpeningSequence();
        setPendingOpening(null);
        return;
      }
      const storeState = useGameStore.getState();
      if (storeState.currentView === 'live_race') {
        storeState.cancelLiveRace();
        return;
      }
      if (broadcastFlow.kind !== 'idle') {
        setBroadcastFlow({ kind: 'idle' });
        return;
      }
      if (trackSandboxOpen) {
        setTrackSandboxOpen(false);
        return;
      }
      if (storeState.currentView === 'championship_hub') {
        storeState.navigateTo('slots');
      } else if (
        storeState.currentView === 'group_draw' &&
        storeState.pendingDraw
      ) {
        storeState.cancelPendingDraw();
      } else if (storeState.currentView === 'hall_of_fame') {
        const target =
          hallOfFameReturnView === 'championship_hub' &&
          storeState.activeSeason &&
          storeState.activeSlotId
            ? 'championship_hub'
            : 'home';
        storeState.navigateTo(target);
      } else if (
        storeState.currentView === 'slots' ||
        storeState.currentView === 'countries'
      ) {
        storeState.navigateTo('home');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [anthemEngine, broadcastFlow.kind, hallOfFameReturnView, pendingOpening, trackSandboxOpen]);

  const prevHistoryOverlayRef = useRef<string>('home');
  useEffect(() => {
    if (typeof window === 'undefined' || !window.history?.pushState) return;
    const token =
      pendingOpening !== null
        ? 'opening'
        : ui.currentView === 'live_race'
          ? 'live_race'
          : ui.currentView === 'championship_hub' && broadcastFlow.kind !== 'idle'
            ? `broadcast:${broadcastFlow.kind}`
            : trackSandboxOpen
              ? 'sandbox'
              : ui.currentView;
    const prev = prevHistoryOverlayRef.current;
    prevHistoryOverlayRef.current = token;
    if (
      token !== prev &&
      (token === 'live_race' ||
        token === 'opening' ||
        token === 'sandbox' ||
        token.startsWith('broadcast:'))
    ) {
      try {
        window.history.pushState({ mgpView: token }, '');
      } catch {
        // Ignore restricted history API in sandboxed environments
      }
    }
  }, [broadcastFlow.kind, pendingOpening, trackSandboxOpen, ui.currentView]);

  if (
    broadcastFlow.kind !== 'idle' &&
    ui.currentView !== 'championship_hub' &&
    ui.currentView !== 'live_race'
  ) {
    setBroadcastFlow({ kind: 'idle' });
  }

  useEffect(() => {
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      try {
        window.scrollTo(0, 0);
      } catch {
        // Ignore unimplemented window.scrollTo in jsdom test environments.
      }
    }
  }, [broadcastFlow.kind, ui.currentView]);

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

  const { loadUserHallOfFame } = career;
  const handleOpenHallOfFame = useCallback(
    (returnView: 'home' | 'championship_hub') => {
      setHallOfFameReturnView(returnView);
      navigateTo('hall_of_fame');
      if (useGameStore.getState().user) {
        void loadUserHallOfFame();
      }
    },
    [loadUserHallOfFame, navigateTo],
  );

  const handleReturnFromHallOfFame = useCallback(() => {
    const state = useGameStore.getState();
    const target =
      hallOfFameReturnView === 'championship_hub' &&
      state.activeSeason &&
      state.activeSlotId
        ? 'championship_hub'
        : 'home';
    navigateTo(target);
  }, [hallOfFameReturnView, navigateTo]);

  const handleProceedToSlots = useCallback(() => {
    closeAuthModal();
    navigateTo('slots');
  }, [closeAuthModal, navigateTo]);

  const handleToggleAnthemMute = useCallback(() => {
    anthemEngine.toggleMute();
  }, [anthemEngine]);

  const handleChangeAnthemVolume = useCallback(
    (vol: number) => {
      anthemEngine.unlock();
      anthemEngine.setVolume(vol);
    },
    [anthemEngine],
  );

  const handleStartNewChampionshipOpening = useCallback(
    (slotId: SaveSlotId, seasonName: string) => {
      anthemEngine.unlock();
      setPendingOpening({ slotId, seasonName });
    },
    [anthemEngine],
  );

  const handleCompleteOpening = useCallback(() => {
    if (!pendingOpening) return;
    const { slotId, seasonName } = pendingOpening;
    setPendingOpening(null);
    season.beginNewChampionshipDraw(slotId, seasonName);
  }, [pendingOpening, season]);

  const handleBeginBroadcastRound = useCallback(
    async (options?: { readonly weather?: LiveWeatherType; readonly scenario?: RaceScenario }) => {
      const currentSeason = useGameStore.getState().activeSeason;
      if (!currentSeason) return;

      const nextRace = currentSeason.races.find(
        (race) => race.stage === currentSeason.currentStage && race.status === 'scheduled',
      );
      if (!nextRace) return;

      const standing = findStandingForRace(currentSeason, nextRace);
      if (!standing) {
        await season.launchLiveRace(options);
        return;
      }

      const quota = resolveStandingQuota(currentSeason, nextRace);
      const preRoundRanks = captureRankMap(standing);

      setBroadcastFlow({
        kind: 'pre_round',
        race: nextRace,
        standing,
        quota,
        preRoundRanks,
        weather: options?.weather ?? 'clear',
        scenario: options?.scenario ?? 'normal',
      });
    },
    [season],
  );

  const handleProceedFromPreRound = useCallback(async () => {
    if (broadcastFlow.kind !== 'pre_round') return;
    const { race, quota, preRoundRanks, weather, scenario } = broadcastFlow;
    const seasonBeforeRace = useGameStore.getState().activeSeason;
    const standingBeforeRace = seasonBeforeRace
      ? findStandingForRace(seasonBeforeRace, race)
      : null;
    const exactPreRoundRanks = standingBeforeRace
      ? captureRankMap(standingBeforeRace)
      : preRoundRanks;

    anthemEngine.fadeOut(0.3);
    setBroadcastFlow({ kind: 'idle' });
    await season.launchLiveRace({ weather, scenario });

    const latestState = useGameStore.getState();
    const summary = latestState.lastRaceSummary;
    const updatedSeason = latestState.activeSeason;
    if (
      summary &&
      summary.race.id === race.id &&
      updatedSeason &&
      latestState.currentView === 'championship_hub'
    ) {
      const updatedStanding = findStandingForRace(updatedSeason, summary.race);
      if (updatedStanding) {
        setBroadcastFlow({
          kind: 'post_race',
          race: summary.race,
          updatedStanding,
          preRoundRanks: exactPreRoundRanks,
          quota,
          previousStage: summary.previousStage,
          nextStage: summary.nextStage,
          trackRecordBreak: summary.trackRecordBreak ?? null,
        });
      }
    }
  }, [anthemEngine, broadcastFlow, season]);

  const activeStage = season.activeSeason?.currentStage ?? null;
  const globalTransitionKey =
    ui.currentView === 'championship_hub' && broadcastFlow.kind === 'pre_round'
      ? `pre_round:${broadcastFlow.race.id}`
      : ui.currentView === 'championship_hub' && broadcastFlow.kind === 'post_race'
        ? `post_race:${broadcastFlow.race.id}`
        : ui.currentView === 'championship_hub' && season.activeSeason && activeStage
          ? `championship_hub:${season.activeSeason.seasonId}:${activeStage}`
          : ui.currentView;
  const globalTransitionLabel =
    ui.currentView === 'championship_hub' && broadcastFlow.kind === 'pre_round'
      ? 'PRE-ROUND OVERALL STANDINGS'
      : ui.currentView === 'championship_hub' && broadcastFlow.kind === 'post_race'
        ? 'OFFICIAL RACE RESULT'
        : ui.currentView === 'championship_hub' && activeStage
          ? STAGE_LABELS[activeStage].toUpperCase()
          : VIEW_TRANSITION_LABELS[ui.currentView];

  const recordingEventLabel = season.activeSeasonName
    ? `${season.activeSeasonName}_${ui.currentView}`
    : `MarbleGP_${ui.currentView}`;

  return (
    <div className="mgp-carbon-canvas flex min-h-screen flex-col overflow-x-hidden bg-[#0A0C10] text-[#F4F6FA]">
      <LogoWipeTransition
        triggerKey={globalTransitionKey}
        label={globalTransitionLabel}
        scope="global"
      />

      <AppHeader
        user={auth.user}
        authLoading={auth.authLoading}
        authBusy={auth.authBusy}
        anthemMuted={anthemState.muted}
        anthemVolume={anthemState.volume}
        recordingEventLabel={recordingEventLabel}
        onToggleAnthemMute={handleToggleAnthemMute}
        onChangeAnthemVolume={handleChangeAnthemVolume}
        onGoHome={handleGoHome}
        onOpenAuthModal={auth.openAuthModal}
        onSignOut={auth.signOutUser}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-3 py-5 sm:space-y-8 sm:px-6 sm:py-8 lg:px-8">
        {ui.currentView === 'home' && (
          <HomePage
            totalCountries={COUNTRIES.length}
            regions={REGIONS}
            countsByRegion={countsByRegion}
            isLoggedIn={auth.user !== null}
            onStart={ui.handleStartClick}
            onOpenCountries={handleOpenCountries}
            onOpenHallOfFame={() => handleOpenHallOfFame('home')}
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
            onNewChampionship={handleStartNewChampionshipOpening}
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
          season.activeSlotId &&
          (broadcastFlow.kind === 'pre_round' ? (
            <PreRoundStandingsView
              race={broadcastFlow.race}
              standing={broadcastFlow.standing}
              quota={broadcastFlow.quota}
              weather={broadcastFlow.weather}
              racerRoster={season.activeSeason.racerRoster}
              onProceedToRace={() => void handleProceedFromPreRound()}
              onBackToHub={() => setBroadcastFlow({ kind: 'idle' })}
            />
          ) : broadcastFlow.kind === 'post_race' ? (
            <PostRaceResultFlow
              key={broadcastFlow.race.id}
              race={broadcastFlow.race}
              updatedStanding={broadcastFlow.updatedStanding}
              preRoundRanks={broadcastFlow.preRoundRanks}
              quota={broadcastFlow.quota}
              previousStage={broadcastFlow.previousStage}
              nextStage={broadcastFlow.nextStage}
              racerRoster={season.activeSeason.racerRoster}
              trackRecordBreak={broadcastFlow.trackRecordBreak ?? null}
              onFinish={() => setBroadcastFlow({ kind: 'idle' })}
            />
          ) : (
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
              onLaunchLiveRace={handleBeginBroadcastRound}
              onSaveProgress={season.saveActiveSeason}
              onRetryPendingRaceSave={season.retryPendingRaceSave}
              onDiscardPendingRaceSave={season.discardPendingRaceSave}
              onBackToSlots={handleBackToSlots}
              onOpenHallOfFame={() => handleOpenHallOfFame('championship_hub')}
              onClearNotice={ui.clearNotice}
            />
          ))}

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
                existingTrackRecordMs={
                  career.hallOfFame?.trackRecords[
                    getTrackForRace(season.activeLiveRaceRequest.race).id
                  ]?.fastestLapMs ?? null
                }
                isSaving={season.saveSyncStatus === 'saving'}
                onSubmitResult={season.submitLiveRaceResult}
                onCancel={season.cancelLiveRace}
              />
            </Suspense>
          )}

        {ui.currentView === 'hall_of_fame' && (
          <HallOfFamePage
            user={auth.user}
            hallOfFame={career.hallOfFame}
            loading={career.hallOfFameLoading}
            error={career.hallOfFameError}
            returnLabel={
              hallOfFameReturnView === 'championship_hub' &&
              season.activeSeason &&
              season.activeSlotId
                ? 'Back to Championship Hub'
                : 'Back to Home'
            }
            onBack={handleReturnFromHallOfFame}
            onRefresh={career.loadUserHallOfFame}
            onOpenAuthModal={auth.openAuthModal}
            onGoToChampionships={ui.handleStartClick}
          />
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

      <ChampionshipOpeningModal
        isOpen={pendingOpening !== null}
        seasonName={pendingOpening?.seasonName ?? ''}
        anthemEngine={anthemEngine}
        onComplete={handleCompleteOpening}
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
