// The Graphics group on the pause card: how the cab window draws the rig
// (Auto, Full, Lite or Flat, plan v2's quality tiers and no-3D tier) and how
// often it draws (60 a second, or 30 to save battery and heat). Kept apart
// from screen.ts like the Sound group, so the pause card can grow without
// clashes.

import { t, type StringKey } from '../data/strings';
import type { Session } from '../game/session';
import type { FrameCap, GraphicsChoice } from '../render/tiers';
import { el, setAttr } from './dom';

export interface GraphicsControls {
  root: HTMLElement;
  /** Shows the session's choices (call while the pause card is open). */
  sync(session: Session): void;
}

const CHOICES: { choice: GraphicsChoice; label: StringKey }[] = [
  { choice: 'auto', label: 'graphics.auto' },
  { choice: 'full', label: 'graphics.full' },
  { choice: 'lite', label: 'graphics.lite' },
  { choice: 'flat', label: 'graphics.flat' },
];

const CAPS: { fps: FrameCap; label: StringKey }[] = [
  { fps: 60, label: 'graphics.fps60' },
  { fps: 30, label: 'graphics.fps30' },
];

export function createGraphicsControls(getSession: () => Session, onChange: () => void): GraphicsControls {
  const choiceButtons = CHOICES.map(({ choice, label }) => {
    const b = el('button', { class: 'choice', type: 'button' }, [t(label)]);
    b.addEventListener('click', () => {
      getSession().settings.graphics.choice = choice;
      onChange();
    });
    return { choice, b };
  });
  const capButtons = CAPS.map(({ fps, label }) => {
    const b = el('button', { class: 'choice', type: 'button' }, [t(label)]);
    b.addEventListener('click', () => {
      getSession().settings.graphics.fps = fps;
      onChange();
    });
    return { fps, b };
  });

  const root = el('div', { class: 'graphics' }, [
    el('div', { class: 'choices choices--grid', role: 'group', 'aria-label': t('graphics.title') }, [
      el('span', { class: 'choices__label' }, [t('graphics.title')]),
      ...choiceButtons.map((c) => c.b),
    ]),
    el('p', { class: 'overlay__fine' }, [t('graphics.note')]),
    el('div', { class: 'choices choices--grid', role: 'group', 'aria-label': t('graphics.fps') }, [
      el('span', { class: 'choices__label' }, [t('graphics.fps')]),
      ...capButtons.map((c) => c.b),
    ]),
  ]);

  return {
    root,
    sync(session) {
      const g = session.settings.graphics;
      for (const c of choiceButtons) setAttr(c.b, 'aria-pressed', g.choice === c.choice ? 'true' : 'false');
      for (const c of capButtons) setAttr(c.b, 'aria-pressed', g.fps === c.fps ? 'true' : 'false');
    },
  };
}
