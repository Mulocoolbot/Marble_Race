import { memo, useId } from 'react';
import type { FlagColors, MarblePattern } from '../types/tournament';

export interface MarbleSwatchProps {
  readonly colors: FlagColors;
  readonly label: string;
  readonly code?: string;
  readonly pattern?: MarblePattern;
  readonly size?: number;
}

function renderPatternLayers(
  pattern: MarblePattern,
  colors: FlagColors,
) {
  const primary = colors[0];
  const secondary = colors[1];
  const hasThird = colors.length >= 3;
  const thirdOrPrimary = colors[2] ?? colors[0];
  const quaternary = colors[3];

  switch (pattern) {
    case 'split':
      return (
        <>
          <rect x="0" y="0" width="48" height="48" fill={primary} />
          <path d="M 24 0 L 48 0 L 48 48 L 24 48 C 19 36, 29 12, 24 0 Z" fill={secondary} />
          {hasThird ? (
            <path d="M 0 35 L 48 35 L 48 48 L 0 48 Z" fill={colors[2]} opacity="0.92" />
          ) : null}
        </>
      );
    case 'stripe':
      return (
        <>
          <rect x="0" y="0" width="48" height="48" fill={primary} />
          <rect x="16" y="0" width="16" height="48" fill={secondary} />
          <rect x="32" y="0" width="16" height="48" fill={thirdOrPrimary} />
        </>
      );
    case 'band':
      return (
        <>
          <rect x="0" y="0" width="48" height="48" fill={primary} />
          <rect x="0" y="15" width="48" height="18" fill={secondary} />
          {hasThird ? (
            <rect x="0" y="33" width="48" height="15" fill={colors[2]} />
          ) : null}
        </>
      );
    case 'tri':
      return (
        <>
          <rect x="0" y="0" width="48" height="48" fill={primary} />
          <path
            d="M-6 26 C 8 10, 28 38, 54 14 L 54 28 C 30 50, 10 22, -6 38 Z"
            fill={secondary}
            opacity="0.95"
          />
          <path
            d="M-6 36 C 12 20, 32 46, 54 26 L 54 48 L -6 48 Z"
            fill={thirdOrPrimary}
            opacity="0.92"
          />
          {quaternary ? (
            <path
              d="M-6 42 C 14 30, 32 48, 54 36 L 54 48 L -6 48 Z"
              fill={quaternary}
              opacity="0.94"
            />
          ) : null}
        </>
      );
  }
}

export const MarbleSwatch = memo(function MarbleSwatch({
  colors,
  label,
  code,
  pattern = 'tri',
  size = 36,
}: MarbleSwatchProps) {
  const rawId = useId().replace(/:/g, '');
  const clipId = `swatch-clip-${rawId}`;
  const shadeId = `swatch-shade-${rawId}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label={`${label} marble`}
      className="shrink-0 rounded-full ring-1 ring-black/10"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="24" cy="24" r="23" />
        </clipPath>
        <radialGradient id={shadeId} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.42" />
          <stop offset="55%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.32" />
        </radialGradient>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {renderPatternLayers(pattern, colors)}
        <circle cx="24" cy="24" r="23" fill={`url(#${shadeId})`} />
        <ellipse
          cx="16"
          cy="13"
          rx="6"
          ry="3.2"
          transform="rotate(-28 16 13)"
          fill="#FFFFFF"
          opacity="0.6"
        />
        {code ? (
          <g>
            <rect
              x="9"
              y="17.5"
              width="30"
              height="13"
              rx="6.5"
              fill="#FFFFFF"
              fillOpacity="0.9"
              stroke="#18181B"
              strokeOpacity="0.18"
              strokeWidth="1"
            />
            <text
              x="24"
              y="24.5"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#18181B"
              fontSize="9.5"
              fontWeight="800"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
            >
              {code}
            </text>
          </g>
        ) : null}
      </g>
    </svg>
  );
});
