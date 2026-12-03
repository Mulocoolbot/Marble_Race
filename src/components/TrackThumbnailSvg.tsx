import { useMemo } from 'react';
import { STADIUM_THEMES } from '../racing3d/stadiumThemes';
import { getTrackForRound } from '../racing3d/tracks';

export interface TrackThumbnailSvgProps {
  readonly globalRound: number;
  readonly className?: string;
}

const VIEW_W = 180;
const VIEW_H = 96;
const PAD = 14;

export function TrackThumbnailSvg({ globalRound, className = '' }: TrackThumbnailSvgProps) {
  const safeRound = Math.min(70, Math.max(1, Math.round(globalRound)));
  const track = getTrackForRound(safeRound);
  const theme = STADIUM_THEMES[track.stadiumTheme];

  const geometry = useMemo(() => {
    const pts = track.controlPoints;
    if (pts.length === 0) {
      return { pathD: 'M 20 48 L 160 48', startX: 20, startY: 48 };
    }

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const cp of pts) {
      const [x, , z] = cp.position;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }

    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const availW = VIEW_W - PAD * 2;
    const availH = VIEW_H - PAD * 2;
    const scale = Math.min(availW / spanX, availH / spanZ);
    const offsetX = PAD + (availW - spanX * scale) * 0.5;
    const offsetY = PAD + (availH - spanZ * scale) * 0.5;

    const mapped = pts.map((cp) => ({
      x: Number((offsetX + (cp.position[0] - minX) * scale).toFixed(1)),
      y: Number((offsetY + (cp.position[2] - minZ) * scale).toFixed(1)),
    }));

    const segments = mapped.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`);
    segments.push('Z');

    return {
      pathD: segments.join(' '),
      startX: mapped[0]!.x,
      startY: mapped[0]!.y,
    };
  }, [track]);

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-[#242A36] bg-[#0D1016] ${className}`.trim()}
    >
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={`${track.name} circuit preview`}
        className="h-full w-full"
      >
        <rect x="0" y="0" width={VIEW_W} height={VIEW_H} fill="#0D1016" />
        <rect x="0" y="0" width="4" height={VIEW_H} fill={theme.bannerColor} />
        <line x1="0" y1="32" x2={VIEW_W} y2="32" stroke="#181D27" strokeWidth="1" />
        <line x1="0" y1="64" x2={VIEW_W} y2="64" stroke="#181D27" strokeWidth="1" />
        <line x1="60" y1="0" x2="60" y2={VIEW_H} stroke="#181D27" strokeWidth="1" />
        <line x1="120" y1="0" x2="120" y2={VIEW_H} stroke="#181D27" strokeWidth="1" />

        <path
          d={geometry.pathD}
          fill="none"
          stroke="#273041"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={geometry.pathD}
          fill="none"
          stroke={theme.bannerColor}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx={geometry.startX}
          cy={geometry.startY}
          r="4.2"
          fill="#E10600"
          stroke="#F4F6FA"
          strokeWidth="1.5"
        />
      </svg>
    </div>
  );
}
