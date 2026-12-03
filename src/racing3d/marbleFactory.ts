import * as THREE from 'three';
import type { Country, MarblePattern } from '../types/tournament';
import { EMERGENCY_MARBLE_TUNING } from './physicsTuning';
import { MARBLE_RADIUS } from './trackTypes';

export interface BuiltMarbleMesh {
  readonly mesh: THREE.Mesh;
  dispose(): void;
}

function getRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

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

function drawCodeBadge(
  ctx: CanvasRenderingContext2D,
  code: string,
  cx: number,
  cy: number,
  primaryHex: string,
): void {
  const isBrightBg = getRelativeLuminance(primaryHex) > 0.55;
  const pillBg = isBrightBg ? '#09090B' : '#FAFAFA';
  const pillText = isBrightBg ? '#FAFAFA' : '#09090B';
  const ringColor = isBrightBg ? '#FAFAFA' : '#09090B';

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 42, 0, Math.PI * 2);
  ctx.fillStyle = pillBg;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = ringColor;
  ctx.stroke();

  ctx.fillStyle = pillText;
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, cx, cy + 2);
  ctx.restore();
}

export function createMarbleTextureCanvas(
  country: Pick<Country, 'code' | 'flagColors' | 'marblePattern'>,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;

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
  drawCodeBadge(ctx, country.code, canvas.width * 0.25, canvas.height * 0.5, country.flagColors[0]);
  drawCodeBadge(ctx, country.code, canvas.width * 0.75, canvas.height * 0.5, country.flagColors[0]);

  return canvas;
}

export function createMarbleMesh(
  country: Pick<Country, 'code' | 'flagColors' | 'marblePattern'>,
  radius = MARBLE_RADIUS,
): BuiltMarbleMesh {
  const geometry = new THREE.SphereGeometry(radius, 32, 24);
  const canvas = createMarbleTextureCanvas(country);
  let texture: THREE.CanvasTexture | null = null;

  if (canvas) {
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
  }

  const material = new THREE.MeshPhysicalMaterial({
    color: texture ? '#FFFFFF' : country.flagColors[0],
    map: texture,
    roughness: 0.16,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `marble-${country.code}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return {
    mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
      texture?.dispose();
    },
  };
}

/**
 * Creates a high-visibility yellow/black hazard Emergency Marble mesh.
 */
export function createEmergencyMarbleMesh(
  radius = MARBLE_RADIUS * EMERGENCY_MARBLE_TUNING.radiusMultiplier,
): BuiltMarbleMesh {
  const built = createMarbleMesh(
    {
      code: 'EMR',
      flagColors: ['#FACC15', '#18181B', '#F59E0B'],
      marblePattern: 'tri',
    },
    radius,
  );
  built.mesh.name = 'marble-emergency';
  return built;
}
