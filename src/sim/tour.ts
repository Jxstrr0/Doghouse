// One tour on one well: the sim the cab screen drives.
//
// The whole tour lives in one plain object (TourState) that can be saved as
// JSON and loaded again: no classes, no functions, the random streams kept as
// numbers. `step` moves it forward by some game seconds using the driller's
// fader settings; `act` presses a button. Screens read `state.live` and never
// change the state themselves.
//
// What is in the hole is plan v2's fluid column (column.ts): mud, kill mud
// and kick fluid moving down the string and up the annulus. Pressures,
// kicks, losses, the pit and the shut-in all come from it. Shut in, the well
// is closed and fluid only leaves through the choke.
//
// The well file is the forecast; the sim drills the truth (truth.ts), drawn
// from the seed when the tour starts. The screens show the forecast window,
// and the truth shows through as kicks, gas and drilling breaks. Casing is
// run at the plan's casing points, and a leak-off test after drilling out
// measures what the new shoe really holds.
//
// Pure: no DOM, no clock, no Math.random.

import casingTuning from '../data/tuning/casing.json';
import drill from '../data/tuning/drilling.json';
import wellTuning from '../data/tuning/well.json';
import {
  REGIONS,
  RIGS,
  WELLS,
  layerAt,
  toPressureLayer,
  type BitType,
  type FormationFluid,
  type RegionSpec,
  type RigSpec,
  type RockType,
  type WellSpec,
} from './data';
import {
  addAtBottom,
  annulusLayout,
  annulusPsiAt,
  averagePpg,
  createColumn,
  deepen,
  expandGas,
  fluidLevelFt,
  gasBbl,
  influx as influxSlug,
  kickFluidBbl,
  loseAt,
  migrate,
  overflowTop,
  pump,
  solveClosedWell,
  stringHydrostaticPsi,
  takeTop,
  type Column,
  type Geometry,
  type Slug,
} from './column';
import {
  annularVelocityFtMin,
  annulusBbl,
  bitWearPct,
  clamp,
  isBitBouncing,
  ropFtPerHr,
  temperatureF,
} from './drilling';
import { createRadio, say, type RadioLog } from './radio';
import { createStreams, loadStreams, saveStreams, type RngStreams, type RngStreamsState } from './rng';
import { drawTruth, trueLayerAt, withShoe, type TrueLayer, type Truth } from './truth';
import {
  annularLossPsi,
  annulusCapacityBblPerFt,
  bitLossPsi,
  chokeGpm,
  differentialStickingRisk,
  killMudPpg,
  maaspPsi,
  pipeCapacityBblPerFt,
  readOpenHole,
  stringLossPsi,
  type Layer,
} from './well';

/**
 * A margin reading when there's nothing to measure against (no open
 * permeable rock, say). A plain big number rather than Infinity, because
 * Infinity doesn't survive a JSON save.
 */
export const NO_MARGIN = 99;

/** Bump when the shape of TourState changes, and add a migration. */
export const TOUR_STATE_VERSION = 4; // 3: the fluid column (plan v2). 4: forecast and truth, casing points, shoe tests

/** What the rig is doing. */
export type Mode =
  | 'drilling' // faders in charge (on or off bottom)
  | 'connection' // adding a stand: pumps and rotary off
  | 'flowCheck' // pumps off, watching the well for flow
  | 'shutIn' // BOP closed
  | 'trip' // pulling out for a new bit and running back in
  | 'casingPoint' // at a planned casing point, waiting to run casing
  | 'casing' // the crew is running and cementing casing
  | 'leakOff' // testing the new shoe
  | 'td' // at total depth, waiting to run casing
  | 'done' // casing run, well handed over
  | 'lost'; // a blowout: the crew is off the rig and the well is gone

/** How a well was lost. */
export type LostReason = 'bop' | 'openFlow' | 'underground';

/** The driller's fader settings, in real units. */
export interface Inputs {
  wobKlb: number;
  rpm: number;
  gpm: number;
  mudTargetPpg: number;
  /** Choke opening, 0 (closed) to 1 (open). Only matters when shut in. */
  chokeOpen: number;
}

/** The deepest casing shoe. */
export interface Shoe {
  ft: number;
  /** What the shoe really holds, as a mud weight, ppg (hidden until the leak-off test). */
  strengthPpg: number;
  /** What the leak-off test measured, ppg, or null before the test. */
  testedPpg: number | null;
  /** The forecast fracture pressure at the shoe, ppg (MAASP uses it until the test). */
  forecastPpg: number;
  poorCement: boolean;
  /** Pushed past what it holds: it now holds less and takes mud more easily. */
  broken: boolean;
}

/** A button on the action bar. */
export type Action = 'flowCheck' | 'shutIn' | 'openUp' | 'bitTrip' | 'runCasing';

/** Gas on its way up to the shakers. */
interface GasParcel {
  units: number;
  outAtBbl: number;
}

/** Readings worked out on the last step, for the screens. */
export interface Live {
  /** Fader values after the rig state overrides them (pumps off on a connection...). */
  wobKlb: number;
  rpm: number;
  gpm: number;
  ropFtHr: number;
  ecdPpg: number;
  /** Pressure in the hole as a ppg equivalent, including choke back-pressure. */
  wellborePpg: number;
  /** The drillpipe gauge, psi (pump pressure, or SIDPP shut in). Lags choke moves a little. */
  sppPsi: number;
  /** Bottomhole pressure, psi. */
  bhpPsi: number;
  influxBblMin: number;
  lossBblMin: number;
  /** What is coming out of the well at the surface, bbl/min (flowline, or the choke shut in). */
  flowOutBblMin: number;
  /** Returns compared with pump rate, percent (100 = even). */
  returnsPct: number;
  /** Kick fluid (gas, oil, water) in the annulus, bbl. */
  kickInHoleBbl: number;
  /** Gas in the annulus at its present size, bbl. */
  gasInHoleBbl: number;
  /** Depth of the mud level in the annulus, ft (0 when full). */
  fluidLevelFt: number;
  /** Average mud weight in the annulus, ppg (the mud out, as against the pit's mud in). */
  annulusPpg: number;
  /** Gap between the hole pressure and the weakest fracture pressure, ppg. */
  fracMarginPpg: number;
  /** Gap between the hole pressure and the highest open pore pressure, ppg. */
  poreMarginPpg: number;
  /** Annulus mud weight minus the highest open pore pressure, ppg (the pumps-off margin). */
  staticMarginPpg: number;
  temperatureF: number;
  dragPct: number;
  rock: RockType;
  bitBouncing: boolean;
  stickingRisk: boolean;
  /** Shut-in pressures, psi (0 when not shut in). */
  sidppPsi: number;
  sicpPsi: number;
  /** Shut-in pressures have settled and can be read. */
  shutInSettled: boolean;
  killMudPpg: number;
  /** Pressure on the casing at surface, psi (the shut-in casing pressure; 0 when open). */
  casingPsi: number;
  /** The most casing pressure the shoe can take with this mud, psi (from the leak-off test once run). */
  maaspPsi: number;
  /** Depth of the deepest casing shoe, ft. */
  shoeFt: number;
  /**
   * The forecast mud window for the open hole, ppg: the highest forecast pore
   * pressure of the open sands, and the weakest forecast fracture pressure
   * (the shoe's leak-off result once tested). null where there's nothing to
   * read. This is what the player was told, not the truth.
   */
  windowPorePpg: number | null;
  windowFracPpg: number | null;
}

export interface TourState {
  version: number;
  seed: string;
  wellId: string;
  rng: RngStreamsState;
  /** Game seconds since the tour started. */
  seconds: number;
  mode: Mode;
  /** Seconds left in a timed mode (connection, flow check, trip). */
  modeSecondsLeft: number;

  holeDepthFt: number;
  nextConnectionFt: number;
  /** Index of the layer the bit last drilled, for "into the sand" calls. */
  layerIndex: number;
  /** Highest layer index the mud logger has already warned about. */
  warnedLayer: number;

  bit: { type: BitType; lifePct: number; ftDrilled: number; count: number };
  /** The mud in the pits (what the pumps take) and what the hopper is mixing it toward. */
  mud: { ppg: number; targetPpg: number };
  hole: { cuttingsPct: number; swellPct: number };

  /** The well as it really is: the forecast plus the seed's offsets, drawn once at the start. */
  truth: Truth;
  /** The deepest casing shoe. */
  shoe: Shoe;
  /** The next planned casing point (index into the well file's list), and whether its job is paid for. */
  casing: { next: number; paid: boolean };

  /** What is in the hole: the string and the annulus, slug by slug. */
  column: Column;
  /** Pressure held at the surface with the BOP shut (the casing gauge), psi. */
  surfacePsi: number;
  /** The drillpipe gauge as it reads, psi (follows the true pressure a little late). */
  dpPsi: number;

  /**
   * The pit, bbl. gainBbl is the true gain (+) or loss (-) since the tour
   * started; shownBbl is what the gauge last read. The rest are totals.
   */
  pit: { gainBbl: number; shownBbl: number; nextReadAt: number; influxBbl: number; lossBbl: number; ventedBbl: number };
  /**
   * Gas at the shakers, units. Background wanders; creep is background gas
   * from rock the mud only just holds; arrived is kick and connection gas.
   */
  gas: { backgroundUnits: number; creepUnits: number; arrivedUnits: number; parcels: GasParcel[]; nextWanderAt: number };
  /** Total mud pumped this tour, bbl (times connection gas). */
  circulatedBbl: number;

  shutIn: { announced: boolean; settledSeconds: number; lastDpPsi: number; stillSeconds: number };
  /** Mud gone into broken-down rock while the well kicks, bbl (an underground blowout builds). */
  undergroundBbl: number;
  lost: null | { reason: LostReason; atSeconds: number };
  flowCheck: { sawFlow: boolean };
  /** Seconds the pipe has sat without turning. */
  stillSeconds: number;
  /** Rolling average drilling rate (ft/hr) for spotting a drilling break. */
  ropAvgFtHr: number;

  money: { rig: number; bits: number; mud: number; casing: number };
  stats: { maxGainBbl: number; shutIns: number; tdAtSeconds: number | null; maxCasingPsi: number };

  radio: RadioLog;
  live: Live;
}

/** Starts a tour on a well. The seed makes every random choice repeatable. */
export function createTour(wellId: string, seed: string): TourState {
  const well = getWell(wellId);
  const streams = createStreams(`${wellId}:${seed}`);
  const g = drill.gas;
  const rig = RIGS[well.rig];
  // The truth is drawn first, from its own stream, so it never depends on play.
  const truth = drawTruth(well, regionOf(well), streams.rock);
  // The surface casing was set and tested before the tour.
  const surface = trueLayerAt(truth.layers, well.shoeFt).fracPpg;
  const shoe: Shoe = {
    ft: well.shoeFt,
    strengthPpg: surface,
    testedPpg: surface,
    forecastPpg: layerAt(well, well.shoeFt).fracPpg,
    poorCement: false,
    broken: false,
  };
  const state: TourState = {
    version: TOUR_STATE_VERSION,
    seed,
    wellId,
    rng: saveStreams(streams),
    seconds: 0,
    mode: 'drilling',
    modeSecondsLeft: 0,
    holeDepthFt: well.startDepthFt,
    nextConnectionFt: well.startDepthFt + rig.standFt,
    layerIndex: layerIndexAt(well, well.startDepthFt),
    warnedLayer: layerIndexAt(well, well.startDepthFt),
    bit: { type: well.bit, lifePct: 100, ftDrilled: 0, count: 1 },
    mud: { ppg: well.startMudPpg, targetPpg: well.startMudPpg },
    hole: { cuttingsPct: 0, swellPct: 0 },
    truth,
    shoe,
    casing: { next: 0, paid: false },
    column: createColumn(geometry(rig, well.startDepthFt), well.startMudPpg),
    surfacePsi: 0,
    dpPsi: 0,
    pit: { gainBbl: 0, shownBbl: 0, nextReadAt: drill.pit.readEverySeconds, influxBbl: 0, lossBbl: 0, ventedBbl: 0 },
    gas: {
      backgroundUnits: streams.gas.range(g.backgroundMin, g.backgroundMax),
      creepUnits: 0,
      arrivedUnits: 0,
      parcels: [],
      nextWanderAt: 60,
    },
    circulatedBbl: 0,
    shutIn: { announced: false, settledSeconds: 0, lastDpPsi: 0, stillSeconds: 0 },
    undergroundBbl: 0,
    lost: null,
    flowCheck: { sawFlow: false },
    stillSeconds: 0,
    ropAvgFtHr: 0,
    money: { rig: 0, bits: drill.bit.price[well.bit], mud: 0, casing: 0 },
    stats: { maxGainBbl: 0, shutIns: 0, tdAtSeconds: null, maxCasingPsi: 0 },
    radio: createRadio(),
    live: emptyLive(well, shoe),
  };
  state.rng = saveStreams(streams);
  // The toolpush's briefing: where the pay sand is and what it wants.
  const pay = deepestPermeable(well);
  if (pay) {
    say(state.radio, 0, 'toolpush', 'radio.briefing', 'info', {
      depthFt: pay.topFt,
      ppg: round1(pay.porePpg + 0.2),
    });
  }
  const flagged = well.possibleTransition;
  if (flagged) {
    say(state.radio, 0, 'toolpush', 'radio.transitionFlag', 'info', { topFt: flagged.topFt, baseFt: flagged.baseFt }, 0);
  }
  return state;
}

/** Moves the tour forward by `dtSeconds` of game time (1 or less per call). */
export function step(state: TourState, inputs: Inputs, dtSeconds: number): void {
  if (dtSeconds <= 0 || state.mode === 'done' || state.mode === 'lost') return;
  const well = getWell(state.wellId);
  const rig = RIGS[well.rig];
  const streams = loadStreams(state.rng);
  const dt = Math.min(dtSeconds, 1);
  const minutes = dt / 60;
  state.seconds += dt;

  // 1. What the rig is actually doing, after the rig state has its say.
  const target = clamp(inputs.mudTargetPpg, rig.mudPpg[0], rig.mudPpg[1]);
  state.mud.targetPpg = target;
  let wob = clamp(inputs.wobKlb, rig.wobKlb[0], rig.wobKlb[1]);
  let rpm = clamp(inputs.rpm, rig.rpm[0], rig.rpm[1]);
  let gpm = clamp(inputs.gpm, rig.gpm[0], rig.gpm[1]);
  const shut = state.mode === 'shutIn';
  if (shut) {
    // Off bottom, not turning; the pumps may still circulate through the choke.
    wob = 0;
    rpm = 0;
  } else if (state.mode !== 'drilling') {
    wob = 0;
    rpm = 0;
    gpm = 0;
  }

  // 2. The hopper mixes the pits toward the mud fader's weight.
  mixMud(state, target, rig.pumps, minutes);

  // 3. The pumps push pit mud down the string; the same comes out of the bit.
  const depth = state.holeDepthFt;
  const geo = geometry(rig, depth);
  const col = state.column;
  const pumpedBbl = (gpm / 42) * minutes;
  pump(col, pumpedBbl, state.mud.ppg);
  state.circulatedBbl += pumpedBbl;

  // 4. With the pumps off, gas slips up through the mud by itself.
  if (gpm <= 0) migrate(col, geo, (wellTuning.column.gasMigrationFtPerHour * dt) / 3600);

  // 5. The surface: shut in, fluid only leaves through the choke and the
  // closed well squeezes up; open, whatever no longer fits flows out.
  const friction = annularLossPsi(averagePpg(col.annulus), gpm, depth);
  let out: Slug[];
  let surfacePsi = 0;
  if (shut) {
    const choke = clamp(inputs.chokeOpen, 0, 1);
    const r = solveClosedWell(col, geo, friction, (psi, ppg) => (chokeGpm(psi, ppg, choke) / 42) * minutes);
    surfacePsi = r.surfacePsi;
    out = takeTop(col, r.outBbl);
    expandGas(col, geo, surfacePsi, friction);
  } else {
    expandGas(col, geo, 0, friction);
    out = overflowTop(col, geo);
  }
  state.surfacePsi = surfacePsi;
  const outBbl = takeReturns(state, out, pumpedBbl);

  // 6. Pressure down the hole, and how each open layer takes it.
  const layout = annulusLayout(col, geo);
  const psiAt = (ft: number): number => annulusPsiAt(layout, ft, surfacePsi, friction, depth);
  const bhp = psiAt(depth);
  const layers = shoeLayers(state);
  const hole = readOpenHole(layers, state.shoe.ft, depth, psiAt);

  // 7. Kicks come in at the bottom, as one slug of whichever fluid most of
  // it is (so two zones kicking at once don't make a stack of thin slugs);
  // losses leave at the weak point.
  const influxBbl = hole.influxBblPerMin * minutes;
  if (influxBbl > 0) {
    const byFluid: Record<FormationFluid, number> = { gas: 0, oil: 0, water: 0 };
    for (const r of hole.layers) byFluid[(r.layer as TrueLayer).fluid] += r.influxBblPerMin;
    const main = (Object.keys(byFluid) as FormationFluid[]).reduce((a, b) => (byFluid[b] > byFluid[a] ? b : a));
    addAtBottom(col, influxSlug(main, influxBbl, bhp));
    state.pit.influxBbl += influxBbl;
  }
  for (const r of hole.layers) {
    if (r.lossBblPerMin > 0) {
      const lost = loseAt(col, geo, r.lossDepthFt, r.lossBblPerMin * minutes);
      state.pit.lossBbl += lost;
      state.money.mud += lost * drill.mud.dollarsPerBbl;
    }
  }
  // Mud pouring into broken rock while the well kicks below it: an
  // underground blowout building.
  if (hole.lossBblPerMin > 0 && hole.influxBblPerMin > 0) state.undergroundBbl += hole.lossBblPerMin * minutes;
  // Mud going into the rock just under the shoe breaks the shoe down.
  const weakBase = state.shoe.ft + wellTuning.losses.weakZoneFt;
  if (!state.shoe.broken && hole.layers.some((r) => r.lossBblPerMin > 0 && r.lossDepthFt <= weakBase)) breakShoe(state, stringPpgOf(col));

  // 8. Drilling.
  const rock = layerAt(well, depth).rock;
  let rop = 0;
  if (state.mode === 'drilling' && gpm >= drill.rop.minGpmToDrill) {
    // The bit feels the true pore pressure: drilling breaks come from the truth.
    const overPsi = bhp - trueLayerAt(state.truth.layers, depth).porePpg * wellTuning.psiPerFtPerPpg * depth;
    rop = ropFtPerHr({
      rock,
      bit: state.bit.type,
      wobKlb: wob,
      rpm,
      bitLifePct: state.bit.lifePct,
      overbalancePsi: overPsi,
      holePct: holePct(state),
    });
    if (rop > 0) drillAhead(state, well, rop, { wob, rpm, gpm }, dt);
  }
  updateRopAverage(state, rop, dt);
  if (state.mode === 'drilling') arrivals(state, well);

  // 9. Hole condition: shale swells in water-based mud; good flow cleans.
  updateHole(state, well, gpm, rpm, minutes);
  state.stillSeconds = rpm > 0 ? 0 : state.stillSeconds + dt;

  // 10. Gas at the shakers.
  updateGas(state, streams, bitMarginPpg(state), dt);

  // 11. The pit gauge reads every 30 s (no electronic sensors yet).
  state.stats.maxGainBbl = Math.max(state.stats.maxGainBbl, state.pit.gainBbl);
  if (state.seconds >= state.pit.nextReadAt) {
    state.pit.shownBbl = state.pit.gainBbl;
    state.pit.nextReadAt = state.seconds + drill.pit.readEverySeconds;
  }

  // 12. Money: the rig's day rate runs every second.
  state.money.rig += (rig.dayRate / 86400) * dt;

  // 13. The drillpipe gauge: pump pressure while pumping (friction in the
  // string and across the bit, plus whatever the annulus side holds), the
  // shut-in drillpipe pressure with the pumps off. A choke move reaches it
  // about a second per 1,000 ft late.
  const stringPpg = stringPpgOf(col);
  const bitPpg = col.string[col.string.length - 1]?.ppg ?? stringPpg;
  const dpTrue = Math.max(
    0,
    bhp - stringHydrostaticPsi(col, geo) + stringLossPsi(stringPpg, gpm, depth) + bitLossPsi(bitPpg, gpm),
  );
  const lag = Math.max(1e-6, (depth / 1000) * wellTuning.standpipe.lagSecondsPer1000Ft);
  state.dpPsi += (dpTrue - state.dpPsi) * Math.min(1, dt / lag);
  const settled = updateSettling(state, gpm, dt);

  // 14. Readings for the screens.
  const flowInBblMin = gpm / 42;
  const flowOutBblMin = outBbl / minutes;
  const openPermeable = layers.filter((l) => l.permeable && l.topFt < depth && l.baseFt > state.shoe.ft);
  const maxPore = openPermeable.reduce((m, l) => Math.max(m, l.porePpg), 0);
  const annulusPpg = averagePpg(col.annulus);
  const toPpg = wellTuning.psiPerFtPerPpg * depth;
  const sidpp = shut ? state.dpPsi : 0;
  const casingPsi = shut ? surfacePsi : 0;
  state.stats.maxCasingPsi = Math.max(state.stats.maxCasingPsi, casingPsi);
  state.live = {
    wobKlb: wob,
    rpm,
    gpm,
    ropFtHr: rop,
    ecdPpg: (bhp - surfacePsi) / toPpg,
    wellborePpg: bhp / toPpg,
    sppPsi: state.dpPsi,
    bhpPsi: bhp,
    influxBblMin: hole.influxBblPerMin,
    lossBblMin: hole.lossBblPerMin,
    flowOutBblMin,
    returnsPct: flowInBblMin > 0 ? (100 * flowOutBblMin) / flowInBblMin : 0,
    kickInHoleBbl: kickFluidBbl(col),
    gasInHoleBbl: gasBbl(col),
    fluidLevelFt: fluidLevelFt(col, geo),
    annulusPpg,
    fracMarginPpg: margin(hole.fracMarginPpg),
    poreMarginPpg: openPermeable.length ? margin(hole.poreMarginPpg) : NO_MARGIN,
    staticMarginPpg: openPermeable.length ? annulusPpg - maxPore : NO_MARGIN,
    temperatureF: temperatureF(depth, regionOf(well).tempGradientPer100Ft),
    dragPct: dragPct(state),
    rock,
    bitBouncing: rop > 0 && isBitBouncing({ rock, bit: state.bit.type, wobKlb: wob, rpm }),
    stickingRisk: differentialStickingRisk(hole, state.stillSeconds / 60),
    sidppPsi: sidpp,
    sicpPsi: casingPsi,
    shutInSettled: settled,
    killMudPpg: settled ? killMudPpg(stringPpg, sidpp, depth) : state.mud.ppg,
    casingPsi,
    maaspPsi: shoeMaaspPsi(state.shoe, stringPpg),
    shoeFt: state.shoe.ft,
    ...forecastWindow(well, state.shoe, depth),
  };

  // 15. Timed modes run out; a blowout ends the well.
  tickMode(state, well, streams);
  checkBlowout(state, rig.bopPsi);

  // 16. The crew speaks up when something changes.
  crewCalls(state);

  state.rng = saveStreams(streams);
}

/** Presses a button on the action bar. Returns false if it can't be done now. */
export function act(state: TourState, action: Action): boolean {
  const well = getWell(state.wellId);
  const t = state.seconds;
  switch (action) {
    case 'flowCheck':
      if (state.mode !== 'drilling') return false;
      state.mode = 'flowCheck';
      state.modeSecondsLeft = drill.flowCheck.minutes * 60;
      state.flowCheck.sawFlow = false;
      say(state.radio, t, 'toolpush', 'radio.flowCheckStart', 'info', {}, 0);
      return true;

    case 'shutIn':
      if (state.mode === 'shutIn' || state.mode === 'done' || state.mode === 'lost') return false;
      state.mode = 'shutIn';
      state.modeSecondsLeft = 0;
      state.shutIn = { announced: false, settledSeconds: 0, lastDpPsi: state.dpPsi, stillSeconds: 0 };
      state.stats.shutIns += 1;
      say(state.radio, t, 'floorhand', 'radio.shutIn', 'warn', {}, 0);
      return true;

    case 'openUp': {
      if (state.mode !== 'shutIn') return false;
      const dead = drill.shutIn.deadWithinPsi;
      const stillLive = state.live.sidppPsi > dead || state.live.casingPsi > dead;
      state.mode = restingMode(state, well);
      state.shutIn = { announced: false, settledSeconds: 0, lastDpPsi: state.dpPsi, stillSeconds: 0 };
      say(state.radio, t, 'toolpush', stillLive ? 'radio.openUpLive' : 'radio.openUpDead', stillLive ? 'danger' : 'info', {}, 0);
      return true;
    }

    case 'bitTrip':
      if (state.mode !== 'drilling' && state.mode !== 'td' && state.mode !== 'casingPoint') return false;
      state.mode = 'trip';
      state.modeSecondsLeft = (state.holeDepthFt / 1000) * drill.bit.tripHoursPer1000Ft * 3600;
      say(state.radio, t, 'toolpush', 'radio.tripStart', 'info', { hours: round1(state.modeSecondsLeft / 3600) }, 0);
      return true;

    case 'runCasing': {
      if (state.mode === 'td') {
        // Production casing at TD: the completions crew takes it from here.
        state.mode = 'done';
        say(state.radio, t, 'toolpush', 'radio.handover', 'info', {}, 0);
        return true;
      }
      if (state.mode !== 'casingPoint') return false;
      const c = casingTuning;
      const ft = state.holeDepthFt;
      // Paid once, even if a shut-in interrupts the job and it starts again.
      if (!state.casing.paid) {
        state.money.casing += ft * c.dollarsPerFt + c.cementJobDollars;
        state.casing.paid = true;
      }
      // Trip the bit out, run the casing, cement it, trip back in.
      const hours = (ft / 1000) * (drill.bit.tripHoursPer1000Ft + c.runHoursPer1000Ft) + c.cementHours;
      state.mode = 'casing';
      state.modeSecondsLeft = hours * 3600;
      say(state.radio, t, 'toolpush', 'radio.casingStart', 'info', { hours: round1(hours) }, 0);
      return true;
    }
  }
}

/** What the tour has cost so far, dollars. */
export function spent(state: TourState): number {
  return state.money.rig + state.money.bits + state.money.mud + state.money.casing;
}

/** The well's budget minus what's spent, dollars. */
export function budgetLeft(state: TourState): number {
  return getWell(state.wellId).budget - spent(state);
}

/** Gas at the shakers, units: background, creep and anything arriving. */
export function gasUnits(state: TourState): number {
  return state.gas.backgroundUnits + state.gas.creepUnits + state.gas.arrivedUnits;
}

/** Pit gain (+) or loss (-) right now, bbl, before the gauge's delay. */
export function pitGain(state: TourState): number {
  return state.pit.gainBbl;
}

/** The hole's shape at the bit's depth, from the rig's pipe and hole sizes. */
export function geometryOf(state: TourState): Geometry {
  return geometry(RIGS[getWell(state.wellId).rig], state.holeDepthFt);
}

/** Hole condition, 0 to 100. */
export function holePct(state: TourState): number {
  return clamp(100 - state.hole.cuttingsPct - state.hole.swellPct, 0, 100);
}

/** Drag, percent over the string's free weight. */
export function dragPct(state: TourState): number {
  const h = drill.hole;
  return h.baseDragPct + h.cuttingsDragPctPer100Ft * state.hole.cuttingsPct + h.dragPerSwellPct * state.hole.swellPct;
}

export function getWell(id: string): WellSpec {
  const well = WELLS[id];
  if (!well) throw new Error(`Unknown well ${id}`);
  return well;
}

// ---------------------------------------------------------------------------
// The pieces of a step.

/** The hopper: the pits move toward the target weight, about 0.1 ppg per 10 minutes per pump. */
function mixMud(state: TourState, target: number, pumps: number, minutes: number): void {
  const rate = (drill.mud.mixPpgPer10Min * pumps * minutes) / 10;
  const before = state.mud.ppg;
  const gap = target - before;
  state.mud.ppg = before + clamp(gap, -rate, rate);
  const added = state.mud.ppg - before;
  if (added > 0) state.money.mud += added * drill.mud.activeSystemBbl * drill.mud.weightUpDollarsPerPpgBbl;
}

/**
 * What came out at the surface this step: liquid goes back to the pits
 * (the gain is what came out less what was pumped), gas leaves through the
 * shakers or the flare and shows as gas units. Returns the bbl that came out.
 */
function takeReturns(state: TourState, out: Slug[], pumpedBbl: number): number {
  const g = drill.gas;
  let total = 0;
  let liquid = 0;
  for (const slug of out) {
    total += slug.bbl;
    if (slug.fluid === 'gas') {
      state.pit.ventedBbl += slug.bbl;
      state.gas.arrivedUnits += (slug.pv / g.kickGasRefPsi) * g.unitsPerKickBbl;
    } else {
      liquid += slug.bbl;
      if (slug.fluid === 'oil') state.gas.arrivedUnits += slug.bbl * g.unitsPerOilBbl;
    }
  }
  state.pit.gainBbl += liquid - pumpedBbl;
  return total;
}

/**
 * Shut in with the pumps off, the pressures count as settled once the
 * drillpipe gauge has nearly stopped moving for a while. Returns whether
 * they have.
 */
function updateSettling(state: TourState, gpm: number, dt: number): boolean {
  if (state.mode !== 'shutIn' || gpm > 0) {
    state.shutIn.settledSeconds = 0;
    state.shutIn.stillSeconds = 0;
    state.shutIn.lastDpPsi = state.dpPsi;
    return false;
  }
  const s = drill.shutIn;
  const ratePerMin = (Math.abs(state.dpPsi - state.shutIn.lastDpPsi) / dt) * 60;
  state.shutIn.lastDpPsi = state.dpPsi;
  state.shutIn.stillSeconds += dt;
  state.shutIn.settledSeconds = ratePerMin < s.settledPsiPerMin ? state.shutIn.settledSeconds + dt : 0;
  return state.shutIn.settledSeconds >= s.settledSeconds || state.shutIn.stillSeconds >= s.maxSettleMinutes * 60;
}

/** A blowout ends the well: too much pressure for the BOP, an open well flowing hard, or an underground blowout. */
function checkBlowout(state: TourState, bopPsi: number): void {
  if (state.mode === 'lost' || state.mode === 'done') return;
  const b = drill.blowout;
  let reason: LostReason | null = null;
  if (state.surfacePsi > bopPsi) reason = 'bop';
  else if (state.mode !== 'shutIn' && state.pit.gainBbl > b.openGainBbl) reason = 'openFlow';
  else if (state.undergroundBbl > b.undergroundLossBbl) reason = 'underground';
  if (!reason) return;
  state.mode = 'lost';
  state.modeSecondsLeft = 0;
  state.lost = { reason, atSeconds: state.seconds };
  say(state.radio, state.seconds, 'toolpush', `radio.lost.${reason}`, 'danger', {}, 0);
}

function drillAhead(
  state: TourState,
  well: WellSpec,
  rop: number,
  c: { wob: number; rpm: number; gpm: number },
  dt: number,
): void {
  let stop = Math.min(state.nextConnectionFt, well.tdFt, nextCasingFt(state, well));
  if (state.shoe.testedPpg === null) stop = Math.min(stop, leakOffFt(state));
  const ft = Math.min((rop * dt) / 3600, stop - state.holeDepthFt);
  if (ft <= 0) return;
  const rock = layerAt(well, state.holeDepthFt).rock;
  state.holeDepthFt += ft;
  // The new hole and the new pipe fill with mud (the mud hand tops up the pits).
  deepen(state.column, geometry(RIGS[well.rig], state.holeDepthFt), ft, state.mud.ppg);
  state.bit.ftDrilled += ft;
  state.bit.lifePct = Math.max(0, state.bit.lifePct - bitWearPct({ rock, bit: state.bit.type, wobKlb: c.wob, rpm: c.rpm, feet: ft }));
  // Drilled solids creep the mud weight up.
  state.mud.ppg += (drill.mud.driftPpgPer1000Ft * ft) / 1000;
  // Too little flow leaves a cuttings bed behind.
  if (annularVelocityFtMin(c.gpm, RIGS[well.rig]) < drill.hole.minAnnularVelocityFtMin) {
    state.hole.cuttingsPct += (drill.hole.cuttingsDragPctPer100Ft * ft) / 100;
  }

  // A new rock layer.
  const index = layerIndexAt(well, state.holeDepthFt);
  if (index !== state.layerIndex) {
    state.layerIndex = index;
    const layer = well.layers[index];
    if (layer) {
      say(state.radio, state.seconds, 'mudLogger', 'radio.newRock', 'info', { rock: layer.rock, depthFt: Math.round(layer.topFt) }, 0);
    }
  }

  lookAhead(state, well);
}

/**
 * Where drilling stops: TD, a casing point, the leak-off test after drilling
 * out a new shoe, or the next connection. Checked every drilling step, so a
 * stop that comes due while the well was shut in still happens.
 */
function arrivals(state: TourState, well: WellSpec): void {
  const t = state.seconds;
  const depth = state.holeDepthFt;
  const casingFt = nextCasingFt(state, well);
  if (depth >= well.tdFt - 1e-6) {
    state.holeDepthFt = well.tdFt;
    state.mode = 'td';
    state.stats.tdAtSeconds = t;
    say(state.radio, t, 'toolpush', 'radio.td', 'info', { depthFt: well.tdFt }, 0);
  } else if (depth >= casingFt - 1e-6) {
    state.holeDepthFt = casingFt;
    state.mode = 'casingPoint';
    say(state.radio, t, 'toolpush', 'radio.casingPoint', 'info', { depthFt: casingFt }, 0);
  } else if (state.shoe.testedPpg === null && depth >= leakOffFt(state) - 1e-6) {
    state.mode = 'leakOff';
    state.modeSecondsLeft = casingTuning.leakOffMinutes * 60;
    say(state.radio, t, 'toolpush', 'radio.leakOffStart', 'info', {}, 0);
  } else if (depth >= state.nextConnectionFt - 1e-6) {
    state.holeDepthFt = state.nextConnectionFt;
    const rig = RIGS[well.rig];
    state.nextConnectionFt += rig.standFt;
    state.mode = 'connection';
    state.modeSecondsLeft = rig.connectionMinutes * 60;
    say(state.radio, t, 'floorhand', 'radio.connection', 'info', {}, drill.radio.connectionCallEverySeconds);
  }
}

/**
 * The mud logger reads the offset wells: when a permeable layer that the
 * current mud won't hold comfortably is coming up, say so before the bit
 * gets there.
 */
function lookAhead(state: TourState, well: WellSpec): void {
  const c = drill.calls;
  well.layers.forEach((layer, i) => {
    if (i <= state.warnedLayer) return;
    const ahead = layer.topFt - state.holeDepthFt;
    if (ahead < 0 || ahead > c.lookaheadFt) return;
    state.warnedLayer = i;
    const pressure = toPressureLayer(layer);
    if (!pressure.permeable || layer.porePpg < state.mud.ppg - c.lookaheadMarginPpg) return;
    say(state.radio, state.seconds, 'mudLogger', 'radio.lookahead', 'warn', {
      rock: layer.rock,
      depthFt: layer.topFt,
      ppg: round1(layer.porePpg),
    }, 0);
  });
}

function updateRopAverage(state: TourState, rop: number, dt: number): void {
  if (rop <= 0) return;
  const before = state.ropAvgFtHr;
  const k = Math.min(1, dt / (drill.ropAverageMinutes * 60));
  state.ropAvgFtHr = before <= 0 ? rop : before + (rop - before) * k;
  if (before > 50 && rop > before * drill.drillingBreakRatio) {
    say(state.radio, state.seconds, 'mudLogger', 'radio.drillingBreak', 'warn', { ftHr: Math.round(rop) });
  }
}

function updateHole(state: TourState, well: WellSpec, gpm: number, rpm: number, minutes: number): void {
  const h = drill.hole;
  // Water-based mud: open shale swells about 1% an hour.
  const shaleOpen = well.layers.some(
    (l) => l.rock === 'shale' && l.baseFt > state.shoe.ft && l.topFt < state.holeDepthFt,
  );
  if (shaleOpen && state.mode !== 'done') state.hole.swellPct += (h.shaleSwellPctPerHour * minutes) / 60;
  // Circulating fast enough, with the pipe turning, lifts the cuttings bed out.
  if (gpm > 0 && rpm > 0 && annularVelocityFtMin(gpm, RIGS[getWell(state.wellId).rig]) >= h.minAnnularVelocityFtMin) {
    state.hole.cuttingsPct = Math.max(0, state.hole.cuttingsPct - (h.cleanPctPerHour * minutes) / 60);
  }
}

/**
 * How far the mud in the annulus sits above the true pore pressure of the
 * rock at the bit, ppg, whatever the rock. A hidden transition zone thins
 * it even in shale, which can't kick but does give up gas.
 */
function bitMarginPpg(state: TourState): number {
  return averagePpg(state.column.annulus) - trueLayerAt(state.truth.layers, state.holeDepthFt).porePpg;
}

function updateGas(state: TourState, streams: RngStreams, bitMargin: number, dt: number): void {
  const g = drill.gas;
  // Background creeps up while the overbalance at the bit is thin.
  const thin = 1 - clamp(bitMargin / g.creepMarginPpg, 0, 1);
  state.gas.creepUnits += (g.creepUnits * thin - state.gas.creepUnits) * Math.min(1, dt / (g.creepMinutes * 60));
  if (state.seconds >= state.gas.nextWanderAt) {
    state.gas.backgroundUnits = clamp(
      state.gas.backgroundUnits + streams.gas.normal() * g.backgroundStep,
      g.backgroundMin,
      g.backgroundMax,
    );
    state.gas.nextWanderAt = state.seconds + 60;
  }
  state.gas.arrivedUnits *= Math.exp(-dt / (g.decayMinutes * 60));
}

function tickMode(state: TourState, well: WellSpec, streams: RngStreams): void {
  const t = state.seconds;
  if (state.mode === 'flowCheck' && state.live.flowOutBblMin > drill.flowCheck.flowingBblPerMin) {
    state.flowCheck.sawFlow = true;
  }
  if (state.modeSecondsLeft <= 0) return;
  state.modeSecondsLeft -= Math.min(state.modeSecondsLeft, 1);
  if (state.modeSecondsLeft > 0) return;

  switch (state.mode) {
    case 'connection': {
      state.mode = 'drilling';
      // A thin overbalance shows up as a gas spike a bottoms-up later.
      const g = drill.gas;
      const margin = Math.min(state.live.staticMarginPpg, bitMarginPpg(state));
      if (margin < g.connectionGasMarginPpg) {
        const thin = 1 - clamp(margin / g.connectionGasMarginPpg, 0, 1);
        const units = g.connectionMin + (g.connectionMax - g.connectionMin) * thin * streams.gas.range(0.7, 1);
        state.gas.parcels.push({ units, outAtBbl: state.circulatedBbl + annulusBbl(state.holeDepthFt, RIGS[getWell(state.wellId).rig]) });
      }
      break;
    }
    case 'flowCheck':
      state.mode = 'drilling';
      say(state.radio, t, 'toolpush', state.flowCheck.sawFlow ? 'radio.flowCheckFlowing' : 'radio.flowCheckStatic', state.flowCheck.sawFlow ? 'danger' : 'info', {}, 0);
      break;
    case 'trip':
      state.mode = restingMode(state, well);
      state.bit = { type: state.bit.type, lifePct: 100, ftDrilled: 0, count: state.bit.count + 1 };
      state.money.bits += drill.bit.price[state.bit.type];
      say(state.radio, t, 'toolpush', 'radio.tripDone', 'info', {}, 0);
      break;
    case 'casing':
      setShoe(state, well, streams);
      state.mode = 'drilling';
      say(state.radio, t, 'toolpush', 'radio.casingDone', 'info', { depthFt: state.shoe.ft, newFt: casingTuning.newHoleFt }, 0);
      break;
    case 'leakOff': {
      const shoe = state.shoe;
      shoe.testedPpg = shoe.strengthPpg;
      state.mode = 'drilling';
      const maasp = Math.round(shoeMaaspPsi(shoe, stringPpgOf(state.column)));
      const params = { ppg: round1(shoe.strengthPpg), maasp };
      if (shoe.poorCement) say(state.radio, t, 'toolpush', 'radio.leakOffPoor', 'warn', { ...params, forecast: round1(shoe.forecastPpg) }, 0);
      else say(state.radio, t, 'toolpush', 'radio.leakOff', 'info', params, 0);
      break;
    }
    default:
      break;
  }
}

/** The crew's warnings, each with a cooldown so the radio doesn't nag. */
function crewCalls(state: TourState): void {
  const t = state.seconds;
  const live = state.live;
  const shown = state.pit.shownBbl;
  const a = drill.calls;
  if (shown >= a.pitGainBbl) say(state.radio, t, 'mudLogger', 'radio.pitGain', shown >= a.pitGainBbl * 2 ? 'danger' : 'warn', { bbl: round1(shown) });
  if (-shown >= a.pitLossBbl) say(state.radio, t, 'mudLogger', 'radio.pitLoss', 'warn', { bbl: round1(-shown) });
  const gas = gasUnits(state);
  if (gas >= a.gasUnits) say(state.radio, t, 'mudLogger', 'radio.gas', 'warn', { units: Math.round(gas) });
  if (state.bit.lifePct <= a.bitPct && state.mode === 'drilling') say(state.radio, t, 'derrickhand', 'radio.bitWorn', 'warn', { pct: Math.round(state.bit.lifePct) });
  if (live.bitBouncing) say(state.radio, t, 'floorhand', 'radio.bitBounce', 'warn');
  // The toolpush only knows the forecast (and the shoe test), so the warning comes from that.
  const toldFracMargin = live.windowFracPpg === null ? NO_MARGIN : live.windowFracPpg - live.ecdPpg;
  if (live.gpm > 0 && toldFracMargin < a.fracMarginPpg && toldFracMargin > 0) say(state.radio, t, 'toolpush', 'radio.nearFrac', 'warn', { ppg: round2(live.ecdPpg) });
  if (live.lossBblMin > 0) say(state.radio, t, 'mudLogger', 'radio.losses', 'danger');
  if (live.stickingRisk) say(state.radio, t, 'toolpush', 'radio.sticking', 'warn');
  if (live.gpm > 0 && live.gpm < a.lowFlowGpm && state.mode === 'drilling' && live.wobKlb > 0) say(state.radio, t, 'toolpush', 'radio.lowFlow', 'warn');
  if (state.mode === 'shutIn' && live.shutInSettled && !state.shutIn.announced && live.sidppPsi + live.casingPsi > drill.shutIn.deadWithinPsi) {
    state.shutIn.announced = true;
    say(state.radio, t, 'toolpush', 'radio.shutInRead', 'warn', { sidpp: Math.round(live.sidppPsi), sicp: Math.round(live.sicpPsi), kmw: round1(live.killMudPpg + 0.05) }, 0);
  }
  const dead = drill.shutIn.deadWithinPsi;
  if (state.mode === 'shutIn' && state.shutIn.announced && live.gpm <= 0 && live.sidppPsi <= dead && live.casingPsi <= dead && live.kickInHoleBbl < 0.5) {
    say(state.radio, t, 'toolpush', 'radio.wellDead', 'info');
  }
}

// ---------------------------------------------------------------------------
// Helpers.

function regionOf(well: WellSpec): RegionSpec {
  const region = REGIONS[well.region];
  if (!region) throw new Error(`Well ${well.id} names unknown region ${well.region}`);
  return region;
}

function openLayers(well: WellSpec): Layer[] {
  return well.layers.map(toPressureLayer);
}

/** The true layers with the shoe's own strength in the first ft below it. */
function shoeLayers(state: TourState): TrueLayer[] {
  const shoe = state.shoe;
  return withShoe(state.truth.layers, {
    ft: shoe.ft,
    strengthPpg: shoe.strengthPpg,
    lossFactor: shoe.broken ? casingTuning.brokenLossFactor : 1,
  });
}

/** The mud weight in the string (what MAASP and kill mud are worked from), ppg. */
function stringPpgOf(col: Column): number {
  return averagePpg(col.string);
}

/** The next planned casing point, ft (Infinity once they're all set). */
function nextCasingFt(state: TourState, well: WellSpec): number {
  return well.casingPoints[state.casing.next] ?? Infinity;
}

/** Where the leak-off test is run: newHoleFt below the shoe. */
function leakOffFt(state: TourState): number {
  return state.shoe.ft + casingTuning.newHoleFt;
}

/** What the rig goes back to after a shut-in or a trip: TD, a casing point, or drilling. */
function restingMode(state: TourState, well: WellSpec): Mode {
  if (state.holeDepthFt >= well.tdFt - 1e-6) return 'td';
  if (state.holeDepthFt >= nextCasingFt(state, well) - 1e-6) return 'casingPoint';
  return 'drilling';
}

/**
 * The cement has set: a new shoe at the casing point. What it really holds
 * is the true fracture pressure there, less a seeded chance of a poor
 * cement job. The open shale above is behind pipe now, so the hole starts
 * clean.
 */
function setShoe(state: TourState, well: WellSpec, streams: RngStreams): void {
  const c = casingTuning;
  const ft = nextCasingFt(state, well);
  const poor = streams.rock.next() < c.poorCementChance;
  const [minPpg, maxPpg] = c.poorCementPpg as [number, number];
  const weaker = poor ? streams.rock.range(minPpg, maxPpg) : 0;
  state.shoe = {
    ft,
    strengthPpg: trueLayerAt(state.truth.layers, ft).fracPpg - weaker,
    testedPpg: null,
    forecastPpg: layerAt(well, ft).fracPpg,
    poorCement: poor,
    broken: false,
  };
  state.casing = { next: state.casing.next + 1, paid: false };
  state.hole = { cuttingsPct: 0, swellPct: 0 };
}

/** Mud forced into the rock under the shoe: it breaks down, holds less from now on, and the crew knows it. */
function breakShoe(state: TourState, stringPpg: number): void {
  const shoe = state.shoe;
  shoe.broken = true;
  shoe.strengthPpg -= casingTuning.brokenDropPpg;
  shoe.testedPpg = shoe.strengthPpg;
  say(state.radio, state.seconds, 'toolpush', 'radio.shoeBroken', 'danger', {
    ppg: round1(shoe.strengthPpg),
    maasp: Math.round(shoeMaaspPsi(shoe, stringPpg)),
  }, 0);
}

/**
 * The forecast mud window for the open hole: what the player was told. The
 * pore side is the highest forecast pore pressure of the open sands; the
 * fracture side is the weakest forecast fracture pressure below the shoe,
 * with the shoe's own leak-off result standing in for the rock at the shoe
 * once it has been tested.
 */
function forecastWindow(well: WellSpec, shoe: Shoe, depthFt: number): { windowPorePpg: number | null; windowFracPpg: number | null } {
  let pore: number | null = null;
  let frac = shoe.testedPpg ?? shoe.forecastPpg;
  for (const layer of well.layers) {
    if (layer.baseFt <= shoe.ft || layer.topFt >= depthFt) continue;
    const p = toPressureLayer(layer);
    if (p.permeable) pore = Math.max(pore ?? 0, layer.porePpg);
    if (layer.topFt > shoe.ft) frac = Math.min(frac, layer.fracPpg);
  }
  return { windowPorePpg: pore, windowFracPpg: frac };
}
function geometry(rig: RigSpec, depthFt: number): Geometry {
  return {
    depthFt,
    stringBblPerFt: pipeCapacityBblPerFt(rig.pipeIdIn),
    annulusBblPerFt: annulusCapacityBblPerFt(rig.holeIn, rig.pipeOdIn),
  };
}

function layerIndexAt(well: WellSpec, depthFt: number): number {
  const i = well.layers.findIndex((l) => depthFt < l.baseFt);
  return i === -1 ? well.layers.length - 1 : i;
}

function deepestPermeable(well: WellSpec): Layer | undefined {
  const layers = openLayers(well).filter((l) => l.permeable);
  return layers.reduce<Layer | undefined>((best, l) => (!best || l.porePpg > best.porePpg ? l : best), undefined);
}

function emptyLive(well: WellSpec, shoe: Shoe): Live {
  return {
    wobKlb: 0,
    rpm: 0,
    gpm: 0,
    ropFtHr: 0,
    ecdPpg: well.startMudPpg,
    wellborePpg: well.startMudPpg,
    sppPsi: 0,
    bhpPsi: 0,
    influxBblMin: 0,
    lossBblMin: 0,
    flowOutBblMin: 0,
    returnsPct: 0,
    kickInHoleBbl: 0,
    gasInHoleBbl: 0,
    fluidLevelFt: 0,
    annulusPpg: well.startMudPpg,
    fracMarginPpg: NO_MARGIN,
    poreMarginPpg: NO_MARGIN,
    staticMarginPpg: NO_MARGIN,
    temperatureF: temperatureF(well.startDepthFt, regionOf(well).tempGradientPer100Ft),
    dragPct: drill.hole.baseDragPct,
    rock: layerAt(well, well.startDepthFt).rock,
    bitBouncing: false,
    stickingRisk: false,
    sidppPsi: 0,
    sicpPsi: 0,
    shutInSettled: false,
    killMudPpg: well.startMudPpg,
    casingPsi: 0,
    maaspPsi: shoeMaaspPsi(shoe, well.startMudPpg),
    shoeFt: shoe.ft,
    ...forecastWindow(well, shoe, well.startDepthFt),
  };
}

/**
 * MAASP at the casing shoe (plan v2): from the leak-off test's result, or
 * the forecast fracture pressure at the shoe until the test has been run.
 */
function shoeMaaspPsi(shoe: Shoe, mudPpg: number): number {
  return maaspPsi(shoe.testedPpg ?? shoe.forecastPpg, mudPpg, shoe.ft);
}

function margin(x: number): number {
  return Number.isFinite(x) ? x : NO_MARGIN;
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
