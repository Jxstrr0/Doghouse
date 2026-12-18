// Sour gas (H2S) on Coldspring Foothills (docs/rules/COLDSPRING.md, section
// 3): what the shakers' H2S sensor reads, the crew going on breathing air,
// the 50 ppm stop, scavenger in the mud and H2S exposures. tour.ts calls
// updateH2s() from step() once the gas at the shakers is known; the numbers
// are in src/data/tuning/h2s.json, the lamp's in alarms.json.
//
// The H2S at the shakers:
//   raw   = background gas units × the drilled gas's ppm per unit (the
//           sourest open layer's, ramping up over its first rampFt)
//         + gas arriving from a kick × the sourest open layer's ppm per unit
//           (× throughChokeShare while the well is shut in: the gas goes to
//           the flare through the choke and the gas buster)
//   shown = raw × (1 − scavengerEfficiency) while the mud holds scavenger,
//           raw otherwise
// and the scavenger is used up at the raw rate while the pumps run:
//   scavenger −= raw × hours
//
// Pure: no DOM, no clock, no Math.random. The exposure is decided by the
// reading, not a roll; treating the mud rolls on the incident stream like
// any other crew task.

import tuning from '../data/tuning/h2s.json';
import alarms from '../data/tuning/alarms.json';
import type { WellSpec } from './data';
import { applyIncident, crewHour, rollTask } from './crew';
import type { Incident } from './incidents';
import { say } from './radio';
import type { Rng } from './rng';
import type { TourState } from './tour';

/** The crew's breathing air. */
export type Masks = 'off' | 'donning' | 'on';

export interface H2sState {
  /** H2S at the shakers before scavenger, ppm. */
  rawPpm: number;
  /** What the shakers' H2S sensor reads, ppm. */
  ppm: number;
  /** Scavenger left in the mud, ppm-hours of raw H2S it can still catch. */
  scavenger: number;
  /** Treating the mud with scavenger: game seconds left, 0 when not. */
  treatLeft: number;
  masks: Masks;
  /** When the crew will be on air (while donning), game seconds. */
  maskAt: number;
  /** Since when the reading has been under the amber line while on air, or null. */
  clearSince: number | null;
  /** Drilling is stopped at stopPpm until the mud holds scavenger. */
  stopped: boolean;
  /** The highest reading this tour, ppm (for the report). */
  peakPpm: number;
}

export function newH2s(): H2sState {
  return { rawPpm: 0, ppm: 0, scavenger: 0, treatLeft: 0, masks: 'off', maskAt: 0, clearSince: null, stopped: false, peakPpm: 0 };
}

/**
 * The sourest layer the bit has opened below the last casing shoe, as ppm
 * of H2S per gas unit (0 when none is sour). Casing over a sour zone shuts
 * it off.
 */
export function openSourness(well: WellSpec, shoeFt: number, depthFt: number): number {
  let ppmPerUnit = 0;
  for (const l of well.layers) {
    if (l.sour && l.topFt < depthFt && l.baseFt > shoeFt) ppmPerUnit = Math.max(ppmPerUnit, l.sour);
  }
  return ppmPerUnit;
}

/**
 * How sour the drilled gas at the shakers is, ppm per gas unit. The
 * background gas comes from all the open hole, so a sour layer only turns it
 * sour as the bit opens more of it: full strength once rampFt of the layer
 * is open below the shoe, in proportion before that. Gas from a kick comes
 * straight out of the layer, so it takes openSourness() at once.
 */
export function drilledSourness(well: WellSpec, shoeFt: number, depthFt: number): number {
  let ppmPerUnit = 0;
  for (const l of well.layers) {
    if (!l.sour) continue;
    const openFt = Math.min(depthFt, l.baseFt) - Math.max(shoeFt, l.topFt);
    if (openFt > 0) ppmPerUnit = Math.max(ppmPerUnit, l.sour * Math.min(1, openFt / tuning.rampFt));
  }
  return ppmPerUnit;
}

/** The top of the shallowest sour layer, ft, or null on a sweet well (the toolpush's briefing names it). */
export function firstSourFt(well: WellSpec): number | null {
  const layer = well.layers.find((l) => (l.sour ?? 0) > 0);
  return layer ? layer.topFt : null;
}

/** True when any layer of the well is sour (the H2S gauge and lamp have something to watch). */
export function sourWell(well: WellSpec): boolean {
  return well.layers.some((l) => (l.sour ?? 0) > 0);
}

/** True while the crew is on breathing air (slower connections, more risk). */
export function onAir(state: TourState): boolean {
  return state.h2s.masks === 'on';
}

/** True while drilling is stopped for H2S: the bit stays off bottom. */
export function h2sStopped(state: TourState): boolean {
  return state.h2s.stopped;
}

/** True when the crew should treat the mud: the lamp is lit and there's no scavenger in it or on the way. */
export function treatDue(state: TourState): boolean {
  const h = state.h2s;
  return h.ppm >= alarms.h2s.warnPpm && h.scavenger <= 0 && h.treatLeft === 0 && state.mode !== 'done' && state.mode !== 'lost';
}

/**
 * The Treat mud button: mixes scavenger into the pits, paid for every bbl in
 * the pits and the hole. A crew task, so it rolls for an incident.
 */
export function startTreating(state: TourState, well: WellSpec, holeBbl: number, rng: Rng): boolean {
  const h = state.h2s;
  if (h.treatLeft > 0 || state.mode === 'done' || state.mode === 'lost') return false;
  h.treatLeft = tuning.treatMinutes * 60;
  state.money.mud += (tuning.pitsBbl + holeBbl) * tuning.scavengerDollarsPerBbl;
  say(state.radio, state.seconds, 'derrickhand', 'radio.h2sTreat', 'info', { minutes: tuning.treatMinutes }, 0);
  rollTask(state, well, 'mixMud', rng);
  return true;
}

/** The H2S each step: the reading, the scavenger, the crew's air, the stop and any exposure. */
export function updateH2s(state: TourState, well: WellSpec, p: { gpm: number; dt: number }): void {
  const h = state.h2s;
  const t = state.seconds;
  const a = alarms.h2s;

  // Mixing finishes: the mud holds a full load of scavenger.
  if (h.treatLeft > 0) {
    h.treatLeft = Math.max(0, h.treatLeft - p.dt);
    if (h.treatLeft === 0) {
      h.scavenger = tuning.scavengerPpmHours;
      say(state.radio, t, 'derrickhand', 'radio.h2sTreated', 'info', {}, 0);
    }
  }

  // The reading.
  const share = state.mode === 'shutIn' ? tuning.throughChokeShare : 1;
  const g = state.gas;
  // The background gas only reaches the shakers in the returns: with the
  // pumps off (running casing, waiting on weight) there are none.
  const returns = p.gpm > 0 ? 1 : 0;
  const drilled = returns * (g.backgroundUnits + g.creepUnits) * drilledSourness(well, state.shoe.ft, state.holeDepthFt);
  const kicked = g.arrivedUnits * openSourness(well, state.shoe.ft, state.holeDepthFt);
  h.rawPpm = (drilled + kicked) * share;
  const caught = h.scavenger > 0 ? tuning.scavengerEfficiency : 0;
  h.ppm = h.rawPpm * (1 - caught);
  if (p.gpm > 0 && h.scavenger > 0) h.scavenger = Math.max(0, h.scavenger - (h.rawPpm * p.dt) / 3600);
  h.peakPpm = Math.max(h.peakPpm, h.ppm);
  if (h.ppm >= a.warnPpm) say(state.radio, t, 'mudLogger', 'radio.h2sWarn', 'warn', { ppm: Math.round(h.ppm) });

  // Breathing air: called at the red line, on a couple of minutes later,
  // off once the reading has stayed under the amber line a while.
  if (h.masks === 'off' && h.ppm >= a.dangerPpm) {
    h.masks = 'donning';
    h.maskAt = t + tuning.maskUpMinutes * 60;
    h.clearSince = null;
    say(state.radio, t, 'toolpush', 'radio.h2sMasks', 'danger', { ppm: Math.round(h.ppm) }, 0);
  }
  if (h.masks === 'donning' && t >= h.maskAt) {
    h.masks = 'on';
    say(state.radio, t, 'floorhand', 'radio.h2sOnAir', 'info', {}, 0);
  }
  if (h.masks === 'on') {
    if (h.ppm >= a.warnPpm) h.clearSince = null;
    else if (h.clearSince === null) h.clearSince = t;
    else if (t - h.clearSince >= tuning.maskClearMinutes * 60) {
      h.masks = 'off';
      h.clearSince = null;
      say(state.radio, t, 'toolpush', 'radio.h2sClear', 'info', {}, 0);
    }
  }

  // An exposure: the reading passed the exposure line before the crew was on air.
  if (h.masks !== 'on' && h.ppm >= tuning.exposurePpm) {
    const incident: Incident = {
      kind: 'recordable',
      task: 'sourGas',
      cause: 'noBreathingAir',
      what: 'gasExposure',
      atSeconds: Math.round(t),
      tourHour: Math.round(crewHour(well, t) * 10) / 10,
      depthFt: Math.round(state.holeDepthFt),
    };
    applyIncident(state, well, incident);
    // Everyone else is on air now.
    h.masks = 'on';
    h.clearSince = null;
  }

  // The stop: no hole made over stopPpm until the mud holds scavenger.
  if (!h.stopped && h.ppm >= tuning.stopPpm && h.scavenger <= 0) {
    h.stopped = true;
    say(state.radio, t, 'toolpush', 'radio.h2sStop', 'danger', {}, 0);
  } else if (h.stopped && h.scavenger > 0 && h.ppm < tuning.stopPpm) {
    h.stopped = false;
    say(state.radio, t, 'toolpush', 'radio.h2sGo', 'info', {}, 0);
  }
}
