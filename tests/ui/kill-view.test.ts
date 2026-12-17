// The Kill tab, the SPP target band and the kick report, as the screen
// reads them: from a real kick in the practice well's pay sand.

import { describe, expect, it } from 'vitest';
import { createColumn } from '../../src/sim/column';
import { layerAt } from '../../src/sim/data';
import { slowRateGpm, takeSlowRate, type KickRecord } from '../../src/sim/kill';
import { act, createTour, geometryOf, getWell, step, type Inputs, type TourState } from '../../src/sim/tour';
import { forecastTruth, trueLayerAt } from '../../src/sim/truth';
import { formatter } from '../../src/ui/format';
import { cabView, type CabView } from '../../src/ui/view';
import { kickLine } from '../../src/ui/report';

const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 11.5, chokeOpen: 0 };
const STILL: Inputs = { ...GOOD, wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: 10.9 };

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out);
  return out;
}

function checkWords(view: CabView): void {
  for (const text of strings(view)) expect(text).not.toMatch(/\{\w+\}|NaN|undefined|Infinity/);
}

/** A kick taken in the pay sand with light mud, shut in and settled. */
function shutInOnAKick(): TourState {
  const s = createTour('practice', 'kill-view');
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
  for (let i = 0; i < 3600 && s.pit.influxBbl < 5; i++) step(s, STILL, 1);
  s.mode = 'drilling';
  act(s, 'shutIn');
  for (let i = 0; i < 900 && !s.killSheet; i++) step(s, STILL, 1);
  return s;
}

describe('the Kill tab', () => {
  it('says there is no sheet before a kick', () => {
    const v = cabView(createTour('practice', 'calm'), 'oilfield', GOOD, 'spp');
    expect(v.killSheet.chart).toBeNull();
    expect(v.killSheet.rows).toHaveLength(0);
    expect(v.killSheet.status).toContain('No kill sheet');
    expect(v.killSheet.summary).toBeNull();
    expect(v.sppBand).toEqual({ from: null, to: null });
  });

  it('shows the filled-in sheet and the schedule once the pressures settle', () => {
    const s = shutInOnAKick();
    expect(s.killSheet).not.toBeNull();
    const sheet = s.killSheet!;
    const v = cabView(s, 'oilfield', STILL, 'spp');
    checkWords(v);
    expect(v.killSheet.status).toContain('Hold');
    expect(v.killSheet.note).toContain('driller\u2019s method');
    expect(v.killSheet.summary).toMatch(/^ICP .+ psi · FCP .+ psi · mix .+ ppg$/);
    expect(v.killSheet.rows.map(([k]) => k)).toContain('ICP');
    const chart = v.killSheet.chart!;
    expect(chart.icp).toBe(sheet.icpPsi);
    expect(chart.fcp).toBe(sheet.fcpPsi);
    expect(chart.total).toBeGreaterThan(chart.toBit);
    // Not circulating yet: no marker on the chart and no band on the gauge.
    expect(chart.strokes).toBeNull();
    expect(v.sppBand.from).toBeNull();
    // Metric reads cleanly too.
    checkWords(cabView(s, 'metric', STILL, 'spp'));
  });

  it('marks the schedule on the SPP gauge and coaches the choke while pumping', () => {
    const s = shutInOnAKick();
    const pumping: Inputs = { ...STILL, gpm: slowRateGpm(), chokeOpen: 0.45 };
    for (let i = 0; i < 120; i++) step(s, pumping, 1);
    expect(s.kill?.method).toBe('drillers');
    const v = cabView(s, 'oilfield', pumping, 'spp');
    checkWords(v);
    const target = s.live.killTargetPsi!;
    expect(v.sppBand.from).toBeCloseTo(target - 50, 6);
    expect(v.sppBand.to).toBeCloseTo(target + 50, 6);
    expect(v.killSheet.status).toContain('Driller\u2019s method, circulation 1');
    expect(v.killSheet.chart?.strokes).toBeGreaterThan(0);
    expect(v.killSheet.chart?.dp).toBe(s.live.sppPsi);
    // The driller's first circulation holds ICP all the way round.
    expect(v.killSheet.chart?.flat).toBe(true);
    expect(v.killSheet.note).toBeNull();
    expect(v.helper).toMatch(/^Drillpipe .+ schedule .+ Strokes /);
  });
});

describe('the kick report', () => {
  const kick: KickRecord = {
    shutInAt: 3600,
    sizeBbl: 8.4,
    sidppPsi: 260,
    sicpPsi: 410,
    maxCasingPsi: 520,
    maaspPsi: 640,
    method: 'waitWeight',
    deadAt: 3600 + 5.5 * 3600,
    openedAt: null,
    openedLive: false,
  };

  it('writes one line per kick (its grade is a chip beside it)', () => {
    const line = kickLine(kick, 1, formatter('oilfield'));
    expect(line).toBe('Kick 1: 8.4 bbl, Wait and weight, casing peaked at 520 psi of 640 psi MAASP, dead in 5.5 h.');
  });

  it('calls a live opening a write-up', () => {
    const line = kickLine({ ...kick, method: null, deadAt: null, openedAt: 4000, openedLive: true }, 2, formatter('metric'));
    expect(line).toContain('Kick 2:');
    expect(line).toContain('no kill');
    expect(line).toContain('opened up live');
    expect(line).not.toMatch(/\{\w+\}|NaN/);
  });

  it('lists the kicks on the end-of-well card', () => {
    const s = shutInOnAKick();
    s.mode = 'done';
    const v = cabView(s, 'oilfield', STILL, 'spp');
    expect(v.done?.kicks).toHaveLength(1);
    expect(v.done?.kicks[0]?.text).toMatch(/^Kick 1: /);
    expect(v.done?.kicks[0]?.grade).toMatch(/^(Good|Fair|Write-up)$/);
  });
});
