import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MarbleGpLogo } from './MarbleGpLogo';

export type WipePhase = 'idle' | 'in' | 'hold' | 'out';

export interface LogoWipeTransitionProps {
  readonly triggerKey: string;
  readonly label?: string;
  readonly durationMs?: number;
  readonly triggerOnMount?: boolean;
  readonly scope?: 'global' | 'container';
  readonly onComplete?: () => void;
}

const DEFAULT_DURATION_MS = 720;

export function LogoWipeTransition({
  triggerKey,
  label,
  durationMs = DEFAULT_DURATION_MS,
  triggerOnMount = false,
  scope = 'global',
  onComplete,
}: LogoWipeTransitionProps) {
  const [phase, setPhase] = useState<WipePhase>('idle');
  const prevKeyRef = useRef<string | null>(triggerOnMount ? null : triggerKey);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const safeDuration = Math.max(120, durationMs);
  const holdAt = Math.round(safeDuration * 0.36);
  const outAt = Math.round(safeDuration * 0.62);
  const inDurationMs = holdAt;
  const outDurationMs = Math.max(40, safeDuration - outAt);

  useLayoutEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (prevKeyRef.current === triggerKey) {
      return;
    }
    const previousKey = prevKeyRef.current;
    prevKeyRef.current = triggerKey;
    let active = true;
    let completed = false;

    setPhase('in');

    const holdTimer = window.setTimeout(() => {
      if (!active || typeof window === 'undefined') return;
      setPhase('hold');
    }, holdAt);

    const outTimer = window.setTimeout(() => {
      if (!active || typeof window === 'undefined') return;
      setPhase('out');
    }, outAt);

    const endTimer = window.setTimeout(() => {
      if (!active || typeof window === 'undefined') return;
      completed = true;
      setPhase('idle');
      onCompleteRef.current?.();
    }, safeDuration);

    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.clearTimeout(holdTimer);
        window.clearTimeout(outTimer);
        window.clearTimeout(endTimer);
      } else {
        globalThis.clearTimeout(holdTimer);
        globalThis.clearTimeout(outTimer);
        globalThis.clearTimeout(endTimer);
      }
      if (!completed) {
        prevKeyRef.current = previousKey;
      }
    };
  }, [holdAt, outAt, safeDuration, triggerKey]);

  if (phase === 'idle') {
    return null;
  }

  const positionClass = scope === 'container' ? 'absolute inset-0 z-40' : 'fixed inset-0 z-50';
  const motionClass =
    phase === 'in' ? 'mgp-wipe-in' : phase === 'hold' ? 'mgp-wipe-hold' : 'mgp-wipe-out';
  const animationDuration =
    phase === 'in' ? `${inDurationMs}ms` : phase === 'out' ? `${outDurationMs}ms` : undefined;

  return (
    <div
      data-testid="logo-wipe-transition"
      data-wipe-phase={phase}
      aria-hidden="true"
      className={`${positionClass} pointer-events-none select-none overflow-hidden`}
    >
      <div
        style={animationDuration ? { animationDuration } : undefined}
        className={`${motionClass} relative flex h-full w-full items-center justify-center bg-[#0A0C10] shadow-[0_0_48px_rgba(0,0,0,0.85)]`}
      >
        <div className="mgp-carbon-canvas absolute inset-0 opacity-90" />

        <div className="absolute inset-y-0 left-0 w-4 -skew-x-12 bg-[#E10600]" />
        <div className="absolute inset-y-0 left-6 w-1.5 -skew-x-12 bg-[#F4F6FA]/85" />
        <div className="absolute inset-y-0 right-6 w-1.5 -skew-x-12 bg-[#F4F6FA]/85" />
        <div className="absolute inset-y-0 right-0 w-4 -skew-x-12 bg-[#E10600]" />

        <div className="relative z-10 flex flex-col items-center gap-4 px-6 text-center">
          <MarbleGpLogo variant="full" size="xl" animated decorative />
          <div className="h-0.5 w-64 bg-gradient-to-r from-transparent via-[#E10600] to-transparent" />
          {label ? (
            <div className="mgp-skew-pill border border-[#E10600]/80 bg-[#171B24] px-5 py-1.5 shadow-[0_4px_20px_rgba(225,6,0,0.25)]">
              <span className="block text-xs font-extrabold uppercase tracking-[0.2em] text-[#F4F6FA]">
                {label}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
