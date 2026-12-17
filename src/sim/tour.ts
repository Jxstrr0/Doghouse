// One tour on one well: the sim the cab screen drives.
//
// The whole tour lives in one plain object (TourState) that can be saved as
// JSON and loaded again: no classes, no functions, the random streams kept as
// numbers. `step` moves it forward by some game seconds using the driller's
// fader settings; `act` presses a button. Screens read `state.live` and never
// change the state themselves.
//
// Milestone 1 scope: drilling, connections, bit wear, the mud window, kicks
// and losses from the pressure model, gas, a simple shut-in, flow checks, bit
// trips and TD. The full kill (fluid column, kill sheet, choke schedule) is
// milestone 2.
//
// Pure: no DOM, no clock, no Math.random.

import drill from '../data/tuning/drilling.json';
import wellTuning from '../data/tuning/well.json';
import {
  REGIONS,
  RIGS,
  WELLS,
  layerAt,
  toPressureLayer,
  type BitType,
  type RegionSpec,
  type RockType,
  type WellSpec,
} from './data';
import {
  annularVelocityFtMin,
  annulusBbl,
  bitWearPct,
  clamp,
  isBitBouncing,
  ropFtPerHr,
  sppPsi,
  temperatureF,
} from './drilling';
import { createRadio, say, type RadioLog } from './radio';
import { createStreams, loadStreams, saveStreams, type RngStreams, type RngStreamsState } from './rng';
import {
  annulusCapacityBblPerFt,
  differentialStickingRisk,
  ecdPpg,
  killMudPpg,
  maaspPsi,
  readOpenHole,
  type Layer,
} from './well';

/**
 * A margin reading when there's nothing to measure against (no open
 * permeable rock, say). A plain big number rather than Infinity, because
 * Infinity doesn't survive a JSON save.
 */
export const NO_MARGIN = 99;

/** Bump when the shape of TourState changes, and add a migration. */
export const TOUR_STATE_VERSION = 2; // 2: live casing pressure and MAASP (plan v2 lamps)

/** What the rig is doing. */
export type Mode =
  | 'drilling' // faders in charge (on or off bottom)
  | 'connection' // adding a stand: pumps and rotary off
  | 'flowCheck' // pumps off, watching the well for flow
  | 'shutIn' // BOP closed
  | 'trip' // pulling out for a new bit and running back in
  | 'td' // at total depth, waiting to run casing
  | 'done'; // casing run, well handed over

/** The driller's fader settings, in real units. */
export interface Inputs {
  wobKlb: number;
  rpm: number;
  gpm: number;
  mudTargetPpg: number;
  /** Choke opening, 0 (closed) to 1 (open). Only matters when shut in. */
  chokeOpen: number;
}

/** A button on the action bar. */
export type Action = 'flowCheck' | 'shutIn' | 'openUp' | 'bitTrip' | 'runCasing';

/** A pocket of kick fluid in the annulus, on its way up. */
interface KickParcel {
  bbl: number;
  /** Circulated volume (bbl) at which it reaches the surface. */
  outAtBbl: number;
}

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
  sppPsi: number;
  influxBblMin: number;
  lossBblMin: number;
  /** Returns compared with pump rate, percent (100 = even). */
  returnsPct: number;
  /** Gap between the hole pressure and the weakest fracture pressure, ppg. */
  fracMarginPpg: number;
  /** Gap between the hole pressure and the highest open pore pressure, ppg. */
  poreMarginPpg: number;
  /** Mud weight minus the highest open pore pressure, ppg (the pumps-off margin). */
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
  /** The most casing pressure the shoe can take with this mud, psi. */
  maaspPsi: number;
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
  mud: { ppg: number; targetPpg: number };
  hole: { cuttingsPct: number; swellPct: number };

  /** Everything the pit has gained or lost, bbl. */
  pit: { influxBbl: number; lossBbl: number; flaredBbl: number; shownBbl: number; nextReadAt: number };
  kicks: KickParcel[];
  gas: { backgroundUnits: number; arrivedUnits: number; parcels: GasParcel[]; nextWanderAt: number };
  /** Total mud pumped round the hole this tour, bbl. Moves kicks and gas up. */
  circulatedBbl: number;

  shutIn: { backPsi: number; announced: boolean };
  flowCheck: { sawFlow: boolean };
  /** Seconds the pipe has sat without turning. */
  stillSeconds: number;
  /** Rolling average drilling rate (ft/hr) for spotting a drilling break. */
  ropAvgFtHr: number;

  money: { rig: number; bits: number; mud: number };
  stats: { maxGainBbl: number; shutIns: number; tdAtSeconds: number | null };

  radio: RadioLog;
  live: Live;
}

/** Starts a tour on a well. The seed makes every random choice repeatable. */
export function createTour(wellId: string, seed: string): TourState {
  const well = getWell(wellId);
  const streams = createStreams(`${wellId}:${seed}`);
  const g = drill.gas;
  const rig = RIGS[well.rig];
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
    pit: { influxBbl: 0, lossBbl: 0, flaredBbl: 0, shownBbl: 0, nextReadAt: drill.pit.readEverySeconds },
    kicks: [],
    gas: {
      backgroundUnits: streams.gas.range(g.backgroundMin, g.backgroundMax),
      arrivedUnits: 0,
      parcels: [],
      nextWanderAt: 60,
    },
    circulatedBbl: 0,
    shutIn: { backPsi: 0, announced: false },
    flowCheck: { sawFlow: false },
    stillSeconds: 0,
    ropAvgFtHr: 0,
    money: { rig: 0, bits: drill.bit.price[well.bit], mud: 0 },
    stats: { maxGainBbl: 0, shutIns: 0, tdAtSeconds: null },
    radio: createRadio(),
    live: emptyLive(well),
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
  return state;
}

/** Moves the tour forward by `dtSeconds` of game time (1 or less per call). */
export function step(state: TourState, inputs: Inputs, dtSeconds: number): void {
  if (dtSeconds <= 0 || state.mode === 'done') return;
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
  if (state.mode === 'shutIn') {
    // Off bottom, not turning; the pumps may still circulate through the choke.
    wob = 0;
    rpm = 0;
  } else if (state.mode !== 'drilling') {
    wob = 0;
    rpm = 0;
    gpm = 0;
  }

  // 2. Mud: the mud hand mixes toward the target while it's circulating.
  if (gpm > 0) mixMud(state, target, rig.pumps, minutes);

  // 3. Pressure in the hole.
  const depth = state.holeDepthFt;
  const layers = openLayers(well);
  const ecd = ecdPpg(state.mud.ppg, gpm, depth, depth);
  const shutInfo = updateShutIn(state, inputs, layers, well, ecd, dt);
  const wellbore = ecd + shutInfo.backPpg;
  const hole = readOpenHole(layers, well.shoeFt, depth, wellbore);

  // 4. Kicks and losses move mud in and out of the hole.
  const influxBbl = hole.influxBblPerMin * minutes;
  if (influxBbl > 0) {
    state.pit.influxBbl += influxBbl;
    addKick(state, influxBbl, depth);
  }
  const lossBbl = hole.lossBblPerMin * minutes;
  if (lossBbl > 0) {
    state.pit.lossBbl += lossBbl;
    state.money.mud += lossBbl * drill.mud.dollarsPerBbl;
  }

  // 5. Circulation carries kick fluid and gas up the annulus.
  circulate(state, gpm, minutes);

  // 6. Drilling.
  const rock = layerAt(well, depth).rock;
  let rop = 0;
  if (state.mode === 'drilling' && gpm >= drill.rop.minGpmToDrill) {
    const layer = layerAt(well, depth);
    const overPsi = (wellbore - layer.porePpg) * wellTuning.psiPerFtPerPpg * depth;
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

  // 7. Hole condition: shale swells in water-based mud; good flow cleans.
  updateHole(state, well, gpm, rpm, minutes);
  state.stillSeconds = rpm > 0 ? 0 : state.stillSeconds + dt;

  // 8. Gas at the shakers.
  updateGas(state, streams, dt);

  // 9. The pit gauge reads every 30 s (no electronic sensors yet).
  const trueGain = pitGain(state);
  state.stats.maxGainBbl = Math.max(state.stats.maxGainBbl, trueGain);
  if (state.seconds >= state.pit.nextReadAt) {
    state.pit.shownBbl = trueGain;
    state.pit.nextReadAt = state.seconds + drill.pit.readEverySeconds;
  }

  // 10. Money: the rig's day rate runs every second.
  state.money.rig += (rig.dayRate / 86400) * dt;

  // 11. Readings for the screens.
  const flowInBblMin = gpm / 42;
  const kickInHole = state.kicks.reduce((s, k) => s + k.bbl, 0);
  const openPermeable = layers.filter((l) => l.permeable && l.topFt < depth && l.baseFt > well.shoeFt);
  const maxPore = openPermeable.reduce((m, l) => Math.max(m, l.porePpg), 0);
  state.live = {
    wobKlb: wob,
    rpm,
    gpm,
    ropFtHr: rop,
    ecdPpg: ecd,
    wellborePpg: wellbore,
    sppPsi: sppPsi({ mudPpg: state.mud.ppg, gpm, mdFt: depth, kickBblInHole: kickInHole }) + shutInfo.backPsi,
    influxBblMin: hole.influxBblPerMin,
    lossBblMin: hole.lossBblPerMin,
    returnsPct:
      flowInBblMin > 0
        ? (100 * (flowInBblMin + hole.influxBblPerMin - hole.lossBblPerMin)) / flowInBblMin
        : 0,
    fracMarginPpg: margin(hole.fracMarginPpg),
    poreMarginPpg: openPermeable.length ? wellbore - maxPore : NO_MARGIN,
    staticMarginPpg: openPermeable.length ? state.mud.ppg - maxPore : NO_MARGIN,
    temperatureF: temperatureF(depth, regionOf(well).tempGradientPer100Ft),
    dragPct: dragPct(state),
    rock,
    bitBouncing: rop > 0 && isBitBouncing({ rock, bit: state.bit.type, wobKlb: wob, rpm }),
    stickingRisk: differentialStickingRisk(hole, state.stillSeconds / 60),
    sidppPsi: shutInfo.sidpp,
    sicpPsi: shutInfo.sicp,
    shutInSettled: shutInfo.settled,
    killMudPpg: shutInfo.settled ? killMudPpg(state.mud.ppg, shutInfo.sidpp, depth) : state.mud.ppg,
    casingPsi: Math.max(0, shutInfo.sicp),
    maaspPsi: shoeMaaspPsi(well, state.mud.ppg),
  };

  // 12. Timed modes run out.
  tickMode(state, well, streams);

  // 13. The crew speaks up when something changes.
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
      if (state.mode === 'shutIn' || state.mode === 'done') return false;
      state.mode = 'shutIn';
      state.modeSecondsLeft = 0;
      state.shutIn = { backPsi: 0, announced: false };
      state.stats.shutIns += 1;
      say(state.radio, t, 'floorhand', 'radio.shutIn', 'warn', {}, 0);
      return true;

    case 'openUp': {
      if (state.mode !== 'shutIn') return false;
      const stillLive = state.live.sidppPsi > drill.shutIn.settledWithinPsi;
      state.mode = state.holeDepthFt >= well.tdFt ? 'td' : 'drilling';
      state.shutIn = { backPsi: 0, announced: false };
      say(state.radio, t, 'toolpush', stillLive ? 'radio.openUpLive' : 'radio.openUpDead', stillLive ? 'danger' : 'info', {}, 0);
      return true;
    }

    case 'bitTrip':
      if (state.mode !== 'drilling' && state.mode !== 'td') return false;
      state.mode = 'trip';
      state.modeSecondsLeft = (state.holeDepthFt / 1000) * drill.bit.tripHoursPer1000Ft * 3600;
      say(state.radio, t, 'toolpush', 'radio.tripStart', 'info', { hours: round1(state.modeSecondsLeft / 3600) }, 0);
      return true;

    case 'runCasing':
      if (state.mode !== 'td') return false;
      state.mode = 'done';
      say(state.radio, t, 'toolpush', 'radio.handover', 'info', {}, 0);
      return true;
  }
}

/** What the tour has cost so far, dollars. */
export function spent(state: TourState): number {
  return state.money.rig + state.money.bits + state.money.mud;
}

/** The well's budget minus what's spent, dollars. */
export function budgetLeft(state: TourState): number {
  return getWell(state.wellId).budget - spent(state);
}

/** Pit gain (+) or loss (-) right now, bbl, before the gauge's delay. */
export function pitGain(state: TourState): number {
  return state.pit.influxBbl - state.pit.lossBbl - state.pit.flaredBbl;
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

function mixMud(state: TourState, target: number, pumps: number, minutes: number): void {
  const rate = (drill.mud.mixPpgPer10Min * pumps * minutes) / 10;
  const before = state.mud.ppg;
  const gap = target - before;
  state.mud.ppg = before + clamp(gap, -rate, rate);
  const added = state.mud.ppg - before;
  if (added > 0) state.money.mud += added * drill.mud.activeSystemBbl * drill.mud.weightUpDollarsPerPpgBbl;
}

/**
 * Shut-in: with the BOP closed the well pressures up until the hole pressure
 * matches the kick zone's pore pressure. The back-pressure builds over about
 * two minutes; opening the choke bleeds it off and lets the kick flow again.
 */
function updateShutIn(
  state: TourState,
  inputs: Inputs,
  layers: Layer[],
  well: WellSpec,
  ecd: number,
  dt: number,
): { backPsi: number; backPpg: number; sidpp: number; sicp: number; settled: boolean } {
  const none = { backPsi: 0, backPpg: 0, sidpp: 0, sicp: 0, settled: false };
  if (state.mode !== 'shutIn') return none;
  const depth = state.holeDepthFt;
  const open = readOpenHole(layers, well.shoeFt, depth, ecd);
  // The back-pressure that would stop every flowing layer.
  const needed = open.layers.reduce((m, r) => (r.layer.permeable ? Math.max(m, r.underbalancePsi) : m), 0);
  const choke = clamp(inputs.chokeOpen, 0, 1);
  const target = needed * Math.pow(1 - choke, drill.shutIn.chokeCurve);
  // Builds like a spring: about 95% of the way in settleMinutes.
  const tau = (drill.shutIn.settleMinutes * 60) / 3;
  state.shutIn.backPsi += (target - state.shutIn.backPsi) * Math.min(1, dt / tau);
  const backPsi = Math.max(0, state.shutIn.backPsi);
  const settled = Math.abs(target - backPsi) <= drill.shutIn.settledWithinPsi;

  // Casing pressure is higher than drillpipe pressure because the kick fluid
  // in the annulus is lighter than mud (gas weighs about 0.1 psi/ft).
  const kickBbl = state.kicks.reduce((s, k) => s + k.bbl, 0);
  const kickHeightFt = Math.min(depth, kickBbl / annulusCapacityBblPerFt(RIGS[well.rig].holeIn, RIGS[well.rig].pipeOdIn));
  const sicp = backPsi + kickHeightFt * (wellTuning.psiPerFtPerPpg * state.mud.ppg - drill.gasGradientPsiPerFt);
  return { backPsi, backPpg: backPsi / (wellTuning.psiPerFtPerPpg * depth), sidpp: backPsi, sicp, settled };
}

function addKick(state: TourState, bbl: number, depthFt: number): void {
  const outAt = state.circulatedBbl + annulusBbl(depthFt, RIGS[getWell(state.wellId).rig]);
  const last = state.kicks[state.kicks.length - 1];
  // Merge with the parcel that came in this same minute of circulation.
  if (last && Math.abs(last.outAtBbl - outAt) < 0.5) last.bbl += bbl;
  else state.kicks.push({ bbl, outAtBbl: outAt });
}

function circulate(state: TourState, gpm: number, minutes: number): void {
  if (gpm <= 0) return;
  state.circulatedBbl += (gpm / 42) * minutes;
  const g = drill.gas;
  while (state.kicks.length && (state.kicks[0]?.outAtBbl ?? Infinity) <= state.circulatedBbl) {
    const kick = state.kicks.shift() as KickParcel;
    state.gas.arrivedUnits += kick.bbl * g.unitsPerKickBbl;
    // Through the choke and the mud-gas separator, the kick fluid leaves the
    // system; through the open flowline it stays in the pits.
    if (state.mode === 'shutIn') state.pit.flaredBbl += kick.bbl;
  }
  while (state.gas.parcels.length && (state.gas.parcels[0]?.outAtBbl ?? Infinity) <= state.circulatedBbl) {
    const parcel = state.gas.parcels.shift() as GasParcel;
    state.gas.arrivedUnits += parcel.units;
  }
}

function drillAhead(
  state: TourState,
  well: WellSpec,
  rop: number,
  c: { wob: number; rpm: number; gpm: number },
  dt: number,
): void {
  const stop = Math.min(state.nextConnectionFt, well.tdFt);
  const ft = Math.min((rop * dt) / 3600, stop - state.holeDepthFt);
  if (ft <= 0) return;
  const rock = layerAt(well, state.holeDepthFt).rock;
  state.holeDepthFt += ft;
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

  // At TD or the next connection.
  if (state.holeDepthFt >= well.tdFt - 1e-6) {
    state.holeDepthFt = well.tdFt;
    state.mode = 'td';
    state.stats.tdAtSeconds = state.seconds;
    say(state.radio, state.seconds, 'toolpush', 'radio.td', 'info', { depthFt: well.tdFt }, 0);
  } else if (state.holeDepthFt >= state.nextConnectionFt - 1e-6) {
    state.holeDepthFt = state.nextConnectionFt;
    const rig = RIGS[well.rig];
    state.nextConnectionFt += rig.standFt;
    state.mode = 'connection';
    state.modeSecondsLeft = rig.connectionMinutes * 60;
    say(state.radio, state.seconds, 'floorhand', 'radio.connection', 'info', {}, drill.radio.connectionCallEverySeconds);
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
    (l) => l.rock === 'shale' && l.baseFt > well.shoeFt && l.topFt < state.holeDepthFt,
  );
  if (shaleOpen && state.mode !== 'done') state.hole.swellPct += (h.shaleSwellPctPerHour * minutes) / 60;
  // Circulating fast enough, with the pipe turning, lifts the cuttings bed out.
  if (gpm > 0 && rpm > 0 && annularVelocityFtMin(gpm, RIGS[getWell(state.wellId).rig]) >= h.minAnnularVelocityFtMin) {
    state.hole.cuttingsPct = Math.max(0, state.hole.cuttingsPct - (h.cleanPctPerHour * minutes) / 60);
  }
}

function updateGas(state: TourState, streams: RngStreams, dt: number): void {
  const g = drill.gas;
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
  if (state.mode === 'flowCheck' && state.live.influxBblMin > drill.flowCheck.flowingBblPerMin) {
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
      const margin = state.live.staticMarginPpg;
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
      state.mode = state.holeDepthFt >= well.tdFt ? 'td' : 'drilling';
      state.bit = { type: state.bit.type, lifePct: 100, ftDrilled: 0, count: state.bit.count + 1 };
      state.money.bits += drill.bit.price[state.bit.type];
      say(state.radio, t, 'toolpush', 'radio.tripDone', 'info', {}, 0);
      break;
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
  const gas = state.gas.backgroundUnits + state.gas.arrivedUnits;
  if (gas >= a.gasUnits) say(state.radio, t, 'mudLogger', 'radio.gas', 'warn', { units: Math.round(gas) });
  if (state.bit.lifePct <= a.bitPct && state.mode === 'drilling') say(state.radio, t, 'derrickhand', 'radio.bitWorn', 'warn', { pct: Math.round(state.bit.lifePct) });
  if (live.bitBouncing) say(state.radio, t, 'floorhand', 'radio.bitBounce', 'warn');
  if (live.gpm > 0 && live.fracMarginPpg < a.fracMarginPpg && live.fracMarginPpg > 0) say(state.radio, t, 'toolpush', 'radio.nearFrac', 'warn', { ppg: round2(live.ecdPpg) });
  if (live.lossBblMin > 0) say(state.radio, t, 'mudLogger', 'radio.losses', 'danger');
  if (live.stickingRisk) say(state.radio, t, 'toolpush', 'radio.sticking', 'warn');
  if (live.gpm > 0 && live.gpm < a.lowFlowGpm && state.mode === 'drilling' && live.wobKlb > 0) say(state.radio, t, 'toolpush', 'radio.lowFlow', 'warn');
  if (state.mode === 'shutIn' && live.shutInSettled && !state.shutIn.announced && state.shutIn.backPsi > 0) {
    state.shutIn.announced = true;
    say(state.radio, t, 'toolpush', 'radio.shutInRead', 'warn', { sidpp: Math.round(live.sidppPsi), sicp: Math.round(live.sicpPsi), kmw: round1(live.killMudPpg + 0.05) }, 0);
  }
  if (state.mode === 'shutIn' && state.shutIn.announced && live.sidppPsi <= drill.shutIn.settledWithinPsi && state.kicks.length === 0) {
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

function layerIndexAt(well: WellSpec, depthFt: number): number {
  const i = well.layers.findIndex((l) => depthFt < l.baseFt);
  return i === -1 ? well.layers.length - 1 : i;
}

function deepestPermeable(well: WellSpec): Layer | undefined {
  const layers = openLayers(well).filter((l) => l.permeable);
  return layers.reduce<Layer | undefined>((best, l) => (!best || l.porePpg > best.porePpg ? l : best), undefined);
}

function emptyLive(well: WellSpec): Live {
  return {
    wobKlb: 0,
    rpm: 0,
    gpm: 0,
    ropFtHr: 0,
    ecdPpg: well.startMudPpg,
    wellborePpg: well.startMudPpg,
    sppPsi: 0,
    influxBblMin: 0,
    lossBblMin: 0,
    returnsPct: 0,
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
    maaspPsi: shoeMaaspPsi(well, well.startMudPpg),
  };
}

/**
 * MAASP at the casing shoe. Until leak-off tests arrive (milestone 2) the
 * leak-off result is the fracture pressure of the rock just below the shoe.
 */
function shoeMaaspPsi(well: WellSpec, mudPpg: number): number {
  return maaspPsi(layerAt(well, well.shoeFt + 1).fracPpg, mudPpg, well.shoeFt);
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
