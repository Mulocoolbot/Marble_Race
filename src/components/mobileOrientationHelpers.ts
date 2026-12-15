export interface OrientationGuardCheckInput {
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly isCoarsePointer: boolean;
  readonly isMobileUserAgent: boolean;
  readonly hasTouchPoints?: boolean;
  readonly hasFinePointer?: boolean;
}

const MOBILE_UA_REGEX = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

export function shouldShowLandscapeGuard({
  innerWidth,
  innerHeight,
  isCoarsePointer,
  isMobileUserAgent,
  hasTouchPoints = false,
  hasFinePointer = false,
}: OrientationGuardCheckInput): boolean {
  if (innerWidth <= 0 || innerHeight <= 0) return false;
  if (innerHeight <= innerWidth) return false;
  if (innerWidth >= 900) return false;
  return isCoarsePointer || isMobileUserAgent || (hasTouchPoints && !hasFinePointer);
}

export function detectEnvironmentPortraitLock(): boolean {
  if (typeof window === 'undefined') return false;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const hasFinePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: fine)').matches;
  const hasTouchPoints =
    typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
  const isMobileUserAgent =
    typeof navigator !== 'undefined' && MOBILE_UA_REGEX.test(navigator.userAgent ?? '');
  return shouldShowLandscapeGuard({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    isCoarsePointer,
    isMobileUserAgent,
    hasTouchPoints,
    hasFinePointer,
  });
}

export async function tryLockLandscapeOrientation(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const hasFinePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: fine)').matches;
  const hasTouchPoints =
    typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
  const isMobileUserAgent =
    typeof navigator !== 'undefined' && MOBILE_UA_REGEX.test(navigator.userAgent ?? '');

  if (!isCoarsePointer && !isMobileUserAgent && !(hasTouchPoints && !hasFinePointer)) {
    return false;
  }

  try {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
      | undefined;
    if (orientation && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // Expected on iOS Safari or non-fullscreen browsers where orientation.lock is restricted
  }
  return false;
}
