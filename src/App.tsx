import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAnthemEngine } from './audio/anthemEngine';
import { getAudioMasterBus, installGlobalAudioUnlock } from './audio/audioMasterBus';
import { getGlobalCommentatorController } from './audio/commentatorEngine';
import { getVideoRecorder } from './services/videoRecorder';
import { AuthModal } from './components/AuthModal';
import { LogoLoadingScreen } from './components/brand/LogoLoadingScreen';
import { LogoWipeTransition } from './components/brand/LogoWipeTransition';
import { ChampionshipOpeningModal } from './components/cinematic/ChampionshipOpeningModal';
import { MobileOrientationGuard } from './components/MobileOrientationGuard';
import { tryLockLandscapeOrientation } from './components/mobileOrientationHelpers';
import { E2eBroadcastPreview } from './components/race/E2eBroadcastPreview';
import { resolveE2eBroadcastPreviewMode } from './components/race/e2eBroadcastPreviewHelper';
import { LiveSubtitleBar } from './components/race/LiveSubtitleBar';
import { PostRaceResultFlow } from './components/race/PostRaceResultFlow';
import { PreRoundStandingsView } from './components/race/PreRoundStandingsView';
import {
  RacePodiumCeremonyView,
  type PodiumFinishTiming,
} from './components/race/RacePodiumCeremonyView';
import { SettingsModal } from './components/SettingsModal';
import {
  captureRankMap,
  findStandingForRace,
  resolveStandingQuota,
  type StandingQuotaConfig,
} from './components/race/roundStandingsHelpers';
import { COUNTRIES, getCountryCountsByRegion } from './data/countries';
import { REGIONS } from './data/regions';
import type { RaceScenario } from './engine';
import { ChampionshipHubPage } from './pages/ChampionshipHubPage';
import { CountryDirectoryPage } from './pages/CountryDirectoryPage';
import { GroupDrawPage } from './pages/GroupDrawPage';
import { HallOfFamePage } from './pages/HallOfFamePage';
import { HomePage } from './pages/HomePage';
import { MainMenuPage } from './pages/MainMenuPage';
import { SlotSelectPage } from './pages/SlotSelectPage';
import { getTrackForRace } from './racing3d/tracks';
import {
  normalizeLiveWeather,
  pickWeightedRandomWeather,
  type LiveWeatherType,
} from './racing3d/weatherWeights';
import type { GameView } from './store/types';
import {
  useAudioSettingsSlice,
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

const LiveRacePage = lazy(() => import('./pages/LiveRacePage'));

const ALLOWED_QUERY_REGEX = /^[a-zA-Z0-9\s.'-]*$/;

const VIEW_TRANSITION_LABELS: Readonly<Record<GameView, string>> = {
  home: 'MARBLE GP — TITLE',
  main_menu: 'MAIN MENU',
  slots: 'GARAGE SAVE SLOTS',
  group_draw: 'OFFICIAL GRID DRAW',
  championship_hub: 'CHAMPIONSHIP HUB',
  live_race: 'LIVE RACE BROADCAST',
  countries: 'COUNTRY DIRECTORY',
  hall_of_fame: 'HALL OF FAME',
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
      readonly kind: 'race_podium';
      readonly race: RaceRecord;
      readonly updatedStanding: GroupStanding;
      readonly preRoundRanks: Readonly<Record<CountryCode, number>>;
      readonly quota: StandingQuotaConfig;
      readonly previousStage: StageId;
      readonly nextStage: StageId;
      readonly trackRecordBreak?: TrackRecordBreakResult | null;
      readonly finishTimings?: Readonly<Record<CountryCode, PodiumFinishTiming>>;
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
  const [pendingOpening, setPendingOpening] = useState<{
    readonly slotId: SaveSlotId;
    readonly seasonName: string;
  } | null>(null);
  const [broadcastFlow, setBroadcastFlow] = useState<BroadcastRoundFlowState>({ kind: 'idle' });
  const anthemEngine = useMemo(() => getAnthemEngine(), []);
  const globalCommentator = useMemo(() => getGlobalCommentatorController(), []);
  const [anthemState, setAnthemState] = useState(() => anthemEngine.getState());
  const [globalCommentary, setGlobalCommentary] = useState(() => globalCommentator.getState());
  const timerRef = useRef<number | null>(null);
  const podiumTimingsRef = useRef<Readonly<Record<CountryCode, PodiumFinishTiming>> | undefined>(
    undefined,
  );
  const broadcastKindRef = useRef<BroadcastRoundFlowState['kind']>('idle');
  useEffect(() => {
    broadcastKindRef.current = broadcastFlow.kind;
  }, [broadcastFlow.kind]);

  const auth = useAuthSlice();
  const ui = useUiSlice();
  const slot = useSlotSlice();
  const season = useSeasonSlice();
  const career = useCareerSlice();
  const audioSettingsSlice = useAudioSettingsSlice();
  const { audioSettings } = audioSettingsSlice;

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
    const unsubCommentator = globalCommentator.subscribe(setGlobalCommentary);
    return () => {
      unsub();
      unsubCommentator();
    };
  }, [anthemEngine, globalCommentator]);

  const isMenuView =
    ui.currentView === 'home' ||
    ui.currentView === 'main_menu' ||
    ui.currentView === 'slots' ||
    ui.currentView === 'group_draw' ||
    ui.currentView === 'championship_hub' ||
    ui.currentView === 'countries' ||
    ui.currentView === 'hall_of_fame';

  const shouldPlayMenuAnthem =
    isMenuView && pendingOpening === null && broadcastFlow.kind !== 'race_podium';

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    return installGlobalAudioUnlock(() => {
      const storeState = useGameStore.getState();
      if (storeState.currentView === 'live_race' || broadcastKindRef.current === 'race_podium') {
        return;
      }
      anthemEngine.unlock();
      const prefs = storeState.audioSettings;
      if (
        !prefs.masterMuted &&
        prefs.anthemEnabled &&
        !anthemEngine.getState().playing &&
        anthemEngine.getState().mode !== 'opening' &&
        anthemEngine.getState().mode !== 'podium_fanfare'
      ) {
        anthemEngine.startMenuAnthem(0.9);
      }
    });
  }, [anthemEngine]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handlePageHide = () => {
      anthemEngine.stop();
      globalCommentator.abortForUserAction('page_unload');
      getVideoRecorder().abortAndReleaseStreams();
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        anthemEngine.fadeOut(0.35);
      } else {
        const prefs = useGameStore.getState().audioSettings;
        if (
          shouldPlayMenuAnthem &&
          !prefs.masterMuted &&
          prefs.anthemEnabled &&
          (anthemEngine.getState().unlocked || getAudioMasterBus().getState().unlocked) &&
          useGameStore.getState().currentView !== 'live_race'
        ) {
          anthemEngine.fadeIn(0.6);
        }
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [anthemEngine, globalCommentator, shouldPlayMenuAnthem]);

  useEffect(() => {
    const masterBus = getAudioMasterBus();
    masterBus.setMasterMuted(audioSettings.masterMuted);
    masterBus.setMasterGain(audioSettings.masterVolume);
    globalCommentator.setMuted(audioSettings.masterMuted);
    globalCommentator.setTtsEnabled(audioSettings.commentatorEnabled);
    globalCommentator.setLocalAiEnabled(audioSettings.localAiCommentaryEnabled);
  }, [
    audioSettings.commentatorEnabled,
    audioSettings.localAiCommentaryEnabled,
    audioSettings.masterMuted,
    audioSettings.masterVolume,
    globalCommentator,
  ]);

  useEffect(() => {
    const masterBus = getAudioMasterBus();
    const effectiveMuted = audioSettings.masterMuted || !audioSettings.anthemEnabled;
    anthemEngine.setVolume(audioSettings.anthemVolume);
    if (anthemEngine.getState().muted !== effectiveMuted) {
      anthemEngine.setMuted(effectiveMuted);
    }

    if (pendingOpening !== null || broadcastFlow.kind === 'race_podium') {
      return;
    }
    if (ui.currentView === 'live_race') {
      anthemEngine.fadeOut(0.45);
      return;
    }
    const isUnlocked = anthemState.unlocked || masterBus.getState().unlocked;
    if (shouldPlayMenuAnthem && !effectiveMuted && isUnlocked && !anthemState.playing) {
      anthemEngine.fadeIn(0.9);
    }
  }, [
    anthemEngine,
    anthemState.playing,
    anthemState.unlocked,
    audioSettings.anthemEnabled,
    audioSettings.anthemVolume,
    audioSettings.masterMuted,
    broadcastFlow.kind,
    pendingOpening,
    shouldPlayMenuAnthem,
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
        globalCommentator.abortForUserAction('quit_to_menu');
        storeState.cancelLiveRace();
        return;
      }
      if (broadcastFlow.kind !== 'idle') {
        setBroadcastFlow({ kind: 'idle' });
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
        storeState.navigateTo('main_menu');
      } else if (
        storeState.currentView === 'slots' ||
        storeState.currentView === 'countries'
      ) {
        storeState.navigateTo('main_menu');
      } else if (storeState.currentView === 'main_menu') {
        storeState.navigateTo('home');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [anthemEngine, broadcastFlow.kind, globalCommentator, pendingOpening]);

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
            : ui.currentView;
    const prev = prevHistoryOverlayRef.current;
    prevHistoryOverlayRef.current = token;
    if (
      token !== prev &&
      (token === 'live_race' ||
        token === 'opening' ||
        token.startsWith('broadcast:'))
    ) {
      try {
        window.history.pushState({ mgpView: token }, '');
      } catch {
        // Ignore restricted history API in sandboxed environments
      }
    }
  }, [broadcastFlow.kind, pendingOpening, ui.currentView]);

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
    globalCommentator.abortForUserAction('quit_to_menu');
    navigateTo('home');
  }, [globalCommentator, navigateTo]);

  const handleGoMainMenu = useCallback(() => {
    globalCommentator.abortForUserAction('quit_to_menu');
    void tryLockLandscapeOrientation();
    navigateTo('main_menu');
  }, [globalCommentator, navigateTo]);

  const handleBackToSlots = useCallback(() => {
    globalCommentator.abortForUserAction('quit_to_menu');
    navigateTo('slots');
  }, [globalCommentator, navigateTo]);

  const handleOpenCountries = useCallback(() => {
    navigateTo('countries');
  }, [navigateTo]);

  const { loadUserHallOfFame } = career;
  const handleOpenHallOfFame = useCallback(() => {
    navigateTo('hall_of_fame');
    if (useGameStore.getState().user) {
      void loadUserHallOfFame();
    }
  }, [loadUserHallOfFame, navigateTo]);

  const handleProceedToSlots = useCallback(() => {
    closeAuthModal();
    navigateTo('slots');
  }, [closeAuthModal, navigateTo]);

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
        weather:
          options?.weather ??
          (nextRace.weather
            ? normalizeLiveWeather(nextRace.weather)
            : pickWeightedRandomWeather()),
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
    podiumTimingsRef.current = undefined;
    setBroadcastFlow({ kind: 'idle' });
    await season.launchLiveRace({ weather, scenario });

    const latestState = useGameStore.getState();
    const summary = latestState.lastRaceSummary;
    const updatedSeason = latestState.activeSeason;
    const capturedTimings = podiumTimingsRef.current;
    podiumTimingsRef.current = undefined;
    if (
      summary &&
      summary.race.id === race.id &&
      updatedSeason &&
      latestState.currentView === 'championship_hub'
    ) {
      const updatedStanding = findStandingForRace(updatedSeason, summary.race);
      if (updatedStanding) {
        setBroadcastFlow({
          kind: 'race_podium',
          race: summary.race,
          updatedStanding,
          preRoundRanks: exactPreRoundRanks,
          quota,
          previousStage: summary.previousStage,
          nextStage: summary.nextStage,
          trackRecordBreak: summary.trackRecordBreak ?? null,
          finishTimings: capturedTimings,
        });
      }
    }
  }, [anthemEngine, broadcastFlow, season]);

  const activeStage = season.activeSeason?.currentStage ?? null;
  const globalTransitionKey =
    ui.currentView === 'championship_hub' && broadcastFlow.kind === 'pre_round'
      ? `pre_round:${broadcastFlow.race.id}`
      : ui.currentView === 'championship_hub' && broadcastFlow.kind === 'race_podium'
        ? `race_podium:${broadcastFlow.race.id}`
        : ui.currentView === 'championship_hub' && broadcastFlow.kind === 'post_race'
          ? `post_race:${broadcastFlow.race.id}`
          : ui.currentView === 'championship_hub' && season.activeSeason && activeStage
            ? `championship_hub:${season.activeSeason.seasonId}:${activeStage}`
            : ui.currentView;
  const globalTransitionLabel =
    ui.currentView === 'championship_hub' && broadcastFlow.kind === 'pre_round'
      ? 'PRE-ROUND OVERALL STANDINGS'
      : ui.currentView === 'championship_hub' && broadcastFlow.kind === 'race_podium'
        ? 'PODIUM CEREMONY'
        : ui.currentView === 'championship_hub' && broadcastFlow.kind === 'post_race'
          ? 'OFFICIAL RACE RESULT'
          : ui.currentView === 'championship_hub' && activeStage
            ? STAGE_LABELS[activeStage].toUpperCase()
            : VIEW_TRANSITION_LABELS[ui.currentView];

  const isFullscreenScreen =
    ui.currentView === 'home' ||
    ui.currentView === 'main_menu' ||
    ui.currentView === 'live_race';

  const e2ePreviewMode = resolveE2eBroadcastPreviewMode();
  if (e2ePreviewMode) {
    return (
      <div className="mgp-carbon-canvas flex min-h-screen flex-col overflow-x-hidden bg-[#0A0C10] text-[#F4F6FA]">
        <MobileOrientationGuard />
        <E2eBroadcastPreview mode={e2ePreviewMode} />
      </div>
    );
  }

  return (
    <div className="mgp-carbon-canvas flex min-h-screen flex-col overflow-x-hidden bg-[#0A0C10] text-[#F4F6FA]">
      <MobileOrientationGuard />
      <LogoWipeTransition
        triggerKey={globalTransitionKey}
        label={globalTransitionLabel}
        scope="global"
      />

      <main
        className={
          isFullscreenScreen
            ? 'w-full flex-1'
            : 'mx-auto w-full max-w-7xl flex-1 space-y-6 px-3 py-5 sm:space-y-8 sm:px-6 sm:py-8 lg:px-8'
        }
      >
        {ui.currentView === 'home' && (
          <HomePage
            user={auth.user}
            authLoading={auth.authLoading}
            authBusy={auth.authBusy}
            onStart={handleGoMainMenu}
            onOpenSettings={audioSettingsSlice.openSettingsModal}
            onOpenAuthModal={auth.openAuthModal}
            onSignOut={auth.signOutUser}
          />
        )}

        {ui.currentView === 'main_menu' && (
          <MainMenuPage
            onBeginChampionship={ui.handleStartClick}
            onOpenHallOfFame={handleOpenHallOfFame}
            onOpenCountries={handleOpenCountries}
            onOpenSettings={audioSettingsSlice.openSettingsModal}
            onBack={handleGoHome}
          />
        )}

        {ui.currentView === 'slots' && (
          <SlotSelectPage
            slots={slot.slots}
            slotsLoading={slot.slotsLoading}
            slotsError={slot.slotsError}
            busySlotId={slot.busySlotId}
            busyAction={slot.busyAction}
            activeSlotId={season.activeSlotId}
            notice={ui.notice}
            onBackHome={handleGoMainMenu}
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
          ) : broadcastFlow.kind === 'race_podium' ? (
            <RacePodiumCeremonyView
              key={`podium-${broadcastFlow.race.id}`}
              race={broadcastFlow.race}
              racerRoster={season.activeSeason.racerRoster}
              finishTimings={broadcastFlow.finishTimings}
              onContinue={() =>
                setBroadcastFlow((prev) =>
                  prev.kind === 'race_podium'
                    ? {
                        kind: 'post_race',
                        race: prev.race,
                        updatedStanding: prev.updatedStanding,
                        preRoundRanks: prev.preRoundRanks,
                        quota: prev.quota,
                        previousStage: prev.previousStage,
                        nextStage: prev.nextStage,
                        trackRecordBreak: prev.trackRecordBreak ?? null,
                      }
                    : prev,
                )
              }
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
              slotId={season.activeSlotId}
              seasonName={season.activeSeasonName ?? 'Championship'}
              season={season.activeSeason}
              runningRaceId={season.runningRaceId}
              saveSyncStatus={season.saveSyncStatus}
              saveSyncError={season.saveSyncError}
              pendingUnsavedRace={season.pendingUnsavedRace}
              notice={ui.notice}
              onSimulateNextRace={season.simulateNextRace}
              onLaunchLiveRace={handleBeginBroadcastRound}
              onSaveProgress={season.saveActiveSeason}
              onRetryPendingRaceSave={season.retryPendingRaceSave}
              onDiscardPendingRaceSave={season.discardPendingRaceSave}
              onBackToSlots={handleBackToSlots}
              onOpenSettings={audioSettingsSlice.openSettingsModal}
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
                onOpenSettings={audioSettingsSlice.openSettingsModal}
                onCaptureFinishTimings={(timings) => {
                  podiumTimingsRef.current = timings;
                }}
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
            returnLabel="Back"
            onBack={handleGoMainMenu}
            onRefresh={career.loadUserHallOfFame}
            onOpenAuthModal={auth.openAuthModal}
            onGoToChampionships={ui.handleStartClick}
          />
        )}

        {ui.currentView === 'countries' && (
          <CountryDirectoryPage
            regions={REGIONS}
            countsByRegion={countsByRegion}
            selectedRegion={selectedRegion}
            onSelectRegion={setSelectedRegion}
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
            onBack={handleGoMainMenu}
          />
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

      <SettingsModal
        isOpen={audioSettingsSlice.settingsModalOpen}
        settings={audioSettings}
        onClose={audioSettingsSlice.closeSettingsModal}
        onUpdate={audioSettingsSlice.updateAudioSettings}
        onToggleMasterMute={audioSettingsSlice.toggleMasterMute}
        onToggleCommentator={audioSettingsSlice.toggleCommentatorEnabled}
        onToggleLocalAi={audioSettingsSlice.toggleLocalAiCommentary}
        onToggleAnthem={audioSettingsSlice.toggleAnthemEnabled}
        onResetDefaults={audioSettingsSlice.resetAudioSettings}
      />

      <ChampionshipOpeningModal
        isOpen={pendingOpening !== null}
        seasonName={pendingOpening?.seasonName ?? ''}
        anthemEngine={anthemEngine}
        onComplete={handleCompleteOpening}
      />

      {ui.currentView !== 'live_race' && globalCommentary.currentLine !== null && (
        <div
          data-testid="global-commentator-subtitle"
          className="pointer-events-none fixed inset-x-3 bottom-3 z-40 mx-auto max-w-xl"
        >
          <LiveSubtitleBar
            commentary={globalCommentary}
            activePov={globalCommentary.currentLine.pov}
            muted={audioSettings.masterMuted}
          />
        </div>
      )}
    </div>
  );
}
