// The weight indicator: the big dial on the driller's console (milestone 9).
//
// The needle is the hook load, everything hanging from the block. A pointer
// on the rim marks the off-bottom weight (the block and the string, turning
// clear of bottom). Let the block down and the needle falls back from that
// pointer: the gap between them, shaded, is the weight on the bit, and the
// big digits in the middle say it. The red tick at the top of the scale is
// the rig's hook load limit.
//
// The scale runs from 0 to the rig's hook load, so the same dial reads a
// single's 150 klb or a double's 350.

import { el, setAttr, setData, setText, svg } from './dom';

export interface WeightView {
  /** Hook load, off-bottom weight and the scale's top, klb (positions only). */
  hookKlb: number;
  offBottomKlb: number;
  maxKlb: number;
  /** Weight on bit, in the player's units. */
  wob: string;
  /** The line under the digits: the unit and the hook load ("klb · hook 76"). */
  hook: string;
  /** The hook load alone and its unit, for the computer cab's trend track. */
  hookValue: string;
  unit: string;
  /** 'warn' past the bit's top weight. */
  level: 'off' | 'warn' | 'danger';
  spoken: string;
}

export interface WeightIndicator {
  root: HTMLElement;
  show(v: WeightView): void;
}

// A 270° scale open at the bottom, as the round gauges have, on a 100 x 100 box.
const CX = 50;
const CY = 50;
const R = 41;
const START = 135; // degrees, clockwise from +x: the scale's zero at the lower left
const SWEEP = 270;

function polar(r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
}

function arcPath(r: number, fromDeg: number, toDeg: number): string {
  const [x0, y0] = polar(r, fromDeg);
  const [x1, y1] = polar(r, toDeg);
  const large = Math.abs(toDeg - fromDeg) > 180 ? 1 : 0;
  const sweep = toDeg > fromDeg ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} ${sweep} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function createWeightIndicator(label: string, caption: string): WeightIndicator {
  const ticks: SVGElement[] = [];
  for (let i = 0; i <= 10; i++) {
    const deg = START + (SWEEP * i) / 10;
    const [x0, y0] = polar(R + 3, deg);
    const [x1, y1] = polar(i % 5 === 0 ? R - 5 : R - 2, deg);
    ticks.push(svg('line', { class: 'weight__tick', x1: x0.toFixed(2), y1: y0.toFixed(2), x2: x1.toFixed(2), y2: y1.toFixed(2) }));
  }
  const [lx0, ly0] = polar(R + 3, START + SWEEP);
  const [lx1, ly1] = polar(R - 6, START + SWEEP);
  const limit = svg('line', { class: 'weight__limit', x1: lx0.toFixed(2), y1: ly0.toFixed(2), x2: lx1.toFixed(2), y2: ly1.toFixed(2) });
  const track = svg('path', { class: 'weight__track', d: arcPath(R, START, START + SWEEP) });
  const wobArc = svg('path', { class: 'weight__wob', d: '' });
  const pointer = svg('path', { class: 'weight__pointer', d: '' });
  const needle = svg('line', { class: 'weight__needle', x1: CX, y1: CY, x2: CX, y2: CY - R + 6 });
  const hub = svg('circle', { class: 'weight__hub', cx: CX, cy: CY, r: 3.5 });
  const dial = svg('svg', { class: 'weight__dial', viewBox: '0 0 100 100', 'aria-hidden': 'true' }, [
    track,
    wobArc,
    ...ticks,
    limit,
    pointer,
    needle,
    hub,
  ]);
  const wobLabel = el('span', { class: 'weight__caption' }, [caption]);
  const wob = el('span', { class: 'weight__value' });
  const hook = el('span', { class: 'weight__hook' });
  const face = el('span', { class: 'weight__face' }, [dial, wobLabel, el('span', { class: 'weight__readings' }, [wob, hook])]);
  const root = el('div', { class: 'weight', role: 'img' }, [face, el('span', { class: 'weight__label' }, [label])]);

  return {
    root,
    show(v) {
      const max = Math.max(1, v.maxKlb);
      const deg = (klb: number): number => START + SWEEP * Math.min(1.04, Math.max(0, klb / max));
      const hookDeg = deg(v.hookKlb);
      const refDeg = deg(v.offBottomKlb);
      setAttr(needle, 'transform', `rotate(${(hookDeg + 90).toFixed(1)} ${CX} ${CY})`);
      // The off-bottom pointer: a small triangle outside the scale.
      const [px, py] = polar(R + 1, refDeg);
      const [ax, ay] = polar(R + 8, refDeg - 5);
      const [bx, by] = polar(R + 8, refDeg + 5);
      setAttr(pointer, 'd', `M${px.toFixed(2)} ${py.toFixed(2)} L${ax.toFixed(2)} ${ay.toFixed(2)} L${bx.toFixed(2)} ${by.toFixed(2)} Z`);
      setAttr(wobArc, 'd', refDeg - hookDeg > 0.5 ? arcPath(R, hookDeg, refDeg) : '');
      setText(wob, v.wob);
      setText(hook, v.hook);
      setData(root, 'level', v.level);
      setAttr(root, 'aria-label', v.spoken);
    },
  };
}
