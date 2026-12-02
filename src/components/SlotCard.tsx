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
    : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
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
        aria-label={`Empty Slot ${slot.slotNumber}`}
        className="flex flex-col justify-between rounded-2xl border border-dashed border-[#343D4E] bg-[#11141B] p-5"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="mgp-skew-pill inline-flex bg-[#171B24] px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-[#F4F6FA] ring-1 ring-[#2C3342]">
              <span>Slot {slot.slotNumber}</span>
            </span>
            <span className="text-xs font-semibold uppercase tracking-wider text-[#6E788B]">
              Empty
            </span>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-[#9BA5B7]">
            Empty slot ready for a new Championship with 195 countries and 70 races.
          </p>

          <div className="mt-4">
            <label htmlFor={inputId} className="block text-xs font-semibold uppercase tracking-wider text-[#9BA5B7]">
              Championship Name
            </label>
            <input
              id={inputId}
              type="text"
              maxLength={80}
              disabled={locked}
              value={seasonName}
              onChange={(event) => setSeasonName(event.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#2C3342] bg-[#0D1016] px-3 text-sm text-[#F4F6FA] placeholder:text-[#6E788B] disabled:opacity-50 focus-visible:border-[#E10600] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]/30"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={locked}
          onClick={() => void onNewChampionship(slot.slotId, seasonName)}
          className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E10600] px-4 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{isBusy && busyAction === 'create' ? 'Creating...' : 'New Championship'}</span>
        </button>
      </article>
    );
  }

  const { metadata } = slot;
  const progressPct = Math.round((metadata.completedRaces / metadata.totalRaces) * 100);

  return (
    <article
      aria-label={`Slot ${slot.slotNumber}: ${metadata.seasonName}`}
      className={`flex flex-col justify-between rounded-2xl border bg-[#11141B] p-5 transition-all duration-150 ease-out ${
        isActive
          ? 'border-[#E10600] shadow-[0_0_24px_rgba(225,6,0,0.18)]'
          : 'border-[#242A36] hover:border-[#343D4E]'
      }`}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="mgp-skew-pill inline-flex bg-[#171B24] px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-[#F4F6FA] ring-1 ring-[#2C3342]">
            <span>Slot {slot.slotNumber}</span>
          </span>
          <span className="rounded-lg border border-[#E10600]/40 bg-[#E10600]/15 px-2.5 py-1 text-xs font-semibold text-[#FF7B76]">
            {STAGE_LABELS[metadata.currentStage]}
          </span>
        </div>

        <h3 className="mt-3 truncate text-base font-bold tracking-tight text-[#F4F6FA]">
          {metadata.seasonName}
        </h3>
        <p className="mt-0.5 text-xs text-[#9BA5B7]">
          Last saved: {formatSavedTime(metadata.updatedAt)}
        </p>

        <div className="mt-4 space-y-2 rounded-xl border border-[#242A36] bg-[#0D1016] p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[#9BA5B7]">Round Progress</span>
            <span className="tabular-nums font-bold text-[#F4F6FA]">
              {metadata.completedRaces} / {metadata.totalRaces} Races
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#1C212C]">
            <div className="h-full rounded-full bg-[#E10600] transition-all duration-200" style={{ width: `${progressPct}%` }} />
          </div>
          {metadata.champion && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-[#9BA5B7]">World Champion</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold text-[#FF7B76]">
                <Trophy className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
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
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#E10600] px-4 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
        >
          <FolderOpen className="h-4 w-4" aria-hidden="true" />
          <span>{isBusy && busyAction === 'load' ? 'Loading...' : 'Load / Continue'}</span>
        </button>

        {!confirmDelete ? (
          <button
            type="button"
            disabled={locked}
            onClick={() => setConfirmDelete(true)}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-xs font-semibold text-[#9BA5B7] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#E10600]/10 hover:text-[#FFD4D2] active:scale-[0.98] disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isBusy && busyAction === 'delete' ? 'Deleting...' : 'Delete Slot'}</span>
          </button>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-[#E10600]/50 bg-[#E10600]/10 p-2">
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                setConfirmDelete(false);
                void onDeleteSlot(slot.slotId);
              }}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-[#E10600] px-3 text-xs font-bold text-white hover:bg-[#FF1E17] disabled:opacity-50"
            >
              {isBusy && busyAction === 'delete' ? 'Deleting...' : 'Confirm Delete'}
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => setConfirmDelete(false)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#2C3342] bg-[#171B24] px-3 text-xs font-medium text-[#F4F6FA] hover:bg-[#1E2430] disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
