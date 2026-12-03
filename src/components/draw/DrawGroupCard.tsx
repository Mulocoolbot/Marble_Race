import { memo } from 'react';
import { MarbleSwatch } from '../MarbleSwatch';
import { COUNTRY_BY_CODE } from '../../data/countries';
import type { FlagColors, RegionalGroup } from '../../types/tournament';

const FALLBACK_FLAG_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

export interface DrawGroupCardProps {
  readonly regionDisplayName: string;
  readonly group: RegionalGroup;
  readonly revealedPotCount: number;
  readonly activePotIndex: number | null;
  readonly isAnimating: boolean;
  readonly drawKey?: string;
}

export const DrawGroupCard = memo(function DrawGroupCard({
  regionDisplayName,
  group,
  revealedPotCount,
  activePotIndex,
  isAnimating,
  drawKey = 'draw',
}: DrawGroupCardProps) {
  const visibleCount = Math.min(revealedPotCount, group.countryCodes.length);

  return (
    <article
      aria-label={`${regionDisplayName} Group ${group.label}`}
      className="relative flex flex-col overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-5"
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-0.5 transition-colors duration-150 ${
          isAnimating && activePotIndex !== null && activePotIndex < group.countryCodes.length
            ? 'bg-gradient-to-r from-[#E10600] via-[#F59E0B] to-[#E10600]'
            : 'bg-[#242A36]'
        }`}
      />

      <div className="flex items-center justify-between gap-2 border-b border-[#242A36] pb-3">
        <div>
          <h3 className="text-base font-extrabold italic tracking-tight text-[#F4F6FA]">
            Group {group.label}
          </h3>
          <p className="tabular-nums text-xs text-[#9BA5B7]">
            {group.gridSize} Countries • Top {group.qualifiersCount} Advance
          </p>
        </div>
        <span className="mgp-skew-pill inline-flex bg-[#171B24] px-2.5 py-1 text-xs font-bold text-[#F4F6FA] ring-1 ring-[#2C3342]">
          <span className="tabular-nums">
            {visibleCount}/{group.countryCodes.length}
          </span>
        </span>
      </div>

      <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {group.countryCodes.map((code, index) => {
          const isRevealed = index < visibleCount;
          if (!isRevealed) {
            return (
              <li
                key={`${drawKey}-pot-${group.id}-${index}`}
                data-reveal-state="pending"
                className="flex items-center justify-between gap-2.5 rounded-xl border border-dashed border-[#242A36] bg-[#0B0E14] px-3 py-2 text-[#6E788B]"
              >
                <div className="flex items-center gap-2.5">
                  <span className="tabular-nums w-5 text-xs font-bold">{index + 1}</span>
                  <span
                    aria-hidden="true"
                    className="h-6 w-6 rounded-full border border-[#242A36] bg-[#11141B]"
                  />
                  <span className="h-2.5 w-24 rounded bg-[#171B24]" />
                </div>
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#6E788B]">
                  POT {index + 1}
                </span>
              </li>
            );
          }

          const country = COUNTRY_BY_CODE[code];
          const name = country?.name ?? code;
          const colors = country?.flagColors ?? FALLBACK_FLAG_COLORS;
          const isActiveReveal = isAnimating && activePotIndex === index;
          const isGoldTier = index === 0 || index < Math.min(3, group.qualifiersCount);

          const rowToneClass = isActiveReveal
            ? isGoldTier
              ? 'mgp-draw-flash-gold border-[#F59E0B] bg-[#F59E0B]/15 ring-1 ring-[#F59E0B]/40'
              : 'mgp-draw-flash-red border-[#E10600] bg-[#E10600]/15 ring-1 ring-[#E10600]/40'
            : index < group.qualifiersCount
              ? 'border-[#1E2430] border-l-2 border-l-emerald-500/70 bg-[#0D1016]'
              : 'border-[#1E2430] bg-[#0D1016]';

          return (
            <li
              key={`${drawKey}-${group.id}-${code}`}
              data-reveal-state={isActiveReveal ? 'active' : 'revealed'}
              className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 transition-colors duration-150 ${rowToneClass}`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`tabular-nums w-5 text-xs font-bold ${
                    isActiveReveal
                      ? isGoldTier
                        ? 'text-[#FBBF24]'
                        : 'text-[#FF6B66]'
                      : 'text-[#6E788B]'
                  }`}
                >
                  {index + 1}
                </span>
                <MarbleSwatch
                  colors={colors}
                  label={name}
                  code={code}
                  pattern={country?.marblePattern}
                  size={24}
                />
                <span className="truncate text-sm font-medium text-[#F4F6FA]">{name}</span>
              </div>
              <span
                className={`shrink-0 font-mono text-xs font-bold ${
                  isActiveReveal
                    ? isGoldTier
                      ? 'text-[#FDE68A]'
                      : 'text-[#FFD4D2]'
                    : 'text-[#9BA5B7]'
                }`}
              >
                {code}
              </span>
            </li>
          );
        })}
      </ol>
    </article>
  );
});
