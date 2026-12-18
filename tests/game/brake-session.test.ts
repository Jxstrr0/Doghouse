// The brake handle in the session (milestone 9): when it drives the weight,
// where it starts when it takes over, and the setting that turns it off.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { brakeInCharge, handleToMatch, inputsFrom, loadSettings, newTour } from '../../src/game/session';
import { feedFtPerSec } from '../../src/sim/hookload';
import { step } from '../../src/sim/tour';

afterEach(() => vi.unstubAllGlobals());

/** The guided first well: it starts drilling at once, with no plan screen. */
function practice() {
  return newTour({ ...loadSettings(), well: 'first' });
}

describe('who holds the weight', () => {
  it('is the fader in portrait, whatever the setting', () => {
    const session = practice();
    expect(brakeInCharge(session)).toBe(false);
    expect(inputsFrom(session).brakeRelease).toBeUndefined();
  });

  it('is the brake in the landscape cab, by default', () => {
    const session = practice();
    session.cab = true;
    session.brake = 0.4;
    expect(brakeInCharge(session)).toBe(true);
    expect(inputsFrom(session).brakeRelease).toBe(0.4);
  });

  it('goes back to the fader when the player picks it', () => {
    const session = practice();
    session.cab = true;
    session.settings.weight = 'fader';
    expect(brakeInCharge(session)).toBe(false);
    expect(inputsFrom(session).brakeRelease).toBeUndefined();
  });

  it('is the autodriller on a rig that has one', () => {
    const session = practice();
    session.cab = true;
    session.tour.kit.push({ id: 'autodriller', secondHand: false });
    expect(brakeInCharge(session)).toBe(false);
  });
});

describe('the handle taking over', () => {
  it('starts set when the bit is off bottom', () => {
    const session = practice();
    handleToMatch(session);
    expect(session.brake).toBe(0);
  });

  it('starts feeding at the drilling rate when the bit is drilling, so nothing jumps', () => {
    const session = practice();
    for (let i = 0; i < 60; i++) step(session.tour, inputsFrom(session), 1);
    const rop = session.tour.live.ropFtHr;
    expect(rop).toBeGreaterThan(0);
    handleToMatch(session);
    expect(feedFtPerSec(session.brake ?? 0) * 3600).toBeCloseTo(rop, 6);

    // Handed to the brake at that setting, the weight stays close to the fader's.
    const wob = session.tour.live.wobKlb;
    session.cab = true;
    for (let i = 0; i < 60; i++) step(session.tour, inputsFrom(session), 1);
    expect(session.tour.live.wobKlb).toBeGreaterThan(wob * 0.8);
    expect(session.tour.live.wobKlb).toBeLessThan(wob * 1.2);
  });
});

describe('the weight setting', () => {
  function stored(settings: unknown): Storage {
    // The settings under whatever name the game keeps them (it moved with the rename).
    const data = new Map<string, string>();
    return {
      length: data.size,
      clear: () => data.clear(),
      getItem: (k) => (k.endsWith('.settings.v1') ? JSON.stringify(settings) : (data.get(k) ?? null)),
      setItem: (k, v) => void data.set(k, String(v)),
      removeItem: (k) => void data.delete(k),
      key: () => null,
    };
  }

  it('defaults to the brake (Kelbo, 18 Dec 2026)', () => {
    vi.stubGlobal('localStorage', stored({}));
    expect(loadSettings().weight).toBe('brake');
  });

  it('keeps the fader once picked, and cleans anything else to the brake', () => {
    vi.stubGlobal('localStorage', stored({ weight: 'fader' }));
    expect(loadSettings().weight).toBe('fader');
    vi.stubGlobal('localStorage', stored({ weight: 'joystick' }));
    expect(loadSettings().weight).toBe('brake');
  });
});
