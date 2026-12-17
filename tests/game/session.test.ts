// The session: fader positions to sim inputs, and saving that never breaks
// the game, whatever localStorage holds.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { inputsFrom, loadSession, newTour, saveSession } from '../../src/game/session';
import { TOUR_STATE_VERSION } from '../../src/sim/tour';

/** A stand-in for localStorage, as a plain map. */
function fakeStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    key: (i) => [...data.keys()][i] ?? null,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('fader inputs', () => {
  it("start at Kick's usual drilling settings, rounded to sensible steps", () => {
    const session = newTour();
    expect(inputsFrom(session)).toEqual({ wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 10.2, chokeOpen: 0 });
    session.faders.pumps = 0.5004;
    session.faders.rotary = 1.2; // past the top: clamped
    const inputs = inputsFrom(session);
    expect(inputs.gpm % 10).toBe(0);
    expect(inputs.rpm).toBe(200);
  });
});

describe('saving', () => {
  it('works with no storage at all (private mode)', () => {
    vi.stubGlobal('localStorage', undefined);
    const session = loadSession();
    expect(session.tour.wellId).toBe('practice');
    expect(() => saveSession(session)).not.toThrow();
  });

  it('resumes a saved tour exactly, under doghouse.* keys only', () => {
    const storage = fakeStorage({ 'someone.else': 'keep' });
    vi.stubGlobal('localStorage', storage);
    const first = newTour();
    first.tour.holeDepthFt = 1234;
    saveSession(first);
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    expect(keys.filter((k) => k !== 'someone.else').every((k) => k?.startsWith('doghouse.'))).toBe(true);
    expect(storage.getItem('someone.else')).toBe('keep');
    const again = loadSession();
    expect(again.tour.holeDepthFt).toBe(1234);
    expect(again.tour.seed).toBe(first.tour.seed);
  });

  it('starts a new tour if the save is junk or from another version', () => {
    vi.stubGlobal('localStorage', fakeStorage({ 'doghouse.tour.v1': '{not json' }));
    expect(loadSession().tour.holeDepthFt).toBe(450);
    vi.stubGlobal(
      'localStorage',
      fakeStorage({ 'doghouse.tour.v1': JSON.stringify({ tour: { version: 0 }, faders: {} }) }),
    );
    expect(loadSession().tour.version).toBe(TOUR_STATE_VERSION);
  });
});
