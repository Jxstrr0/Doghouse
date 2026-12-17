// The Save code group on the pause card. "Copy save code" puts this tour on
// the clipboard as one line of text (DOG1:..., src/game/save/code.ts); the
// box below takes a pasted code, and holding "Load" replaces the tour with
// it. Codes are decoded here on the phone and never sent anywhere: a
// player's save code is their own data (CLAUDE.md).

import { t, tDynamic } from '../data/strings';
import { decodeSaveCode, encodeSaveCode, SaveCodeError } from '../game/save/code';
import type { SaveData } from '../game/save/migrations';
import { toSave, type Session } from '../game/session';
import { el, setData, setText } from './dom';
import { formatter } from './format';

export interface SaveControls {
  root: HTMLElement;
  /** Says which tour was just loaded (the screen is rebuilt after a load). */
  loaded(session: Session): void;
}

type Tone = 'ok' | 'warn';

export function createSaveControls(
  getSession: () => Session,
  onLoad: (save: SaveData) => void,
  holdButton: (id: string, onFire: () => void) => HTMLButtonElement,
): SaveControls {
  const status = el('p', { class: 'savecode__status', role: 'status', 'aria-live': 'polite' });
  const say = (text: string, tone: Tone): void => {
    setText(status, text);
    setData(status, 'tone', tone);
  };

  const box = el('textarea', {
    class: 'savecode__box',
    id: 'savecode-box',
    rows: 3,
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    'aria-describedby': 'savecode-load-note',
  });

  const copy = el('button', { class: 'choice', type: 'button' }, [t('pause.saveCopy')]);
  copy.addEventListener('click', () => {
    const code = encodeSaveCode(toSave(getSession()));
    // Where there's no clipboard (an old browser, or a page that isn't
    // https), the code goes in the box, selected, to copy by hand.
    const byHand = (): void => {
      box.value = code;
      box.focus();
      box.select();
      say(t('pause.saveCopyFailed'), 'warn');
    };
    if (!navigator.clipboard?.writeText) return byHand();
    navigator.clipboard.writeText(code).then(() => say(t('pause.saveCopied'), 'ok'), byHand);
  });

  const load = holdButton('loadCode', () => {
    let save: SaveData;
    try {
      save = decodeSaveCode(box.value);
    } catch (err) {
      say(err instanceof SaveCodeError ? err.message : t('save.error.invalid'), 'warn');
      return;
    }
    box.value = '';
    onLoad(save);
  });
  load.dataset.hold = 'true';
  setText(load.querySelector('.action__label') as HTMLElement, t('pause.saveLoad'));

  const root = el('div', { class: 'choices savecode', role: 'group', 'aria-label': t('pause.save') }, [
    el('span', { class: 'choices__label' }, [t('pause.save')]),
    el('p', { class: 'overlay__fine' }, [t('pause.saveNote')]),
    copy,
    el('label', { class: 'savecode__label', for: 'savecode-box' }, [t('pause.savePaste')]),
    box,
    el('p', { class: 'overlay__fine', id: 'savecode-load-note' }, [t('pause.saveLoadNote')]),
    load,
    status,
  ]);

  return {
    root,
    loaded(session) {
      const fmt = formatter(session.settings.units);
      const depth = `${fmt.depth.value(session.tour.holeDepthFt)} ${fmt.depth.unit}`;
      say(t('pause.saveLoaded', { well: tDynamic(`well.${session.tour.wellId}`), depth }), 'ok');
    },
  };
}
