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
    <section aria-label="Pemilihan Save Slot" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="space-y-1">
          <h2 className="text-lg font-bold tracking-tight text-zinc-900">
            Pilih Save Slot Championship
          </h2>
          <p className="text-sm text-zinc-600">
            Terhubung sebagai{' '}
            <span className="font-semibold text-zinc-900">
              {user?.displayName ?? user?.email ?? 'Akun Google'}
            </span>
            {user?.displayName && user.email ? ` (${user.email})` : ''}
          </p>
          {user && (
            <p className="font-mono text-xs text-zinc-500">
              UID: {user.uid}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-medium text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali</span>
          </button>

          <button
            type="button"
            disabled={slotsLoading || busySlotId !== null}
            onClick={() => void onRefreshSlots()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-medium text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4 text-zinc-500" aria-hidden="true" />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            notice.kind === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-zinc-200/80 bg-white text-zinc-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {notice.kind === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={onClearNotice}
            aria-label="Tutup notifikasi"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {slotsLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              aria-label={`Memuat slot ${idx}`}
              className="h-80 animate-pulse rounded-2xl border border-zinc-200/80 bg-white p-5"
            />
          ))}
        </div>
      ) : slotsError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p className="font-semibold">Gagal Memuat Save Slot</p>
              <p className="mt-0.5 text-red-800">{slotsError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onRefreshSlots()}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700"
          >
            Coba Muat Ulang
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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
