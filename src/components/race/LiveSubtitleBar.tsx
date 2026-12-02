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
      className="flex min-h-[48px] items-center justify-between gap-3 rounded-2xl border border-zinc-800/80 bg-zinc-950 px-4 py-2.5 text-white"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
            commentary.isSpeaking && !muted
              ? 'bg-red-600 text-white'
              : 'bg-zinc-800 text-zinc-300'
          }`}
        >
          <Radio className="h-3 w-3" aria-hidden="true" />
          <span>{povLabel}</span>
        </span>
        <p className="truncate text-xs font-medium text-zinc-100 sm:text-sm">
          {line
            ? line.text
            : 'Commentary feed standing by — live race telemetry connected.'}
        </p>
      </div>

      {muted ? (
        <span className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          Subtitles Only
        </span>
      ) : commentary.voiceFallbackReason !== null ? (
        <span className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          Subtitle Fallback
        </span>
      ) : null}
    </div>
  );
}
