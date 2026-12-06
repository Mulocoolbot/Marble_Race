import { Mic, Radio } from 'lucide-react';
import {
  COMMENTATOR_PERSONAS,
  type CommentatorState,
} from '../../audio/commentatorEngine';
import { getBroadcastPovBadge } from '../../racing3d/cameraDirector';
import type { CameraPovMode } from '../../racing3d/cameraManager';

export interface LiveSubtitleBarProps {
  readonly commentary: CommentatorState;
  readonly activePov: CameraPovMode;
  readonly muted: boolean;
  readonly className?: string;
}

export function LiveSubtitleBar({
  commentary,
  activePov,
  muted,
  className = '',
}: LiveSubtitleBarProps) {
  const line = commentary.currentLine;
  const povLabel = getBroadcastPovBadge(line?.pov ?? activePov);
  const speaker =
    commentary.activeSpeaker ?? (line ? COMMENTATOR_PERSONAS[line.speaker] : null);

  const backendLabel = muted
    ? 'Subtitles Only'
    : commentary.ttsBackend === 'webgpu' || commentary.ttsBackend === 'wasm'
      ? `Kokoro ${commentary.ttsBackend.toUpperCase()}`
      : commentary.voiceFallbackReason !== null
        ? 'Subtitle Fallback'
        : 'Browser Voice';

  return (
    <div
      aria-label="Live Commentary Subtitle"
      aria-live="polite"
      className={`flex flex-col gap-2 rounded-2xl border border-[#242A36] border-l-4 border-l-[#E10600] bg-[#0D1016]/88 px-3.5 py-2.5 text-[#F4F6FA] backdrop-blur-sm sm:px-4 sm:py-3 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <span
            className={`mgp-skew-pill inline-flex shrink-0 items-center px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider sm:px-2.5 ${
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

          {speaker && (
            <span
              data-testid="commentator-identity-badge"
              className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-[#2C3342] bg-[#141821] px-2 py-0.5 text-[10px] font-bold text-[#F4F6FA] sm:px-2.5 sm:text-[11px]"
            >
              <span
                aria-hidden="true"
                style={{ backgroundColor: speaker.accentColor }}
                className="h-2 w-2 shrink-0 rounded-full"
              />
              <Mic className="h-3 w-3 shrink-0 text-[#9BA5B7]" aria-hidden="true" />
              <span className="truncate">{speaker.name}</span>
              <span className="text-[10px] font-medium uppercase tracking-wide text-[#9BA5B7]">
                • {speaker.role}
              </span>
            </span>
          )}
        </div>

        <span className="shrink-0 rounded-md border border-[#2C3342] bg-[#171B24] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#9BA5B7]">
          {backendLabel}
        </span>
      </div>

      <p className="line-clamp-3 text-xs leading-relaxed font-medium text-[#F4F6FA] sm:line-clamp-2 sm:text-sm">
        {line
          ? line.text
          : 'Commentary booth standing by — Alex Mercer & Elena Vance live at the circuit.'}
      </p>
    </div>
  );
}
