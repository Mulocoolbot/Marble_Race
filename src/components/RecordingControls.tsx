import { useSyncExternalStore } from 'react';
import { AlertCircle, Check, Square, X } from 'lucide-react';
import {
  formatRecordingDuration,
  getVideoRecorder,
  type VideoRecorderService,
} from '../services/videoRecorder';

export interface RecordingControlsProps {
  readonly variant: 'header' | 'race_hud';
  readonly eventLabel: string;
  readonly disabled?: boolean;
  readonly getCanvas?: () => HTMLCanvasElement | null;
  readonly getAudioStream?: () => MediaStream | null;
  readonly recorder?: VideoRecorderService;
}

export function RecordingControls({
  variant,
  eventLabel,
  disabled = false,
  getCanvas,
  getAudioStream,
  recorder,
}: RecordingControlsProps) {
  const service = recorder ?? getVideoRecorder();
  const state = useSyncExternalStore(service.subscribe, service.getState, service.getState);

  const targetMode = variant === 'header' ? 'full_event' : 'race_canvas';
  const isTargetRecording = state.status === 'recording' && state.mode === targetMode;
  const isOtherRecording = state.status === 'recording' && state.mode !== targetMode;
  const isTransitioning = state.status === 'starting' || state.status === 'stopping';
  const durationText = formatRecordingDuration(state.elapsedMs);

  const handleToggle = () => {
    service.clearError();
    if (isTargetRecording) {
      void service.stopRecording();
      return;
    }
    if (variant === 'header') {
      void service.startFullEventRecording({ eventLabel });
      return;
    }
    const canvas = getCanvas?.() ?? null;
    if (!canvas) {
      return;
    }
    void service.startRaceCanvasRecording({
      canvas,
      eventLabel,
      fps: 60,
      audioStream: getAudioStream?.() ?? undefined,
    });
  };

  if (variant === 'race_hud') {
    const canStart = isTargetRecording || (!disabled && !isOtherRecording && !isTransitioning);
    return (
      <div className="relative flex items-center gap-1.5">
        <button
          type="button"
          data-testid="rec-race-button"
          disabled={!canStart}
          onClick={handleToggle}
          aria-pressed={isTargetRecording}
          aria-label={isTargetRecording ? 'Stop Race Recording' : 'Record Race (1-Click)'}
          className={`mgp-skew-pill inline-flex min-h-[34px] items-center border px-2 py-1 text-[11px] font-extrabold uppercase tracking-wider transition-all duration-150 ease-out active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] sm:min-h-[36px] sm:px-3 sm:py-1.5 sm:text-xs ${
            isTargetRecording
              ? 'border-[#FF7B76] bg-[#E10600] text-white shadow-[0_0_16px_rgba(225,6,0,0.45)]'
              : 'border-[#343D4E] bg-[#0A0C10]/92 text-[#F4F6FA] hover:border-[#E10600]/80 hover:bg-[#171B24]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {isTargetRecording ? (
              <>
                <span
                  aria-hidden="true"
                  className="mgp-rec-dot h-2 w-2 rounded-full bg-white"
                />
                <span>REC</span>
                <span data-testid="rec-timer" className="tabular-nums font-mono">
                  {durationText}
                </span>
                <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
              </>
            ) : (
              <>
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#E10600]" />
                <span>{state.status === 'starting' ? 'REC...' : 'REC'}</span>
              </>
            )}
          </span>
        </button>

        <button
          type="button"
          data-testid="rec-autosave-toggle"
          aria-pressed={state.autoSaveOnRaceFinish}
          aria-label="Toggle Auto-Save on Race Finish"
          onClick={() => service.setAutoSaveOnRaceFinish(!state.autoSaveOnRaceFinish)}
          title="Auto-save video file when race finishes"
          className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2 text-[10px] font-bold uppercase tracking-wider transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
            state.autoSaveOnRaceFinish
              ? 'border-emerald-500/45 bg-[#0A0C10]/92 text-emerald-300 hover:bg-[#171B24]'
              : 'border-[#2C3342] bg-[#0A0C10]/85 text-[#9BA5B7] hover:text-[#F4F6FA]'
          }`}
        >
          {state.autoSaveOnRaceFinish && <Check className="h-3 w-3" aria-hidden="true" />}
          <span>Auto</span>
        </button>

        {state.errorMessage && (
          <div
            role="alert"
            className="absolute right-0 top-11 z-40 flex w-[min(18rem,calc(100vw-2rem))] items-start justify-between gap-2 rounded-xl border border-[#E10600]/60 bg-[#11141B] p-3 text-xs text-[#FFD4D2] shadow-2xl"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E10600]" aria-hidden="true" />
              <span>{state.errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => service.clearError()}
              aria-label="Dismiss recording error"
              className="rounded p-1 text-[#9BA5B7] hover:bg-[#171B24] hover:text-[#F4F6FA]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex items-center">
      <button
        type="button"
        data-testid="rec-full-event-button"
        disabled={disabled || isOtherRecording || isTransitioning}
        onClick={handleToggle}
        aria-pressed={isTargetRecording}
        aria-label={isTargetRecording ? 'Stop Full Event Recording' : 'Record Full Event'}
        className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-bold uppercase tracking-wider transition-all duration-150 ease-out active:scale-[0.98] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E10600] ${
          isTargetRecording
            ? 'border-[#E10600] bg-[#E10600]/20 text-[#F4F6FA] shadow-[0_0_16px_rgba(225,6,0,0.28)]'
            : 'border-[#2C3342] bg-[#11141B] text-[#F4F6FA] hover:border-[#E10600]/60 hover:bg-[#171B24]'
        }`}
      >
        {isTargetRecording ? (
          <>
            <span aria-hidden="true" className="mgp-rec-dot h-2.5 w-2.5 rounded-full bg-[#E10600]" />
            <span>REC</span>
            <span data-testid="rec-timer" className="tabular-nums font-mono text-[#F4F6FA]">
              {durationText}
            </span>
          </>
        ) : isOtherRecording ? (
          <>
            <span aria-hidden="true" className="mgp-rec-dot h-2 w-2 rounded-full bg-[#E10600]" />
            <span>Race REC</span>
            <span className="tabular-nums font-mono text-[#9BA5B7]">{durationText}</span>
          </>
        ) : (
          <>
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#E10600]" />
            <span className="hidden sm:inline">
              {state.status === 'starting' ? 'Starting...' : 'REC Event'}
            </span>
            <span className="sm:hidden">REC</span>
          </>
        )}
      </button>

      {state.errorMessage && (
        <div
          role="alert"
          className="absolute right-0 top-13 z-40 w-[min(18rem,calc(100vw-2rem))] space-y-2 rounded-xl border border-[#E10600]/60 bg-[#11141B] p-3 text-xs text-[#FFD4D2] shadow-2xl"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E10600]" aria-hidden="true" />
            <span>{state.errorMessage}</span>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => service.clearError()}
              className="rounded-lg border border-[#2C3342] bg-[#171B24] px-2.5 py-1 text-[11px] font-semibold text-[#F4F6FA] hover:bg-[#1E2430]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
