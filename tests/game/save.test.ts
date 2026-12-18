// Save codes and save versions: a tour goes into a FLR1: code and comes back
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
//   v6.json        0.5.0.0's save (the tour carries its plan): the practice
//                  well on a footage contract, tricone, casing at 2,800 ft
//   v7.json        the first save with the depth log: the practice well on
//                  turnkey, three hours in, a log point every 15 minutes
//   v8.json        the first career save: a new career with second-hand pit
//                  sensors, its first job-board well (esker-02) on daywork
//                  with Early calls on, two hours in, mid-connection
//   v9.json        the first save with the crew and the cold: a career well
//                  on esker-08 in December, an hour in, then twenty minutes
//                  with the pumps off (ice in the lines) and a near miss
//   v10.json       the first save with the string under the brake: the
//                  practice well 25 minutes in, drilled on the brake handle,
//                  on bottom with 15 klb on the bit
//   v11.json       the first save with sour gas: the practice well with its
//                  deep dolomite made sour (2 ppm a gas unit), 30 minutes
//                  in, the crew on air and scavenger in the mud
//   v12.json       the first save with a well path: the practice lateral
//                  (tests/sim/helpers/lateral.ts) five minutes rotating,
//                  then sliding round the curve to 24 degrees, mid-slide
//   v13.json       the first save with pads and crew stars: a Senior
//                  driller on the triple, on well 2 of a 3-well pad of
//                  fireweed-01 (well 1 handed over), 20 minutes drilled
//   v14.json       the first save with salt, heat and the mud system: the
//                  salt test well (tests/sim/helpers/salt.ts) on oil-based
//                  mud and turnkey, 250 ft into the salt, then 40 minutes
//                  circulating with the rotary stopped (the salt closing in)
//   v15.json       the first save offshore: a Toolpush on the jackup, a
//                  greybanks-01 well at its casing point at 8,530 ft in
//                  140 ft of water, waiting on weather with 11 ft seas
//   v16.json       the first save with stuck pipe: the practice well 20
//                  minutes in, stuck (differential) at 550 ft, two jar
//                  hits missed and the third half done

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
  it('carries a tour exactly, starting FLR1:', () => {
    const session = newTour();
    for (let i = 0; i < 1200; i++) step(session.tour, GOOD, 1);
    const code = encodeSaveCode(toSave(session));
    expect(code.startsWith('FLR1:')).toBe(true);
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
    expect(() => decodeSaveCode(code.replace('FLR1:', 'flr1:'))).not.toThrow();
  });

  it('still loads a code made while the game was called Doghouse (DOG1:)', () => {
    const save = toSave(newTour());
    const payload = toBase64Url(deflateSync(strToU8(JSON.stringify(save))));
    const old = `DOG1:${payload}.${checksum('DOG1:' + payload)}`;
    expect(decodeSaveCode(`my old tour: ${old}`)).toEqual(JSON.parse(JSON.stringify(save)));
    // The checksum covers the prefix: an old code relabelled FLR1: is damaged, not quietly loaded.
    expect(errorOf('FLR1:' + old.slice(5))).toContain('damaged');
  });

  it('refuses anything else with a message the player can read', () => {
    const code = encodeSaveCode(toSave(newTour()));
    expect(errorOf('')).toBe('Paste a save code first.');
    expect(errorOf('hello')).toContain('starts with FLR1:');
    expect(errorOf('LMB1.abc.defghij')).toContain('starts with FLR1:');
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
    // The code carries the well as 0.2.0.0's file had it; the local record
    // takes today's file, so only the tours must match.
    // The code's well copy still has 0.2.0.0's $120k budget, which the tour
    // keeps; the local record's copy is today's file, which has no budget.
    expect(fromCode.tour.plan.budget).toBe(120000);
    const { plan: codePlan, ...codeTour } = fromCode.tour;
    const { plan: localPlan, ...localTour } = fromLocal.tour;
    expect(codeTour).toEqual(localTour);
    expect({ ...codePlan, budget: 0 }).toEqual({ ...localPlan, budget: 0 });
    expect(fromCode.faders).toEqual(fromLocal.faders);
    expect(fromCode.guide).toEqual(fromLocal.guide);
  });
});

describe('save version 6', () => {
  it('migrates a version 5 tour to the well file’s own plan, on the bit it had', () => {
    const save = migrate(fromLocalRecord(JSON.parse(fixture('v5.local.json'))));
    expect(save.tour.plan.contract).toBe('daywork');
    expect(save.tour.plan.bit).toBe(save.tour.bit.type);
    expect(save.tour.plan.casingPoints).toEqual(save.well.casingPoints);
    expect(save.tour.plan.parHours).toBeGreaterThan(0);
  });

  it("loads 0.5.0.0's save (v6.json) with its plan and plays on", () => {
    const save = migrate(JSON.parse(fixture('v6.json')));
    const session = sessionFromSave(save, settings());
    expect(session.tour.plan).toMatchObject({ contract: 'footage', bit: 'tricone', casingPoints: [2800] });
    const depth = session.tour.holeDepthFt;
    for (let i = 0; i < 600; i++) step(session.tour, GOOD, 1);
    expect(session.tour.holeDepthFt).toBeGreaterThan(depth);
  });
});

describe('the depth log (version 7)', () => {
  it('starts an older tour with an empty log that fills as it plays', () => {
    const save = migrate(JSON.parse(fixture('v6.json')));
    expect(save.tour.log).toEqual({ seconds: [], depthFt: [] });
    const session = sessionFromSave(save, settings());
    for (let i = 0; i < 1800; i++) step(session.tour, GOOD, 1);
    expect(session.tour.log.seconds.length).toBeGreaterThan(0);
    expect(session.tour.log.seconds.length).toBe(session.tour.log.depthFt.length);
  });

  it("loads v7.json with its log and keeps logging", () => {
    const save = migrate(JSON.parse(fixture('v7.json')));
    expect(save.tour.log.seconds.slice(0, 3)).toEqual([0, 900, 1800]);
    const session = sessionFromSave(save, settings());
    const before = session.tour.log.seconds.length;
    for (let i = 0; i < 1800; i++) step(session.tour, GOOD, 1);
    expect(session.tour.log.seconds.length).toBeGreaterThan(before);
  });

  it('brings v7.json up as free play: the free-play rig, no assists, no career', () => {
    const save = migrate(JSON.parse(fixture('v7.json')));
    expect(save.career).toBeNull();
    expect(save.tour.kit.map((k) => k.id)).toEqual(['pvt', 'gasDetector']);
    expect(save.tour.assistedEver).toBe(false);
    expect(save.tour.flowCheck.thenConnection).toBe(false);
    expect(save.tour.gas.shownUnits).toBeGreaterThan(0);
  });

  it('loads v8.json with its career, kit and assists, and plays on', () => {
    const save = migrate(JSON.parse(fixture('v8.json')));
    expect(save.career).toMatchObject({ seed: 'fixture', rank: 'relief', upgrades: [{ id: 'pvt', secondHand: true }] });
    expect(save.tour.kit).toEqual([{ id: 'pvt', secondHand: true }]);
    expect(save.tour.assists.earlyCalls).toBe(true);
    expect(save.well).toMatchObject({ id: 'esker-02~fixture-0-0', operator: 'redCoulee', contracts: ['daywork'] });
    const session = sessionFromSave(save, settings());
    // The settings hold the assists now; the Assisted mark stays.
    expect(session.tour.assists.earlyCalls).toBe(false);
    expect(session.tour.assistedEver).toBe(true);
    const depth = session.tour.holeDepthFt;
    for (let i = 0; i < 1800; i++) step(session.tour, { ...GOOD, mudTargetPpg: save.tour.mud.targetPpg }, 1);
    expect(session.tour.holeDepthFt).toBeGreaterThan(depth);
  });

  it('brings v8.json up with a clean crew, dry lines and its own weather', () => {
    const save = migrate(JSON.parse(fixture('v8.json')));
    expect(save.tour.crew.incidents).toEqual([]);
    expect(save.tour.freeze.ice).toBe(0);
    expect(save.tour.truth.flows).toEqual([]);
    expect(save.tour.rng.incident).toHaveLength(4);
    expect(save.tour.weather.day).toBe(0);
    // The same save comes up the same way every time.
    expect(migrate(JSON.parse(fixture('v8.json'))).tour.weather).toEqual(save.tour.weather);
  });

  it('loads v9.json with its ice and its near miss, and plays on', () => {
    const save = migrate(JSON.parse(fixture('v9.json')));
    expect(save.tour.freeze.ice).toBeGreaterThan(5);
    expect(save.tour.crew.incidents).toEqual([expect.objectContaining({ kind: 'nearMiss', what: 'pinchedHand' })]);
    expect(save.career?.wellsDrilled).toBe(1);
    const session = sessionFromSave(save, settings());
    // Pumping melts the ice.
    for (let i = 0; i < 600; i++) step(session.tour, { ...GOOD, wobKlb: 0, rpm: 0, mudTargetPpg: save.tour.mud.targetPpg }, 1);
    expect(session.tour.freeze.ice).toBe(0);
  });

  it('brings v9.json up with the bit where the fader left it', () => {
    const raw = JSON.parse(fixture('v9.json'));
    const save = migrate(raw);
    const wob = raw.tour.live.wobKlb as number;
    if (raw.tour.mode === 'drilling' && wob > 0) expect(save.tour.string).toEqual({ offBottomFt: 0, wobKlb: wob });
    else expect(save.tour.string.wobKlb).toBe(raw.tour.mode === 'drilling' ? wob : 0);
    expect(save.tour.live.hookLoadKlb).toBe(0);
  });

  it('loads v10.json on bottom under the brake, and the brake drives it on', () => {
    const save = migrate(JSON.parse(fixture('v10.json')));
    expect(save.tour.string.offBottomFt).toBe(0);
    expect(save.tour.string.wobKlb).toBeGreaterThan(10);
    const session = sessionFromSave(save, settings());
    const depth = session.tour.holeDepthFt;
    const wob = session.tour.string.wobKlb;
    // Set the brake: the bit drills the weight off and the hole still deepens a little.
    for (let i = 0; i < 30; i++) step(session.tour, { ...GOOD, mudTargetPpg: save.tour.mud.targetPpg, brakeRelease: 0 }, 1);
    expect(session.tour.live.wobKlb).toBeLessThan(wob / 2);
    expect(session.tour.holeDepthFt).toBeGreaterThan(depth);
  });

  it('loads v10.json on a sweet well: no H2S, no scavenger, the crew off air', () => {
    const save = migrate(JSON.parse(fixture('v10.json')));
    expect(save.tour.h2s).toEqual({ rawPpm: 0, ppm: 0, scavenger: 0, treatLeft: 0, masks: 'off', maskAt: 0, clearSince: null, stopped: false, peakPpm: 0 });
  });

  it('loads v11.json with its sour well, the crew on air and scavenger holding the H2S down', () => {
    const save = migrate(JSON.parse(fixture('v11.json')));
    expect(save.well.layers.some((l) => (l.sour ?? 0) > 0)).toBe(true);
    expect(save.tour.h2s.masks).toBe('on');
    expect(save.tour.h2s.scavenger).toBeGreaterThan(0);
    const session = sessionFromSave(save, settings());
    for (let i = 0; i < 30; i++) step(session.tour, { ...GOOD, mudTargetPpg: save.tour.mud.targetPpg }, 1);
    // Scavenger catches nine tenths of what the sour dolomite gives.
    expect(session.tour.h2s.ppm).toBeCloseTo(session.tour.h2s.rawPpm * 0.1, 6);
    expect(session.tour.h2s.rawPpm).toBeGreaterThan(0);
  });

  it('loads v12.json mid-slide on its curve, and the slide goes on building angle', () => {
    const save = migrate(JSON.parse(fixture('v12.json')));
    expect(save.well.path).toBeDefined();
    expect(save.tour.path?.slide).not.toBeNull();
    const inc = save.tour.path?.incDeg ?? 0;
    expect(inc).toBeGreaterThan(23);
    const session = sessionFromSave(save, settings());
    const slide: Inputs = { wobKlb: 40, rpm: 0, gpm: 600, mudTargetPpg: 11.2, chokeOpen: 0 };
    for (let i = 0; i < 120; i++) step(session.tour, slide, 1);
    expect(session.tour.live.sliding).toBe(true);
    expect(session.tour.live.incDeg).toBeGreaterThan(inc);
  });

  it('loads v13.json on the second well of its pad, and the board is the third', async () => {
    const { jobBoard } = await import('../../src/game/career');
    const save = migrate(JSON.parse(fixture('v13.json')));
    expect(save.career?.pad).toEqual({ templateId: 'fireweed-01', seed: 'fixture-v13-0-0', wells: 3, done: 1 });
    expect(save.career?.crew).toEqual({ stars: 3, cleanWells: 0 });
    expect(save.tour.crew.stars).toBe(3);
    expect(save.career?.log.at(-1)?.pad).toEqual({ well: 1, wells: 3 });
    expect(save.well.path).toBeDefined();
    expect(jobBoard(save.career!)[0]?.wellSeed).toBe('fixture-v13-0-0-2');
  });

  it('loads v14.json in closing salt on oil-based mud, and reaming opens the hole', async () => {
    const { SALT } = await import('../sim/helpers/salt');
    const save = migrate(JSON.parse(fixture('v14.json')));
    expect(save.well).toEqual(SALT);
    expect(save.tour.plan.mud).toBe('oil');
    expect(save.tour.salt.tightPct).toBeGreaterThan(3);
    expect(save.tour.salt.washoutPct).toBe(0);
    expect(save.tour.heat.mwdDark).toBe(false);
    const session = sessionFromSave(save, settings());
    const tight = session.tour.salt.tightPct;
    for (let i = 0; i < 600; i++) step(session.tour, { wobKlb: 0, rpm: 80, gpm: 600, mudTargetPpg: 10, chokeOpen: 0 }, 1);
    expect(session.tour.salt.tightPct).toBeLessThan(tight);
  });

  it('loads every older save with no salt closing, the MWD alive and water-based mud', () => {
    for (const name of ['v8.json', 'v12.json', 'v13.json']) {
      const raw = JSON.parse(fixture(name));
      const save = migrate(raw);
      expect(save.tour.salt).toEqual({ tightPct: 0, washoutPct: 0 });
      expect(save.tour.heat).toEqual({ bottomF: raw.tour.live.temperatureF, mwdDark: false, lateBreak: null, crewHot: false });
      expect(save.tour.plan.mud).toBeUndefined();
    }
  });

  it('refuses bent salt, heat or mud', () => {
    const salt = JSON.parse(fixture('v14.json'));
    salt.tour.salt.tightPct = 'lots';
    expect(() => migrate(salt)).toThrow(SaveFormatError);
    const heat = JSON.parse(fixture('v14.json'));
    heat.tour.heat.lateBreak = { atSeconds: 'soon' };
    expect(() => migrate(heat)).toThrow(SaveFormatError);
    const mud = JSON.parse(fixture('v14.json'));
    mud.tour.plan.mud = 'diesel';
    expect(() => migrate(mud)).toThrow(SaveFormatError);
  });

  it('loads v15.json waiting on weather offshore, and the casing comes aboard when the sea drops', () => {
    const save = migrate(JSON.parse(fixture('v15.json')));
    expect(save.well.waterDepthFt).toBe(140);
    expect(save.career).toMatchObject({ rank: 'toolpush', rig: 'jackup' });
    expect(save.tour.mode).toBe('casingPoint');
    expect(save.tour.sea?.waitingFor).toBe('casing');
    const session = sessionFromSave(save, settings());
    // Calm from here on: the crew starts the casing job by itself.
    const sea = session.tour.sea!.sea;
    sea.x = sea.x.map(() => -2);
    sea.prevX = -2;
    const circulate: Inputs = { wobKlb: 0, rpm: 0, gpm: 400, mudTargetPpg: 9.6, chokeOpen: 0 };
    for (let i = 0; i < 4 * 3600 && session.tour.mode === 'casingPoint'; i++) step(session.tour, circulate, 1);
    expect(session.tour.mode).toBe('casing');
    expect(session.tour.sea?.waitSeconds).toBeGreaterThan(0);
  });

  it('loads every older save on land, with no sea', () => {
    expect(migrate(JSON.parse(fixture('v14.json'))).tour.sea).toBeNull();
    expect(migrate(JSON.parse(fixture('v13.json'))).tour.sea).toBeNull();
    expect(migrate(JSON.parse(fixture('v8.json'))).tour.sea).toBeNull();
  });

  it('refuses a bent sea, or a sea on a well with no water', () => {
    const wait = JSON.parse(fixture('v15.json'));
    wait.tour.sea.waitingFor = 'lunch';
    expect(() => migrate(wait)).toThrow(SaveFormatError);
    const dry = JSON.parse(fixture('v15.json'));
    delete dry.well.waterDepthFt;
    expect(() => migrate(dry)).toThrow(SaveFormatError);
    const stream = JSON.parse(fixture('v15.json'));
    delete stream.tour.rng.sea;
    expect(() => migrate(stream)).toThrow(SaveFormatError);
  });

  it('loads v16.json stuck mid-jar, and the hit finishes where it left off', () => {
    const save = migrate(JSON.parse(fixture('v16.json')));
    expect(save.tour.stuck.pipe).toMatchObject({ kind: 'differential', depthFt: 550, hits: 2, jarLeft: 300 });
    const session = sessionFromSave(save, settings());
    const still: Inputs = { wobKlb: 0, rpm: 0, gpm: 850, mudTargetPpg: 9.5, chokeOpen: 0 };
    for (let i = 0; i < 300; i++) step(session.tour, still, 1);
    // The third hit is done: free, or a third miss.
    expect(session.tour.stuck.pipe === null || session.tour.stuck.pipe.hits === 3).toBe(true);
  });

  it('loads every older save never stuck, with its own stuck stream', () => {
    for (const name of ['v15.json', 'v14.json', 'v8.json']) {
      const save = migrate(JSON.parse(fixture(name)));
      expect(save.tour.stuck).toEqual({ pipe: null, dollars: 0, times: 0, sidetracks: 0 });
      expect(save.tour.rng.stuck).toHaveLength(4);
    }
  });

  it('refuses a bent stuck pipe', () => {
    const kind = JSON.parse(fixture('v16.json'));
    kind.tour.stuck.pipe.kind = 'glued';
    expect(() => migrate(kind)).toThrow(SaveFormatError);
    const cost = JSON.parse(fixture('v16.json'));
    delete cost.tour.stuck.dollars;
    expect(() => migrate(cost)).toThrow(SaveFormatError);
    const stream = JSON.parse(fixture('v16.json'));
    delete stream.tour.rng.stuck;
    expect(() => migrate(stream)).toThrow(SaveFormatError);
  });

  it('loads an older career between pads, with a 3-star crew', () => {
    const save = migrate(JSON.parse(fixture('v8.json')));
    expect(save.career?.pad).toBeNull();
    expect(save.career?.crew).toEqual({ stars: 3, cleanWells: 0 });
    expect(save.tour.crew.stars).toBe(3);
    expect(migrate(JSON.parse(fixture('v12.json'))).career).toBeNull();
    expect(migrate(JSON.parse(fixture('v12.json'))).tour.crew.stars).toBe(3);
  });

  it('refuses a bent pad or crew', () => {
    const pad = JSON.parse(fixture('v13.json'));
    pad.career.pad.done = 3;
    expect(() => migrate(pad)).toThrow(SaveFormatError);
    const crew = JSON.parse(fixture('v13.json'));
    crew.career.crew.stars = 9;
    expect(() => migrate(crew)).toThrow(SaveFormatError);
    const tourCrew = JSON.parse(fixture('v13.json'));
    tourCrew.tour.crew.stars = 0;
    expect(() => migrate(tourCrew)).toThrow(SaveFormatError);
  });

  it('loads every older save as a vertical well', () => {
    const save = migrate(JSON.parse(fixture('v11.json')));
    expect(save.tour.path).toBeNull();
    expect(save.tour.stalled).toBe(false);
  });

  it('refuses a path on a well that has none', () => {
    const save = JSON.parse(fixture('v12.json'));
    delete save.well.path;
    expect(() => migrate(save)).toThrow(SaveFormatError);
  });

  it('refuses a save with unknown kit or a bent career', () => {
    const kit = JSON.parse(fixture('v8.json'));
    kit.tour.kit.push({ id: 'jetpack', secondHand: false });
    expect(() => migrate(kit)).toThrow(SaveFormatError);
    const career = JSON.parse(fixture('v8.json'));
    career.career.money = 'lots';
    expect(() => migrate(career)).toThrow(SaveFormatError);
  });

  it('refuses a save whose log is bent', () => {
    const save = JSON.parse(fixture('v7.json'));
    save.tour.log.depthFt.pop();
    expect(() => migrate(save)).toThrow(SaveFormatError);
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
