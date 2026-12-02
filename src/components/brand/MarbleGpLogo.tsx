import { useId } from 'react';

export interface MarbleGpLogoProps {
  readonly variant?: 'full' | 'mark' | 'compact';
  readonly size?: 'sm' | 'md' | 'lg' | 'xl';
  readonly animated?: boolean;
  readonly className?: string;
  readonly decorative?: boolean;
}

const MARK_DIMENSIONS: Readonly<Record<NonNullable<MarbleGpLogoProps['size']>, { readonly width: number; readonly height: number }>> = {
  sm: { width: 28, height: 28 },
  md: { width: 38, height: 38 },
  lg: { width: 52, height: 52 },
  xl: { width: 68, height: 68 },
};

const FULL_DIMENSIONS: Readonly<Record<NonNullable<MarbleGpLogoProps['size']>, { readonly width: number; readonly height: number }>> = {
  sm: { width: 136, height: 32 },
  md: { width: 176, height: 40 },
  lg: { width: 236, height: 54 },
  xl: { width: 292, height: 68 },
};

const COMPACT_DIMENSIONS: Readonly<Record<NonNullable<MarbleGpLogoProps['size']>, { readonly width: number; readonly height: number }>> = {
  sm: { width: 96, height: 28 },
  md: { width: 124, height: 36 },
  lg: { width: 160, height: 46 },
  xl: { width: 196, height: 56 },
};

export function MarbleGpLogo({
  variant = 'full',
  size = 'md',
  animated = false,
  className = '',
  decorative = false,
}: MarbleGpLogoProps) {
  const uid = useId().replace(/:/g, '');
  const carbonId = `mgp-carbon-${uid}`;
  const redId = `mgp-red-${uid}`;
  const silverId = `mgp-silver-${uid}`;
  const sphereId = `mgp-sphere-${uid}`;

  const a11yProps = decorative
    ? ({ 'aria-hidden': true } as const)
    : ({ role: 'img', 'aria-label': 'Marble GP' } as const);

  if (variant === 'mark') {
    const dims = MARK_DIMENSIONS[size];
    return (
      <svg
        width={dims.width}
        height={dims.height}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${animated ? 'mgp-logo-pulse' : ''} ${className}`.trim()}
        {...a11yProps}
      >
        <defs>
          <linearGradient id={carbonId} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1B202B" />
            <stop offset="100%" stopColor="#0A0C10" />
          </linearGradient>
          <linearGradient id={redId} x1="8" y1="12" x2="54" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF2820" />
            <stop offset="100%" stopColor="#E10600" />
          </linearGradient>
          <linearGradient id={sphereId} x1="30" y1="20" x2="54" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F4F6FA" />
            <stop offset="55%" stopColor="#B4BDCB" />
            <stop offset="100%" stopColor="#657084" />
          </linearGradient>
        </defs>
        <path
          d="M12 6H58L52 58H6L12 6Z"
          fill={`url(#${carbonId})`}
          stroke="#2E3646"
          strokeWidth="2"
        />
        <path d="M13 47L23 17H32L22 47H13Z" fill={`url(#${redId})`} />
        <path d="M26 47L36 17H42L32 47H26Z" fill="#F4F6FA" fillOpacity="0.95" />
        <circle cx="43" cy="35" r="11.5" fill={`url(#${sphereId})`} stroke="#0A0C10" strokeWidth="2.2" />
        <path
          d="M34 40.5C38.2 33 44.5 29 52.5 28.5"
          stroke="#E10600"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <circle cx="39" cy="30" r="2.4" fill="#F4F6FA" fillOpacity="0.9" />
      </svg>
    );
  }

  const dims = variant === 'compact' ? COMPACT_DIMENSIONS[size] : FULL_DIMENSIONS[size];
  const viewBox = variant === 'compact' ? '0 0 210 64' : '0 0 280 64';

  return (
    <svg
      width={dims.width}
      height={dims.height}
      viewBox={viewBox}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${animated ? 'mgp-logo-pulse' : ''} ${className}`.trim()}
      {...a11yProps}
    >
      <defs>
        <linearGradient id={carbonId} x1="4" y1="6" x2="60" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1A1F2B" />
          <stop offset="100%" stopColor="#0A0C10" />
        </linearGradient>
        <linearGradient id={redId} x1="10" y1="12" x2="268" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF251E" />
          <stop offset="100%" stopColor="#E10600" />
        </linearGradient>
        <linearGradient id={silverId} x1="68" y1="14" x2="220" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F4F6FA" />
          <stop offset="70%" stopColor="#D6DCE8" />
          <stop offset="100%" stopColor="#9BA5B7" />
        </linearGradient>
        <linearGradient id={sphereId} x1="30" y1="20" x2="54" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F4F6FA" />
          <stop offset="55%" stopColor="#B4BDCB" />
          <stop offset="100%" stopColor="#657084" />
        </linearGradient>
      </defs>

      <path
        d="M10 8H56L50 56H4L10 8Z"
        fill={`url(#${carbonId})`}
        stroke="#2E3646"
        strokeWidth="2"
      />
      <path d="M12 46L21 18H29L20 46H12Z" fill={`url(#${redId})`} />
      <path d="M24 46L33 18H38.5L29.5 46H24Z" fill="#F4F6FA" />
      <circle cx="40.5" cy="35" r="10.5" fill={`url(#${sphereId})`} stroke="#0A0C10" strokeWidth="2" />
      <path
        d="M32.5 39.5C36.3 33 42 29.3 49 29"
        stroke="#E10600"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="37" cy="30.5" r="2.2" fill="#F4F6FA" fillOpacity="0.9" />

      {variant === 'compact' ? (
        <>
          <text
            x="66"
            y="41"
            fill={`url(#${silverId})`}
            fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
            fontSize="24"
            fontWeight="900"
            fontStyle="italic"
            letterSpacing="-0.8"
          >
            MARBLE
          </text>
          <path d="M162 15H204L198 47H156L162 15Z" fill={`url(#${redId})`} />
          <text
            x="167"
            y="40"
            fill="#F4F6FA"
            fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
            fontSize="22"
            fontWeight="900"
            fontStyle="italic"
            letterSpacing="-0.5"
          >
            GP
          </text>
          <path d="M64 50H198L195 54H61L64 50Z" fill="#E10600" />
        </>
      ) : (
        <>
          <text
            x="68"
            y="41"
            fill={`url(#${silverId})`}
            fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
            fontSize="29"
            fontWeight="900"
            fontStyle="italic"
            letterSpacing="-1"
          >
            MARBLE
          </text>
          <path d="M206 13H268L260 47H198L206 13Z" fill={`url(#${redId})`} />
          <path d="M200 13H204L196 47H192L200 13Z" fill="#F4F6FA" fillOpacity="0.88" />
          <text
            x="213"
            y="41"
            fill="#F4F6FA"
            fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
            fontSize="27"
            fontWeight="900"
            fontStyle="italic"
            letterSpacing="-0.8"
          >
            GP
          </text>
          <path d="M65 51H261L258 55H62L65 51Z" fill={`url(#${redId})`} />
          <path d="M202 51H261L258 55H199L202 51Z" fill="#F4F6FA" fillOpacity="0.4" />
        </>
      )}
    </svg>
  );
}
