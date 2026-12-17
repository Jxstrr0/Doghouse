// The toolpush's tips on the radio strip (src/game/tips.ts decides which).
// This file puts a tip into words, with its numbers in the player's units.

import { tDynamic } from '../data/strings';
import drilling from '../data/tuning/drilling.json';
import { annularVelocityFtMin } from '../sim/drilling';
import { RIGS } from '../sim/data';
import { getWell, type TourState } from '../sim/tour';
import { showingTip, type TipState, type TipTarget } from '../game/tips';
import { formatter, type Units } from './format';

export interface TipView {
  /** Changes when the words change, so the screen only redraws then. */
  key: string;
  text: string;
  /** The control to ring (full tips only). */
  target: TipTarget | null;
}

export function tipView(tips: TipState | null, tour: TourState, units: Units): TipView | null {
  const showing = showingTip(tips, tour);
  if (!showing) return null;
  const f = formatter(units);
  const well = getWell(tour.wellId);
  // The pump rate that lifts cuttings, rounded up to the pumps fader's 10 gpm steps.
  const cleaning = Math.ceil(drilling.hole.minAnnularVelocityFtMin / annularVelocityFtMin(1, RIGS[well.rig]) / 10) * 10;
  const text = tDynamic(showing.key, {
    rate: f.full(f.flow, cleaning),
    drill: f.full(f.flow, drilling.rop.minGpmToDrill),
    wob: f.full(f.weight, drilling.bit.bounceWobKlb),
    mud: f.full(f.density, well.startMudPpg),
  });
  return { key: `${showing.key}:${units}`, text, target: showing.target };
}
