// Forecast and truth (plan v2).
//
// A well file holds the forecast: what the offset wells and the geologist
// say each layer's pore and fracture pressure will be. The plan screen, the
// mud window and the helper line show that forecast. Down the hole the rock
// is a little different: each layer's true pressures are the forecast plus
// an offset drawn from the region's band (Esker Plains ±0.2 ppg), and some
// wells hide a transition zone where pore pressure climbs 0.5 to 1.5 ppg
// over 200 to 500 ft and stays up below it.
//
// The truth is drawn once, from the seed's rock stream, when the tour starts,
// and kept in the tour state, so a saved well never changes under the
// player even if the well file is retuned later.
//
// Pure: no DOM, no clock, no Math.random.

import tuning from '../data/tuning/well.json';
import { ROCKS, type FormationFluid, type RegionSpec, type RockType, type WellSpec } from './data';
import type { Rng } from './rng';
import type { Layer } from './well';

/** A layer as it really is: the pressure model's layer plus what it is made of and holds. */
export interface TrueLayer extends Layer {
  rock: RockType;
  /** What it gives if it kicks. */
  fluid: FormationFluid;
  /** Index of the well file's layer this came from (a transition zone splits layers). */
  source: number;
}

/** A hidden transition zone, as drawn. */
export interface TransitionZone {
  topFt: number;
  baseFt: number;
  /** How much the pore pressure has climbed by the base, ppg. */
  risePpg: number;
}

export interface Truth {
  layers: TrueLayer[];
  transition: TransitionZone | null;
  /** Well-file layers marked shallowWater that really flow on this seed (rules page, section 3). */
  flows: number[];
}

/** Draws the true well from the forecast. The same rng state always gives the same well. */
export function drawTruth(well: WellSpec, region: RegionSpec, rng: Rng): Truth {
  // The guided well teaches one lesson the same way every time.
  if (well.truthIsForecast) return forecastTruth(well);
  const t = tuning.truth;
  const band = region.offsetPpg;
  // One offset per layer for pore and one for fracture pressure, drawn in
  // layer order so the same seed gives the same well.
  let layers: TrueLayer[] = forecastTruth(well).layers.map((l) => ({
    ...l,
    porePpg: l.porePpg + rng.range(-band, band),
    fracPpg: l.fracPpg + rng.range(-band, band),
  }));

  // Maybe a transition zone, somewhere inside the band the plan flags.
  let transition: TransitionZone | null = null;
  const chance = well.transitionChance ?? region.transitionChance;
  const flagged = well.possibleTransition;
  if (flagged && rng.next() < chance) {
    const [minFt, maxFt] = t.transitionFt as [number, number];
    const [minPpg, maxPpg] = t.transitionPpg as [number, number];
    const length = Math.min(rng.range(minFt, maxFt), flagged.baseFt - flagged.topFt);
    const top = rng.range(flagged.topFt, flagged.baseFt - length);
    transition = { topFt: top, baseFt: top + length, risePpg: rng.range(minPpg, maxPpg) };
    layers = withTransition(layers, transition);
  }

  // Shallow water sands: on some seeds the sand is artesian, its pore
  // pressure above the forecast (drawn after everything else, so wells
  // without one draw exactly as before).
  const flows: number[] = [];
  const swf = region.shallowWater;
  if (swf) {
    well.layers.forEach((layer, i) => {
      if (layer.hazard !== 'shallowWater' || rng.next() >= swf.chance) return;
      const rise = rng.range(swf.ppg[0], swf.ppg[1]);
      flows.push(i);
      layers = layers.map((l) => (l.source === i ? { ...l, porePpg: l.porePpg + rise } : l));
    });
  }

  // However the draw fell, the true window stays open by at least minWindowPpg.
  for (const l of layers) l.fracPpg = Math.max(l.fracPpg, l.porePpg + t.minWindowPpg);
  return { layers, transition, flows };
}

/**
 * Raises pore pressure through a transition zone: a straight climb from the
 * zone's top to its base, then the full rise below. Fracture pressure climbs
 * with it by fracFollow of the rise (overpressured rock is a little
 * stronger). Layers that the climb crosses are split into steps of stepFt.
 */
export function withTransition(layers: readonly TrueLayer[], zone: TransitionZone): TrueLayer[] {
  const t = tuning.truth;
  const riseAt = (ft: number): number =>
    ft <= zone.topFt ? 0 : ft >= zone.baseFt ? zone.risePpg : (zone.risePpg * (ft - zone.topFt)) / (zone.baseFt - zone.topFt);
  const out: TrueLayer[] = [];
  for (const l of layers) {
    // Cut points: the layer's ends, plus every step through the zone.
    const cuts = [l.topFt];
    for (let ft = zone.topFt; ft < zone.baseFt; ft += t.transitionStepFt) {
      if (ft > l.topFt && ft < l.baseFt) cuts.push(ft);
    }
    if (zone.baseFt > l.topFt && zone.baseFt < l.baseFt) cuts.push(zone.baseFt);
    cuts.push(l.baseFt);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const top = cuts[i] as number;
      const base = cuts[i + 1] as number;
      // Each step takes the rise at its middle.
      const rise = riseAt((top + base) / 2);
      out.push({ ...l, topFt: top, baseFt: base, porePpg: l.porePpg + rise, fracPpg: l.fracPpg + rise * t.fracFollow });
    }
  }
  return out;
}

/** The true layer at a depth (the deepest if past the last). */
export function trueLayerAt(layers: readonly TrueLayer[], depthFt: number): TrueLayer {
  for (const l of layers) if (depthFt < l.baseFt) return l;
  const last = layers[layers.length - 1];
  if (!last) throw new Error('A well with no layers');
  return last;
}

/**
 * The layers the open-hole reading uses, with the shoe's own strength: the
 * first weakZoneFt below the shoe fracture at no more than the shoe holds
 * (a poor cement job or a broken-down shoe makes that lower than the rock),
 * and a broken shoe takes mud lossFactor times as easily.
 */
export function withShoe(
  layers: readonly TrueLayer[],
  shoe: { ft: number; strengthPpg: number; lossFactor: number },
): TrueLayer[] {
  const weakBase = shoe.ft + tuning.losses.weakZoneFt;
  const out: TrueLayer[] = [];
  for (const l of layers) {
    if (l.baseFt <= shoe.ft || l.topFt >= weakBase) {
      out.push(l);
      continue;
    }
    const top = Math.max(l.topFt, shoe.ft);
    const base = Math.min(l.baseFt, weakBase);
    if (l.topFt < top) out.push({ ...l, baseFt: top });
    out.push({ ...l, topFt: top, baseFt: base, fracPpg: Math.min(l.fracPpg, shoe.strengthPpg), cLoss: l.cLoss * shoe.lossFactor });
    if (l.baseFt > base) out.push({ ...l, topFt: base });
  }
  return out;
}

/**
 * The truth set to the forecast exactly: no offsets, no transition zone. For
 * tests, and for a teaching well that should hold no surprises.
 */
export function forecastTruth(well: WellSpec): Truth {
  const layers = well.layers.map((l, i): TrueLayer => {
    const rock = ROCKS[l.rock];
    const permeable = rock.permeable && l.cPerm > 0;
    return {
      topFt: l.topFt,
      baseFt: l.baseFt,
      porePpg: l.porePpg,
      fracPpg: l.fracPpg,
      permeable,
      cPerm: permeable ? l.cPerm : 0,
      cLoss: l.cLoss ?? rock.cLoss,
      rock: l.rock,
      fluid: l.fluid ?? 'water',
      source: i,
    };
  });
  return { layers, transition: null, flows: [] };
}
