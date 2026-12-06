import * as THREE from 'three';
import { COUNTRY_BY_CODE } from '../data/countries';
import { getOfficialFlagUrl } from '../data/flagAssets';
import type { Country, CountryCode, MarblePattern } from '../types/tournament';
import { EMERGENCY_MARBLE_TUNING } from './physicsTuning';
import { MARBLE_RADIUS } from './trackTypes';

export interface BuiltMarbleMesh {
  readonly mesh: THREE.Mesh;
  dispose(): void;
}

export type MarbleCountrySpec = Pick<Country, 'code' | 'flagColors' | 'marblePattern'> & {
  readonly iso2?: string;
};

interface FlagCanvasCacheEntry {
  readonly canvas: HTMLCanvasElement;
  flagLoaded: boolean;
  loading: boolean;
  readonly textures: Set<THREE.CanvasTexture>;
  readonly loadPromises: Array<() => void>;
}

const FLAG_CANVAS_W = 512;
const FLAG_CANVAS_H = 256;
const FLAG_DRAW_H = 192; // 4:3 aspect at 256px half-width -> 256x192
const FLAG_PAD_Y = (FLAG_CANVAS_H - FLAG_DRAW_H) / 2; // 32px polar clamp band

const flagCanvasCache = new Map<string, FlagCanvasCacheEntry>();

function drawPattern(
  ctx: CanvasRenderingContext2D,
  pattern: MarblePattern,
  colors: readonly [string, string, ...string[]],
  w: number,
  h: number,
): void {
  const c0 = colors[0];
  const c1 = colors[1];
  const c2 = colors[2] ?? c0;

  ctx.fillStyle = c0;
  ctx.fillRect(0, 0, w, h);

  if (pattern === 'split') {
    ctx.fillStyle = c1;
    ctx.fillRect(w * 0.5, 0, w * 0.5, h);
    if (colors.length >= 3) {
      ctx.fillStyle = c2;
      ctx.fillRect(w * 0.25, 0, w * 0.14, h);
      ctx.fillRect(w * 0.75, 0, w * 0.14, h);
    }
  } else if (pattern === 'stripe') {
    const stripeCount = 8;
    const stripeW = w / stripeCount;
    for (let i = 0; i < stripeCount; i += 1) {
      ctx.fillStyle = colors[i % colors.length]!;
      ctx.fillRect(i * stripeW, 0, stripeW + 0.5, h);
    }
  } else if (pattern === 'band') {
    ctx.fillStyle = c1;
    ctx.fillRect(0, h * 0.28, w, h * 0.44);
    if (colors.length >= 3) {
      ctx.fillStyle = c2;
      ctx.fillRect(0, h * 0.66, w, h * 0.34);
    }
  } else {
    // 'tri': diagonal racing chevron livery
    ctx.fillStyle = c1;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w * 0.5, 0);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = c2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w * 0.35, 0);
    ctx.lineTo(w * 0.65, h);
    ctx.lineTo(w * 0.3, h);
    ctx.closePath();
    ctx.fill();
  }
}

function paintOfficialFlagOntoCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
): boolean {
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return false;
  }
  if (!ctx || typeof ctx.drawImage !== 'function') {
    return false;
  }

  try {
    const halfW = FLAG_CANVAS_W / 2;
    // Tile the official 4:3 flag twice horizontally so both hemispheres show the full flag cleanly
    ctx.drawImage(img, 0, FLAG_PAD_Y, halfW, FLAG_DRAW_H);
    ctx.drawImage(img, halfW, FLAG_PAD_Y, halfW, FLAG_DRAW_H);

    // Clamp top and bottom 2px border rows out to the UV poles to avoid harsh bands
    ctx.drawImage(canvas, 0, FLAG_PAD_Y, FLAG_CANVAS_W, 2, 0, 0, FLAG_CANVAS_W, FLAG_PAD_Y);
    ctx.drawImage(
      canvas,
      0,
      FLAG_PAD_Y + FLAG_DRAW_H - 2,
      FLAG_CANVAS_W,
      2,
      0,
      FLAG_PAD_Y + FLAG_DRAW_H,
      FLAG_CANVAS_W,
      FLAG_PAD_Y,
    );
    return true;
  } catch {
    return false;
  }
}

function resolveCountryIso2(country: MarbleCountrySpec): string | undefined {
  if (country.iso2) {
    return country.iso2.toLowerCase();
  }
  return COUNTRY_BY_CODE[country.code]?.iso2;
}

function getOrCreateCachedCanvasEntry(
  country: MarbleCountrySpec,
  skipFlagSvg = false,
): FlagCanvasCacheEntry | null {
  if (typeof document === 'undefined') {
    return null;
  }

  const resolvedIso2 = skipFlagSvg ? undefined : resolveCountryIso2(country);
  const flagUrl = resolvedIso2 ? getOfficialFlagUrl(resolvedIso2) : null;
  const cacheKey = flagUrl
    ? `flag:${country.code}:${resolvedIso2}`
    : `pat:${country.code}:${country.marblePattern}:${country.flagColors.join(',')}`;

  const existing = flagCanvasCache.get(cacheKey);
  if (existing) {
    if (flagUrl && !existing.flagLoaded && !existing.loading) {
      triggerSvgFlagLoad(cacheKey, existing, flagUrl);
    }
    return existing;
  }

  const canvas = document.createElement('canvas');
  canvas.width = FLAG_CANVAS_W;
  canvas.height = FLAG_CANVAS_H;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) {
    return null;
  }

  drawPattern(ctx, country.marblePattern, country.flagColors, canvas.width, canvas.height);

  const entry: FlagCanvasCacheEntry = {
    canvas,
    flagLoaded: false,
    loading: false,
    textures: new Set(),
    loadPromises: [],
  };
  flagCanvasCache.set(cacheKey, entry);

  if (flagUrl) {
    triggerSvgFlagLoad(cacheKey, entry, flagUrl);
  }

  return entry;
}

function triggerSvgFlagLoad(
  cacheKey: string,
  entry: FlagCanvasCacheEntry,
  flagUrl: string,
): void {
  if (entry.flagLoaded || entry.loading || typeof Image === 'undefined') {
    return;
  }
  entry.loading = true;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    img.onload = null;
    img.onerror = null;
    entry.loading = false;
    if (flagCanvasCache.get(cacheKey) === entry && paintOfficialFlagOntoCanvas(entry.canvas, img)) {
      entry.flagLoaded = true;
      for (const tex of entry.textures) {
        tex.needsUpdate = true;
      }
    }
    const waiters = entry.loadPromises.splice(0);
    for (const resolve of waiters) {
      resolve();
    }
  };
  img.onerror = () => {
    img.onload = null;
    img.onerror = null;
    entry.loading = false;
    const waiters = entry.loadPromises.splice(0);
    for (const resolve of waiters) {
      resolve();
    }
  };
  img.src = flagUrl;
}

export function createMarbleTextureCanvas(
  country: MarbleCountrySpec,
): HTMLCanvasElement | null {
  return getOrCreateCachedCanvasEntry(country)?.canvas ?? null;
}

export async function preloadCountryFlagTextures(
  codes: readonly CountryCode[],
  timeoutMs = 1500,
): Promise<void> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return;
  }
  const pending: Promise<void>[] = [];
  for (const code of codes) {
    const country = COUNTRY_BY_CODE[code];
    if (!country) continue;
    const entry = getOrCreateCachedCanvasEntry(country);
    if (entry && entry.loading && !entry.flagLoaded) {
      pending.push(
        new Promise<void>((resolve) => {
          entry.loadPromises.push(resolve);
        }),
      );
    }
  }
  if (pending.length === 0) {
    return;
  }
  await Promise.race([
    Promise.all(pending),
    new Promise<void>((resolve) => {
      setTimeout(resolve, timeoutMs);
    }),
  ]);
}

export function createMarbleMesh(
  country: MarbleCountrySpec,
  radius = MARBLE_RADIUS,
  options: { readonly skipFlagSvg?: boolean } = {},
): BuiltMarbleMesh {
  const geometry = new THREE.SphereGeometry(radius, 32, 24);
  const entry = getOrCreateCachedCanvasEntry(country, options.skipFlagSvg ?? false);
  let texture: THREE.CanvasTexture | null = null;

  if (entry) {
    texture = new THREE.CanvasTexture(entry.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    entry.textures.add(texture);
  }

  const material = new THREE.MeshPhysicalMaterial({
    color: texture ? '#FFFFFF' : country.flagColors[0],
    map: texture,
    roughness: 0.14,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `marble-${country.code}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  let meshDisposed = false;

  return {
    mesh,
    dispose() {
      if (meshDisposed) return;
      meshDisposed = true;
      geometry.dispose();
      material.dispose();
      if (texture) {
        entry?.textures.delete(texture);
        texture.dispose();
      }
    },
  };
}

export const EMERGENCY_MARBLE_COLORS = ['#09090B', '#FFFFFF'] as const;

function drawEmergencyBwCheckeredPattern(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  ctx.fillStyle = EMERGENCY_MARBLE_COLORS[1];
  ctx.fillRect(0, 0, w, h);

  // Polar jet-black safety-car racing caps with crisp white pinstripes
  const bandTop = Math.round(h * 0.19);
  const bandBot = Math.round(h * 0.81);
  ctx.fillStyle = EMERGENCY_MARBLE_COLORS[0];
  ctx.fillRect(0, 0, w, bandTop);
  ctx.fillRect(0, bandBot, w, h - bandBot);

  ctx.fillStyle = EMERGENCY_MARBLE_COLORS[1];
  ctx.fillRect(0, Math.round(bandTop * 0.55), w, 6);
  ctx.fillRect(0, bandBot + Math.round((h - bandBot) * 0.45) - 3, w, 6);

  // High-contrast Black & White checkered safety-car equatorial grid
  const cols = 12;
  const rows = 4;
  const cellW = w / cols;
  const cellH = (bandBot - bandTop) / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      ctx.fillStyle =
        (r + c) % 2 === 0 ? EMERGENCY_MARBLE_COLORS[0] : EMERGENCY_MARBLE_COLORS[1];
      ctx.fillRect(c * cellW, bandTop + r * cellH, cellW + 0.5, cellH + 0.5);
    }
  }
}

function getOrCreateEmergencyBwCanvasEntry(): FlagCanvasCacheEntry | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const cacheKey = 'emr:bw-checkered';
  const existing = flagCanvasCache.get(cacheKey);
  if (existing) {
    return existing;
  }

  const canvas = document.createElement('canvas');
  canvas.width = FLAG_CANVAS_W;
  canvas.height = FLAG_CANVAS_H;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) {
    return null;
  }

  drawEmergencyBwCheckeredPattern(ctx, canvas.width, canvas.height);

  const entry: FlagCanvasCacheEntry = {
    canvas,
    flagLoaded: false,
    loading: false,
    textures: new Set(),
    loadPromises: [],
  };
  flagCanvasCache.set(cacheKey, entry);
  return entry;
}

/**
 * Creates a high-contrast Black & White checkered Safety-Car Emergency Marble mesh.
 */
export function createEmergencyMarbleMesh(
  radius = MARBLE_RADIUS * EMERGENCY_MARBLE_TUNING.radiusMultiplier,
): BuiltMarbleMesh {
  const geometry = new THREE.SphereGeometry(radius, 32, 24);
  const entry = getOrCreateEmergencyBwCanvasEntry();
  let texture: THREE.CanvasTexture | null = null;

  if (entry) {
    texture = new THREE.CanvasTexture(entry.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    entry.textures.add(texture);
  }

  const material = new THREE.MeshPhysicalMaterial({
    color: texture ? '#FFFFFF' : EMERGENCY_MARBLE_COLORS[0],
    map: texture,
    roughness: 0.14,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'marble-emergency';
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  let meshDisposed = false;

  return {
    mesh,
    dispose() {
      if (meshDisposed) return;
      meshDisposed = true;
      geometry.dispose();
      material.dispose();
      if (texture) {
        entry?.textures.delete(texture);
        texture.dispose();
      }
    },
  };
}

export function getMarbleTextureCacheStats(): {
  readonly cachedCanvases: number;
  readonly loadedFlags: number;
  readonly activeTextures: number;
} {
  let loadedFlags = 0;
  let activeTextures = 0;
  for (const entry of flagCanvasCache.values()) {
    if (entry.flagLoaded) {
      loadedFlags += 1;
    }
    activeTextures += entry.textures.size;
  }
  return {
    cachedCanvases: flagCanvasCache.size,
    loadedFlags,
    activeTextures,
  };
}

export function clearMarbleTextureCacheForTest(): void {
  flagCanvasCache.clear();
}
