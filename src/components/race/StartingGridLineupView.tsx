import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Crown, Flag } from 'lucide-react';
import {
  DEFAULT_TRANSITION_MAX_WAIT_MS,
  DEFAULT_TRANSITION_MIN_BUFFER_MS,
  getGlobalCommentatorController,
  type CommentatorState,
} from '../../audio/commentatorEngine';
import type { QualifyingEntrySnapshot } from '../../racing3d/raceController';
import type { TrackBlueprint } from '../../racing3d/trackTypes';
import type { CountryCode } from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';
import { LiveSubtitleBar } from './LiveSubtitleBar';
import { StartingGridCard } from './StartingGridCard';
import { resolveGridSlots } from './startingGridHelpers';

export interface StartingGridLineupViewProps {
  readonly entries: readonly QualifyingEntrySnapshot[];
  readonly track: TrackBlueprint;
  readonly totalLaps?: number;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly commentary?: CommentatorState | null;
  readonly muted?: boolean;
  readonly isLoading?: boolean;
  readonly errorMessage?: string | null;
  readonly autoAdvanceMs?: number | null;
  readonly onBeforeAutoAdvance?: () => Promise<void>;
  readonly onContinueToMainRace: () => void;
  readonly onRetryLoad?: () => void;
}

export function StartingGridLineupView({
  entries,
  track,
  totalLaps = 10,
  racerRoster,
  commentary = null,
  muted = false,
  isLoading = false,
  errorMessage = null,
  autoAdvanceMs = 7500,
  onBeforeAutoAdvance,
  onContinueToMainRace,
  onRetryLoad,
}: StartingGridLineupViewProps) {
  const slots = useMemo(() => resolveGridSlots(entries, racerRoster), [entries, racerRoster]);
  const poleSlot = slots[0] ?? null;
  const [globalCommentary, setGlobalCommentary] = useState<CommentatorState>(() =>
    getGlobalCommentatorController().getState(),
  );
  const [remainingSec, setRemainingSec] = useState<number>(() =>
    autoAdvanceMs && autoAdvanceMs > 0 ? Math.ceil(autoAdvanceMs / 1000) : 0,
  );

  useEffect(() => {
    if (commentary !== null) return undefined;
    return getGlobalCommentatorController().subscribe(setGlobalCommentary);
  }, [commentary]);

  const activeCommentary = commentary ?? (globalCommentary.currentLine ? globalCommentary : null);

  useEffect(() => {
    if (!autoAdvanceMs || autoAdvanceMs <= 0 || isLoading || errorMessage || slots.length === 0) {
      return undefined;
    }
    let cancelled = false;
    const deadline = Date.now() + autoAdvanceMs;
    const tick = window.setInterval(() => {
      setRemainingSec(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 250);
    const done = window.setTimeout(() => {
      const guard = onBeforeAutoAdvance
        ? onBeforeAutoAdvance()
        : getGlobalCommentatorController().waitForCurrentUtteranceToFinish({
            minBufferMs: DEFAULT_TRANSITION_MIN_BUFFER_MS,
            maxWaitMs: DEFAULT_TRANSITION_MAX_WAIT_MS,
          });
      void guard
        .catch(() => undefined)
        .then(() => {
          if (!cancelled) {
            onContinueToMainRace();
          }
        });
    }, autoAdvanceMs);
    return () => {
      cancelled = true;
      window.clearInterval(tick);
      window.clearTimeout(done);
    };
  }, [autoAdvanceMs, errorMessage, isLoading, onBeforeAutoAdvance, onContinueToMainRace, slots.length]);

  return (
    <section
      aria-label="Official Starting Grid Line-Up"
      data-testid="starting-grid-lineup-view"
      className="fixed inset-0 z-30 flex flex-col overflow-y-auto bg-[#090B10]/96 px-4 py-5 text-[#F4F6FA] backdrop-blur-md sm:px-6 sm:py-6"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5">
        <header className="relative overflow-hidden rounded-2xl border border-[#2C3342] bg-[#11141B] p-4 sm:p-5">
          <div aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-[#E10600]" />
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                  <span>Official Starting Grid</span>
                </span>
                <span className="tabular-nums inline-flex items-center gap-1.5 rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-xs font-bold text-[#F4F6FA]">
                  <Flag className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
                  <span>{totalLaps}-Lap Main Race</span>
                </span>
                {autoAdvanceMs && autoAdvanceMs > 0 && !isLoading && !errorMessage && slots.length > 0 && (
                  <span className="tabular-nums rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-bold text-amber-300">
                    Lights Out in {remainingSec}s
                  </span>
                )}
              </div>
              <h2 className="text-xl font-extrabold italic tracking-tight text-balance sm:text-2xl">
                {track.name} — Grid Line-Up
              </h2>
              <p className="text-xs text-[#9BA5B7]">
                {track.hostLocation} • Staggered Formation set by 1-Lap Solo Qualifying
              </p>
            </div>

            <button
              type="button"
              onClick={onContinueToMainRace}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              <span>Continue to Main Race</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {isLoading ? (
          <div data-testid="starting-grid-loading" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, idx) => (
              <div
                key={idx}
                className="h-16 animate-pulse rounded-xl border border-[#242A36] bg-[#141821]"
              />
            ))}
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center rounded-2xl border border-[#E10600]/45 bg-[#191116] p-8 text-center"
          >
            <AlertTriangle className="h-7 w-7 text-[#E10600]" aria-hidden="true" />
            <p className="mt-2 text-sm font-bold">Unable to load Starting Grid telemetry</p>
            <p className="mt-1 text-xs text-[#9BA5B7]">{errorMessage}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {onRetryLoad && (
                <button
                  type="button"
                  onClick={onRetryLoad}
                  className="min-h-[44px] rounded-xl border border-[#343D4E] bg-[#171B24] px-4 text-xs font-bold text-white transition-all duration-150 hover:bg-[#222836] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[#E10600]"
                >
                  Retry Telemetry
                </button>
              )}
              <button
                type="button"
                onClick={onContinueToMainRace}
                className="min-h-[44px] rounded-xl bg-[#E10600] px-4 text-xs font-bold text-white transition-all duration-150 hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[#E10600]"
              >
                Proceed to Grid Start
              </button>
            </div>
          </div>
        ) : slots.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#2C3342] bg-[#11141B] p-8 text-center">
            <p className="text-sm font-bold">No qualifying grid entries recorded yet</p>
            <p className="mt-1 text-xs text-[#9BA5B7]">
              Continue to assemble racers on the starting grid for the {totalLaps}-lap race.
            </p>
            <button
              type="button"
              onClick={onContinueToMainRace}
              className="mt-4 min-h-[44px] rounded-xl bg-[#E10600] px-5 text-xs font-bold text-white transition-all duration-150 hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[#E10600]"
            >
              Continue to Main Race
            </button>
          </div>
        ) : (
          <>
            {poleSlot && (
              <div
                data-testid="pole-position-spotlight"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/70 bg-[#1B160D] px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <span className="mgp-skew-pill inline-flex bg-amber-400 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-[#0A0C10]">
                    <span className="inline-flex items-center gap-1.5">
                      <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pole Position • P1</span>
                    </span>
                  </span>
                  <MarbleSwatch
                    colors={poleSlot.flagColors}
                    label={poleSlot.countryName}
                    code={poleSlot.code}
                    pattern={poleSlot.marblePattern}
                    size={32}
                  />
                  <div>
                    <p className="text-base font-extrabold text-[#F4F6FA]">
                      {poleSlot.racerName} <span className="font-mono text-xs text-amber-300">{poleSlot.code}</span>
                    </p>
                    <p className="text-xs text-[#9BA5B7]">{poleSlot.countryName}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    Qualifying Benchmark
                  </p>
                  <p className="tabular-nums font-mono text-lg font-extrabold text-amber-200">
                    {poleSlot.formattedTime}
                  </p>
                </div>
              </div>
            )}

            <ol
              aria-label="Staggered Starting Grid Formation"
              className="grid gap-3 pb-6 sm:grid-cols-2 lg:grid-cols-3"
            >
              {slots.map((slot) => (
                <StartingGridCard key={slot.code} slot={slot} />
              ))}
            </ol>
          </>
        )}

        {activeCommentary && (
          <div className="mt-auto pt-2">
            <LiveSubtitleBar commentary={activeCommentary} activePov="trackside" muted={muted} />
          </div>
        )}
      </div>
    </section>
  );
}
