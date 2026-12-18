// The career's shared names and a new career's starting point.

import { describe, expect, it } from 'vitest';
import { newCareer, RANKS, UPGRADES } from '../../src/game/career';
import { anyAssist, ASSISTS, NO_ASSISTS } from '../../src/sim/assists';
import { CREW_TASKS, INCIDENT_CAUSES, INCIDENT_KINDS, INCIDENT_WHATS } from '../../src/sim/incidents';
import { hasString } from '../../src/data/strings';

describe('a new career', () => {
  it('starts with $15k, reputation 20, a relief driller on the single (Kelbo, 18 Dec 2026)', () => {
    const c = newCareer();
    expect(c).toMatchObject({ money: 15000, reputation: 20, rank: 'relief', rig: 'single', wellsDrilled: 0 });
    expect(c.safety).toEqual({ nearMisses: 0, recordables: 0, lostTime: 0, lastLostTimeDay: null });
    expect(newCareer()).not.toBe(c);
  });

  it('names five ranks, the Esker upgrades, five assists and the incident unions', () => {
    expect(RANKS).toHaveLength(5);
    expect(UPGRADES).toContain('heatedFloor');
    expect(ASSISTS).toHaveLength(5);
    expect(anyAssist(NO_ASSISTS)).toBe(false);
    expect(anyAssist({ ...NO_ASSISTS, killCoach: true })).toBe(true);
    expect(INCIDENT_KINDS).toEqual(['nearMiss', 'recordable', 'lostTime']);
    expect(INCIDENT_CAUSES).toContain('ignoredFreezeUp');
    expect(CREW_TASKS).toContain('connection');
  });
});

describe('the shared names', () => {
  it('each have a line in the string table', () => {
    const keys = [
      ...RANKS.map((r) => `career.rank.${r}`),
      ...UPGRADES.flatMap((u) => [`upgrade.${u}.name`, `upgrade.${u}.effect`]),
      ...INCIDENT_KINDS.map((k) => `incident.kind.${k}`),
      ...CREW_TASKS.map((k) => `incident.task.${k}`),
      ...INCIDENT_WHATS.map((k) => `incident.what.${k}`),
      ...INCIDENT_CAUSES.map((k) => `incident.cause.${k}`),
    ];
    for (const key of keys) expect(hasString(key), key).toBe(true);
  });
});

// ------------------------------------------------------------ the rules

import {
  buyKit,
  buyRig,
  daysSinceLostTime,
  finishWell,
  jobBoard,
  kitPrice,
  lockedTemplates,
  openTemplates,
  pastBankLine,
  promotionProgress,
  rigCost,
  tradeIn,
  wellForOffer,
  type Career,
  type WellResult,
} from '../../src/game/career';
import type { Settlement } from '../../src/game/economy';
import { checkWell } from '../../src/sim/wellcheck';
import { rigWithKit, mudDriftPpgPer1000Ft, bounceFactor, freezeFactor } from '../../src/sim/kit';
import { RIGS } from '../../src/sim/data';
import { TEMPLATES } from '../../src/sim/templates';

function settlement(over: Partial<Settlement> = {}): Settlement {
  return {
    contract: 'daywork',
    outcome: 'handedOver',
    parHours: 10,
    hours: 12,
    fee: 60000,
    bonus: 6000,
    costs: { rig: 45000, repairs: 0, bits: 0, mud: 0, casing: 0, other: 0 },
    consumablesPaidBy: 'operator',
    profit: 21000,
    reputation: { change: 4, reasons: [{ id: 'cleanWell', change: 4 }] },
    ...over,
  };
}

function result(over: Partial<WellResult> = {}, s: Partial<Settlement> = {}): WellResult {
  return { wellId: 'esker-02~a', settlement: settlement(s), kicksKilledCleanly: 0, nearMisses: 0, recordables: 0, lostTime: 0, assisted: false, ...over };
}

describe('a finished well', () => {
  it('pays its profit and reputation into the career and logs it', () => {
    const { career, reputationChange, promotedTo, interest } = finishWell(newCareer(), result());
    expect(career.money).toBe(15000 + 21000);
    expect(career.reputation).toBe(24);
    expect(reputationChange).toBe(4);
    expect(interest).toBe(0);
    expect(promotedTo).toBeNull();
    expect(career.wellsDrilled).toBe(1);
    expect(career.wellsTowardPromotion).toBe(1);
    expect(career.day).toBeCloseTo(12 / 24 + 1);
    expect(career.log).toEqual([
      expect.objectContaining({ wellId: 'esker-02~a', contract: 'daywork', outcome: 'handedOver', profit: 21000, reputationChange: 4 }),
    ]);
  });

  it("records the well's incidents, takes the settlement's reputation, and keeps reputation in 0 to 100", () => {
    const rep = { change: 4 - 3 - 15, reasons: [] };
    const c = finishWell(newCareer(), result({ recordables: 1, lostTime: 1 }, { reputation: rep })).career;
    expect(c.reputation).toBe(20 + 4 - 3 - 15);
    expect(c.safety).toMatchObject({ recordables: 1, lostTime: 1 });
    expect(daysSinceLostTime(c)).toBe(0);
    expect(finishWell({ ...newCareer(), reputation: 5 }, result({}, { reputation: { change: -30, reasons: [] } })).career.reputation).toBe(0);
    expect(finishWell({ ...newCareer(), reputation: 99 }, result()).career.reputation).toBe(100);
  });

  it('promotes a relief driller to driller after 3 wells to TD; a lost-time incident starts the count again', () => {
    let c: Career = newCareer();
    c = finishWell(c, result()).career;
    c = finishWell(c, result({ lostTime: 1 })).career;
    expect(c.wellsTowardPromotion).toBe(0);
    expect(c.rank).toBe('relief');
    c = finishWell(c, result()).career;
    c = finishWell(c, result()).career;
    const last = finishWell(c, result());
    expect(last.promotedTo).toBe('driller');
    expect(last.career.rank).toBe('driller');
    expect(last.career.wellsTowardPromotion).toBe(0);
  });

  it("doesn't count a lost well toward promotion", () => {
    const c = finishWell(newCareer(), result({}, { outcome: 'lost', profit: -50000 })).career;
    expect(c.wellsDrilled).toBe(0);
    expect(c.wellsTowardPromotion).toBe(0);
    expect(c.log[0]?.outcome).toBe('lost');
  });

  it('promotes a driller to Senior driller at 5 wells and reputation 40 (Coldspring Foothills)', () => {
    const c: Career = { ...newCareer(), rank: 'driller', reputation: 50, wellsTowardPromotion: 4 };
    expect(promotionProgress(c)?.rank).toBe('senior');
    const { career, promotedTo } = finishWell(c, result());
    expect(promotedTo).toBe('senior');
    expect(career.rank).toBe('senior');
    expect(career.wellsTowardPromotion).toBe(0);
    // Under the reputation line, the wells alone don't do it.
    expect(finishWell({ ...c, reputation: 30 }, result()).promotedTo).toBeNull();
  });

  it('stops at Senior driller in this build: Toolpush comes with milestone 10', () => {
    const c: Career = { ...newCareer(), rank: 'senior', reputation: 90, wellsTowardPromotion: 20, kicksKilledCleanly: 5 };
    expect(promotionProgress(c)).toBeNull();
    expect(finishWell(c, result()).promotedTo).toBeNull();
  });

  it('charges bank line interest on what Sundog owed going in', () => {
    const { interest, career } = finishWell({ ...newCareer(), money: -100000 }, result());
    // 1.5 days at 0.05% a day on $100k.
    expect(interest).toBe(75);
    expect(career.money).toBe(-100000 + 21000 - 75);
  });
});

describe('the job board', () => {
  it('offers a relief driller daywork on single-rig wells their reputation opens, the same after a reload', () => {
    const c = newCareer('test');
    const board = jobBoard(c);
    expect(board).toHaveLength(3);
    expect(new Set(board.map((o) => o.templateId)).size).toBe(3);
    for (const o of board) expect(o.contracts).toEqual(['daywork']);
    expect(openTemplates(c).map((t) => t.id).sort()).toEqual(['esker-01', 'esker-02', 'esker-08']);
    expect(jobBoard(newCareer('test'))).toEqual(board);
    expect(lockedTemplates(c).find((l) => l.templateId === 'esker-06')?.needs).toEqual({ rig: 'double', reputation: 36 });
  });

  it('offers a driller footage too, and the double opens the deep wells', () => {
    const c: Career = { ...newCareer('d'), rank: 'driller', reputation: 50, rig: 'double', rigSpent: RIGS.double.price };
    expect(openTemplates(c)).toHaveLength(8);
    for (const o of jobBoard(c)) expect(o.contracts).toEqual(['daywork', 'footage']);
  });

  it('offers only cheap daywork past the bank line', () => {
    const c: Career = { ...newCareer('b'), rank: 'driller', reputation: 60, money: -600000 };
    expect(pastBankLine(c)).toBe(true);
    for (const o of jobBoard(c)) {
      expect(['esker-01', 'esker-02', 'esker-08']).toContain(o.templateId);
      expect(o.contracts).toEqual(['daywork']);
    }
  });

  it("makes a checked well on Sundog's own rig, offered on the offer's contracts", () => {
    const double: Career = { ...newCareer('w'), rank: 'driller', reputation: 60, rig: 'double', rigSpent: RIGS.double.price };
    for (const t of TEMPLATES.esker ?? []) {
      for (let i = 0; i < 10; i++) {
        const well = wellForOffer(double, { templateId: t.id, wellSeed: `s${i}`, contracts: ['daywork'] });
        expect(well.rig).toBe('double');
        expect(well.contracts).toEqual(['daywork']);
        expect(checkWell(well)).toEqual([]);
      }
    }
  });
});

describe('the shop', () => {
  it('sells upgrades new or second-hand at 60%, with money on hand only', () => {
    expect(kitPrice('pvt', false)).toBe(40000);
    expect(kitPrice('pvt', true)).toBe(24000);
    const c = buyKit({ ...newCareer(), money: 250000 }, 'pvt', true) as Career;
    expect(c.money).toBe(250000 - 24000);
    expect(c.upgrades).toEqual([{ id: 'pvt', secondHand: true }]);
    expect(buyKit(c, 'pvt', true)).toBe('owned');
    const fresh = buyKit(c, 'pvt', false) as Career;
    expect(fresh.upgrades).toEqual([{ id: 'pvt', secondHand: false }]);
    expect(buyKit(fresh, 'pvt', false)).toBe('owned');
    expect(buyKit({ ...newCareer(), money: 100000 }, 'extraPump', false)).toBe('money');
    expect(buyKit({ ...newCareer(), money: -1 }, 'pvt', true)).toBe('money');
  });

  it('trades the rig in for half of what was spent on it; rig kit goes with it, the rest travels', () => {
    let c: Career = { ...newCareer(), money: 900000 };
    c = buyKit(c, 'pvt', false) as Career;
    c = buyKit(c, 'ironRoughneck', false) as Career;
    expect(c.rigSpent).toBe(RIGS.single.price + 120000);
    expect(buyRig(c, 'double')).toBe('rank');
    c = { ...c, rank: 'driller' };
    expect(tradeIn(c)).toBe(210000);
    expect(rigCost(c, 'double')).toBe(600000 - 210000);
    const moved = buyRig(c, 'double') as Career;
    expect(moved.rig).toBe('double');
    expect(moved.money).toBe(c.money - 390000);
    expect(moved.upgrades).toEqual([{ id: 'pvt', secondHand: false }]);
    expect(moved.rigSpent).toBe(600000);
    expect(buyRig(moved, 'double')).toBe('sameRig');
    expect(buyRig({ ...c, money: 0 }, 'double')).toBe('money');
  });

  it('sells the triple from Senior driller, with its own autodriller', () => {
    const c: Career = {
      ...newCareer(),
      rank: 'driller',
      rig: 'double',
      rigSpent: 600000,
      money: 2000000,
      upgrades: [
        { id: 'pvt', secondHand: false },
        { id: 'autodriller', secondHand: true },
      ],
    };
    expect(buyRig(c, 'triple')).toBe('rank');
    const senior = { ...c, rank: 'senior' as const };
    expect(rigCost(senior, 'triple')).toBe(RIGS.triple.price - 300000);
    const moved = buyRig(senior, 'triple') as Career;
    expect(moved.rig).toBe('triple');
    // The second-hand autodriller stays with the double; the triple's own is new.
    expect(moved.upgrades).toEqual([
      { id: 'pvt', secondHand: false },
      { id: 'autodriller', secondHand: false },
    ]);
    expect(buyKit(moved, 'autodriller', false)).toBe('owned');
  });
});

describe('what kit changes', () => {
  it('halves connections, raises the pumps, slows mud creep, bit bounce and freeze-ups', () => {
    const none = rigWithKit('single', []);
    expect(none).toBe(RIGS.single);
    const kit = rigWithKit('single', [
      { id: 'ironRoughneck', secondHand: true },
      { id: 'extraPump', secondHand: false },
    ]);
    expect(kit.connectionMinutes).toBe(2);
    expect(kit.gpm[1]).toBe(Math.round(RIGS.single.gpm[1] * 1.5));
    expect(mudDriftPpgPer1000Ft([], 0.08)).toBe(0.08);
    expect(mudDriftPpgPer1000Ft([{ id: 'shakers', secondHand: false }], 0.08)).toBe(0.03);
    expect(bounceFactor([{ id: 'autodriller', secondHand: false }])).toBe(0.5);
    expect(freezeFactor([{ id: 'heatedFloor', secondHand: false }])).toBe(0.5);
  });
});
