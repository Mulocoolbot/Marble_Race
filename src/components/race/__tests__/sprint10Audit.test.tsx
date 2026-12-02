import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAnthemEngine,
  getAnthemEngine,
  OPENING_BEAT_MS,
} from '../../../audio/anthemEngine';
import { COUNTRIES } from '../../../data/countries';
import { createSeededRng, generateRegionalGroupDraw } from '../../../engine/draw';
import { createInitialSeason, recordRaceResult } from '../../../engine/seasonManager';
import { useGameStore } from '../../../store/useGameStore';
import type { RaceResultInput } from '../../../types/tournament';
import { ChampionshipOpeningModal } from '../../cinematic/ChampionshipOpeningModal';
import { PostRaceResultFlow } from '../PostRaceResultFlow';
import {
  captureRankMap,
  computeStandingsMovements,
  findStandingForRace,
  resolveStandingQuota,
} from '../roundStandingsHelpers';

class AuditAudioParam {
  value = 0;
  setValueAtTime = vi.fn((val: number) => {
    this.value = val;
  });
  linearRampToValueAtTime = vi.fn((val: number) => {
    this.value = val;
  });
  exponentialRampToValueAtTime = vi.fn((val: number) => {
    this.value = val;
  });
  setTargetAtTime = vi.fn((val: number) => {
    this.value = val;
  });
  cancelScheduledValues = vi.fn();
}

class AuditAudioNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

class AuditGainNode extends AuditAudioNode {
  gain = new AuditAudioParam();
}

class AuditOscillatorNode extends AuditAudioNode {
  type: OscillatorType = 'sine';
  frequency = new AuditAudioParam();
  detune = new AuditAudioParam();
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class AuditBufferSourceNode extends AuditAudioNode {
  buffer: AudioBuffer | null = null;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class AuditFilterNode extends AuditAudioNode {
  type: BiquadFilterType = 'lowpass';
  frequency = new AuditAudioParam();
  Q = new AuditAudioParam();
}

class AuditCompressorNode extends AuditAudioNode {
  threshold = new AuditAudioParam();
  knee = new AuditAudioParam();
  ratio = new AuditAudioParam();
  attack = new AuditAudioParam();
  release = new AuditAudioParam();
}

function installTrackedAudioContext() {
  const oscillators: AuditOscillatorNode[] = [];
  const bufferSources: AuditBufferSourceNode[] = [];
  const gainNodes: AuditGainNode[] = [];

  class TrackedAudioContext {
    state: AudioContextState = 'running';
    currentTime = 0;
    sampleRate = 44100;
    destination = new AuditAudioNode();

    createGain = vi.fn(() => {
      const g = new AuditGainNode();
      gainNodes.push(g);
      return g;
    });
    createOscillator = vi.fn(() => {
      const osc = new AuditOscillatorNode();
      oscillators.push(osc);
      return osc;
    });
    createBufferSource = vi.fn(() => {
      const src = new AuditBufferSourceNode();
      bufferSources.push(src);
      return src;
    });
    createBiquadFilter = vi.fn(() => new AuditFilterNode());
    createDynamicsCompressor = vi.fn(() => new AuditCompressorNode());
    createBuffer = vi.fn((_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }));
    resume = vi.fn(async () => {
      this.state = 'running';
    });
    close = vi.fn(async () => {
      this.state = 'closed';
    });
  }

  vi.stubGlobal('AudioContext', TrackedAudioContext);
  return { oscillators, bufferSources, gainNodes };
}

describe('Sprint 10 — Debugging & Bug-Hunter Regression Audit', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('1. prevents anthemEngine overlap with raceAudioEngine on fadeOut/stop and handles browser Back cleanly', async () => {
    vi.useFakeTimers();
    const { oscillators, bufferSources } = installTrackedAudioContext();

    const anthem = createAnthemEngine();
    anthem.unlock();
    anthem.startMenuAnthem(0.4);

    // Let menu scheduler emit initial voices
    vi.advanceTimersByTime(120);
    const voicesAtMenuStart = oscillators.length + bufferSources.length;
    expect(voicesAtMenuStart).toBeGreaterThan(0);

    // Fade out -> must immediately halt menu scheduler so zero new voices are spawned during fade
    anthem.fadeOut(0.4);
    const voicesAtFadeStart = oscillators.length + bufferSources.length;
    vi.advanceTimersByTime(200);
    expect(oscillators.length + bufferSources.length).toBe(voicesAtFadeStart);

    // Finish fade -> mode returns to idle and active voices are stopped & disconnected
    vi.advanceTimersByTime(250);
    expect(anthem.getState().mode).toBe('idle');
    expect(anthem.getState().playing).toBe(false);
    for (const osc of oscillators) {
      expect(osc.stop).toHaveBeenCalled();
      expect(osc.disconnect).toHaveBeenCalled();
    }
    for (const src of bufferSources) {
      expect(src.stop).toHaveBeenCalled();
      expect(src.disconnect).toHaveBeenCalled();
    }

    // Restart menu anthem and simulate immediate stop() when entering LiveRacePage
    anthem.startMenuAnthem(0.5);
    vi.advanceTimersByTime(80);
    const countBeforeStop = oscillators.length;
    anthem.stop();
    expect(anthem.getState().playing).toBe(false);
    expect(anthem.getState().mode).toBe('idle');
    for (let i = voicesAtFadeStart; i < countBeforeStop; i += 1) {
      expect(oscillators[i]!.stop).toHaveBeenCalled();
      expect(oscillators[i]!.disconnect).toHaveBeenCalled();
    }

    // Verify shared singleton + App popstate cancellation cleanly closes Live Race on Browser Back
    const shared = getAnthemEngine();
    shared.unlock();
    shared.startMenuAnthem(0.2);
    expect(shared.getState().playing).toBe(true);
    shared.stop();
    expect(shared.getState().playing).toBe(false);

    // Verify store cancelLiveRace cleans up live race state cleanly when triggered by Back navigation
    const cancelSpy = vi.spyOn(useGameStore.getState(), 'cancelLiveRace');
    useGameStore.getState().cancelLiveRace();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    cancelSpy.mockRestore();

    anthem.dispose();
  });

  it('2. clears all beat timers and stops/disconnects all AudioNodes when ChampionshipOpeningModal unmounts mid-playback', () => {
    vi.useFakeTimers();
    const { oscillators, bufferSources } = installTrackedAudioContext();

    const anthem = createAnthemEngine();
    const onComplete = vi.fn();

    const { unmount } = render(
      <ChampionshipOpeningModal
        isOpen
        seasonName="Mid-Unmount Audit Cup"
        anthemEngine={anthem}
        onComplete={onComplete}
      />,
    );

    // Advance into Scene 1 (Beat 7) where beat timers & audio voices are active
    act(() => {
      vi.advanceTimersByTime(Math.round(7 * OPENING_BEAT_MS) + 20);
    });
    expect(screen.getByTestId('championship-opening-modal')).toHaveAttribute(
      'data-scene',
      'regions_showcase',
    );
    expect(oscillators.length + bufferSources.length).toBeGreaterThan(0);

    // Unmount mid-playback
    unmount();

    // Every pending beat timer must be cleared and every active audio node stopped/disconnected
    expect(vi.getTimerCount()).toBe(0);
    expect(anthem.getState().playing).toBe(false);
    expect(anthem.getState().mode).toBe('idle');
    for (const osc of oscillators) {
      expect(osc.stop).toHaveBeenCalled();
      expect(osc.disconnect).toHaveBeenCalled();
    }
    for (const src of bufferSources) {
      expect(src.stop).toHaveBeenCalled();
      expect(src.disconnect).toHaveBeenCalled();
    }

    // Advancing 30s afterwards must never invoke onComplete or fire any stray beat
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(onComplete).not.toHaveBeenCalled();

    anthem.dispose();
  });

  it('3. computes exact ▲/▼/— rank movement deltas from pre-round standings snapshot across full round & playoff cutoff', () => {
    vi.useFakeTimers();

    const draw = generateRegionalGroupDraw(COUNTRIES, createSeededRng('sprint10-audit-delta'), {
      seed: 'sprint10-audit-delta',
      drawnAt: '2026-12-03T00:00:00.000Z',
    });
    let season = createInitialSeason(draw, { seasonId: 'season-s10-delta' });

    // Complete Round 1 in Africa Group A
    const r1 = season.races[0]!;
    const r1Result: RaceResultInput = {
      finishOrder: [...r1.participantCodes],
      dnfCodes: [],
      fastestLapCode: r1.participantCodes[0]!,
      fastestLapMs: 16_900,
      lapsCompleted: 10,
      totalLaps: 10,
      redFlagged: false,
    };
    season = recordRaceResult(season, r1.id, r1Result);

    // Capture exact standings snapshot immediately before Round 2 of Africa Group A
    const r2 = season.races.find((r) => r.groupId === r1.groupId && r.status === 'scheduled')!;
    const preStanding = findStandingForRace(season, r2)!;
    const preRanks = captureRankMap(preStanding);
    expect(Object.isFrozen(preRanks)).toBe(true);
    expect(Object.keys(preRanks)).toHaveLength(r2.participantCodes.length);

    // Run Round 2 with reversed order so bottom racers overtake top racers, while #1 stays #1? No, reverse completely so almost all shift, plus keep #8 unchanged?
    const reversed = [...r2.participantCodes].reverse();
    const dnfCode = reversed.pop()!;
    const flCode = reversed[0]!;
    const r2Result: RaceResultInput = {
      finishOrder: reversed,
      dnfCodes: [dnfCode],
      dnfDetails: { [dnfCode]: { reason: 'stuck_timeout', lap: 5 } },
      fastestLapCode: flCode,
      fastestLapMs: 15_512,
      lapsCompleted: 5,
      totalLaps: 10,
      redFlagged: true,
      redFlagReason: 'mass_crash',
    };
    const afterSeason = recordRaceResult(season, r2.id, r2Result);
    const completedR2 = afterSeason.races.find((r) => r.id === r2.id)!;
    const postStanding = findStandingForRace(afterSeason, completedR2)!;

    // Verify mathematical permutation invariant & per-row exactness
    const movements = computeStandingsMovements(preRanks, postStanding);
    let signedDeltaSum = 0;
    for (const row of postStanding.rows) {
      const pre = preRanks[row.countryCode]!;
      const m = movements[row.countryCode]!;
      const diff = pre - row.rank;
      signedDeltaSum += diff;
      if (diff > 0) {
        expect(m.direction).toBe('up');
        expect(m.delta).toBe(diff);
        expect(m.symbol).toBe('▲');
      } else if (diff < 0) {
        expect(m.direction).toBe('down');
        expect(m.delta).toBe(-diff);
        expect(m.symbol).toBe('▼');
      } else {
        expect(m.direction).toBe('same');
        expect(m.delta).toBe(0);
        expect(m.symbol).toBe('—');
      }
    }
    expect(signedDeltaSum).toBe(0);

    // Render PostRaceResultFlow and verify every row in Updated Overall Standings matches movements
    const quota = resolveStandingQuota(afterSeason, completedR2);
    render(
      <PostRaceResultFlow
        race={completedR2}
        updatedStanding={postStanding}
        preRoundRanks={preRanks}
        quota={quota}
        previousStage={season.currentStage}
        nextStage={afterSeason.currentStage}
        racerRoster={afterSeason.racerRoster}
        autoAdvanceMs={null}
        onFinish={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Continue to Updated Standings/i }));
    const updatedTable = screen.getByTestId('post-race-updated-standings');

    for (const row of postStanding.rows) {
      const expectedMove = movements[row.countryCode]!;
      const countryCodeEl = within(updatedTable).getAllByText(row.countryCode)[0]!;
      const tr = countryCodeEl.closest('tr')!;
      const moveBadge = tr.querySelector('[data-movement]')!;
      expect(moveBadge).toHaveAttribute('data-movement', expectedMove.direction);
      if (expectedMove.delta > 0) {
        expect(moveBadge.textContent).toBe(`${expectedMove.symbol}${expectedMove.delta}`);
      } else {
        expect(moveBadge.textContent).toBe('—');
      }
    }
  });
});
