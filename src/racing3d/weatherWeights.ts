import type { RaceWeather } from '../types/tournament';

export const LIVE_WEATHERS = ['clear', 'rain', 'windy', 'storm'] as const;
export type LiveWeatherType = (typeof LIVE_WEATHERS)[number];

export const LIVE_WEATHER_WEIGHTS: Readonly<Record<LiveWeatherType, number>> = {
  clear: 0.6,
  windy: 0.18,
  rain: 0.15,
  storm: 0.07,
};

export const WEIGHTED_LIVE_WEATHERS: readonly {
  readonly weather: LiveWeatherType;
  readonly weight: number;
}[] = [
  { weather: 'clear', weight: LIVE_WEATHER_WEIGHTS.clear },
  { weather: 'windy', weight: LIVE_WEATHER_WEIGHTS.windy },
  { weather: 'rain', weight: LIVE_WEATHER_WEIGHTS.rain },
  { weather: 'storm', weight: LIVE_WEATHER_WEIGHTS.storm },
];

export function normalizeLiveWeather(weather?: RaceWeather): LiveWeatherType {
  if (!weather || weather === 'cloudy') {
    return 'clear';
  }
  if (weather === 'heavy_rain') {
    return 'rain';
  }
  return weather;
}

export function pickWeightedRandomWeather(rng: () => number = Math.random): LiveWeatherType {
  const raw = rng();
  const roll = Number.isFinite(raw) ? Math.min(0.999999999, Math.max(0, raw)) : 0;

  let cumulative = 0;
  for (const entry of WEIGHTED_LIVE_WEATHERS) {
    cumulative += entry.weight;
    if (roll < cumulative) {
      return entry.weather;
    }
  }
  return 'storm';
}
