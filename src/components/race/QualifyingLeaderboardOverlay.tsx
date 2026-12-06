import { memo } from 'react';
import { Timer, Trophy } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../../data/countries';
import type { QualifyingSessionSnapshot } from '../../racing3d/raceController';
import type { CountryCode, FlagColors } from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';

export interface QualifyingLeaderboardOverlayProps {
  readonly qualifyingState: QualifyingSessionSnapshot;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

function formatQualTimeMs(ms: number | null): string {
  if (ms === null) return '--';
  return `${(ms / 1000).toFixed(3)}s`;
}

export const QualifyingLeaderboardOverlay = memo(function QualifyingLeaderboardOverlay({
  qualifyingState,
  racerRoster,
}: QualifyingLeaderboardOverlayProps) {
  const {
    currentRunnerCode,
    currentRunnerIndex,
    totalRunners,
    currentRunElapsedMs,
    provisionalPoleCode,
    provisionalPoleMs,
    entries,
  } = qualifyingState;

  const currentCountry = currentRunnerCode ? COUNTRY_BY_CODE[currentRunnerCode] : undefined;
  const currentName = currentRunnerCode
    ? (racerRoster?.[currentRunnerCode] ?? currentCountry?.name ?? currentRunnerCode)
    : 'Preparing';
  const poleCountry = provisionalPoleCode ? COUNTRY_BY_CODE[provisionalPoleCode] : undefined;
  const poleName = provisionalPoleCode
    ? (racerRoster?.[provisionalPoleCode] ?? poleCountry?.name ?? provisionalPoleCode)
    : null;

  return (
    <aside
      aria-label="Live Qualifying Leaderboard"
      data-testid="qualifying-leaderboard-overlay"
      className="flex max-h-[calc(100vh-15.5rem)] flex-col overflow-hidden rounded-2xl border border-[#2C3342] bg-[#0A0C10]/85 text-[#F4F6FA] shadow-[0_12px_32px_rgba(0,0,0,0.6)] backdrop-blur-sm sm:max-h-[calc(100vh-12rem)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#242A36] bg-[#11141B]/90 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Timer className="h-3.5 w-3.5 text-[#E10600]" aria-hidden="true" />
          <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em]">
            Solo Qualifying
          </h3>
        </div>
        <span className="tabular-nums rounded bg-[#171B24] px-2 py-0.5 text-[10px] font-bold text-[#9BA5B7]">
          {Math.min(totalRunners, currentRunnerIndex + 1)} / {totalRunners}
        </span>
      </div>

      {currentRunnerCode && (
        <div className="flex items-center justify-between gap-2 border-b border-[#242A36] bg-[#E10600]/12 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#E10600]" aria-hidden="true" />
            <MarbleSwatch
              colors={currentCountry?.flagColors ?? FALLBACK_COLORS}
              label={currentCountry?.name ?? currentRunnerCode}
              code={currentRunnerCode}
              pattern={currentCountry?.marblePattern}
              size={18}
            />
            <span className="truncate text-xs font-bold">{currentName}</span>
            <span className="font-mono text-[10px] text-[#9BA5B7]">{currentRunnerCode}</span>
          </div>
          <span className="tabular-nums shrink-0 font-mono text-xs font-extrabold text-white">
            {formatQualTimeMs(currentRunElapsedMs)}
          </span>
        </div>
      )}

      {provisionalPoleCode && provisionalPoleMs !== null && (
        <div className="flex items-center justify-between gap-2 border-b border-[#242A36] bg-emerald-950/35 px-3 py-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 font-extrabold uppercase tracking-wider text-emerald-300">
            <Trophy className="h-3 w-3" aria-hidden="true" />
            <span>Pole: {poleName}</span>
          </span>
          <span className="tabular-nums font-mono font-bold text-emerald-200">
            {formatQualTimeMs(provisionalPoleMs)}
          </span>
        </div>
      )}

      <ul className="min-h-0 flex-1 divide-y divide-[#1A202B] overflow-y-auto px-2 py-1">
        {entries.map((entry) => {
          const country = COUNTRY_BY_CODE[entry.code];
          const racerName = racerRoster?.[entry.code] ?? country?.name ?? entry.code;
          const isRunning = entry.status === 'running';
          const isDnf = entry.status === 'dnf';
          const badgeText = isDnf
            ? 'DNF'
            : entry.rank !== null
              ? `P${entry.rank}`
              : isRunning
                ? 'RUN'
                : 'WAIT';

          const timeLabel = isDnf
            ? 'NO TIME'
            : entry.qualifyingTimeMs !== null
              ? entry.rank === 1
                ? formatQualTimeMs(entry.qualifyingTimeMs)
                : `+${((entry.gapToPoleMs ?? 0) / 1000).toFixed(3)}s`
              : isRunning
                ? 'ON TRACK'
                : 'QUEUED';

          return (
            <li
              key={entry.code}
              className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[11px] ${
                isRunning
                  ? 'bg-[#1D2330]/90 text-white'
                  : isDnf
                    ? 'opacity-55'
                    : ''
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`tabular-nums inline-flex h-5 w-9 shrink-0 items-center justify-center rounded text-[10px] font-extrabold ${
                    entry.rank === 1
                      ? 'bg-[#E10600] text-white'
                      : isRunning
                        ? 'bg-amber-400 text-[#0A0C10]'
                        : isDnf
                          ? 'bg-[#E10600]/20 text-[#FF7B76]'
                          : 'bg-[#1A202B] text-[#9BA5B7]'
                  }`}
                >
                  {badgeText}
                </span>
                <MarbleSwatch
                  colors={country?.flagColors ?? FALLBACK_COLORS}
                  label={country?.name ?? entry.code}
                  code={entry.code}
                  pattern={country?.marblePattern}
                  size={16}
                />
                <span className="truncate font-semibold text-[#F4F6FA]">{racerName}</span>
                <span className="font-mono text-[10px] text-[#9BA5B7]">{entry.code}</span>
              </div>
              <span
                className={`tabular-nums shrink-0 font-mono text-[10px] font-bold ${
                  entry.rank === 1
                    ? 'text-emerald-400'
                    : isDnf
                      ? 'text-[#FF7B76]'
                      : 'text-[#F4F6FA]'
                }`}
              >
                {timeLabel}
              </span>
            </li>
          );
        })}
      </ul>
    </aside>
  );
});
