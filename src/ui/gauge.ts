// A round gauge: a cream face with a 270° arc, a seven-segment value and a
// label. The arc fills with the reading; its colour follows the meaning
// (white normal, amber warning, red danger). Tap it to put its helper line
// under the gauges.

import { el, setAttr, setData, setText, svg } from './dom';

export type Level = 'off' | 'warn' | 'danger';

export interface GaugeOptions {
  id: string;
  label: string;
  /** Reading range shown by the arc. */
  min: number;
  max: number;
  /** Where the arc starts filling from (0 for most, the middle for pit gain). */
  origin?: number;
  onSelect: (id: string) => void;
}

export interface Gauge {
  root: HTMLButtonElement;
  /** value: number for the arc; text: what the face shows; unit: under it. */
  show(value: number, text: string, unit: string, level: Level, spoken: string): void;
  /** Marks a band on the arc (the ECD gauge's safe window). */
  band(from: number | null, to: number | null): void;
  setSelected(selected: boolean): void;
}

// Arc geometry: a circle of radius 40 in a 100 x 100 box, 270° open at the bottom.
const R = 40;
const CIRC = 2 * Math.PI * R;
const ARC = CIRC * 0.75;

export function createGauge(o: GaugeOptions): Gauge {
  const track = svg('circle', { class: 'gauge__track', cx: 50, cy: 50, r: R });
  const bandArc = svg('circle', { class: 'gauge__band', cx: 50, cy: 50, r: R });
  const fill = svg('circle', { class: 'gauge__fill', cx: 50, cy: 50, r: R });
  for (const c of [track, bandArc, fill]) c.setAttribute('transform', 'rotate(135 50 50)');
  track.setAttribute('stroke-dasharray', `${ARC} ${CIRC}`);
  const dial = svg('svg', { class: 'gauge__dial', viewBox: '0 0 100 100', 'aria-hidden': 'true' }, [
    track,
    bandArc,
    fill,
  ]);
  const value = el('span', { class: 'gauge__value' });
  const unit = el('span', { class: 'gauge__unit' });
  const face = el('span', { class: 'gauge__face' }, [dial, value, unit]);
  const label = el('span', { class: 'gauge__label' }, [o.label]);
  const root = el('button', { class: 'gauge', type: 'button', 'data-gauge': o.id }, [face, label]);
  root.addEventListener('click', () => o.onSelect(o.id));

  const span = o.max - o.min;
  const toFrac = (x: number): number => Math.min(1, Math.max(0, (x - o.min) / span));
  const originFrac = toFrac(o.origin ?? o.min);

  return {
    root,
    show(v, text, u, level, spoken) {
      setText(value, text);
      setText(unit, u);
      setData(root, 'level', level);
      setAttr(root, 'aria-label', spoken);
      // Fill from the origin to the value, whichever side it's on.
      const f = toFrac(v);
      const start = Math.min(f, originFrac);
      const length = Math.abs(f - originFrac) * ARC;
      setAttr(fill, 'stroke-dasharray', `0 ${(start * ARC).toFixed(2)} ${length.toFixed(2)} ${CIRC}`);
    },
    band(from, to) {
      if (from === null || to === null || to <= from) {
        setAttr(bandArc, 'stroke-dasharray', `0 ${CIRC}`);
        return;
      }
      const a = toFrac(from);
      const b = toFrac(to);
      setAttr(bandArc, 'stroke-dasharray', `0 ${(a * ARC).toFixed(2)} ${((b - a) * ARC).toFixed(2)} ${CIRC}`);
    },
    setSelected(selected) {
      setAttr(root, 'aria-pressed', selected ? 'true' : 'false');
    },
  };
}
