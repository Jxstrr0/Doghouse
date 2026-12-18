// Anonymous play counts: only plain facts leave, only from the live game,
// never on itch.io, and the pause card's switch turns them off on this phone.

import { describe, expect, it } from 'vitest';
import { bareUrl, clean, countsOn, countsWanted, deviceFacts, goodName, onItch, setCountsOn } from '../../src/game/analytics';

function memoryStore(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe('play counts', () => {
  it('lets only numbers, true or false and short plain words through', () => {
    expect(
      clean({
        hours: 7.5,
        shut_ins: 2,
        first: true,
        how: 'continue',
        bad: Infinity,
        code: 'DOG1:abc<script>',
        long: 'x'.repeat(41),
        Name: 'kept out',
        nested: { a: 1 },
      }),
    ).toEqual({ hours: 7.5, shut_ins: 2, first: true, how: 'continue' });
    expect(clean(null)).toEqual({});
    expect(clean('text')).toEqual({});
  });

  it('accepts plain note names and PostHog $ names only', () => {
    expect(goodName('tour_finished')).toBe(true);
    expect(goodName('$pageview')).toBe(true);
    expect(goodName('Tour Finished')).toBe(false);
    expect(goodName('a'.repeat(33))).toBe(false);
  });

  it('counts only on the live address, never on itch.io, never once switched off', () => {
    expect(countsOn('flarestack.longlight.games', true)).toBe(true);
    expect(countsOn('flarestack.longlight.games', false)).toBe(false);
    expect(countsOn('localhost', true)).toBe(false);
    expect(countsOn('kelbo.itch.io', true)).toBe(false);
    expect(onItch('html-classic.itch.zone')).toBe(true);
    expect(onItch('flarestack.longlight.games')).toBe(false);
  });

  it('stores "off" only while switched off, under flarestack.analytics', () => {
    const store = memoryStore();
    expect(countsWanted(store)).toBe(true);
    setCountsOn(false, store);
    expect(store.data.get('flarestack.analytics')).toBe('off');
    expect(countsWanted(store)).toBe(false);
    setCountsOn(true, store);
    expect(store.data.size).toBe(0);
    expect(countsWanted(store)).toBe(true);
    expect(countsWanted(null)).toBe(true);
  });

  it('cuts queries and #s off addresses, and reads the kind of device', () => {
    expect(bareUrl('https://longlight.games/workbench.html?x=1#y')).toBe('https://longlight.games/workbench.html');
    expect(bareUrl('not an address')).toBe('');
    const phone = deviceFacts('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1');
    expect(phone).toEqual({ $device_type: 'Mobile', $os: 'iOS', $browser: 'Safari' });
  });
});
