import { memo } from 'react';
import { Video, Zap } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../../data/countries';
import type { MarbleLeaderboardEntry } from '../../racing3d/raceController';
import type { CountryCode, FlagColors } from '../../types/tournament';
import { MarbleGpLogo } from '../brand/MarbleGpLogo';
import { MarbleSwatch } from '../MarbleSwatch';

export interface BroadcastLeaderboardProps {
  readonly entries: readonly MarbleLeaderboardEntry[];
  readonly fastestLapCode: CountryCode | null;
  readonly fastestLapMs: number | null;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly selectedRacerCode: CountryCode | null;
  readonly isThirdPersonActive: boolean;
  readonly onSelectRacer: (code: CountryCode) => void;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

function formatGap(entry: MarbleLeaderboardEntry, index: number): string {
  if (entry.status === 'dnf') {
    return entry.dnfReason === 'stuck_timeout' ? 'DNF (STUCK)' : 'DNF';
  }
  if (index === 0) {
    return 'LEADER';
  }
  if (entry.lapsDown > 0) {
    return `+${entry.lapsDown} LAP${entry.lapsDown > 1 ? 'S' : ''}`;
  }
  if (entry.gapToLeaderSec !== null) {
    return `+${entry.gapToLeaderSec.toFixed(2)}s`;
  }
  return '-';
}

function getPositionBadgeClass(position: number, isDnf: boolean): string {
  if (isDnf) return 'bg-[#E10600]/20 text-[#FF7B76]';
  if (position === 1) return 'bg-[#E10600] text-white';
  if (position <= 3) return 'bg-[#F4F6FA] text-[#0A0C10]';
  return 'bg-[#1A202B] text-[#F4F6FA]';
}

export const BroadcastLeaderboard = memo(function BroadcastLeaderboard({
  entries,
  fastestLapCode,
  fastestLapMs,
  racerRoster,
  selectedRacerCode,
  isThirdPersonActive,
  onSelectRacer,
}: BroadcastLeaderboardProps) {
  return (
    <aside
      aria-label="Live Broadcast Leaderboard"
      className="mgp-broadcast-bar flex flex-col overflow-hidden rounded-2xl border border-[#242A36] bg-[#0D1016]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#242A36] bg-[#11141B] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <MarbleGpLogo variant="mark" size="sm" decorative />
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#F4F6FA]">
              Live Timing Tower
            </h3>
            <p className="text-[11px] text-[#9BA5B7]">Click any racer for 3rd-Person POV</p>
          </div>
        </div>
        {fastestLapCode && fastestLapMs ? (
          <span className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-950/70 px-2 py-1 text-[11px] font-bold text-violet-200">
            <Zap className="h-3 w-3 text-violet-300" aria-hidden="true" />
            <span className="font-mono">{fastestLapCode}</span>
            <span className="tabular-nums">{(fastestLapMs / 1000).toFixed(3)}s</span>
          </span>
        ) : (
          <span className="text-[11px] font-medium text-[#6E788B]">No full lap yet</span>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="p-4 text-xs text-[#9BA5B7]">Waiting for grid telemetry...</div>
      ) : (
        <ul className="divide-y divide-[#1A202B] overflow-y-auto px-2 py-1.5 lg:max-h-[590px]">
          {entries.map((entry, idx) => {
            const country = COUNTRY_BY_CODE[entry.code];
            const racerName = racerRoster?.[entry.code] ?? country?.name ?? entry.code;
            const isFastest = fastestLapCode === entry.code;
            const isDnf = entry.status === 'dnf';
            const isSelected = isThirdPersonActive && selectedRacerCode === entry.code;

            return (
              <li key={entry.code}>
                <button
                  type="button"
                  onClick={() => onSelectRacer(entry.code)}
                  aria-pressed={isSelected}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] active:scale-[0.99] ${
                    isSelected
                      ? 'border-l-2 border-l-[#E10600] bg-[#1D2330] text-white'
                      : isDnf
                        ? 'opacity-60 hover:bg-[#151923]'
                        : entry.isStuck
                          ? 'bg-amber-950/30 hover:bg-amber-950/45'
                          : 'hover:bg-[#151923]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`mgp-skew-pill inline-flex h-5 w-8 shrink-0 items-center justify-center text-[10px] font-extrabold ${getPositionBadgeClass(entry.position, isDnf)}`}
                    >
                      <span className="tabular-nums">{isDnf ? 'DNF' : `P${entry.position}`}</span>
                    </span>
                    <MarbleSwatch
                      colors={country?.flagColors ?? FALLBACK_COLORS}
                      label={country?.name ?? entry.code}
                      code={entry.code}
                      pattern={country?.marblePattern}
                      size={20}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-[#F4F6FA]">
                          {racerName}
                        </span>
                        <span className="font-mono text-[10px] font-bold text-[#9BA5B7]">
                          {entry.code}
                        </span>
                        {isFastest && (
                          <span className="rounded bg-violet-600 px-1 py-0.5 text-[10px] font-bold text-white">
                            FL
                          </span>
                        )}
                        {entry.isStuck && (
                          <span className="rounded bg-amber-400 px-1 py-0.5 text-[10px] font-bold text-[#0A0C10]">
                            STUCK
                          </span>
                        )}
                        {isSelected && (
                          <Video className="h-3.5 w-3.5 shrink-0 text-[#E10600]" aria-hidden="true" />
                        )}
                      </div>
                      <p className="tabular-nums text-[10px] text-[#9BA5B7]">
                        Lap {entry.completedLaps}
                        {entry.bestLapMs !== null ? ` • Best ${(entry.bestLapMs / 1000).toFixed(3)}s` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`tabular-nums font-mono text-[11px] font-bold ${
                        isDnf
                          ? 'text-[#FF7B76]'
                          : idx === 0
                            ? 'text-emerald-400'
                            : 'text-[#F4F6FA]'
                      }`}
                    >
                      {formatGap(entry, idx)}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
});
