// The career's shared names and a new career's starting point.

import { describe, expect, it } from 'vitest';
import { newCareer, RANKS, UPGRADES } from '../../src/game/career';
import { anyAssist, ASSISTS, NO_ASSISTS } from '../../src/sim/assists';
import { CREW_TASKS, INCIDENT_CAUSES, INCIDENT_KINDS, INCIDENT_WHATS } from '../../src/sim/incidents';
import { hasString } from '../../src/data/strings';

describe('a new career', () => {
  it('starts with $250k, reputation 20, a relief driller on the single (plan v2)', () => {
    const c = newCareer();
    expect(c).toMatchObject({ money: 250000, reputation: 20, rank: 'relief', rig: 'single', wellsDrilled: 0 });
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
