import { describe, expect, it } from 'vitest';
import { createSeededRng } from '../../engine/draw';
import { simulateMockRace } from '../../engine/mockRaceSimulator';
import {
  LIVE_WEATHER_WEIGHTS,
  WEIGHTED_LIVE_WEATHERS,
  pickWeightedRandomWeather,
  type LiveWeatherType,
} from '../weatherWeights';

describe('Sprint 17 — Realistic Weighted Random Weather', () => {
  it('defines exact target probabilities (clear 60%, windy 18%, rain 15%, storm 7%) summing to 1', () => {
    expect(LIVE_WEATHER_WEIGHTS).toEqual({
      clear: 0.6,
      windy: 0.18,
      rain: 0.15,
      storm: 0.07,
    });

    const total = WEIGHTED_LIVE_WEATHERS.reduce((sum, entry) => sum + entry.weight, 0);
    expect(total).toBeCloseTo(1.0, 10);
  });

  it('maps exact cumulative threshold boundaries and clamps out-of-range inputs safely', () => {
    expect(pickWeightedRandomWeather(() => 0)).toBe('clear');
    expect(pickWeightedRandomWeather(() => 0.5999)).toBe('clear');
    expect(pickWeightedRandomWeather(() => 0.6)).toBe('windy');
    expect(pickWeightedRandomWeather(() => 0.7799)).toBe('windy');
    expect(pickWeightedRandomWeather(() => 0.78)).toBe('rain');
    expect(pickWeightedRandomWeather(() => 0.9299)).toBe('rain');
    expect(pickWeightedRandomWeather(() => 0.93)).toBe('storm');
    expect(pickWeightedRandomWeather(() => 0.9999)).toBe('storm');

    expect(pickWeightedRandomWeather(() => Number.NaN)).toBe('clear');
    expect(pickWeightedRandomWeather(() => -0.25)).toBe('clear');
    expect(pickWeightedRandomWeather(() => 1.5)).toBe('storm');
  });

  it('produces clear as dominant and storm as rarest across 1,000 samples', () => {
    const rng = createSeededRng('sprint17-weather-1000');
    const counts: Record<LiveWeatherType, number> = {
      clear: 0,
      windy: 0,
      rain: 0,
      storm: 0,
    };

    const samples = 1000;
    for (let i = 0; i < samples; i += 1) {
      counts[pickWeightedRandomWeather(rng)] += 1;
    }

    expect(counts.clear).toBeGreaterThanOrEqual(540);
    expect(counts.clear).toBeLessThanOrEqual(660);
    expect(counts.windy).toBeGreaterThanOrEqual(130);
    expect(counts.windy).toBeLessThanOrEqual(230);
    expect(counts.rain).toBeGreaterThanOrEqual(105);
    expect(counts.rain).toBeLessThanOrEqual(195);
    expect(counts.storm).toBeGreaterThanOrEqual(40);
    expect(counts.storm).toBeLessThanOrEqual(110);

    expect(counts.clear).toBeGreaterThan(counts.windy);
    expect(counts.clear).toBeGreaterThan(counts.rain);
    expect(counts.storm).toBeLessThan(counts.rain);
    expect(counts.storm).toBeLessThan(counts.windy);
    expect(counts.storm).toBeLessThan(counts.clear);
  });

  it('converges within ±2.5% of target weights across 10,000 samples and inside simulateMockRace', () => {
    const rng = createSeededRng('sprint17-weather-10000');
    const counts: Record<LiveWeatherType, number> = {
      clear: 0,
      windy: 0,
      rain: 0,
      storm: 0,
    };

    const totalSamples = 10_000;
    for (let i = 0; i < totalSamples; i += 1) {
      counts[pickWeightedRandomWeather(rng)] += 1;
    }

    expect(counts.clear / totalSamples).toBeCloseTo(0.6, 1);
    expect(Math.abs(counts.clear / totalSamples - 0.6)).toBeLessThan(0.025);
    expect(Math.abs(counts.windy / totalSamples - 0.18)).toBeLessThan(0.025);
    expect(Math.abs(counts.rain / totalSamples - 0.15)).toBeLessThan(0.025);
    expect(Math.abs(counts.storm / totalSamples - 0.07)).toBeLessThan(0.025);
    expect(counts.clear).toBeGreaterThan(counts.windy);
    expect(counts.windy).toBeGreaterThan(counts.rain);
    expect(counts.rain).toBeGreaterThan(counts.storm);

    // Verify quick simulation adapter path also obeys realistic weighted distribution
    const simCounts: Record<string, number> = { clear: 0, windy: 0, rain: 0, storm: 0 };
    const grid = ['IDN', 'JPN', 'KOR', 'THA'] as const;
    for (let i = 0; i < 1000; i += 1) {
      const res = simulateMockRace(grid, 10, { seed: `sim-weather-${i}` });
      simCounts[res.weather ?? 'clear'] = (simCounts[res.weather ?? 'clear'] ?? 0) + 1;
    }
    expect(simCounts.clear!).toBeGreaterThan(500);
    expect(simCounts.storm!).toBeLessThan(simCounts.rain!);
    expect(simCounts.storm!).toBeLessThan(simCounts.windy!);
  });
});
