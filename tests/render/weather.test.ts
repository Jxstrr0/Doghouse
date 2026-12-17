import { describe, expect, it } from 'vitest';
import { hash01, weatherAt } from '../../src/render/weather';

describe('3D window weather', () => {
  it('hashes to a stable number from 0 to 1', () => {
    expect(hash01('abc')).toBe(hash01('abc'));
    expect(hash01('abc')).not.toBe(hash01('abd'));
    for (let i = 0; i < 200; i++) {
      const v = hash01(`s${i}`);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('gives the same weather for the same tour, date and hour', () => {
    expect(weatherAt('seed-1', 11, 2, 9.5)).toEqual(weatherAt('seed-1', 11, 2, 9.5));
  });

  it('stays in range and never snows in July', () => {
    for (let d = 1; d <= 28; d++) {
      for (let h = 0; h < 24; h += 0.5) {
        for (const month of [1, 7, 11]) {
          const w = weatherAt(`tour-${d}`, month, d, h);
          for (const v of [w.cloud, w.snowfall, w.cover]) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
          }
          if (month === 7) expect(w.snowfall).toBe(0);
        }
      }
    }
  });

  it('snows on some winter days and the ground whitens while it falls', () => {
    let snowDays = 0;
    for (let d = 1; d <= 28; d++) {
      const hours = Array.from({ length: 48 }, (_, i) => weatherAt('winter', 12, d, i / 2));
      if (hours.some((w) => w.snowfall > 0)) {
        snowDays++;
        const peak = hours.findIndex((w) => w.snowfall > 0);
        expect(hours[47]!.cover).toBeGreaterThanOrEqual(hours[Math.max(0, peak - 1)]!.cover);
      }
    }
    expect(snowDays).toBeGreaterThan(3);
    expect(snowDays).toBeLessThan(25);
  });

  it('can be pinned for testing', () => {
    expect(weatherAt('x', 11, 2, 12, 'snow').snowfall).toBeGreaterThan(0);
    expect(weatherAt('x', 11, 2, 12, 'clear').cloud).toBe(0);
  });
});
