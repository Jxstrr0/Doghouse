// The well's pressure model: the heart of Flare Stack.
//
// Bottomhole pressure is the mud's weight plus friction from pumping. Each rock
// layer has a pore pressure (the fluid pushing out of the rock) and a fracture
// pressure (where the rock splits and takes mud). The mud has to sit between
// the two:
//   - below pore pressure in permeable rock: fluid flows in (a kick),
//   - above fracture pressure anywhere in open hole: mud flows out (losses).
//
// Pressures are compared as "ppg equivalents" (the mud weight that would make
// that pressure at that depth), which is how drillers read a mud window.
//
// Every formula here is a real oilfield one, or a simplified version of one,
// with its starting numbers in src/data/tuning/well.json.
// Pure: no DOM, no clock, no Math.random.

import tuning from '../data/tuning/well.json';

/** psi per ft of depth for each ppg of mud weight (oilfield constant). */
const PSI_PER_FT_PER_PPG = tuning.psiPerFtPerPpg;

/** One rock layer, depths in true vertical feet (TVD). */
export interface Layer {
  /** Top of the layer, ft. */
  topFt: number;
  /** Base of the layer, ft. */
  baseFt: number;
  /** Pore pressure as a ppg equivalent. */
  porePpg: number;
  /** Fracture pressure as a ppg equivalent. */
  fracPpg: number;
  /** Whether fluid can flow through it (sand, fractured carbonate) or not (shale). */
  permeable: boolean;
  /** How easily it flows, bbl/min per psi per 1,000 ft open (0 if not permeable). */
  cPerm: number;
  /** How easily it takes mud once fractured, bbl/min per psi per 1,000 ft. */
  cLoss: number;
}

/** Hydrostatic pressure of a mud column: P = 0.052 x MW x TVD. */
export function hydrostaticPsi(mudPpg: number, tvdFt: number): number {
  return PSI_PER_FT_PER_PPG * mudPpg * tvdFt;
}

/** Turns a pressure at a depth into its ppg equivalent. */
export function psiToPpg(psi: number, tvdFt: number): number {
  if (tvdFt <= 0) return 0;
  return psi / (PSI_PER_FT_PER_PPG * tvdFt);
}

/**
 * Annular pressure loss: the friction of pumping mud back up the hole.
 *   APL = kHole x MW x (Q / 1000)^1.8 x MD / 1000
 * Q is the pump rate in gpm, MD the measured depth in ft. Zero with pumps off.
 */
export function annularLossPsi(
  mudPpg: number,
  flowGpm: number,
  mdFt: number,
  kHole: number = tuning.annularFriction.kHole,
): number {
  if (flowGpm <= 0 || mdFt <= 0) return 0;
  const { flowExponent, referenceFlowGpm } = tuning.annularFriction;
  return kHole * mudPpg * Math.pow(flowGpm / referenceFlowGpm, flowExponent) * (mdFt / 1000);
}

/**
 * Equivalent circulating density: what the mud "weighs" while pumping.
 *   ECD = MW + APL / (0.052 x TVD)
 * With the pumps off it falls back to the mud weight, which is why kicks
 * start on connections.
 */
export function ecdPpg(
  mudPpg: number,
  flowGpm: number,
  mdFt: number,
  tvdFt: number,
  kHole: number = tuning.annularFriction.kHole,
): number {
  if (tvdFt <= 0) return mudPpg;
  return mudPpg + psiToPpg(annularLossPsi(mudPpg, flowGpm, mdFt, kHole), tvdFt);
}

/**
 * Kick influx rate, bbl/min:
 *   q = cPerm x underbalance psi x open ft / 1000
 * Zero when the well isn't underbalanced.
 */
export function influxBblPerMin(cPerm: number, underbalancePsi: number, openFt: number): number {
  if (underbalancePsi <= 0 || openFt <= 0 || cPerm <= 0) return 0;
  return (cPerm * underbalancePsi * openFt) / 1000;
}

/**
 * Loss rate, bbl/min, when the hole pressure is over the rock's fracture
 * pressure (plan v2):
 *   q = cLoss x psi over x weak ft / 1000
 * weak ft is the open ft of that rock, at most weakZoneFt.
 */
export function lossBblPerMin(cLoss: number, overFracPsi: number, openFt: number): number {
  if (overFracPsi <= 0 || cLoss <= 0 || openFt <= 0) return 0;
  return (cLoss * overFracPsi * Math.min(openFt, tuning.losses.weakZoneFt)) / 1000;
}

/**
 * Kill mud weight: the mud that balances the kick zone after a shut-in.
 *   KMW = MW + SIDPP / (0.052 x TVD)
 * SIDPP is the shut-in drillpipe pressure in psi.
 */
export function killMudPpg(mudPpg: number, sidppPsi: number, tvdFt: number): number {
  return mudPpg + psiToPpg(Math.max(0, sidppPsi), tvdFt);
}

/**
 * Mixed kill mud: the kill weight rounded up to the next step the mud
 * engineer can mix (0.1 ppg). Rounding up keeps the kill on the safe side.
 */
export function mixedKillMudPpg(killPpg: number, step: number = tuning.kill.mixStepPpg): number {
  // The tiny nudge stops 11.3 coming out as 11.4 from floating-point dust.
  return Math.ceil(killPpg / step - 1e-9) * step;
}

/**
 * Initial circulating pressure, the drillpipe pressure to hold as the kill
 * starts: ICP = SIDPP + P_SCR (the slow circulating rate pressure).
 */
export function icpPsi(sidppPsi: number, slowRatePsi: number): number {
  return sidppPsi + slowRatePsi;
}

/**
 * Final circulating pressure, held once kill mud reaches the bit:
 * FCP = P_SCR x KMW / MW (heavier mud costs more friction to pump).
 */
export function fcpPsi(slowRatePsi: number, killPpg: number, mudPpg: number): number {
  return (slowRatePsi * killPpg) / mudPpg;
}

/**
 * Maximum allowable annular surface pressure: the most casing pressure the
 * shoe can take before it breaks down.
 *   MAASP = (EMW_LOT - MW) x 0.052 x TVD_shoe
 * EMW_LOT is the leak-off test result at the shoe, as a ppg equivalent.
 */
export function maaspPsi(leakOffPpg: number, mudPpg: number, shoeTvdFt: number): number {
  return Math.max(0, hydrostaticPsi(leakOffPpg - mudPpg, shoeTvdFt));
}

/** Inside a pipe, bbl per ft: C = ID^2 / 1029.4 (ID in inches). */
export function pipeCapacityBblPerFt(idIn: number): number {
  return (idIn * idIn) / tuning.geometry.capacityConstant;
}

/** Between the hole wall and the pipe, bbl per ft: C = (Dhole^2 - OD^2) / 1029.4. */
export function annulusCapacityBblPerFt(holeIn: number, odIn: number): number {
  return Math.max(0, holeIn * holeIn - odIn * odIn) / tuning.geometry.capacityConstant;
}

/** Pump strokes to move a volume (bbl), at the pump's output per stroke. */
export function strokesFor(bbl: number, bblPerStroke: number = tuning.geometry.pumpBblPerStroke): number {
  return bbl / bblPerStroke;
}

/**
 * Friction inside the drill string, psi:
 *   P_string = kPipe x MW x (Q / 1000)^1.8 x MD / 1000
 */
export function stringLossPsi(mudPpg: number, flowGpm: number, mdFt: number): number {
  if (flowGpm <= 0 || mdFt <= 0) return 0;
  const { flowExponent, referenceFlowGpm } = tuning.annularFriction;
  return tuning.standpipe.kPipe * mudPpg * Math.pow(flowGpm / referenceFlowGpm, flowExponent) * (mdFt / 1000);
}

/**
 * Pressure drop across the bit nozzles, psi (the standard nozzle formula):
 *   P_bit = MW x Q^2 / (12031 x TFA^2), TFA the total nozzle area in sq in.
 */
export function bitLossPsi(mudPpg: number, flowGpm: number, tfaSqIn: number = tuning.standpipe.tfaSqIn): number {
  if (flowGpm <= 0 || tfaSqIn <= 0) return 0;
  return (mudPpg * flowGpm * flowGpm) / (tuning.standpipe.bitConstant * tfaSqIn * tfaSqIn);
}

/**
 * Standpipe pressure, what the pumps push against:
 *   SPP = P_string + P_bit + APL
 * Zero with the pumps off.
 */
export function standpipePsi(mudPpg: number, flowGpm: number, mdFt: number): number {
  if (flowGpm <= 0) return 0;
  return stringLossPsi(mudPpg, flowGpm, mdFt) + bitLossPsi(mudPpg, flowGpm) + annularLossPsi(mudPpg, flowGpm, mdFt);
}

/** How a layer of open hole sits against the pressure in the hole. */
export interface LayerReading {
  layer: Layer;
  /** Feet of this layer between the casing shoe and the bottom of the hole. */
  openFt: number;
  /** Deepest open point of the layer, ft (where the kick side is read). */
  depthFt: number;
  /** Pore pressure minus hole pressure at the deepest open point, psi (positive means underbalanced). */
  underbalancePsi: number;
  /** Hole pressure minus fracture pressure at the worst open point, psi (positive means losses). */
  overFracPsi: number;
  /** Depth of that worst point, ft (where mud would go). */
  lossDepthFt: number;
  /** Hole pressure minus pore pressure at the deepest open point, psi (positive means overbalanced). */
  overbalancePsi: number;
  influxBblPerMin: number;
  lossBblPerMin: number;
}

export interface OpenHoleReading {
  layers: LayerReading[];
  /** Total influx from every underbalanced permeable layer, bbl/min. */
  influxBblPerMin: number;
  /** Total losses to every fractured layer, bbl/min. */
  lossBblPerMin: number;
  /** Smallest gap to the fracture pressure in open hole, ppg (the kick tolerance side). */
  fracMarginPpg: number;
  /** Smallest gap above pore pressure in open permeable hole, ppg (the kick side). */
  poreMarginPpg: number;
}

/**
 * Reads the whole open hole (below the casing shoe, above the bit) against
 * the pressure in the hole.
 *
 * `pressure` is either the pressure as one ppg equivalent everywhere (the
 * ECD, say), or a function giving the pressure in psi at any depth, which is
 * what the fluid column gives: gas and kill mud make it differ with depth,
 * and pressure held at the surface counts most at the shoe.
 *
 * The kick side is read at each layer's deepest open point; the loss side at
 * whichever end of the layer is worse.
 *
 * Depths here are TVD. On a directional well `openFt(top, base)` gives the
 * feet of hole along the path inside a layer's open band (the influx cap
 * included, docs/rules/FIREWEED.md section 2), and `holeDepthFt` is the
 * deepest TVD the open hole reaches; on a vertical well the open feet are
 * just base - top.
 */
export function readOpenHole(
  layers: readonly Layer[],
  shoeFt: number,
  holeDepthFt: number,
  pressure: number | ((depthFt: number) => number),
  openFt?: (topFt: number, baseFt: number) => number,
): OpenHoleReading {
  const psiAt = typeof pressure === 'number' ? (ft: number) => hydrostaticPsi(pressure, ft) : pressure;
  const out: LayerReading[] = [];
  let influx = 0;
  let loss = 0;
  let fracMargin = Infinity;
  let poreMargin = Infinity;

  for (const layer of layers) {
    const top = Math.max(layer.topFt, shoeFt);
    const base = Math.min(layer.baseFt, holeDepthFt);
    if (base - top <= 0) continue;
    const layerOpenFt = openFt ? openFt(top, base) : base - top;

    const atBase = psiAt(base);
    const underbalancePsi = hydrostaticPsi(layer.porePpg, base) - atBase;
    // The fracture side: check both ends (pressure held at the surface makes
    // the top the weak end; heavy mud below light fluid can make it the base).
    const ends = [top > 0 ? top : Math.min(base, 1), base];
    let overFracPsi = -Infinity;
    let lossDepthFt = base;
    for (const ft of ends) {
      const over = psiAt(ft) - hydrostaticPsi(layer.fracPpg, ft);
      if (over > overFracPsi) {
        overFracPsi = over;
        lossDepthFt = ft;
      }
      fracMargin = Math.min(fracMargin, -over / (PSI_PER_FT_PER_PPG * ft));
    }
    const layerInflux = layer.permeable ? influxBblPerMin(layer.cPerm, underbalancePsi, layerOpenFt) : 0;
    const layerLoss = lossBblPerMin(layer.cLoss, overFracPsi, layerOpenFt);

    influx += layerInflux;
    loss += layerLoss;
    if (layer.permeable) poreMargin = Math.min(poreMargin, -underbalancePsi / (PSI_PER_FT_PER_PPG * base));

    out.push({
      layer,
      openFt: layerOpenFt,
      depthFt: base,
      underbalancePsi,
      overFracPsi,
      lossDepthFt,
      overbalancePsi: -underbalancePsi,
      influxBblPerMin: layerInflux,
      lossBblPerMin: layerLoss,
    });
  }

  return {
    layers: out,
    influxBblPerMin: influx,
    lossBblPerMin: loss,
    fracMarginPpg: fracMargin,
    poreMarginPpg: poreMargin,
  };
}

/**
 * Differential sticking risk: the pipe has sat still too long with a big
 * overbalance against open permeable rock, so the mud pressure can press it
 * into the wall.
 */
export function differentialStickingRisk(reading: OpenHoleReading, stillMinutes: number): boolean {
  const { overbalancePsi, stillMinutes: limit } = tuning.sticking;
  if (stillMinutes <= limit) return false;
  return reading.layers.some((r) => r.layer.permeable && r.overbalancePsi > overbalancePsi);
}

/** Open area of the choke, sq in, for an opening from 0 (shut) to 1 (wide open). */
export function chokeAreaSqIn(opening: number): number {
  const c = tuning.choke;
  const x = Math.min(1, Math.max(0, opening));
  return c.maxAreaSqIn * Math.pow(x, c.curve);
}

/**
 * Back-pressure the choke holds, psi (plan v2, the nozzle formula):
 *   P = MW x Q^2 / (12031 x A^2)
 * Q in gpm through it, A its open area in sq in. A shut choke holds anything.
 */
export function chokePsi(ppg: number, gpm: number, opening: number): number {
  if (gpm <= 0) return 0;
  const a = chokeAreaSqIn(opening);
  if (a <= 0) return Infinity;
  return (ppg * gpm * gpm) / (tuning.choke.constant * a * a);
}

/** The same formula turned round: how much the choke passes, gpm, at a pressure. */
export function chokeGpm(psi: number, ppg: number, opening: number): number {
  const a = chokeAreaSqIn(opening);
  if (psi <= 0 || a <= 0 || ppg <= 0) return 0;
  return a * Math.sqrt((tuning.choke.constant * psi) / ppg);
}
