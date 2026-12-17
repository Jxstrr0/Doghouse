// The Save slots group on the pause card: three slots, each keeping its own
// tour. The slot being played is ticked; tapping another saves this tour into
// its slot first, then opens that one (an empty slot starts a new tour on the
// Next well). Main reads the slots (they're in IndexedDB, so it's async) and
// calls show() with what it found.

import { t } from '../data/strings';
import { wellName } from '../game/wellname';
import { SLOT_NUMBERS, type SlotNo, type SlotRecord } from '../game/save/slots';
import { el, setAttr, setText } from './dom';
import { formatter, type Units } from './format';

export interface SlotControls {
  root: HTMLElement;
  show(records: SlotRecord[], active: SlotNo, units: Units, now: number): void;
  /** A line under the slots (a switch that couldn't save), or null to clear it. */
  note(text: string | null): void;
}

/** "just now", "12 min ago", "3 hr ago", "2 days ago". */
export function agoText(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return t('slots.ago.now');
  if (min < 60) return t('slots.ago.min', { n: min });
  const hr = Math.floor(min / 60);
  if (hr < 24) return t('slots.ago.hr', { n: hr });
  return t('slots.ago.day', { n: Math.floor(hr / 24) });
}

export function createSlotControls(onPick: (slot: SlotNo) => void): SlotControls {
  const buttons = SLOT_NUMBERS.map((slot) => {
    const title = el('span', { class: 'slot__title' }, [t('slots.slot', { n: slot })]);
    const detail = el('span', { class: 'slot__detail' });
    const button = el('button', { class: 'choice slot', type: 'button', 'aria-pressed': 'false' }, [title, detail]);
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') !== 'true') onPick(slot);
    });
    return { slot, button, detail };
  });
  const status = el('p', { class: 'savecode__status', role: 'status', 'aria-live': 'polite', 'data-tone': 'warn' });
  const root = el('div', { class: 'choices slots', role: 'group', 'aria-label': t('slots.title'), hidden: true }, [
    el('span', { class: 'choices__label' }, [t('slots.title')]),
    ...buttons.map((b) => b.button),
    el('p', { class: 'overlay__fine' }, [t('slots.note')]),
    status,
  ]);

  return {
    root,
    show(records, active, units, now) {
      const fmt = formatter(units);
      for (const { slot, button, detail } of buttons) {
        const record = records.find((r) => r.slot === slot);
        let text = t('slots.empty');
        if (record) {
          const { tour } = record.save;
          const depth = `${fmt.depth.value(tour.holeDepthFt)} ${fmt.depth.unit}`;
          const where = t(tour.mode === 'done' ? 'slots.done' : 'slots.summary', {
            well: wellName(record.save.well),
            depth,
          });
          text = `${where} · ${slot === active ? t('slots.playing') : agoText(now - record.savedAt)}`;
        }
        setText(detail, text);
        setAttr(button, 'aria-pressed', slot === active ? 'true' : 'false');
      }
      root.hidden = false;
    },
    note(text) {
      setText(status, text ?? '');
    },
  };
}
