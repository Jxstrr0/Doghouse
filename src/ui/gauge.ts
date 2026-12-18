// A gauge as a bar indicator, the way rig control screens draw one: the label
// and reading on top, and under them a bar with the safe range shaded grey and
// a pointer at the reading. A light fill runs from the gauge's origin to the
// pointer, so a pit gain grows out of the middle. The pointer and the reading
// follow the meaning (white normal, amber warning, red danger). Tap it to put
// its helper line under the gauges.

import { el, setAttr, setData, setText, svg } from './dom';
import { trendPoints } from './trends';

export type Level = 'off' | 'warn' | 'danger';

export interface GaugeOptions {
  id: string;
  label: string;
  /** Reading range shown by the bar. */
  min: number;
  max: number;
  /** Where the bar starts filling from (0 for most, the middle for pit gain). */
  origin?: number;
  onSelect: (id: string) => void;
}

export interface Gauge {
  root: HTMLButtonElement;
  /** value: where the pointer sits; text: the reading; unit: after it. */
  show(value: number, text: string, unit: string, level: Level, spoken: string): void;
  /** Draws the last half hour of readings faintly behind the gauge (src/ui/trends.ts). */
  trend(samples: readonly number[]): void;
  /** Shades the safe range on the bar (the ECD gauge's mud window). */
  band(from: number | null, to: number | null): void;
  setSelected(selected: boolean): void;
}

/** The bar's drawing box: 100 wide, so positions are percentages. */
const W = 100;
const H = 12;
/** The trend's drawing box, stretched over the whole gauge. */
const TREND_H = 40;

export function createGauge(o: GaugeOptions): Gauge {
  const track = svg('rect', { class: 'gauge__track', x: 0, y: 4, width: W, height: 4 });
  const bandRect = svg('rect', { class: 'gauge__band', x: 0, y: 1, width: 0, height: 10 });
  const fill = svg('rect', { class: 'gauge__fill', x: 0, y: 4, width: 0, height: 4 });
  const pointer = svg('rect', { class: 'gauge__pointer', x: 0, y: 0, width: 2.4, height: H });
  const bar = svg(
    'svg',
    { class: 'gauge__bar', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    [track, bandRect, fill, pointer],
  );
  const value = el('span', { class: 'gauge__value' });
  const unit = el('span', { class: 'gauge__unit' });
  const reading = el('span', { class: 'gauge__reading' }, [value, unit]);
  const label = el('span', { class: 'gauge__label' }, [o.label]);
  const head = el('span', { class: 'gauge__head' }, [label, reading]);
  // The trend: a faint line behind the label and reading, now on the right.
  const trendLine = svg('polyline', { class: 'gauge__trendline', points: '' });
  const trend = svg(
    'svg',
    { class: 'gauge__trend', viewBox: `0 0 ${W} ${TREND_H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    [trendLine],
  );
  const root = el('button', { class: 'gauge', type: 'button', 'data-gauge': o.id }, [trend, head, bar]);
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
      // Fill from the origin to the value, whichever side it's on; the
      // pointer sits on the value (kept inside the bar at either end).
      const f = toFrac(v);
      const start = Math.min(f, originFrac);
      setAttr(fill, 'x', (start * W).toFixed(2));
      setAttr(fill, 'width', (Math.abs(f - originFrac) * W).toFixed(2));
      setAttr(pointer, 'x', Math.min(W - 2.4, Math.max(0, f * W - 1.2)).toFixed(2));
    },
    trend(samples) {
      // Scaled to its own recent highs and lows, like a sparkline, so a slow
      // climb shows; but never to less than a twentieth of the gauge, so
      // ordinary wobble stays a nearly flat line.
      let lo = Math.min(...samples);
      let hi = Math.max(...samples);
      const least = span / 20;
      if (hi - lo < least) {
        const mid = (hi + lo) / 2;
        lo = mid - least / 2;
        hi = mid + least / 2;
      }
      setAttr(trendLine, 'points', trendPoints(samples, lo, hi, W, TREND_H));
    },
    band(from, to) {
      if (from === null || to === null || to <= from) {
        setAttr(bandRect, 'width', '0');
        return;
      }
      const lo = toFrac(from);
      const hi = toFrac(to);
      setAttr(bandRect, 'x', (lo * W).toFixed(2));
      setAttr(bandRect, 'width', ((hi - lo) * W).toFixed(2));
    },
    setSelected(selected) {
      setAttr(root, 'aria-pressed', selected ? 'true' : 'false');
    },
  };
}
