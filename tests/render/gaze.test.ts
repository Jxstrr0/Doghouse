// Looking around the doghouse (milestone 9): drag to turn, tap to lean in,
// and the eyes drift back to the work a few seconds after you let go.

import { describe, expect, it } from 'vitest';
import { createGaze, dragGaze, lookingAway, settleGaze, tapGaze } from '../../src/render/gaze';
import tuning from '../../src/data/tuning/render.json';

const G = tuning.cabin.gaze;

describe('looking around the doghouse', () => {
  it('turns with the finger: a drag the height of the view turns one view height', () => {
    const g = createGaze();
    dragGaze(g, 200, -100, 200, 40);
    expect(g.yawDeg).toBeCloseTo(40, 6); // dragged right: the room moves right, the head turns left
    expect(g.pitchDeg).toBeCloseTo(-20, 6);
    expect(lookingAway(g)).toBe(true);
  });

  it('stops at the edges of the doghouse', () => {
    const g = createGaze();
    dragGaze(g, 100000, 100000, 100, 40);
    expect(g.yawDeg).toBe(G.maxYawDeg);
    expect(g.pitchDeg).toBe(G.maxPitchDeg);
    dragGaze(g, -1e6, -1e6, 100, 40);
    expect(g.yawDeg).toBe(-G.maxYawDeg);
    expect(g.pitchDeg).toBe(G.minPitchDeg);
  });

  it('leans in where you tap, and sits back on the next tap', () => {
    const g = createGaze();
    tapGaze(g, 0.5, -0.5, 80, 40); // right of centre and below
    expect(g.zoom).toBe(G.zoom);
    expect(g.yawDeg).toBeCloseTo(-20, 6);
    expect(g.pitchDeg).toBeCloseTo(-10, 6);
    tapGaze(g, 0, 0, 80, 40);
    expect(g.zoom).toBe(1);
  });

  it('drifts back to the work once left alone, never while held', () => {
    const g = createGaze();
    dragGaze(g, 100, 50, 100, 40);
    settleGaze(g, G.returnAfterS - 0.5, false);
    expect(g.yawDeg).toBeCloseTo(40, 6); // not yet
    settleGaze(g, 30, true);
    expect(g.yawDeg).toBeCloseTo(40, 6); // a finger is down
    for (let i = 0; i < 600; i++) settleGaze(g, 1 / 60, false);
    expect(lookingAway(g)).toBe(false);
  });
});
