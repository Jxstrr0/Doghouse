// The player's own kill sheet from Senior driller (rules page
// docs/rules/COLDSPRING.md, section 6): the check, the toolpush's calls,
// the pumps held until it checks out, and what the Kill tab shows.

import { describe, expect, it } from 'vitest';
import { createColumn } from '../../src/sim/column';
import { layerAt } from '../../src/sim/data';
import { checkSheet, makeKillSheet, takeSlowRate, type KillSheet, type SheetEntries } from '../../src/sim/kill';
import { act, checkKillSheet, createTour, geometryOf, getWell, step, type Inputs, type TourState } from '../../src/sim/tour';
import { forecastTruth, trueLayerAt } from '../../src/sim/truth';
import { sceneSession } from '../../src/game/scenes';
import { inputsFrom, loadSettings, sheetDuty, sheetState } from '../../src/game/session';
import { formatter, readNumber } from '../../src/ui/format';
import { cabView } from '../../src/ui/view';
import tuning from '../../src/data/tuning/well.json';

const STILL: Inputs = { wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: 10.9, chokeOpen: 0 };

/** Plan v2's worked example: 8,000 ft, 10.5 ppg, SIDPP 300 psi, P_SCR 600 psi. */
function workedSheet(): KillSheet {
  return makeKillSheet({
    atSeconds: 0,
    depthFt: 8000,
    sidppPsi: 300,
    sicpPsi: 450,
    gainBbl: 8,
    mudPpg: 10.5,
    scr: { psi: 600, mudPpg: 10.5, depthFt: 8000 },
    stringBbl: 142.1,
    annulusBbl: 401,
    shoeFt: 4000,
    shoePpg: 14,
  });
}

/** The right answers, as a driller works them out by hand. */
function byHand(sheet: KillSheet): SheetEntries {
  return { kmw: sheet.mixPpg, icp: sheet.icpPsi, fcp: sheet.fcpPsi, toBit: sheet.strokesToBit };
}

/** A kick in the practice well's pay sand, shut in and settled, with these inputs. */
function shutInOnAKick(inputs: Inputs): TourState {
  const s = createTour('practice', 'own-sheet');
  const well = getWell(s.wellId);
  s.truth = forecastTruth(well);
  s.holeDepthFt = 4650;
  s.nextConnectionFt = 4681;
  s.mud.ppg = 10.9;
  s.mud.targetPpg = 10.9;
  s.column = createColumn(geometryOf(s), 10.9);
  const shoeFt = well.casingPoints[0] as number;
  const frac = trueLayerAt(s.truth.layers, shoeFt).fracPpg;
  s.casing = { next: 1, paid: false };
  s.shoe = { ft: shoeFt, strengthPpg: frac, testedPpg: frac, forecastPpg: layerAt(well, shoeFt).fracPpg, poorCement: false, broken: false };
  s.scr = takeSlowRate(10.9, 4650);
  s.mode = 'td';
  for (let i = 0; i < 3600 && s.pit.influxBbl < 5; i++) step(s, inputs, 1);
  s.mode = 'drilling';
  act(s, 'shutIn');
  for (let i = 0; i < 900 && !s.killSheet; i++) step(s, inputs, 1);
  if (!s.killSheet) throw new Error('no kill sheet');
  return s;
}

describe('checking the driller\u2019s kill sheet', () => {
  const sheet = workedSheet();

  it('passes the worked example: 11.3 ppg, ICP 900, FCP 646, 1,421 strokes', () => {
    // 10.5 + 300 / (0.052 x 8,000) = 11.22, mixed 11.3; ICP = 300 + 600;
    // FCP = 600 x 11.3 / 10.5 = 645.7; strokes = 142.1 / 0.1.
    expect(checkSheet(sheet, { kmw: 11.3, icp: 900, fcp: 646, toBit: 1421 })).toEqual({ kmw: true, icp: true, fcp: true, toBit: true });
  });

  it('takes the kill mud worked out but not yet rounded up, or a little heavier', () => {
    expect(checkSheet(sheet, { ...byHand(sheet), kmw: 11.22 }).kmw).toBe(true);
    expect(checkSheet(sheet, { ...byHand(sheet), kmw: 11.4 }).kmw).toBe(true);
  });

  it('turns down kill mud too light to kill the well, or far too heavy', () => {
    expect(checkSheet(sheet, { ...byHand(sheet), kmw: 11.1 }).kmw).toBe(false);
    expect(checkSheet(sheet, { ...byHand(sheet), kmw: 11.5 }).kmw).toBe(false);
  });

  it('allows a small slip in the pressures and strokes, not a wrong formula', () => {
    const c = tuning.kill.sheetCheck;
    expect(checkSheet(sheet, { ...byHand(sheet), icp: 900 + c.psiMin }).icp).toBe(true);
    expect(checkSheet(sheet, { ...byHand(sheet), icp: 600 }).icp).toBe(false); // the slow rate alone
    expect(checkSheet(sheet, { ...byHand(sheet), fcp: 600 }).fcp).toBe(false); // forgot the heavier mud
    expect(checkSheet(sheet, { ...byHand(sheet), toBit: 1430 }).toBit).toBe(true);
    expect(checkSheet(sheet, { ...byHand(sheet), toBit: 142 }).toBit).toBe(false); // barrels, not strokes
  });

  it('fails a blank line', () => {
    expect(checkSheet(sheet, { kmw: null, icp: null, fcp: null, toBit: null })).toEqual({ kmw: false, icp: false, fcp: false, toBit: false });
  });
});

describe('the toolpush and the driller\u2019s sheet', () => {
  it('hands the sheet over instead of reading out the kill mud', () => {
    const s = shutInOnAKick({ ...STILL, sheetYours: true });
    const keys = s.radio.calls.map((c) => c.key);
    expect(keys).toContain('radio.killSheetYours');
    expect(keys).not.toContain('radio.shutInRead');
  });

  it('reads out the kill mud as before when the toolpush fills it in', () => {
    const s = shutInOnAKick(STILL);
    expect(s.radio.calls.map((c) => c.key)).toContain('radio.shutInRead');
  });

  it('says whether the sheet checks out, and changes nothing else', () => {
    const s = shutInOnAKick({ ...STILL, sheetYours: true });
    const sheet = s.killSheet!;
    const before = JSON.stringify({ ...s, radio: null });
    expect(checkKillSheet(s, { ...byHand(sheet), icp: sheet.sidppPsi })).toMatchObject({ icp: false, kmw: true });
    expect(s.radio.calls.at(-1)?.key).toBe('radio.killSheetWrong');
    expect(checkKillSheet(s, byHand(sheet))).toEqual({ kmw: true, icp: true, fcp: true, toBit: true });
    expect(s.radio.calls.at(-1)?.key).toBe('radio.killSheetRight');
    expect(JSON.stringify({ ...s, radio: null })).toBe(before);
  });

  it('has nothing to check when not shut in on a sheet', () => {
    const s = createTour('practice', 'calm');
    expect(checkKillSheet(s, { kmw: 11, icp: 900, fcp: 600, toBit: 1000 })).toBeNull();
    expect(s.radio.calls.map((c) => c.key)).not.toContain('radio.killSheetWrong');
  });
});

describe('a Senior driller\u2019s session', () => {
  it('fills in the sheet at Senior, not at Driller, in free play or with the Kill coach', () => {
    const s = sceneSession('seniorSheet', loadSettings());
    expect(sheetDuty(s)).toBe(true);
    expect(sheetDuty({ ...s, career: { ...s.career!, rank: 'driller' } })).toBe(false);
    expect(sheetDuty({ ...s, career: null })).toBe(false);
    expect(sheetDuty({ ...s, tour: { ...s.tour, assists: { ...s.tour.assists, killCoach: true } } })).toBe(false);
  });

  it('holds the pumps until the sheet checks out, then lets them come up', () => {
    const s = sceneSession('seniorSheet', loadSettings());
    s.faders.pumps = 0.2;
    expect(sheetState(s)).toBe('open');
    expect(inputsFrom(s)).toMatchObject({ gpm: 0, sheetYours: true });
    s.sheetChecked = s.tour.killSheet!.atSeconds;
    expect(sheetState(s)).toBe('checked');
    expect(inputsFrom(s).gpm).toBeGreaterThan(0);
  });

  it('a new kill sheet must be checked again', () => {
    const s = sceneSession('seniorSheet', loadSettings());
    s.sheetChecked = s.tour.killSheet!.atSeconds - 1;
    expect(sheetState(s)).toBe('open');
  });
});

describe('the Kill tab with the driller\u2019s own sheet', () => {
  const s = shutInOnAKick({ ...STILL, sheetYours: true });
  const sheet = s.killSheet!;

  it('shows what to work from, not the answers, and the four boxes', () => {
    const v = cabView(s, 'oilfield', STILL, 'spp', 'open');
    const rows = v.killSheet.rows.map(([k]) => k);
    expect(rows).toEqual(expect.arrayContaining(['SIDPP', 'Depth (TVD)', 'String volume', 'Pump output', 'Slow pump rate', 'Mud in the hole']));
    expect(rows).not.toContain('ICP');
    expect(rows).not.toContain('Kill mud');
    expect(v.killSheet.summary).toBeNull();
    expect(v.killSheet.chart).toBeNull();
    expect(v.killSheet.form?.checked).toBe(false);
    expect(v.killSheet.form?.lines.kmw.unit).toBe('ppg');
    expect(v.helper).not.toMatch(/kill mud/i);
    // The string volume shown gives the strokes to the bit at the pump output shown.
    const shown = Number(v.killSheet.rows.find(([k]) => k === 'String volume')![1].replace(/[^\d.]/g, ''));
    expect(Math.abs(shown / tuning.geometry.pumpBblPerStroke - sheet.strokesToBit)).toBeLessThan(1);
  });

  it('shows the full sheet again once it checks out', () => {
    const v = cabView(s, 'oilfield', STILL, 'spp', 'checked');
    expect(v.killSheet.rows.map(([k]) => k)).toContain('ICP');
    expect(v.killSheet.form?.checked).toBe(true);
  });

  it('gives the metric formula and units in metric', () => {
    const v = cabView(s, 'metric', STILL, 'spp', 'open');
    expect(v.killSheet.form?.lines.kmw.unit).toBe('kg/m³');
    expect(v.killSheet.form?.lines.kmw.formula).toContain('0.00981');
    expect(v.killSheet.form?.lines.icp.unit).toBe('kPa');
  });
});

describe('reading what the player typed', () => {
  it('reads plain numbers, thousands commas and a decimal comma', () => {
    expect(readNumber('11.3')).toBe(11.3);
    expect(readNumber(' 1,421 ')).toBe(1421);
    expect(readNumber('11,3')).toBe(11.3);
    expect(readNumber('')).toBeNull();
    expect(readNumber('11.3 ppg')).toBeNull();
  });

  it('turns metric entries back into oilfield units', () => {
    const f = formatter('metric');
    expect(f.read.density('1354')).toBeCloseTo(11.3, 2);
    expect(f.read.pressure('6205')).toBeCloseTo(900, 0);
    expect(formatter('oilfield').read.density('11.3')).toBe(11.3);
  });
});
