import { memo, useState } from 'react';
import { AlertCircle, CheckCircle2, Flag, Play, RefreshCw } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../data/countries';
import { REGION_BY_ID } from '../data/regions';
import { getPointTableForGrid, type RaceScenario } from '../engine';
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
  readonly onRetrySave: () => Promise<void>;
  readonly onDiscardPendingRace: () => void;
}

const FALLBACK_FLAG_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

const SCENARIO_OPTIONS: readonly { readonly value: RaceScenario; readonly label: string }[] = [
  { value: 'normal', label: 'Normal (10/10 Laps)' },
  { value: 'red_flag_under_3', label: 'Red Flag <3 Laps (0 Poin)' },
  { value: 'red_flag_under_half', label: 'Red Flag <50% (0.5x Poin)' },
  { value: 'red_flag_over_half', label: 'Red Flag >=50% (1x Poin)' },
];

const POINT_SCALE_LABELS: Readonly<Record<PointScale, string>> = {
  full: 'Full Points (1x)',
  half: 'Half Points (0.5x)',
  zero: 'Zero Points (0x — Red Flag <3 Laps)',
};

function formatRaceGroupLabel(race: RaceRecord): string {
  if (race.stage === 'group_stage' && race.regionId) {
    const groupLetter = race.groupId.split('-').at(-1) ?? race.groupId;
    return `${REGION_BY_ID[race.regionId].displayName} • Grup ${groupLetter} • Ronde ${race.stageRound}/3`;
  }
  if (race.stage === 'regional_finals' && race.regionId) {
    return `Final ${REGION_BY_ID[race.regionId].displayName} • Ronde ${race.stageRound}/5`;
  }
  if (race.stage === 'playoff') {
    return `Play-off Eliminasi • Ronde ${race.stageRound}/5`;
  }
  return `World Championship • Ronde ${race.stageRound}/12`;
}

function formatAwardedPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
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
  onRetrySave,
  onDiscardPendingRace,
}: NextRacePanelProps) {
  const [scenario, setScenario] = useState<RaceScenario>('normal');
  const busy = isRunning || saveSyncStatus === 'saving';
  const simulationBlocked = busy || pendingUnsavedRace !== null;

  return (
    <section
      aria-label="Panel Pertandingan Berikutnya"
      className="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      <div className="flex flex-col justify-between rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-6 lg:col-span-7">
        {nextRace ? (
          <>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ronde Global {nextRace.globalRound} / 70</span>
                </div>
                <span className="tabular-nums rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-800">
                  Grid {nextRace.gridSize} Negara
                </span>
              </div>

              <div>
                <h3 className="text-lg font-bold tracking-tight text-zinc-900">
                  {formatRaceGroupLabel(nextRace)}
                </h3>
                <p className="mt-1 text-xs text-zinc-500">
                  Skema Poin Grid {nextRace.gridSize}:{' '}
                  <span className="tabular-nums font-mono font-medium text-zinc-700">
                    {getPointTableForGrid(nextRace.gridSize).join('-')}
                  </span>
                </p>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  Daftar Peserta Terjadwal ({nextRace.participantCodes.length})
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
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/80 bg-[#FAFAFA] px-2 py-1 text-xs font-medium text-zinc-800"
                      >
                        <MarbleSwatch colors={colors} label={name} size={18} />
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
                className="mt-4 space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">
                      Penyimpanan Ronde {pendingUnsavedRace.globalRound}/70 Tertunda
                    </p>
                    <p className="mt-0.5 text-red-800">
                      {saveSyncError ?? 'Gagal menyinkronkan ke Cloud Firestore.'} Klasemen dan
                      progres belum diubah agar tetap sinkron dengan cloud.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onRetrySave()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{busy ? 'Menyimpan...' : 'Retry Save'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onDiscardPendingRace}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-red-200 bg-white px-4 text-xs font-semibold text-red-800 hover:bg-red-100/60 disabled:opacity-50"
                  >
                    Batalkan
                  </button>
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-end gap-3 border-t border-zinc-200/80 pt-4">
              <div className="min-w-[210px] flex-1">
                <label
                  htmlFor="race-scenario-select"
                  className="block text-xs font-semibold text-zinc-700"
                >
                  Skenario Pengujian Balapan
                </label>
                <select
                  id="race-scenario-select"
                  value={scenario}
                  disabled={simulationBlocked}
                  onChange={(event) => setScenario(event.target.value as RaceScenario)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-3 text-sm text-zinc-900 disabled:opacity-50 focus-visible:border-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600/20"
                >
                  {SCENARIO_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={simulationBlocked}
                onClick={() => void onSimulateRace(scenario)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>
                  {busy ? 'Menjalankan & Menyimpan...' : 'Simulate Next Race (Skeleton Mode)'}
                </span>
              </button>
            </div>
          </>
        ) : (
          <div className="text-sm text-zinc-600">
            Seluruh balapan di musim ini sudah selesai dilaksanakan.
          </div>
        )}
      </div>

      <aside
        aria-label="Ringkasan Balapan Terakhir"
        className="flex flex-col justify-between rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-6 lg:col-span-5"
      >
        {lastRaceSummary ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Hasil Terakhir • Ronde {lastRaceSummary.race.globalRound}
              </span>
              {saveSyncStatus === 'saved' && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Saved to Slot {slotNumber}</span>
                </span>
              )}
              {saveSyncStatus === 'saving' && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-700">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Menyimpan...</span>
                </span>
              )}
              {saveSyncStatus === 'error' && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Gagal Simpan</span>
                </span>
              )}
            </div>

            <div>
              <p className="text-sm font-bold text-zinc-900">
                {formatRaceGroupLabel(lastRaceSummary.race)}
              </p>
              <p className="tabular-nums mt-0.5 text-xs text-zinc-600">
                {lastRaceSummary.race.result?.lapsCompleted ?? 0} /{' '}
                {lastRaceSummary.race.result?.totalLaps ?? 10} Laps •{' '}
                {lastRaceSummary.race.pointScale
                  ? POINT_SCALE_LABELS[lastRaceSummary.race.pointScale]
                  : '-'}
              </p>
            </div>

            {lastRaceSummary.previousStage !== lastRaceSummary.nextStage && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                Tahap selesai! Berlanjut ke {STAGE_LABELS[lastRaceSummary.nextStage]}.
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold text-zinc-500">Top 3 Finis</p>
              {(lastRaceSummary.race.result?.finishOrder.slice(0, 3) ?? []).map((code, index) => {
                const country = COUNTRY_BY_CODE[code];
                const name = country?.name ?? code;
                const colors = country?.flagColors ?? FALLBACK_FLAG_COLORS;
                const pts = lastRaceSummary.race.pointsAwarded[code] ?? 0;
                return (
                  <div
                    key={code}
                    className="flex items-center justify-between rounded-xl border border-zinc-200/70 bg-[#FAFAFA] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums font-bold text-zinc-700">#{index + 1}</span>
                      <MarbleSwatch colors={colors} label={name} size={22} />
                      <span className="font-medium text-zinc-900">{name}</span>
                      <span className="font-mono text-zinc-500">{code}</span>
                    </div>
                    <span className="tabular-nums font-bold text-zinc-900">
                      +{formatAwardedPoints(pts)} pts
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3 text-xs text-zinc-600">
              <span>
                Fastest Lap:{' '}
                <strong className="font-mono text-violet-700">
                  {lastRaceSummary.race.result?.fastestLapCode ?? '-'}
                </strong>
              </span>
              <span className="tabular-nums">
                DNF: <strong>{lastRaceSummary.race.result?.dnfCodes.length ?? 0}</strong>
              </span>
            </div>

            {saveSyncStatus === 'error' && !pendingUnsavedRace && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <p>{saveSyncError ?? 'Sinkronisasi ke Firestore gagal.'}</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRetrySave()}
                  className="mt-2 inline-flex min-h-[36px] items-center rounded-lg bg-red-600 px-3 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  Retry Save
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full flex-col justify-center space-y-2 text-sm text-zinc-500">
            <p className="font-semibold text-zinc-800">Belum Ada Balapan Dijalankan</p>
            <p className="text-xs leading-relaxed">
              Klik &ldquo;Simulate Next Race (Skeleton Mode)&rdquo; untuk menjalankan ronde
              berikutnya dan langsung menyinkronkan klasemen ke Slot {slotNumber}.
            </p>
          </div>
        )}
      </aside>
    </section>
  );
});
