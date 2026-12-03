import { Calendar, Medal, Trophy } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../../data/countries';
import type { ChampionRecord } from '../../types/career';
import type { FlagColors } from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';

export interface WorldChampionsTabProps {
  readonly champions: readonly ChampionRecord[];
  readonly onGoToChampionships: () => void;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

function formatPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}

function formatDateLabel(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function WorldChampionsTab({
  champions,
  onGoToChampionships,
}: WorldChampionsTabProps) {
  if (champions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#343D4E] bg-[#11141B] px-6 py-12 text-center">
        <Trophy className="h-9 w-9 text-[#E10600]" aria-hidden="true" />
        <h3 className="mt-3 text-lg font-extrabold italic tracking-tight text-[#F4F6FA]">
          No World Champions Crowned Yet
        </h3>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#9BA5B7]">
          Complete all 70 races of a Marble GP season to enshrine the World Champion, runner-up,
          and third-place podium finishers here.
        </p>
        <button
          type="button"
          onClick={onGoToChampionships}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E10600] px-5 text-sm font-bold text-white transition-all duration-150 ease-out hover:bg-[#FF1E17] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600]"
        >
          <Trophy className="h-4 w-4" aria-hidden="true" />
          <span>Go to Championships</span>
        </button>
      </div>
    );
  }

  const ordered = [...champions].reverse();

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {ordered.map((record) => {
        const champCountry = COUNTRY_BY_CODE[record.champion.countryCode];
        const runnerCountry = COUNTRY_BY_CODE[record.runnerUp.countryCode];
        const thirdCountry = COUNTRY_BY_CODE[record.thirdPlace.countryCode];

        return (
          <article
            key={record.seasonId}
            aria-label={`Season Champion: ${record.seasonName}`}
            className="relative overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] p-5 shadow-[0_6px_24px_rgba(0,0,0,0.35)] sm:p-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[#E10600]"
            />
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#242A36] pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mgp-skew-pill inline-flex bg-[#E10600] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white">
                    <span className="inline-flex items-center gap-1">
                      <Trophy className="h-3 w-3" aria-hidden="true" />
                      <span>World Champion</span>
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-[#9BA5B7]">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{formatDateLabel(record.completedAt)}</span>
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-extrabold italic tracking-tight text-[#F4F6FA]">
                  {record.seasonName}
                </h3>
              </div>

              <div className="rounded-xl border border-[#2C3342] bg-[#0D1016] px-3 py-1.5 text-right">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BA5B7]">
                  Winning Score
                </p>
                <p className="tabular-nums text-base font-extrabold text-[#F4F6FA]">
                  {formatPoints(record.champion.points)} pts
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-3.5 rounded-xl border border-[#E10600]/45 bg-[#171B24] p-4">
              <MarbleSwatch
                colors={champCountry?.flagColors ?? FALLBACK_COLORS}
                label={champCountry?.name ?? record.champion.countryCode}
                code={record.champion.countryCode}
                pattern={champCountry?.marblePattern}
                size={46}
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-[#E10600]">
                  #1 Champion
                </p>
                <p className="truncate text-base font-extrabold text-[#F4F6FA]">
                  {record.champion.racerName}
                </p>
                <p className="truncate text-xs text-[#9BA5B7]">
                  {champCountry?.name ?? record.champion.countryCode} (
                  <span className="font-mono">{record.champion.countryCode}</span>)
                </p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                {
                  rankLabel: '#2 Runner-Up',
                  badgeCls: 'text-slate-200',
                  entry: record.runnerUp,
                  country: runnerCountry,
                },
                {
                  rankLabel: '#3 Third Place',
                  badgeCls: 'text-amber-300',
                  entry: record.thirdPlace,
                  country: thirdCountry,
                },
              ].map((item) => (
                <div
                  key={item.rankLabel}
                  className="flex items-center gap-3 rounded-xl border border-[#242A36] bg-[#0D1016] px-3.5 py-2.5"
                >
                  <MarbleSwatch
                    colors={item.country?.flagColors ?? FALLBACK_COLORS}
                    label={item.country?.name ?? item.entry.countryCode}
                    code={item.entry.countryCode}
                    pattern={item.country?.marblePattern}
                    size={30}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider ${item.badgeCls}`}
                      >
                        <Medal className="h-3 w-3" aria-hidden="true" />
                        <span>{item.rankLabel}</span>
                      </span>
                      <span className="tabular-nums text-xs font-bold text-[#F4F6FA]">
                        {formatPoints(item.entry.points)} pts
                      </span>
                    </div>
                    <p className="truncate text-xs font-semibold text-[#F4F6FA]">
                      {item.entry.racerName}{' '}
                      <span className="font-mono text-[#9BA5B7]">({item.entry.countryCode})</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}
