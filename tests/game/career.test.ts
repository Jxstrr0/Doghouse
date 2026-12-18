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

  it('names five ranks, the Esker upgrades, six assists and the incident unions', () => {
    expect(RANKS).toHaveLength(5);
    expect(UPGRADES).toContain('heatedFloor');
    expect(ASSISTS).toHaveLength(6);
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
  contractsFor,
  crewHires,
  hireCrew,
  quitPad,
  takePad,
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

  it('promotes a Senior driller to Toolpush on 7 wells, reputation 70 and a clean kill, and stops there in this build', () => {
    const c: Career = { ...newCareer(), rank: 'senior', reputation: 70, wellsTowardPromotion: 6, kicksKilledCleanly: 1 };
    expect(finishWell({ ...c, reputation: 60 }, result()).promotedTo).toBeNull();
    expect(finishWell({ ...c, kicksKilledCleanly: 0 }, result()).promotedTo).toBeNull();
    expect(finishWell(c, result()).promotedTo).toBe('toolpush');
    // Rig manager comes with milestone 11.
    const top: Career = { ...c, rank: 'toolpush', reputation: 95, wellsTowardPromotion: 20 };
    expect(promotionProgress(top)).toBeNull();
    expect(finishWell(top, result()).promotedTo).toBeNull();
  });

  it('keeps a Toolpush on daywork and footage: turnkey waits for Rig manager', () => {
    expect(contractsFor('toolpush')).toEqual(['daywork', 'footage']);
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

describe('pads', () => {
  const senior = (): Career => ({ ...newCareer('pad'), rank: 'senior', reputation: 60, rig: 'triple', rigSpent: RIGS.triple.price, money: 500000 });

  it('offers Fireweed wells as pads of 2 to 4, and the pad is the whole board until it is done', () => {
    const c = senior();
    const pads = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((n) => jobBoard({ ...c, log: Array(n).fill(c.log[0]) }, 'fireweed'));
    expect(pads.length).toBeGreaterThan(0);
    for (const o of pads) {
      expect(o.pad?.well).toBe(1);
      expect(o.pad!.wells).toBeGreaterThanOrEqual(2);
      expect(o.pad!.wells).toBeLessThanOrEqual(4);
      expect(o.wellSeed).toBe(`${o.pad!.seed}-1`);
    }
    // Esker and Coldspring wells stay single wells.
    for (const o of jobBoard(c, 'coldspring')) expect(o.pad).toBeUndefined();
    const offer = pads[0]!;
    const onPad = takePad(c, offer);
    expect(onPad.pad).toEqual({ templateId: offer.templateId, seed: offer.pad!.seed, wells: offer.pad!.wells, done: 0 });
    expect(jobBoard(onPad)).toEqual([{ ...offer }]);
    // Taking it again changes nothing; a single well never starts a pad.
    expect(takePad(onPad, offer)).toBe(onPad);
    expect(takePad(c, { templateId: 'esker-01', wellSeed: 'x', contracts: ['daywork'] }).pad).toBeNull();
  });

  it('walks between pad wells, pays the bonus from the second well, and ends with the last', () => {
    const start = takePad(senior(), { templateId: 'fireweed-01', wellSeed: 'p-1', contracts: ['daywork'], pad: { seed: 'p', wells: 2, well: 1 } });
    const first = finishWell(start, result({ wellId: 'fireweed-01~p-1' }));
    expect(first.walking).toBe(true);
    expect(first.padBonus).toBe(0);
    expect(first.career.pad?.done).toBe(1);
    expect(first.career.day - start.day).toBeCloseTo(12 / 24 + 3 / 24);
    expect(first.career.log.at(-1)?.pad).toEqual({ well: 1, wells: 2 });
    const next = jobBoard(first.career);
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ templateId: 'fireweed-01', wellSeed: 'p-2', pad: { seed: 'p', wells: 2, well: 2 } });
    const second = finishWell(first.career, result({ wellId: 'fireweed-01~p-2' }));
    expect(second.walking).toBe(false);
    expect(second.padBonus).toBe(30000);
    expect(second.career.money).toBe(first.career.money + 21000 + 30000);
    expect(second.career.pad).toBeNull();
    expect(second.career.day - first.career.day).toBeCloseTo(12 / 24 + 1);
  });

  it('ends the pad on a lost well, and walking away costs reputation', () => {
    const start = takePad(senior(), { templateId: 'fireweed-01', wellSeed: 'p-1', contracts: ['daywork'], pad: { seed: 'p', wells: 3, well: 1 } });
    const lost = finishWell(start, result({}, { outcome: 'lost' }));
    expect(lost.career.pad).toBeNull();
    expect(lost.walking).toBe(false);
    const quit = quitPad(start);
    expect(quit.pad).toBeNull();
    expect(quit.reputation).toBe(start.reputation - 5);
    expect(quitPad(quit)).toBe(quit);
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

describe("the crew's stars", () => {
  it('play as 3 until Toolpush, who picks the crew', async () => {
    const { crewStarsFor } = await import('../../src/game/career');
    const c: Career = { ...newCareer('stars'), crew: { stars: 5, cleanWells: 0 } };
    expect(crewStarsFor({ ...c, rank: 'senior' })).toBe(3);
    expect(crewStarsFor({ ...c, rank: 'toolpush' })).toBe(5);
  });
});

describe('a Toolpush\'s crew', () => {
  const toolpush = (stars = 3, cleanWells = 0): Career => ({ ...newCareer('tp'), rank: 'toolpush', reputation: 75, crew: { stars, cleanWells } });

  it('gains a star after 5 clean wells together, up to 5', () => {
    let c = toolpush(3, 0);
    for (let i = 0; i < 4; i++) {
      const ch = finishWell(c, result());
      expect(ch.crewStar).toBe(0);
      c = ch.career;
    }
    expect(c.crew).toEqual({ stars: 3, cleanWells: 4 });
    const up = finishWell(c, result());
    expect(up.crewStar).toBe(1);
    expect(up.career.crew).toEqual({ stars: 4, cleanWells: 0 });
    expect(finishWell(toolpush(5, 4), result()).career.crew).toEqual({ stars: 5, cleanWells: 5 });
  });

  it('starts the count again on a recordable or a lost well, and loses a star at a lost-time incident', () => {
    expect(finishWell(toolpush(3, 4), result({ recordables: 1 })).career.crew).toEqual({ stars: 3, cleanWells: 0 });
    expect(finishWell(toolpush(3, 4), result({}, { outcome: 'lost' })).career.crew).toEqual({ stars: 3, cleanWells: 0 });
    const down = finishWell(toolpush(4, 2), result({ lostTime: 1 }));
    expect(down.crewStar).toBe(-1);
    expect(down.career.crew).toEqual({ stars: 3, cleanWells: 0 });
    expect(finishWell(toolpush(1, 2), result({ lostTime: 1 })).career.crew.stars).toBe(1);
  });

  it("doesn't learn before Toolpush: Sundog's crew stays as it is", () => {
    const senior: Career = { ...toolpush(3, 4), rank: 'senior' };
    const ch = finishWell(senior, result());
    expect(ch.crewStar).toBe(0);
    expect(ch.career.crew).toEqual({ stars: 3, cleanWells: 4 });
  });

  it('offers 3 crews for hire from Toolpush, the same after a reload, new after a well; hiring takes the move day', () => {
    expect(crewHires({ ...toolpush(), rank: 'senior' })).toEqual([]);
    const hires = crewHires(toolpush());
    expect(hires).toHaveLength(3);
    for (const h of hires) {
      expect(h.stars).toBeGreaterThanOrEqual(1);
      expect(h.stars).toBeLessThanOrEqual(5);
      expect(h.wageDollarsPerDay).toBe(h.stars >= 3 ? (h.stars - 3) * 1500 : (h.stars - 3) * 1000);
    }
    expect(crewHires(toolpush())).toEqual(hires);
    const hired = hireCrew(toolpush(3, 4), { stars: 5, wageDollarsPerDay: 3000 });
    expect(hired.crew).toEqual({ stars: 5, cleanWells: 0 });
    expect(hired.day).toBe(1);
  });
});

describe('the jackup moves and waits to jack up (docs/rules/GREYBANKS.md, section 4)', () => {
  it('charges half the day rate for each day of the wait, the same on a replay, and nothing on land', async () => {
    const { jackupMoveWait } = await import('../../src/game/career');
    const { generateWell, templateById } = await import('../../src/sim/templates');
    const { useSavedWell, forgetSavedWells, RIGS } = await import('../../src/sim/data');
    const winter = { ...generateWell(templateById('greybanks-01')!, 'move'), start: { month: 1, day: 5, minute: 360 } };
    useSavedWell(winter);
    const a = jackupMoveWait('jackup', winter.id);
    expect(a).toEqual(jackupMoveWait('jackup', winter.id));
    expect(a.dollars).toBe(Math.round((a.hours / 24) * RIGS.jackup.dayRate * 0.5));
    expect(jackupMoveWait('triple', winter.id)).toEqual({ hours: 0, dollars: 0 });
    expect(jackupMoveWait('single', 'practice')).toEqual({ hours: 0, dollars: 0 });
    forgetSavedWells();
  });
});
