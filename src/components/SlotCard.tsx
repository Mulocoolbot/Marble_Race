import { useState } from 'react';
import { ChevronRight, Plus, Trash2, Trophy } from 'lucide-react';
import { getTrackForRound } from '../racing3d/tracks';
import type { SlotBusyAction } from '../store/useGameStore';
import { STAGE_LABELS, type SaveSlotId, type SaveSlotSummary } from '../types/saveSlot';
import { TrackThumbnailSvg } from './TrackThumbnailSvg';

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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const locked = isBusy || isAnySlotBusy;

  if (slot.status === 'empty') {
    const defaultSeasonName = `Championship 2026 — Slot ${slot.slotNumber}`;
    return (
      <button
        type="button"
        disabled={locked}
        onClick={() => void onNewChampionship(slot.slotId, defaultSeasonName)}
        aria-label={`Slot ${slot.slotNumber}: Empty Slot`}
        className="group flex min-h-[108px] w-full items-center justify-between gap-4 rounded-2xl border border-dashed border-[#343D4E] bg-[#11141B] px-5 py-4 text-left transition-all duration-150 ease-out hover:border-[#E10600] hover:bg-[#171B24] active:scale-[0.99] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:min-h-[120px] sm:px-6"
      >
        <div className="flex items-center gap-4">
          <span className="mgp-skew-pill inline-flex bg-[#171B24] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#F4F6FA] ring-1 ring-[#2C3342]">
            <span>Slot {slot.slotNumber}</span>
          </span>
          <span className="text-base font-extrabold italic tracking-tight text-[#9BA5B7] transition-colors group-hover:text-[#F4F6FA] sm:text-lg">
            {isBusy && busyAction === 'create' ? 'Creating...' : 'Empty Slot'}
          </span>
        </div>

        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#2C3342] bg-[#171B24] text-[#9BA5B7] transition-colors group-hover:border-[#E10600] group-hover:bg-[#E10600] group-hover:text-white">
          <Plus className="h-4 w-4" aria-hidden="true" />
        </span>
      </button>
    );
  }

  const { metadata } = slot;
  const activeRound = Math.min(metadata.totalRaces, Math.max(1, metadata.completedRaces + 1));
  const activeTrack = getTrackForRound(activeRound);
  const progressPct = Math.round((metadata.completedRaces / metadata.totalRaces) * 100);
  const statusText =
    isBusy && busyAction === 'load'
      ? 'Loading...'
      : metadata.champion
        ? 'Completed'
        : isActive
          ? 'Active'
          : 'In Progress';

  return (
    <article
      aria-label={`Slot ${slot.slotNumber}: ${metadata.seasonName}`}
      className={`group relative flex min-h-[116px] w-full flex-col gap-4 overflow-hidden rounded-2xl border bg-[#11141B] p-4 transition-all duration-150 ease-out sm:flex-row sm:items-center sm:p-5 ${
        isActive
          ? 'border-[#E10600] shadow-[0_0_24px_rgba(225,6,0,0.18)]'
          : 'border-[#242A36] hover:border-[#E10600]/75 hover:bg-[#151923]'
      }`}
    >
      <button
        type="button"
        disabled={locked}
        onClick={() => {
          if (!confirmDelete) {
            void onLoadSlot(slot.slotId);
          }
        }}
        aria-label={`Load Slot ${slot.slotNumber}: ${metadata.seasonName}`}
        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] disabled:cursor-not-allowed"
      />

      <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:items-center">
        <TrackThumbnailSvg
          globalRound={activeRound}
          className="h-24 w-full shrink-0 sm:w-44"
        />

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mgp-skew-pill inline-flex bg-[#171B24] px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-[#F4F6FA] ring-1 ring-[#2C3342]">
              <span>Slot {slot.slotNumber}</span>
            </span>
            <span className="rounded-lg border border-[#E10600]/40 bg-[#E10600]/15 px-2.5 py-0.5 text-xs font-semibold text-[#FF7B76]">
              {STAGE_LABELS[metadata.currentStage]}
            </span>
            <span className="rounded-lg border border-[#2C3342] bg-[#0D1016] px-2.5 py-0.5 text-xs font-semibold text-[#9BA5B7]">
              {statusText}
            </span>
            {metadata.champion && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-bold text-amber-200">
                <Trophy className="h-3 w-3" aria-hidden="true" />
                <span className="font-mono">{metadata.champion}</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="truncate text-base font-extrabold italic tracking-tight text-[#F4F6FA]">
              {metadata.seasonName}
            </h3>
            <span className="truncate text-xs font-medium text-[#9BA5B7]">
              {activeTrack.name}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#1C212C]">
              <div
                className="h-full rounded-full bg-[#E10600] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="tabular-nums shrink-0 text-xs font-bold text-[#F4F6FA]">
              Round {metadata.completedRaces} / {metadata.totalRaces}
            </span>
          </div>
        </div>
      </div>

      <div
        onClick={(event) => event.stopPropagation()}
        className="relative z-20 flex shrink-0 items-center justify-end gap-2"
      >
        {!confirmDelete ? (
          <>
            <button
              type="button"
              disabled={locked}
              onClick={(event) => {
                event.stopPropagation();
                setConfirmDelete(true);
              }}
              aria-label={isBusy && busyAction === 'delete' ? 'Deleting...' : 'Delete Slot'}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2C3342] bg-[#171B24] px-3 text-xs font-semibold text-[#9BA5B7] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#E10600]/15 hover:text-[#FFD4D2] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <span
              aria-hidden="true"
              className="pointer-events-none hidden h-11 w-8 items-center justify-center text-[#9BA5B7] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#F4F6FA] sm:inline-flex"
            >
              <ChevronRight className="h-5 w-5" />
            </span>
          </>
        ) : (
          <div className="flex items-center gap-1.5 rounded-xl border border-[#E10600]/50 bg-[#0D1016] p-1.5">
            <button
              type="button"
              disabled={locked}
              onClick={(event) => {
                event.stopPropagation();
                setConfirmDelete(false);
                void onDeleteSlot(slot.slotId);
              }}
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[#E10600] px-3 text-xs font-bold text-white hover:bg-[#FF1E17] disabled:opacity-50"
            >
              {isBusy && busyAction === 'delete' ? 'Deleting...' : 'Confirm Delete'}
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={(event) => {
                event.stopPropagation();
                setConfirmDelete(false);
              }}
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#2C3342] bg-[#171B24] px-3 text-xs font-medium text-[#F4F6FA] hover:bg-[#1E2430] disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
