import { AlertTriangle, CloudLightning, Flag, ShieldAlert, Trophy, Zap } from 'lucide-react';
import type { BroadcastBanner, BroadcastBannerKind } from '../../racing3d/liveRaceEngine';

export interface BroadcastBannerOverlayProps {
  readonly banner: BroadcastBanner | null;
}

const BANNER_STYLE_MAP: Readonly<
  Record<BroadcastBannerKind, { readonly badge: string; readonly accent: string }>
> = {
  qualifying_pole: {
    badge: 'bg-zinc-900 text-white',
    accent: 'border-l-4 border-l-emerald-500',
  },
  yellow_flag: {
    badge: 'bg-amber-400 text-zinc-950',
    accent: 'border-l-4 border-l-amber-400',
  },
  fastest_lap: {
    badge: 'bg-purple-600 text-white',
    accent: 'border-l-4 border-l-purple-500',
  },
  dnf: {
    badge: 'bg-red-600 text-white',
    accent: 'border-l-4 border-l-red-500',
  },
  weather_alert: {
    badge: 'bg-sky-600 text-white',
    accent: 'border-l-4 border-l-sky-500',
  },
  final_lap: {
    badge: 'bg-zinc-100 text-zinc-950',
    accent: 'border-l-4 border-l-white',
  },
  red_flag: {
    badge: 'bg-red-600 text-white',
    accent: 'border-l-4 border-l-red-600',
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
      className={`pointer-events-none mx-auto flex max-w-md items-center gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/90 px-3.5 py-2 text-white shadow-sm ${styles.accent}`}
    >
      <span
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${styles.badge}`}
      >
        <BannerIcon kind={banner.kind} />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-bold uppercase tracking-wider text-white">
          {banner.title}
        </p>
        <p className="truncate text-xs text-zinc-300">{banner.subtitle}</p>
      </div>
    </div>
  );
}
