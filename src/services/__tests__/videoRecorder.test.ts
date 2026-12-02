import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildRecordingFilename,
  createVideoRecorderService,
  formatRecordingDuration,
  mapDisplayMediaError,
  resolveSupportedMimeType,
} from '../videoRecorder';

function createFakeTrack(id: string, kind: 'video' | 'audio') {
  const listeners = new Map<string, Set<() => void>>();
  const track = {
    id,
    kind,
    readyState: 'live' as MediaStreamTrackState,
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
    clone: vi.fn(() => createFakeTrack(`${id}-clone`, kind)),
    addEventListener: vi.fn((event: string, fn: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    }),
    removeEventListener: vi.fn((event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn);
    }),
    dispatchEnded() {
      for (const fn of listeners.get('ended') ?? []) {
        fn();
      }
    },
  };
  return track;
}

function createFakeMediaStream(tracks: ReturnType<typeof createFakeTrack>[]) {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  } as unknown as MediaStream;
}

function installFakeMediaEnvironment(supportedMimeTypes: readonly string[] = ['video/webm;codecs=vp9,opus']) {
  const instances: FakeMediaRecorder[] = [];

  class FakeMediaRecorder {
    static isTypeSupported = vi.fn((mime: string) => supportedMimeTypes.includes(mime));

    state: RecordingState = 'inactive';
    mimeType: string;
    ondataavailable: ((event: BlobEvent) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    onstop: (() => void) | null = null;
    stream: MediaStream;

    constructor(stream: MediaStream, options?: MediaRecorderOptions) {
      this.stream = stream;
      this.mimeType = options?.mimeType ?? supportedMimeTypes[0] ?? 'video/webm';
      instances.push(this);
    }

    start = vi.fn(() => {
      this.state = 'recording';
      this.ondataavailable?.({ data: new Blob(['chunk-1'], { type: this.mimeType }) } as BlobEvent);
    });

    stop = vi.fn(() => {
      this.state = 'inactive';
      this.onstop?.();
    });
  }

  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal(
    'MediaStream',
    vi.fn(function MockMediaStream(tracks: ReturnType<typeof createFakeTrack>[] = []) {
      return createFakeMediaStream(tracks);
    }),
  );

  return { instances, FakeMediaRecorder };
}

describe('Sprint 12 — Dual VideoRecorderService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('prefers video/mp4 when supported and falls back to vp9/webm otherwise', () => {
    expect(
      resolveSupportedMimeType({
        isTypeSupported: (mime: string) =>
          mime === 'video/mp4' || mime === 'video/webm;codecs=vp9,opus',
      } as unknown as typeof MediaRecorder),
    ).toBe('video/mp4');

    expect(
      resolveSupportedMimeType({
        isTypeSupported: (mime: string) => mime === 'video/webm;codecs=vp9,opus',
      } as unknown as typeof MediaRecorder),
    ).toBe('video/webm;codecs=vp9,opus');

    expect(
      buildRecordingFilename('Round 1 / Jakarta', 'video/webm;codecs=vp9,opus', new Date(2026, 11, 3, 7, 5, 9)),
    ).toBe('MarbleGP_Round_1_Jakarta_20261203-070509.webm');
    expect(
      buildRecordingFilename('World Final', 'video/mp4', new Date(2026, 11, 3, 7, 5, 9)),
    ).toBe('MarbleGP_World_Final_20261203-070509.mp4');
    expect(formatRecordingDuration(42_000)).toBe('00:42');
    expect(formatRecordingDuration(3_661_000)).toBe('01:01:01');
  });

  it('Mode 1 records 60fps canvas + cloned audioMasterBus stream and auto-downloads & revokes URL on stop / race finish', async () => {
    installFakeMediaEnvironment(['video/webm;codecs=vp9,opus']);

    const canvasTrack = createFakeTrack('canvas-v1', 'video');
    const masterAudioTrack = createFakeTrack('bus-a1', 'audio');
    const masterAudioStream = createFakeMediaStream([masterAudioTrack]);

    const canvas = document.createElement('canvas') as HTMLCanvasElement & {
      captureStream: (fps?: number) => MediaStream;
    };
    canvas.captureStream = vi.fn(() => createFakeMediaStream([canvasTrack]));

    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-race-video');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const recorder = createVideoRecorderService({
      revokeDelayMs: 0,
      getAudioStream: () => masterAudioStream,
    });

    const started = await recorder.startRaceCanvasRecording({
      canvas,
      eventLabel: 'Round1_Jakarta',
      fps: 60,
    });
    expect(started).toBe(true);
    expect(canvas.captureStream).toHaveBeenCalledWith(60);
    expect(recorder.getState().status).toBe('recording');
    expect(recorder.getState().mode).toBe('race_canvas');

    const savedFilename = await recorder.handleRaceCompleted();
    expect(savedFilename).toMatch(/^MarbleGP_Round1_Jakarta_\d{8}-\d{6}\.webm$/);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-race-video');
    expect(canvasTrack.stop).toHaveBeenCalledTimes(1);
    // Original master audio bus track must stay alive (only its clone is stopped)
    expect(masterAudioTrack.stop).not.toHaveBeenCalled();
    expect(recorder.getState().status).toBe('idle');
    recorder.dispose();
  });

  it('Mode 2 uses getDisplayMedia({ video: { frameRate: 60 }, audio: true, preferCurrentTab: true }) and handles denied permissions gracefully', async () => {
    installFakeMediaEnvironment(['video/webm']);
    const displayVideoTrack = createFakeTrack('tab-v1', 'video');
    const displayStream = createFakeMediaStream([displayVideoTrack]);

    const getDisplayMedia = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }))
      .mockResolvedValueOnce(displayStream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getDisplayMedia },
    });

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-event-video');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const recorder = createVideoRecorderService({
      revokeDelayMs: 0,
      getAudioStream: () => null,
    });

    // 1. Denied permission produces friendly error state without throwing
    const deniedOk = await recorder.startFullEventRecording({ eventLabel: 'Group_Draw' });
    expect(deniedOk).toBe(false);
    expect(recorder.getState().status).toBe('error');
    expect(recorder.getState().errorMessage).toContain('permission was denied');
    expect(mapDisplayMediaError(Object.assign(new Error(), { name: 'AbortError' }))).toContain(
      'interrupted',
    );

    // 2. Allowed capture starts recording and stops cleanly when browser "Stop sharing" fires ended
    const allowedOk = await recorder.startFullEventRecording({ eventLabel: 'Full_Broadcast' });
    expect(allowedOk).toBe(true);
    expect(getDisplayMedia).toHaveBeenLastCalledWith({
      video: { frameRate: 60 },
      audio: true,
      preferCurrentTab: true,
    });
    expect(recorder.getState().mode).toBe('full_event');

    displayVideoTrack.dispatchEnded();
    await Promise.resolve();
    await Promise.resolve();

    expect(recorder.getState().status).toBe('idle');
    expect(recorder.getState().lastSavedFilename).toMatch(/^MarbleGP_Full_Broadcast_.*\.webm$/);
    recorder.dispose();
  });
});
