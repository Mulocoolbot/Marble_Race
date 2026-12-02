import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createVideoRecorderService,
  getSupportedMimeTypeCandidates,
  resolveSupportedMimeType,
} from '../videoRecorder';

interface AuditFakeTrack {
  readonly id: string;
  readonly kind: 'video' | 'audio';
  readyState: MediaStreamTrackState;
  stop: ReturnType<typeof vi.fn>;
  clone?: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
}

function createAuditTrack(
  id: string,
  kind: 'video' | 'audio',
  cloneable = true,
): AuditFakeTrack {
  const listeners = new Map<string, Set<() => void>>();
  const track: AuditFakeTrack = {
    id,
    kind,
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
    addEventListener: vi.fn((event: string, fn: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    }),
    removeEventListener: vi.fn((event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn);
    }),
  };
  if (cloneable) {
    track.clone = vi.fn(() => createAuditTrack(`${id}-clone`, kind, true));
  }
  return track;
}

function createAuditStream(tracks: AuditFakeTrack[]): MediaStream {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  } as unknown as MediaStream;
}

describe('Sprint 12 — Debugging & Bug-Hunter Audit Suite', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('1. stops all MediaStreamTracks on stop, pagehide/beforeunload, hung-onstop watchdog, and stale getDisplayMedia while keeping uncloned master audio alive', async () => {
    vi.useFakeTimers();

    class HungStopMediaRecorder {
      static isTypeSupported = vi.fn(() => true);
      state: RecordingState = 'inactive';
      mimeType = 'video/webm;codecs=vp9,opus';
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      onstop: (() => void) | null = null;

      start = vi.fn(() => {
        this.state = 'recording';
        this.ondataavailable?.({ data: new Blob(['bytes'], { type: this.mimeType }) } as BlobEvent);
      });
      // Intentionally NEVER invokes onstop to test watchdog recovery
      stop = vi.fn(() => {
        this.state = 'inactive';
      });
    }

    vi.stubGlobal('MediaRecorder', HungStopMediaRecorder);
    vi.stubGlobal(
      'MediaStream',
      vi.fn(function MockStream(tracks: AuditFakeTrack[] = []) {
        return createAuditStream(tracks);
      }),
    );

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:audit-video');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    // Uncloned audio track (simulating browser without MediaStreamTrack.clone) must NOT be stopped
    const unclonedMasterAudio = createAuditTrack('master-audio', 'audio', false);
    const masterStream = createAuditStream([unclonedMasterAudio]);

    const canvasTrack = createAuditTrack('canvas-video', 'video', true);
    const canvas = document.createElement('canvas') as HTMLCanvasElement & {
      captureStream: () => MediaStream;
    };
    canvas.captureStream = vi.fn(() => createAuditStream([canvasTrack]));

    const recorder = createVideoRecorderService({
      revokeDelayMs: 0,
      stopWatchdogMs: 800,
      getAudioStream: () => masterStream,
    });

    expect(
      await recorder.startRaceCanvasRecording({ canvas, eventLabel: 'Watchdog_Race' }),
    ).toBe(true);

    // Trigger stop -> onstop never fires, watchdog must finalize after 800ms and stop canvasTrack
    const stopPromise = recorder.stopRecording();
    await vi.advanceTimersByTimeAsync(850);
    const saved = await stopPromise;

    expect(saved).toMatch(/^MarbleGP_Watchdog_Race_.*\.webm$/);
    expect(revokeSpy).toHaveBeenCalledWith('blob:audit-video');
    expect(canvasTrack.stop).toHaveBeenCalledTimes(1);
    expect(unclonedMasterAudio.stop).not.toHaveBeenCalled();

    // Test pagehide & stale getDisplayMedia resolution
    let resolvePendingDisplay: ((s: MediaStream) => void) | null = null;
    const staleDisplayVideo = createAuditTrack('stale-tab-v', 'video');
    const staleDisplayAudio = createAuditTrack('stale-tab-a', 'audio');
    const getDisplayMedia = vi.fn(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolvePendingDisplay = resolve;
        }),
    );
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getDisplayMedia },
    });

    const startPromise = recorder.startFullEventRecording({ eventLabel: 'Unload_Test' });
    // User navigates/closes tab while picker is open
    window.dispatchEvent(new Event('pagehide'));
    resolvePendingDisplay!(createAuditStream([staleDisplayVideo, staleDisplayAudio]));

    expect(await startPromise).toBe(false);
    expect(staleDisplayVideo.stop).toHaveBeenCalledTimes(1);
    expect(staleDisplayAudio.stop).toHaveBeenCalledTimes(1);
    expect(recorder.getState().status).toBe('idle');

    // Start live full-event recording and verify beforeunload immediately stops tab indicator tracks
    const liveTabVideo = createAuditTrack('live-tab-v', 'video');
    const liveTabAudio = createAuditTrack('live-tab-a', 'audio');
    getDisplayMedia.mockResolvedValueOnce(createAuditStream([liveTabVideo, liveTabAudio]));

    expect(await recorder.startFullEventRecording({ eventLabel: 'BeforeUnload_Test' })).toBe(true);
    expect(recorder.getState().status).toBe('recording');

    window.dispatchEvent(new Event('beforeunload'));
    expect(liveTabVideo.stop).toHaveBeenCalledTimes(1);
    expect(liveTabAudio.stop).toHaveBeenCalledTimes(1);
    expect(recorder.getState().status).toBe('idle');

    recorder.dispose();
  });

  it('2. handles Chrome, Edge, Firefox, and Safari MediaRecorder.isTypeSupported matrices + runtime fallback cleanly', async () => {
    // Firefox: VP8 supported, throwing on MP4 queries must not crash
    const firefoxRecorderCtor = {
      isTypeSupported: (mime: string) => {
        if (mime.includes('mp4')) {
          throw new TypeError('Unsupported codec check');
        }
        return mime === 'video/webm;codecs=vp8,opus' || mime === 'video/webm';
      },
    } as unknown as typeof MediaRecorder;
    expect(getSupportedMimeTypeCandidates(firefoxRecorderCtor, true)).toEqual([
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ]);
    expect(resolveSupportedMimeType(firefoxRecorderCtor, true)).toBe('video/webm;codecs=vp8,opus');

    // Safari: video-only stream without audio uses video-only MP4 codec list
    const safariRecorderCtor = {
      isTypeSupported: (mime: string) =>
        mime === 'video/mp4;codecs=avc1.42E01E' || mime === 'video/mp4',
    } as unknown as typeof MediaRecorder;
    expect(resolveSupportedMimeType(safariRecorderCtor, false)).toBe(
      'video/mp4;codecs=avc1.42E01E',
    );

    // Missing isTypeSupported never crashes
    expect(
      resolveSupportedMimeType({} as unknown as typeof MediaRecorder, true),
    ).toBeNull();

    // Runtime fallback: browser claims video/mp4 is supported but throws in constructor/start -> falls back to vp9/webm
    const attemptedMimes: Array<string | undefined> = [];
    class FlakyCodecMediaRecorder {
      static isTypeSupported = vi.fn(
        (mime: string) =>
          mime === 'video/mp4' || mime === 'video/webm;codecs=vp9',
      );
      state: RecordingState = 'inactive';
      mimeType: string;
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      onstop: (() => void) | null = null;

      constructor(_stream: MediaStream, opts?: MediaRecorderOptions) {
        attemptedMimes.push(opts?.mimeType);
        if (opts?.mimeType === 'video/mp4') {
          throw new DOMException('MP4 encoder unavailable', 'NotSupportedError');
        }
        this.mimeType = opts?.mimeType ?? 'video/webm';
      }

      start = vi.fn(() => {
        this.state = 'recording';
      });
      stop = vi.fn(() => {
        this.state = 'inactive';
        this.onstop?.();
      });
    }

    vi.stubGlobal('MediaRecorder', FlakyCodecMediaRecorder);
    vi.stubGlobal(
      'MediaStream',
      vi.fn(function MockStream(tracks: AuditFakeTrack[] = []) {
        return createAuditStream(tracks);
      }),
    );

    const canvasTrack = createAuditTrack('c-v1', 'video');
    const canvas = document.createElement('canvas') as HTMLCanvasElement & {
      captureStream: () => MediaStream;
    };
    canvas.captureStream = vi.fn(() => createAuditStream([canvasTrack]));

    const recorder = createVideoRecorderService({
      revokeDelayMs: 0,
      getAudioStream: () => null,
    });
    expect(await recorder.startRaceCanvasRecording({ canvas, eventLabel: 'Codec_Fallback' })).toBe(
      true,
    );
    expect(attemptedMimes).toEqual(['video/mp4', 'video/webm;codecs=vp9']);
    expect(recorder.getState().mimeType).toBe('video/webm;codecs=vp9');
    recorder.abortAndReleaseStreams();
    expect(canvasTrack.stop).toHaveBeenCalledTimes(1);
    recorder.dispose();
  });

  it('3. retries getDisplayMedia with standard constraints on TypeError/OverconstrainedError but not on NotAllowedError', async () => {
    class OkMediaRecorder {
      static isTypeSupported = vi.fn(() => true);
      state: RecordingState = 'inactive';
      mimeType = 'video/webm';
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      onstop: (() => void) | null = null;
      start = vi.fn(() => {
        this.state = 'recording';
      });
      stop = vi.fn(() => {
        this.state = 'inactive';
        this.onstop?.();
      });
    }

    vi.stubGlobal('MediaRecorder', OkMediaRecorder);
    vi.stubGlobal(
      'MediaStream',
      vi.fn(function MockStream(tracks: AuditFakeTrack[] = []) {
        return createAuditStream(tracks);
      }),
    );

    const fallbackTrack = createAuditTrack('ff-tab-v', 'video');
    const getDisplayMedia = vi
      .fn()
      // Call 1: preferCurrentTab unsupported (TypeError) -> retries { video: true, audio: true }
      .mockRejectedValueOnce(Object.assign(new TypeError('Invalid constraint'), { name: 'TypeError' }))
      .mockResolvedValueOnce(createAuditStream([fallbackTrack]))
      // Call 2: user denies permission -> must NOT re-prompt
      .mockRejectedValueOnce(Object.assign(new Error('Denied'), { name: 'NotAllowedError' }));

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getDisplayMedia },
    });

    const recorder = createVideoRecorderService({
      revokeDelayMs: 0,
      getAudioStream: () => null,
    });

    expect(await recorder.startFullEventRecording({ eventLabel: 'Fallback_Prompt' })).toBe(true);
    expect(getDisplayMedia).toHaveBeenCalledTimes(2);
    expect(getDisplayMedia).toHaveBeenNthCalledWith(1, {
      video: { frameRate: 60 },
      audio: true,
      preferCurrentTab: true,
    });
    expect(getDisplayMedia).toHaveBeenNthCalledWith(2, {
      video: true,
      audio: true,
    });
    recorder.abortAndReleaseStreams();
    expect(fallbackTrack.stop).toHaveBeenCalledTimes(1);

    getDisplayMedia.mockClear();
    expect(await recorder.startFullEventRecording({ eventLabel: 'Denied_Prompt' })).toBe(false);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    recorder.dispose();
  });
});
