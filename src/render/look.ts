// Time of day for the 3D cab window: where the sun is from the tour's wall
// clock, and what the sky and light look like at that sun height.
//
// The sun follows the real formula, so a November day tour on the prairie
// starts in the dark, gets a short low day and goes dark again before six:
// the "Night tour" look (sodium floods, yellow derrick) is what most of the
// winter looks like, and day and dusk come round on their own.
//
// Pure: no DOM and no three, so the tests can run it. Numbers live in
// src/data/tuning/render.json.

import tuning from '../data/tuning/render.json';

const DEG = Math.PI / 180;

/** Day of the year (1 to 365) for a month (1 to 12) and day; leap years don't matter here. */
export function dayOfYear(month: number, day: number): number {
  const starts = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const m = Math.min(12, Math.max(1, Math.round(month)));
  return starts[m - 1]! + day;
}

/**
 * The sun's height above the horizon, degrees, at a clock time (hours,
 * 0 to 24, minutes as a fraction) on a day of the year.
 *
 *   declination  d = -23.44 cos(360/365 (N + 10))       (the tilt of the season)
 *   hour angle   h = 15 (clock - solar noon)            (15 degrees an hour)
 *   height       sin(a) = sin(lat) sin(d) + cos(lat) cos(d) cos(h)
 */
export function sunElevationDeg(dayOfYearN: number, clockHour: number, latDeg = tuning.sun.latitudeDeg): number {
  const decl = -23.44 * Math.cos(((360 / 365) * (dayOfYearN + 10)) * DEG);
  const h = 15 * (clockHour - tuning.sun.solarNoonHour);
  const lat = latDeg * DEG;
  const d = decl * DEG;
  const s = Math.sin(lat) * Math.sin(d) + Math.cos(lat) * Math.cos(d) * Math.cos(h * DEG);
  return Math.asin(Math.max(-1, Math.min(1, s))) / DEG;
}

/** The sun's compass bearing, degrees from north toward east (for the light's direction). */
export function sunAzimuthDeg(clockHour: number): number {
  // Morning sun in the east (90), noon in the south (180), evening in the west (270).
  const h = 15 * (clockHour - tuning.sun.solarNoonHour);
  return 180 + Math.max(-150, Math.min(150, h));
}

export type RGB = [number, number, number];

export interface SkyLook {
  top: RGB;
  horizon: RGB;
  ground: RGB;
  hemi: number;
  hemiColour: RGB;
  sun: number;
  sunColour: RGB;
  stars: number;
  /** True while the floodlights are on. */
  floods: boolean;
}

/** "#rrggbb" to three numbers from 0 to 1. */
export function hex(c: string): RGB {
  const n = parseInt(c.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

type Key = (typeof tuning.sky.keys)[number];

/** The sky and light for a sun height, blended between the keys in render.json. */
export function skyAt(sunDeg: number): SkyLook {
  const keys = tuning.sky.keys as Key[];
  let a = keys[0]!;
  let b = keys[keys.length - 1]!;
  if (sunDeg <= a.sunDeg) b = a;
  else if (sunDeg >= b.sunDeg) a = b;
  else {
    for (let i = 1; i < keys.length; i++) {
      if (sunDeg <= keys[i]!.sunDeg) {
        a = keys[i - 1]!;
        b = keys[i]!;
        break;
      }
    }
  }
  const t = a === b ? 0 : (sunDeg - a.sunDeg) / (b.sunDeg - a.sunDeg);
  return {
    top: mixRGB(hex(a.top), hex(b.top), t),
    horizon: mixRGB(hex(a.horizon), hex(b.horizon), t),
    ground: mixRGB(hex(a.ground), hex(b.ground), t),
    hemi: mix(a.hemi, b.hemi, t),
    hemiColour: mixRGB(hex(a.hemiColour), hex(b.hemiColour), t),
    sun: mix(a.sun, b.sun, t),
    sunColour: mixRGB(hex(a.sunColour), hex(b.sunColour), t),
    stars: mix(a.stars, b.stars, t),
    floods: sunDeg < tuning.sun.floodsBelowDeg,
  };
}
