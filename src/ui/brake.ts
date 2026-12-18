// The brake handle: the driller's left hand in the landscape cab (milestone 9).
//
// Down is the brake set; lift it and the drum lets the block down, faster the
// higher it goes (src/sim/hookload.ts). It moves the way a hand moves it:
// grab anywhere and drag, and the handle follows the finger from where it
// was, never jumping to it, so a touch can't drop the block on bottom. The
// keyboard steps it finely (arrows) or in big steps (Page Up, Page Down);
// Home sets it. Set brake, under it, sets the brake at once.
//
// The readout above says how fast the block is coming down.

import { el, setAttr, setData, setText } from './dom';

export interface BrakeOptions {
  /** Short label under the handle. */
  label: string;
  /** Long label for screen readers. */
  longLabel: string;
  /** The Set brake button's words. */
  setLabel: string;
  /** The marks at the ends of the slot. */
  offMark: string;
  setMark: string;
  onChange: (value: number) => void;
}

export interface Brake {
  root: HTMLElement;
  /** Moves the handle without telling onChange (a loaded tour, a shut-in). */
  set(value: number): void;
  /** The feed readout above and what a screen reader hears. */
  show(readout: string, spoken: string): void;
  setDisabled(disabled: boolean, note?: string): void;
}

/** Arrow-key steps across the whole slot: fine enough to hold a drilling rate. */
const STEPS = 100;

export function createBrake(o: BrakeOptions): Brake {
  let value = 0;
  let disabled = false;

  const readout = el('span', { class: 'brake__readout', 'aria-hidden': 'true' });
  const fill = el('span', { class: 'brake__fill' });
  const grip = el('span', { class: 'brake__grip' });
  const slot = el(
    'div',
    {
      class: 'brake__slot',
      role: 'slider',
      tabindex: 0,
      id: 'brake-handle',
      'aria-label': o.longLabel,
      'aria-orientation': 'vertical',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
    },
    [
      el('span', { class: 'brake__mark brake__mark--off', 'aria-hidden': 'true' }, [o.offMark]),
      el('span', { class: 'brake__mark brake__mark--set', 'aria-hidden': 'true' }, [o.setMark]),
      fill,
      grip,
    ],
  );
  const setButton = el('button', { class: 'brake__set', type: 'button' }, [o.setLabel]);
  const label = el('span', { class: 'brake__label' }, [o.label]);
  const root = el('div', { class: 'brake' }, [readout, slot, label, setButton]);

  function draw(): void {
    // The CSS turns --brake into the grip's travel and the fill's height.
    slot.style.setProperty('--brake', value.toFixed(4));
    setAttr(slot, 'aria-valuenow', String(Math.round(value * 100)));
  }

  function change(next: number): void {
    const v = Math.min(1, Math.max(0, next));
    if (v === value) return;
    value = v;
    draw();
    o.onChange(value);
  }

  // Relative drag: the handle moves by however far the finger moves.
  let grabY = 0;
  let grabValue = 0;
  slot.addEventListener('pointerdown', (e) => {
    if (disabled) return;
    slot.setPointerCapture(e.pointerId);
    slot.focus({ preventScroll: true });
    grabY = e.clientY;
    grabValue = value;
    e.preventDefault();
  });
  slot.addEventListener('pointermove', (e) => {
    if (disabled || !slot.hasPointerCapture(e.pointerId)) return;
    const height = Math.max(1, slot.getBoundingClientRect().height);
    change(grabValue + (grabY - e.clientY) / height);
  });

  slot.addEventListener('keydown', (e) => {
    if (disabled) return;
    const step = 1 / STEPS;
    const moves: Record<string, number> = {
      ArrowUp: value + step,
      ArrowRight: value + step,
      ArrowDown: value - step,
      ArrowLeft: value - step,
      PageUp: value + step * 10,
      PageDown: value - step * 10,
      Home: 0,
      End: 1,
    };
    const next = moves[e.key];
    if (next === undefined) return;
    e.preventDefault();
    change(next);
  });
  setButton.addEventListener('click', () => {
    if (!disabled) change(0);
  });

  draw();

  return {
    root,
    set(v) {
      value = Math.min(1, Math.max(0, v));
      draw();
    },
    show(text, spoken) {
      setText(readout, text);
      setAttr(slot, 'aria-valuetext', spoken);
    },
    setDisabled(d, note) {
      disabled = d;
      setData(root, 'disabled', d ? 'true' : 'false');
      setAttr(slot, 'aria-disabled', d ? 'true' : null);
      setButton.disabled = d;
      if (d && note) setText(readout, note);
    },
  };
}
