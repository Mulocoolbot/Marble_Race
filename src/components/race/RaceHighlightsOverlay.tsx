import { AlertTriangle, Film, Flag } from 'lucide-react';
import { COUNTRY_BY_CODE } from '../../data/countries';
import type { HighlightPlaybackState } from '../../racing3d/highlightRecorder';
import type { CountryCode, FlagColors } from '../../types/tournament';
import { MarbleSwatch } from '../MarbleSwatch';

export interface RaceHighlightsOverlayProps {
  readonly highlights: HighlightPlaybackState | null;
  readonly status?: 'active' | 'preparing' | 'empty' | 'error';
  readonly errorMessage?: string | null;
  readonly racerRoster?: Readonly<Record<CountryCode, string>>;
  readonly trackName?: string;
}

const FALLBACK_COLORS: FlagColors = ['#D4D4D8', '#71717A'];

function formatClockSec(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function RaceHighlightsOverlay({
  highlights,
  status,
  errorMessage,
  racerRoster,
  trackName,
}: RaceHighlightsOverlayProps) {
  const resolvedStatus =
    status ?? (errorMessage ? 'error' : highlights?.active ? 'active' : 'empty');

  if (resolvedStatus === 'preparing') {
    return (
      <div
        data-testid="race-highlights-loading"
        aria-live="polite"
        className="pointer-events-none absolute inset-0 z-25 flex flex-col justify-between p-4 sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="h-9 w-56 animate-pulse rounded-xl border border-[#242A36] bg-[#11141B]/90" />
          <div className="h-9 w-40 animate-pulse rounded-xl border border-[#242A36] bg-[#11141B]/90" />
        </div>
        <div className="mx-auto mb-16 h-20 w-full max-w-xl animate-pulse rounded-2xl border border-[#242A36] bg-[#11141B]/90" />
      </div>
    );
  }

  if (resolvedStatus === 'error') {
    return (
      <div
        role="alert"
        data-testid="race-highlights-error"
        className="pointer-events-none absolute inset-x-4 top-20 z-25 flex justify-center"
      >
        <div className="flex items-center gap-2.5 rounded-xl border border-[#E10600]/70 bg-[#1B0B0D]/95 px-4 py-2.5 text-xs font-semibold text-[#FFD4D2] shadow-lg">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#E10600]" aria-hidden="true" />
          <span>{errorMessage ?? 'Unable to compile post-race highlight moments.'}</span>
        </div>
      </div>
    );
  }

  if (resolvedStatus === 'empty' || !highlights) {
    return (
      <div
        data-testid="race-highlights-empty"
        className="pointer-events-none absolute inset-x-4 top-20 z-25 flex justify-center"
      >
        <div className="flex items-center gap-2 rounded-xl border border-[#2C3342] bg-[#0A0C10]/90 px-4 py-2 text-xs font-semibold text-[#9BA5B7]">
          <Film className="h-4 w-4 text-[#6E788B]" aria-hidden="true" />
          <span>No highlight clips recorded for this session.</span>
        </div>
      </div>
    );
  }

  const primaryCountry = highlights.primaryCode
    ? COUNTRY_BY_CODE[highlights.primaryCode]
    : undefined;
  const secondaryCountry = highlights.secondaryCode
    ? COUNTRY_BY_CODE[highlights.secondaryCode]
    : undefined;
  const primaryName = highlights.primaryCode
    ? (racerRoster?.[highlights.primaryCode] ?? primaryCountry?.name ?? highlights.primaryCode)
    : null;
  const secondaryName = highlights.secondaryCode
    ? (racerRoster?.[highlights.secondaryCode] ??
      secondaryCountry?.name ??
      highlights.secondaryCode)
    : null;

  const isIncident =
    highlights.category === 'yellow_flag' || highlights.category === 'red_flag';
  const segmentPillCls =
    highlights.category === 'red_flag'
      ? 'border-[#E10600]/80 bg-[#2A0A0D]/95 text-[#FFD4D2]'
      : highlights.category === 'yellow_flag'
        ? 'border-amber-400/80 bg-amber-500/20 text-amber-200'
        : highlights.category === 'finish_cam'
          ? 'border-emerald-400/75 bg-emerald-950/90 text-emerald-200'
          : 'border-[#343D4E] bg-[#0A0C10]/92 text-[#F4F6FA]';

  return (
    <div
      data-testid="race-highlights-overlay"
      data-clip-index={highlights.clipIndex}
      aria-live="polite"
      aria-label="Race Highlights Broadcast"
      className="pointer-events-none absolute inset-0 z-25 overflow-hidden"
    >
      <div className="absolute inset-x-3 top-14 flex flex-wrap items-start justify-between gap-2 sm:inset-x-5 sm:top-16">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1.5 text-xs font-extrabold uppercase tracking-[0.14em] text-white shadow-lg">
            <span className="inline-flex items-center gap-1.5">
              <span className="mgp-rec-dot h-2 w-2 rounded-full bg-white" aria-hidden="true" />
              <Film className="h-3.5 w-3.5" aria-hidden="true" />
              <span>RACE HIGHLIGHTS</span>
            </span>
          </span>

          <span
            data-testid="highlights-segment-label"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold uppercase tracking-[0.12em] shadow-md backdrop-blur-sm ${segmentPillCls}`}
          >
            {isIncident && <Flag className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{highlights.segmentLabel}</span>
          </span>

          <span className="tabular-nums rounded-xl border border-[#2C3342] bg-[#0A0C10]/90 px-2.5 py-1.5 text-xs font-bold text-[#9BA5B7]">
            Lap {highlights.lap}
            {trackName ? ` • ${trackName}` : ''}
          </span>
        </div>

        <div className="flex flex-col items-end gap-1.5 rounded-xl border border-[#2C3342] bg-[#0A0C10]/92 px-3 py-2 shadow-lg backdrop-blur-sm">
          <div className="flex items-center gap-2.5">
            <span
              data-testid="highlights-clip-counter"
              className="tabular-nums text-xs font-extrabold uppercase tracking-wider text-[#F4F6FA]"
            >
              Clip {highlights.clipIndex + 1} / {highlights.totalClips}
            </span>
            <span className="tabular-nums font-mono text-[11px] font-semibold text-[#9BA5B7]">
              {formatClockSec(highlights.elapsedSec)} / {formatClockSec(highlights.totalDurationSec)}
            </span>
          </div>

          <div
            className="flex items-center gap-1"
            role="progressbar"
            aria-label="Highlight reel progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(highlights.totalProgress01 * 100)}
          >
            {Array.from({ length: highlights.totalClips }).map((_, idx) => {
              const fillPct =
                idx < highlights.clipIndex
                  ? 100
                  : idx === highlights.clipIndex
                    ? Math.round(highlights.clipProgress01 * 100)
                    : 0;
              return (
                <div
                  key={idx}
                  className="h-1.5 w-7 overflow-hidden rounded-full bg-[#242A36] sm:w-9"
                >
                  <div
                    style={{ width: `${fillPct}%` }}
                    className="h-full bg-[#E10600] transition-[width] duration-75 ease-linear"
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div
        data-testid="highlights-lower-third"
        className="absolute bottom-24 left-1/2 w-[min(92vw,34rem)] -translate-x-1/2 rounded-2xl border border-[#2C3342] bg-[#0A0C10]/92 px-4 py-3 text-[#F4F6FA] shadow-2xl backdrop-blur-sm sm:bottom-28"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {highlights.primaryCode && (
              <div className="flex items-center gap-1.5">
                <MarbleSwatch
                  colors={primaryCountry?.flagColors ?? FALLBACK_COLORS}
                  label={primaryCountry?.name ?? highlights.primaryCode}
                  code={highlights.primaryCode}
                  pattern={primaryCountry?.marblePattern}
                  size={24}
                />
                <span className="truncate text-xs font-extrabold text-[#F4F6FA]">
                  {primaryName}
                </span>
                <span className="font-mono text-[11px] font-semibold text-[#9BA5B7]">
                  {highlights.primaryCode}
                </span>
              </div>
            )}

            {highlights.secondaryCode && (
              <>
                <span className="text-[11px] font-bold uppercase text-[#E10600]">vs</span>
                <div className="flex items-center gap-1.5">
                  <MarbleSwatch
                    colors={secondaryCountry?.flagColors ?? FALLBACK_COLORS}
                    label={secondaryCountry?.name ?? highlights.secondaryCode}
                    code={highlights.secondaryCode}
                    pattern={secondaryCountry?.marblePattern}
                    size={24}
                  />
                  <span className="truncate text-xs font-bold text-[#F4F6FA]">
                    {secondaryName}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[#9BA5B7]">
                    {highlights.secondaryCode}
                  </span>
                </div>
              </>
            )}
          </div>

          <span className="rounded-md border border-[#2C3342] bg-[#11141B] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9BA5B7]">
            {highlights.cameraStyle === 'finish_cam'
              ? 'Finish Cam'
              : highlights.cameraStyle === 'incident_orbit'
                ? 'Incident Cam'
                : 'Battle Cam'}
          </span>
        </div>

        <p className="mt-1.5 text-xs font-medium leading-relaxed text-[#D2D8E4]">
          {highlights.subtitle}
        </p>
      </div>
    </div>
  );
}
