// The end-of-well report: the verdict, the kick grades, par, the money and the
// share card's file name, from a tour finished by hand.

import { describe, expect, it } from 'vitest';
import { settle } from '../../src/game/economy';
import { buildReport, shareFileName } from '../../src/game/report';
import type { KickRecord } from '../../src/sim/kill';
import { createPath } from '../../src/sim/path';
import { act, createTour, getWell, step, type Inputs, type TourState } from '../../src/sim/tour';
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

/** The report as the game builds it: the tour plus its settlement. */
const report = (s: TourState) => buildReport(s, settle(s));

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
  it('calls a well clean when it is under par and budget with no write-up', () => {
    const s = handedOver();
    s.seconds = 0.8 * s.plan.parHours * 3600;
    s.kicks = [kick()];
    const r = report(s);
    expect(r.verdict).toBe('clean');
    expect(r.grades).toEqual({ good: 1, fair: 0, writeUp: 0 });
    expect(r.kicks[0]?.n).toBe(1);
    expect(r.depthFt).toBe(r.tdFt);
    expect(r.spent).toBe(65000);
    expect(r.budget).toBe(s.plan.budget);
    expect(r.parHours).toBe(s.plan.parHours);
    expect(r.vsPar).toBeLessThan(0);
    expect(r.assisted).toBe(false);
  });

  it('marks a well with a write-up kick', () => {
    const s = handedOver();
    s.kicks = [kick(), kick({ method: null, deadAt: null, openedAt: 4000, openedLive: true })];
    const r = report(s);
    expect(r.grades.writeUp).toBe(1);
    expect(r.verdict).toBe('writeUp');
  });

  it('hands over a well that ran over par or over budget, without calling it clean', () => {
    const slow = handedOver();
    slow.seconds = (slow.plan.parHours + 3) * 3600;
    expect(report(slow).vsPar).toBeCloseTo(3);
    expect(report(slow).verdict).toBe('handedOver');
    const dear = handedOver();
    dear.seconds = 0.8 * dear.plan.parHours * 3600;
    dear.money.casing = dear.plan.budget;
    expect(report(dear).verdict).toBe('handedOver');
  });

  it('puts a lost well first, whatever else happened', () => {
    const s = handedOver();
    s.mode = 'lost';
    s.lost = { reason: 'openFlow', atSeconds: s.seconds };
    const r = report(s);
    expect(r.verdict).toBe('lost');
    expect(r.lostReason).toBe('openFlow');
  });

  it('carries the Assisted mark when the tour says an assist was on', () => {
    const s = handedOver();
    s.assistedEver = true;
    expect(report(s).assisted).toBe(true);
    expect(reportView(report(s), formatter('oilfield')).assisted).toBe('Assisted');
  });

  it('shows a lateral\u2019s in-zone share, amber on the share card under 70%', () => {
    const s = handedOver();
    expect(report(s).inZonePct).toBeNull();
    expect(reportView(report(s), formatter('oilfield')).inZone).toBeNull();
    s.path = { ...createPath(0), lateralFt: 2000, inZoneFt: 1900 };
    const v = reportView(report(s), formatter('metric'));
    expect(v.inZone).toEqual({ chip: 'In zone 95%', level: 'ok' });
    expect(v.rows).toContainEqual(['Lateral in zone', '95%']);
    expect(v.reputation.reasons.join(' ')).toContain('Lateral kept in zone');
    checkWords(v);
    s.path.inZoneFt = 1000;
    expect(reportView(report(s), formatter('oilfield')).inZone?.level).toBe('warn');
  });

  it('names the share card after the well and the local date, nothing personal', () => {
    const name = shareFileName(report(handedOver()).wellId, new Date(2026, 11, 17, 23, 30));
    expect(name).toBe('flarestack-practice-2026-12-17.png');
  });
});

describe('the report card in words', () => {
  it('leads with the profit, the hours against par and the money', () => {
    const s = handedOver();
    s.seconds = (s.plan.parHours - 2) * 3600;
    s.kicks = [kick(), kick()];
    const r = report(s);
    const v = reportView(r, formatter('oilfield'));
    expect(v.title).toBe('Clean well');
    expect(v.level).toBe('ok');
    expect(v.kicker).toBe('Practice well · Esker Plains · Single rig');
    expect(v.hero.label).toBe(r.settlement.profit < 0 ? 'Loss' : 'Profit');
    expect(v.hero.value).toMatch(/^\$[\d,]+$/);
    expect(v.heroNote).toMatch(/ h on the well, 2\.0 h under par$/);
    expect(v.money.total[1]).toBe(formatter('oilfield').money(r.settlement.profit));
    expect(v.tiles.map(([k]) => k)).toEqual(['Depth', 'Rig time', 'Kicks shut in', 'Biggest pit gain']);
    // Two clean kills read as one line with a count.
    expect(v.reputation.reasons).toContain('Kick killed cleanly × 2: +6');
    checkWords(v);
  });

  it('lists what each contract pays, and who pays the bits, mud and casing', () => {
    const s = handedOver();
    for (const contract of ['daywork', 'footage', 'turnkey'] as const) {
      s.plan.contract = contract;
      const v = reportView(report(s), formatter('oilfield'));
      const labels = v.money.rows.map(([k]) => k);
      expect(labels[0]).toBe({ daywork: 'Day rate paid', footage: 'Footage paid', turnkey: 'Turnkey price' }[contract]);
      if (contract === 'daywork') {
        expect(v.money.rows).toContainEqual(['Bits, mud and casing', 'Operator pays']);
      } else {
        expect(labels).toEqual(expect.arrayContaining(['Bits', 'Mud', 'Casing and cement']));
        expect(labels).not.toContain('Other');
      }
      checkWords(v);
    }
  });

  it('has words for every reputation reason the economy gives', () => {
    const s = handedOver();
    s.mode = 'lost';
    s.lost = { reason: 'bop', atSeconds: s.seconds };
    s.kicks = [kick({ sizeBbl: 40 })];
    const v = reportView(report(s), formatter('oilfield'));
    expect(v.reputation.reasons.join(' ')).toMatch(/Big kick taken.*Blowout/);
    checkWords(v);
  });

  it('says how a lost well went, in red, in metric too', () => {
    const s = handedOver();
    s.mode = 'lost';
    s.lost = { reason: 'bop', atSeconds: s.seconds };
    s.kicks = [kick({ deadAt: null })];
    for (const units of ['oilfield', 'metric'] as const) {
      const v = reportView(report(s), formatter(units));
      expect(v.title).toBe('Well lost');
      expect(v.level).toBe('danger');
      expect(v.note).toMatch(/BOP/);
      expect(v.heroNote).toMatch(/ h on the well$/);
      expect(v.kicks[0]?.text).toMatch(/^Kick 1: .*never killed\.$/);
      checkWords(v);
    }
  });

  it('says the crew had no incidents, or counts them worst first with the injuries in a line each', () => {
    const quiet = reportView(report(handedOver()), formatter('oilfield'));
    expect(quiet.safety.summary).toBe('No incidents this tour.');
    expect(quiet.safety.chip).toBe('No incidents');
    expect(quiet.safety.level).toBe('ok');
    expect(quiet.safety.lines).toEqual([]);

    const s = handedOver();
    const base = { task: 'connection', cause: 'fastMode', tourHour: 6, depthFt: 4000 } as const;
    s.crew.incidents.push(
      { ...base, kind: 'nearMiss', what: 'slipOnFloor', atSeconds: 3600 },
      { ...base, kind: 'nearMiss', what: 'backStrain', atSeconds: 7200 },
      { ...base, kind: 'recordable', what: 'pinchedHand', atSeconds: 6.25 * 3600 },
    );
    const v = reportView(report(s), formatter('oilfield'));
    checkWords(v);
    expect(v.safety.summary).toBe('1 recordable injury, 2 near misses.');
    expect(v.safety.chip).toBe('1 recordable injury · 2 near misses');
    expect(v.safety.level).toBe('warn');
    expect(v.safety.lines).toEqual(['Recordable, 6.3 h in: A pinched hand in the tongs during a connection.']);

    // Someone hurt: under par and budget, but not a clean well.
    expect(quiet.title).toBe('Clean well');
    expect(v.title).toBe('Well handed over');
    s.crew.incidents.push({ ...base, kind: 'lostTime', what: 'struckByPipe', atSeconds: 9 * 3600 });
    expect(reportView(report(s), formatter('oilfield')).safety.level).toBe('danger');
  });

  it('shows a loss in red', () => {
    const s = handedOver();
    s.plan.contract = 'turnkey';
    s.mode = 'lost';
    s.lost = { reason: 'bop', atSeconds: s.seconds };
    const v = reportView(report(s), formatter('oilfield'));
    expect(v.hero.label).toBe('Loss');
    expect(v.hero.level).toBe('danger');
  });

  it('grades each kick as a chip with its own accent', () => {
    const s = handedOver();
    s.kicks = [kick(), kick({ method: null, deadAt: null, openedAt: 4000, openedLive: true })];
    const v = reportView(report(s), formatter('oilfield'));
    expect(v.title).toBe('Handed over, with a write-up');
    expect(v.level).toBe('warn');
    expect(v.kicks.map((k) => [k.grade, k.level])).toEqual([
      ['Good', 'ok'],
      ['Write-up', 'danger'],
    ]);
  });
});

describe('the drilling curve', () => {
  const GOOD: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 9.6, chokeOpen: 0 };

  it('logs depth every 15 game minutes, and once more when the well ends', () => {
    const s = createTour('practice', 'curve');
    for (let i = 0; i < 2 * 3600 && s.mode !== 'lost'; i++) step(s, GOOD, 1);
    expect(s.log.seconds.slice(0, 4)).toEqual([0, 900, 1800, 2700]);
    expect(s.log.depthFt[0]).toBe(getWell('practice').startDepthFt);
    for (let i = 1; i < s.log.depthFt.length; i++) expect(s.log.depthFt[i]).toBeGreaterThanOrEqual(s.log.depthFt[i - 1] ?? 0);
    // Handed over between marks: the last point is the handover.
    s.seconds += 100;
    s.holeDepthFt = getWell('practice').tdFt;
    s.mode = 'td';
    expect(act(s, 'runCasing')).toBe(true);
    expect(s.log.seconds[s.log.seconds.length - 1]).toBe(Math.round(s.seconds));
    expect(s.log.depthFt[s.log.depthFt.length - 1]).toBe(getWell('practice').tdFt);
  });

  it('draws you against par, scaled to the card, with depth going down', () => {
    const s = handedOver();
    s.log = { seconds: [0, 3600, 7200, 20 * 3600], depthFt: [450, 900, 1500, 4800] };
    const v = reportView(report(s), formatter('oilfield'));
    const curve = v.curve!;
    expect(curve.you[0]).toEqual([0, 0]);
    expect(curve.you[curve.you.length - 1]?.[1]).toBe(1);
    for (const [x, y] of [...curve.you, ...curve.par]) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1);
    }
    expect(curve.par.length).toBeGreaterThan(5);
    expect(curve.bottomLabel).toBe('4,800 ft');
    expect(curve.parLabel).toBe('Par');
    checkWords(v);
  });

  it('leaves the curve off a tour saved before the log', () => {
    const s = handedOver();
    s.log = { seconds: [], depthFt: [] };
    expect(reportView(report(s), formatter('metric')).curve).toBeNull();
  });
});
