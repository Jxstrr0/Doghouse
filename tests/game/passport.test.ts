// The Longlight Passport stamp (src/game/passport.ts): headline numbers
// only, within the Passport's limits, and none before a career well.

import { describe, expect, it } from 'vitest';
import { careerStamp, PASSPORT_GAME } from '../../src/game/passport';
import { newCareer } from '../../src/game/career';

describe('Passport stamp', () => {
  it('waits for the first well handed over', () => {
    expect(careerStamp(null, '0.7.0.0')).toBeNull();
    expect(careerStamp(newCareer('x'), '0.7.0.0')).toBeNull();
  });

  it('carries headline numbers only, inside the Passport limits', () => {
    const career = { ...newCareer('secret-seed'), wellsDrilled: 4, rank: 'driller' as const, reputation: 31, kicksKilledCleanly: 1, day: 9.6 };
    const stamp = careerStamp(career, '0.7.0.0');
    expect(stamp).not.toBeNull();
    const text = JSON.stringify(stamp);
    expect(text).not.toContain('secret-seed');
    expect(new TextEncoder().encode(text).length).toBeLessThan(2048);
    expect(stamp?.game).toBe(PASSPORT_GAME);
    expect(stamp?.stats.map((s) => s.id)).toEqual(['wells', 'rank', 'reputation', 'kicks_killed', 'days_no_lti']);
    expect(stamp?.stats.find((s) => s.id === 'days_no_lti')?.value).toBe(9);
    for (const s of stamp?.stats ?? []) expect(s.label.length).toBeLessThanOrEqual(32);
  });
});
