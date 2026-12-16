export type PerformanceMode = 'auto' | 'balanced' | 'performance';
export type ResolvedPerformanceTier = 'balanced' | 'performance';

export interface PerformanceDeviceProbe {
  readonly hardwareConcurrency?: number;
  readonly deviceMemoryGb?: number;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
  readonly maxTouchPoints?: number;
}

export interface ResolvedPerformanceProfile {
  readonly requestedMode: PerformanceMode;
  readonly tier: ResolvedPerformanceTier;
  readonly maxPixelRatio: number;
  readonly shadowsEnabled: boolean;
  readonly shadowMapSize: number;
  readonly sceneryDensityScale: number;
  readonly particleDensityScale: number;
  readonly allowLocalLlm: boolean;
}

export function isPerformanceMode(value: unknown): value is PerformanceMode {
  return value === 'auto' || value === 'balanced' || value === 'performance';
}

function readNavigatorProbe(): PerformanceDeviceProbe {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { readonly deviceMemory?: number })
    : undefined;
  const win = typeof window !== 'undefined' ? window : undefined;
  return {
    hardwareConcurrency: nav?.hardwareConcurrency,
    deviceMemoryGb: nav?.deviceMemory,
    viewportWidth: win?.innerWidth,
    viewportHeight: win?.innerHeight,
    maxTouchPoints: nav?.maxTouchPoints,
  };
}

/**
 * Inspects device CPU cores, memory, and mobile viewport dimensions to pick a safe default tier.
 */
export function detectDevicePerformanceTier(
  probe?: PerformanceDeviceProbe,
): ResolvedPerformanceTier {
  const fallback = probe ? {} : readNavigatorProbe();
  const cores = probe?.hardwareConcurrency ?? fallback.hardwareConcurrency ?? 0;
  const memGb = probe?.deviceMemoryGb ?? fallback.deviceMemoryGb ?? 0;
  const width = probe?.viewportWidth ?? fallback.viewportWidth ?? 0;
  const height = probe?.viewportHeight ?? fallback.viewportHeight ?? 0;
  const touchPoints = probe?.maxTouchPoints ?? fallback.maxTouchPoints ?? 0;

  if (cores > 0 && cores <= 4) {
    return 'performance';
  }
  if (memGb > 0 && memGb <= 4) {
    return 'performance';
  }
  if (width > 0 && width < 640) {
    return 'performance';
  }
  const minDim = width > 0 && height > 0 ? Math.min(width, height) : width || height;
  if (minDim > 0 && minDim < 768 && touchPoints > 0) {
    return 'performance';
  }

  return 'balanced';
}

/**
 * Resolves the concrete rendering, scenery, particle, and LLM budget for a performance preset.
 */
export function resolvePerformanceProfile(
  mode: PerformanceMode,
  probe?: PerformanceDeviceProbe,
): ResolvedPerformanceProfile {
  const tier: ResolvedPerformanceTier =
    mode === 'auto' ? detectDevicePerformanceTier(probe) : mode;

  if (tier === 'performance') {
    return {
      requestedMode: mode,
      tier: 'performance',
      maxPixelRatio: 1.0,
      shadowsEnabled: false,
      shadowMapSize: 0,
      sceneryDensityScale: 0.6,
      particleDensityScale: 0.6,
      allowLocalLlm: false,
    };
  }

  return {
    requestedMode: mode,
    tier: 'balanced',
    maxPixelRatio: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    sceneryDensityScale: 1.0,
    particleDensityScale: 1.0,
    allowLocalLlm: true,
  };
}

export function isLocalAiAllowedForProfile(
  profile: ResolvedPerformanceProfile,
  userEnabled: boolean,
): boolean {
  return userEnabled && profile.allowLocalLlm;
}
