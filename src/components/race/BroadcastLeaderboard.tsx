import { memo } from 'react';
import { Video, Zap } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../../data/countries';
import type { MarbleLeaderboardEntry } from '../../racing3d/raceController';
import type { CountryCode, FlagColors } from '../../types/tournament';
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
      className="flex flex-col rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200/80 px-4 py-3">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-800">
            Live Timing Tower
          </h3>
          <p className="text-[11px] text-zinc-500">Click any racer for 3rd-Person POV</p>
        </div>
        {fastestLapCode && fastestLapMs ? (
          <span className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-purple-50 px-2 py-1 text-[11px] font-semibold text-purple-800">
            <Zap className="h-3 w-3 text-purple-700" aria-hidden="true" />
            <span className="font-mono">{fastestLapCode}</span>
            <span className="tabular-nums">{(fastestLapMs / 1000).toFixed(3)}s</span>
          </span>
        ) : (
          <span className="text-[11px] font-medium text-zinc-500">No full lap yet</span>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="p-4 text-xs text-zinc-500">Waiting for grid telemetry...</div>
      ) : (
        <ul className="divide-y divide-zinc-100 overflow-y-auto px-2 py-1.5 lg:max-h-[590px]">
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
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 active:scale-[0.99] ${
                    isSelected
                      ? 'bg-zinc-900 text-white'
                      : isDnf
                        ? 'opacity-65 hover:bg-zinc-50'
                        : entry.isStuck
                          ? 'bg-amber-50/80 hover:bg-amber-100/70'
                          : 'hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`tabular-nums w-6 text-right font-bold ${
                        isSelected ? 'text-zinc-200' : 'text-zinc-700'
                      }`}
                    >
                      {isDnf ? 'DNF' : `P${entry.position}`}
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
                        <span
                          className={`truncate font-semibold ${
                            isSelected ? 'text-white' : 'text-zinc-900'
                          }`}
                        >
                          {racerName}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-bold ${
                            isSelected ? 'text-zinc-300' : 'text-zinc-500'
                          }`}
                        >
                          {entry.code}
                        </span>
                        {isFastest && (
                          <span className="rounded bg-purple-600 px-1 py-0.5 text-[10px] font-bold text-white">
                            FL
                          </span>
                        )}
                        {entry.isStuck && (
                          <span className="rounded bg-amber-400 px-1 py-0.5 text-[10px] font-bold text-zinc-950">
                            STUCK
                          </span>
                        )}
                        {isSelected && (
                          <Video className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                        )}
                      </div>
                      <p
                        className={`tabular-nums text-[10px] ${
                          isSelected ? 'text-zinc-300' : 'text-zinc-500'
                        }`}
                      >
                        Lap {entry.completedLaps}
                        {entry.bestLapMs !== null ? ` • Best ${(entry.bestLapMs / 1000).toFixed(3)}s` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`tabular-nums font-mono text-[11px] font-semibold ${
                        isSelected
                          ? 'text-white'
                          : isDnf
                            ? 'text-red-700'
                            : idx === 0
                              ? 'text-emerald-700'
                              : 'text-zinc-800'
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
