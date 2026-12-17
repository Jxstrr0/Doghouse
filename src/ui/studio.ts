// The Longlight group on the pause card: the Passport button, a thank-you
// line for Longlight Supporters, and the Support Longlight link.
// (src/game/passport.ts, src/game/supporter.ts)

import { t } from '../data/strings';
import { canOpenPassport, sendToPassport } from '../game/passport';
import { isSupporter, onSupporter, SUPPORT_URL } from '../game/supporter';
import type { Session } from '../game/session';
import { el, setData, setText } from './dom';

export interface StudioControls {
  root: HTMLElement;
  sync(): void;
}

export function createStudioControls(getSession: () => Session): StudioControls {
  const thanks = el('p', { class: 'overlay__fine studio__thanks', hidden: true }, [t('studio.supporterThanks')]);
  const passport = el('button', { class: 'choice', type: 'button' }, [t('studio.passport')]);
  const passportNote = el('p', { class: 'savecode__status', role: 'status', 'aria-live': 'polite' });
  passport.hidden = !canOpenPassport();
  passport.addEventListener('click', () => {
    const sent = sendToPassport(getSession().career, () => {
      setText(passportNote, t('studio.passportFailed'));
      setData(passportNote, 'tone', 'warn');
    });
    if (!sent) {
      setText(passportNote, t('studio.passportNone'));
      setData(passportNote, 'tone', 'warn');
    } else setText(passportNote, '');
  });
  const support = el('a', { class: 'choice studio__link', href: SUPPORT_URL, target: '_blank', rel: 'noopener' }, [t('studio.support')]);
  const root = el('div', { class: 'choices', role: 'group', 'aria-label': t('studio.title') }, [
    el('span', { class: 'choices__label' }, [t('studio.title')]),
    thanks,
    passport,
    passportNote,
    support,
  ]);
  const sync = (): void => {
    thanks.hidden = !isSupporter();
  };
  onSupporter(sync);
  sync();
  return { root, sync };
}
