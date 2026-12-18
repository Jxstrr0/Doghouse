// Looking around the doghouse (milestone 9, landscape cab): drag the window
// to turn your head, tap it to lean in for a closer look where you tapped,
// tap again to sit back. Let go and, after a few seconds, the driller's eyes
// drift back to the work: the view follows the block again.
//
// This file only keeps the numbers (degrees away from where the driller
// would be looking, and the zoom); src/render/stage.ts feeds it the pointer
// and src/render/rig.ts turns the camera by it. Presentation only.

import tuning from '../data/tuning/render.json';

const G = tuning.cabin.gaze;

export interface Gaze {
  /** Degrees turned left (+) or right (-) of the work (three.js turns that way). */
  yawDeg: number;
  /** Degrees up (+) or down (-) from the work. */
  pitchDeg: number;
  /** 1 sitting back; tuning's zoom leaning in. */
  zoom: number;
  /** Real seconds since the last drag or tap. */
  idle: number;
}

export function createGaze(): Gaze {
  return { yawDeg: 0, pitchDeg: 0, zoom: 1, idle: Infinity };
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/**
 * A drag of (dx, dy) pixels across a view `heightPx` tall showing `vfovDeg`
 * degrees: the room moves with the finger, so dragging right turns the head
 * left. Zoomed in, the same drag turns the head less.
 */
export function dragGaze(g: Gaze, dxPx: number, dyPx: number, heightPx: number, vfovDeg: number): void {
  const degPerPx = vfovDeg / Math.max(1, heightPx) / g.zoom;
  g.yawDeg = clamp(g.yawDeg + dxPx * degPerPx, -G.maxYawDeg, G.maxYawDeg);
  g.pitchDeg = clamp(g.pitchDeg + dyPx * degPerPx, G.minPitchDeg, G.maxPitchDeg);
  g.idle = 0;
}

/** A turn of the head from a gamepad's stick: degrees left (+) and up (+). */
export function turnGaze(g: Gaze, leftDeg: number, upDeg: number): void {
  g.yawDeg = clamp(g.yawDeg + leftDeg, -G.maxYawDeg, G.maxYawDeg);
  g.pitchDeg = clamp(g.pitchDeg + upDeg, G.minPitchDeg, G.maxPitchDeg);
  g.idle = 0;
}

/**
 * A tap at (x, y), each from -1 to 1 across the view (y up), with the view's
 * full angles: lean in to look there, or sit back if already leaning in.
 */
export function tapGaze(g: Gaze, x: number, y: number, hfovDeg: number, vfovDeg: number): void {
  g.idle = 0;
  if (g.zoom > 1) {
    g.zoom = 1;
    return;
  }
  // The direction tapped, from the view's centre (a flat-screen approximation
  // that is close enough for a turn of the head).
  g.yawDeg = clamp(g.yawDeg - (x * hfovDeg) / 2, -G.maxYawDeg, G.maxYawDeg);
  g.pitchDeg = clamp(g.pitchDeg + (y * vfovDeg) / 2, G.minPitchDeg, G.maxPitchDeg);
  g.zoom = G.zoom;
}

/**
 * Time passing (`dt` real seconds). Untouched for returnAfterS, the head
 * turns back to the work and sits back, easing at returnPerSecond.
 * `held` is true while a finger is down.
 */
export function settleGaze(g: Gaze, dt: number, held: boolean): void {
  if (held) {
    g.idle = 0;
    return;
  }
  g.idle += dt;
  if (g.idle < G.returnAfterS) return;
  const k = Math.min(1, dt * G.returnPerSecond);
  g.yawDeg -= g.yawDeg * k;
  g.pitchDeg -= g.pitchDeg * k;
  g.zoom -= (g.zoom - 1) * k;
  if (Math.abs(g.yawDeg) < 0.05 && Math.abs(g.pitchDeg) < 0.05 && g.zoom - 1 < 0.002) {
    g.yawDeg = 0;
    g.pitchDeg = 0;
    g.zoom = 1;
  }
}

/** True while the driller is looking somewhere other than the work. */
export function lookingAway(g: Gaze): boolean {
  return g.yawDeg !== 0 || g.pitchDeg !== 0 || g.zoom !== 1;
}
