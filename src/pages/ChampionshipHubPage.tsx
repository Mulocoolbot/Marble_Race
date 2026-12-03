import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  Save,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { NextRacePanel } from '../components/NextRacePanel';
import {
  CHAMPIONSHIP_STAGES,
  isStageUnlocked,
} from '../components/stageDefinitions';
import { StageNavigationTabs } from '../components/StageNavigationTabs';
import { StandingsTable } from '../components/StandingsTable';
import { WorldChampionPodium } from '../components/WorldChampionPodium';
import { COUNTRY_BY_CODE } from '../data/countries';
import { REGION_BY_ID, REGIONS } from '../data/regions';
import {
  compareFastestLapCandidates,
  type RaceScenario,
  type RegionalFastestLapCandidate,
} from '../engine';
import type { LiveWeatherType } from '../racing3d/weatherSystem';
import type { AuthUser } from '../services/authService';
import type {
  GameNotice,
  LastRaceSummary,
  PendingUnsavedRace,
  SaveSyncStatus,
} from '../store/useGameStore';
import { SLOT_ID_TO_NUMBER, STAGE_LABELS, type SaveSlotId } from '../types/saveSlot';
import type {
  ActiveStageId,
  CountryCode,
  GroupStanding,
  RegionId,
  SeasonState,
} from '../types/tournament';

export interface ChampionshipHubPageProps {
  readonly user: AuthUser | null;
  readonly slotId: SaveSlotId;
  readonly seasonName: string;
  readonly season: SeasonState;
  readonly runningRaceId: string | null;
  readonly saveSyncStatus: SaveSyncStatus;
  readonly saveSyncError: string | null;
  readonly lastRaceSummary: LastRaceSummary | null;
  readonly pendingUnsavedRace: PendingUnsavedRace | null;
  readonly notice: GameNotice | null;
  readonly onSimulateNextRace: (scenario: RaceScenario) => Promise<void>;
  readonly onLaunchLiveRace?: (options?: {
    readonly weather?: LiveWeatherType;
    readonly scenario?: RaceScenario;
  }) => Promise<void>;
  readonly onSaveProgress: () => Promise<void>;
  readonly onRetryPendingRaceSave: () => Promise<void>;
  readonly onDiscardPendingRaceSave: () => void;
  readonly onBackToSlots: () => void;
  readonly onOpenHallOfFame?: () => void;
  readonly onClearNotice: () => void;
}

interface FastestLapHighlightInfo {
  readonly winnerCode: CountryCode | null;
  readonly bonusRecipientCode: CountryCode | null;
  readonly bonusGroupId: string | null;
  readonly isOverflow: boolean;
}

function resolveFastestLapHighlight(
  season: SeasonState,
  regionId: RegionId,
  regionStandings: readonly GroupStanding[],
): FastestLapHighlightInfo {
  const regionConfig = REGION_BY_ID[regionId];
  if (!regionConfig.hasFastestLapBonus) {
    return { winnerCode: null, bonusRecipientCode: null, bonusGroupId: null, isOverflow: false };
  }

  const resolved = season.qualifications.regionalGroups[regionId];
  if (resolved) {
    const bonusGroup =
      regionStandings.find((group) =>
        group.participantCodes.includes(resolved.fastestLapBonusCode ?? ''),
      ) ?? null;
    return {
      winnerCode: resolved.fastestLapWinnerCode,
      bonusRecipientCode: resolved.fastestLapBonusCode,
      bonusGroupId: bonusGroup?.groupId ?? null,
      isOverflow: resolved.fastestLapOverflow,
    };
  }

  const hasAnyCompleted = regionStandings.some((group) => group.completedRaces > 0);
  if (!hasAnyCompleted) {
    return { winnerCode: null, bonusRecipientCode: null, bonusGroupId: null, isOverflow: false };
  }

  const candidates: RegionalFastestLapCandidate[] = [];
  regionStandings.forEach((standing, idx) => {
    const qualifiersCount = regionConfig.qualifiersPerGroup[idx] ?? 7;
    for (const row of standing.rows) {
      candidates.push({ row, groupId: standing.groupId, qualifiersCount });
    }
  });

  candidates.sort(compareFastestLapCandidates);
  const topCandidate = candidates[0];
  if (!topCandidate || topCandidate.row.fastestLaps === 0) {
    return { winnerCode: null, bonusRecipientCode: null, bonusGroupId: null, isOverflow: false };
  }

  if (topCandidate.row.rank <= topCandidate.qualifiersCount) {
    const sourceStanding = regionStandings.find(
      (standing) => standing.groupId === topCandidate.groupId,
    );
    const overflowRow = sourceStanding?.rows[topCandidate.qualifiersCount];
    return {
      winnerCode: topCandidate.row.countryCode,
      bonusRecipientCode: overflowRow?.countryCode ?? null,
      bonusGroupId: topCandidate.groupId,
      isOverflow: Boolean(overflowRow),
    };
  }

  return {
    winnerCode: topCandidate.row.countryCode,
    bonusRecipientCode: topCandidate.row.countryCode,
    bonusGroupId: topCandidate.groupId,
    isOverflow: false,
  };
}

function resolveInitialStage(season: SeasonState): ActiveStageId {
  return season.currentStage === 'completed' ? 'world_championship' : season.currentStage;
}

export function ChampionshipHubPage({
  user,
  slotId,
  seasonName,
  season,
  runningRaceId,
  saveSyncStatus,
  saveSyncError,
  lastRaceSummary,
  pendingUnsavedRace,
  notice,
  onSimulateNextRace,
  onLaunchLiveRace,
  onSaveProgress,
  onRetryPendingRaceSave,
  onDiscardPendingRaceSave,
  onBackToSlots,
  onOpenHallOfFame,
  onClearNotice,
}: ChampionshipHubPageProps) {
  const slotNumber = SLOT_ID_TO_NUMBER[slotId];
  const nextRace = useMemo(
    () =>
      season.races.find(
        (race) => race.stage === season.currentStage && race.status === 'scheduled',
      ) ?? null,
    [season.currentStage, season.races],
  );

  const [selectedStage, setSelectedStage] = useState<ActiveStageId>(() =>
    resolveInitialStage(season),
  );
  const [selectedRegion, setSelectedRegion] = useState<RegionId>(
    () => nextRace?.regionId ?? 'africa',
  );
  const [trackedStageKey, setTrackedStageKey] = useState(
    `${season.seasonId}:${season.currentStage}`,
  );
  const [trackedRaceId, setTrackedRaceId] = useState(nextRace?.id ?? null);

  const currentStageKey = `${season.seasonId}:${season.currentStage}`;
  if (trackedStageKey !== currentStageKey) {
    setTrackedStageKey(currentStageKey);
    setSelectedStage(resolveInitialStage(season));
  }

  const currentRaceId = nextRace?.id ?? null;
  if (trackedRaceId !== currentRaceId) {
    setTrackedRaceId(currentRaceId);
    if (nextRace?.regionId) {
      setSelectedRegion(nextRace.regionId);
    }
  }

  const progressPct = Math.round((season.completedRacesCount / season.totalPlannedRaces) * 100);
  const stageUnlocked = isStageUnlocked(season, selectedStage);
  const activeStageDef =
    CHAMPIONSHIP_STAGES.find((stage) => stage.id === selectedStage) ?? CHAMPIONSHIP_STAGES[0];
  const isBusy = runningRaceId !== null || saveSyncStatus === 'saving';

  const groupStageStandingsForRegion = useMemo(
    () => season.standings.groupStage.filter((standing) => standing.regionId === selectedRegion),
    [season.standings.groupStage, selectedRegion],
  );

  const regionalFinalStandingForRegion = useMemo(
    () =>
      season.standings.regionalFinals.find((standing) => standing.regionId === selectedRegion) ??
      null,
    [season.standings.regionalFinals, selectedRegion],
  );

  const fastestLapInfo = useMemo(
    () => resolveFastestLapHighlight(season, selectedRegion, groupStageStandingsForRegion),
    [groupStageStandingsForRegion, season, selectedRegion],
  );

  const activeRegionConfig = REGION_BY_ID[selectedRegion];

  return (
    <section aria-label="Championship Hub" className="space-y-6">
      <header className="relative overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-4 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-1 text-xs font-bold text-white">
                <span>Slot {slotNumber} Active</span>
              </span>
              <span className="rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-semibold text-[#F4F6FA]">
                {STAGE_LABELS[season.currentStage]}
              </span>
              {saveSyncStatus === 'saved' && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Saved to Slot {slotNumber}</span>
                </span>
              )}
              {saveSyncStatus === 'error' && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#E10600]/60 bg-[#E10600]/15 px-2.5 py-1 text-xs font-semibold text-[#FF7B76]">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Not Synced</span>
                </span>
              )}
              {pendingUnsavedRace && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onRetryPendingRaceSave()}
                  className="inline-flex min-h-[28px] items-center rounded-lg bg-[#E10600] px-2.5 py-1 text-xs font-bold text-white hover:bg-[#FF1E17] disabled:opacity-50"
                >
                  Retry Save
                </button>
              )}
            </div>

            <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
              {seasonName}
            </h2>

            <p className="text-xs text-[#9BA5B7]">
              Account:{' '}
              <span className="font-semibold text-[#F4F6FA]">
                {user?.displayName ?? user?.email ?? 'Google Account'}
              </span>{' '}
              • Season Progress:{' '}
              <span className="tabular-nums font-bold text-[#F4F6FA]">
                {season.completedRacesCount} / {season.totalPlannedRaces} Races
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onSaveProgress()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <Save className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
              <span>{saveSyncStatus === 'saving' ? 'Saving...' : 'Save to Cloud'}</span>
            </button>

            {onOpenHallOfFame && (
              <button
                type="button"
                disabled={isBusy}
                onClick={onOpenHallOfFame}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                <Trophy className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
                <span>Hall of Fame</span>
              </button>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={onBackToSlots}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <ArrowLeft className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
              <span>Back to Save Slots</span>
            </button>
          </div>
        </div>

        <div className="mt-4">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#1C212C]">
            <div
              className="h-full rounded-full bg-[#E10600] transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </header>

      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            notice.kind === 'error'
              ? 'border-[#E10600]/60 bg-[#E10600]/10 text-[#FFD4D2]'
              : 'border-[#242A36] bg-[#11141B] text-[#F4F6FA]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {notice.kind === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#E10600]" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={onClearNotice}
            aria-label="Dismiss notification"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#9BA5B7] hover:bg-[#171B24] hover:text-[#F4F6FA]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {season.status === 'completed' &&
      season.champion &&
      season.standings.worldChampionship ? (
        <WorldChampionPodium
          worldChampionshipStanding={season.standings.worldChampionship}
          championCode={season.champion}
          racerRoster={season.racerRoster}
        />
      ) : (
        <NextRacePanel
          nextRace={nextRace}
          slotNumber={slotNumber}
          isRunning={runningRaceId !== null}
          saveSyncStatus={saveSyncStatus}
          saveSyncError={saveSyncError}
          lastRaceSummary={lastRaceSummary}
          pendingUnsavedRace={pendingUnsavedRace}
          onSimulateRace={onSimulateNextRace}
          onLaunchLiveRace={onLaunchLiveRace}
          onRetrySave={pendingUnsavedRace ? onRetryPendingRaceSave : onSaveProgress}
          onDiscardPendingRace={onDiscardPendingRaceSave}
        />
      )}

      <div className="space-y-4">
        <StageNavigationTabs
          season={season}
          selectedStage={selectedStage}
          onSelectStage={setSelectedStage}
        />

        {!stageUnlocked ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#343D4E] bg-[#11141B] p-8 text-center"
          >
            <Lock className="h-7 w-7 text-[#6E788B]" aria-hidden="true" />
            <h3 className="mt-3 text-base font-bold text-[#F4F6FA]">
              {activeStageDef.label} Locked
            </h3>
            <p className="mt-1 max-w-md text-sm text-[#9BA5B7]">
              {activeStageDef.unlockRequirement}
            </p>
          </div>
        ) : (
          <>
            {(selectedStage === 'group_stage' || selectedStage === 'regional_finals') && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#242A36] bg-[#11141B] p-4">
                <div className="flex flex-wrap gap-2" role="tablist" aria-label="Region Filter">
                  {REGIONS.map((region) => {
                    const active = region.id === selectedRegion;
                    return (
                      <button
                        key={region.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSelectedRegion(region.id)}
                        className={`inline-flex min-h-[44px] items-center rounded-xl border px-4 text-sm font-semibold transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                          active
                            ? 'border-[#E10600] bg-[#E10600] text-white'
                            : 'border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
                        }`}
                      >
                        {region.displayName}
                      </button>
                    );
                  })}
                </div>

                {selectedStage === 'group_stage' &&
                  activeRegionConfig.hasFastestLapBonus &&
                  fastestLapInfo.bonusRecipientCode && (
                    <div className="inline-flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-950/50 px-3 py-2 text-xs font-medium text-violet-200">
                      <Sparkles className="h-3.5 w-3.5 text-violet-300" aria-hidden="true" />
                      <span>
                        {activeRegionConfig.displayName} Fastest Lap Bonus:{' '}
                        <strong className="text-white">
                          {COUNTRY_BY_CODE[fastestLapInfo.bonusRecipientCode]?.name ??
                            fastestLapInfo.bonusRecipientCode}
                        </strong>{' '}
                        ({fastestLapInfo.bonusRecipientCode})
                        {fastestLapInfo.isOverflow && fastestLapInfo.winnerCode
                          ? ` — overflow from ${fastestLapInfo.winnerCode}`
                          : ''}
                      </span>
                    </div>
                  )}
              </div>
            )}

            {selectedStage === 'group_stage' && (
              <div
                className={`grid grid-cols-1 gap-6 ${
                  groupStageStandingsForRegion.length === 2 ? 'xl:grid-cols-2' : 'xl:grid-cols-3'
                }`}
              >
                {groupStageStandingsForRegion.map((standing, idx) => {
                  const qualifiersCount = activeRegionConfig.qualifiersPerGroup[idx] ?? 7;
                  const highlightForGroup =
                    fastestLapInfo.bonusGroupId === standing.groupId
                      ? fastestLapInfo.bonusRecipientCode
                      : null;
                  const winnerInGroup =
                    fastestLapInfo.winnerCode &&
                    standing.participantCodes.includes(fastestLapInfo.winnerCode)
                      ? fastestLapInfo.winnerCode
                      : null;

                  return (
                    <StandingsTable
                      key={standing.groupId}
                      standing={standing}
                      directQualifierCount={qualifiersCount}
                      fastestLapHighlightCode={highlightForGroup}
                      fastestLapWinnerCode={winnerInGroup}
                      isOverflowBonus={fastestLapInfo.isOverflow}
                      subtitle={`${activeRegionConfig.displayName} • Top ${qualifiersCount} Direct Qualifiers`}
                      racerRoster={season.racerRoster}
                    />
                  );
                })}
              </div>
            )}

            {selectedStage === 'regional_finals' && regionalFinalStandingForRegion && (
              <StandingsTable
                standing={regionalFinalStandingForRegion}
                directQualifierCount={5}
                playoffRange={[6, 10]}
                subtitle="Top 5 Direct to World Championship • #6–#10 to Play-off"
                racerRoster={season.racerRoster}
              />
            )}

            {selectedStage === 'playoff' && season.standings.playoff && (
              <StandingsTable
                standing={season.standings.playoff}
                directQualifierCount={2}
                subtitle="20 Play-off Countries • Top 2 Claim Final World Championship Seats"
                racerRoster={season.racerRoster}
              />
            )}

            {selectedStage === 'world_championship' && season.standings.worldChampionship && (
              <StandingsTable
                standing={season.standings.worldChampionship}
                directQualifierCount={3}
                isWorldChampionship={true}
                subtitle="22 World Finalists • 12 Races to Crown the World Champion"
                racerRoster={season.racerRoster}
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}
