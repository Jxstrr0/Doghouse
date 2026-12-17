// The end-of-well report: the verdict, the kick grades, par, the money and the
// share card's file name, from a tour finished by hand.

import { describe, expect, it } from 'vitest';
import { buildReport, shareFileName, type Settlement } from '../../src/game/report';
import type { KickRecord } from '../../src/sim/kill';
import { createTour, getWell, type TourState } from '../../src/sim/tour';
import { formatter } from '../../src/ui/format';
import { reportView, type ReportView } from '../../src/ui/report';

/** A kick record with the given grade-deciding parts. */
function kick(over: Partial<KickRecord> = {}): KickRecord {
  return {
    shutInAt: 3600,
    sizeBbl: 6,
    sidppPsi: 200,
    sicpPsi: 320,
    maxCasingPsi: 400,
    maaspPsi: 640,
    method: 'waitWeight',
    deadAt: 3600 * 4,
    openedAt: null,
    openedLive: false,
    ...over,
  };
}

/** The practice well drilled to TD in 20 rig hours, under budget. */
function handedOver(): TourState {
  const s = createTour('practice', 'report');
  const well = getWell(s.wellId);
  s.mode = 'done';
  s.seconds = 20 * 3600;
  s.holeDepthFt = well.tdFt;
  s.casing = { next: 1, paid: true };
  s.bit.count = 2;
  s.money = { rig: 20000, bits: 9000, mud: 6000, casing: 30000 };
  s.stats.maxGainBbl = 6;
  s.stats.maxCasingPsi = 400;
  s.stats.shutIns = 1;
  return s;
}

const SETTLED: Settlement = {
  contract: 'footage',
  parHours: 22,
  hours: 20,
  fee: 140000,
  bonus: 5000,
  costs: { rig: 20000, bits: 9000, mud: 6000, casing: 30000, other: 0 },
  profit: 80000,
  reputation: { change: 2, reasons: [{ id: 'underPar', change: 2 }] },
};

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out);
  return out;
}

function checkWords(view: ReportView): void {
  for (const text of strings(view)) expect(text).not.toMatch(/\{\w+\}|NaN|undefined|Infinity|^report\.|^economy\./);
}

describe('the well report', () => {
  it('calls a well clean when it is under budget with no write-up', () => {
    const s = handedOver();
    s.kicks = [kick()];
    const r = buildReport(s);
    expect(r.verdict).toBe('clean');
    expect(r.grades).toEqual({ good: 1, fair: 0, writeUp: 0 });
    expect(r.kicks[0]?.n).toBe(1);
    expect(r.depthFt).toBe(r.tdFt);
    expect(r.spent).toBe(65000);
    expect(r.parHours).toBeNull();
    expect(r.vsPar).toBeNull();
    expect(r.assisted).toBe(false);
  });

  it('marks a well with a write-up kick', () => {
    const s = handedOver();
    s.kicks = [kick(), kick({ method: null, deadAt: null, openedAt: 4000, openedLive: true })];
    const r = buildReport(s);
    expect(r.grades.writeUp).toBe(1);
    expect(r.verdict).toBe('writeUp');
  });

  it('hands over a well that ran over budget, without calling it clean', () => {
    const s = handedOver();
    s.money.casing = 500000;
    expect(buildReport(s).verdict).toBe('handedOver');
  });

  it('reads par from the settlement, over par is not clean', () => {
    const s = handedOver();
    const under = buildReport(s, SETTLED);
    expect(under.parHours).toBe(22);
    expect(under.vsPar).toBeCloseTo(-2);
    expect(under.verdict).toBe('clean');
    const over = buildReport(s, { ...SETTLED, parHours: 18 });
    expect(over.vsPar).toBeCloseTo(2);
    expect(over.verdict).toBe('handedOver');
  });

  it('puts a lost well first, whatever else happened', () => {
    const s = handedOver();
    s.mode = 'lost';
    s.lost = { reason: 'openFlow', atSeconds: s.seconds };
    const r = buildReport(s);
    expect(r.verdict).toBe('lost');
    expect(r.lostReason).toBe('openFlow');
  });

  it('carries the Assisted mark when the tour says an assist was on', () => {
    const s = handedOver() as TourState & { assisted?: boolean };
    s.assisted = true;
    expect(buildReport(s).assisted).toBe(true);
    expect(reportView(buildReport(s), formatter('oilfield')).assisted).toBe('Assisted');
  });

  it('names the share card after the well and the local date, nothing personal', () => {
    const name = shareFileName(buildReport(handedOver()), new Date(2026, 11, 17, 23, 30));
    expect(name).toBe('doghouse-practice-2026-12-17.png');
  });
});

describe('the report card in words', () => {
  it('shows the budget left before contracts settle the money', () => {
    const v = reportView(buildReport(handedOver()), formatter('oilfield'));
    expect(v.title).toBe('Clean well');
    expect(v.level).toBe('ok');
    expect(v.kicker).toBe('Practice well · Esker Plains · Single rig');
    expect(v.hero.label).toBe('Under budget by');
    expect(v.hero.value).toMatch(/^\$[\d,]+$/);
    expect(v.heroNote).toBe('20.0 h on the well');
    expect(v.money).toBeNull();
    expect(v.reputation).toBeNull();
    expect(v.rows.map(([k]) => k)).toContain('Budget');
    checkWords(v);
  });

  it('shows the profit, the money and the reputation once settled', () => {
    const v = reportView(buildReport(handedOver(), SETTLED), formatter('oilfield'));
    expect(v.hero).toEqual({ label: 'Profit', value: '$80,000', level: 'ok' });
    expect(v.heroNote).toBe('20.0 h on the well, 2.0 h under par');
    expect(v.money?.rows[0]).toEqual(['Footage paid', '$140,000']);
    expect(v.money?.rows.map(([k]) => k)).not.toContain('Other');
    expect(v.money?.total).toEqual(['Profit', '$80,000']);
    expect(v.reputation?.title).toBe('Reputation +2');
    // Not in the string table yet: left out rather than shown as an id.
    expect(v.reputation?.reasons).toEqual([]);
    expect(v.rows.map(([k]) => k)).not.toContain('Budget');
    checkWords(v);
  });

  it('shows a loss in red', () => {
    const v = reportView(buildReport(handedOver(), { ...SETTLED, profit: -12000 }), formatter('oilfield'));
    expect(v.hero).toEqual({ label: 'Loss', value: '$12,000', level: 'danger' });
  });

  it('says how a lost well went, in red, in metric too', () => {
    const s = handedOver();
    s.mode = 'lost';
    s.lost = { reason: 'bop', atSeconds: s.seconds };
    s.kicks = [kick({ deadAt: null })];
    for (const units of ['oilfield', 'metric'] as const) {
      const v = reportView(buildReport(s), formatter(units));
      expect(v.title).toBe('Well lost');
      expect(v.level).toBe('danger');
      expect(v.note).toMatch(/BOP/);
      expect(v.hero.label).toBe('Spent before the well was lost');
      expect(v.kicks[0]?.text).toMatch(/^Kick 1: .*never killed\.$/);
      checkWords(v);
    }
  });

  it('grades each kick as a chip with its own accent', () => {
    const s = handedOver();
    s.kicks = [kick(), kick({ method: null, deadAt: null, openedAt: 4000, openedLive: true })];
    const v = reportView(buildReport(s), formatter('oilfield'));
    expect(v.title).toBe('Handed over, with a write-up');
    expect(v.level).toBe('warn');
    expect(v.kicks.map((k) => [k.grade, k.level])).toEqual([
      ['Good', 'ok'],
      ['Write-up', 'danger'],
    ]);
  });
});
