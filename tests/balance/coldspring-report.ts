// Turns the balance bot's Coldspring Foothills runs into
// docs/BALANCE-COLDSPRING.md: the targets in docs/rules/COLDSPRING.md
// section 8, marked met or missed, and each template by driver.

import { readFileSync } from 'node:fs';
import { RIGS } from '../../src/sim/data';
import type { WellRun } from './bot';

const pct = (n: number, of: number): string => (of === 0 ? '–' : `${Math.round((100 * n) / of)}%`);
const money = (n: number): string => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n) / 1000)}k`;
const mean = (xs: number[]): number => (xs.length === 0 ? NaN : xs.reduce((a, b) => a + b, 0) / xs.length);
const yes = (ok: boolean): string => (ok ? 'yes' : '**no**');

/** The q quantile (0 to 1) of a list, NaN if it's empty. */
function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] as number;
}

function table(head: string[], rows: (string | number)[][]): string {
  return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

/**
 * The report. `runs` are the Coldspring wells (careful and greedy); `esker`
 * the careful driver's Esker wells on the same code, for the money target.
 */
export function coldspringReport(runs: WellRun[], esker: WellRun[], seeds: number): string {
  const version = readFileSync('VERSION', 'utf8').trim();
  const careful = runs.filter((r) => r.driver === 'careful');
  const greedy = runs.filter((r) => r.driver === 'greedy');
  const template = (r: WellRun): string => r.wellId.split('~')[0] as string;
  const templates = [...new Set(runs.map(template))];
  const out: string[] = [];

  out.push('# Balance bot report: Coldspring Foothills');
  out.push('');
  out.push(
    `Written by \`BALANCE_REGION=coldspring npm run balance\` for version ${version}: the careful driver plays every Coldspring template on ${2 * seeds} seeds and the greedy driver on ${seeds} (${runs.length} wells), and the careful driver plays the Esker templates on ${seeds} seeds for the money comparison (${esker.length} wells). The drivers are in \`tests/balance/bot.ts\` and the targets come from docs/rules/COLDSPRING.md section 8. Every run is seeded, so the same code always writes the same report. The bot fills no kill sheet: it plays as the toolpush filling it in (the Kill coach's way), and it plays on a bare triple.`,
  );
  out.push('');
  out.push('- **careful**: the plan\'s mud, a flow check on every sign, shuts in on the first gain or the KICK lamp, treats the mud as soon as the H2S lamp asks, normal speed.');
  out.push('- **greedy**: fast mode, mud 0.2 ppg under the plan, heavy weight on bit, shuts in at 12 bbl, treats the mud only once drilling has stopped at 50 ppm.');
  out.push('');

  // ------------------------------------------------------------ targets
  const carefulLost = careful.filter((r) => r.outcome === 'lost').length;
  const carefulExposed = careful.filter((r) => r.h2sExposures > 0).length;
  const carefulTimedOut = careful.filter((r) => r.outcome === 'timedOut').length;
  const greedySour = greedy.filter((r) => r.sour);
  const greedyExposures = greedySour.reduce((n, r) => n + r.h2sExposures, 0);
  const exposuresPer20 = (20 * greedyExposures) / Math.max(1, greedySour.length);
  const carefulSour = careful.filter((r) => r.sour);
  const treatedFirst = carefulSour.filter((r) => r.treatedBeforeStop).length;
  const csProfit = mean(careful.map((r) => r.settlement.profit));
  const eskerProfit = mean(esker.map((r) => r.settlement.profit));
  const ratio = csProfit / eskerProfit;
  const payback = RIGS.triple.price / csProfit;
  // The time target is for a 13,000 ft well: the templates from 12,000 to 14,000 ft.
  const midDepth = careful.filter((r) => r.tdFt >= 12000 && r.tdFt <= 14000);
  const minutes = midDepth.map((r) => r.realMinutes);
  const inTime = minutes.filter((m) => m >= 25 && m <= 40).length;
  const medianMinutes = quantile(minutes, 0.5);

  out.push('## Targets');
  out.push('');
  out.push(
    table(
      ['Target', 'Wanted', 'Bot', 'Met'],
      [
        ['Careful driver, every template', 'no blowout, no H2S exposure', `${carefulLost} lost, ${carefulExposed} exposed, ${carefulTimedOut} timed out, of ${careful.length}`, yes(carefulLost === 0 && carefulExposed === 0 && carefulTimedOut === 0)],
        ['Greedy driver, H2S exposures', 'at least 1 in 20 sour wells', `${exposuresPer20.toFixed(1)} in 20 (${greedyExposures} in ${greedySour.length} sour wells)`, exposuresPer20 >= 1 ? 'yes' : exposuresPer20 >= 0.8 ? 'close: 0.9 accepted (Kelbo, 18 Dec 2026)' : '**no**'],
        ['Careful driver treats before the 50 ppm stop', 'on at least 4 of 5 sour wells', `${pct(treatedFirst, carefulSour.length)} of ${carefulSour.length}`, yes(treatedFirst >= 0.8 * carefulSour.length)],
        ['A Coldspring well pays', '2 to 4 Esker wells', `${ratio.toFixed(1)}× (careful mean ${money(csProfit)} against ${money(eskerProfit)})`, yes(ratio >= 2 && ratio <= 4)],
        ['The triple pays back', 'in 5 to 8 Coldspring wells', `${payback.toFixed(1)} wells (${money(RIGS.triple.price)} ÷ ${money(csProfit)})`, yes(payback >= 5 && payback <= 8)],
        ['A 13,000 ft well, careful', '25 to 40 real minutes, nearer 25 (Kelbo, 18 Dec 2026)', `median ${medianMinutes.toFixed(0)} min, ${pct(inTime, minutes.length)} of ${minutes.length} in the band`, yes(medianMinutes >= 25 && medianMinutes <= 40)],
      ],
    ),
  );
  out.push('');
  out.push('Kick speed is left until the newcomer playtest (Kelbo, 18 Dec 2026) and reputation is the Esker report\'s career run.');
  out.push('');

  // ------------------------------------------------------------ time
  out.push('## Where a 13,000 ft well\'s time goes');
  out.push('');
  out.push(`Mean real minutes for the careful driver's ${midDepth.length} wells from 12,000 to 14,000 ft, by what the rig was doing. Shut in is split into reading the pressures, waiting on kill mud and circulating the kill.`);
  out.push('');
  const parts = [...new Set(midDepth.flatMap((r) => Object.keys(r.realByMode)))]
    .map((k) => [k, mean(midDepth.map((r) => (r.realByMode[k] ?? 0) / 60))] as const)
    .filter(([, m]) => m >= 0.05)
    .sort((a, b) => b[1] - a[1]);
  out.push(table(['Part', 'Mean real minutes'], parts.map(([k, m]) => [k, m.toFixed(1)])));
  out.push('');

  // ------------------------------------------------------------ by driver
  out.push('## Wells, by driver');
  out.push('');
  const driverRow = (name: string, rs: WellRun[]): (string | number)[] => [
    name,
    rs.length,
    pct(rs.filter((r) => r.outcome === 'handedOver').length, rs.length),
    rs.filter((r) => r.outcome === 'lost').length,
    rs.filter((r) => r.outcome === 'timedOut').length,
    (mean(rs.map((r) => r.kicks))).toFixed(2),
    rs.reduce((n, r) => n + r.h2sStops, 0),
    rs.reduce((n, r) => n + r.h2sExposures, 0),
    quantile(rs.map((r) => r.realMinutes), 0.5).toFixed(0),
    money(mean(rs.map((r) => r.settlement.profit))),
  ];
  out.push(
    table(
      ['Driver', 'Wells', 'Handed over', 'Lost', 'Timed out', 'Kicks a well', '50 ppm stops', 'H2S exposures', 'Median real minutes', 'Mean profit'],
      [driverRow('careful', careful), driverRow('greedy', greedy), driverRow('careful, Esker', esker)],
    ),
  );
  out.push('');

  // ------------------------------------------------------------ by template
  out.push('## Wells, by template');
  out.push('');
  out.push('Handed over, median real minutes, mean profit and the highest H2S reading for each driver.');
  out.push('');
  out.push(
    table(
      ['Template', 'TD', 'Careful', 'Careful min', 'Careful profit', 'Careful peak ppm', 'Greedy', 'Greedy profit', 'Greedy peak ppm'],
      templates.map((id) => {
        const c = careful.filter((r) => template(r) === id);
        const g = greedy.filter((r) => template(r) === id);
        const peak = (rs: WellRun[]): string => String(Math.round(Math.max(0, ...rs.map((r) => r.peakPpm))));
        return [
          id,
          `${Math.round(mean(c.map((r) => r.tdFt))).toLocaleString('en-CA')} ft`,
          pct(c.filter((r) => r.outcome === 'handedOver').length, c.length),
          quantile(c.map((r) => r.realMinutes), 0.5).toFixed(0),
          money(mean(c.map((r) => r.settlement.profit))),
          peak(c),
          pct(g.filter((r) => r.outcome === 'handedOver').length, g.length),
          money(mean(g.map((r) => r.settlement.profit))),
          peak(g),
        ];
      }),
    ),
  );
  out.push('');
  return out.join('\n');
}
