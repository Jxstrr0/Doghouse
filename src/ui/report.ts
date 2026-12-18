// The end-of-well report card (plan v2.1, milestone 5).
//
// Two halves: reportView() turns the report from src/game/report.ts into the
// words and numbers the card shows, in the player's units (pure, so it can be
// tested without a page), and createReport() builds the card itself. The
// share card (src/ui/shareCard.ts) draws from the same view.

import { t, tDynamic } from '../data/strings';
import economy from '../data/tuning/economy.json';
import type { Settlement } from '../game/economy';
import type { IncidentKind } from '../sim/incidents';
import type { KickGrade, KickRecord } from '../sim/kill';
import { shareFileName, type WellReport } from '../game/report';
import { wellName } from '../game/wellname';
import { getWell } from '../sim/tour';
import { el, setData, setText, svg } from './dom';
import { num, type Formatter } from './format';

/** White normal, amber warning, red danger: the one accent per meaning. */
export type ReportLevel = 'ok' | 'warn' | 'danger';

export interface ReportView {
  /** For the share card's file name. */
  wellId: string;
  /** Well · region · rig. */
  kicker: string;
  title: string;
  /** The title's accent: clean and handed-over wells are normal, a write-up amber, a lost well red. */
  level: ReportLevel;
  /** The small "Assisted" mark, or null for a well drilled with no assist. */
  assisted: string | null;
  /** A horizontal well's in-zone share for the share card's chip (amber under the operator's bar), or null. */
  inZone: { chip: string; level: ReportLevel } | null;
  /** How the well was lost, or null. */
  note: string | null;
  /** The big number: the profit (or loss) on the well. */
  hero: { label: string; value: string; level: ReportLevel };
  /** Hours on the well, and against par when there is one. */
  heroNote: string;
  rows: [string, string][];
  /**
   * The drilling curve, you against par: points scaled 0 to 1 (x is time
   * across, y is depth down from where the tour started to TD), with labels.
   * Null when the tour has no log yet (a save from before the log).
   */
  curve: {
    title: string;
    you: [number, number][];
    par: [number, number][];
    youLabel: string;
    parLabel: string;
    topLabel: string;
    bottomLabel: string;
    hoursLabel: string;
  } | null;
  /** Four short numbers for the share card's tiles: depth, rig time, kicks, biggest gain. */
  tiles: [string, string][];
  /** The money settled under the contract: what Sundog was paid, what it paid, the profit. */
  money: { title: string; rows: [string, string][]; total: [string, string] };
  /** Reputation gained or lost, with the reasons. */
  reputation: { title: string; reasons: string[] };
  /**
   * The crew's safety this tour: a summary line, a line for each recordable
   * or lost-time incident, and a short chip for the share card. Amber for a
   * recordable, red for a lost-time incident.
   */
  safety: { title: string; summary: string; lines: string[]; chip: string; level: ReportLevel };
  kicks: { text: string; grade: string; level: ReportLevel }[];
}

/** One kick in words: size, method, casing against MAASP and how it ended (the grade is its own chip). */
export function kickLine(kick: KickRecord, n: number, f: Formatter): string {
  const ending =
    kick.deadAt !== null
      ? t('done.kick.dead', { hours: num((kick.deadAt - kick.shutInAt) / 3600, 1) })
      : kick.openedLive
        ? t('done.kick.openedLive')
        : t('done.kick.notKilled');
  const method =
    kick.method === null
      ? t('kill.method.none')
      : t(kick.method === 'waitWeight' ? 'kill.method.waitWeight' : 'kill.method.drillers');
  return t('report.kick', {
    n: num(n),
    size: f.full(f.volume, kick.sizeBbl),
    method,
    casing: f.full(f.pressure, kick.maxCasingPsi),
    maasp: f.full(f.pressure, kick.maaspPsi),
    ending,
  });
}

const GRADE_LEVEL: Record<KickGrade, ReportLevel> = { good: 'ok', fair: 'warn', writeUp: 'danger' };

/** The report in words, in the player's units. */
export function reportView(report: WellReport, f: Formatter): ReportView {
  const lost = report.verdict === 'lost';
  const s = report.settlement;
  return {
    wellId: report.wellId,
    kicker: t('report.kicker', {
      well: wellName(getWell(report.wellId)),
      region: tDynamic(`region.${report.region}`),
      rig: tDynamic(`report.rig.${report.rig}`),
    }),
    title: tDynamic(`report.title.${report.verdict}`),
    level: lost ? 'danger' : report.verdict === 'writeUp' ? 'warn' : 'ok',
    assisted: report.assisted ? t('report.assisted') : null,
    inZone:
      report.inZonePct === null || report.inZonePct === undefined
        ? null
        : { chip: t('report.inZoneChip', { pct: num(report.inZonePct) }), level: report.inZonePct < economy.reputation.outOfZoneUnderPct ? 'warn' : 'ok' },
    note: report.lostReason ? tDynamic(`done.lost.${report.lostReason}`) : null,
    hero: hero(report, f),
    heroNote: heroNote(report),
    rows: rows(report, f),
    curve: curveView(report, f),
    tiles: [
      [t('report.depth'), f.full(f.depth, report.depthFt)],
      [t('done.time'), t('done.hours', { hours: num(report.hours, 1) })],
      [t('report.kicksShutIn'), num(report.kicks.length)],
      [t('done.maxGain'), f.full(f.volume, report.maxGainBbl)],
    ],
    money: moneyView(s, f),
    reputation: {
      title: t('report.reputation', { change: signedNum(s.reputation.change) }),
      reasons: repReasons(s),
    },
    safety: safetyView(report),
    kicks: report.kicks.map((k) => ({
      text: kickLine(k.kick, k.n, f),
      grade: tDynamic(`kill.grade.${k.grade}`),
      level: GRADE_LEVEL[k.grade],
    })),
  };
}

/** The safety section: counts by kind, worst first, and the injuries in a line each. */
export function safetyView(report: WellReport): ReportView['safety'] {
  const count = (kind: IncidentKind): number => report.incidents.filter((i) => i.kind === kind).length;
  const parts = (['lostTime', 'recordable', 'nearMiss'] as const)
    .filter((kind) => count(kind) > 0)
    .map((kind) => tDynamic(`report.safety.${kind}.${count(kind) === 1 ? 'one' : 'many'}`, { n: num(count(kind)) }));
  const lines = report.incidents
    .filter((i) => i.kind !== 'nearMiss')
    .map((i) =>
      t('report.safety.incident', {
        kind: tDynamic(`incident.kind.${i.kind}`),
        hours: num(i.atSeconds / 3600, 1),
        what: tDynamic(`incident.what.${i.what}`),
        task: tDynamic(`incident.task.${i.task}`),
      }),
    );
  return {
    title: t('report.safety'),
    summary: parts.length === 0 ? t('report.safety.none') : t('report.safety.list', { counts: parts.join(', ') }),
    lines,
    chip: parts.length === 0 ? t('share.safety.none') : parts.join(' · '),
    level: count('lostTime') > 0 ? 'danger' : count('recordable') > 0 ? 'warn' : 'ok',
  };
}

function signedNum(n: number): string {
  return n > 0 ? `+${num(n)}` : num(n);
}

function hero(report: WellReport, f: Formatter): ReportView['hero'] {
  const profit = report.settlement.profit;
  return {
    label: profit < 0 ? t('report.hero.loss') : t('report.hero.profit'),
    value: f.money(Math.abs(profit)),
    level: profit < 0 ? 'danger' : 'ok',
  };
}

/** Fee and bonus in, what Sundog paid out, and the profit. On daywork the operator pays the bits, mud and casing. */
function moneyView(s: Settlement, f: Formatter): ReportView['money'] {
  const rows: [string, string][] = [[tDynamic(`report.fee.${s.contract}`), f.money(s.fee)]];
  if (s.bonus !== 0) rows.push([t('report.bonus'), f.money(s.bonus)]);
  rows.push([t('report.cost.rig'), f.money(-s.costs.rig)]);
  if (s.costs.repairs !== 0) rows.push([t('report.cost.repairs'), f.money(-s.costs.repairs)]);
  if (s.consumablesPaidBy === 'operator') {
    rows.push([t('report.cost.consumables'), t('report.operatorPays')]);
  } else {
    for (const k of ['bits', 'mud', 'casing', 'other'] as const) {
      if (k !== 'other' || s.costs.other !== 0) rows.push([tDynamic(`report.cost.${k}`), f.money(-s.costs[k])]);
    }
  }
  return {
    title: t('report.money'),
    rows,
    total: [s.profit < 0 ? t('report.hero.loss') : t('report.hero.profit'), f.money(s.profit)],
  };
}

/** One line per kind of reason, so three clean kills read as one line with a count. */
function repReasons(s: Settlement): string[] {
  const byId = new Map<string, { count: number; change: number }>();
  for (const r of s.reputation.reasons) {
    const seen = byId.get(r.id) ?? { count: 0, change: 0 };
    byId.set(r.id, { count: seen.count + 1, change: seen.change + r.change });
  }
  return [...byId].map(([id, r]) =>
    t(r.count > 1 ? 'report.repReasonTimes' : 'report.repReason', {
      reason: tDynamic(`report.rep.${id}`),
      count: num(r.count),
      change: signedNum(r.change),
    }),
  );
}

function curveView(report: WellReport, f: Formatter): ReportView['curve'] {
  const log = report.log;
  if (!log) return null;
  const top = report.par.depthFt[0] ?? log.depthFt[0] ?? 0;
  const span = Math.max(1, report.tdFt - top);
  const maxHours = Math.max(log.hours[log.hours.length - 1] ?? 0, report.par.hours[report.par.hours.length - 1] ?? 0, 0.1);
  const scale = (hours: number[], depth: number[]): [number, number][] =>
    hours.map((h, i) => [clamp01(h / maxHours), clamp01(((depth[i] ?? top) - top) / span)]);
  return {
    title: t('report.curve'),
    you: scale(log.hours, log.depthFt),
    par: scale(report.par.hours, report.par.depthFt),
    youLabel: t('report.curveYou'),
    parLabel: t('report.curvePar'),
    topLabel: f.full(f.depth, top),
    bottomLabel: f.full(f.depth, report.tdFt),
    hoursLabel: t('done.hours', { hours: num(maxHours, 1) }),
  };
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function heroNote(report: WellReport): string {
  const hours = t('report.hours', { hours: num(report.hours, 1) });
  if (report.verdict === 'lost') return hours;
  const off = Math.abs(report.vsPar);
  const par =
    off < 0.05
      ? t('report.onPar')
      : report.vsPar < 0
        ? t('report.underPar', { hours: num(off, 1) })
        : t('report.overPar', { hours: num(off, 1) });
  return t('report.heroNote', { hours, par });
}

function rows(report: WellReport, f: Formatter): [string, string][] {
  const out: [string, string][] = [
    [t('report.depth'), t('report.depthOf', { depth: f.depth.value(report.depthFt), td: f.depth.value(report.tdFt), unit: f.depth.unit })],
    [t('done.time'), t('done.hours', { hours: num(report.hours, 1) })],
  ];
  if (report.inZonePct !== null && report.inZonePct !== undefined) out.push([t('report.inZone'), `${num(report.inZonePct)}%`]);
  out.push(
    [t('report.casingSet'), num(report.casingSet)],
    [t('done.bits'), num(report.bits)],
    [t('done.shutIns'), num(report.shutIns)],
    [t('done.maxGain'), f.full(f.volume, report.maxGainBbl)],
    [t('done.maxCasing'), f.full(f.pressure, report.maxCasingPsi)],
  );
  return out;
}

export interface ReportCard {
  root: HTMLElement;
  /** Fills the card for a finished well. */
  show(view: ReportView): void;
}

/** The end-of-well card: it covers the cab once the well is handed over or lost. */
export function createReport(hooks: { onAgain: () => void }): ReportCard {
  const kicker = el('p', { class: 'report__kicker' });
  const assisted = el('span', { class: 'report__assisted', hidden: true });
  const title = el('h2', { id: 'done-title', class: 'overlay__title report__title' });
  const note = el('p', { class: 'overlay__note', hidden: true });
  const heroLabel = el('span', { class: 'report__hero-label' });
  const heroValue = el('span', { class: 'report__hero-value' });
  const heroNoteEl = el('span', { class: 'report__hero-note' });
  const heroBox = el('p', { class: 'report__hero' }, [heroLabel, heroValue, heroNoteEl]);
  // The drilling curve: you (solid) against par (dashed), depth growing downward.
  const parLine = svg('polyline', { class: 'report__par', points: '', 'vector-effect': 'non-scaling-stroke' });
  const youLine = svg('polyline', { class: 'report__you', points: '', 'vector-effect': 'non-scaling-stroke' });
  const curveTitle = el('figcaption', { class: 'overlay__subtitle' });
  const youKey = el('span', { class: 'report__key report__key--you' });
  const parKey = el('span', { class: 'report__key report__key--par' });
  const topLabel = el('span');
  const bottomLabel = el('span');
  const hoursLabel = el('span');
  const curve = el('figure', { class: 'report__curve', hidden: true }, [
    curveTitle,
    el('div', { class: 'report__keys' }, [youKey, parKey]),
    el('div', { class: 'report__plot' }, [
      el('span', { class: 'report__axis report__axis--top' }, [topLabel]),
      svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, [parLine, youLine]),
      el('span', { class: 'report__axis report__axis--bottom' }, [bottomLabel, hoursLabel]),
    ]),
  ]);
  const list = el('dl', { class: 'summary' });
  const moneyTitle = el('h3', { class: 'overlay__subtitle' });
  const moneyList = el('dl', { class: 'summary report__money' });
  const repTitle = el('h3', { class: 'overlay__subtitle' });
  const repList = el('ul', { class: 'overlay__kicks', hidden: true });
  const safetyTitle = el('h3', { class: 'overlay__subtitle' });
  const safetySummary = el('p', { class: 'report__safety' });
  const safetyList = el('ul', { class: 'overlay__kicks', hidden: true });
  // One line per kick, with its grade as a chip (the word says it; the colour only backs it up).
  const kicksTitle = el('h3', { class: 'overlay__subtitle', hidden: true }, [t('done.kicks')]);
  const kicks = el('ul', { class: 'report__kicks', hidden: true });
  const again = el('button', { class: 'big-button', type: 'button' }, [t('done.again')]);
  again.addEventListener('click', () => hooks.onAgain());
  // Share: the report as a picture (src/ui/shareCard.ts), loaded only when asked for.
  const share = el('button', { class: 'choice report__share', type: 'button' }, [t('share.button')]);
  const shareNote = el('p', { class: 'overlay__fine', 'aria-live': 'polite' });
  let shown: ReportView | null = null;
  share.addEventListener('click', async () => {
    if (!shown || share.disabled) return;
    share.disabled = true;
    setText(shareNote, t('share.making'));
    try {
      const { shareReport } = await import('./shareCard');
      const result = await shareReport(shown, shareFileName(shown.wellId, new Date()));
      setText(shareNote, result === 'failed' ? t('share.failed') : result === 'downloaded' ? t('share.saved') : '');
    } catch {
      setText(shareNote, t('share.failed'));
    } finally {
      share.disabled = false;
    }
  });

  const root = el(
    'div',
    { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'done-title', hidden: true },
    [
      // Two columns on a wide screen (style.css, "Wide menus"): the well on
      // the left, the money, reputation and safety on the right.
      el('div', { class: 'overlay__card overlay__card--wide report split' }, [
        el('div', { class: 'split__col split__col--full' }, [el('div', { class: 'report__head' }, [kicker, assisted]), title, note]),
        el('div', { class: 'split__col' }, [heroBox, curve, list]),
        el('div', { class: 'split__col split__col--right' }, [
          moneyTitle,
          moneyList,
          repTitle,
          repList,
          safetyTitle,
          safetySummary,
          safetyList,
          kicksTitle,
          kicks,
          el('div', { class: 'report__actions' }, [share, again]),
          shareNote,
        ]),
      ]),
    ],
  );

  const pairs = (rows: [string, string][]): Node[] => rows.flatMap(([k, v]) => [el('dt', {}, [k]), el('dd', {}, [v])]);

  return {
    root,
    show(view) {
      shown = view;
      setText(shareNote, '');
      setText(kicker, view.kicker);
      assisted.hidden = !view.assisted;
      setText(assisted, view.assisted ?? '');
      setText(title, view.title);
      setData(title, 'level', view.level);
      note.hidden = !view.note;
      setText(note, view.note ?? '');
      setText(heroLabel, view.hero.label);
      setText(heroValue, view.hero.value);
      setData(heroValue, 'level', view.hero.level);
      setText(heroNoteEl, view.heroNote);
      list.replaceChildren(...pairs(view.rows));

      curve.hidden = !view.curve;
      if (view.curve) {
        const pts = (p: [number, number][]): string => p.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ');
        youLine.setAttribute('points', pts(view.curve.you));
        parLine.setAttribute('points', pts(view.curve.par));
        setText(curveTitle, view.curve.title);
        setText(youKey, view.curve.youLabel);
        setText(parKey, view.curve.parLabel);
        setText(topLabel, view.curve.topLabel);
        setText(bottomLabel, view.curve.bottomLabel);
        setText(hoursLabel, view.curve.hoursLabel);
      }

      setText(moneyTitle, view.money.title);
      const [k, v] = view.money.total;
      moneyList.replaceChildren(
        ...pairs(view.money.rows),
        el('dt', { class: 'report__total' }, [k]),
        el('dd', { class: 'report__total' }, [v]),
      );

      setText(repTitle, view.reputation.title);
      repList.hidden = view.reputation.reasons.length === 0;
      repList.replaceChildren(...view.reputation.reasons.map((r) => el('li', {}, [r])));

      setText(safetyTitle, view.safety.title);
      setText(safetySummary, view.safety.summary);
      setData(safetySummary, 'level', view.safety.level);
      safetyList.hidden = view.safety.lines.length === 0;
      safetyList.replaceChildren(...view.safety.lines.map((line) => el('li', {}, [line])));

      kicksTitle.hidden = kicks.hidden = view.kicks.length === 0;
      kicks.replaceChildren(
        ...view.kicks.map((k) =>
          el('li', {}, [
            el('span', { class: 'report__grade', 'data-level': k.level }, [k.grade]),
            el('span', {}, [k.text]),
          ]),
        ),
      );
    },
  };
}
