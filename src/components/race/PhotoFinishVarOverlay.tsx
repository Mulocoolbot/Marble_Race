import { CheckCircle2, ScanLine } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../../data/countries';
import type { PhotoFinishVarState } from '../../racing3d/cameraManager';
import type { CountryCode, FlagColors } from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';

export interface PhotoFinishVarOverlayProps {
  readonly varState: PhotoFinishVarState;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

export function PhotoFinishVarOverlay({
  varState,
  racerRoster,
}: PhotoFinishVarOverlayProps) {
  if (!varState.active) return null;

  const winnerCountry = COUNTRY_BY_CODE[varState.winnerCode];
  const runnerCountry = COUNTRY_BY_CODE[varState.runnerUpCode];
  const winnerName =
    racerRoster?.[varState.winnerCode] ?? winnerCountry?.name ?? varState.winnerCode;
  const runnerName =
    racerRoster?.[varState.runnerUpCode] ?? runnerCountry?.name ?? varState.runnerUpCode;
  const isConfirmed = varState.stage === 'winner_confirmed';

  return (
    <div
      data-testid="photo-finish-var-overlay"
      aria-live="assertive"
      className="pointer-events-none absolute inset-0 z-25 overflow-hidden"
    >
      {varState.freezeFrame && (
        <div
          data-testid="photo-finish-laser-line"
          style={{ left: `${varState.laserScreenXPercent.toFixed(2)}%` }}
          className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[#E10600] shadow-[0_0_12px_rgba(225,6,0,0.95)]"
        >
          <span className="absolute left-1/2 top-24 -translate-x-1/2 whitespace-nowrap rounded bg-[#E10600] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-widest text-white">
            FINISH LASER
          </span>
        </div>
      )}

      <div className="absolute inset-x-3 top-16 flex justify-center sm:top-16">
        <div
          data-testid="photo-finish-var-banner"
          className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2 shadow-lg ${
            isConfirmed
              ? 'border-emerald-400/80 bg-[#0A0C10]/95 text-[#F4F6FA]'
              : 'border-amber-400/80 bg-[#1B0B0D]/95 text-[#F4F6FA]'
          }`}
        >
          {isConfirmed ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <ScanLine className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          )}
          <span className="text-xs font-extrabold uppercase tracking-[0.14em]">
            {isConfirmed
              ? 'PHOTO FINISH • OFFICIAL WINNER CONFIRMED'
              : 'PHOTO FINISH • VAR REVIEW IN PROGRESS'}
          </span>
          <span className="tabular-nums rounded bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#0A0C10]">
            {varState.freezeFrame ? 'FREEZE FRAME' : `${varState.playbackSpeed.toFixed(1)}x SLOW-MO`}
          </span>
        </div>
      </div>

      <div
        data-testid="photo-finish-comparison-card"
        className="absolute bottom-24 left-1/2 w-[min(92vw,30rem)] -translate-x-1/2 rounded-2xl border border-[#E10600]/75 bg-[#0A0C10]/92 p-3.5 text-[#F4F6FA] shadow-2xl backdrop-blur-sm"
      >
        <div className="mb-2 flex items-center justify-between border-b border-[#242A36] pb-1.5">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-amber-300">
            Finish Line Timing Precision
          </span>
          <span className="tabular-nums font-mono text-xs font-extrabold text-[#FF7B76]">
            {varState.formattedGap}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-amber-400/60 bg-amber-400/10 px-2.5 py-2">
            <MarbleSwatch
              colors={winnerCountry?.flagColors ?? FALLBACK_COLORS}
              label={winnerCountry?.name ?? varState.winnerCode}
              code={varState.winnerCode}
              pattern={winnerCountry?.marblePattern}
              size={24}
            />
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase text-amber-300">
                P1 • {isConfirmed ? 'WINNER' : 'AHEAD'}
              </p>
              <p className="truncate text-xs font-bold">{winnerName}</p>
              <p className="font-mono text-[10px] text-[#9BA5B7]">{varState.winnerCode}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-[#2C3342] bg-[#141821] px-2.5 py-2">
            <MarbleSwatch
              colors={runnerCountry?.flagColors ?? FALLBACK_COLORS}
              label={runnerCountry?.name ?? varState.runnerUpCode}
              code={varState.runnerUpCode}
              pattern={runnerCountry?.marblePattern}
              size={24}
            />
            <div className="min-w-0">
              <p className="tabular-nums font-mono text-[10px] font-extrabold text-[#FF7B76]">
                P2 • {varState.formattedGap}
              </p>
              <p className="truncate text-xs font-bold">{runnerName}</p>
              <p className="font-mono text-[10px] text-[#9BA5B7]">{varState.runnerUpCode}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
