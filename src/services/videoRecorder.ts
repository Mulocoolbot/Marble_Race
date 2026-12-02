import { getAudioMasterBus } from '../audio/audioMasterBus';

export type RecordingMode = 'race_canvas' | 'full_event';
export type RecordingStatus = 'idle' | 'starting' | 'recording' | 'stopping' | 'error';

export interface VideoRecorderSupport {
  readonly mediaRecorder: boolean;
  readonly displayMedia: boolean;
  readonly canvasCapture: boolean;
}

export interface VideoRecorderState {
  readonly status: RecordingStatus;
  readonly mode: RecordingMode | null;
  readonly eventLabel: string;
  readonly elapsedMs: number;
  readonly autoSaveOnRaceFinish: boolean;
  readonly mimeType: string | null;
  readonly lastSavedFilename: string | null;
  readonly errorMessage: string | null;
  readonly supported: VideoRecorderSupport;
}

export interface ExtendedDisplayMediaStreamOptions extends DisplayMediaStreamOptions {
  readonly preferCurrentTab?: boolean;
}

export interface RaceCanvasRecordingOptions {
  readonly canvas: HTMLCanvasElement;
  readonly eventLabel: string;
  readonly fps?: number;
  readonly audioStream?: MediaStream | null;
}

export interface FullEventRecordingOptions {
  readonly eventLabel: string;
}

export interface VideoRecorderServiceOptions {
  readonly revokeDelayMs?: number;
  readonly stopWatchdogMs?: number;
  readonly getAudioStream?: () => MediaStream | null;
}

export interface VideoRecorderService {
  startRaceCanvasRecording(options: RaceCanvasRecordingOptions): Promise<boolean>;
  startFullEventRecording(options: FullEventRecordingOptions): Promise<boolean>;
  stopRecording(): Promise<string | null>;
  abortAndReleaseStreams(): void;
  handleRaceCompleted(): Promise<string | null>;
  setAutoSaveOnRaceFinish(enabled: boolean): void;
  clearError(): void;
  getState(): VideoRecorderState;
  subscribe(listener: (state: VideoRecorderState) => void): () => void;
  dispose(): void;
}

export const PREFERRED_AUDIO_VIDEO_MIME_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=h264,aac',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

export const PREFERRED_VIDEO_ONLY_MIME_TYPES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export const PREFERRED_RECORDING_MIME_TYPES = PREFERRED_AUDIO_VIDEO_MIME_TYPES;

export function getSupportedMimeTypeCandidates(
  mediaRecorderCtor: typeof MediaRecorder | undefined = globalThis.MediaRecorder,
  hasAudio = true,
): string[] {
  if (!mediaRecorderCtor || typeof mediaRecorderCtor.isTypeSupported !== 'function') {
    return [];
  }
  const palette = hasAudio ? PREFERRED_AUDIO_VIDEO_MIME_TYPES : PREFERRED_VIDEO_ONLY_MIME_TYPES;
  const supported: string[] = [];
  for (const mime of palette) {
    try {
      if (mediaRecorderCtor.isTypeSupported(mime)) {
        supported.push(mime);
      }
    } catch {
      // Ignore browsers that throw on unfamiliar codec strings (e.g., older Safari/Firefox)
    }
  }
  return supported;
}

export function resolveSupportedMimeType(
  mediaRecorderCtor: typeof MediaRecorder | undefined = globalThis.MediaRecorder,
  hasAudio = true,
): string | null {
  return getSupportedMimeTypeCandidates(mediaRecorderCtor, hasAudio)[0] ?? null;
}

export function getExtensionForMimeType(mimeType: string | null): 'mp4' | 'webm' {
  if (mimeType && mimeType.toLowerCase().includes('mp4')) {
    return 'mp4';
  }
  return 'webm';
}

export function sanitizeEventSlug(eventLabel: string): string {
  const cleaned = eventLabel
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : 'Event';
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

export function buildRecordingFilename(
  eventLabel: string,
  mimeType: string | null,
  date: Date = new Date(),
): string {
  const slug = sanitizeEventSlug(eventLabel);
  const stamp = [
    date.getFullYear(),
    padTwo(date.getMonth() + 1),
    padTwo(date.getDate()),
    '-',
    padTwo(date.getHours()),
    padTwo(date.getMinutes()),
    padTwo(date.getSeconds()),
  ].join('');
  const ext = getExtensionForMimeType(mimeType);
  return `MarbleGP_${slug}_${stamp}.${ext}`;
}

export function formatRecordingDuration(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${padTwo(hours)}:${padTwo(minutes)}:${padTwo(seconds)}`;
  }
  return `${padTwo(minutes)}:${padTwo(seconds)}`;
}

export function mapDisplayMediaError(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = String((error as { name?: unknown }).name ?? '');
    switch (name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return 'Screen recording permission was denied or cancelled. Allow tab sharing to record the full broadcast event.';
      case 'NotFoundError':
        return 'No capture source was found for screen recording.';
      case 'NotSupportedError':
      case 'TypeError':
      case 'OverconstrainedError':
        return 'Full event tab recording is not supported in this browser environment.';
      case 'AbortError':
        return 'Screen recording setup was interrupted before capture started.';
      default:
        break;
    }
  }
  return error instanceof Error && error.message
    ? error.message
    : 'Unable to start screen recording.';
}

function isRetryableDisplayConstraintError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) {
    return false;
  }
  const name = String((error as { name?: unknown }).name ?? '');
  return name === 'TypeError' || name === 'OverconstrainedError' || name === 'NotSupportedError';
}

type CaptureStreamCanvas = HTMLCanvasElement & {
  captureStream?: (frameRate?: number) => MediaStream;
};

function detectRecorderSupport(): VideoRecorderSupport {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const hasDoc = typeof document !== 'undefined';
  const probeCanvas = hasDoc
    ? (document.createElement('canvas') as CaptureStreamCanvas)
    : null;
  return {
    mediaRecorder: typeof globalThis.MediaRecorder === 'function',
    displayMedia: Boolean(nav?.mediaDevices && typeof nav.mediaDevices.getDisplayMedia === 'function'),
    canvasCapture: Boolean(probeCanvas && typeof probeCanvas.captureStream === 'function'),
  };
}

interface ClonedAudioTracksResult {
  readonly tracks: MediaStreamTrack[];
  readonly owned: MediaStreamTrack[];
}

function cloneTracksSafely(stream: MediaStream | null | undefined): ClonedAudioTracksResult {
  if (!stream || typeof stream.getAudioTracks !== 'function') {
    return { tracks: [], owned: [] };
  }
  const tracks: MediaStreamTrack[] = [];
  const owned: MediaStreamTrack[] = [];
  for (const track of stream.getAudioTracks()) {
    if (track.readyState === 'ended') continue;
    if (typeof track.clone === 'function') {
      const cloned = track.clone();
      tracks.push(cloned);
      owned.push(cloned);
    } else {
      // Do NOT take ownership of an uncloned shared master-bus track
      tracks.push(track);
    }
  }
  return { tracks, owned };
}

function stopStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream || typeof stream.getTracks !== 'function') return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore already stopped tracks
    }
  }
}

export function createVideoRecorderService(
  options: VideoRecorderServiceOptions = {},
): VideoRecorderService {
  const revokeDelayMs = options.revokeDelayMs ?? 1000;
  const stopWatchdogMs = options.stopWatchdogMs ?? 1000;
  const resolveAudioStream = options.getAudioStream ?? (() => getAudioMasterBus().getAudioStream());

  let state: VideoRecorderState = {
    status: 'idle',
    mode: null,
    eventLabel: '',
    elapsedMs: 0,
    autoSaveOnRaceFinish: true,
    mimeType: null,
    lastSavedFilename: null,
    errorMessage: null,
    supported: detectRecorderSupport(),
  };

  let mediaRecorder: MediaRecorder | null = null;
  let recordedChunks: BlobPart[] = [];
  const ownedTracks = new Set<MediaStreamTrack>();
  let trackedEndedTarget: { track: MediaStreamTrack; handler: () => void } | null = null;
  let elapsedTimer: ReturnType<typeof setInterval> | null = null;
  let stopWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  let startedAtMs = 0;
  let sessionSeq = 0;
  let pendingStopPromise: Promise<string | null> | null = null;
  let pendingStopResolver: ((filename: string | null) => void) | null = null;
  let disposed = false;

  const listeners = new Set<(nextState: VideoRecorderState) => void>();

  const emitState = (partial: Partial<VideoRecorderState>): void => {
    state = {
      ...state,
      ...partial,
      supported: detectRecorderSupport(),
    };
    for (const listener of listeners) {
      listener(state);
    }
  };

  const stopElapsedTimer = (): void => {
    if (elapsedTimer !== null) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  };

  const clearStopWatchdog = (): void => {
    if (stopWatchdogTimer !== null) {
      clearTimeout(stopWatchdogTimer);
      stopWatchdogTimer = null;
    }
  };

  const detachRecorderHandlers = (recorder: MediaRecorder | null): void => {
    if (!recorder) return;
    recorder.ondataavailable = null;
    recorder.onerror = null;
    recorder.onstop = null;
  };

  const trackStreamOwnership = (stream: MediaStream | null | undefined): void => {
    if (!stream || typeof stream.getTracks !== 'function') return;
    for (const track of stream.getTracks()) {
      ownedTracks.add(track);
    }
  };

  const cleanupStreams = (): void => {
    if (trackedEndedTarget) {
      trackedEndedTarget.track.removeEventListener('ended', trackedEndedTarget.handler);
      trackedEndedTarget = null;
    }
    for (const track of ownedTracks) {
      try {
        track.stop();
      } catch {
        // ignore already stopped tracks
      }
    }
    ownedTracks.clear();
  };

  const triggerDownload = (blob: Blob, filename: string): void => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') {
      return;
    }
    if (typeof URL.createObjectURL !== 'function') {
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    const revoke = () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
    if (revokeDelayMs <= 0) {
      revoke();
    } else {
      setTimeout(revoke, revokeDelayMs);
    }
  };

  const startRecorderOnStream = (
    combinedStream: MediaStream,
    mode: RecordingMode,
    eventLabel: string,
  ): boolean => {
    const RecorderCtor = globalThis.MediaRecorder;
    if (typeof RecorderCtor !== 'function') {
      cleanupStreams();
      emitState({
        status: 'error',
        mode: null,
        errorMessage: 'MediaRecorder API is not supported in this browser.',
      });
      return false;
    }

    const hasAudio =
      typeof combinedStream.getAudioTracks === 'function' &&
      combinedStream.getAudioTracks().length > 0;
    const candidates: readonly (string | undefined)[] = [
      ...getSupportedMimeTypeCandidates(RecorderCtor, hasAudio),
      undefined,
    ];

    let startedRecorder: MediaRecorder | null = null;
    let selectedMime: string | null = null;
    let lastError: unknown = null;

    for (const candidateMime of candidates) {
      let attempt: MediaRecorder | null = null;
      try {
        attempt = candidateMime
          ? new RecorderCtor(combinedStream, { mimeType: candidateMime })
          : new RecorderCtor(combinedStream);

        recordedChunks = [];
        attempt.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            recordedChunks.push(event.data);
          }
        };
        attempt.onerror = () => {
          stopElapsedTimer();
          clearStopWatchdog();
          detachRecorderHandlers(mediaRecorder);
          cleanupStreams();
          mediaRecorder = null;
          recordedChunks = [];
          emitState({
            status: 'error',
            mode: null,
            elapsedMs: 0,
            mimeType: null,
            errorMessage: 'Recording encountered a media encoding error.',
          });
        };

        attempt.start(500);
        startedRecorder = attempt;
        selectedMime = attempt.mimeType || candidateMime || 'video/webm';
        break;
      } catch (err) {
        lastError = err;
        detachRecorderHandlers(attempt);
      }
    }

    if (!startedRecorder) {
      cleanupStreams();
      mediaRecorder = null;
      recordedChunks = [];
      emitState({
        status: 'error',
        mode: null,
        elapsedMs: 0,
        mimeType: null,
        errorMessage:
          lastError instanceof Error && lastError.message
            ? lastError.message
            : 'Unable to start MediaRecorder with any supported codec.',
      });
      return false;
    }

    mediaRecorder = startedRecorder;
    startedAtMs = Date.now();

    stopElapsedTimer();
    elapsedTimer = setInterval(() => {
      if (disposed || state.status !== 'recording') return;
      emitState({ elapsedMs: Date.now() - startedAtMs });
    }, 250);

    emitState({
      status: 'recording',
      mode,
      eventLabel,
      elapsedMs: 0,
      mimeType: selectedMime,
      errorMessage: null,
    });
    return true;
  };

  const stopRecordingImpl = async (): Promise<string | null> => {
    if (pendingStopPromise) {
      return pendingStopPromise;
    }
    const activeRecorder = mediaRecorder;
    if (!activeRecorder || (state.status !== 'recording' && state.status !== 'starting')) {
      cleanupStreams();
      stopElapsedTimer();
      clearStopWatchdog();
      return null;
    }

    const capturedLabel = state.eventLabel;
    const activeMimeType = activeRecorder.mimeType || state.mimeType || 'video/webm';
    emitState({ status: 'stopping' });

    pendingStopPromise = new Promise<string | null>((resolve) => {
      pendingStopResolver = resolve;
      let finished = false;
      const finalize = () => {
        if (finished) return;
        finished = true;
        clearStopWatchdog();
        stopElapsedTimer();
        detachRecorderHandlers(activeRecorder);

        const blobType = activeMimeType || 'video/webm';
        const blob = new Blob(recordedChunks, { type: blobType });
        const filename = buildRecordingFilename(capturedLabel, blobType);
        triggerDownload(blob, filename);

        recordedChunks = [];
        mediaRecorder = null;
        cleanupStreams();
        pendingStopPromise = null;
        pendingStopResolver = null;

        emitState({
          status: 'idle',
          mode: null,
          elapsedMs: 0,
          mimeType: null,
          lastSavedFilename: filename,
          errorMessage: null,
        });
        resolve(filename);
      };

      activeRecorder.onstop = finalize;
      if (activeRecorder.state === 'inactive') {
        finalize();
        return;
      }

      stopWatchdogTimer = setTimeout(() => {
        finalize();
      }, stopWatchdogMs);

      try {
        activeRecorder.stop();
      } catch {
        finalize();
      }
    });

    return pendingStopPromise;
  };

  const abortAndReleaseStreamsImpl = (): void => {
    sessionSeq += 1;
    stopElapsedTimer();
    clearStopWatchdog();

    const activeRecorder = mediaRecorder;
    if (activeRecorder) {
      detachRecorderHandlers(activeRecorder);
      if (activeRecorder.state !== 'inactive') {
        try {
          activeRecorder.stop();
        } catch {
          // ignore
        }
      }
    }
    mediaRecorder = null;
    recordedChunks = [];
    cleanupStreams();

    if (pendingStopResolver) {
      const resolvePending = pendingStopResolver;
      pendingStopResolver = null;
      pendingStopPromise = null;
      resolvePending(null);
    }

    if (!disposed && (state.status !== 'idle' || state.mode !== null || state.elapsedMs !== 0)) {
      emitState({
        status: 'idle',
        mode: null,
        elapsedMs: 0,
        mimeType: null,
      });
    }
  };

  const handleGlobalPageHide = (): void => {
    abortAndReleaseStreamsImpl();
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', handleGlobalPageHide);
    window.addEventListener('beforeunload', handleGlobalPageHide);
  }

  return {
    async startRaceCanvasRecording(opts) {
      if (disposed) return false;
      if (state.status === 'recording' || state.status === 'starting' || state.status === 'stopping') {
        return false;
      }

      const canvasEl = opts.canvas as CaptureStreamCanvas | null;
      if (!canvasEl || typeof canvasEl.captureStream !== 'function') {
        emitState({
          status: 'error',
          mode: null,
          errorMessage: '3D canvas stream capture is not supported in this browser.',
        });
        return false;
      }

      const mySession = ++sessionSeq;
      emitState({
        status: 'starting',
        mode: 'race_canvas',
        eventLabel: opts.eventLabel,
        errorMessage: null,
      });

      try {
        const videoStream = canvasEl.captureStream(opts.fps ?? 60);
        trackStreamOwnership(videoStream);

        if (disposed || mySession !== sessionSeq) {
          cleanupStreams();
          return false;
        }

        const videoTracks = videoStream.getVideoTracks();
        if (videoTracks.length === 0) {
          cleanupStreams();
          emitState({
            status: 'error',
            mode: null,
            errorMessage: 'Unable to capture video track from the 3D race canvas.',
          });
          return false;
        }

        const audioSourceStream = opts.audioStream ?? resolveAudioStream();
        const clonedAudio = cloneTracksSafely(audioSourceStream);
        for (const ownedAudio of clonedAudio.owned) {
          ownedTracks.add(ownedAudio);
        }

        const combinedStream = new MediaStream([...videoTracks, ...clonedAudio.tracks]);
        return startRecorderOnStream(combinedStream, 'race_canvas', opts.eventLabel);
      } catch (err) {
        cleanupStreams();
        emitState({
          status: 'error',
          mode: null,
          errorMessage: err instanceof Error ? err.message : 'Unable to start 1-click race capture.',
        });
        return false;
      }
    },

    async startFullEventRecording(opts) {
      if (disposed) return false;
      if (state.status === 'recording' || state.status === 'starting' || state.status === 'stopping') {
        return false;
      }

      const nav = typeof navigator !== 'undefined' ? navigator : undefined;
      if (!nav?.mediaDevices || typeof nav.mediaDevices.getDisplayMedia !== 'function') {
        emitState({
          status: 'error',
          mode: null,
          errorMessage: 'Tab and screen recording is not supported in this browser.',
        });
        return false;
      }

      const mySession = ++sessionSeq;
      emitState({
        status: 'starting',
        mode: 'full_event',
        eventLabel: opts.eventLabel,
        errorMessage: null,
      });

      const constraintCandidates: readonly ExtendedDisplayMediaStreamOptions[] = [
        { video: { frameRate: 60 }, audio: true, preferCurrentTab: true },
        { video: true, audio: true },
        { video: true },
      ];

      let displayStream: MediaStream | null = null;
      let lastErr: unknown = null;

      for (let idx = 0; idx < constraintCandidates.length; idx += 1) {
        try {
          displayStream = await nav.mediaDevices.getDisplayMedia(constraintCandidates[idx]!);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!isRetryableDisplayConstraintError(err) || idx === constraintCandidates.length - 1) {
            break;
          }
        }
      }

      if (!displayStream || lastErr !== null) {
        cleanupStreams();
        emitState({
          status: 'error',
          mode: null,
          elapsedMs: 0,
          errorMessage: mapDisplayMediaError(lastErr),
        });
        return false;
      }

      if (disposed || mySession !== sessionSeq) {
        stopStreamTracks(displayStream);
        cleanupStreams();
        return false;
      }

      try {
        trackStreamOwnership(displayStream);

        const displayVideoTracks = displayStream.getVideoTracks();
        const displayAudioTracks = displayStream.getAudioTracks();
        const fallbackAudio =
          displayAudioTracks.length === 0
            ? cloneTracksSafely(resolveAudioStream())
            : { tracks: [], owned: [] };

        for (const ownedFallback of fallbackAudio.owned) {
          ownedTracks.add(ownedFallback);
        }

        const primaryVideoTrack = displayVideoTracks[0];
        if (primaryVideoTrack) {
          const onDisplayEnded = () => {
            void stopRecordingImpl();
          };
          primaryVideoTrack.addEventListener('ended', onDisplayEnded);
          trackedEndedTarget = { track: primaryVideoTrack, handler: onDisplayEnded };
        }

        const combinedStream = new MediaStream([
          ...displayVideoTracks,
          ...displayAudioTracks,
          ...fallbackAudio.tracks,
        ]);
        return startRecorderOnStream(combinedStream, 'full_event', opts.eventLabel);
      } catch (err) {
        stopStreamTracks(displayStream);
        cleanupStreams();
        emitState({
          status: 'error',
          mode: null,
          elapsedMs: 0,
          errorMessage: mapDisplayMediaError(err),
        });
        return false;
      }
    },

    stopRecording: stopRecordingImpl,

    abortAndReleaseStreams: abortAndReleaseStreamsImpl,

    async handleRaceCompleted() {
      if (state.status === 'recording' && state.mode === 'race_canvas' && state.autoSaveOnRaceFinish) {
        return stopRecordingImpl();
      }
      return null;
    },

    setAutoSaveOnRaceFinish(enabled) {
      emitState({ autoSaveOnRaceFinish: enabled });
    },

    clearError() {
      if (state.status === 'error' || state.errorMessage !== null) {
        emitState({ status: 'idle', errorMessage: null });
      }
    },

    getState() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', handleGlobalPageHide);
        window.removeEventListener('beforeunload', handleGlobalPageHide);
      }
      abortAndReleaseStreamsImpl();
      listeners.clear();
    },
  };
}

let sharedVideoRecorder: VideoRecorderService | null = null;

export function getVideoRecorder(): VideoRecorderService {
  if (!sharedVideoRecorder) {
    sharedVideoRecorder = createVideoRecorderService();
  }
  return sharedVideoRecorder;
}

export function resetVideoRecorderForTest(): void {
  if (sharedVideoRecorder) {
    sharedVideoRecorder.dispose();
    sharedVideoRecorder = null;
  }
}
