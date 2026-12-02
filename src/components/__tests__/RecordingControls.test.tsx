import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VideoRecorderService, VideoRecorderState } from '../../services/videoRecorder';
import { RecordingControls } from '../RecordingControls';

function createMockRecorderService(initial: Partial<VideoRecorderState> = {}) {
  let state: VideoRecorderState = {
    status: 'idle',
    mode: null,
    eventLabel: '',
    elapsedMs: 0,
    autoSaveOnRaceFinish: true,
    mimeType: null,
    lastSavedFilename: null,
    errorMessage: null,
    supported: { mediaRecorder: true, displayMedia: true, canvasCapture: true },
    ...initial,
  };

  const listeners = new Set<(next: VideoRecorderState) => void>();
  const service: VideoRecorderService = {
    startRaceCanvasRecording: vi.fn(async () => true),
    startFullEventRecording: vi.fn(async () => true),
    stopRecording: vi.fn(async () => 'MarbleGP_Event.webm'),
    abortAndReleaseStreams: vi.fn(),
    handleRaceCompleted: vi.fn(async () => null),
    setAutoSaveOnRaceFinish: vi.fn((enabled: boolean) => {
      state = { ...state, autoSaveOnRaceFinish: enabled };
      listeners.forEach((l) => l(state));
    }),
    clearError: vi.fn(() => {
      state = { ...state, status: 'idle', errorMessage: null };
      listeners.forEach((l) => l(state));
    }),
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose: vi.fn(),
  };

  const pushState = (partial: Partial<VideoRecorderState>) => {
    state = { ...state, ...partial };
    listeners.forEach((l) => l(state));
  };

  return { service, pushState };
}

describe('Sprint 12 — RecordingControls Broadcast UI', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders header Full-Event REC button with blinking red dot and MM:SS timer when active', () => {
    const { service, pushState } = createMockRecorderService();
    render(
      <RecordingControls
        variant="header"
        eventLabel="Season_2026"
        recorder={service}
      />,
    );

    const btn = screen.getByTestId('rec-full-event-button');
    expect(btn).toHaveTextContent('REC Event');

    fireEvent.click(btn);
    expect(service.startFullEventRecording).toHaveBeenCalledWith({ eventLabel: 'Season_2026' });

    act(() => {
      pushState({ status: 'recording', mode: 'full_event', elapsedMs: 42_000 });
    });

    expect(screen.getByTestId('rec-timer')).toHaveTextContent('00:42');
    expect(btn.querySelector('.mgp-rec-dot')).not.toBeNull();

    fireEvent.click(btn);
    expect(service.stopRecording).toHaveBeenCalledTimes(1);
  });

  it('renders race_hud 1-Click REC button, Auto-Save toggle, and dismissible error alert', () => {
    const fakeCanvas = document.createElement('canvas');
    const { service, pushState } = createMockRecorderService();

    render(
      <RecordingControls
        variant="race_hud"
        eventLabel="Round1_Monaco"
        getCanvas={() => fakeCanvas}
        getAudioStream={() => null}
        recorder={service}
      />,
    );

    const recBtn = screen.getByTestId('rec-race-button');
    fireEvent.click(recBtn);
    expect(service.startRaceCanvasRecording).toHaveBeenCalledWith({
      canvas: fakeCanvas,
      eventLabel: 'Round1_Monaco',
      fps: 60,
      audioStream: undefined,
    });

    const autoBtn = screen.getByTestId('rec-autosave-toggle');
    expect(autoBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(autoBtn);
    expect(service.setAutoSaveOnRaceFinish).toHaveBeenCalledWith(false);

    act(() => {
      pushState({ status: 'error', errorMessage: 'Screen capture denied' });
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Screen capture denied');
    vi.mocked(service.clearError).mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss recording error' }));
    expect(service.clearError).toHaveBeenCalledTimes(1);
  });
});
