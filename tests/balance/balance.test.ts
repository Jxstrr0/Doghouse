// The balance bot (plan v2.1, Tests and tools). In the PR check this is a
// short smoke run: the careful driver hands over every Esker template on
// one seed with no blowout. The full report (four drivers, many seeds,
// careers) runs with `npm run balance`, which sets BALANCE=full and writes
// docs/BALANCE.md.

import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { TEMPLATES, generateWell } from '../../src/sim/templates';
import { forgetSavedWells } from '../../src/sim/data';
import { DRIVERS, playCareer, playWell, type CareerStep, type Driver, type WellRun } from './bot';
import { report } from './report';

const FULL = process.env.BALANCE === 'full';
const SEEDS = Number(process.env.BALANCE_SEEDS ?? 25);
const CAREERS = Number(process.env.BALANCE_CAREERS ?? 6);
const CAREER_WELLS = Number(process.env.BALANCE_CAREER_WELLS ?? 15);
const templates = TEMPLATES.esker ?? [];

describe.skipIf(FULL)('balance bot smoke run', () => {
  it('the careful driver hands over every Esker template with no blowout', () => {
    for (const t of templates) {
      const run = playWell(generateWell(t, 'smoke'), 'smoke', 'careful');
      expect(run.outcome, t.id).toBe('handedOver');
    }
    forgetSavedWells();
  }, 120_000);

  it('plays the same well the same way twice', () => {
    const t = templates[0]!;
    const a = playWell(generateWell(t, 'twice'), 'twice', 'greedy');
    const b = playWell(generateWell(t, 'twice'), 'twice', 'greedy');
    expect(a.hours).toBe(b.hours);
    expect(a.settlement.profit).toBe(b.settlement.profit);
    forgetSavedWells();
  }, 60_000);
});

describe.runIf(FULL)('balance bot full run', () => {
  it('writes docs/BALANCE.md', () => {
    const runs: WellRun[] = [];
    for (const driver of DRIVERS) {
      for (const t of templates) {
        // The careful driver plays twice the seeds: its target is no blowout over 50.
        const seeds = driver === 'careful' ? 2 * SEEDS : SEEDS;
        for (let i = 0; i < seeds; i++) {
          const seed = `bal-${i}`;
          const run = playWell(generateWell(t, seed), seed, driver);
          // Keep the numbers only: a finished tour is big.
          runs.push({ ...run, tour: undefined as never });
        }
      }
      forgetSavedWells();
    }
    const careers: Record<Driver, CareerStep[][]> = { careful: [], greedy: [], beginner: [], killer: [] };
    for (const driver of DRIVERS) {
      for (let i = 0; i < CAREERS; i++) careers[driver].push(playCareer(driver, `career-${i}`, CAREER_WELLS));
      forgetSavedWells();
    }
    writeFileSync('docs/BALANCE.md', report(runs, careers, { seeds: SEEDS, careers: CAREERS, careerWells: CAREER_WELLS }));
  }, 4 * 3600_000);
});
