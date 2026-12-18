// The session: fader positions to sim inputs, and saving that never breaks
// the game, whatever localStorage holds.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { inputsFrom, loadSession, loadSettings, newTour, saveSession, sessionFromSave, spud, toSave } from '../../src/game/session';
import { step, TOUR_STATE_VERSION } from '../../src/sim/tour';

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
    // A new player starts on the guided first tour, with its 9.5 ppg mud.
    expect(inputsFrom(session)).toEqual({ wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 9.5, chokeOpen: 0 });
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
    expect(session.tour.wellId).toBe('first');
    expect(() => saveSession(session)).not.toThrow();
  });

  it('resumes a saved tour exactly, under flarestack.* keys only', () => {
    const storage = fakeStorage({ 'someone.else': 'keep' });
    vi.stubGlobal('localStorage', storage);
    const first = newTour();
    first.tour.holeDepthFt = 1234;
    saveSession(first);
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    expect(keys.filter((k) => k !== 'someone.else').every((k) => k?.startsWith('flarestack.'))).toBe(true);
    expect(storage.getItem('someone.else')).toBe('keep');
    const again = loadSession();
    expect(again.tour.holeDepthFt).toBe(1234);
    expect(again.tour.seed).toBe(first.tour.seed);
  });

  it('starts a new tour if the save is junk or from another version', () => {
    vi.stubGlobal('localStorage', fakeStorage({ 'flarestack.tour.v1': '{not json' }));
    expect(loadSession().tour.holeDepthFt).toBe(1400); // the guided well's surface shoe
    vi.stubGlobal(
      'localStorage',
      fakeStorage({ 'flarestack.tour.v1': JSON.stringify({ tour: { version: 0 }, faders: {} }) }),
    );
    expect(loadSession().tour.version).toBe(TOUR_STATE_VERSION);
  });
});

describe('the next well', () => {
  it('starts new players on the guided tour, and keeps the choice from the pause card', () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    const first = newTour();
    expect(first.tour.wellId).toBe('first');
    expect(first.guide).toEqual({ seen: [], showing: null });
    first.settings.well = 'practice';
    saveSession(first);
    const next = newTour();
    expect(next.tour.wellId).toBe('practice');
    expect(next.guide).toBeNull();
  });

  it('falls back to the guided tour if the saved choice is junk', () => {
    vi.stubGlobal('localStorage', fakeStorage({ 'flarestack.settings.v1': JSON.stringify({ well: 'gone' }) }));
    expect(newTour().tour.wellId).toBe('first');
  });

  it('saves the guide with the tour', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    const session = newTour();
    session.guide = { seen: ['connection'], showing: 'connection' };
    saveSession(session);
    expect(loadSession().guide).toEqual({ seen: ['connection'], showing: 'connection' });
  });
});

describe('the plan screen', () => {
  const practice = () => newTour({ ...loadSettings(), well: 'practice' });

  it('opens a new tour on the plan screen, except on the guided first tour', () => {
    expect(practice().planning).toBe(true);
    expect(newTour({ ...loadSettings(), well: 'first' }).planning).toBe(false);
  });

  it('spuds on the player\u2019s plan, on the same well and the same rock', () => {
    const session = practice();
    const { seed, truth } = session.tour;
    spud(session, { contract: 'turnkey', bit: 'tricone', casingPoints: [2400] });
    expect(session.planning).toBe(false);
    expect(session.tour.seed).toBe(seed);
    expect(session.tour.truth).toEqual(truth);
    expect(session.tour.plan).toMatchObject({ contract: 'turnkey', bit: 'tricone', casingPoints: [2400] });
    expect(session.tour.bit.type).toBe('tricone');
  });

  it('opens the plan screen again for a saved tour that never started, and not for one under way', () => {
    const session = practice();
    expect(sessionFromSave(toSave(session), session.settings).planning).toBe(true);
    spud(session, { contract: 'daywork', bit: 'pdc', casingPoints: [] });
    step(session.tour, inputsFrom(session), 1);
    expect(sessionFromSave(toSave(session), session.settings).planning).toBe(false);
  });
});
