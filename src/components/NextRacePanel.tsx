import { memo, useState } from 'react';
import { AlertCircle, CheckCircle2, Flag, Play, RefreshCw, Video } from 'lucide-react';
import { primeRaceAudioOnGesture } from '../audio/raceAudioEngine';
import { COUNTRY_BY_CODE } from '../data/countries';
import { REGION_BY_ID } from '../data/regions';
import { getPointTableForGrid, type RaceScenario } from '../engine';
import type { LiveWeatherType } from '../racing3d/weatherSystem';
import type {
  LastRaceSummary,
  PendingUnsavedRace,
  SaveSyncStatus,
} from '../store/useGameStore';
import { STAGE_LABELS, type SaveSlotNumber } from '../types/saveSlot';
import type { FlagColors, PointScale, RaceRecord } from '../types/tournament';
import { MarbleSwatch } from './MarbleSwatch';

export interface NextRacePanelProps {
  readonly nextRace: RaceRecord | null;
  readonly slotNumber: SaveSlotNumber;
  readonly isRunning: boolean;
  readonly saveSyncStatus: SaveSyncStatus;
  readonly saveSyncError: string | null;
  readonly lastRaceSummary: LastRaceSummary | null;
  readonly pendingUnsavedRace: PendingUnsavedRace | null;
  readonly onSimulateRace: (scenario: RaceScenario) => Promise<void>;
  readonly onLaunchLiveRace?: (options?: {
    readonly weather?: LiveWeatherType;
    readonly scenario?: RaceScenario;
  }) => Promise<void>;
  readonly onRetrySave: () => Promise<void>;
  readonly onDiscardPendingRace: () => void;
}

const FALLBACK_FLAG_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

const SCENARIO_OPTIONS: readonly { readonly value: RaceScenario; readonly label: string }[] = [
  { value: 'normal', label: 'Normal (10/10 Laps)' },
  { value: 'red_flag_under_3', label: 'Red Flag <3 Laps (0 Pts)' },
  { value: 'red_flag_under_half', label: 'Red Flag <50% (0.5x Pts)' },
  { value: 'red_flag_over_half', label: 'Red Flag >=50% (1x Pts)' },
];

const WEATHER_OPTIONS: readonly { readonly value: LiveWeatherType; readonly label: string }[] = [
  { value: 'clear', label: 'Clear' },
  { value: 'rain', label: 'Rain' },
  { value: 'windy', label: 'Windy' },
  { value: 'storm', label: 'Storm' },
];

const POINT_SCALE_LABELS: Readonly<Record<PointScale, string>> = {
  full: 'Full Points (1x)',
  half: 'Half Points (0.5x)',
  zero: 'Zero Points (0x — Red Flag <3 Laps)',
};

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

function formatAwardedPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}

function formatLapTimeMs(ms: number | null | undefined): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
    return null;
  }
  return `${(ms / 1000).toFixed(3)}s`;
}

export const NextRacePanel = memo(function NextRacePanel({
  nextRace,
  slotNumber,
  isRunning,
  saveSyncStatus,
  saveSyncError,
  lastRaceSummary,
  pendingUnsavedRace,
  onSimulateRace,
  onLaunchLiveRace,
  onRetrySave,
  onDiscardPendingRace,
}: NextRacePanelProps) {
  const [scenario, setScenario] = useState<RaceScenario>('normal');
  const [weather, setWeather] = useState<LiveWeatherType>('clear');
  const busy = isRunning || saveSyncStatus === 'saving';
  const simulationBlocked = busy || pendingUnsavedRace !== null;
  const formattedFastestLap = formatLapTimeMs(lastRaceSummary?.race.result?.fastestLapMs);

  return (
    <section
      aria-label="Next Race Panel"
      className="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#242A36] bg-[#11141B] p-4 sm:p-6 lg:col-span-7">
        {nextRace ? (
          <>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="mgp-skew-pill inline-flex items-center bg-[#E10600] px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                  <span className="inline-flex items-center gap-1.5">
                    <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Global Round {nextRace.globalRound} / 70</span>
                  </span>
                </div>
                <span className="tabular-nums rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-bold text-[#F4F6FA]">
                  {nextRace.gridSize}-Country Grid
                </span>
              </div>

              <div>
                <h3 className="text-lg font-extrabold italic tracking-tight text-[#F4F6FA]">
                  {formatRaceGroupLabel(nextRace)}
                </h3>
                <p className="mt-1 break-words text-xs text-[#9BA5B7]">
                  Grid {nextRace.gridSize} Points System:{' '}
                  <span className="tabular-nums font-mono font-semibold text-[#F4F6FA]">
                    {getPointTableForGrid(nextRace.gridSize).join('-')}
                  </span>
                </p>
              </div>

              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-[#9BA5B7]">
                  Scheduled Entry List ({nextRace.participantCodes.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {nextRace.participantCodes.map((code) => {
                    const country = COUNTRY_BY_CODE[code];
                    const name = country?.name ?? code;
                    const colors = country?.flagColors ?? FALLBACK_FLAG_COLORS;
                    return (
                      <span
                        key={code}
                        title={name}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#242A36] bg-[#0D1016] px-2 py-1 text-xs font-medium text-[#F4F6FA]"
                      >
                        <MarbleSwatch
                          colors={colors}
                          label={name}
                          code={code}
                          pattern={country?.marblePattern}
                          size={18}
                        />
                        <span className="font-mono font-semibold">{code}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            {pendingUnsavedRace && (
              <div
                role="alert"
                className="mt-4 space-y-3 rounded-xl border border-[#E10600]/60 bg-[#E10600]/10 p-4 text-xs text-[#FFD4D2]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E10600]" aria-hidden="true" />
                  <div>
                    <p className="font-bold text-[#F4F6FA]">
                      Round {pendingUnsavedRace.globalRound}/70 Save Pending
                    </p>
                    <p className="mt-0.5 text-[#F4B8B5]">
                      {saveSyncError ?? 'Failed to sync with Cloud Firestore.'} Standings and
                      season progress remain unchanged to stay synchronized with the cloud.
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

            <div className="mt-6 grid grid-cols-1 gap-3 border-t border-[#242A36] pt-4 sm:flex sm:flex-wrap sm:items-end">
              <div className="min-w-0 sm:min-w-[180px] sm:flex-1">
                <label
                  htmlFor="race-scenario-select"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#9BA5B7]"
                >
                  Race Test Scenario
                </label>
                <select
                  id="race-scenario-select"
                  value={scenario}
                  disabled={simulationBlocked}
                  onChange={(event) => setScenario(event.target.value as RaceScenario)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] px-3 text-sm text-[#F4F6FA] disabled:opacity-50 focus-visible:border-[#E10600] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]/30"
                >
                  {SCENARIO_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {onLaunchLiveRace && (
                <div className="min-w-0 sm:min-w-[120px]">
                  <label
                    htmlFor="race-weather-select"
                    className="block text-xs font-semibold uppercase tracking-wider text-[#9BA5B7]"
                  >
                    Weather
                  </label>
                  <select
                    id="race-weather-select"
                    value={weather}
                    disabled={simulationBlocked}
                    onChange={(event) => setWeather(event.target.value as LiveWeatherType)}
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] px-3 text-sm text-[#F4F6FA] disabled:opacity-50 focus-visible:border-[#E10600] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]/30"
                  >
                    {WEATHER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {onLaunchLiveRace && (
                <button
                  type="button"
                  disabled={simulationBlocked}
                  onClick={() => {
                    primeRaceAudioOnGesture();
                    void onLaunchLiveRace({ weather, scenario });
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:w-auto"
                >
                  <Video className="h-4 w-4" aria-hidden="true" />
                  <span>Launch Live 3D Race</span>
                </button>
              )}

              <button
                type="button"
                disabled={simulationBlocked}
                onClick={() => void onSimulateRace(scenario)}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition-all duration-150 ease-out active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:w-auto ${
                  onLaunchLiveRace
                    ? 'border border-[#2C3342] bg-[#171B24] text-[#F4F6FA] hover:bg-[#1E2430]'
                    : 'bg-[#E10600] text-white hover:bg-[#FF1E17]'
                }`}
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>
                  {busy ? 'Running & Saving...' : 'Simulate Next Race (Quick Sim)'}
                </span>
              </button>
            </div>
          </>
        ) : (
          <div className="text-sm text-[#9BA5B7]">
            All races in this season have been completed.
          </div>
        )}
      </div>

      <aside
        aria-label="Last Race Summary"
        className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#242A36] bg-[#11141B] p-4 sm:p-6 lg:col-span-5"
      >
        {lastRaceSummary ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.14em] text-[#9BA5B7]">
                Last Result • Round {lastRaceSummary.race.globalRound}
              </span>
              {saveSyncStatus === 'saved' && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Saved to Slot {slotNumber}</span>
                </span>
              )}
              {saveSyncStatus === 'saving' && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-semibold text-[#F4F6FA]">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Saving...</span>
                </span>
              )}
              {saveSyncStatus === 'error' && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#E10600]/60 bg-[#E10600]/15 px-2.5 py-1 text-xs font-semibold text-[#FF7B76]">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save Failed</span>
                </span>
              )}
            </div>

            <div>
              <p className="text-sm font-bold text-[#F4F6FA]">
                {formatRaceGroupLabel(lastRaceSummary.race)}
              </p>
              <p className="tabular-nums mt-0.5 text-xs text-[#9BA5B7]">
                {lastRaceSummary.race.result?.lapsCompleted ?? 0} /{' '}
                {lastRaceSummary.race.result?.totalLaps ?? 10} Laps •{' '}
                {lastRaceSummary.race.pointScale
                  ? POINT_SCALE_LABELS[lastRaceSummary.race.pointScale]
                  : '-'}
              </p>
            </div>

            {lastRaceSummary.previousStage !== lastRaceSummary.nextStage && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300">
                Stage complete! Advancing to {STAGE_LABELS[lastRaceSummary.nextStage]}.
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#9BA5B7]">
                Top 3 Finishers
              </p>
              {(lastRaceSummary.race.result?.finishOrder.slice(0, 3) ?? []).map((code, index) => {
                const country = COUNTRY_BY_CODE[code];
                const name = country?.name ?? code;
                const colors = country?.flagColors ?? FALLBACK_FLAG_COLORS;
                const pts = lastRaceSummary.race.pointsAwarded[code] ?? 0;
                return (
                  <div
                    key={code}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#242A36] bg-[#0D1016] px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`tabular-nums inline-flex h-5 w-6 shrink-0 items-center justify-center rounded font-bold ${
                          index === 0
                            ? 'bg-[#E10600] text-white'
                            : 'bg-[#171B24] text-[#F4F6FA]'
                        }`}
                      >
                        #{index + 1}
                      </span>
                      <MarbleSwatch
                        colors={colors}
                        label={name}
                        code={code}
                        pattern={country?.marblePattern}
                        size={22}
                      />
                      <span className="truncate font-semibold text-[#F4F6FA]">{name}</span>
                      <span className="shrink-0 font-mono text-[#9BA5B7]">{code}</span>
                    </div>
                    <span className="tabular-nums shrink-0 font-bold text-[#F4F6FA]">
                      +{formatAwardedPoints(pts)} pts
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242A36] pt-3 text-xs text-[#9BA5B7]">
              <span>
                Fastest Lap:{' '}
                <strong className="font-mono text-violet-300">
                  {lastRaceSummary.race.result?.fastestLapCode ?? '-'}
                </strong>
                {formattedFastestLap ? (
                  <span className="tabular-nums text-[#9BA5B7]"> ({formattedFastestLap})</span>
                ) : null}
              </span>
              <span className="tabular-nums">
                DNF: <strong className="text-[#F4F6FA]">{lastRaceSummary.race.result?.dnfCodes.length ?? 0}</strong>
              </span>
            </div>

            {saveSyncStatus === 'error' && !pendingUnsavedRace && (
              <div className="rounded-xl border border-[#E10600]/60 bg-[#E10600]/10 p-3 text-xs text-[#FFD4D2]">
                <p>{saveSyncError ?? 'Firestore synchronization failed.'}</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRetrySave()}
                  className="mt-2 inline-flex min-h-[36px] items-center rounded-lg bg-[#E10600] px-3 font-bold text-white hover:bg-[#FF1E17] disabled:opacity-50"
                >
                  Retry Save
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full flex-col justify-center space-y-2 text-sm text-[#9BA5B7]">
            <p className="font-bold text-[#F4F6FA]">No Races Run Yet</p>
            <p className="text-xs leading-relaxed">
              Click &ldquo;Simulate Next Race (Quick Sim)&rdquo; to run the next round and
              immediately sync standings to Slot {slotNumber}.
            </p>
          </div>
        )}
      </aside>
    </section>
  );
});
