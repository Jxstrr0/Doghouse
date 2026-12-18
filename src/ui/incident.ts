// The incident report card (plan v2.1, Safety and incidents; milestone 6).
//
// After a recordable or lost-time incident the clock stops and this card
// says, on one screen, what happened, why, and what would have prevented it,
// naming the cause the player controlled (the sim names the biggest
// multiplier, src/sim/crew.ts). It is a teaching moment like a kill-sheet
// line, never graphic: people get hurt off camera and the card tells the
// aftermath. A near miss gets only a radio call, so no card.
//
// incidentView() is pure (tested without a page); createIncidentCard()
// builds the card.

import economy from '../data/tuning/economy.json';
import { t, tDynamic } from '../data/strings';
import { el, setData, setText } from './dom';
import { num } from './format';
import type { Incident } from '../sim/incidents';
import type { ReportLevel } from './report';

export interface IncidentView {
  title: string;
  level: ReportLevel;
  /** When, on the tour's clock. */
  when: string;
  what: string;
  why: string;
  prevent: string;
  /** What it costs: reputation, and what changes now. */
  cost: string;
  /** The button: back to work after a recordable; carry on (work stays stopped) after a lost-time incident. */
  action: string;
}

/** The card in words. Null for a near miss, which has no card. */
export function incidentView(incident: Incident): IncidentView | null {
  if (incident.kind === 'nearMiss') return null;
  const lostTime = incident.kind === 'lostTime';
  // What it takes off the well's reputation when the well settles (src/game/economy.ts).
  // An H2S exposure is a recordable with its own cost.
  const reputation = incident.what === 'gasExposure' ? economy.reputation.h2sExposure : economy.reputation[incident.kind];
  return {
    title: tDynamic(`safety.card.title.${incident.kind}`),
    level: lostTime ? 'danger' : 'warn',
    when: t('safety.card.when', { hours: num(incident.atSeconds / 3600, 1) }),
    // The sim's few words for it, the task, and what happened next.
    what: t('safety.card.what', {
      what: tDynamic(`incident.what.${incident.what}`),
      task: tDynamic(`incident.task.${incident.task}`),
      after: tDynamic(`safety.card.after.${incident.kind}`),
    }),
    why: tDynamic(`safety.card.why.${incident.cause}`),
    prevent: tDynamic(`safety.card.prevent.${incident.cause}`),
    cost: tDynamic(`safety.card.cost.${incident.kind}`, { change: num(reputation) }),
    action: lostTime ? t('safety.card.carryOn') : t('safety.card.backToWork'),
  };
}

export interface IncidentCard {
  root: HTMLElement;
  /** Shows the card; `onClose` runs when the player taps its button. */
  show(view: IncidentView, onClose: () => void): void;
  hide(): void;
}

export function createIncidentCard(): IncidentCard {
  const title = el('h2', { id: 'incident-title', class: 'overlay__title incident__title' });
  const when = el('p', { class: 'overlay__fine' });
  const what = el('p', { class: 'incident__text' });
  const why = el('p', { class: 'incident__text' });
  const prevent = el('p', { class: 'incident__text' });
  const cost = el('p', { class: 'incident__cost' });
  const button = el('button', { class: 'big-button', type: 'button' });
  let close: (() => void) | null = null;
  button.addEventListener('click', () => close?.());

  // Three short headed blocks: what happened, why, what would have prevented it.
  const block = (key: 'safety.card.whatTitle' | 'safety.card.whyTitle' | 'safety.card.preventTitle', body: HTMLElement) =>
    el('section', { class: 'incident__block' }, [el('h3', { class: 'overlay__subtitle' }, [t(key)]), body]);

  const root = el(
    'div',
    { class: 'overlay', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'incident-title', hidden: true },
    [
      el('div', { class: 'overlay__card incident' }, [
        title,
        when,
        block('safety.card.whatTitle', what),
        block('safety.card.whyTitle', why),
        block('safety.card.preventTitle', prevent),
        cost,
        button,
      ]),
    ],
  );

  return {
    root,
    show(view, onClose) {
      close = onClose;
      setText(title, view.title);
      setData(title, 'level', view.level);
      setText(when, view.when);
      setText(what, view.what);
      setText(why, view.why);
      setText(prevent, view.prevent);
      setText(cost, view.cost);
      setData(cost, 'level', view.level);
      setText(button, view.action);
      if (root.hidden) {
        root.hidden = false;
        button.focus({ preventScroll: true });
      }
    },
    hide() {
      root.hidden = true;
      close = null;
    },
  };
}
