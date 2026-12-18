// Turns the balance bot's runs into docs/BALANCE.md: per driver, per
// template, kick speed, careers, and the Esker targets (docs/rules/ESKER.md
// section 6) marked met or missed.

import { readFileSync } from 'node:fs';
import { KIT, KIT_DATA } from '../../src/sim/kit';
import { DRIVERS, type CareerStep, type Driver, type WellRun } from './bot';

interface Sizes {
  seeds: number;
  careers: number;
  careerWells: number;
}

const pct = (n: number, of: number): string => (of === 0 ? '–' : `${Math.round((100 * n) / of)}%`);
const fix = (n: number, d = 1): string => (Number.isFinite(n) ? n.toFixed(d) : '–');
const money = (n: number): string => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n) / 1000)}k`;
const mean = (xs: number[]): number => (xs.length === 0 ? NaN : xs.reduce((a, b) => a + b, 0) / xs.length);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

/** The q quantile (0 to 1) of a list, NaN if it's empty. */
function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] as number;
}

function table(head: string[], rows: (string | number)[][]): string {
  return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

/** The career well (1-based) at which a test first holds, or null. */
function firstWell(steps: CareerStep[], test: (s: CareerStep, i: number) => boolean): number | null {
  const i = steps.findIndex(test);
  return i < 0 ? null : (steps[i] as CareerStep).n;
}

/** Wells handed over since the last lost-time incident, after each step. */
function cleanStreak(steps: CareerStep[]): number[] {
  let streak = 0;
  let lti = 0;
  return steps.map((s) => {
    if (s.lostTime > lti) streak = 0;
    lti = s.lostTime;
    if (s.outcome === 'handedOver') streak += 1;
    return streak;
  });
}

const fmtWell = (n: number | null, total: number): string => (n === null ? `not by ${total}` : String(n));

export function report(runs: WellRun[], careers: Record<Driver, CareerStep[][]>, sizes: Sizes): string {
  const version = readFileSync('VERSION', 'utf8').trim();
  const by = (d: Driver): WellRun[] => runs.filter((r) => r.driver === d);
  const out: string[] = [];
  const template = (r: WellRun): string => r.wellId.split('~')[0] as string;
  const templates = [...new Set(runs.map(template))];

  out.push('# Balance bot report');
  out.push('');
  out.push(
    `Written by \`npm run balance\` for version ${version}: four drivers play every Esker Plains template on many seeds (${runs.length} wells), then ${sizes.careers} careers each of ${sizes.careerWells} wells. The drivers are in \`tests/balance/bot.ts\`; the targets come from docs/rules/ESKER.md section 6. Every run is seeded, so the same code always writes the same report.`,
  );
  out.push('');
  out.push('- **careful**: the plan\'s mud, a flow check on every drilling break, shuts in on the first gain or the KICK lamp, steams the lines at the first freeze warning, normal speed.');
  out.push('- **greedy**: fast mode everywhere, mud 0.2 ppg under the plan, heavy weight on bit, shuts in at 12 bbl, steams only once the lines freeze.');
  out.push('- **beginner**: never touches the mud fader, reacts 15 real seconds after a sign, shuts in at 8 bbl, a rough hand on the choke.');
  out.push('- **killer**: the careful driver on mud 0.4 ppg light, so it takes kicks and kills each one by the book (weight up and wait).');
  out.push('');

  // ------------------------------------------------------------ targets
  const careful = by('careful');
  const greedy = by('greedy');
  const beginner = by('beginner');
  const perWell = (rs: WellRun[], f: (r: WellRun) => number): number => sum(rs.map(f)) / Math.max(1, rs.length);
  const kickSecs = runs.flatMap((r) => r.tenBblSeconds);
  const inBand = kickSecs.filter((s) => s >= 30 && s <= 90).length;
  const carefulCareers = careers.careful;
  const beginnerCareers = careers.beginner;
  const drillerAt = carefulCareers.map((c) => firstWell(c, (s) => s.rank !== 'relief'));
  const seniorAt = (cs: CareerStep[][]): (number | null)[] =>
    cs.map((c) => {
      const streak = cleanStreak(c);
      return firstWell(c, (s, i) => (streak[i] as number) >= 8 && s.reputation >= 40);
    });
  const carefulSenior = seniorAt(carefulCareers);
  const beginnerSenior = seniorAt(beginnerCareers);
  // The first well after which money on hand covers the cheapest upgrade (or
  // one is already bought). The careful boss keeps a cushion, so it buys a
  // little later than the player could.
  const cheapest = Math.min(...KIT.map((id) => KIT_DATA[id].price));
  const firstBuy = carefulCareers.map((c) => firstWell(c, (s) => s.money >= cheapest || s.kit.length > 0));
  // Payback: an upgrade's price over the careful driver's median profit on a
  // well, across every template (the big kit is bought for the big wells).
  const medianProfit = quantile(careful.map((r) => r.settlement.profit), 0.5);
  const paybacks = KIT.map((id) => KIT_DATA[id].price / medianProfit);
  // Incidents a well over whole careers, where the kit differs: careful buys
  // safety kit new, greedy runs fast on second-hand kit.
  const careerRate = (cs: CareerStep[][]): number => {
    const ends = cs.map((c) => c.at(-1)).filter((s): s is CareerStep => !!s);
    return sum(ends.map((s) => s.nearMisses + s.recordables + s.lostTime)) / Math.max(1, sum(ends.map((s) => s.n)));
  };
  const greedyRatio = careerRate(careers.greedy) / Math.max(1e-9, careerRate(careers.careful));
  const wellRatio = perWell(greedy, (r) => r.nearMisses + r.recordables + r.lostTime) / Math.max(1e-9, perWell(careful, (r) => r.nearMisses + r.recordables + r.lostTime));
  const all = (xs: (number | null)[], ok: (n: number) => boolean): boolean => xs.length > 0 && xs.every((x) => x !== null && ok(x));

  const targets: [string, string, string, boolean][] = [
    ['Careful driver, recordables', 'under 1 in 5 wells', `${fix(perWell(careful, (r) => r.recordables), 3)} a well`, perWell(careful, (r) => r.recordables) < 0.2],
    ['Careful driver, lost-time incidents', 'under 1 in 20 wells', `${fix(perWell(careful, (r) => r.lostTime), 3)} a well`, perWell(careful, (r) => r.lostTime) < 0.05],
    ['Greedy driver incidents', "at least 3× careful's", `${fix(greedyRatio, 1)}× over careers (${fix(careerRate(careers.greedy), 2)} against ${fix(careerRate(careers.careful), 2)} a well, near misses included); ${fix(wellRatio, 1)}× on the same bare rig`, greedyRatio >= 3],
    ['Careful driver, every template', 'no blowout', `${careful.filter((r) => r.outcome === 'lost').length} lost of ${careful.length}`, careful.every((r) => r.outcome !== 'lost')],
    ['Beginner meets a warning sign', 'on every well', pct(beginner.filter((r) => r.sawSign).length, beginner.length), beginner.every((r) => r.sawSign)],
    ['Kicks, first sign to 10 bbl', '30 to 90 real seconds', `${pct(inBand, kickSecs.length)} of ${kickSecs.length} in the band, median ${fix(quantile(kickSecs, 0.5), 0)} s`, kickSecs.length > 0 && inBand / kickSecs.length >= 0.8],
    ['First upgrade affordable', 'after 2 to 3 wells', `careful can buy its first after well ${firstBuy.map((n) => n ?? '–').join(', ')}`, all(firstBuy, (n) => n >= 2 && n <= 3)],
    ['Upgrade payback', '2 to 4 wells each', `${KIT.map((id, i) => `${id} ${fix(paybacks[i] as number)}`).join(', ')} wells of median careful profit (${money(medianProfit)})`, paybacks.every((p) => p >= 2 && p <= 4)],
    ['Driller (rank 2)', 'after 3 wells, no LTI', `careful promoted at well ${drillerAt.map((n) => n ?? '–').join(', ')}`, all(drillerAt, (n) => n <= 4)],
    ["Senior driller's bar, careful", 'by well 8', `met at ${carefulSenior.map((n) => fmtWell(n, sizes.careerWells)).join(', ')}`, all(carefulSenior, (n) => n <= 8)],
    ["Senior driller's bar, beginner", 'by well 15', `met at ${beginnerSenior.map((n) => fmtWell(n, sizes.careerWells)).join(', ')}`, all(beginnerSenior, (n) => n <= 15)],
  ];
  out.push('## Targets');
  out.push('');
  out.push(table(['Target', 'Wanted', 'Bot', 'Met'], targets.map(([a, b, c, ok]) => [a, b, c, ok ? 'yes' : '**no**'])));
  out.push('');

  // ------------------------------------------------------------ drivers
  out.push('## Wells, by driver');
  out.push('');
  out.push(
    table(
      ['Driver', 'Wells', 'Handed over', 'Lost', 'Timed out', 'Hours / par', 'Kicks a well', 'Median kick', 'Biggest kick', 'Near misses a well', 'Recordables /100', 'LTI /100', 'Freeze warnings a well', 'Mean profit'],
      DRIVERS.map((d) => {
        const rs = by(d);
        const kicks = rs.flatMap((r) => r.kickBbl);
        return [
          d,
          rs.length,
          pct(rs.filter((r) => r.outcome === 'handedOver').length, rs.length),
          rs.filter((r) => r.outcome === 'lost').length,
          rs.filter((r) => r.outcome === 'timedOut').length,
          fix(mean(rs.map((r) => r.hours / r.parHours)), 2),
          fix(perWell(rs, (r) => r.kicks), 2),
          `${fix(quantile(kicks, 0.5))} bbl`,
          `${fix(Math.max(0, ...kicks))} bbl`,
          fix(perWell(rs, (r) => r.nearMisses), 2),
          fix(100 * perWell(rs, (r) => r.recordables)),
          fix(100 * perWell(rs, (r) => r.lostTime)),
          fix(perWell(rs, (r) => r.freezeWarnings), 2),
          money(mean(rs.map((r) => r.settlement.profit))),
        ];
      }),
    ),
  );
  out.push('');
  out.push('Real minutes to play a well (mean): ' + DRIVERS.map((d) => `${d} ${fix(mean(by(d).map((r) => r.realMinutes)), 0)}`).join(', ') + '.');
  out.push('');

  // ------------------------------------------------------------ kicks
  out.push('## Kick speed');
  out.push('');
  out.push('Real seconds from the first warning sign of a kick to 10 bbl in, for every kick left to reach 10 bbl (the careful and killer drivers mostly shut in first).');
  out.push('');
  out.push(
    table(
      ['Driver', 'Kicks timed', '10th pct', 'Median', '90th pct', 'In 30 to 90 s'],
      DRIVERS.map((d) => {
        const xs = by(d).flatMap((r) => r.tenBblSeconds);
        return [d, xs.length, fix(quantile(xs, 0.1), 0), fix(quantile(xs, 0.5), 0), fix(quantile(xs, 0.9), 0), pct(xs.filter((s) => s >= 30 && s <= 90).length, xs.length)];
      }),
    ),
  );
  out.push('');

  // ------------------------------------------------------------ templates
  out.push('## Wells, by template');
  out.push('');
  out.push('Handed over, hours over par and mean profit for each driver.');
  out.push('');
  out.push(
    table(
      ['Template', ...DRIVERS],
      templates.map((t) => [
        t,
        ...DRIVERS.map((d) => {
          const rs = by(d).filter((r) => template(r) === t);
          return `${pct(rs.filter((r) => r.outcome === 'handedOver').length, rs.length)}, ×${fix(mean(rs.map((r) => r.hours / r.parHours)), 2)}, ${money(mean(rs.map((r) => r.settlement.profit)))}`;
        }),
      ]),
    ),
  );
  out.push('');

  // ------------------------------------------------------------ careers
  out.push('## Careers');
  out.push('');
  out.push(
    `Each driver runs Sundog from a new career for ${sizes.careerWells} wells, ${sizes.careers} times: careful and killer take the board's first job on the safest contract and buy safety kit new, keeping $50k back; greedy takes the deepest job on the richest contract and buys second-hand; the beginner buys only the PVT.`,
  );
  out.push('');
  const marks = [1, 3, 5, 8, 10, 15].filter((n) => n <= sizes.careerWells);
  out.push(
    table(
      ['Driver', ...marks.map((n) => `Money, well ${n}`), 'Reputation at the end', 'Driller at well', 'Wells lost', 'LTI', 'Kit at the end'],
      DRIVERS.map((d) => {
        const cs = careers[d];
        const at = (n: number): string => money(mean(cs.map((c) => c[n - 1]?.money ?? NaN)));
        const last = cs.map((c) => c.at(-1)).filter((s): s is CareerStep => !!s);
        const promo = cs.map((c) => firstWell(c, (s) => s.rank !== 'relief'));
        return [
          d,
          ...marks.map(at),
          fix(mean(last.map((s) => s.reputation)), 0),
          promo.map((n) => n ?? '–').join(', '),
          sum(cs.map((c) => c.filter((s) => s.outcome === 'lost').length)),
          sum(last.map((s) => s.lostTime)),
          last[0]?.kit.join(', ') || 'none',
        ];
      }),
    ),
  );
  out.push('');
  out.push('### One careful career, well by well');
  out.push('');
  const one = carefulCareers[0] ?? [];
  out.push(
    table(
      ['Well', 'Job', 'Contract', 'Outcome', 'Profit', 'Money', 'Reputation', 'Rank', 'Kit'],
      one.map((s) => [s.n, s.templateId, s.contract, s.outcome, money(s.profit), money(s.money), s.reputation, s.rank, s.kit.join(', ') || '–']),
    ),
  );
  out.push('');
  return out.join('\n');
}
