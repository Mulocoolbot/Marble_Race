// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createReplayBuffer,
  DEFAULT_REPLAY_BUFFER_CAPACITY,
  REPLAY_CAPTURE_HZ,
  REPLAY_TARGET_DURATION_SEC,
  type ReplayFrame,
} from '../replayBuffer';

function makeFrame(
  simTimeSec: number,
  x: number,
  quat: readonly [number, number, number, number] = [0, 0, 0, 1],
): ReplayFrame {
  return {
    simTimeSec,
    marbles: {
      IDN: {
        position: [x, 10, 0],
        quaternion: quat,
        visible: true,
        speed: 8,
      },
      JPN: {
        position: [x - 1, 10, 1],
        quaternion: [0, 0, 0, 1],
        visible: true,
        speed: 7,
      },
    },
    emergency: {
      active: false,
      position: null,
      quaternion: null,
    },
    startGate: {
      position: [0, 30, 2],
      quaternion: [0, 0, 0, 1],
    },
  };
}

describe('Sprint 8 & 24 — Float32Array 25s ReplayBuffer', () => {
  it('enforces 750-frame (25s @ 30Hz) Float32Array default capacity and circularly overwrites oldest frames', () => {
    const buffer = createReplayBuffer();
    expect(REPLAY_CAPTURE_HZ).toBe(30);
    expect(REPLAY_TARGET_DURATION_SEC).toBe(25);
    expect(DEFAULT_REPLAY_BUFFER_CAPACITY).toBe(750);
    expect(buffer.capacity()).toBe(DEFAULT_REPLAY_BUFFER_CAPACITY);

    // Memory budget check: 750 frames * 32-slot Float32Array + Float64 timestamps < 1.2 MB
    expect(buffer.getBackingByteLength()).toBeLessThan(1.2 * 1024 * 1024);

    const small = createReplayBuffer(4);
    for (let i = 0; i < 6; i += 1) {
      small.push(makeFrame(i * 0.5, i * 2));
    }

    expect(small.size()).toBe(4);
    expect(small.getOldestTimeSec()).toBe(1.0);
    expect(small.getLatestTimeSec()).toBe(2.5);
    expect(small.getDurationSec()).toBeCloseTo(1.5, 6);

    const ordered = small.getOrderedFrames();
    expect(ordered.map((f) => f.simTimeSec)).toEqual([1.0, 1.5, 2.0, 2.5]);
  });

  it('interpolates marble positions and shortest-path quaternion slerp smoothly between frames', () => {
    const buffer = createReplayBuffer(10);
    const sin45 = Math.sin(Math.PI / 4);
    const cos45 = Math.cos(Math.PI / 4);
    buffer.push(makeFrame(1.0, 0, [0, 0, 0, 1]));
    buffer.push(makeFrame(2.0, 10, [0, sin45, 0, cos45]));

    const mid = buffer.sampleAtTime(1.5);
    expect(mid).not.toBeNull();
    expect(mid!.simTimeSec).toBeCloseTo(1.5, 5);
    expect(mid!.marbles['IDN']!.position[0]).toBeCloseTo(5.0, 4);

    const q = mid!.marbles['IDN']!.quaternion;
    const len = Math.hypot(q[0], q[1], q[2], q[3]);
    expect(len).toBeCloseTo(1, 5);
    expect(q[1]).toBeCloseTo(Math.sin(Math.PI / 8), 4);
    expect(q[3]).toBeCloseTo(Math.cos(Math.PI / 8), 4);

    expect(buffer.sampleAtTime(0)?.simTimeSec).toBe(1.0);
    expect(buffer.sampleAtTime(99)?.simTimeSec).toBe(2.0);
    expect(buffer.sampleByProgress(0.5)?.marbles['IDN']!.position[0]).toBeCloseTo(5.0, 4);

    buffer.clear();
    expect(buffer.size()).toBe(0);
    expect(buffer.sampleAtTime(1.5)).toBeNull();
  });

  it('retains a full 25s @ 30Hz history and seeks -10s pre-incident even after a 5-10s live reaction delay', () => {
    const buffer = createReplayBuffer();
    const totalFrames = DEFAULT_REPLAY_BUFFER_CAPACITY + 90; // 28s total pushed at 30Hz
    for (let i = 0; i < totalFrames; i += 1) {
      const simTimeSec = Number((i / REPLAY_CAPTURE_HZ).toFixed(4));
      buffer.push(makeFrame(simTimeSec, simTimeSec * 10));
    }

    expect(buffer.size()).toBe(750);
    expect(buffer.getDurationSec()).toBeCloseTo(25 - 1 / 30, 1);

    // Suppose incident occurred at simTime = 20.0s, and live reaction delay is 6.5s (latest = 27.97s)
    const incidentTimeSec = 20.0;
    const seekStart = buffer.getPreIncidentStartTime(incidentTimeSec, 10);
    expect(seekStart).toBeCloseTo(10.0, 2);

    const preIncidentFrame = buffer.samplePreIncident(incidentTimeSec, 10);
    expect(preIncidentFrame).not.toBeNull();
    expect(preIncidentFrame!.simTimeSec).toBeCloseTo(10.0, 2);
    expect(preIncidentFrame!.marbles['IDN']!.position[0]).toBeCloseTo(100.0, 1);
  });
});
