// The plan screen (plan v2, Plan screen): before spud the player picks the
// contract, the bit and where to set casing, and sees what that does to the
// mud window, kick tolerance, par time and profit.
//
//   presets      Default plan, No casing (on their own row, labelled)
//   mud window   the forecast from surface to TD: each layer's pore and
//                fracture pressure, pale edges for the forecast's possible
//                error, any possible transition zone, the surface shoe, the
//                planned mud for each section and a draggable casing marker
//   sections     each section's mud and kick tolerance
//   bit          PDC or tricone cards, price, trade-off and par
//   contract     the contracts this well offers, with profit at par
//   at par       par time, budget, consumables, fee and estimated profit
//   Spud         starts the tour on this plan
//
// The choices are the screen's own until Spud; nothing here changes the
// tour. The words and numbers come from planview.ts.

import { t } from '../data/strings';
import { REGIONS, chartDepthFt, tvdOfMd, type WellSpec } from '../sim/data';
import { defaultChoices, sectionsOf, type ContractType, type MudSystem, type PlanChoices } from '../sim/plan';
import { getWell } from '../sim/tour';
import type { Session } from '../game/session';
import { el, setAttr, setData, setText, svg } from './dom';
import { BITS, planView, safetyLine, seaLines, type PlanCard, type PlanView } from './planview';

export interface PlanScreen {
  root: HTMLElement;
  /** Shows the plan for the session's well (open), or hides it. Cheap to call every frame. */
  show(session: Session, open: boolean): void;
}

const W = 200; // chart width in view-box units; height is the well's TD in feet
const COLUMN = 30; // the rock column on the left

export function createPlanScreen(hooks: { onSpud: (choices: PlanChoices) => void; onMenu: () => void }): PlanScreen {
  let well: WellSpec | null = null;
  let choices: PlanChoices | null = null;
  let builtFor = '';
  let drawnKey = '';
  let units: Session['settings']['units'] = 'oilfield';
  let lastView: PlanView | null = null;

  const change = (next: Partial<PlanChoices>): void => {
    if (!choices) return;
    choices = { ...choices, ...next };
  };

  // --- Header and presets ------------------------------------------------------------
  const title = el('h2', { id: 'plan-title', class: 'overlay__title', tabindex: -1 }, [t('plan.title')]);
  const menu = el('button', { class: 'choice plan__menu', type: 'button' }, [t('plan.menu')]);
  menu.addEventListener('click', () => hooks.onMenu());
  const wellLine = el('p', { class: 'plan__well' });
  const facts = el('p', { class: 'overlay__note' });
  const safety = el('p', { class: 'plan__safety', hidden: true });
  // Offshore only: the sea and its outlook, and the wait to jack up.
  const sea = el('p', { class: 'overlay__note plan__sea', hidden: true });
  const presetDefault = el('button', { class: 'choice', type: 'button' }, [t('plan.preset.default')]);
  const presetNoCasing = el('button', { class: 'choice', type: 'button' }, [t('plan.preset.noCasing')]);
  presetDefault.addEventListener('click', () => {
    if (well) choices = defaultChoices(well);
  });
  presetNoCasing.addEventListener('click', () => change({ casingPoints: [] }));
  const presets = el('div', { class: 'choices choices--grid', role: 'group', 'aria-label': t('plan.presets') }, [
    el('span', { class: 'choices__label' }, [t('plan.presets')]),
    presetDefault,
    presetNoCasing,
  ]);

  // --- Mud window chart --------------------------------------------------------------
  const chart = svg('svg', { class: 'plan__svg', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const layersGroup = svg('g');
  const mudLine = svg('polyline', { class: 'plan__mud' });
  const shoeLine = svg('line', { class: 'cab__shoe', x1: 0, x2: W });
  const markerLine = svg('line', { class: 'cab__shoe cab__shoe--plan', x1: 0, x2: W });
  chart.append(layersGroup, shoeLine, mudLine, markerLine);
  const shoeLabel = el('span', { class: 'plan__label plan__label--shoe' });
  const transitionLabel = el('span', { class: 'plan__label plan__label--zone', hidden: true }, [t('plan.transition')]);
  const handle = el('div', {
    class: 'plan__handle',
    role: 'slider',
    tabindex: 0,
    'aria-label': t('plan.marker'),
    'aria-orientation': 'vertical',
  });
  const plot = el('div', { class: 'plan__plot', role: 'img', 'aria-label': t('plan.chartAlt') }, [
    chart,
    shoeLabel,
    transitionLabel,
  ]);
  const chartBox = el('div', { class: 'plan__chart' }, [plot, handle]);
  const legend = el('ul', { class: 'plan__legend' }, [
    el('li', { 'data-swatch': 'window' }, [t('plan.legend.window')]),
    el('li', { 'data-swatch': 'kick' }, [t('plan.legend.kick')]),
    el('li', { 'data-swatch': 'loss' }, [t('plan.legend.loss')]),
  ]);
  const casingLine = el('p', { class: 'plan__casing' });

  /** The depth (ft) under a point on the chart, snapped to the marker's steps and range. */
  function depthAt(clientY: number): number | null {
    if (!well || !lastView) return null;
    const box = plot.getBoundingClientRect();
    if (box.height <= 0) return null;
    const { minFt, maxFt, stepFt } = lastView.marker;
    const ft = ((clientY - box.top) / box.height) * chartDepthFt(well);
    return Math.min(maxFt, Math.max(minFt, Math.round(ft / stepFt) * stepFt));
  }
  function moveMarker(ft: number | null): void {
    if (ft === null || !choices) return;
    change({ casingPoints: [ft, ...choices.casingPoints.slice(1)] });
  }
  // Drag the handle; tap anywhere on the chart to put the marker there.
  let dragging = false;
  handle.addEventListener('pointerdown', (e) => {
    dragging = true;
    handle.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  handle.addEventListener('pointermove', (e) => {
    if (dragging) moveMarker(depthAt(e.clientY));
  });
  const endDrag = (e: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    moveMarker(depthAt(e.clientY));
  };
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', () => (dragging = false));
  plot.addEventListener('click', (e) => moveMarker(depthAt(e.clientY)));
  handle.addEventListener('keydown', (e) => {
    if (!lastView) return;
    const m = lastView.marker;
    const at = m.ft ?? m.restFt;
    const steps: Record<string, number> = {
      ArrowDown: 50,
      ArrowRight: 50,
      ArrowUp: -50,
      ArrowLeft: -50,
      PageDown: 500,
      PageUp: -500,
    };
    let next: number | null = null;
    if (e.key in steps) next = at + (steps[e.key] as number);
    else if (e.key === 'Home') next = m.minFt;
    else if (e.key === 'End') next = m.maxFt;
    else if ((e.key === 'Enter' || e.key === ' ') && m.ft === null) next = m.restFt;
    if (next === null) return;
    e.preventDefault();
    moveMarker(Math.min(m.maxFt, Math.max(m.minFt, next)));
  });

  // --- Sections, cards, numbers ----------------------------------------------------------
  const sectionList = el('ul', { class: 'plan__sections' });
  const card = (kind: 'bit' | 'mud' | 'contract', id: string): HTMLButtonElement => {
    const button = el('button', { class: 'choice plan-card', type: 'button', 'data-id': id }, [
      el('span', { class: 'plan-card__title' }),
      el('span', { class: 'plan-card__note' }),
      el('span', { class: 'plan-card__figure' }),
    ]);
    button.addEventListener('click', () =>
      change(
        kind === 'bit'
          ? { bit: id as PlanChoices['bit'] }
          : kind === 'mud'
            ? { mud: id as MudSystem }
            : { contract: id as ContractType },
      ),
    );
    return button;
  };
  const bitCards = BITS.map((b) => card('bit', b));
  const bitGroup = el('div', { class: 'choices', role: 'group', 'aria-label': t('plan.bit') }, [
    el('span', { class: 'choices__label' }, [t('plan.bit')]),
    ...bitCards,
  ]);
  // Mud cards only where the region offers oil-based mud (Fireweed, Ossara).
  let mudCards: HTMLButtonElement[] = [];
  const mudGroup = el('div', { class: 'choices', role: 'group', 'aria-label': t('plan.mud'), hidden: true });
  let contractCards: HTMLButtonElement[] = [];
  const contractGroup = el('div', { class: 'choices', role: 'group', 'aria-label': t('plan.contract') });
  const rows = el('dl', { class: 'summary' });
  const budgetNote = el('p', { class: 'overlay__fine' });
  const spud = el('button', { class: 'big-button', type: 'button' }, [t('plan.spud')]);
  spud.addEventListener('click', () => {
    if (choices) hooks.onSpud(choices);
  });

  const root = el(
    'div',
    { class: 'overlay overlay--cover plan', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'plan-title', hidden: true },
    [
      // Two columns on a wide screen (style.css, "Wide menus"): the well and
      // its chart on the left, the picks and the numbers on the right.
      el('div', { class: 'overlay__card overlay__card--wide split' }, [
        el('div', { class: 'split__col split__col--full' }, [el('div', { class: 'plan__head' }, [title, menu])]),
        el('div', { class: 'split__col' }, [
          wellLine,
          facts,
          safety,
          sea,
          presets,
          el('h3', { class: 'overlay__subtitle' }, [t('plan.chart')]),
          chartBox,
          legend,
          el('p', { class: 'overlay__fine' }, [t('plan.chartNote')]),
          casingLine,
          el('h3', { class: 'overlay__subtitle' }, [t('plan.sections')]),
          sectionList,
        ]),
        el('div', { class: 'split__col split__col--right' }, [
          bitGroup,
          mudGroup,
          contractGroup,
          el('h3', { class: 'overlay__subtitle' }, [t('plan.numbers')]),
          rows,
          budgetNote,
          spud,
        ]),
      ]),
    ],
  );

  /** The parts of the chart that only change with the well. */
  function buildChart(w: WellSpec): void {
    // The chart's depth is true vertical depth: on a horizontal well the
    // lateral runs along the target layer, so the chart ends just under it.
    const bottom = chartDepthFt(w);
    chart.setAttribute('viewBox', `0 0 ${W} ${bottom}`);
    const offset = w.truthIsForecast ? 0 : (REGIONS[w.region]?.offsetPpg ?? 0);
    const layers = w.layers.filter((l) => l.topFt < bottom);
    const lo = Math.floor(Math.min(...layers.map((l) => l.porePpg)) - offset - 0.5);
    const hi = Math.ceil(Math.max(...layers.map((l) => l.fracPpg)) + offset + 0.5);
    xOf = (ppg) => COLUMN + ((Math.min(hi, Math.max(lo, ppg)) - lo) / (hi - lo)) * (W - COLUMN);
    layersGroup.replaceChildren();
    for (const layer of layers) {
      const y = layer.topFt;
      const height = Math.min(layer.baseFt, bottom) - y;
      const pore = xOf(layer.porePpg);
      const frac = xOf(layer.fracPpg);
      layersGroup.append(
        svg('rect', { class: `cab__rock cab__rock--${layer.rock}`, x: 0, y, width: COLUMN, height }),
        svg('rect', { class: 'cab__zone cab__zone--kick', x: COLUMN, y, width: pore - COLUMN, height }),
        svg('rect', { class: 'cab__band', x: pore, y, width: Math.max(0, frac - pore), height }),
        svg('rect', { class: 'cab__zone cab__zone--loss', x: frac, y, width: W - frac, height }),
      );
      if (offset > 0) {
        // The forecast's possible error either side of each line.
        for (const ppg of [layer.porePpg, layer.fracPpg]) {
          const x0 = xOf(ppg - offset);
          layersGroup.append(svg('rect', { class: 'plan__err', x: x0, y, width: xOf(ppg + offset) - x0, height }));
        }
      }
      layersGroup.append(svg('line', { class: 'cab__layerline', x1: 0, x2: W, y1: y, y2: y }));
    }
    const zone = w.possibleTransition;
    if (zone) {
      layersGroup.append(
        svg('rect', { class: 'plan__zone', x: COLUMN, y: zone.topFt, width: W - COLUMN, height: zone.baseFt - zone.topFt }),
      );
      placeAt(transitionLabel, zone.topFt, bottom);
    }
    transitionLabel.hidden = !zone;
    setAttr(shoeLine, 'y1', String(w.shoeFt));
    setAttr(shoeLine, 'y2', String(w.shoeFt));
    placeAt(shoeLabel, w.shoeFt, bottom);
  }
  let xOf = (ppg: number): number => ppg;

  function placeAt(label: HTMLElement, ft: number, tdFt: number): void {
    label.style.top = `${((ft / tdFt) * 100).toFixed(2)}%`;
  }

  function fillCard(button: HTMLButtonElement, c: PlanCard): void {
    const [cardTitle, note, figure] = Array.from(button.children) as HTMLElement[];
    setText(cardTitle as HTMLElement, c.title);
    setText(note as HTMLElement, c.note);
    setText(figure as HTMLElement, c.figure);
    setAttr(button, 'aria-pressed', c.picked ? 'true' : 'false');
  }

  function draw(w: WellSpec, c: PlanChoices): void {
    const v = planView(w, c, units);
    lastView = v;
    setText(wellLine, v.well);
    setText(facts, v.facts);
    setText(shoeLabel, v.shoe);
    setAttr(presetDefault, 'aria-pressed', v.presets.default ? 'true' : 'false');
    setAttr(presetNoCasing, 'aria-pressed', v.presets.noCasing ? 'true' : 'false');

    // Planned mud, section by section, as a stepped line.
    const points: string[] = [];
    for (const s of sectionsOf(w, c.casingPoints)) {
      const x = xOf(s.mudPpg).toFixed(2);
      points.push(`${x},${s.shoeFt}`, `${x},${tvdOfMd(w, s.baseFt)}`);
    }
    setAttr(mudLine, 'points', points.join(' '));

    const m = v.marker;
    const at = m.ft ?? m.restFt;
    markerLine.style.display = m.ft === null ? 'none' : '';
    setAttr(markerLine, 'y1', String(at));
    setAttr(markerLine, 'y2', String(at));
    // The handle sits beside the plot, which has 24 px of room above and below.
    handle.style.top = `calc(24px + (100% - 48px) * ${(at / chartDepthFt(w)).toFixed(4)})`;
    setData(handle, 'state', m.ft === null ? 'none' : 'set');
    setText(handle, m.short);
    setAttr(handle, 'aria-valuemin', String(m.minFt));
    setAttr(handle, 'aria-valuemax', String(m.maxFt));
    setAttr(handle, 'aria-valuenow', String(at));
    setAttr(handle, 'aria-valuetext', m.text);
    setText(casingLine, v.casingLine);

    sectionList.replaceChildren(
      ...v.sections.map((s) =>
        el('li', { class: 'plan__section', 'data-level': s.level }, [
          s.text,
          ...(s.note ? [el('span', { class: 'plan__warn' }, [s.note])] : []),
        ]),
      ),
    );
    v.bits.forEach((b, i) => fillCard(bitCards[i] as HTMLButtonElement, b));
    mudGroup.hidden = v.muds.length === 0;
    if (mudCards.length !== v.muds.length) {
      mudCards = v.muds.map((m2) => card('mud', m2.id));
      mudGroup.replaceChildren(el('span', { class: 'choices__label' }, [t('plan.mud')]), ...mudCards);
    }
    v.muds.forEach((m2, i) => fillCard(mudCards[i] as HTMLButtonElement, m2));
    if (contractCards.length !== v.contracts.length || contractCards.some((b, i) => b.dataset.id !== v.contracts[i]?.id)) {
      contractCards = v.contracts.map((c2) => card('contract', c2.id));
      contractGroup.replaceChildren(el('span', { class: 'choices__label' }, [t('plan.contract')]), ...contractCards);
    }
    v.contracts.forEach((c2, i) => fillCard(contractCards[i] as HTMLButtonElement, c2));
    rows.replaceChildren(
      ...v.rows.flatMap(([k, val], i) => [
        el('dt', {}, [k]),
        el('dd', i === v.rows.length - 1 ? { 'data-low': v.profitLow ? 'true' : 'false' } : {}, [val]),
      ]),
    );
    setText(budgetNote, v.budgetNote);
  }

  return {
    root,
    show(session, open) {
      root.hidden = !open;
      if (!open) return;
      const { tour } = session;
      const key = `${tour.wellId}:${tour.seed}`;
      if (key !== builtFor) {
        builtFor = key;
        well = getWell(tour.wellId);
        // The tour already carries a plan (the default one, or the player's
        // own if the page closed just after spud): start from it.
        const { contract, bit, casingPoints, mud } = tour.plan;
        choices = { contract, bit, casingPoints: [...casingPoints], mud: mud ?? 'water' };
        buildChart(well);
        drawnKey = '';
        requestAnimationFrame(() => title.focus());
      }
      units = session.settings.units;
      // The career's safety record, kept in view while planning (free play has none).
      const record = safetyLine(session.career);
      safety.hidden = record === null;
      setText(safety, record ?? '');
      const seaText = well ? seaLines(session.tour, well, units) : null;
      sea.hidden = seaText === null;
      setText(sea, seaText?.join(' ') ?? '');
      if (!well || !choices) return;
      const drawKey = `${units}|${JSON.stringify(choices)}`;
      if (drawKey === drawnKey) return;
      drawnKey = drawKey;
      draw(well, choices);
    },
  };
}
