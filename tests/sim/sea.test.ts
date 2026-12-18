// The sea at Grey Banks (docs/rules/GREYBANKS.md, sections 3 to 5;
// src/sim/sea.ts): the blocks, the outlook, the limits and the heave.

import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/sim/rng';
import {
  advanceSea,
  casingAllowed,
  casingLimitFt,
  craneFactor,
  expectedWeatherShare,
  hoursUntilUnder,
  blockAt,
  heaveFt,
  heaveWearFactor,
  hsFt,
  jackWaitHours,
  limitFt,
  monthMeanHsFt,
  newSea,
  normalCdf,
  outlook,
  seaAllows,
  shareOver,
  surgeAmplitudePsi,
  surgeAt,
  wobSwingKlb,
  type SeaClimate,
} from '../../src/sim/sea';

/** Grey Banks' sea from its rules page, section 1. */
const GREY: SeaClimate = {
  monthMeanHsFt: [13, 12, 11, 9, 7, 6, 5, 6, 8, 10, 12, 13],
  spread: 0.35,
  persistence: 0.8,
};

describe('the sea, block by block', () => {
  it('plays the same sea from the same seed', () => {
    const a = newSea(GREY, 0, Rng.fromSeed('w:sea'));
    const b = newSea(GREY, 0, Rng.fromSeed('w:sea'));
    expect(a).toEqual(b);
    expect(a.x).toHaveLength(13);
  });

  it('turns the outlook into the truth as the days pass', () => {
    const rng = Rng.fromSeed('w:sea');
    const s = newSea(GREY, 0, rng);
    const ahead = [...s.x];
    for (let k = 1; k <= 12; k++) {
      advanceSea(s, GREY, k * 360, rng);
      expect(s.block).toBe(k);
      expect(s.x[0]).toBe(ahead[k]);
      expect(s.x).toHaveLength(13);
    }
  });

  it('counts blocks from midnight on the well\'s first day', () => {
    expect(blockAt(0)).toBe(0);
    expect(blockAt(359)).toBe(0);
    expect(blockAt(360)).toBe(1);
    expect(blockAt(1440 * 2 + 400)).toBe(9);
  });

  it('eases into a new block over its first hour', () => {
    const rng = Rng.fromSeed('ease:sea');
    const s = newSea(GREY, 0, rng);
    advanceSea(s, GREY, 360, rng);
    const mean = monthMeanHsFt(GREY, 1);
    expect(hsFt(s, GREY, 1, 360)).toBeCloseTo(mean * Math.exp(s.prevX), 9);
    expect(hsFt(s, GREY, 1, 420)).toBeCloseTo(mean * Math.exp(s.x[0] as number), 9);
    expect(hsFt(s, GREY, 1, 500)).toBeCloseTo(mean * Math.exp(s.x[0] as number), 9);
  });

  it('spends about one block in nine over 20 ft and one in a hundred over 30 ft in January', () => {
    const rng = Rng.fromSeed('stats:sea');
    const s = newSea(GREY, 0, rng);
    const n = 40000;
    let over20 = 0;
    let over30 = 0;
    for (let k = 0; k < n; k++) {
      advanceSea(s, GREY, (k + 1) * 360, rng);
      const hs = monthMeanHsFt(GREY, 1) * Math.exp(s.x[0] as number);
      if (hs > 20) over20++;
      if (hs > 30) over30++;
    }
    expect(shareOver(GREY, 1, 20)).toBeCloseTo(0.109, 2);
    expect(shareOver(GREY, 1, 30)).toBeCloseTo(0.0084, 3);
    expect(over20 / n).toBeGreaterThan(0.09);
    expect(over20 / n).toBeLessThan(0.13);
    expect(over30 / n).toBeLessThan(0.02);
  });

  it('is calmer in summer', () => {
    expect(shareOver(GREY, 7, 20)).toBeLessThan(0.001);
    expect(shareOver(GREY, 1, null)).toBe(0);
  });

  it('works out the normal curve', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 4);
  });
});

describe('the three-day outlook', () => {
  const s = newSea(GREY, 0, Rng.fromSeed('outlook:sea'));
  const days = outlook(s, GREY, 1);

  it('shows twelve blocks, the first day as the truth', () => {
    expect(days).toHaveLength(12);
    for (let i = 0; i < 4; i++) {
      const b = days[i]!;
      expect(b.sure).toBe(true);
      expect(b.centreFt).toBeCloseTo(13 * Math.exp(s.x[i] as number), 9);
      expect(b.lowFt).toBe(b.highFt);
    }
  });

  it('shows days two and three as wider and wider bands', () => {
    const d2 = days[5]!;
    const d3 = days[9]!;
    expect(d2.sure).toBe(false);
    expect(d2.highFt / d2.centreFt).toBeCloseTo(1.3, 9);
    expect(d3.highFt / d3.centreFt).toBeCloseTo(1.5, 9);
    expect(d3.lowFt / d3.centreFt).toBeCloseTo(0.5, 9);
  });
});

describe('weather limits', () => {
  it('stops the semi drilling over 20 ft and running casing over 13 ft', () => {
    expect(limitFt('semi', 'drill')).toBe(20);
    expect(seaAllows('semi', 'drill', 19.9)).toBe(true);
    expect(seaAllows('semi', 'drill', 20.1)).toBe(false);
    expect(seaAllows('semi', 'casing', 14)).toBe(false);
    expect(seaAllows('semi', 'latch', 29)).toBe(true);
  });

  it('lets the jackup drill through a storm but not lift from the boat', () => {
    expect(seaAllows('jackup', 'drill', 35)).toBe(true);
    expect(seaAllows('jackup', 'crane', 11)).toBe(false);
  });

  it('never stops a land rig', () => {
    expect(seaAllows('triple', 'drill', 99)).toBe(true);
    expect(limitFt('double', 'crane')).toBeNull();
  });

  it('makes a jackup wait longer for a calm day to move in winter than in summer', () => {
    let winter = 0;
    let summer = 0;
    for (let i = 0; i < 200; i++) {
      winter += jackWaitHours(GREY, 1, Rng.fromSeed(`jack${i}`));
      summer += jackWaitHours(GREY, 7, Rng.fromSeed(`jack${i}`));
    }
    expect(summer / 200).toBeLessThan(24);
    expect(winter / 200).toBeGreaterThan(5 * (summer / 200));
    expect(jackWaitHours(GREY, 1, Rng.fromSeed('same'))).toBe(jackWaitHours(GREY, 1, Rng.fromSeed('same')));
  });
});

describe('heave', () => {
  it('heaves the semi about 4.5 ft in a 13 ft winter sea and the jackup not at all', () => {
    expect(heaveFt('semi', 13)).toBeCloseTo(4.55, 9);
    expect(heaveFt('jackup', 13)).toBe(0);
  });

  it('swings the weight by about 3.6 klb and wears the bit faster', () => {
    expect(wobSwingKlb(4.5)).toBeCloseTo(3.6, 9);
    expect(heaveWearFactor(4.5)).toBeCloseTo(1.135, 9);
    expect(heaveWearFactor(0)).toBe(1);
  });

  it('surges and swabs the bottom about 60 psi at 15,000 ft in a winter sea', () => {
    const amp = surgeAmplitudePsi(12, heaveFt('semi', 13), 15000, 8.5, 5.5);
    expect(amp).toBeGreaterThan(55);
    expect(amp).toBeLessThan(65);
    expect(surgeAt(amp, 3)).toBeCloseTo(amp, 9);
    expect(surgeAt(amp, 9)).toBeCloseTo(-amp, 9);
    expect(surgeAmplitudePsi(12, 0, 15000, 8.5, 5.5)).toBe(0);
  });
});

describe('what the tour asks of the sea', () => {
  const climate = { monthMeanHsFt: [13, 12, 11, 9, 7, 6, 5, 6, 8, 10, 12, 13], spread: 0.35, persistence: 0.8 };

  it('brings casing aboard on the jackup only under the crane limit, and on the semi under the casing limit too', () => {
    expect(casingAllowed('jackup', 9.9)).toBe(true);
    expect(casingAllowed('jackup', 10.5)).toBe(false);
    expect(casingLimitFt('jackup')).toBe(10);
    expect(casingLimitFt('semi')).toBe(10);
    expect(casingLimitFt('triple')).toBeNull();
    expect(casingAllowed('triple', 40)).toBe(true);
  });

  it('nearly doubles a crane lift\'s risk at 9 ft', () => {
    expect(craneFactor(0)).toBe(1);
    expect(craneFactor(9)).toBeCloseTo(1.9);
  });

  it('prices a winter well for more weather than a summer one, and a land well for none', () => {
    const winterJack = expectedWeatherShare('jackup', climate, 1);
    const summerJack = expectedWeatherShare('jackup', climate, 7);
    expect(winterJack).toBeGreaterThan(summerJack);
    // The jackup only stops for crane work: a fifth of the month's share over 10 ft.
    expect(winterJack).toBeCloseTo(0.2 * shareOver(climate, 1, 10), 6);
    expect(expectedWeatherShare('semi', climate, 1)).toBeCloseTo(shareOver(climate, 1, 20), 6);
    expect(expectedWeatherShare('double', climate, 1)).toBe(0);
  });

  it('says how long until the forecast drops under a limit', () => {
    const blocks = [14, 12, 9, 8].map((c, i) => ({ block: i, centreFt: c, lowFt: c, highFt: c, sure: true }));
    expect(hoursUntilUnder(blocks, 10)).toBe(12);
    expect(hoursUntilUnder(blocks, 15)).toBe(0);
    expect(hoursUntilUnder(blocks, 5)).toBeNull();
  });
});
