import { AlertTriangle, CloudLightning, Flag, ShieldAlert, Trophy, Zap } from 'lucide-react';
import type { BroadcastBanner, BroadcastBannerKind } from '../../racing3d/liveRaceEngine';

export interface BroadcastBannerOverlayProps {
  readonly banner: BroadcastBanner | null;
}

const BANNER_STYLE_MAP: Readonly<
  Record<BroadcastBannerKind, { readonly badge: string; readonly accent: string }>
> = {
  qualifying_pole: {
    badge: 'bg-emerald-500 text-[#0A0C10]',
    accent: 'border-l-4 border-l-emerald-500',
  },
  yellow_flag: {
    badge: 'bg-amber-400 text-[#0A0C10]',
    accent: 'border-l-4 border-l-amber-400',
  },
  fastest_lap: {
    badge: 'bg-violet-600 text-white',
    accent: 'border-l-4 border-l-violet-500',
  },
  dnf: {
    badge: 'bg-[#E10600] text-white',
    accent: 'border-l-4 border-l-[#E10600]',
  },
  weather_alert: {
    badge: 'bg-sky-500 text-[#0A0C10]',
    accent: 'border-l-4 border-l-sky-500',
  },
  final_lap: {
    badge: 'bg-[#F4F6FA] text-[#0A0C10]',
    accent: 'border-l-4 border-l-[#F4F6FA]',
  },
  photo_finish: {
    badge: 'bg-amber-400 text-[#0A0C10]',
    accent: 'border-l-4 border-l-[#E10600]',
  },
  red_flag: {
    badge: 'bg-[#E10600] text-white',
    accent: 'border-l-4 border-l-[#E10600]',
  },
};

function BannerIcon({ kind }: { readonly kind: BroadcastBannerKind }) {
  switch (kind) {
    case 'qualifying_pole':
      return <Trophy className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'yellow_flag':
      return <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'fastest_lap':
      return <Zap className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'weather_alert':
      return <CloudLightning className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'photo_finish':
      return <Trophy className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'red_flag':
      return <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />;
    default:
      return <Flag className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

export function BroadcastBannerOverlay({ banner }: BroadcastBannerOverlayProps) {
  if (!banner) return null;
  const styles = BANNER_STYLE_MAP[banner.kind];

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none mx-auto flex w-full max-w-[calc(100%-0.25rem)] items-center gap-2.5 rounded-xl border border-[#2C3342] bg-[#0A0C10]/95 px-3 py-1.5 text-[#F4F6FA] shadow-[0_8px_24px_rgba(0,0,0,0.55)] sm:max-w-md sm:gap-3 sm:px-3.5 sm:py-2 ${styles.accent}`}
    >
      <span
        className={`mgp-skew-pill inline-flex h-6 w-6 shrink-0 items-center justify-center sm:h-7 sm:w-7 ${styles.badge}`}
      >
        <span>
          <BannerIcon kind={banner.kind} />
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#F4F6FA] sm:text-[11px] sm:tracking-[0.14em]">
          {banner.title}
        </p>
        <p className="line-clamp-2 text-[11px] text-[#9BA5B7] sm:truncate sm:text-xs">
          {banner.subtitle}
        </p>
      </div>
    </div>
  );
}
