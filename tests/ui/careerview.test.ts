// The career screen in words: a new career, a promotion, the bank line, and
// a job board whose cards all have words.

import { describe, expect, it } from 'vitest';
import { newCareer, type Career, type CareerChange } from '../../src/game/career';
import { careerView, type CareerView } from '../../src/ui/careerview';
import { formatter } from '../../src/ui/format';

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, out);
  return out;
}

function checkWords(view: CareerView): void {
  for (const text of strings({ ...view, offers: view.offers.map(({ offer: _offer, ...card }) => card) })) {
    expect(text).not.toMatch(/\{\w+\}|NaN|undefined|Infinity|^career\.|^contract\.|^report\./);
  }
}

describe('the career screen', () => {
  it('shows a new career: relief driller, the money, three wells on the board', () => {
    const v = careerView(newCareer('test'), formatter('oilfield'));
    checkWords(v);
    expect(v.title).toBe('Relief driller at Sundog Drilling');
    expect(v.promotion).toBe('To Driller: 0 of 3 wells handed over.');
    expect(v.money).toEqual({ label: 'Money on hand', value: '$15,000', level: 'ok' });
    expect(v.reputation).toBe('Reputation 20 of 100');
    expect(v.change).toBeNull();
    expect(v.offers).toHaveLength(3);
    for (const card of v.offers) {
      expect(card.facts).toMatch(/^TD [\d,]+ ft · Single rig$/);
      // A relief driller drills on daywork only.
      expect(card.contracts).toBe('Daywork');
    }
    // The wells still closed, grouped by what opens them.
    expect(v.locked.length).toBeGreaterThan(0);
    expect(v.locked.join(' ')).toMatch(/reputation 24/);
    expect(v.locked.join(' ')).toMatch(/the double/);
  });

  it('works in metric too', () => {
    const v = careerView(newCareer('test'), formatter('metric'));
    checkWords(v);
    for (const card of v.offers) expect(card.facts).toMatch(/^TD [\d,]+ m · /);
  });

  it('says what the last well did, and a promotion stands out', () => {
    const before = newCareer('test');
    const after: Career = {
      ...before,
      rank: 'driller',
      money: before.money + 45210,
      reputation: 27,
      wellsDrilled: 3,
      log: [{ wellId: 'w', contract: 'daywork', outcome: 'handedOver', profit: 45210, reputationChange: 7, recordables: 0, lostTime: 0, assisted: false, day: 3 }],
    };
    const change: CareerChange = { career: after, interest: 0, reputationChange: 7, promotedTo: 'driller', padBonus: 0, walking: false, crewStar: 0 };
    const v = careerView(after, formatter('oilfield'), change);
    checkWords(v);
    expect(v.change).toBe('Last well: +$45,210, reputation +7. You\u2019re promoted to Driller.');
    expect(v.promoted).toBe(true);
    expect(v.title).toBe('Driller at Sundog Drilling');
    // Next up is Senior driller, from Coldspring Foothills (milestone 8).
    expect(v.promotion).toBe('To Senior driller: 0 of 5 wells handed over, reputation 40.');
    // Toolpush came with milestone 10 (plan v2.1: reputation 70 too); Rig manager isn't played yet.
    expect(careerView({ ...after, rank: 'senior' }, formatter('oilfield')).promotion).toBe(
      'To Toolpush: 0 of 7 wells handed over, reputation 70, 1 kick killed cleanly.',
    );
    expect(careerView({ ...after, rank: 'toolpush' }, formatter('oilfield')).promotion).toBe(
      'Rig manager opens with Grey Banks and Frostbank, later in the game.',
    );
    // A driller may also drill on footage where the well offers it.
    expect(v.offers.some((card) => card.contracts === 'Daywork or footage')).toBe(true);
  });

  it('shows the bank line in amber, and red past the line', () => {
    const owed = careerView({ ...newCareer('test'), money: -120000 }, formatter('oilfield'));
    expect(owed.money).toEqual({ label: 'Owed on the bank line', value: '$120,000', level: 'warn' });
    const past = careerView({ ...newCareer('test'), money: -600000 }, formatter('oilfield'));
    expect(past.money.level).toBe('danger');
    checkWords(past);
  });

  it('lists the rig shop: new and second-hand prices, and what is on the rig', () => {
    const v = careerView({ ...newCareer('test'), money: 50000 }, formatter('oilfield'));
    const pvt = v.shop.items.find((item) => item.id === 'pvt');
    expect(pvt).toMatchObject({
      name: expect.any(String),
      kind: 'Travels with you',
      owned: null,
      buyNew: { label: 'New $40,000', price: 40000, affordable: true },
      buySecondHand: { label: 'Second-hand $24,000', price: 24000, affordable: true },
    });
    // With $100,000 on hand the extra pump ($110k) is only affordable second-hand.
    const short = careerView({ ...newCareer('test'), money: 100000 }, formatter('oilfield'));
    const pump = short.shop.items.find((item) => item.id === 'extraPump');
    expect(pump?.kind).toBe('Stays with the rig');
    expect(pump?.buyNew?.affordable).toBe(false);
    expect(pump?.buySecondHand?.affordable).toBe(true);

    // Second-hand on the rig: it can still be swapped for new, not bought again.
    const used = careerView({ ...newCareer('test'), upgrades: [{ id: 'pvt', secondHand: true }] }, formatter('oilfield'));
    const usedPvt = used.shop.items.find((item) => item.id === 'pvt');
    expect(usedPvt?.owned).toBe('On the rig, second-hand');
    expect(usedPvt?.buyNew).not.toBeNull();
    expect(usedPvt?.buySecondHand).toBeNull();
    // New on the rig: nothing left to buy.
    const owned = careerView({ ...newCareer('test'), upgrades: [{ id: 'pvt', secondHand: false }] }, formatter('oilfield'));
    const ownedPvt = owned.shop.items.find((item) => item.id === 'pvt');
    expect(ownedPvt?.owned).toBe('On the rig');
    expect(ownedPvt?.buyNew).toBeNull();
    expect(ownedPvt?.buySecondHand).toBeNull();
    checkWords(used);
  });

  it('offers the double from Driller, less the single as a trade-in', () => {
    const relief = careerView(newCareer('test'), formatter('oilfield'));
    expect(relief.shop.rigs.map((r) => r.rig)).toEqual(['double', 'triple', 'heavy', 'jackup']);
    const [double, triple, heavy, jackup] = relief.shop.rigs;
    expect(double?.rig).toBe('double');
    expect(double?.facts).toBe('$600,000, less $150,000 for the single: $450,000 to pay.');
    // A relief driller can't own the double yet, and the screen says when.
    expect(double?.buy).toBeNull();
    expect(double?.note).toBe('Opens at Driller.');
    // The triple opens at Senior driller and brings its own autodriller.
    expect(triple?.note).toBe('Opens at Senior driller. Comes with its own autodriller, new.');
    // The heavy desert rig is the Toolpush's (docs/rules/OSSARA.md, section 2).
    expect(heavy?.note).toBe('Opens at Toolpush. Comes with its own autodriller, new.');
    // The jackup (Grey Banks) opens at Toolpush, fitted out.
    expect(jackup?.note).toMatch(/^Opens at Toolpush\./);

    const driller = careerView({ ...newCareer('test'), rank: 'driller', money: 500000 }, formatter('oilfield'));
    expect(driller.shop.rigs[0]?.buy).toEqual({ label: 'Move to the double', price: 450000, affordable: true });
    expect(driller.shop.rigs[0]?.note).toMatch(/travels comes along/);
    checkWords(driller);

    // In metric the prices stay dollars.
    const metric = careerView(newCareer('test'), formatter('metric'));
    expect(metric.shop.rigs[0]?.facts).toBe(double?.facts);
  });
});

describe('pads on the career screen', () => {
  it('explains a pad offer, then shows where the pad stands with the walk-away button', async () => {
    const { RIGS } = await import('../../src/sim/data');
    const { finishWell, jobBoard, takePad } = await import('../../src/game/career');
    const f = formatter('oilfield');
    const c: Career = { ...newCareer('padview'), rank: 'senior', reputation: 60, rig: 'triple', rigSpent: RIGS.triple.price, money: 500000 };
    const offer = { templateId: 'fireweed-01', wellSeed: 'p-1', contracts: ['daywork' as const], pad: { seed: 'p', wells: 3, well: 1 } };
    const onPad = takePad(c, offer);
    expect(careerView(c, f).pad).toBeNull();
    const first = finishWell(onPad, {
      wellId: 'fireweed-01~p-1',
      settlement: { contract: 'daywork', outcome: 'handedOver', parHours: 50, hours: 50, fee: 0, bonus: 0, costs: { rig: 0, repairs: 0, bits: 0, mud: 0, casing: 0, other: 0 }, consumablesPaidBy: 'operator', profit: 100000, reputation: { change: 2, reasons: [] } },
      kicksKilledCleanly: 0,
      nearMisses: 0,
      recordables: 0,
      lostTime: 0,
      assisted: false,
    });
    const v = careerView(first.career, f, first);
    checkWords(v);
    expect(v.pad?.line).toBe('On a pad: 1 of 3 wells drilled. The next one is the only well on the board.');
    expect(v.pad?.quit).toBe('Walk away from the pad (reputation \u22125)');
    expect(v.change).toContain('The rig walks to the next well on the pad: 3 hours.');
    expect(v.offers).toHaveLength(1);
    expect(v.offers[0]?.pad).toBe('Pad well 2 of 3');
    expect(jobBoard(first.career)[0]?.wellSeed).toBe('p-2');
    const fresh = careerView({ ...c, log: [] }, f);
    for (const card of fresh.offers) if (card.offer.pad) expect(card.pad).toContain('The rig walks 3 hours between them');
  });
});

describe('the Crew card', () => {
  it("shows from Toolpush: the crew, the next star, and three crews for hire with their wages", () => {
    const f = formatter('oilfield');
    expect(careerView({ ...newCareer('crew'), rank: 'senior' }, f).crew).toBeNull();
    const v = careerView({ ...newCareer('crew'), rank: 'toolpush', reputation: 75, crew: { stars: 4, cleanWells: 2 } }, f);
    checkWords(v);
    expect(v.crew?.line).toBe(
      'Your crew: 4 of 5 stars. A tidy crew off a big contractor\u2019s rig, quick on connections. 2 of 5 clean wells together toward the next star.',
    );
    expect(v.crew?.hires).toHaveLength(3);
    for (const h of v.crew!.hires) expect(h.facts).toMatch(/^Wages: (the same as now|\$[\d,]+ a day (more|less) than a 3-star crew)\.$/);
  });
});
