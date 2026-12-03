import { Award, Medal, Trophy } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../../data/countries';
import { sortMedalTally, type NationMedalEntry } from '../../types/career';
import type { FlagColors } from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';

export interface NationMedalTallyTabProps {
  readonly medalTally: Readonly<Record<string, NationMedalEntry>>;
  readonly onGoToChampionships: () => void;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

export function NationMedalTallyTab({
  medalTally,
  onGoToChampionships,
}: NationMedalTallyTabProps) {
  const rows = sortMedalTally(medalTally);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#343D4E] bg-[#11141B] px-6 py-12 text-center">
        <Award className="h-9 w-9 text-[#E10600]" aria-hidden="true" />
        <h3 className="mt-3 text-lg font-extrabold italic tracking-tight text-[#F4F6FA]">
          No Nation Medals Recorded Yet
        </h3>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#9BA5B7]">
          World Championship podium finishes award Gold (#1), Silver (#2), and Bronze (#3) medals
          to each nation&apos;s permanent career tally.
        </p>
        <button
          type="button"
          onClick={onGoToChampionships}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
        >
          <Trophy className="h-4 w-4" aria-hidden="true" />
          <span>Start a Season</span>
        </button>
      </div>
    );
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242A36] bg-[#0D1016] px-4 py-3 sm:px-5 sm:py-3.5">
        <div className="flex items-center gap-2">
          <Medal className="h-4 w-4 text-[#E10600]" aria-hidden="true" />
          <h3 className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#F4F6FA] sm:text-sm">
            All-Time Nation Medal Standings
          </h3>
        </div>
        <span className="tabular-nums text-xs text-[#9BA5B7]">
          Ranked by Gold → Silver → Bronze
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-[#242A36] bg-[#0D1016] text-[11px] font-bold uppercase tracking-wider text-[#9BA5B7] sm:text-xs">
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 sm:px-4 sm:py-3">
                Rank
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 sm:px-4 sm:py-3">
                Nation
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 text-right text-amber-300 sm:px-4 sm:py-3">
                Gold
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 text-right text-slate-300 sm:px-4 sm:py-3">
                Silver
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 text-right text-orange-300 sm:px-4 sm:py-3">
                Bronze
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 text-right sm:px-4 sm:py-3">
                Total
              </th>
              <th scope="col" className="whitespace-nowrap px-2.5 py-2.5 text-right sm:px-4 sm:py-3">
                Titles
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1D2330]">
            {rows.map((entry, idx) => {
              const country = COUNTRY_BY_CODE[entry.countryCode];
              const countryName = country?.name ?? entry.countryCode;
              const totalMedals = entry.gold + entry.silver + entry.bronze;

              return (
                <tr
                  key={entry.countryCode}
                  className={idx === 0 ? 'border-l-2 border-l-[#E10600] bg-[#171B24]/60' : 'bg-[#11141B]'}
                >
                  <td className="tabular-nums whitespace-nowrap px-2.5 py-2.5 font-extrabold text-[#F4F6FA] sm:px-4 sm:py-3">
                    #{idx + 1}
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 sm:py-3">
                    <div className="flex items-center gap-2.5 sm:gap-3">
                      <MarbleSwatch
                        colors={country?.flagColors ?? FALLBACK_COLORS}
                        label={countryName}
                        code={entry.countryCode}
                        pattern={country?.marblePattern}
                        size={28}
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#F4F6FA]">{countryName}</p>
                        <p className="font-mono text-xs text-[#9BA5B7]">{entry.countryCode}</p>
                      </div>
                    </div>
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-2.5 py-2.5 text-right font-extrabold text-amber-300 sm:px-4 sm:py-3">
                    {entry.gold}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-2.5 py-2.5 text-right font-bold text-slate-200 sm:px-4 sm:py-3">
                    {entry.silver}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-2.5 py-2.5 text-right font-bold text-orange-300 sm:px-4 sm:py-3">
                    {entry.bronze}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-2.5 py-2.5 text-right font-semibold text-[#F4F6FA] sm:px-4 sm:py-3">
                    {totalMedals}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-2.5 py-2.5 text-right font-extrabold text-[#E10600] sm:px-4 sm:py-3">
                    {entry.totalTitles}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </article>
  );
}
