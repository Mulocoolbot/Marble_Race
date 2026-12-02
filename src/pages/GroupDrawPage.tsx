import { memo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  RefreshCw,
  Shuffle,
  X,
} from 'lucide-react';
import { MarbleSwatch } from '../components/MarbleSwatch';
import { COUNTRY_BY_CODE } from '../data/countries';
import { getRegionQualifierCount, REGIONS } from '../data/regions';
import type { GameNotice } from '../store/useGameStore';
import { SLOT_ID_TO_NUMBER, type SaveSlotId } from '../types/saveSlot';
import type {
  FlagColors,
  GroupDrawResult,
  RegionalGroup,
  RegionId,
} from '../types/tournament';

const FALLBACK_FLAG_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

interface RegionGroupCardProps {
  readonly regionDisplayName: string;
  readonly group: RegionalGroup;
}

const RegionGroupCard = memo(function RegionGroupCard({
  regionDisplayName,
  group,
}: RegionGroupCardProps) {
  return (
    <article
      aria-label={`${regionDisplayName} Grup ${group.label}`}
      className="flex flex-col rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200/80 pb-3">
        <div>
          <h3 className="text-base font-bold tracking-tight text-zinc-900">Grup {group.label}</h3>
          <p className="tabular-nums text-xs text-zinc-500">
            {group.gridSize} Negara • Top {group.qualifiersCount} Lolos
          </p>
        </div>
        <span className="tabular-nums rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-bold text-zinc-800">
          {group.countryCodes.length}
        </span>
      </div>

      <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {group.countryCodes.map((code, index) => {
          const country = COUNTRY_BY_CODE[code];
          const name = country?.name ?? code;
          const colors = country?.flagColors ?? FALLBACK_FLAG_COLORS;
          return (
            <li
              key={code}
              className="flex items-center justify-between gap-2.5 rounded-xl border border-zinc-200/70 bg-[#FAFAFA] px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="tabular-nums w-5 text-xs font-medium text-zinc-400">
                  {index + 1}
                </span>
                <MarbleSwatch colors={colors} label={name} size={24} />
                <span className="truncate text-sm font-medium text-zinc-900">{name}</span>
              </div>
              <span className="shrink-0 font-mono text-xs font-semibold text-zinc-600">{code}</span>
            </li>
          );
        })}
      </ol>
    </article>
  );
});

export interface GroupDrawPageProps {
  readonly slotId: SaveSlotId;
  readonly seasonName: string;
  readonly drawResult: GroupDrawResult | null;
  readonly isSaving: boolean;
  readonly notice: GameNotice | null;
  readonly onRunDraw: () => void;
  readonly onConfirmAndSave: () => Promise<void>;
  readonly onCancel: () => void;
  readonly onClearNotice: () => void;
}

export function GroupDrawPage({
  slotId,
  seasonName,
  drawResult,
  isSaving,
  notice,
  onRunDraw,
  onConfirmAndSave,
  onCancel,
  onClearNotice,
}: GroupDrawPageProps) {
  const [selectedRegion, setSelectedRegion] = useState<RegionId>('africa');
  const slotNumber = SLOT_ID_TO_NUMBER[slotId];
  const activeRegionConfig =
    REGIONS.find((region) => region.id === selectedRegion) ?? REGIONS[0];
  const activeGroups = drawResult ? drawResult.regions[selectedRegion] : [];

  return (
    <section aria-label="Event Undian Grup Acak" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
              Slot {slotNumber}
            </span>
            <span className="text-xs font-medium text-zinc-500">
              195 Negara • 4 Region Kualifikasi
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-zinc-900">
            Undian Grup Acak — {seasonName}
          </h2>
          <p className="max-w-[65ch] text-sm text-zinc-600">
            Jalankan pengacakan grup regional sebelum mengunci jadwal 33 balapan Fase Grup dan
            menyimpannya ke Cloud Firestore.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-medium text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Save Slots</span>
          </button>

          {drawResult === null ? (
            <button
              type="button"
              disabled={isSaving}
              onClick={onRunDraw}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              <Shuffle className="h-4 w-4" aria-hidden="true" />
              <span>Run Random Group Draw</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isSaving}
                onClick={onRunDraw}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-200/80 bg-[#FAFAFA] px-4 text-sm font-semibold text-zinc-800 transition-all duration-150 ease-out hover:bg-zinc-100 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                <RefreshCw className="h-4 w-4 text-zinc-600" aria-hidden="true" />
                <span>Re-Draw</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void onConfirmAndSave()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>{isSaving ? 'Menyimpan...' : 'Confirm & Save to Slot'}</span>
              </button>
            </>
          )}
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
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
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

      <div
        role="tablist"
        aria-label="Tab Region Undian Grup"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {REGIONS.map((region) => {
          const isSelected = region.id === selectedRegion;
          return (
            <button
              key={region.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedRegion(region.id)}
              className={`flex min-h-[44px] flex-col items-start justify-between rounded-2xl border p-4 text-left transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 ${
                isSelected
                  ? 'border-red-600 bg-white shadow-[0_1px_2px_rgba(220,38,38,0.12)]'
                  : 'border-zinc-200/80 bg-white hover:bg-zinc-50'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-900">{region.displayName}</span>
                <span
                  className={`tabular-nums rounded-lg px-2 py-0.5 text-xs font-bold ${
                    isSelected ? 'bg-red-50 text-red-700' : 'bg-zinc-100 text-zinc-700'
                  }`}
                >
                  {region.expectedCount}
                </span>
              </div>
              <span className="tabular-nums mt-1.5 text-xs text-zinc-500">
                Grup: {region.groupSizes.join(' / ')} • Lolos {getRegionQualifierCount(region)}
              </span>
            </button>
          );
        })}
      </div>

      {drawResult === null ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="mx-auto max-w-xl space-y-4">
            <h3 className="text-lg font-bold tracking-tight text-zinc-900">
              Siap Mengundi 195 Negara ke 11 Grup Regional
            </h3>
            <p className="text-sm leading-relaxed text-zinc-600">
              Pembagian resmi: Afrika (18/18/18), Americas &amp; Oseania (17/16/16), Asia
              (16/16/16), dan Eropa (22/22). Anda dapat mengundi ulang sepuasnya sebelum menyimpan
              ke Slot {slotNumber}.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onRunDraw}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-6 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-red-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
                <span>Run Random Group Draw</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 bg-white px-4 py-3 text-xs text-zinc-600">
            <span>
              Region aktif:{' '}
              <strong className="font-semibold text-zinc-900">
                {activeRegionConfig.displayName}
              </strong>{' '}
              ({activeRegionConfig.expectedCount} negara dibagi menjadi{' '}
              <span className="tabular-nums font-semibold text-zinc-900">
                {activeRegionConfig.groupSizes.join('/')}
              </span>
              )
            </span>
            <span>
              {activeRegionConfig.hasFastestLapBonus
                ? 'Kuota Lolos: Top 7 per grup + 1 bonus Fastest Lap regional (22 total)'
                : `Kuota Lolos: ${activeRegionConfig.qualifiersPerGroup.join('/')} per grup (${getRegionQualifierCount(activeRegionConfig)} total)`}
            </span>
          </div>

          <div
            className={`grid grid-cols-1 gap-4 ${
              activeGroups.length === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'
            }`}
          >
            {activeGroups.map((group) => (
              <RegionGroupCard
                key={group.id}
                regionDisplayName={activeRegionConfig.displayName}
                group={group}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
