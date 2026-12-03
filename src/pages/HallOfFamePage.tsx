import { useState } from 'react';
import { AlertCircle, ArrowLeft, Award, RefreshCw, Timer, Trophy, User } from 'lucide-react';
import { NationMedalTallyTab } from '../components/career/NationMedalTallyTab';
import { TrackRecordsTab } from '../components/career/TrackRecordsTab';
import { WorldChampionsTab } from '../components/career/WorldChampionsTab';
import { ALL_TRACKS } from '../racing3d/tracks';
import type { AuthUser } from '../services/authService';
import { createEmptyHallOfFame, type HallOfFameData } from '../types/career';

export type HallOfFameTabId = 'champions' | 'medals' | 'tracks';

export interface HallOfFamePageProps {
  readonly user: AuthUser | null;
  readonly hallOfFame: HallOfFameData | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly returnLabel: string;
  readonly onBack: () => void;
  readonly onRefresh: () => Promise<void>;
  readonly onOpenAuthModal: () => void;
  readonly onGoToChampionships: () => void;
}

const TABS: readonly {
  readonly id: HallOfFameTabId;
  readonly label: string;
}[] = [
  { id: 'champions', label: 'World Champions' },
  { id: 'medals', label: 'Nation Medal Tally' },
  { id: 'tracks', label: '70-Track Records' },
];

export function HallOfFamePage({
  user,
  hallOfFame,
  loading,
  error,
  returnLabel,
  onBack,
  onRefresh,
  onOpenAuthModal,
  onGoToChampionships,
}: HallOfFamePageProps) {
  const [activeTab, setActiveTab] = useState<HallOfFameTabId>('champions');
  const data = hallOfFame ?? createEmptyHallOfFame();

  const championsCount = data.champions.length;
  const medalingNationsCount = Object.keys(data.medalTally).length;
  const recordedTracksCount = ALL_TRACKS.filter(
    (track) => data.trackRecords[track.id] !== undefined,
  ).length;

  return (
    <section aria-label="Hall of Fame" className="space-y-6">
      <header className="relative overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-4 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                <span className="inline-flex items-center gap-1.5">
                  <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Career Archive</span>
                </span>
              </span>
              <span className="rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-semibold text-[#F4F6FA]">
                Official Marble GP Records
              </span>
            </div>

            <h2 className="text-2xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-3xl">
              Hall of Fame &amp; 70-Track Records
            </h2>
            <p className="max-w-[65ch] text-sm leading-relaxed text-[#9BA5B7]">
              Permanent career history of crowned World Champions, national podium medal standings,
              and all-time fastest lap benchmarks across all {ALL_TRACKS.length} championship
              circuits.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void onRefresh()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                <RefreshCw className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
                <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <ArrowLeft className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
              <span>{returnLabel}</span>
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#242A36] bg-[#0D1016] px-4 py-3">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#9BA5B7]">
              <span>Seasons Crowned</span>
              <Trophy className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
            </div>
            <p className="tabular-nums mt-1.5 text-2xl font-extrabold text-[#F4F6FA]">
              {championsCount}
            </p>
          </div>

          <div className="rounded-xl border border-[#242A36] bg-[#0D1016] px-4 py-3">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#9BA5B7]">
              <span>Medaling Nations</span>
              <Award className="h-4 w-4 text-amber-300" aria-hidden="true" />
            </div>
            <p className="tabular-nums mt-1.5 text-2xl font-extrabold text-[#F4F6FA]">
              {medalingNationsCount}
            </p>
          </div>

          <div className="rounded-xl border border-[#242A36] bg-[#0D1016] px-4 py-3">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#9BA5B7]">
              <span>Track Records Set</span>
              <Timer className="h-4 w-4 text-violet-400" aria-hidden="true" />
            </div>
            <p className="tabular-nums mt-1.5 text-2xl font-extrabold text-[#F4F6FA]">
              {recordedTracksCount} / {ALL_TRACKS.length}
            </p>
          </div>
        </div>
      </header>

      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#242A36] bg-[#11141B] px-5 py-4 text-sm">
          <div className="space-y-0.5">
            <p className="font-semibold text-[#F4F6FA]">
              Sign in with Google to sync your personal Career Hall of Fame
            </p>
            <p className="text-xs text-[#9BA5B7]">
              You can browse all {ALL_TRACKS.length} official circuits below, or sign in to load
              your saved champions, nation medals, and lap records.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-4 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <User className="h-4 w-4" aria-hidden="true" />
            <span>Sign in with Google</span>
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E10600]/60 bg-[#E10600]/10 px-5 py-3.5 text-sm text-[#FFD4D2]"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#E10600]" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="inline-flex min-h-[36px] items-center rounded-lg bg-[#E10600] px-3.5 text-xs font-bold text-white hover:bg-[#FF1E17]"
            >
              Retry
            </button>
          )}
        </div>
      )}

      <div
        role="tablist"
        aria-label="Hall of Fame Sections"
        className="grid grid-cols-1 gap-2 rounded-2xl border border-[#242A36] bg-[#11141B] p-2 sm:grid-cols-3"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                active
                  ? 'bg-[#E10600] text-white shadow-[0_4px_14px_rgba(225,6,0,0.35)]'
                  : 'bg-[#171B24] text-[#9BA5B7] hover:bg-[#1E2430] hover:text-[#F4F6FA]'
              }`}
            >
              {tab.id === 'champions' ? (
                <Trophy className="h-4 w-4" aria-hidden="true" />
              ) : tab.id === 'medals' ? (
                <Award className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Timer className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading && hallOfFame === null ? (
        <div aria-label="Loading Hall of Fame" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="h-52 animate-pulse rounded-2xl border border-[#242A36] bg-[#11141B]" />
          <div className="h-52 animate-pulse rounded-2xl border border-[#242A36] bg-[#11141B]" />
        </div>
      ) : (
        <>
          {activeTab === 'champions' && (
            <WorldChampionsTab
              champions={data.champions}
              onGoToChampionships={onGoToChampionships}
            />
          )}

          {activeTab === 'medals' && (
            <NationMedalTallyTab
              medalTally={data.medalTally}
              onGoToChampionships={onGoToChampionships}
            />
          )}

          {activeTab === 'tracks' && <TrackRecordsTab trackRecords={data.trackRecords} />}
        </>
      )}
    </section>
  );
}
