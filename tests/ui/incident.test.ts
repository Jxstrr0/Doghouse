// The incident report card in words: every task, kind and cause has its
// lines, a near miss has no card, and the card names what to do differently.

import { describe, expect, it } from 'vitest';
import { CREW_TASKS, INCIDENT_CAUSES, INCIDENT_WHATS, type Incident } from '../../src/sim/incidents';
import { incidentView } from '../../src/ui/incident';

const incident = (over: Partial<Incident>): Incident => ({
  kind: 'recordable',
  task: 'connection',
  cause: 'none',
  what: 'pinchedHand',
  atSeconds: 3600,
  tourHour: 1,
  depthFt: 1500,
  ...over,
});

describe('the incident report card', () => {
  it('has words for every task, kind and cause', () => {
    for (const task of CREW_TASKS) {
      for (const cause of INCIDENT_CAUSES) {
        for (const what of INCIDENT_WHATS) {
          for (const kind of ['recordable', 'lostTime'] as const) {
            const v = incidentView(incident({ kind, cause, task, what }));
            expect(v).not.toBeNull();
            for (const text of Object.values(v!)) expect(text).not.toMatch(/\{\w+\}|NaN|undefined|^safety\.|^incident\./);
          }
        }
      }
    }
  });

  it('shows no card for a near miss (the radio covers it)', () => {
    expect(incidentView(incident({ kind: 'nearMiss' }))).toBeNull();
  });

  it('sends a recordable back to work, and stops work after a lost-time incident', () => {
    const rec = incidentView(incident({ cause: 'fastMode' }))!;
    expect(rec.what).toBe('A pinched hand in the tongs during a connection. First aid on the rig; they\u2019re off the floor until the next crew change.');
    expect(rec.title).toBe('Recordable incident');
    expect(rec.level).toBe('warn');
    expect(rec.when).toBe('1.0 h into the tour');
    expect(rec.why).toMatch(/fast mode/);
    expect(rec.prevent).toMatch(/fast mode/);
    expect(rec.cost).toMatch(/^Reputation -3 on this well\./);
    expect(rec.action).toBe('Back to work');
    const lti = incidentView(incident({ kind: 'lostTime', cause: 'ignoredFreezeUp', task: 'tripStand', what: 'struckByPipe' }))!;
    expect(lti.level).toBe('danger');
    expect(lti.prevent).toMatch(/heated floor/);
    expect(lti.cost).toMatch(/promotion starts again/);
    expect(lti.cost).toMatch(/^Reputation -15 on this well\. Work stops until the next crew change/);
    expect(lti.action).toBe('Carry on');
  });
});
