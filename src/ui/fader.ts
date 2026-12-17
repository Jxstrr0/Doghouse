// A vertical console fader, thumb-sized.
//
// Drag anywhere on the track (the thumb jumps to the finger), or use the
// keyboard: arrows step, Page Up and Page Down take big steps, Home and End
// go to the ends. Screen readers hear it as a slider with its value.

import { el, setAttr, setData, setText } from './dom';

export interface FaderOptions {
  id: string;
  /** Short label under the fader. */
  label: string;
  /** Long label for screen readers. */
  longLabel: string;
  /** Start position, 0 (bottom) to 1 (top). */
  value: number;
  /** Positions per arrow-key press. */
  steps: number;
  onChange: (value: number) => void;
}

export interface Fader {
  root: HTMLElement;
  /** Sets the position without telling onChange (for loading a save). */
  set(value: number): void;
  /** Updates the readout above the track and the screen-reader value. */
  show(readout: string, spoken: string): void;
  setDisabled(disabled: boolean, note?: string): void;
  value(): number;
}

export function createFader(o: FaderOptions): Fader {
  let value = clamp01(o.value);
  let disabled = false;

  const readout = el('span', { class: 'fader__readout', 'aria-hidden': 'true' });
  const fill = el('span', { class: 'fader__fill' });
  const thumb = el('span', { class: 'fader__thumb' });
  const track = el(
    'div',
    {
      class: 'fader__track',
      role: 'slider',
      tabindex: 0,
      id: `fader-${o.id}`,
      'aria-label': o.longLabel,
      'aria-orientation': 'vertical',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
    },
    [fill, thumb],
  );
  const label = el('span', { class: 'fader__label' }, [o.label]);
  const root = el('div', { class: 'fader', 'data-fader': o.id }, [readout, track, label]);

  function draw(): void {
    const pct = `${(value * 100).toFixed(2)}%`;
    fill.style.height = pct;
    thumb.style.bottom = pct;
    setAttr(track, 'aria-valuenow', String(Math.round(value * 100)));
  }

  function change(next: number): void {
    const v = clamp01(next);
    if (v === value) return;
    value = v;
    draw();
    o.onChange(value);
  }

  function fromPointer(e: PointerEvent): void {
    const box = track.getBoundingClientRect();
    change(1 - (e.clientY - box.top) / box.height);
  }

  track.addEventListener('pointerdown', (e) => {
    if (disabled) return;
    track.setPointerCapture(e.pointerId);
    track.focus({ preventScroll: true });
    fromPointer(e);
    e.preventDefault();
  });
  track.addEventListener('pointermove', (e) => {
    if (!disabled && track.hasPointerCapture(e.pointerId)) fromPointer(e);
  });

  track.addEventListener('keydown', (e) => {
    if (disabled) return;
    const step = 1 / o.steps;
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

  draw();

  return {
    root,
    set(v) {
      value = clamp01(v);
      draw();
    },
    show(text, spoken) {
      setText(readout, text);
      setAttr(track, 'aria-valuetext', spoken);
    },
    setDisabled(d, note) {
      disabled = d;
      setData(root, 'disabled', d ? 'true' : 'false');
      setAttr(track, 'aria-disabled', d ? 'true' : null);
      if (d && note) setText(readout, note);
    },
    value: () => value,
  };
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}
