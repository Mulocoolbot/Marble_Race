import { useEffect, useState } from 'react';
import { RotateCw, Smartphone } from 'lucide-react';
import { MarbleGpLogo } from './brand/MarbleGpLogo';
import {
  detectEnvironmentPortraitLock,
  tryLockLandscapeOrientation,
} from './mobileOrientationHelpers';

export function MobileOrientationGuard() {
  const [lockedInPortrait, setLockedInPortrait] = useState<boolean>(() =>
    detectEnvironmentPortraitLock(),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const evaluate = () => {
      setLockedInPortrait(detectEnvironmentPortraitLock());
    };

    const pointerMedia =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    const portraitMedia =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(orientation: portrait)')
        : null;
    const screenOrientation = window.screen?.orientation;

    evaluate();
    window.addEventListener('resize', evaluate);
    window.addEventListener('orientationchange', evaluate);
    screenOrientation?.addEventListener?.('change', evaluate);
    pointerMedia?.addEventListener?.('change', evaluate);
    portraitMedia?.addEventListener?.('change', evaluate);

    const handleFirstGesture = () => {
      void tryLockLandscapeOrientation();
    };
    window.addEventListener('pointerdown', handleFirstGesture, { once: true, passive: true });

    return () => {
      window.removeEventListener('resize', evaluate);
      window.removeEventListener('orientationchange', evaluate);
      screenOrientation?.removeEventListener?.('change', evaluate);
      pointerMedia?.removeEventListener?.('change', evaluate);
      portraitMedia?.removeEventListener?.('change', evaluate);
      window.removeEventListener('pointerdown', handleFirstGesture);
    };
  }, []);

  if (!lockedInPortrait) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Rotate Device to Landscape"
      data-testid="mobile-landscape-guard"
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[#0A0C10] px-6 text-center text-[#F4F6FA]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#E10600]"
      />

      <div className="flex max-w-sm flex-col items-center gap-6">
        <MarbleGpLogo variant="full" size="md" decorative={false} className="h-auto w-56" />

        <div className="relative flex h-24 w-24 items-center justify-center rounded-2xl border border-[#2C3342] bg-[#11141B] shadow-[0_12px_32px_rgba(225,6,0,0.18)]">
          <Smartphone
            className="mgp-rotate-landscape h-12 w-12 text-[#F4F6FA]"
            aria-hidden="true"
          />
          <RotateCw
            className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-[#E10600] p-1 text-white shadow"
            aria-hidden="true"
          />
        </div>

        <span className="mgp-skew-pill inline-flex bg-[#E10600] px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.16em] text-white">
          <span>LANDSCAPE BROADCAST MODE</span>
        </span>

        <div className="space-y-2">
          <h2 className="text-xl font-extrabold italic tracking-tight text-[#F4F6FA]">
            Horizontal Orientation Required
          </h2>
          <p className="text-sm leading-relaxed text-[#9BA5B7]">
            Rotate your device to landscape to watch Marble GP
          </p>
        </div>
      </div>
    </div>
  );
}
