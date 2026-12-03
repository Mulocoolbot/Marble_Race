import { AlertCircle, ArrowLeft, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { SlotCard } from '../components/SlotCard';
import type { AuthUser } from '../services/authService';
import type { GameNotice, SlotBusyAction } from '../store/useGameStore';
import type { SaveSlotId, SaveSlotSummary } from '../types/saveSlot';

export interface SlotSelectPageProps {
  readonly user: AuthUser | null;
  readonly slots: readonly SaveSlotSummary[];
  readonly slotsLoading: boolean;
  readonly slotsError: string | null;
  readonly busySlotId: SaveSlotId | null;
  readonly busyAction: SlotBusyAction;
  readonly activeSlotId: SaveSlotId | null;
  readonly notice: GameNotice | null;
  readonly onBackHome: () => void;
  readonly onRefreshSlots: () => Promise<void>;
  readonly onNewChampionship: (slotId: SaveSlotId, seasonName: string) => void | Promise<void>;
  readonly onLoadSlot: (slotId: SaveSlotId) => Promise<void>;
  readonly onDeleteSlot: (slotId: SaveSlotId) => Promise<void>;
  readonly onClearNotice: () => void;
}

export function SlotSelectPage({
  user,
  slots,
  slotsLoading,
  slotsError,
  busySlotId,
  busyAction,
  activeSlotId,
  notice,
  onBackHome,
  onRefreshSlots,
  onNewChampionship,
  onLoadSlot,
  onDeleteSlot,
  onClearNotice,
}: SlotSelectPageProps) {
  return (
    <section aria-label="Save Slot Selection" className="space-y-6">
      <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-4 sm:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#E10600]"
        />
        <div className="min-w-0 space-y-1">
          <h2 className="text-lg font-extrabold italic tracking-tight text-[#F4F6FA]">
            Select Championship Save Slot
          </h2>
          <p className="break-words text-sm text-[#9BA5B7]">
            Signed in as{' '}
            <span className="font-semibold text-[#F4F6FA]">
              {user?.displayName ?? user?.email ?? 'Google Account'}
            </span>
            {user?.displayName && user.email ? ` (${user.email})` : ''}
          </p>
          {user && (
            <p className="break-all font-mono text-xs text-[#6E788B]">
              UID: {user.uid}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <ArrowLeft className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
            <span>Back</span>
          </button>

          <button
            type="button"
            disabled={slotsLoading || busySlotId !== null}
            onClick={() => void onRefreshSlots()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
          >
            <RefreshCw className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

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

      {slotsLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              aria-label={`Loading slot ${idx}`}
              className="h-80 animate-pulse rounded-2xl border border-[#242A36] bg-[#11141B] p-5"
            />
          ))}
        </div>
      ) : slotsError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E10600]/60 bg-[#E10600]/10 p-5 text-sm text-[#FFD4D2]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#E10600]" aria-hidden="true" />
            <div>
              <p className="font-semibold text-[#F4F6FA]">Failed to Load Save Slots</p>
              <p className="mt-0.5 text-[#F4B8B5]">{slotsError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onRefreshSlots()}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-[#E10600] px-4 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98]"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {slots.map((slot) => (
            <SlotCard
              key={slot.slotId}
              slot={slot}
              isActive={activeSlotId === slot.slotId}
              isBusy={busySlotId === slot.slotId}
              busyAction={busySlotId === slot.slotId ? busyAction : null}
              isAnySlotBusy={busySlotId !== null}
              onNewChampionship={onNewChampionship}
              onLoadSlot={onLoadSlot}
              onDeleteSlot={onDeleteSlot}
            />
          ))}
        </div>
      )}
    </section>
  );
}
