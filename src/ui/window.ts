// The cab window, drawn flat until the 3D cab arrives (milestone 3).
//
// Two views: Rig (the derrick under floodlights through the glass) and Hole
// (the rock column with the casing shoe and the bit, plus the mud window:
// each layer's pore-to-fracture band and the pressure in the hole). The wall
// clock and the rig state sit on top.

import { t } from '../data/strings';
import { RIGS, layerAt } from '../sim/data';
import { getWell, type TourState } from '../sim/tour';
import { el, setAttr, setData, setText, svg } from './dom';

/** The words the window shows, already in the player's units. */
export interface CabWindowLabels {
  clock: string;
  mode: string;
  crewClock: boolean;
  hole: { bit: string; ecd: string; shoe: string; casingPoint: string | null; pore: string; frac: string };
}

export interface CabWindow {
  root: HTMLElement;
  /** The corner slots for the pause and speed buttons. */
  corners: { left: HTMLElement; right: HTMLElement };
  update(state: TourState, view: 'rig' | 'hole', labels: CabWindowLabels): void;
}

// Hole view chart. x runs from 8 to 15 ppg; y is depth in feet, and the
// view box slides down with the bit, showing HOLE_SPAN_FT of hole: a little
// above the bit and more below it, so the rock ahead is always in sight.
const PPG_MIN = 8;
const PPG_MAX = 15;
const W = 200;
const H = 100;
const COLUMN = 36; // width of the rock column on the left
const HOLE_SPAN_FT = 1500;
const HOLE_ABOVE_FT = 650; // keeps the bit row clear of the clock chips

/** Where the Hole view's window starts, in feet, for a bit at `depthFt`. */
export function holeViewTopFt(depthFt: number, tdFt: number): number {
  const deepest = Math.max(0, tdFt - HOLE_SPAN_FT);
  return Math.min(Math.max(0, depthFt - HOLE_ABOVE_FT), deepest);
}

const xOf = (ppg: number): number =>
  COLUMN + ((Math.min(PPG_MAX, Math.max(PPG_MIN, ppg)) - PPG_MIN) / (PPG_MAX - PPG_MIN)) * (W - COLUMN);

export function createCabWindow(onView: (view: 'rig' | 'hole') => void): CabWindow {
  // Rig view: a night sky, the derrick, floodlight glow, the rig floor.
  const rig = svg('svg', {
    class: 'cab__rig',
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: 'xMidYMax slice',
    role: 'img',
    'aria-label': t('window.rigAlt'),
  });
  rig.append(
    svg('rect', { class: 'cab__sky', x: 0, y: 0, width: W, height: H }),
    svg('ellipse', { class: 'cab__glow', cx: 100, cy: 78, rx: 70, ry: 26 }),
    // Derrick legs and bracing.
    svg('path', {
      class: 'cab__derrick',
      d: 'M84 84 L96 10 L104 10 L116 84 M88 60 L112 60 M91 40 L109 40 M93 25 L107 25 M88 60 L109 40 M112 60 L91 40 M91 40 L107 25 M109 40 L93 25',
    }),
    svg('rect', { class: 'cab__crown', x: 94, y: 7, width: 12, height: 4 }),
    svg('line', { class: 'cab__line', x1: 100, y1: 11, x2: 100, y2: 66 }),
    svg('rect', { class: 'cab__block', x: 97, y: 50, width: 6, height: 7 }),
    svg('rect', { class: 'cab__floor', x: 60, y: 82, width: 80, height: 5 }),
    svg('rect', { class: 'cab__ground', x: 0, y: 87, width: W, height: H - 87 }),
  );
  const block = rig.querySelector('.cab__block') as SVGRectElement;

  // Hole view. Drawn once per well in feet; update() only slides the view box.
  const hole = svg('svg', {
    class: 'cab__hole',
    viewBox: `0 0 ${W} ${HOLE_SPAN_FT}`,
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
  });
  const layersGroup = svg('g');
  const drilled = svg('rect', { class: 'cab__drilled', x: COLUMN / 2 - 3, y: 0, width: 6, height: 0 });
  const shoe = svg('line', { class: 'cab__shoe', x1: 0, x2: W });
  // The next planned casing point, dashed until the casing is set.
  const casingPlan = svg('line', { class: 'cab__shoe cab__shoe--plan', x1: 0, x2: W });
  const ecdAbove = svg('line', { class: 'cab__ecd' });
  const ecdAhead = svg('line', { class: 'cab__ecd cab__ecd--ahead' });
  const bitRow = svg('line', { class: 'cab__bitrow', x1: 0, x2: W });
  const bit = svg('path', { class: 'cab__bitmark' });
  hole.append(layersGroup, drilled, shoe, casingPlan, bitRow, ecdAbove, ecdAhead, bit);

  // Labels are HTML on top of the chart, so text never stretches.
  const holeLabels = el('div', { class: 'cab__labels' });
  const bitLabel = el('span', { class: 'cab__label cab__label--bit' });
  const ecdLabel = el('span', { class: 'cab__label cab__label--ecd' });
  const shoeLabel = el('span', { class: 'cab__label cab__label--shoe' });
  const planLabel = el('span', { class: 'cab__label cab__label--shoe' });
  const poreLabel = el('span', { class: 'cab__label cab__label--pore' });
  const fracLabel = el('span', { class: 'cab__label cab__label--frac' });
  holeLabels.append(shoeLabel, planLabel, poreLabel, fracLabel, bitLabel, ecdLabel);
  const holeView = el('div', { class: 'cab__holeview', role: 'img', 'aria-label': t('window.holeAlt') }, [
    hole,
    holeLabels,
  ]);
  let builtFor = '';

  const clockChip = el('span', { class: 'chip chip--clock' });
  const modeChip = el('span', { class: 'chip chip--mode' });
  const crewChip = el('span', { class: 'chip chip--crew', hidden: true }, [t('clock.crew')]);
  const top = el('div', { class: 'cab__top' }, [clockChip, crewChip, modeChip]);

  const tabRig = el('button', { class: 'tab', type: 'button', 'aria-pressed': 'true' }, [t('window.rig')]);
  const tabHole = el('button', { class: 'tab', type: 'button', 'aria-pressed': 'false' }, [t('window.hole')]);
  tabRig.addEventListener('click', () => onView('rig'));
  tabHole.addEventListener('click', () => onView('hole'));
  const left = el('div', { class: 'cab__corner' });
  const right = el('div', { class: 'cab__corner' });
  const tabs = el('div', { class: 'cab__tabs', role: 'group', 'aria-label': t('window.views') }, [tabRig, tabHole]);
  const bottom = el('div', { class: 'cab__bottom' }, [left, tabs, right]);

  const root = el('section', { class: 'cab', 'aria-label': t('window.views') }, [rig, holeView, top, bottom]);

  // How far down the clock chips reach, in px, kept up to date as the window
  // or the text size changes. A label that sits above its line hides when it
  // would run under the chips (the line itself always shows).
  let chipsBottomPx = 0;
  let viewHeightPx = 0;
  let labelHeightPx = 0;
  if (typeof ResizeObserver !== 'undefined') {
    const measure = (): void => {
      const box = holeView.getBoundingClientRect();
      chipsBottomPx = top.getBoundingClientRect().bottom - box.top;
      viewHeightPx = box.height;
      // One line of label text: font size times the 1.2 line height in style.css.
      labelHeightPx = parseFloat(getComputedStyle(bitLabel).fontSize) * 1.2;
    };
    const watcher = new ResizeObserver(measure);
    watcher.observe(holeView);
    watcher.observe(top);
  }
  /** Hides a label placed above its line if it would run under the chips. */
  function keepClearOfChips(label: HTMLElement): void {
    if (label.hidden || viewHeightPx <= 0) return;
    const linePx = (parseFloat(label.style.top) / 100) * viewHeightPx;
    // The label sits 115% of its own height above its line (see .cab__label--bit).
    if (linePx - labelHeightPx * 1.15 < chipsBottomPx) label.hidden = true;
  }

  function buildHole(state: TourState): void {
    const well = getWell(state.wellId);
    layersGroup.replaceChildren();
    for (const layer of well.layers) {
      if (layer.topFt >= well.tdFt) continue;
      const y = layer.topFt;
      const height = Math.min(layer.baseFt, well.tdFt) - y;
      const pore = xOf(layer.porePpg);
      const frac = xOf(layer.fracPpg);
      layersGroup.append(
        svg('rect', { class: `cab__rock cab__rock--${layer.rock}`, x: 0, y, width: COLUMN, height }),
        // Lighter than pore pressure: the formation pushes in (kick side).
        svg('rect', { class: 'cab__zone cab__zone--kick', x: COLUMN, y, width: pore - COLUMN, height }),
        // Between pore and fracture pressure: the safe mud window.
        svg('rect', { class: 'cab__band', x: pore, y, width: Math.max(0, frac - pore), height }),
        // Heavier than fracture pressure: the rock breaks and takes mud (loss side).
        svg('rect', { class: 'cab__zone cab__zone--loss', x: frac, y, width: W - frac, height }),
        svg('line', { class: 'cab__layerline', x1: 0, x2: W, y1: y, y2: y }),
      );
    }
    builtFor = state.wellId;
  }

  /** Puts an HTML label at a depth (ft) and, optionally, a chart x. */
  function place(label: HTMLElement, topFt: number, ft: number, x?: number): void {
    const pct = ((ft - topFt) / HOLE_SPAN_FT) * 100;
    label.hidden = pct < 0 || pct > 100;
    label.style.top = `${pct.toFixed(2)}%`;
    if (x !== undefined) label.style.left = `${((x / W) * 100).toFixed(2)}%`;
  }

  return {
    root,
    corners: { left, right },
    update(state, view, labels) {
      setText(clockChip, labels.clock);
      setText(modeChip, labels.mode);
      crewChip.hidden = !labels.crewClock;
      setData(root, 'view', view);
      setAttr(tabRig, 'aria-pressed', view === 'rig' ? 'true' : 'false');
      setAttr(tabHole, 'aria-pressed', view === 'hole' ? 'true' : 'false');
      const well = getWell(state.wellId);

      if (view === 'rig') {
        // The travelling block rides down as the stand is drilled down.
        const standFt = RIGS[well.rig].standFt;
        const done = ((state.holeDepthFt - well.startDepthFt) % standFt) / standFt;
        setAttr(block, 'y', (20 + done * 40).toFixed(1));
        return;
      }
      if (builtFor !== state.wellId) buildHole(state);
      const depth = state.holeDepthFt;
      const topFt = holeViewTopFt(depth, well.tdFt);
      setAttr(hole, 'viewBox', `0 ${topFt.toFixed(1)} ${W} ${HOLE_SPAN_FT}`);
      setAttr(drilled, 'height', depth.toFixed(1));
      const tip = HOLE_SPAN_FT * 0.04;
      setAttr(bit, 'd', `M${COLUMN / 2 - 7} ${depth - tip} L${COLUMN / 2 + 7} ${depth - tip} L${COLUMN / 2} ${depth} Z`);
      setAttr(bitRow, 'y1', depth.toFixed(1));
      setAttr(bitRow, 'y2', depth.toFixed(1));
      // The pressure in the hole: solid down to the bit, dashed ahead of it
      // (what the rock ahead would see with the mud as it is now).
      const ex = xOf(state.live.wellborePpg).toFixed(2);
      for (const line of [ecdAbove, ecdAhead]) {
        setAttr(line, 'x1', ex);
        setAttr(line, 'x2', ex);
      }
      setAttr(ecdAbove, 'y1', topFt.toFixed(1));
      setAttr(ecdAbove, 'y2', depth.toFixed(1));
      setAttr(ecdAhead, 'y1', depth.toFixed(1));
      setAttr(ecdAhead, 'y2', (topFt + HOLE_SPAN_FT).toFixed(1));

      const layer = layerAt(well, depth);
      setText(bitLabel, labels.hole.bit);
      setText(ecdLabel, labels.hole.ecd);
      setText(shoeLabel, labels.hole.shoe);
      setText(poreLabel, labels.hole.pore);
      setText(fracLabel, labels.hole.frac);
      place(bitLabel, topFt, depth, COLUMN);
      place(ecdLabel, topFt, depth, xOf(state.live.wellborePpg));
      // The shoe moves down each time casing is set.
      const shoeFt = state.shoe.ft;
      setAttr(shoe, 'y1', String(shoeFt));
      setAttr(shoe, 'y2', String(shoeFt));
      place(shoeLabel, topFt, shoeFt, COLUMN);
      // Near the bit a label would sit on the bit label: the line stays.
      if (Math.abs(shoeFt - depth) < HOLE_SPAN_FT * 0.12) shoeLabel.hidden = true;
      const planFt = well.casingPoints[state.casing.next];
      casingPlan.style.display = planFt === undefined ? 'none' : '';
      setText(planLabel, labels.hole.casingPoint ?? '');
      if (planFt === undefined) planLabel.hidden = true;
      else {
        setAttr(casingPlan, 'y1', String(planFt));
        setAttr(casingPlan, 'y2', String(planFt));
        place(planLabel, topFt, planFt, COLUMN);
        if (Math.abs(planFt - depth) < HOLE_SPAN_FT * 0.12) planLabel.hidden = true;
      }
      for (const label of [bitLabel, shoeLabel, planLabel]) keepClearOfChips(label);
      place(poreLabel, topFt, depth, xOf(layer.porePpg));
      place(fracLabel, topFt, depth, xOf(layer.fracPpg));
    },
  };
}
