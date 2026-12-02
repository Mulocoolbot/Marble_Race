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
      className={`pointer-events-none mx-auto flex max-w-md items-center gap-3 rounded-xl border border-[#2C3342] bg-[#0A0C10]/95 px-3.5 py-2 text-[#F4F6FA] shadow-[0_8px_24px_rgba(0,0,0,0.55)] ${styles.accent}`}
    >
      <span
        className={`mgp-skew-pill inline-flex h-7 w-7 shrink-0 items-center justify-center ${styles.badge}`}
      >
        <span>
          <BannerIcon kind={banner.kind} />
        </span>
      </span>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#F4F6FA]">
          {banner.title}
        </p>
        <p className="truncate text-xs text-[#9BA5B7]">{banner.subtitle}</p>
      </div>
    </div>
  );
}
