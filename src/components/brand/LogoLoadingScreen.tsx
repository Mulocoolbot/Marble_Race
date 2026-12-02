import { MarbleGpLogo } from './MarbleGpLogo';

export interface LogoLoadingScreenProps {
  readonly status?: string;
  readonly detail?: string;
  readonly progressPercent?: number | null;
  readonly variant?: 'fullscreen' | 'panel' | 'overlay';
  readonly className?: string;
}

const VARIANT_CLASSES: Readonly<Record<NonNullable<LogoLoadingScreenProps['variant']>, string>> = {
  fullscreen: 'fixed inset-0 z-50 flex items-center justify-center bg-[#0A0C10]/95 px-4',
  overlay: 'absolute inset-0 z-30 flex items-center justify-center bg-[#0A0C10]/92 px-4',
  panel:
    'flex min-h-[420px] w-full items-center justify-center rounded-2xl border border-[#242A36] bg-[#0A0C10] px-6 py-12',
};

export function LogoLoadingScreen({
  status = 'Loading Marble GP...',
  detail = 'Synchronizing Three.js broadcast arena, Rapier3D physics & race audio',
  progressPercent = null,
  variant = 'panel',
  className = '',
}: LogoLoadingScreenProps) {
  const hasDeterminateProgress =
    typeof progressPercent === 'number' && Number.isFinite(progressPercent);
  const clampedPercent = hasDeterminateProgress
    ? Math.max(0, Math.min(100, Math.round(progressPercent)))
    : null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`${VARIANT_CLASSES[variant]} ${className}`.trim()}
    >
      <div className="relative flex w-full max-w-md flex-col items-center gap-5 overflow-hidden rounded-2xl border border-[#242A36] bg-[#11141B] px-6 py-8 text-center shadow-[0_12px_40px_rgba(0,0,0,0.55)]">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#E10600]" />

        <div className="relative flex items-center justify-center px-4 py-3">
          <svg
            aria-hidden="true"
            viewBox="0 0 120 120"
            className="mgp-orbit-ring pointer-events-none absolute h-28 w-28 opacity-75"
          >
            <circle
              cx="60"
              cy="60"
              r="54"
              fill="none"
              stroke="#242A36"
              strokeWidth="2"
              strokeDasharray="6 6"
            />
            <path
              d="M60 6 A54 54 0 0 1 114 60"
              fill="none"
              stroke="#E10600"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path
              d="M60 114 A54 54 0 0 1 14 86"
              fill="none"
              stroke="#F4F6FA"
              strokeWidth="2"
              strokeLinecap="round"
              strokeOpacity="0.6"
            />
          </svg>

          <div className="relative z-10 overflow-hidden rounded-xl px-2 py-1">
            <MarbleGpLogo variant="full" size="lg" animated decorative />
            <div
              aria-hidden="true"
              className="mgp-logo-sweep pointer-events-none absolute inset-y-0 left-0 w-16 -skew-x-12 bg-gradient-to-r from-transparent via-[#F4F6FA]/15 to-transparent"
            />
          </div>
        </div>

        <div className="w-full max-w-[260px] space-y-2.5">
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#1C212C]">
            {clampedPercent !== null ? (
              <div
                data-testid="loading-progress-fill"
                style={{ width: `${clampedPercent}%` }}
                className="h-full rounded-full bg-[#E10600] transition-all duration-200 ease-out"
              />
            ) : (
              <div className="mgp-bar-slide absolute inset-y-0 left-0 w-24 rounded-full bg-[#E10600]" />
            )}
          </div>

          <div className="flex items-center justify-center gap-2">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#F4F6FA]">
              {status}
            </p>
            {clampedPercent !== null && (
              <span
                data-testid="loading-progress-percent"
                className="tabular-nums rounded bg-[#171B24] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#F4F6FA]"
              >
                {clampedPercent}%
              </span>
            )}
          </div>
          {detail ? (
            <p className="text-xs leading-relaxed text-[#9BA5B7]">{detail}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
