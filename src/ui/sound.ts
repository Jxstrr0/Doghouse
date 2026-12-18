// The Sound group on the pause card: one volume slider each for alarms, the
// radio, the machinery and the region music (plan v2: separate sliders). Letting go of a slider plays a short sample at its new
// level. Kept apart from screen.ts so the pause card can grow without clashes.

import { t, type StringKey } from '../data/strings';
import type { Bus } from '../audio/synth';
import type { Session } from '../game/session';
import { el, setText } from './dom';

export interface SoundControls {
  root: HTMLElement;
  /** Shows the session's levels (call while the pause card is open). */
  sync(session: Session): void;
}

const SLIDERS: { bus: Bus; label: StringKey }[] = [
  { bus: 'alarms', label: 'sound.alarms' },
  { bus: 'radio', label: 'sound.radio' },
  { bus: 'machinery', label: 'sound.machinery' },
  { bus: 'music', label: 'sound.music' },
];

/** What a slider's level reads as: "Off" or a percentage. */
function levelText(v: number): string {
  return v <= 0 ? t('sound.off') : t('sound.level', { pct: Math.round(v * 100) });
}

export function createSoundControls(
  getSession: () => Session,
  onChange: () => void,
  onPreview: (bus: Bus) => void,
): SoundControls {
  const rows = SLIDERS.map(({ bus, label }) => {
    const id = `sound-${bus}`;
    const value = el('span', { class: 'sound__value', 'aria-hidden': 'true' });
    const input = el('input', { class: 'sound__slider', id, type: 'range', min: 0, max: 100, step: 10 });
    input.addEventListener('input', () => {
      const v = Number(input.value) / 100;
      getSession().settings.sound[bus] = v;
      setText(value, levelText(v));
      input.setAttribute('aria-valuetext', levelText(v));
    });
    // Saved and sampled once the slider is let go, not on every step of a drag.
    input.addEventListener('change', () => {
      onChange();
      onPreview(bus);
    });
    const row = el('div', { class: 'sound__row' }, [
      el('label', { class: 'sound__label', for: id }, [t(label)]),
      value,
      input,
    ]);
    return { bus, input, value, row };
  });

  const root = el('div', { class: 'choices sound', role: 'group', 'aria-label': t('sound.title') }, [
    el('span', { class: 'choices__label' }, [t('sound.title')]),
    ...rows.map((r) => r.row),
  ]);

  return {
    root,
    sync(session) {
      for (const r of rows) {
        const v = session.settings.sound[r.bus];
        // Don't fight a finger that is mid-drag.
        if (document.activeElement !== r.input) r.input.value = String(Math.round(v * 100));
        setText(r.value, levelText(v));
        r.input.setAttribute('aria-valuetext', levelText(v));
      }
    },
  };
}
