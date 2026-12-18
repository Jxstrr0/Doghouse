// The player's own kill sheet, from Senior driller (rules page
// docs/rules/COLDSPRING.md, section 6; plan v2: "filled in by the player
// from Senior driller").
//
// Four boxes on the open kill sheet: kill mud, ICP, FCP and strokes to the
// bit, typed in the player's units. "Check the sheet" hands the numbers to
// the screen (src/ui/screen.ts), which reads them back into oilfield units
// and asks the sim to check them (checkKillSheet in src/sim/tour.ts). Each
// line is then marked Right, or Not right with its formula. Marks are words
// first; the amber edge on a wrong box is extra, never the only sign.
//
// What the player typed lives here only: it isn't saved and the sim never
// sees it until they press Check.

import { t } from '../data/strings';
import { el, setAttr, setData, setText } from './dom';
import type { KillFormView } from './view';

type Line = keyof KillFormView['lines'];
const LINES: readonly Line[] = ['kmw', 'icp', 'fcp', 'toBit'];

/** Right or wrong for each line, as the sim marked it (null when there was no sheet to check). */
export type FormMarks = Record<Line, boolean> | null;

export interface KillForm {
  root: HTMLElement;
  update(form: KillFormView | null): void;
}

export function createKillForm(onCheck: (typed: Record<Line, string>) => FormMarks): KillForm {
  const parts = LINES.map((line) => {
    const id = `kill-form-${line}`;
    const input = el('input', {
      class: 'kill-form__input',
      id,
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      enterkeyhint: line === 'toBit' ? 'done' : 'next',
      'aria-describedby': `${id}-mark`,
    });
    const label = el('label', { class: 'kill-form__label', for: id });
    const unit = el('span', { class: 'kill-form__unit', 'aria-hidden': 'true' });
    const mark = el('p', { class: 'kill-form__mark', id: `${id}-mark`, hidden: true });
    const row = el('div', { class: 'kill-form__line' }, [label, el('span', { class: 'kill-form__field' }, [input, unit]), mark]);
    return { line, input, label, unit, mark, row };
  });
  const check = el('button', { class: 'kill-form__check', type: 'submit' }, [t('kill.form.check')]);
  const result = el('p', { class: 'kill-form__result', role: 'status' });
  const root = el('form', { class: 'kill-form', novalidate: true, hidden: true }, [
    el('h3', { class: 'kill-form__title' }, [t('kill.form.title')]),
    ...parts.map((p) => p.row),
    check,
    result,
  ]);

  let shown: KillFormView | null = null;
  let sheetId: number | null = null;

  const clearMark = (p: (typeof parts)[number]): void => {
    p.mark.hidden = true;
    setText(p.mark, '');
    setData(p.row, 'mark', 'none');
    setAttr(p.input, 'aria-invalid', null);
  };

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!shown || shown.checked) return;
    const typed = Object.fromEntries(parts.map((p) => [p.line, p.input.value])) as Record<Line, string>;
    const marks = onCheck(typed);
    if (!marks) return;
    for (const p of parts) {
      const right = marks[p.line];
      const blank = p.input.value.trim() === '';
      p.mark.hidden = false;
      setText(p.mark, right ? t('kill.form.right') : t(blank ? 'kill.form.blank' : 'kill.form.wrong', { formula: shown.lines[p.line].formula }));
      setData(p.row, 'mark', right ? 'right' : 'wrong');
      setAttr(p.input, 'aria-invalid', right ? null : 'true');
    }
    // Back to the first line that needs work, so a keyboard or screen reader lands on it.
    parts.find((p) => !marks[p.line])?.input.focus();
  });
  // Typing in a box clears its old mark: it's a new answer now.
  for (const p of parts) p.input.addEventListener('input', () => clearMark(p));

  return {
    root,
    update(form) {
      shown = form;
      root.hidden = form === null;
      if (!form) return;
      if (form.sheetId !== sheetId) {
        // A new kill sheet: start blank.
        sheetId = form.sheetId;
        for (const p of parts) {
          p.input.value = '';
          clearMark(p);
        }
      }
      for (const p of parts) {
        const line = form.lines[p.line];
        setText(p.label, line.label);
        setText(p.unit, line.unit);
        setAttr(p.input, 'inputmode', line.decimal ? 'decimal' : 'numeric');
        p.input.readOnly = form.checked;
      }
      check.hidden = form.checked;
      setText(result, form.checked ? t('kill.form.allRight') : '');
    },
  };
}
