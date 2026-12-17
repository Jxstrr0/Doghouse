import { describe, expect, it } from 'vitest';
import { dayOfYear, hex, skyAt, sunElevationDeg } from '../../src/render/look';

describe('the sun over Esker Plains', () => {
  const nov2 = dayOfYear(11, 2);

  it('counts days of the year', () => {
    expect(dayOfYear(1, 1)).toBe(1);
    expect(dayOfYear(12, 31)).toBe(365);
  });

  it('is down before seven and after five on a November day tour', () => {
    expect(sunElevationDeg(nov2, 6)).toBeLessThan(-6);
    expect(sunElevationDeg(nov2, 17.5)).toBeLessThan(0);
    expect(sunElevationDeg(nov2, 21)).toBeLessThan(-20);
  });

  it('stands low at noon in November and high at noon in June', () => {
    const nov = sunElevationDeg(nov2, 12.8);
    const jun = sunElevationDeg(dayOfYear(6, 21), 12.8);
    // 90 - latitude + declination: about 23 degrees in early November, 61 at midsummer.
    expect(nov).toBeGreaterThan(19);
    expect(nov).toBeLessThan(26);
    expect(jun).toBeGreaterThan(59);
    expect(jun).toBeLessThan(63);
  });

  it('is highest at solar noon', () => {
    expect(sunElevationDeg(nov2, 12.8)).toBeGreaterThan(sunElevationDeg(nov2, 10));
    expect(sunElevationDeg(nov2, 12.8)).toBeGreaterThan(sunElevationDeg(nov2, 15));
  });
});

describe('sky and light', () => {
  it('reads hex colours', () => {
    expect(hex('#ff8000')).toEqual([1, 128 / 255, 0]);
  });

  it('has floods and stars at night, sunlight and no floods by day', () => {
    const night = skyAt(-30);
    const day = skyAt(30);
    expect(night.floods).toBe(true);
    expect(night.stars).toBe(1);
    expect(night.sun).toBe(0);
    expect(day.floods).toBe(false);
    expect(day.stars).toBe(0);
    expect(day.sun).toBeGreaterThan(1);
  });

  it('brightens steadily as the sun climbs', () => {
    let last = -1;
    for (let deg = -20; deg <= 50; deg += 2) {
      const h = skyAt(deg).hemi;
      expect(h).toBeGreaterThanOrEqual(last);
      last = h;
    }
  });
});
