// The trend tracks beside the window in the computer cab: hook load, pump
// pressure, pit and gas standing side by side, time running down from now at
// the top to half an hour ago at the bottom, the way a rig's trend screen
// shows them. A connection shows as a notch across hook load and pressure; a
// kick shows as the pit and gas lines leaning right together.
//
// It draws what the TrendRecorder (src/ui/trends.ts) kept; it never reads or
// changes the sim. The gauges carry the same readings for screen readers, so
// this panel is hidden from them.

import { el, setData, setAttr, setText, svg } from './dom';
import { columnPoints, trendRange, TREND_SAMPLES, TREND_STEP_S, type TrendRecorder } from './trends';

export type TrackLevel = 'off' | 'warn' | 'danger';

export interface TrackSpec {
  /** The reading's id in the TrendRecorder. */
  id: string;
  label: string;
}

export interface TrendPanel {
  root: HTMLElement;
  /** The reading in the track's head, and its colour. */
  show(id: string, text: string, unit: string, level: TrackLevel): void;
  /** Redraws every track; `least` gives each reading's narrowest scale. */
  draw(recorder: TrendRecorder, least: Readonly<Record<string, number>>): void;
}

// Each plot's drawing box: 100 across, 300 down (stretched to fit).
const W = 100;
const H = 300;
/** A faint line across the tracks every this many minutes. */
const GRID_MIN = 5;

export function createTrendPanel(o: { title: string; now: string; span: string; tracks: readonly TrackSpec[] }): TrendPanel {
  const spanMin = (TREND_SAMPLES - 1) * TREND_STEP_S / 60;
  const grid: SVGElement[] = [];
  for (let m = GRID_MIN; m < spanMin; m += GRID_MIN) {
    const y = ((m / spanMin) * H).toFixed(1);
    grid.push(svg('line', { class: 'trends__grid', x1: 0, y1: y, x2: W, y2: y }));
  }

  const heads: HTMLElement[] = [];
  const plots: SVGElement[] = [];
  const parts = new Map<string, { track: HTMLElement[]; value: HTMLElement; unit: HTMLElement; line: SVGElement }>();
  for (const spec of o.tracks) {
    const value = el('span', { class: 'trends__value' });
    const unit = el('span', { class: 'trends__unit' });
    const head = el('div', { class: 'trends__head', 'data-track': spec.id }, [
      el('span', { class: 'trends__label' }, [spec.label]),
      value,
      unit,
    ]);
    const line = svg('polyline', { class: 'trends__line', points: '' });
    const plot = svg(
      'svg',
      { class: 'trends__plot', 'data-track': spec.id, viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' },
      [...grid.map((g) => g.cloneNode() as SVGElement), line],
    );
    heads.push(head);
    plots.push(plot);
    parts.set(spec.id, { track: [head, plot as unknown as HTMLElement], value, unit, line });
  }

  // The time scale down the left: now at the top, the oldest at the bottom.
  const axis = el('div', { class: 'trends__axis' }, [
    el('span', {}, [o.now]),
    el('span', {}, [o.span]),
  ]);
  const root = el('section', { class: 'trends', 'aria-hidden': 'true' }, [
    el('h2', { class: 'trends__title' }, [o.title]),
    el('span', { class: 'trends__corner' }),
    ...heads,
    axis,
    ...plots,
  ]);
  root.style.setProperty('--tracks', String(o.tracks.length));

  return {
    root,
    show(id, text, unit, level) {
      const p = parts.get(id);
      if (!p) return;
      setText(p.value, text);
      setText(p.unit, unit);
      for (const part of p.track) setData(part, 'level', level);
    },
    draw(recorder, least) {
      for (const [id, p] of parts) {
        const samples = recorder.get(id);
        const [lo, hi] = trendRange(samples, least[id] ?? 1);
        setAttr(p.line, 'points', columnPoints(samples, lo, hi, W, H));
      }
    },
  };
}
