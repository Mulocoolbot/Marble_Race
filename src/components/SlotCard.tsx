import { useState } from 'react';
import { FolderOpen, Plus, Trash2, Trophy } from 'lucide-react';
import type { SlotBusyAction } from '../store/useGameStore';
import { STAGE_LABELS, type SaveSlotId, type SaveSlotSummary } from '../types/saveSlot';

export interface SlotCardProps {
  readonly slot: SaveSlotSummary;
  readonly isActive: boolean;
  readonly isBusy: boolean;
  readonly busyAction: SlotBusyAction;
  readonly isAnySlotBusy: boolean;
  readonly onNewChampionship: (slotId: SaveSlotId, seasonName: string) => void | Promise<void>;
  readonly onLoadSlot: (slotId: SaveSlotId) => Promise<void>;
  readonly onDeleteSlot: (slotId: SaveSlotId) => Promise<void>;
}

function formatSavedTime(isoDate: string): string {
  const parsed = new Date(isoDate);
  return Number.isNaN(parsed.getTime())
    ? '-'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
}

export function SlotCard({
  slot,
  isActive,
  isBusy,
  busyAction,
  isAnySlotBusy,
  onNewChampionship,
  onLoadSlot,
  onDeleteSlot,
}: SlotCardProps) {
  const [seasonName, setSeasonName] = useState(`Championship 2026 — Slot ${slot.slotNumber}`);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const inputId = `slot-title-${slot.slotId}`;
  const locked = isBusy || isAnySlotBusy;

  if (slot.status === 'empty') {
    return (
      <article
        aria-label={`Slot ${slot.slotNumber} kosong`}
        className="flex flex-col justify-between rounded-2xl border border-dashed border-zinc-300 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-700">
              Slot {slot.slotNumber}
            </span>
            <span className="text-xs font-medium text-zinc-500">Empty</span>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-zinc-600">
            Slot kosong siap untuk memulai Championship baru dengan 195 negara dan 70 balapan.
          </p>

          <div className="mt-4">
            <label htmlFor={inputId} className="block text-xs font-semibold text-zinc-700">
              Nama Championship
            </label>
            <input
              id={inputId}
              type="text"
              maxLength={80}
              disabled={locked}
              value={seasonName}
              onChange={(event) => setSeasonName(event.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-3 text-sm text-zinc-900 disabled:opacity-50 focus-visible:border-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600/20"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={locked}
          onClick={() => void onNewChampionship(slot.slotId, seasonName)}
          className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{isBusy && busyAction === 'create' ? 'Membuat...' : 'New Championship'}</span>
        </button>
      </article>
    );
  }

  const { metadata } = slot;
  const progressPct = Math.round((metadata.completedRaces / metadata.totalRaces) * 100);

  return (
    <article
      aria-label={`Slot ${slot.slotNumber}: ${metadata.seasonName}`}
      className={`flex flex-col justify-between rounded-2xl border bg-white p-5 transition-all duration-150 ease-out ${
        isActive ? 'border-red-600 shadow-[0_1px_2px_rgba(220,38,38,0.12)]' : 'border-zinc-200/80 shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
      }`}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-800">
            Slot {slot.slotNumber}
          </span>
          <span className="rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
            {STAGE_LABELS[metadata.currentStage]}
          </span>
        </div>

        <h3 className="mt-3 truncate text-base font-semibold tracking-tight text-zinc-900">
          {metadata.seasonName}
        </h3>
        <p className="mt-0.5 text-xs text-zinc-500">
          Terakhir disimpan: {formatSavedTime(metadata.updatedAt)}
        </p>

        <div className="mt-4 space-y-2 rounded-xl border border-zinc-100 bg-[#FAFAFA] p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-zinc-600">Progres Ronde</span>
            <span className="tabular-nums font-semibold text-zinc-900">
              {metadata.completedRaces} / {metadata.totalRaces} Races
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200/80">
            <div className="h-full rounded-full bg-red-600 transition-all duration-200" style={{ width: `${progressPct}%` }} />
          </div>
          {metadata.champion && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-zinc-600">Juara Dunia</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold text-red-700">
                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                {metadata.champion}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 space-y-2">
        <button
          type="button"
          disabled={locked}
          onClick={() => void onLoadSlot(slot.slotId)}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
        >
          <FolderOpen className="h-4 w-4" aria-hidden="true" />
          <span>{isBusy && busyAction === 'load' ? 'Memuat...' : 'Load / Continue'}</span>
        </button>

        {!confirmDelete ? (
          <button
            type="button"
            disabled={locked}
            onClick={() => setConfirmDelete(true)}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-xs font-semibold text-zinc-700 transition-all duration-150 ease-out hover:border-red-200 hover:bg-red-50 hover:text-red-700 active:scale-[0.98] disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isBusy && busyAction === 'delete' ? 'Menghapus...' : 'Delete Slot'}</span>
          </button>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-2">
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                setConfirmDelete(false);
                void onDeleteSlot(slot.slotId);
              }}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {isBusy && busyAction === 'delete' ? 'Menghapus...' : 'Konfirmasi Hapus'}
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => setConfirmDelete(false)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              Batal
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
