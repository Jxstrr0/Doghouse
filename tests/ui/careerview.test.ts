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
    expect(v.money).toEqual({ label: 'Money on hand', value: '$250,000', level: 'ok' });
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
    // Senior driller isn't played yet.
    expect(v.promotion).toBe('Senior driller opens with Coldspring Foothills, later in the game.');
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
});
