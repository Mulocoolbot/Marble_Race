import { Crown } from 'lucide-react';
import { MarbleSwatch } from '../MarbleSwatch';
import { getStaggerOffsetClass, type ResolvedGridSlot } from './startingGridHelpers';

export interface StartingGridCardProps {
  readonly slot: ResolvedGridSlot;
}

export function StartingGridCard({ slot }: StartingGridCardProps) {
  const staggerClass = getStaggerOffsetClass(slot.gridPosition);
  const cardSurface = slot.isPole
    ? 'border-amber-400/80 bg-[#1B160D]/95 shadow-[0_8px_24px_rgba(245,158,11,0.18)]'
    : slot.gridPosition <= 3
      ? 'border-[#E10600]/60 bg-[#151821]/95'
      : slot.isDnf
        ? 'border-[#242A36] bg-[#0D1016]/85 opacity-75'
        : 'border-[#2C3342] bg-[#11141B]/95';

  const badgeClass = slot.isPole
    ? 'bg-amber-400 text-[#0A0C10]'
    : slot.gridPosition <= 3
      ? 'bg-[#E10600] text-white'
      : slot.isDnf
        ? 'bg-[#2C181C] text-[#FF7B76]'
        : 'bg-[#1D2330] text-[#F4F6FA]';

  return (
    <li
      data-testid={`starting-grid-slot-p${slot.gridPosition}`}
      className={`rounded-xl border px-3 py-2.5 transition-transform duration-150 ${cardSurface} ${staggerClass}`}
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`mgp-skew-pill inline-flex h-7 w-10 shrink-0 items-center justify-center text-xs font-extrabold ${badgeClass}`}
          >
            <span className="tabular-nums">P{slot.gridPosition}</span>
          </span>
          <MarbleSwatch
            colors={slot.flagColors}
            label={slot.countryName}
            code={slot.code}
            pattern={slot.marblePattern}
            size={28}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold text-[#F4F6FA]">{slot.racerName}</span>
              <span className="font-mono text-[11px] font-bold text-[#9BA5B7]">{slot.code}</span>
            </div>
            <p className="truncate text-[11px] text-[#9BA5B7]">{slot.countryName}</p>
          </div>
        </div>

        <div className="shrink-0 text-right">
          {slot.isPole ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-400/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
              <Crown className="h-3 w-3" aria-hidden="true" />
              <span>POLE POSITION</span>
            </span>
          ) : (
            <span
              className={`tabular-nums font-mono text-[11px] font-bold ${
                slot.isDnf ? 'text-[#FF7B76]' : 'text-[#9BA5B7]'
              }`}
            >
              {slot.formattedGap}
            </span>
          )}
          <p className="tabular-nums mt-0.5 font-mono text-xs font-extrabold text-[#F4F6FA]">
            {slot.formattedTime}
          </p>
        </div>
      </div>
    </li>
  );
}
