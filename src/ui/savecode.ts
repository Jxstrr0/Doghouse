// The Save code and Backups groups on the pause card.
//
// "Copy save code" puts this tour on the clipboard as one line of text
// (DOG1:..., src/game/save/code.ts); the box below takes a pasted code, and
// holding "Load" replaces the tour with it.
//
// Backups: "Save a backup file" hands the player a text file of every slot's
// code (src/game/save/safety.ts); "Load a backup file" reads one back and,
// after a hold, restores its slots. A quiet reminder shows at the top of the
// pause card when there's progress and no backup for a while.
//
// Codes and files are read here on the phone and never sent anywhere: a
// player's save code is their own data (CLAUDE.md).

import { t } from '../data/strings';
import { wellName } from '../game/wellname';
import { getWell } from '../sim/tour';
import { decodeSaveCode, encodeSaveCode, SaveCodeError } from '../game/save/code';
import type { SaveData } from '../game/save/migrations';
import { backupAgeText, markBackedUp, readBackupFile, readBackupText, type FileResult } from '../game/save/safety';
import type { SlotNo } from '../game/save/slots';
import { toSave, type Session } from '../game/session';
import { el, setData, setText } from './dom';
import { formatter } from './format';

export interface SaveHooks {
  /** A pasted code was decoded: replace the tour with it. */
  onLoad: (save: SaveData) => void;
  /** Save a backup file of every slot. */
  onBackup: () => Promise<FileResult>;
  /** A backup file was read and the hold confirmed: put these tours in their slots. */
  onRestore: (saves: { slot: SlotNo; save: SaveData }[]) => void;
}

/** What the Backups group shows. */
export interface BackupState {
  /** When the last backup was made, or null for never. */
  last: number | null;
  /** Whether the browser promised to keep storage (null: can't tell). */
  kept: boolean | null;
  /** Show the reminder at the top of the pause card. */
  due: boolean;
  now: number;
}

export interface SaveControls {
  root: HTMLElement;
  backupRoot: HTMLElement;
  /** The quiet reminder, for the top of the pause card. */
  reminder: HTMLElement;
  /** Says which tour was just loaded (the screen is rebuilt after a load). */
  loaded(session: Session): void;
  /** Says a backup was restored (the screen is rebuilt after a restore). */
  restored(): void;
  showBackup(state: BackupState): void;
}

type Tone = 'ok' | 'warn';

export function createSaveControls(
  getSession: () => Session,
  hooks: SaveHooks,
  holdButton: (id: string, onFire: () => void) => HTMLButtonElement,
): SaveControls {
  let backupState: BackupState | null = null;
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
    navigator.clipboard.writeText(code).then(() => {
      say(t('pause.saveCopied'), 'ok');
      // A copied code is a backup too.
      markBackedUp(Date.now());
      if (backupState) showBackup({ ...backupState, last: Date.now(), due: false });
    }, byHand);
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
    hooks.onLoad(save);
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

  // --- Backups --------------------------------------------------------------------
  const backupStatus = el('p', { class: 'overlay__fine' });
  const keptStatus = el('p', { class: 'overlay__fine' });
  const fileStatus = el('p', { class: 'savecode__status', role: 'status', 'aria-live': 'polite' });
  const tell = (text: string, tone: Tone): void => {
    setText(fileStatus, text);
    setData(fileStatus, 'tone', tone);
  };
  const reminder = el('p', { class: 'overlay__remind', hidden: true }, [t('backup.reminder')]);

  const showBackup = (state: BackupState): void => {
    backupState = state;
    setText(backupStatus, t('backup.last', { age: backupAgeText(state.last, state.now) }));
    keptStatus.hidden = state.kept === null;
    setText(keptStatus, t(state.kept ? 'backup.kept' : 'backup.notKept'));
    reminder.hidden = !state.due;
  };

  const saveFile = el('button', { class: 'choice', type: 'button' }, [t('backup.save')]);
  saveFile.addEventListener('click', () => {
    void hooks.onBackup().then((result) => {
      if (result === 'shared' || result === 'downloaded') {
        markBackedUp(Date.now());
        if (backupState) showBackup({ ...backupState, last: Date.now(), due: false });
        tell(t('backup.saved'), 'ok');
      } else tell(t(result === 'cancelled' ? 'backup.cancelled' : 'backup.failed'), 'warn');
    });
  });

  // The file picker is a hidden input opened by a real button, so it looks
  // and focuses like every other choice.
  const picker = el('input', { type: 'file', accept: '.txt,text/plain', hidden: true });
  const loadFile = el('button', { class: 'choice', type: 'button' }, [t('backup.load')]);
  loadFile.addEventListener('click', () => picker.click());

  // What a chosen file holds, waiting for the hold to restore it.
  let pending: { slot: SlotNo; save: SaveData }[] = [];
  const restore = holdButton('restoreBackup', () => {
    if (pending.length === 0) return;
    const saves = pending;
    pending = [];
    restore.hidden = true;
    hooks.onRestore(saves);
  });
  restore.dataset.hold = 'true';
  restore.hidden = true;
  setText(restore.querySelector('.action__label') as HTMLElement, t('backup.restore'));

  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    picker.value = ''; // the same file can be chosen again
    pending = [];
    restore.hidden = true;
    if (!file) return;
    readBackupFile(file).then(
      (text) => {
        const found = readBackupText(text);
        if (found.length === 0) return tell(t('backup.fileNone'), 'warn');
        // A file holding one bare code: it goes in the paste box, like a pasted code.
        const bare = found.find((f) => f.slot === null);
        if (found.length === 1 && bare) {
          box.value = bare.code;
          return tell(t('backup.fileCode'), 'ok');
        }
        const saves: { slot: SlotNo; save: SaveData }[] = [];
        for (const { slot, code } of found) {
          if (slot === null || saves.some((s) => s.slot === slot)) continue;
          try {
            saves.push({ slot, save: decodeSaveCode(code) });
          } catch (err) {
            const why = err instanceof SaveCodeError ? err.message : t('save.error.invalid');
            return tell(t('backup.fileBad', { n: slot, why }), 'warn');
          }
        }
        if (saves.length === 0) return tell(t('backup.fileNone'), 'warn');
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
        pending = saves;
        restore.hidden = false;
        tell(t('backup.fileHolds', { slots }), 'ok');
      },
      (err: unknown) => tell(err instanceof Error ? err.message : t('backup.fileNone'), 'warn'),
    );
  });

  const backupRoot = el('div', { class: 'choices savecode', role: 'group', 'aria-label': t('backup.title') }, [
    el('span', { class: 'choices__label' }, [t('backup.title')]),
    el('p', { class: 'overlay__fine' }, [t('backup.note')]),
    backupStatus,
    keptStatus,
    saveFile,
    loadFile,
    picker,
    restore,
    fileStatus,
  ]);

  return {
    root,
    backupRoot,
    reminder,
    showBackup,
    restored() {
      tell(t('backup.restored'), 'ok');
    },
    loaded(session) {
      const fmt = formatter(session.settings.units);
      const depth = `${fmt.depth.value(session.tour.holeDepthFt)} ${fmt.depth.unit}`;
      say(t('pause.saveLoaded', { well: wellName(getWell(session.tour.wellId)), depth }), 'ok');
    },
  };
}
