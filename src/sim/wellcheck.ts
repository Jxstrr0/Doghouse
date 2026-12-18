// The well checker (plan v2, Well content pipeline, step 2): wells are data,
// checked like code. checkWell holds a well (hand-made or generated) to the
// limits in src/data/tuning/wells.json; checkTemplate checks a template and
// the wells its seeds make. tests/wells/wells.test.ts runs both over every
// well and template in the PR check (`npm run wells` on its own).
//
// Each check returns plain-English problems; an empty list means the well is
// good. Step 3 of the pipeline, proof by the balance bot, comes after.

import casingTuning from '../data/tuning/casing.json';
import wellTuning from '../data/tuning/well.json';
import tuning from '../data/tuning/wells.json';
import { CONTRACTS, casingRange, defaultChoices, sectionsOf } from './plan';
import { landingTvdFt, plannedTdFt } from './path';
import { HAZARDS, LESSONS, OPERATORS, REGIONS, RIGS, ROCKS, canFlow, deepestTvd, layerAt, tvdOfMd, type RegionSpec, type WellLayer, type WellSpec } from './data';
import { generateWell, type WellTemplate } from './templates';

const c = tuning.check;
const FLUIDS = ['gas', 'oil', 'water'];
const inside = (x: number, [lo, hi]: readonly [number, number] | number[]): boolean =>
  Number.isFinite(x) && x >= (lo as number) && x <= (hi as number);

function permeable(layer: WellLayer): boolean {
  return canFlow(layer);
}

/** Problems with one well, or an empty list. */
export function checkWell(w: WellSpec): string[] {
  const out: string[] = [];
  const say = (msg: string): void => void out.push(`${w.id}: ${msg}`);
  const region = REGIONS[w.region];
  const rig = RIGS[w.rig];
  if (!region || typeof region !== 'object') say(`unknown region ${w.region}`);
  if (!rig) say(`unknown rig ${w.rig}`);
  if (!['pdc', 'tricone'].includes(w.bit)) say(`unknown bit ${w.bit}`);
  if (w.operator !== undefined && !(OPERATORS as readonly string[]).includes(w.operator)) say(`operator ${w.operator} is not in docs/NAMES.md`);
  if (!region || !rig) return out;

  // The region's depths are TVD; the rig's reach is hole length (MD).
  const bottomTvd = deepestTvd(w);
  if (!inside(bottomTvd, region.depthFt)) say(`TD ${bottomTvd} ft TVD is outside ${w.region}'s ${region.depthFt.join(' to ')} ft`);
  if (w.tdFt > rig.maxDepthFt) say(`TD ${w.tdFt} ft is past the ${w.rig} rig's ${rig.maxDepthFt} ft`);

  // Layers: from the surface, touching, thick enough, down past TD.
  const layers = w.layers;
  if (layers.length === 0) return [...out, `${w.id}: no layers`];
  if (layers[0]?.topFt !== 0) say('the first layer must start at the surface');
  layers.forEach((l, i) => {
    const where = `layer ${i + 1} (${l.rock} ${l.topFt} to ${l.baseFt} ft)`;
    if (!ROCKS[l.rock]) say(`${where}: unknown rock`);
    if (i > 0 && l.topFt !== layers[i - 1]?.baseFt) say(`${where}: doesn't start where the layer above ends`);
    if (l.baseFt - l.topFt < tuning.generate.minLayerFt) say(`${where}: thinner than ${tuning.generate.minLayerFt} ft`);
    if (!inside(l.porePpg, c.porePpg)) say(`${where}: pore ${l.porePpg} ppg out of range`);
    if (!inside(l.fracPpg, c.fracPpg)) say(`${where}: fracture ${l.fracPpg} ppg out of range`);
    const gap = l.fracPpg - l.porePpg;
    const need = c.minWindowPpg + 2 * region.offsetPpg;
    if (gap < need - 1e-9) say(`${where}: pore-to-frac margin ${gap.toFixed(2)} ppg is under ${need.toFixed(2)}`);
    if (!inside(l.cPerm, [0, c.maxCPerm])) say(`${where}: cPerm ${l.cPerm} out of range`);
    if (l.cPerm > 0 && ROCKS[l.rock] && !canFlow(l)) say(`${where}: ${l.rock} can't flow`);
    if (l.fluid !== undefined && !FLUIDS.includes(l.fluid)) say(`${where}: unknown fluid ${l.fluid}`);
    if (l.sour !== undefined) {
      if (!inside(l.sour, c.sourPpmPerUnit)) say(`${where}: sour ${l.sour} ppm a unit out of range`);
      if (!permeable(l) || l.fluid !== 'gas') say(`${where}: only a permeable gas layer can be sour`);
    }
    if (l.hard !== undefined && !inside(l.hard, c.hard)) say(`${where}: hard ${l.hard} out of range`);
    if (l.hazard !== undefined) {
      if (!(HAZARDS as readonly string[]).includes(l.hazard)) say(`${where}: unknown hazard ${l.hazard}`);
      if (l.hazard === 'shallowWater' && (!permeable(l) || (l.fluid ?? 'water') !== 'water' || l.baseFt > c.shallowWaterMaxFt)) {
        say(`${where}: a shallow water flow needs a permeable water sand above ${c.shallowWaterMaxFt} ft`);
      }
    }
  });
  const last = layers[layers.length - 1] as WellLayer;
  if (last.baseFt < bottomTvd) say(`the layers stop at ${last.baseFt} ft, above TD`);
  checkPath(w, region, say);

  // An offshore well (docs/rules/GREYBANKS.md): an offshore rig in an
  // offshore region, water the rig can stand in, and the surface casing set
  // well into the rock under the seabed. A land well has no water.
  const offshore = rig.offshore;
  if (offshore) {
    const water = w.waterDepthFt;
    if (!region.sea) say(`the ${w.rig} is an offshore rig but ${w.region} has no sea`);
    if (water === undefined) say('an offshore well needs a water depth');
    else {
      if (!inside(water, offshore.waterDepthFt)) say(`water ${water} ft is outside the ${w.rig}'s ${offshore.waterDepthFt.join(' to ')} ft`);
      const seabed = offshore.airGapFt + water;
      if (w.shoeFt < seabed + c.offshoreShoeBelowSeabedFt) say(`the surface shoe at ${w.shoeFt} ft is less than ${c.offshoreShoeBelowSeabedFt} ft under the seabed at ${seabed} ft`);
    }
  } else {
    if (w.waterDepthFt !== undefined) say(`the ${w.rig} is a land rig but the well has a water depth`);
    if (region.sea) say(`${w.region} is offshore but the ${w.rig} is a land rig`);
  }

  // The surface shoe and where drilling starts.
  if (!inside(w.shoeFt, c.shoeFt)) say(`surface shoe ${w.shoeFt} ft out of range`);
  if (w.startDepthFt !== w.shoeFt) say('drilling must start at the surface shoe');
  if (permeable(layerAt(w, w.shoeFt))) say(`the surface shoe at ${w.shoeFt} ft sits in permeable rock`);
  const atShoe = layerAt(w, w.shoeFt);
  if (!inside(w.startMudPpg, rig.mudPpg)) say(`starting mud ${w.startMudPpg} ppg is outside the rig's range`);
  if (w.startMudPpg < atShoe.porePpg + c.startOverPorePpg - 1e-9) say('starting mud is too light for the rock at the shoe');
  if (w.startMudPpg > atShoe.fracPpg - c.startUnderFracPpg + 1e-9) say('starting mud is too heavy for the rock at the shoe');

  // Casing points: in order, where the marker may go, never in permeable rock.
  const range = casingRange(w);
  w.casingPoints.forEach((ft, i) => {
    if (i > 0 && ft <= (w.casingPoints[i - 1] as number)) say('casing points must go down in order');
    if (!inside(ft, [range.minFt, range.maxFt])) say(`casing point ${ft} ft is outside ${range.minFt} to ${range.maxFt} ft`);
    if (permeable(layerAt(w, ft))) say(`casing point ${ft} ft sits in permeable rock`);
  });

  // The default plan must be drillable: each section's planned mud inside the
  // rig's range and under the weakest rock in that section.
  for (const s of sectionsOf(w, defaultChoices(w).casingPoints)) {
    const mud = s.mudPpg;
    if (!inside(mud, rig.mudPpg)) say(`planned mud ${mud} ppg below ${s.shoeFt} ft is outside the rig's range`);
    // The losses lesson starts on mud that breaks a weak zone on purpose:
    // the plan screen's warning and the losses that follow are the lesson.
    if (s.mudOverFrac && w.tutorial?.lesson !== 'losses') say(`planned mud ${mud} ppg below ${s.shoeFt} ft breaks the rock in that section`);
  }

  // Every section must stay drillable on the worst seed the region can draw
  // (docs/rules/COLDSPRING.md, section 5): the shoe above it at its weakest
  // (the forecast less the region's offset and the worst poor cement job)
  // must still hold mud heavy enough for the worst true pore of the rock that
  // can flow below it (the forecast plus the offset, plus the biggest
  // transition rise for rock below a flagged band's top), with
  // sectionMarginPpg to spare for the kill. Below a transition the shoe's
  // rock is stronger too, by fracFollow of the rise (src/sim/truth.ts).
  if (region.sectionCheck === true && !w.truthIsForecast) {
    const off = region.offsetPpg;
    const rise = w.possibleTransition ? (wellTuning.truth.transitionPpg[1] as number) : 0;
    const bandTop = w.possibleTransition?.topFt ?? Infinity;
    const bandBase = w.possibleTransition?.baseFt ?? Infinity;
    const poorCement = casingTuning.poorCementPpg[1] as number;
    for (const s of sectionsOf(w, defaultChoices(w).casingPoints)) {
      const baseTvd = tvdOfMd(w, s.baseFt);
      const flowing = layers.filter((l) => permeable(l) && l.baseFt > s.shoeFt && l.topFt < baseTvd);
      if (flowing.length === 0) continue;
      const worstPore = Math.max(...flowing.map((l) => l.porePpg + off + (l.baseFt > bandTop ? rise : 0)));
      const follow = (topFt: number): number => (topFt >= bandBase ? wellTuning.truth.fracFollow * rise : 0);
      const need = worstPore + c.sectionMarginPpg;
      const weakestShoe = s.shoeFracPpg - off - poorCement + follow(s.shoeFt);
      if (weakestShoe < need - 1e-9) {
        say(`below the shoe at ${s.shoeFt} ft the worst true pore ${worstPore.toFixed(2)} ppg needs a shoe of ${need.toFixed(2)}, but at its weakest it holds ${weakestShoe.toFixed(2)}`);
      }
      // The open hole below the shoe has to hold that mud too.
      for (const l of layers.filter((x) => x.baseFt > s.shoeFt && x.topFt < baseTvd)) {
        const weakest = l.fracPpg - off + follow(l.topFt);
        if (weakest < need - 1e-9) say(`the ${l.rock} at ${l.topFt} ft holds ${weakest.toFixed(2)} ppg at its weakest, under the ${need.toFixed(2)} its section may need`);
      }
    }
  }

  if (w.possibleTransition) {
    const { topFt, baseFt } = w.possibleTransition;
    if (!(topFt > w.shoeFt && topFt < baseFt && baseFt <= bottomTvd)) say('the possible transition zone must sit between the shoe and TD');
  }
  if (w.tutorial) {
    const { lesson, startBitPct, startCuttingsPct } = w.tutorial;
    if (!(LESSONS as readonly string[]).includes(lesson)) say(`unknown lesson ${lesson}`);
    if (startBitPct !== undefined && !inside(startBitPct, [0, 100])) say(`tutorial startBitPct ${startBitPct} out of range`);
    if (startCuttingsPct !== undefined && !inside(startCuttingsPct, [0, 100])) say(`tutorial startCuttingsPct ${startCuttingsPct} out of range`);
  }
  const contracts = w.contracts ?? ['daywork'];
  if (contracts.length === 0 || contracts.some((k) => !(CONTRACTS as readonly string[]).includes(k))) say('unknown contract');
  if (!inside(w.start.month, [1, 12]) || !inside(w.start.day, [1, 28]) || !inside(w.start.minute, [0, 1439])) say('bad start date');
  return out;
}

/**
 * A directional well (docs/rules/FIREWEED.md, section 2): one target layer
 * that can flow, as thick as the region allows, the planned landing inside
 * it, a lateral inside the region's range and the rig's reach. A vertical
 * well has no target.
 */
function checkPath(w: WellSpec, region: RegionSpec, say: (msg: string) => void): void {
  const targets = w.layers.filter((l) => l.target);
  if (!w.path) {
    if (targets.length > 0) say('a target layer needs a well path');
    return;
  }
  const p = w.path;
  if (!inside(p.burPer100Ft, c.burPer100Ft)) say(`build rate ${p.burPer100Ft} out of range`);
  if (region.lateralFt && !inside(p.lateralFt, region.lateralFt)) say(`lateral ${p.lateralFt} ft is outside ${w.region}'s ${region.lateralFt.join(' to ')} ft`);
  if (Math.abs(w.tdFt - plannedTdFt(p)) > tuning.generate.depthStepFt) say(`TD ${w.tdFt} ft doesn't match the path's ${Math.round(plannedTdFt(p))} ft`);
  if (targets.length !== 1) {
    say('a well path needs exactly one target layer');
    return;
  }
  const zone = targets[0] as WellLayer;
  if (!canFlow(zone) || zone.fluid !== 'gas') say('the target must be a gas layer that can flow');
  if (!inside(zone.baseFt - zone.topFt, c.targetFt)) say(`target ${zone.baseFt - zone.topFt} ft thick is outside ${c.targetFt.join(' to ')} ft`);
  const landing = landingTvdFt(p);
  if (!(landing > zone.topFt && landing < zone.baseFt)) say(`the planned landing at ${Math.round(landing)} ft TVD misses the target (${zone.topFt} to ${zone.baseFt} ft)`);
}

/** Problems with a template and with the wells its first `seeds` seeds make. */
export function checkTemplate(t: WellTemplate, seeds: number = c.seeds): string[] {
  const out: string[] = [];
  const say = (msg: string): void => void out.push(`${t.id}: ${msg}`);
  const v = t.vary;
  if (!inside(v.depthPct, [0, c.maxDepthPct])) say(`depthPct ${v.depthPct} out of range`);
  if (!inside(v.boundaryFt, [0, c.maxBoundaryFt])) say(`boundaryFt ${v.boundaryFt} out of range`);
  if (!inside(v.ppg, [0, c.maxPpg])) say(`ppg ${v.ppg} out of range`);
  if (v.months.length === 0 || v.months.some((m) => !inside(m, [1, 12]))) say('bad months');
  if (t.casingAboveLayer.some((i, k) => !Number.isInteger(i) || i < 1 || i >= t.layers.length || (k > 0 && i <= (t.casingAboveLayer[k - 1] as number)))) {
    say('casingAboveLayer must name layers in order, below the first');
  }
  if (!t.operator) say('a career template needs an operator');
  t.layers.forEach((l, i) => {
    for (const key of ['sour', 'hard'] as const) {
      const range = l[key];
      if (range !== undefined && !(Array.isArray(range) && range.length === 2 && range[0] <= range[1])) say(`layer ${i + 1}: ${key} must be a (low, high) range`);
    }
  });
  if (!t.needs || !inside(t.needs.reputation, [0, 100])) say('needs.reputation must be 0 to 100');
  if (out.length > 0) return out;
  const problems = new Set<string>();
  for (let i = 0; i < seeds; i++) {
    // Report each kind of problem once, not once per seed.
    for (const p of checkWell(generateWell(t, `check${i}`))) problems.add(p.replace(/^[^:]+: /, `${t.id} (seed check${i}): `));
  }
  return [...out, ...problems];
}
