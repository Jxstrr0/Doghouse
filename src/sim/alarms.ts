// The annunciator: which lamps are lit, and how brightly.
// Lamps stay dark until something is wrong. Amber is a warning, red is danger
// (and the screen flashes red lamps, so colour is never the only signal).
// Pure: reads the tour state, changes nothing.

import t from '../data/tuning/alarms.json';
import { dragPct, holePct, type TourState } from './tour';

export const LAMPS = ['kick', 'gas', 'h2s', 'loss', 'bit', 'hole', 'drag', 'csg'] as const;
export type LampId = (typeof LAMPS)[number];
export type LampLevel = 'off' | 'warn' | 'danger';

/** Level for a reading that is bad when high. */
function high(value: number, warn: number, danger: number): LampLevel {
  if (value >= danger) return 'danger';
  if (value >= warn) return 'warn';
  return 'off';
}

/** Level for a reading that is bad when low. */
function low(value: number, warn: number, danger: number): LampLevel {
  if (value <= danger) return 'danger';
  if (value <= warn) return 'warn';
  return 'off';
}

export function lamps(state: TourState): Record<LampId, LampLevel> {
  const live = state.live;
  const shown = state.pit.shownBbl;
  const gas = state.gas.backgroundUnits + state.gas.arrivedUnits;
  // A flow check that finds flow lights KICK at once, whatever the pit says.
  const flowing = state.mode === 'flowCheck' && state.flowCheck.sawFlow;
  const kick = flowing ? 'danger' : high(shown, t.kick.warnGainBbl, t.kick.dangerGainBbl);
  // CSG: the hole pressure against the weakest point, usually under the shoe.
  // Only matters while pumping or shut in; pumps-off mud weight is checked too.
  const csg = live.lossBblMin > 0 ? 'danger' : low(live.fracMarginPpg, t.csg.warnMarginPpg, t.csg.dangerMarginPpg);
  return {
    kick,
    gas: high(gas, t.gas.warnUnits, t.gas.dangerUnits),
    h2s: 'off', // no sour zones in Esker Plains
    loss: live.lossBblMin > 0 ? 'danger' : high(-shown, t.loss.warnLossBbl, t.loss.dangerLossBbl),
    bit: low(state.bit.lifePct, t.bit.warnPct, t.bit.dangerPct),
    hole: low(holePct(state), t.hole.warnPct, t.hole.dangerPct),
    drag: high(dragPct(state), t.drag.warnPct, t.drag.dangerPct),
    csg,
  };
}

/** True if any lamp is lit. */
export function anyLampLit(state: TourState): boolean {
  const all = lamps(state);
  return LAMPS.some((id) => all[id] !== 'off');
}
