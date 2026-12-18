// Trend tracks keep the last half hour of readings, one sample per step of well time.

import { describe, expect, it } from 'vitest';
import { TREND_SAMPLES, TREND_STEP_S, TrendRecorder, trendPoints } from '../../src/ui/trends';

describe('trend recorder', () => {
  it('samples once per step of well time, not once per frame', () => {
    const r = new TrendRecorder();
    for (let s = 0; s < TREND_STEP_S * 3; s += 0.5) r.record(s, { pit: s });
    expect(r.get('pit')).toEqual([0, 20, 40]);
  });

  it('keeps only the newest samples', () => {
    const r = new TrendRecorder();
    for (let i = 0; i < TREND_SAMPLES + 10; i++) r.record(i * TREND_STEP_S, { gas: i });
    const gas = r.get('gas');
    expect(gas).toHaveLength(TREND_SAMPLES);
    expect(gas[0]).toBe(10);
    expect(gas.at(-1)).toBe(TREND_SAMPLES + 9);
  });

  it('starts again when the clock goes backwards (a new well or a loaded save)', () => {
    const r = new TrendRecorder();
    r.record(1000, { spp: 1 });
    r.record(1020, { spp: 2 });
    r.record(5, { spp: 3 });
    expect(r.get('spp')).toEqual([3]);
  });

  it('counts its versions so screens redraw only on a new sample', () => {
    const r = new TrendRecorder();
    const v = r.version;
    expect(r.record(0, { pit: 0 })).toBe(true);
    expect(r.record(1, { pit: 0 })).toBe(false);
    expect(r.version).toBe(v + 1);
  });
});

describe('trend points', () => {
  it('puts now at the right and scales between min and max', () => {
    const pts = trendPoints([0, 10], 0, 10, 100, 20).split(' ');
    expect(pts.at(-1)).toBe('100.0,0.0');
    expect(pts[0]).toBe(`${(100 - 100 / (TREND_SAMPLES - 1)).toFixed(1)},20.0`);
  });

  it('clamps readings outside the range and draws nothing from one sample', () => {
    expect(trendPoints([50, -5], 0, 10, 100, 20).split(' ').map((p) => p.split(',')[1])).toEqual(['0.0', '20.0']);
    expect(trendPoints([1], 0, 10, 100, 20)).toBe('');
  });
});
