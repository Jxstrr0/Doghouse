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
    const change: CareerChange = { career: after, interest: 0, reputationChange: 7, promotedTo: 'driller' };
    const v = careerView(after, formatter('oilfield'), change);
    checkWords(v);
    expect(v.change).toBe('Last well: +$45,210, reputation +7. You\u2019re promoted to Driller.');
    expect(v.promoted).toBe(true);
    expect(v.title).toBe('Driller at Sundog Drilling');
    // Next up is Senior driller, from Coldspring Foothills (milestone 8).
    expect(v.promotion).toBe('To Senior driller: 0 of 5 wells handed over, reputation 40.');
    // Toolpush isn't played yet.
    expect(careerView({ ...after, rank: 'senior' }, formatter('oilfield')).promotion).toBe(
      'Toolpush opens with Fireweed Basin and Ossara Dunes, later in the game.',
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
    expect(relief.shop.rigs.map((r) => r.rig)).toEqual(['double', 'triple']);
    const [double, triple] = relief.shop.rigs;
    expect(double?.rig).toBe('double');
    expect(double?.facts).toBe('$600,000, less $150,000 for the single: $450,000 to pay.');
    // A relief driller can't own the double yet, and the screen says when.
    expect(double?.buy).toBeNull();
    expect(double?.note).toBe('Opens at Driller.');
    // The triple opens at Senior driller and brings its own autodriller.
    expect(triple?.note).toBe('Opens at Senior driller. Comes with its own autodriller, new.');

    const driller = careerView({ ...newCareer('test'), rank: 'driller', money: 500000 }, formatter('oilfield'));
    expect(driller.shop.rigs[0]?.buy).toEqual({ label: 'Move to the double', price: 450000, affordable: true });
    expect(driller.shop.rigs[0]?.note).toMatch(/travels comes along/);
    checkWords(driller);

    // In metric the prices stay dollars.
    const metric = careerView(newCareer('test'), formatter('metric'));
    expect(metric.shop.rigs[0]?.facts).toBe(double?.facts);
  });
});
