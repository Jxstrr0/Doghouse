// The Assists group on the pause card (plan v2.1, Teaching and assists):
// five helps a new driller can turn on or off at any time. A well drilled
// with any of them on is marked "Assisted" on its report; assists never
// change the incident rolls, so the safety record means the same for all.
// Kept apart from screen.ts like the Sound and Graphics groups.

import { t, tDynamic } from '../data/strings';
import type { Session } from '../game/session';
import { ASSISTS } from '../sim/assists';
import { el, setAttr } from './dom';

export interface AssistControls {
  root: HTMLElement;
  /** Shows the session's choices (call while the pause card is open). */
  sync(session: Session): void;
}

export function createAssistControls(getSession: () => Session, onChange: () => void): AssistControls {
  const buttons = ASSISTS.map((id) => {
    // The name, and under it what the assist does.
    const b = el('button', { class: 'choice assist', type: 'button', 'aria-pressed': 'false' }, [
      el('span', { class: 'assist__name' }, [tDynamic(`assist.${id}`)]),
      el('span', { class: 'assist__about' }, [tDynamic(`assist.${id}.about`)]),
    ]);
    b.addEventListener('click', () => {
      const assists = getSession().settings.assists;
      assists[id] = !assists[id];
      onChange();
    });
    return { id, b };
  });

  const root = el('div', { class: 'choices', role: 'group', 'aria-label': t('assist.title') }, [
    el('span', { class: 'choices__label' }, [t('assist.title')]),
    ...buttons.map((x) => x.b),
    el('p', { class: 'overlay__fine' }, [t('assist.note')]),
  ]);

  return {
    root,
    sync(session) {
      for (const x of buttons) setAttr(x.b, 'aria-pressed', session.settings.assists[x.id] ? 'true' : 'false');
    },
  };
}
