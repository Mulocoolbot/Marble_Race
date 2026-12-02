import { ArrowLeft, CheckCircle2, Save } from 'lucide-react';
import { SLOT_ID_TO_NUMBER, STAGE_LABELS, type SaveSlotId } from '../types/saveSlot';
import type { SeasonState } from '../types/tournament';

export interface ActiveSeasonSummaryProps {
  readonly slotId: SaveSlotId;
  readonly seasonName: string;
  readonly season: SeasonState;
  readonly isBusy: boolean;
  readonly onSaveProgress: () => Promise<void>;
  readonly onBackToSlots: () => void;
}

export function ActiveSeasonSummary({
  slotId,
  seasonName,
  season,
  isBusy,
  onSaveProgress,
  onBackToSlots,
}: ActiveSeasonSummaryProps) {
  return (
    <section
      aria-label="Ringkasan musim aktif"
      className="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Slot {SLOT_ID_TO_NUMBER[slotId]} Aktif</span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-zinc-900">{seasonName}</h2>
          <p className="text-sm text-zinc-600">
            Stage: <span className="font-semibold text-zinc-900">{STAGE_LABELS[season.currentStage]}</span>{' '}
            •{' '}
            <span className="tabular-nums font-semibold text-zinc-900">
              {season.completedRacesCount} / {season.totalPlannedRaces} Races
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onSaveProgress()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{isBusy ? 'Menyimpan...' : 'Simpan ke Cloud'}</span>
          </button>

          <button
            type="button"
            onClick={onBackToSlots}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-medium text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Save Slots</span>
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] p-4 sm:grid-cols-3">
        <div>
          <p className="text-xs text-zinc-500">Grup Regional Terbentuk</p>
          <p className="tabular-nums mt-1 text-base font-bold text-zinc-900">
            {season.standings.groupStage.length} Grup (195 Negara)
          </p>
        </div>
        <div>
          <p className="text-xs text-zinc-500">Balapan Terjadwal</p>
          <p className="tabular-nums mt-1 text-base font-bold text-zinc-900">
            {season.races.length} Balapan Aktif
          </p>
        </div>
        <div>
          <p className="text-xs text-zinc-500">Status Event Undian & Balap</p>
          <p className="mt-1 text-sm font-semibold text-zinc-800">
            Siap dilanjutkan pada Sprint 4
          </p>
        </div>
      </div>
    </section>
  );
}
