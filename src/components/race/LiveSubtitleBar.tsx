import { Radio } from 'lucide-react';
import type { CommentatorState } from '../../audio/commentatorEngine';
import type { CameraPovMode } from '../../racing3d/cameraManager';

export interface LiveSubtitleBarProps {
  readonly commentary: CommentatorState;
  readonly activePov: CameraPovMode;
  readonly muted: boolean;
}

const POV_BADGE_LABELS: Readonly<Record<CameraPovMode, string>> = {
  follow_leader: 'FOLLOW',
  racer_3rd_person: 'ONBOARD',
  trackside: 'TRACKSIDE',
  drone: 'DRONE',
  spectator: 'GRANDSTAND',
  incident_replay: 'REPLAY',
};

export function LiveSubtitleBar({ commentary, activePov, muted }: LiveSubtitleBarProps) {
  const line = commentary.currentLine;
  const povLabel = POV_BADGE_LABELS[line?.pov ?? activePov];

  return (
    <div
      aria-label="Live Commentary Subtitle"
      aria-live="polite"
      className="flex min-h-[48px] items-center justify-between gap-3 rounded-2xl border border-[#242A36] border-l-4 border-l-[#E10600] bg-[#0D1016] px-4 py-2.5 text-[#F4F6FA]"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`mgp-skew-pill inline-flex shrink-0 items-center px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
            commentary.isSpeaking && !muted
              ? 'bg-[#E10600] text-white'
              : 'bg-[#171B24] text-[#9BA5B7] ring-1 ring-[#2C3342]'
          }`}
        >
          <span className="inline-flex items-center gap-1">
            <Radio className="h-3 w-3" aria-hidden="true" />
            <span>{povLabel}</span>
          </span>
        </span>
        <p className="truncate text-xs font-medium text-[#F4F6FA] sm:text-sm">
          {line
            ? line.text
            : 'Commentary feed standing by — live race telemetry connected.'}
        </p>
      </div>

      {muted ? (
        <span className="shrink-0 rounded-md border border-[#2C3342] bg-[#171B24] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#9BA5B7]">
          Subtitles Only
        </span>
      ) : commentary.voiceFallbackReason !== null ? (
        <span className="shrink-0 rounded-md border border-[#2C3342] bg-[#171B24] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#9BA5B7]">
          Subtitle Fallback
        </span>
      ) : null}
    </div>
  );
}
