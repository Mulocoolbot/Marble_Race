import { memo, useId } from 'react';
import type { FlagColors } from '../types/tournament';

export interface MarbleSwatchProps {
  readonly colors: FlagColors;
  readonly label: string;
  readonly size?: number;
}

export const MarbleSwatch = memo(function MarbleSwatch({
  colors,
  label,
  size = 36,
}: MarbleSwatchProps) {
  const rawId = useId().replace(/:/g, '');
  const clipId = `swatch-clip-${rawId}`;
  const shadeId = `swatch-shade-${rawId}`;
  const primary = colors[0];
  const secondary = colors[1];
  const tertiary = colors[2] ?? colors[1];
  const quaternary = colors[3];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label={`Kelereng ${label}`}
      className="shrink-0 rounded-full ring-1 ring-black/10"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="24" cy="24" r="23" />
        </clipPath>
        <radialGradient id={shadeId} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
          <stop offset="55%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.32" />
        </radialGradient>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="48" height="48" fill={primary} />
        <path
          d="M-6 26 C 8 10, 28 38, 54 14 L 54 28 C 30 50, 10 22, -6 38 Z"
          fill={secondary}
          opacity="0.95"
        />
        <path
          d="M-6 36 C 12 20, 32 46, 54 26 L 54 48 L -6 48 Z"
          fill={tertiary}
          opacity="0.9"
        />
        {quaternary ? (
          <path
            d="M-6 42 C 14 30, 32 48, 54 36 L 54 48 L -6 48 Z"
            fill={quaternary}
            opacity="0.92"
          />
        ) : null}
        <circle cx="24" cy="24" r="23" fill={`url(#${shadeId})`} />
        <ellipse
          cx="16"
          cy="14"
          rx="6"
          ry="3.5"
          transform="rotate(-28 16 14)"
          fill="#FFFFFF"
          opacity="0.65"
        />
      </g>
    </svg>
  );
});
