// The career screen (plan v2.1, Career and Ranks; milestone 6): Sundog's
// money, reputation and safety record, how far the next promotion is, what
// the last well did, and the job board. Opened from the pause card's Career
// button, and after a career well's report.
//
// Before a career starts it says what one is and offers to start it; the tour
// on screen carries on as free play until a well is taken off the board.
// The words come from careerview.ts; this file only lays them out.

import { t, tDynamic } from '../data/strings';
import type { CareerChange, Offer, ShopRefusal, UpgradeId } from '../game/career';
import type { RigId } from '../sim/data';
import { WELL_CHOICES, type Session, type WellChoice } from '../game/session';
import { careerView, type CareerView, type ShopButton } from './careerview';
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
  /** Buys an upgrade; null when it went through. */
  onBuyKit: (id: UpgradeId, secondHand: boolean) => ShopRefusal | null;
  /** Moves Sundog to another rig; null when it went through. */
  onBuyRig: (rig: RigId) => ShopRefusal | null;
  /** Walks away from the pad part-way. */
  onQuitPad: () => void;
  /** Hires crew `index` off the Crew card. */
  onHireCrew: (index: number) => void;
}

/** How long a "Tap again to pay" waits for the second tap, ms. */
const CONFIRM_MS = 4000;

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
  // On a pad: where it stands, and walking away from it (two taps, like a purchase).
  const padLine = el('p', { class: 'overlay__note', hidden: true });
  const padQuit = el('button', { class: 'choice career__buy', type: 'button', hidden: true });
  let padQuitLabel = '';
  let padQuitArmedUntil = 0;
  padQuit.addEventListener('click', () => {
    if (performance.now() > padQuitArmedUntil) {
      padQuitArmedUntil = performance.now() + CONFIRM_MS;
      setText(padQuit, t('career.pad.confirm'));
      return;
    }
    padQuitArmedUntil = 0;
    hooks.onQuitPad();
  });
  // The Crew card (Toolpush and up): the crew, and crews for hire (two taps each).
  const crewTitle = el('h3', { class: 'overlay__subtitle', hidden: true }, [t('career.crew')]);
  const crewLine = el('p', { class: 'career__line', hidden: true });
  const crewNote = el('p', { class: 'overlay__fine', hidden: true }, [t('career.crew.note')]);
  const crewStatus = el('p', { class: 'career__status', role: 'status' });
  const crewList = el('ul', { class: 'career__board', hidden: true });
  const lockedTitle = el('h3', { class: 'overlay__subtitle' }, [t('career.locked.title')]);
  const locked = el('ul', { class: 'overlay__kicks' });
  // The shop: each buy takes two taps, so a stray tap never spends money.
  const shopTitle = el('h3', { class: 'overlay__subtitle' }, [t('career.shop')]);
  const shopNote = el('p', { class: 'overlay__fine' }, [t('career.shop.note')]);
  const shopStatus = el('p', { class: 'career__status', role: 'status' });
  const shop = el('ul', { class: 'career__board' });
  const rigsTitle = el('h3', { class: 'overlay__subtitle' }, [t('career.rigs')]);
  const rigs = el('ul', { class: 'career__board' });
  // Two columns on a wide screen (style.css, "Wide menus"): the record and
  // the job board on the left, the crew, the shop and the rigs on the right.
  const body = el('div', { class: 'career__body split' }, [
    el('div', { class: 'split__col' }, [
      change,
      el('dl', { class: 'summary' }, [moneyLabel, moneyValue]),
      reputation,
      promotion,
      safety,
      boardTitle,
      busy,
      padLine,
      padQuit,
      board,
      empty,
    ]),
    el('div', { class: 'split__col split__col--right' }, [
      crewTitle,
      crewLine,
      crewNote,
      crewStatus,
      crewList,
      lockedTitle,
      locked,
      shopTitle,
      shopNote,
      shopStatus,
      shop,
      rigsTitle,
      rigs,
    ]),
  ]);

  const close = el('button', { class: 'choice career__close', type: 'button' }, [t('career.close')]);
  close.addEventListener('click', () => hooks.onClose());

  const root = el(
    'div',
    { class: 'overlay career', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'career-title', hidden: true },
    [el('div', { class: 'overlay__card overlay__card--wide' }, [title, intro, body, close])],
  );

  let drawn = '';
  let offers: Offer[] = [];
  let formatPrice: (b: ShopButton) => string = (b) => String(b.price);
  /** The buy button waiting for its second tap, and when it stops waiting. */
  let armed: { button: HTMLButtonElement; label: string; until: number } | null = null;

  const disarm = (): void => {
    if (armed) setText(armed.button, armed.label);
    armed = null;
  };

  /** A shop button: first tap asks, second tap pays. Says why when it can't. */
  function buyButton(spec: ShopButton, price: string, buy: () => ShopRefusal | null, done: string): HTMLButtonElement {
    const button = el('button', { class: 'choice career__buy', type: 'button', 'aria-disabled': spec.affordable ? undefined : 'true' }, [spec.label]);
    button.addEventListener('click', () => {
      if (!spec.affordable) {
        setText(shopStatus, t('career.shop.short'));
        return;
      }
      if (!armed || armed.button !== button || performance.now() > armed.until) {
        disarm();
        armed = { button, label: spec.label, until: performance.now() + CONFIRM_MS };
        setText(button, t('career.shop.confirm', { price }));
        return;
      }
      armed = null;
      const refusal = buy();
      setText(shopStatus, refusal ? tDynamic(`career.shop.refused.${refusal}`) : done);
    });
    return button;
  }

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
          ...(card.pad ? [el('span', { class: 'career__offer-facts' }, [card.pad])] : []),
          take,
        ]);
      }),
    );
    padLine.hidden = view.pad === null;
    setText(padLine, view.pad?.line ?? '');
    // Walking away waits until the well on hand is finished.
    padQuit.hidden = view.pad === null || onWell;
    padQuitLabel = view.pad?.quit ?? '';
    padQuitArmedUntil = 0;
    setText(padQuit, padQuitLabel);
    empty.hidden = view.empty === null;
    setText(empty, view.empty ?? '');
    disarm();
    shop.replaceChildren(
      ...view.shop.items.map((item) => {
        const buttons: HTMLElement[] = [];
        const done = t('career.shop.bought', { name: item.name });
        if (item.buyNew) buttons.push(buyButton(item.buyNew, formatPrice(item.buyNew), () => hooks.onBuyKit(item.id, false), done));
        if (item.buySecondHand) {
          buttons.push(buyButton(item.buySecondHand, formatPrice(item.buySecondHand), () => hooks.onBuyKit(item.id, true), done));
        }
        return el('li', { class: 'career__offer' }, [
          el('span', { class: 'career__offer-title' }, [item.name]),
          el('span', { class: 'career__offer-facts' }, [item.effect]),
          el('span', { class: 'career__offer-facts' }, [item.owned ? `${item.kind} · ${item.owned}` : item.kind]),
          ...(buttons.length > 0 ? [el('div', { class: 'career__buys' }, buttons)] : []),
        ]);
      }),
    );
    rigsTitle.hidden = view.shop.rigs.length === 0;
    rigs.replaceChildren(
      ...view.shop.rigs.map((rig) => {
        const done = t('career.rig.bought', { rig: tDynamic(`career.rig.${rig.rig}`) });
        return el('li', { class: 'career__offer' }, [
          el('span', { class: 'career__offer-title' }, [rig.title]),
          el('span', { class: 'career__offer-facts' }, [rig.facts]),
          el('span', { class: 'career__offer-facts' }, [rig.note]),
          // A rig move waits until the well on hand is finished.
          ...(rig.buy && !onWell ? [buyButton(rig.buy, formatPrice(rig.buy), () => hooks.onBuyRig(rig.rig), done)] : []),
        ]);
      }),
    );
    const crew = view.crew;
    for (const part of [crewTitle, crewLine, crewNote, crewList]) part.hidden = crew === null;
    setText(crewLine, crew?.line ?? '');
    crewList.replaceChildren(
      ...(crew?.hires ?? []).map((hire) => {
        const label = t('career.crew.hire');
        let armedUntil = 0;
        const button = el('button', { class: 'choice career__buy', type: 'button', hidden: onWell }, [label]);
        button.addEventListener('click', () => {
          if (performance.now() > armedUntil) {
            armedUntil = performance.now() + CONFIRM_MS;
            setText(button, t('career.crew.confirm'));
            return;
          }
          armedUntil = 0;
          hooks.onHireCrew(hire.index);
          setText(crewStatus, t('career.crew.hired'));
        });
        return el('li', { class: 'career__offer' }, [
          el('span', { class: 'career__offer-title' }, [hire.title]),
          el('span', { class: 'career__offer-facts' }, [hire.about]),
          el('span', { class: 'career__offer-facts' }, [hire.facts]),
          button,
        ]);
      }),
    );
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
        setText(shopStatus, '');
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
        ? `${career.log.length}:${career.money}:${career.reputation}:${career.rank}:${career.rig}:${career.upgrades.map((u) => u.id + (u.secondHand ? '~' : '')).join(',')}:${session.settings.units}:${last ? 'change' : ''}:${onWell}:${career.pad ? `${career.pad.done}/${career.pad.wells}` : ''}:${career.crew.stars}/${career.crew.cleanWells}/${career.day}`
        : 'none';
      if (key !== drawn) {
        drawn = key;
        intro.hidden = career !== null;
        body.hidden = career === null;
        const f = formatter(session.settings.units);
        formatPrice = (b) => f.money(b.price);
        if (career) draw(careerView(career, f, last), onWell);
        else setText(title, t('career.start.title'));
      }
      if (wasHidden) title.focus({ preventScroll: true });
    },
  };
}
