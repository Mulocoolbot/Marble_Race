// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createReplayBuffer,
  DEFAULT_REPLAY_BUFFER_CAPACITY,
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

describe('Sprint 8 — ReplayBuffer', () => {
  it('enforces 300-frame (5s @ 60fps) default capacity and circularly overwrites oldest frames', () => {
    const buffer = createReplayBuffer();
    expect(buffer.capacity()).toBe(DEFAULT_REPLAY_BUFFER_CAPACITY);
    expect(DEFAULT_REPLAY_BUFFER_CAPACITY).toBe(300);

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
    // Rotate 90 degrees around Y axis between frame 0 and frame 1
    const sin45 = Math.sin(Math.PI / 4);
    const cos45 = Math.cos(Math.PI / 4);
    buffer.push(makeFrame(1.0, 0, [0, 0, 0, 1]));
    buffer.push(makeFrame(2.0, 10, [0, sin45, 0, cos45]));

    const mid = buffer.sampleAtTime(1.5);
    expect(mid).not.toBeNull();
    expect(mid!.simTimeSec).toBeCloseTo(1.5, 6);
    expect(mid!.marbles['IDN']!.position[0]).toBeCloseTo(5.0, 4);

    // Midpoint rotation should be 45 degrees around Y: sin(22.5deg), cos(22.5deg)
    const q = mid!.marbles['IDN']!.quaternion;
    const len = Math.hypot(q[0], q[1], q[2], q[3]);
    expect(len).toBeCloseTo(1, 5);
    expect(q[1]).toBeCloseTo(Math.sin(Math.PI / 8), 4);
    expect(q[3]).toBeCloseTo(Math.cos(Math.PI / 8), 4);

    // Clamps outside bounds and supports normalized progress sampling
    expect(buffer.sampleAtTime(0)?.simTimeSec).toBe(1.0);
    expect(buffer.sampleAtTime(99)?.simTimeSec).toBe(2.0);
    expect(buffer.sampleByProgress(0.5)?.marbles['IDN']!.position[0]).toBeCloseTo(5.0, 4);

    buffer.clear();
    expect(buffer.size()).toBe(0);
    expect(buffer.sampleAtTime(1.5)).toBeNull();
  });
});
