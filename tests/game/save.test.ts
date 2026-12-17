// Save codes and save versions: a tour goes into a DOG1: code and comes back
// exactly, pasted text is forgiven its chat-app damage, anything else is
// refused with a message the player can read, and every kept save version
// still loads (tests/fixtures/saves).
//
// Fixtures are frozen history: never regenerate an old one. A change to the
// shape of TourState bumps TOUR_STATE_VERSION, adds a migration and adds a
// fixture for the new version (src/game/save/migrations.ts).
//
//   v5.local.json  0.2.0.0's localStorage record ({ tour, faders, guide }),
//                  made by that build: the guided tour, mid-kill
//   v5.code.txt    the same tour as a DOG1: code, made by the first build
//                  with save codes

import { readFileSync } from 'node:fs';
import { deflateSync, strToU8 } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { checksum, decodeSaveCode, encodeSaveCode, SAVE_CODE_PREFIX, SaveCodeError, toBase64Url } from '../../src/game/save/code';
import { CURRENT_VERSION, FIRST_KEPT_VERSION, fromLocalRecord, migrate, SaveFormatError } from '../../src/game/save/migrations';
import { newTour, sessionFromSave, toSave, type Settings } from '../../src/game/session';
import { forgetSavedWells } from '../../src/sim/data';
import { getWell, step, type Inputs } from '../../src/sim/tour';

afterEach(() => forgetSavedWells());

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/saves/${name}`, import.meta.url), 'utf8');
const settings = (): Settings => newTour().settings;
const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 9.5, chokeOpen: 0 };

/** A code holding any JSON at all, made the way the game makes them. */
function codeOf(value: unknown): string {
  const payload = toBase64Url(deflateSync(strToU8(JSON.stringify(value))));
  return `${SAVE_CODE_PREFIX}${payload}.${checksum(SAVE_CODE_PREFIX + payload)}`;
}

function errorOf(code: string): string {
  try {
    decodeSaveCode(code);
  } catch (err) {
    expect(err).toBeInstanceOf(SaveCodeError);
    return (err as Error).message;
  }
  throw new Error('decoded');
}

describe('the save code', () => {
  it('carries a tour exactly, starting DOG1:', () => {
    const session = newTour();
    for (let i = 0; i < 1200; i++) step(session.tour, GOOD, 1);
    const code = encodeSaveCode(toSave(session));
    expect(code.startsWith('DOG1:')).toBe(true);
    expect(code.length).toBeLessThan(20_000);
    expect(decodeSaveCode(code)).toEqual(JSON.parse(JSON.stringify(toSave(session))));
  });

  it('plays on exactly as if it had never been saved', () => {
    const a = newTour();
    for (let i = 0; i < 900; i++) step(a.tour, GOOD, 1);
    const b = sessionFromSave(decodeSaveCode(encodeSaveCode(toSave(a))), a.settings);
    for (let i = 0; i < 900; i++) {
      step(a.tour, GOOD, 1);
      step(b.tour, GOOD, 1);
    }
    expect(b.tour).toEqual(a.tour);
  });

  it('forgives what chat and notes apps do to it', () => {
    const code = encodeSaveCode(toSave(newTour()));
    const mangled = `Here's my tour: “${code.slice(0, 40)}\n  ${code.slice(40, 90).replace(/-/g, '\u2013')} ${code.slice(90)}”.`;
    expect(() => decodeSaveCode(mangled)).not.toThrow();
    expect(() => decodeSaveCode(code.replace('DOG1:', 'dog1:'))).not.toThrow();
  });

  it('refuses anything else with a message the player can read', () => {
    const code = encodeSaveCode(toSave(newTour()));
    expect(errorOf('')).toBe('Paste a save code first.');
    expect(errorOf('hello')).toContain('starts with DOG1:');
    expect(errorOf('LMB1.abc.defghij')).toContain('starts with DOG1:');
    expect(errorOf(code.slice(0, code.indexOf('.')))).toContain('cut off');
    expect(errorOf(code.slice(0, -3))).toContain('cut off');
    const flipped = code.slice(0, 50) + (code[50] === 'A' ? 'B' : 'A') + code.slice(51);
    expect(errorOf(flipped)).toContain('damaged');
    expect(errorOf('x'.repeat(300_000))).toContain('far too long');
    expect(errorOf(codeOf({ ...toSave(newTour()), version: CURRENT_VERSION + 1 }))).toContain('newer version');
    expect(errorOf(codeOf({ version: CURRENT_VERSION, tour: {} }))).toContain('can load');
    expect(errorOf(codeOf({ version: 1 }))).toContain('can load');
  });
});

describe('save versions', () => {
  it('start at the 0.2.0.0 release and reach the current one', () => {
    expect(FIRST_KEPT_VERSION).toBe(5);
    expect(CURRENT_VERSION).toBeGreaterThanOrEqual(FIRST_KEPT_VERSION);
    expect(() => migrate({ version: 4 })).toThrow(SaveFormatError);
  });

  it("load 0.2.0.0's saved tour (v5.local.json) and play on", () => {
    const save = migrate(fromLocalRecord(JSON.parse(fixture('v5.local.json'))));
    const session = sessionFromSave(save, settings());
    expect(session.tour.wellId).toBe('first');
    expect(session.tour.kill?.phase).toBe('circulating');
    expect(session.guide?.seen).toHaveLength(4);
    const strokes = session.tour.kill?.strokes ?? 0;
    for (let i = 0; i < 300; i++) step(session.tour, { ...GOOD, wobKlb: 0, rpm: 0, gpm: 130, mudTargetPpg: 10, chokeOpen: 0.45 }, 1);
    expect(session.tour.kill?.strokes ?? 0).toBeGreaterThan(strokes);
  });

  it('decode the first save code (v5.code.txt) to the same tour', () => {
    const fromCode = decodeSaveCode(fixture('v5.code.txt'));
    const fromLocal = migrate(fromLocalRecord(JSON.parse(fixture('v5.local.json'))));
    expect(fromCode).toEqual(fromLocal);
  });
});

describe('the well travels with the save', () => {
  it("plays a loaded tour on the save's own copy of its well", () => {
    const save = toSave(newTour());
    const edited = structuredClone(save);
    edited.well.layers[0]!.porePpg = 8.1; // as if the well file changed since
    sessionFromSave(edited, settings());
    expect(getWell(save.tour.wellId).layers[0]?.porePpg).toBe(8.1);
    // A new tour goes back to the well file.
    newTour();
    expect(getWell(save.tour.wellId).layers[0]?.porePpg).toBe(save.well.layers[0]?.porePpg);
  });
});
