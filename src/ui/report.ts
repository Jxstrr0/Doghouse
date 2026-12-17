// The end-of-well report card (plan v2.1, milestone 5).
//
// Two halves: reportView() turns the report from src/game/report.ts into the
// words and numbers the card shows, in the player's units (pure, so it can be
// tested without a page), and createReport() builds the card itself. The
// share card (src/ui/shareCard.ts) draws from the same view.

import { hasString, t, tDynamic } from '../data/strings';
import type { WellReport } from '../game/report';
import type { KickGrade, KickRecord } from '../sim/kill';
import { el, setData, setText } from './dom';
import { num, type Formatter } from './format';

/** White normal, amber warning, red danger: the one accent per meaning. */
export type ReportLevel = 'ok' | 'warn' | 'danger';

export interface ReportView {
  /** Well · region · rig. */
  kicker: string;
  title: string;
  /** The title's accent: clean and handed-over wells are normal, a write-up amber, a lost well red. */
  level: ReportLevel;
  /** The small "Assisted" mark, or null for a well drilled with no assist. */
  assisted: string | null;
  /** How the well was lost, or null. */
  note: string | null;
  /** The big number: profit, or what's left of the budget until contracts settle the money. */
  hero: { label: string; value: string; level: ReportLevel };
  /** Hours on the well, and against par when there is one. */
  heroNote: string;
  rows: [string, string][];
  /** The money settled under the contract, or null before the plan screen sets one. */
  money: { title: string; rows: [string, string][]; total: [string, string] } | null;
  /** Reputation gained or lost, with the reasons. */
  reputation: { title: string; reasons: string[] } | null;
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
    kicker: t('report.kicker', {
      well: tDynamic(`well.${report.wellId}`),
      region: tDynamic(`region.${report.region}`),
      rig: tDynamic(`report.rig.${report.rig}`),
    }),
    title: tDynamic(`report.title.${report.verdict}`),
    level: lost ? 'danger' : report.verdict === 'writeUp' ? 'warn' : 'ok',
    assisted: report.assisted ? t('report.assisted') : null,
    note: report.lostReason ? tDynamic(`done.lost.${report.lostReason}`) : null,
    hero: hero(report, f),
    heroNote: heroNote(report),
    rows: rows(report, f),
    money: s
      ? {
          title: t('report.money'),
          rows: [
            [tDynamic(`report.fee.${s.contract}`), f.money(s.fee)],
            ...(s.bonus !== 0 ? [[t('report.bonus'), f.money(s.bonus)] as [string, string]] : []),
            ...(['rig', 'bits', 'mud', 'casing', 'other'] as const)
              .filter((k) => k !== 'other' || s.costs.other !== 0)
              .map((k): [string, string] => [tDynamic(`report.cost.${k}`), f.money(-s.costs[k])]),
          ],
          total: [s.profit < 0 ? t('report.hero.loss') : t('report.hero.profit'), f.money(s.profit)],
        }
      : null,
    reputation: s
      ? {
          title: t('report.reputation', { change: signedNum(s.reputation.change) }),
          // Each reason's words live with the economy's strings; one with no line yet is left out.
          reasons: s.reputation.reasons
            .filter((r) => hasString(`economy.rep.${r.id}`))
            .map((r) => t('report.repReason', { reason: tDynamic(`economy.rep.${r.id}`), change: signedNum(r.change) })),
        }
      : null,
    kicks: report.kicks.map((k) => ({
      text: kickLine(k.kick, k.n, f),
      grade: tDynamic(`kill.grade.${k.grade}`),
      level: GRADE_LEVEL[k.grade],
    })),
  };
}

function signedNum(n: number): string {
  return n > 0 ? `+${num(n)}` : num(n);
}

function hero(report: WellReport, f: Formatter): ReportView['hero'] {
  const s = report.settlement;
  if (s) {
    return {
      label: s.profit < 0 ? t('report.hero.loss') : t('report.hero.profit'),
      value: f.money(Math.abs(s.profit)),
      level: s.profit < 0 ? 'danger' : 'ok',
    };
  }
  if (report.verdict === 'lost') {
    return { label: t('report.hero.spentLost'), value: f.money(report.spent), level: 'danger' };
  }
  const left = report.budget - report.spent;
  return left >= 0
    ? { label: t('report.hero.underBudget'), value: f.money(left), level: 'ok' }
    : { label: t('report.hero.overBudget'), value: f.money(-left), level: 'warn' };
}

function heroNote(report: WellReport): string {
  const hours = t('report.hours', { hours: num(report.hours, 1) });
  if (report.vsPar === null || report.verdict === 'lost') return hours;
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
  // With no contract yet the budget is the money story; the hero shows what's left.
  if (!report.settlement) {
    out.push([t('report.budget'), f.money(report.budget)], [t('done.spent'), f.money(report.spent)]);
  }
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
  const list = el('dl', { class: 'summary' });
  const moneyTitle = el('h3', { class: 'overlay__subtitle', hidden: true });
  const moneyList = el('dl', { class: 'summary report__money', hidden: true });
  const repTitle = el('h3', { class: 'overlay__subtitle', hidden: true });
  const repList = el('ul', { class: 'overlay__kicks', hidden: true });
  // One line per kick, with its grade as a chip (the word says it; the colour only backs it up).
  const kicksTitle = el('h3', { class: 'overlay__subtitle', hidden: true }, [t('done.kicks')]);
  const kicks = el('ul', { class: 'report__kicks', hidden: true });
  const again = el('button', { class: 'big-button', type: 'button' }, [t('done.again')]);
  again.addEventListener('click', () => hooks.onAgain());

  const root = el(
    'div',
    { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'done-title', hidden: true },
    [
      el('div', { class: 'overlay__card report' }, [
        el('div', { class: 'report__head' }, [kicker, assisted]),
        title,
        note,
        heroBox,
        list,
        moneyTitle,
        moneyList,
        repTitle,
        repList,
        kicksTitle,
        kicks,
        again,
      ]),
    ],
  );

  const pairs = (rows: [string, string][]): Node[] => rows.flatMap(([k, v]) => [el('dt', {}, [k]), el('dd', {}, [v])]);

  return {
    root,
    show(view) {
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

      moneyTitle.hidden = moneyList.hidden = !view.money;
      if (view.money) {
        setText(moneyTitle, view.money.title);
        const [k, v] = view.money.total;
        moneyList.replaceChildren(
          ...pairs(view.money.rows),
          el('dt', { class: 'report__total' }, [k]),
          el('dd', { class: 'report__total' }, [v]),
        );
      }

      repTitle.hidden = !view.reputation;
      repList.hidden = !view.reputation || view.reputation.reasons.length === 0;
      setText(repTitle, view.reputation?.title ?? '');
      repList.replaceChildren(...(view.reputation?.reasons ?? []).map((r) => el('li', {}, [r])));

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
