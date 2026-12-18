// The balance bot (plan v2.1, Tests and tools). In the PR check this is a
// short smoke run: the careful driver hands over every Esker and Coldspring
// template on one seed with no blowout. The full report (four drivers, many
// seeds, careers) runs with `npm run balance`, which sets BALANCE=full and
// writes docs/BALANCE.md; with BALANCE_REGION=coldspring it writes the
// Coldspring Foothills report, docs/BALANCE-COLDSPRING.md, instead.

import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { TEMPLATES, generateWell } from '../../src/sim/templates';
import { forgetSavedWells } from '../../src/sim/data';
import { DRIVERS, playCareer, playWell, type CareerStep, type Driver, type WellRun } from './bot';
import { report } from './report';
import { coldspringReport } from './coldspring-report';

const FULL = process.env.BALANCE === 'full';
const SEEDS = Number(process.env.BALANCE_SEEDS ?? 25);
const CAREERS = Number(process.env.BALANCE_CAREERS ?? 6);
const CAREER_WELLS = Number(process.env.BALANCE_CAREER_WELLS ?? 15);
const REGION = process.env.BALANCE_REGION ?? 'esker';
const templates = TEMPLATES.esker ?? [];
const coldspring = TEMPLATES.coldspring ?? [];

describe.skipIf(FULL)('balance bot smoke run', () => {
  it('the careful driver hands over every Esker template with no blowout', () => {
    for (const t of templates) {
      const run = playWell(generateWell(t, 'smoke'), 'smoke', 'careful');
      expect(run.outcome, t.id).toBe('handedOver');
    }
    forgetSavedWells();
  }, 120_000);

  it('the careful driver hands over every Coldspring template with no blowout and no H2S exposure', () => {
    for (const t of coldspring) {
      const run = playWell(generateWell(t, 'smoke'), 'smoke', 'careful');
      expect(run.outcome, t.id).toBe('handedOver');
      expect(run.h2sExposures, t.id).toBe(0);
    }
    forgetSavedWells();
  }, 300_000);

  it('plays the same well the same way twice', () => {
    const t = templates[0]!;
    const a = playWell(generateWell(t, 'twice'), 'twice', 'greedy');
    const b = playWell(generateWell(t, 'twice'), 'twice', 'greedy');
    expect(a.hours).toBe(b.hours);
    expect(a.settlement.profit).toBe(b.settlement.profit);
    forgetSavedWells();
  }, 60_000);
});

describe.runIf(FULL && REGION === 'esker')('balance bot full run', () => {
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

describe.runIf(FULL && REGION === 'coldspring')('balance bot Coldspring run', () => {
  it('writes docs/BALANCE-COLDSPRING.md', () => {
    const play = (list: typeof templates, driver: Driver, seeds: number): WellRun[] => {
      const out: WellRun[] = [];
      for (const t of list) {
        for (let i = 0; i < seeds; i++) {
          const seed = `bal-${i}`;
          const run = playWell(generateWell(t, seed), seed, driver);
          out.push({ ...run, tour: undefined as never });
        }
        forgetSavedWells();
      }
      return out;
    };
    // The careful driver plays twice the seeds, as in the Esker run.
    const runs = [...play(coldspring, 'careful', 2 * SEEDS), ...play(coldspring, 'greedy', SEEDS)];
    const esker = play(templates, 'careful', SEEDS);
    writeFileSync('docs/BALANCE-COLDSPRING.md', coldspringReport(runs, esker, SEEDS));
  }, 4 * 3600_000);
});
