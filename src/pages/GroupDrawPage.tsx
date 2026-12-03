import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FastForward,
  RefreshCw,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import {
  playDrawCompleteFanfare,
  playDrawSlotReveal,
  playDrawStartTension,
} from '../audio/drawCeremonyAudio';
import { MarbleSwatch } from '../components/MarbleSwatch';
import { TopRightBackButton } from '../components/TopRightBackButton';
import { DrawGroupCard } from '../components/draw/DrawGroupCard';
import { COUNTRY_BY_CODE } from '../data/countries';
import { getRegionQualifierCount, REGIONS } from '../data/regions';
import type { GameNotice } from '../store/useGameStore';
import { SLOT_ID_TO_NUMBER, type SaveSlotId } from '../types/saveSlot';
import type {
  FlagColors,
  GroupDrawResult,
  RegionId,
} from '../types/tournament';

const FALLBACK_FLAG_COLORS: FlagColors = ['#D4D4D8', '#71717A'];
const POT_REVEAL_INTERVAL_MS = 75;

const ALL_REGIONS_REVEALED: Readonly<Record<RegionId, boolean>> = {
  africa: true,
  americas_oceania: true,
  asia: true,
  europe: true,
};

const NO_REGIONS_REVEALED: Readonly<Record<RegionId, boolean>> = {
  africa: false,
  americas_oceania: false,
  asia: false,
  europe: false,
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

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
  const [trackedDraw, setTrackedDraw] = useState<GroupDrawResult | null>(drawResult);
  const [trackedRegion, setTrackedRegion] = useState<RegionId>('africa');
  const [drawCycle, setDrawCycle] = useState(0);
  const [revealedRegions, setRevealedRegions] = useState<Readonly<Record<RegionId, boolean>>>(() =>
    drawResult ? ALL_REGIONS_REVEALED : NO_REGIONS_REVEALED,
  );
  const [revealedPotCount, setRevealedPotCount] = useState<number>(() =>
    drawResult ? 99 : 0,
  );
  const [activePotIndex, setActivePotIndex] = useState<number | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);

  const tensionPlayedDrawRef = useRef<GroupDrawResult | null>(drawResult);
  const timerRef = useRef<number | null>(null);

  const slotNumber = SLOT_ID_TO_NUMBER[slotId];
  const activeRegionConfig =
    REGIONS.find((region) => region.id === selectedRegion) ?? REGIONS[0];
  const activeGroups = useMemo(
    () => (drawResult ? drawResult.regions[selectedRegion] : []),
    [drawResult, selectedRegion],
  );
  const maxRegionPots = useMemo(
    () =>
      activeGroups.reduce(
        (maxLen, group) => Math.max(maxLen, group.countryCodes.length),
        0,
      ),
    [activeGroups],
  );

  if (trackedDraw !== drawResult) {
    setTrackedDraw(drawResult);
    setTrackedRegion(selectedRegion);
    setDrawCycle((prev) => prev + 1);
    if (!drawResult) {
      setRevealedRegions(NO_REGIONS_REVEALED);
      setRevealedPotCount(0);
      setActivePotIndex(null);
      setIsAnimating(false);
    } else if (prefersReducedMotion()) {
      setRevealedRegions(ALL_REGIONS_REVEALED);
      setRevealedPotCount(maxRegionPots);
      setActivePotIndex(null);
      setIsAnimating(false);
    } else {
      setRevealedRegions(NO_REGIONS_REVEALED);
      setRevealedPotCount(1);
      setActivePotIndex(0);
      setIsAnimating(maxRegionPots > 1);
    }
  } else if (trackedRegion !== selectedRegion) {
    setTrackedRegion(selectedRegion);
    if (drawResult) {
      if (revealedRegions[selectedRegion] || prefersReducedMotion() || maxRegionPots <= 1) {
        setRevealedRegions((prev) => ({ ...prev, [selectedRegion]: true }));
        setRevealedPotCount(maxRegionPots);
        setActivePotIndex(null);
        setIsAnimating(false);
      } else {
        setRevealedPotCount(1);
        setActivePotIndex(0);
        setIsAnimating(true);
      }
    }
  }

  const clearCeremonyTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    clearCeremonyTimer();

    if (!drawResult || !isAnimating || maxRegionPots <= 1) {
      return;
    }

    let cancelled = false;
    if (tensionPlayedDrawRef.current !== drawResult) {
      tensionPlayedDrawRef.current = drawResult;
      playDrawStartTension();
    }
    playDrawSlotReveal(0);

    let currentPot = 1;
    timerRef.current = window.setInterval(() => {
      if (cancelled) {
        clearCeremonyTimer();
        return;
      }

      currentPot += 1;
      const nextPotIndex = currentPot - 1;
      setRevealedPotCount(currentPot);
      setActivePotIndex(nextPotIndex);
      playDrawSlotReveal(nextPotIndex);

      if (currentPot >= maxRegionPots) {
        clearCeremonyTimer();
        setRevealedRegions((prev) => ({ ...prev, [selectedRegion]: true }));
        setActivePotIndex(null);
        setIsAnimating(false);
        playDrawCompleteFanfare();
      }
    }, POT_REVEAL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearCeremonyTimer();
    };
  }, [drawResult, isAnimating, maxRegionPots, selectedRegion]);

  const handleReDraw = () => {
    clearCeremonyTimer();
    onRunDraw();
  };

  const handleCancel = () => {
    clearCeremonyTimer();
    onCancel();
  };

  const handleSkipReveal = () => {
    clearCeremonyTimer();
    setRevealedRegions(ALL_REGIONS_REVEALED);
    setRevealedPotCount(maxRegionPots);
    setActivePotIndex(null);
    setIsAnimating(false);
    playDrawCompleteFanfare();
  };

  const handleConfirm = async () => {
    clearCeremonyTimer();
    setRevealedRegions(ALL_REGIONS_REVEALED);
    setRevealedPotCount(maxRegionPots);
    setActivePotIndex(null);
    setIsAnimating(false);
    await onConfirmAndSave();
  };

  const spotlightCountries = useMemo(() => {
    if (!isAnimating || activePotIndex === null) return [];
    return activeGroups
      .map((group) => {
        const code = group.countryCodes[activePotIndex];
        if (!code) return null;
        return {
          groupLabel: group.label,
          code,
          country: COUNTRY_BY_CODE[code],
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [activeGroups, activePotIndex, isAnimating]);

  const effectiveRevealedPotCount = revealedRegions[selectedRegion]
    ? maxRegionPots
    : revealedPotCount;

  return (
    <section aria-label="Random Group Draw Event" className="space-y-6">
      <div className="relative flex flex-wrap items-start justify-between gap-4 overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
        />
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-1 text-xs font-bold text-white">
              <span>Slot {slotNumber}</span>
            </span>
            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9BA5B7]">
              {seasonName}
            </span>
          </div>
          <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA] sm:text-2xl">
            Official Group Draw
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {drawResult !== null && (
            <>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleReDraw}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C3342] bg-[#171B24] px-4 text-sm font-semibold text-[#F4F6FA] transition-all duration-150 ease-out hover:bg-[#1E2430] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                <RefreshCw className="h-4 w-4 text-[#9BA5B7]" aria-hidden="true" />
                <span>Re-Draw</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleConfirm()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>{isSaving ? 'Saving...' : 'Confirm & Enter Championship'}</span>
              </button>
            </>
          )}

          <TopRightBackButton label="Back" disabled={isSaving} onClick={handleCancel} />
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

      <div
        role="tablist"
        aria-label="Group Draw Region Tabs"
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-3"
      >
        {REGIONS.map((region) => {
          const isSelected = region.id === selectedRegion;
          const regionComplete = drawResult !== null && revealedRegions[region.id];
          return (
            <button
              key={region.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedRegion(region.id)}
              className={`flex min-h-[44px] flex-col items-start justify-between rounded-2xl border p-4 text-left transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
                isSelected
                  ? 'border-[#E10600] bg-[#171B24] shadow-[0_0_18px_rgba(225,6,0,0.16)]'
                  : 'border-[#242A36] bg-[#11141B] hover:border-[#343D4E] hover:bg-[#151923]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#F4F6FA]">{region.displayName}</span>
                <span
                  className={`tabular-nums inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold ${
                    isSelected
                      ? 'bg-[#E10600] text-white'
                      : regionComplete
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-[#0D1016] text-[#9BA5B7]'
                  }`}
                >
                  {regionComplete && !isSelected && (
                    <Check className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{region.expectedCount}</span>
                </span>
              </div>
              <span className="tabular-nums mt-1.5 text-xs text-[#9BA5B7]">
                Groups: {region.groupSizes.join(' / ')} • Qualifiers: {getRegionQualifierCount(region)}
              </span>
            </button>
          );
        })}
      </div>

      {drawResult === null ? (
        <div className="relative overflow-hidden rounded-2xl border border-[#2C3342] bg-[#11141B] px-6 py-14 text-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#E10600] via-[#F59E0B] to-[#E10600]"
          />
          <div className="mx-auto flex max-w-md flex-col items-center gap-6">
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-[#E10600]/50 bg-[#0D1016] shadow-[0_0_32px_rgba(225,6,0,0.22)]">
              <Sparkles className="h-8 w-8 text-[#F59E0B]" aria-hidden="true" />
            </div>

            <h3 className="text-2xl font-extrabold italic uppercase tracking-tight text-[#F4F6FA]">
              Championship Pot Allocation
            </h3>

            <button
              type="button"
              onClick={onRunDraw}
              className="mgp-skew-pill inline-flex min-h-[52px] items-center bg-[#E10600] px-8 text-base font-extrabold italic uppercase tracking-wider text-white shadow-[0_0_24px_rgba(225,6,0,0.38)] transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <span className="inline-flex items-center gap-2.5">
                <Shuffle className="h-5 w-5" aria-hidden="true" />
                <span>Run Draw</span>
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {isAnimating && (
            <div
              data-testid="draw-ceremony-spotlight"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F59E0B]/50 bg-[#171B24] px-4 py-3 shadow-[0_0_24px_rgba(225,6,0,0.18)]"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-2 rounded-lg bg-[#E10600] px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                  <span aria-hidden="true" className="mgp-rec-dot h-2 w-2 rounded-full bg-white" />
                  <span>LIVE DRAW</span>
                </span>
                <span className="tabular-nums text-xs font-bold uppercase tracking-wider text-[#FBBF24]">
                  {activeRegionConfig.displayName} • POT {(activePotIndex ?? 0) + 1} / {maxRegionPots}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  {spotlightCountries.map(({ groupLabel, code, country }) => (
                    <span
                      key={`${groupLabel}-${code}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#0D1016] px-2.5 py-1 text-xs font-bold text-[#F4F6FA]"
                    >
                      <MarbleSwatch
                        colors={country?.flagColors ?? FALLBACK_FLAG_COLORS}
                        label={country?.name ?? code}
                        code={code}
                        pattern={country?.marblePattern}
                        size={16}
                      />
                      <span className="font-mono">{code}</span>
                      <span className="text-[#F59E0B]">→ {groupLabel}</span>
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSkipReveal}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#2C3342] bg-[#0D1016] px-3 text-xs font-bold uppercase tracking-wider text-[#F4F6FA] transition-all duration-150 ease-out hover:border-[#E10600]/60 hover:bg-[#1E2430] active:scale-[0.98]"
              >
                <FastForward className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
                <span>Skip Reveal</span>
              </button>
            </div>
          )}

          <div
            className={`grid grid-cols-1 gap-4 md:grid-cols-2 ${
              activeGroups.length === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'
            }`}
          >
            {activeGroups.map((group) => (
              <DrawGroupCard
                key={group.id}
                regionDisplayName={activeRegionConfig.displayName}
                group={group}
                revealedPotCount={effectiveRevealedPotCount}
                activePotIndex={activePotIndex}
                isAnimating={isAnimating}
                drawKey={`${drawCycle}:${drawResult.seed}:${drawResult.drawnAt}`}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
