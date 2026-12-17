// The Cloud backup group on the pause card (src/game/save/cloud.ts).
//
// Off until the player switches it on. Once on, every slot goes up to
// Longlight's cloud saves when the tour is paused or the page hides, under a
// cloud code made on this phone. The code shows here so the player can write
// it down; typed into "Restore from the cloud" on another phone, it brings
// the slots back after the same hold as a backup file. Every slot in a copy
// goes through the save code's own checks before anything is replaced.

import { t } from '../data/strings';
import { wellName } from '../game/wellname';
import { decodeSaveCode, SaveCodeError } from '../game/save/code';
import type { SaveData } from '../game/save/migrations';
import { readCloudCopy, showCloudCode, type Cloud } from '../game/save/cloud';
import type { SlotNo } from '../game/save/slots';
import type { Session } from '../game/session';
import { el, setAttr, setData, setText } from './dom';
import { formatter } from './format';

export interface CloudControls {
  root: HTMLElement;
  /** Redraws the status, the switch and the code. */
  sync(): void;
}

export function createCloudControls(
  cloud: Cloud,
  getSession: () => Session,
  onRestore: (saves: { slot: SlotNo; save: SaveData }[]) => void,
  holdButton: (id: string, onFire: () => void) => HTMLButtonElement,
): CloudControls {
  const status = el('p', { class: 'overlay__fine', role: 'status', 'aria-live': 'polite' });
  const onButton = el('button', { class: 'choice', type: 'button' }, [t('cloud.on')]);
  const offButton = el('button', { class: 'choice', type: 'button' }, [t('cloud.off')]);
  onButton.addEventListener('click', () => cloud.setOn(true));
  offButton.addEventListener('click', () => cloud.setOn(false));
  const codeLine = el('p', { class: 'cloud__code', hidden: true });
  const now = el('button', { class: 'choice', type: 'button', hidden: true }, [t('cloud.now')]);
  now.addEventListener('click', () => cloud.now());

  // Restore from the cloud: a typed code, Find, then a hold.
  const box = el('input', {
    class: 'savecode__box cloud__box',
    id: 'cloud-code-box',
    type: 'text',
    inputmode: 'text',
    autocapitalize: 'characters',
    autocomplete: 'off',
    spellcheck: 'false',
    maxlength: 24,
  });
  const find = el('button', { class: 'choice', type: 'button' }, [t('cloud.find')]);
  const findStatus = el('p', { class: 'savecode__status', role: 'status', 'aria-live': 'polite' });
  const tell = (text: string, tone: 'ok' | 'warn'): void => {
    setText(findStatus, text);
    setData(findStatus, 'tone', tone);
  };
  let pending: { saves: { slot: SlotNo; save: SaveData }[]; code: string; copy: string; savedAt: number } | null = null;
  const restore = holdButton('restoreCloud', () => {
    if (!pending) return;
    const { saves, code, copy, savedAt } = pending;
    pending = null;
    restore.hidden = true;
    onRestore(saves);
    // This phone now backs up to the same cloud code.
    cloud.adopt(code, savedAt, copy);
  });
  restore.dataset.hold = 'true';
  restore.hidden = true;
  setText(restore.querySelector('.action__label') as HTMLElement, t('cloud.restore'));

  find.addEventListener('click', () => {
    pending = null;
    restore.hidden = true;
    const typed = box.value;
    tell(t('cloud.finding'), 'ok');
    void cloud.find(typed).then((found) => {
      if (!found.ok) return tell(found.reason, 'warn');
      const saves: { slot: SlotNo; save: SaveData }[] = [];
      for (const { slot, code } of readCloudCopy(found.copy)) {
        try {
          saves.push({ slot, save: decodeSaveCode(code) });
        } catch (err) {
          const why = err instanceof SaveCodeError ? err.message : t('save.error.invalid');
          return tell(t('backup.fileBad', { n: slot, why }), 'warn');
        }
      }
      if (saves.length === 0) return tell(t('cloud.unreadable'), 'warn');
      const fmt = formatter(getSession().settings.units);
      const slots = saves
        .map(({ slot, save }) =>
          t('backup.fileSlot', {
            n: slot,
            well: wellName(save.well),
            depth: `${fmt.depth.value(save.tour.holeDepthFt)} ${fmt.depth.unit}`,
          }),
        )
        .join(', ');
      pending = { saves, code: typed, copy: found.copy, savedAt: found.savedAt };
      restore.hidden = false;
      tell(t('cloud.holds', { slots, when: new Date(found.savedAt).toLocaleDateString('en-CA') }), 'ok');
    });
  });

  const root = el('div', { class: 'choices savecode', role: 'group', 'aria-label': t('cloud.title') }, [
    el('span', { class: 'choices__label' }, [t('cloud.title')]),
    el('p', { class: 'overlay__fine' }, [t('cloud.note')]),
    status,
    onButton,
    offButton,
    codeLine,
    now,
    el('label', { class: 'savecode__label', for: 'cloud-code-box' }, [t('cloud.restoreLabel')]),
    box,
    find,
    restore,
    findStatus,
  ]);

  const sync = (): void => {
    const s = cloud.state;
    setText(status, cloud.status(Date.now()));
    setAttr(onButton, 'aria-pressed', s.on ? 'true' : 'false');
    setAttr(offButton, 'aria-pressed', s.on ? 'false' : 'true');
    codeLine.hidden = !s.code;
    if (s.code) setText(codeLine, t('cloud.code', { code: showCloudCode(s.code) }));
    now.hidden = !s.on;
  };
  sync();
  return { root, sync };
}
