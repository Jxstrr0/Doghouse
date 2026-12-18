// Trend tracks keep the last half hour of readings, one sample per step of well time.

import { describe, expect, it } from 'vitest';
import { TREND_SAMPLES, TREND_STEP_S, TrendRecorder, columnPoints, trendPoints, trendRange } from '../../src/ui/trends';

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

describe('the standing trend tracks', () => {
  it('scale to recent highs and lows, but never narrower than the least span', () => {
    expect(trendRange([10, 20, 15], 5)).toEqual([10, 20]);
    expect(trendRange([10, 10.5], 4)).toEqual([8.25, 12.25]);
    expect(trendRange([], 3)).toEqual([0, 3]);
  });

  it('put now at the top and older readings further down', () => {
    const pts = columnPoints([0, 5, 10], 0, 10, 100, 300).split(' ');
    expect(pts[2]).toBe('100.0,0.0'); // the newest, at the top, at the right
    expect(pts[0]?.startsWith('0.0,')).toBe(true); // the oldest, lower down, at the left
    expect(Number(pts[0]?.split(',')[1])).toBeGreaterThan(0);
  });
});
