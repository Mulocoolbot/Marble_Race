import { memo } from 'react';
import { AlertCircle, Flag, MapPin, Play, RefreshCw, Users } from 'lucide-react';
import { primeRaceAudioOnGesture } from '../audio/raceAudioEngine';
import { REGION_BY_ID } from '../data/regions';
import type { RaceScenario } from '../engine';
import { getTrackForRace } from '../racing3d/tracks';
import type { LiveWeatherType } from '../racing3d/weatherWeights';
import type {
  PendingUnsavedRace,
  SaveSyncStatus,
} from '../store/useGameStore';
import { STAGE_LABELS, type SaveSlotNumber } from '../types/saveSlot';
import type { RaceRecord } from '../types/tournament';

export interface NextRacePanelProps {
  readonly nextRace: RaceRecord | null;
  readonly slotNumber?: SaveSlotNumber;
  readonly isRunning: boolean;
  readonly saveSyncStatus: SaveSyncStatus;
  readonly saveSyncError: string | null;
  readonly pendingUnsavedRace: PendingUnsavedRace | null;
  readonly onSimulateRace?: (scenario: RaceScenario) => Promise<void>;
  readonly onLaunchLiveRace?: (options?: {
    readonly weather?: LiveWeatherType;
    readonly scenario?: RaceScenario;
  }) => Promise<void>;
  readonly onRetrySave: () => Promise<void>;
  readonly onDiscardPendingRace: () => void;
}

function formatRaceGroupLabel(race: RaceRecord): string {
  if (race.stage === 'group_stage' && race.regionId) {
    const groupLetter = race.groupId.split('-').at(-1) ?? race.groupId;
    return `${REGION_BY_ID[race.regionId].displayName} • Group ${groupLetter} • Round ${race.stageRound}/3`;
  }
  if (race.stage === 'regional_finals' && race.regionId) {
    return `${REGION_BY_ID[race.regionId].displayName} Final • Round ${race.stageRound}/5`;
  }
  if (race.stage === 'playoff') {
    return `Elimination Play-off • Round ${race.stageRound}/5`;
  }
  return `World Championship • Round ${race.stageRound}/12`;
}

export const NextRacePanel = memo(function NextRacePanel({
  nextRace,
  isRunning,
  saveSyncStatus,
  saveSyncError,
  pendingUnsavedRace,
  onSimulateRace,
  onLaunchLiveRace,
  onRetrySave,
  onDiscardPendingRace,
}: NextRacePanelProps) {
  const busy = isRunning || saveSyncStatus === 'saving';
  const startBlocked = busy || pendingUnsavedRace !== null;
  const track = nextRace ? getTrackForRace(nextRace) : null;

  const handleStartRace = () => {
    primeRaceAudioOnGesture();
    if (onLaunchLiveRace) {
      void onLaunchLiveRace();
      return;
    }
    if (onSimulateRace) {
      void onSimulateRace('normal');
    }
  };

  return (
    <section
      aria-label="Next Race Panel"
      className="relative overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-5 sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
      />

      {nextRace ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mgp-skew-pill inline-flex items-center bg-[#E10600] px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                  <span className="inline-flex items-center gap-1.5">
                    <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tabular-nums">Round {nextRace.globalRound} / 70</span>
                  </span>
                </span>
                <span className="rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-semibold text-[#F4F6FA]">
                  {STAGE_LABELS[nextRace.stage]}
                </span>
              </div>

              <h3 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
                {formatRaceGroupLabel(nextRace)}
              </h3>

              {track && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[#9BA5B7]">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
                    <span>
                      <strong className="text-[#F4F6FA]">{track.name}</strong> • {track.hostLocation}
                    </span>
                  </span>
                  <span className="tabular-nums inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-[#9BA5B7]" aria-hidden="true" />
                    <span>{nextRace.gridSize} Racers</span>
                  </span>
                </div>
              )}
            </div>

            <div className="shrink-0">
              <button
                type="button"
                disabled={startBlocked || (!onLaunchLiveRace && !onSimulateRace)}
                onClick={handleStartRace}
                className="mgp-skew-pill inline-flex min-h-[52px] w-full items-center justify-center bg-[#E10600] px-8 text-base font-extrabold italic uppercase tracking-wider text-white shadow-[0_0_24px_rgba(225,6,0,0.36)] transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:w-auto"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                  <span>{busy ? 'Starting...' : 'START RACE'}</span>
                </span>
              </button>
            </div>
          </div>

          {pendingUnsavedRace && (
            <div
              role="alert"
              className="space-y-3 rounded-xl border border-[#E10600]/60 bg-[#E10600]/10 p-4 text-xs text-[#FFD4D2]"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E10600]" aria-hidden="true" />
                <div>
                  <p className="font-bold text-[#F4F6FA]">
                    Round {pendingUnsavedRace.globalRound}/70 Save Pending
                  </p>
                  <p className="mt-0.5 text-[#F4B8B5]">
                    {saveSyncError ?? 'Cloud sync failed.'} Standings remain unchanged until saved.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRetrySave()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#E10600] px-4 text-xs font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{busy ? 'Saving...' : 'Retry Save'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onDiscardPendingRace}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E10600]/50 bg-[#171B24] px-4 text-xs font-semibold text-[#FFD4D2] hover:bg-[#1E2430] disabled:opacity-50"
                >
                  Discard
                </button>
              </div>
            </div>
          )}

          {saveSyncStatus === 'error' && !pendingUnsavedRace && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E10600]/60 bg-[#E10600]/10 px-4 py-3 text-xs text-[#FFD4D2]"
            >
              <span>{saveSyncError ?? 'Cloud sync failed.'}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onRetrySave()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#E10600] px-3 font-bold text-white hover:bg-[#FF1E17] disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry Save</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="text-sm text-[#9BA5B7]">
          All races in this season have been completed.
        </div>
      )}
    </section>
  );
});
