// The career screen (plan v2.1, Career and Ranks; milestone 6): Sundog's
// money, reputation and safety record, how far the next promotion is, what
// the last well did, and the job board. Opened from the pause card's Career
// button, and after a career well's report.
//
// Before a career starts it says what one is and offers to start it; the tour
// on screen carries on as free play until a well is taken off the board.
// The words come from careerview.ts; this file only lays them out.

import { t } from '../data/strings';
import type { CareerChange, Offer } from '../game/career';
import { WELL_CHOICES, type Session, type WellChoice } from '../game/session';
import { careerView, type CareerView } from './careerview';
import { el, setData, setText } from './dom';
import { formatter } from './format';

export interface CareerScreen {
  root: HTMLElement;
  /** Shows the screen (open) or hides it. Cheap to call every frame: it redraws only on a change. */
  show(session: Session, open: boolean, change: CareerChange | null): void;
}

export interface CareerHooks {
  onStart: () => void;
  onTake: (offer: Offer) => void;
  onClose: () => void;
}

export function createCareerScreen(hooks: CareerHooks): CareerScreen {
  const title = el('h2', { id: 'career-title', class: 'overlay__title', tabindex: -1 });

  // Before a career: what it is, and the button to start one.
  const startText = el('p', { class: 'overlay__note' }, [t('career.start.text')]);
  const startNote = el('p', { class: 'overlay__fine' }, [t('career.start.note')]);
  const startButton = el('button', { class: 'big-button', type: 'button' }, [t('career.start.button')]);
  startButton.addEventListener('click', () => hooks.onStart());
  const intro = el('div', { class: 'career__intro' }, [startText, startButton, startNote]);

  // A career: the last well, the numbers, the board and what's still to come.
  const change = el('p', { class: 'career__change', role: 'status', hidden: true });
  const moneyLabel = el('dt');
  const moneyValue = el('dd', { class: 'career__money' });
  const reputation = el('p', { class: 'career__line' });
  const promotion = el('p', { class: 'career__line' });
  const safety = el('p', { class: 'career__line career__fine' });
  const boardTitle = el('h3', { class: 'overlay__subtitle' }, [t('career.board')]);
  const board = el('ul', { class: 'career__board' });
  const empty = el('p', { class: 'overlay__note', hidden: true });
  // Mid-way through a career well the board is for the next one: no taking a new well to escape this one.
  const busy = el('p', { class: 'overlay__note', hidden: true }, [t('career.board.busy')]);
  const lockedTitle = el('h3', { class: 'overlay__subtitle' }, [t('career.locked.title')]);
  const locked = el('ul', { class: 'overlay__kicks' });
  const body = el('div', { class: 'career__body' }, [
    change,
    el('dl', { class: 'summary' }, [moneyLabel, moneyValue]),
    reputation,
    promotion,
    safety,
    boardTitle,
    busy,
    board,
    empty,
    lockedTitle,
    locked,
  ]);

  const close = el('button', { class: 'choice career__close', type: 'button' }, [t('career.close')]);
  close.addEventListener('click', () => hooks.onClose());

  const root = el(
    'div',
    { class: 'overlay career', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'career-title', hidden: true },
    [el('div', { class: 'overlay__card' }, [title, intro, body, close])],
  );

  let drawn = '';
  let offers: Offer[] = [];

  function draw(view: CareerView, onWell: boolean): void {
    busy.hidden = !onWell;
    setText(title, view.title);
    change.hidden = view.change === null;
    setText(change, view.change ?? '');
    setData(change, 'promoted', view.promoted ? 'true' : 'false');
    setText(moneyLabel, view.money.label);
    setText(moneyValue, view.money.value);
    setData(moneyValue, 'level', view.money.level);
    setText(reputation, view.reputation);
    setText(promotion, view.promotion);
    setText(safety, view.safety);
    offers = view.offers.map((card) => card.offer);
    board.replaceChildren(
      ...view.offers.map((card, i) => {
        const take = el('button', { class: 'choice career__take', type: 'button', hidden: onWell }, [t('career.offer.take')]);
        take.addEventListener('click', () => {
          const offer = offers[i];
          if (offer) hooks.onTake(offer);
        });
        return el('li', { class: 'career__offer' }, [
          el('span', { class: 'career__offer-title' }, [card.title]),
          el('span', { class: 'career__offer-facts' }, [card.facts]),
          el('span', { class: 'career__offer-facts' }, [card.contracts]),
          take,
        ]);
      }),
    );
    empty.hidden = view.empty === null;
    setText(empty, view.empty ?? '');
    lockedTitle.hidden = view.locked.length === 0;
    locked.hidden = view.locked.length === 0;
    locked.replaceChildren(...view.locked.map((line) => el('li', {}, [line])));
  }

  return {
    root,
    show(session, open, last) {
      const wasHidden = root.hidden;
      root.hidden = !open;
      if (!open) {
        drawn = '';
        return;
      }
      const career = session.career;
      const tour = session.tour;
      const onWell =
        career !== null &&
        !WELL_CHOICES.includes(tour.wellId as WellChoice) &&
        tour.mode !== 'done' &&
        tour.mode !== 'lost';
      // Redraw only when something the screen shows has changed.
      const key = career
        ? `${career.log.length}:${career.money}:${career.reputation}:${career.rank}:${career.rig}:${session.settings.units}:${last ? 'change' : ''}:${onWell}`
        : 'none';
      if (key !== drawn) {
        drawn = key;
        intro.hidden = career !== null;
        body.hidden = career === null;
        if (career) draw(careerView(career, formatter(session.settings.units), last), onWell);
        else setText(title, t('career.start.title'));
      }
      if (wasHidden) title.focus({ preventScroll: true });
    },
  };
}
