// Weather for the 3D cab window: cloud, falling snow and snow on the ground.
//
// Presentation only (plan v2, milestone 4): the weather never changes the
// well. It comes from a hash of the tour's seed and the date, so the same
// tour always has the same weather, and a day's snow starts and stops at the
// same hours every time it is played. Freeze-ups and weather that matters to
// the sim come later, in the sim, with their own seeded stream.
//
// Pure: no DOM and no three. Numbers live in src/data/tuning/render.json.

import tuning from '../data/tuning/render.json';

export interface Weather {
  /** 0 clear to 1 overcast. */
  cloud: number;
  /** 0 to 1: how hard the snow is falling now. */
  snowfall: number;
  /** 0 to 1: how white the ground and upward faces are. */
  cover: number;
}

const W = tuning.weather;
type Range = [number, number];
const SNOW_HOURS = W.snowHours as Range;
const SNOW_STRENGTH = W.snowStrength as Range;
const CLOUDY = W.cloudy as Range;

/** FNV-1a: a small, stable 32-bit hash of a string, as a number from 0 to 1. */
export function hash01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The weather on a tour at a date and clock hour (0 to 24, minutes as a
 * fraction). `pin` forces a look for testing ('clear', 'cloud' or 'snow').
 */
export function weatherAt(seed: string, month: number, day: number, hour: number, pin?: string | null): Weather {
  const m = W.months[Math.min(12, Math.max(1, Math.round(month))) - 1]!;
  if (pin === 'clear') return { cloud: 0, snowfall: 0, cover: m.cover };
  if (pin === 'cloud') return { cloud: 0.85, snowfall: 0, cover: m.cover };
  if (pin === 'snow') return { cloud: 1, snowfall: 0.8, cover: Math.max(m.cover, 0.85) };

  const key = `${seed}:${month}:${day}`;
  const snowDay = hash01(`${key}:snow`) < m.snowChance;
  if (snowDay) {
    // One spell of snow: it starts at some hour and lasts some hours, easing
    // in and out, and the ground whitens while it falls.
    const start = hash01(`${key}:start`) * 24;
    const length = SNOW_HOURS[0] + hash01(`${key}:length`) * (SNOW_HOURS[1] - SNOW_HOURS[0]);
    const into = hour - start;
    const ease = W.snowEaseHours;
    const falling = into < 0 || into > length ? 0 : smooth(0, ease, into) * (1 - smooth(length - ease, length, into));
    const strength = SNOW_STRENGTH[0] + hash01(`${key}:strength`) * (SNOW_STRENGTH[1] - SNOW_STRENGTH[0]);
    const fallen = into <= 0 ? 0 : Math.min(1, (Math.min(into, length) * W.coverPerHour) * strength);
    // Cloud gathers an hour or two before and clears after.
    const cloud = into < -2 || into > length + 2 ? W.snowDayCloud : Math.max(W.snowDayCloud, 1 - Math.max(0, -into, into - length) / 2);
    return { cloud, snowfall: falling * strength, cover: Math.min(1, m.cover + fallen) };
  }
  const cloudy = hash01(`${key}:cloud`) < m.cloudChance;
  const cloud = cloudy ? CLOUDY[0] + hash01(`${key}:cloudAmount`) * (CLOUDY[1] - CLOUDY[0]) : 0;
  return { cloud, snowfall: 0, cover: m.cover };
}
