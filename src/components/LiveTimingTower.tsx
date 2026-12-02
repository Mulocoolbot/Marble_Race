import { memo } from 'react';
import { Zap } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../data/countries';
import type { MarbleLeaderboardEntry } from '../racing3d/raceController';
import type { CountryCode, FlagColors } from '../types/tournament';
import { MarbleSwatch } from './MarbleSwatch';

export interface LiveTimingTowerProps {
  readonly entries: readonly MarbleLeaderboardEntry[];
  readonly fastestLapCode: CountryCode | null;
  readonly fastestLapMs: number | null;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

function formatGap(entry: MarbleLeaderboardEntry, index: number): string {
  if (entry.status === 'dnf') {
    return entry.dnfReason === 'stuck_timeout' ? 'DNF (STUCK)' : 'DNF (OOB)';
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

export const LiveTimingTower = memo(function LiveTimingTower({
  entries,
  fastestLapCode,
  fastestLapMs,
  racerRoster,
}: LiveTimingTowerProps) {
  return (
    <aside
      aria-label="Live Timing Tower"
      className="flex flex-col rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
    >
      <div className="flex items-center justify-between border-b border-zinc-200/80 px-4 py-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-700">
          Live Timing Tower
        </h3>
        {fastestLapCode && fastestLapMs ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800">
            <Zap className="h-3 w-3" aria-hidden="true" />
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
        <ul className="divide-y divide-zinc-100 overflow-y-auto px-2 py-1 lg:max-h-[540px]">
          {entries.map((entry, idx) => {
            const country = COUNTRY_BY_CODE[entry.code];
            const racerName = racerRoster?.[entry.code] ?? country?.name ?? entry.code;
            const isFastest = fastestLapCode === entry.code;
            const isDnf = entry.status === 'dnf';

            return (
              <li
                key={entry.code}
                className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs ${
                  isDnf ? 'opacity-60' : entry.isStuck ? 'bg-amber-50/70' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="tabular-nums w-5 text-right font-bold text-zinc-700">
                    {isDnf ? '-' : entry.position}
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
                      <span className="font-mono font-bold text-zinc-900">{entry.code}</span>
                      {isFastest && (
                        <span className="rounded bg-violet-100 px-1 py-0.5 text-[10px] font-bold text-violet-700">
                          FL
                        </span>
                      )}
                      {entry.isStuck && (
                        <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-800">
                          STUCK
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-zinc-500">{racerName}</p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <p
                    className={`tabular-nums font-mono text-[11px] font-semibold ${
                      isDnf
                        ? 'text-red-700'
                        : idx === 0
                          ? 'text-emerald-700'
                          : 'text-zinc-800'
                    }`}
                  >
                    {formatGap(entry, idx)}
                  </p>
                  <p className="tabular-nums text-[10px] text-zinc-500">
                    Lap {entry.completedLaps}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
});
