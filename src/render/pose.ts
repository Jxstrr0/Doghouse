// What the rig floor is doing, worked out from the tour: how high the top
// drive hangs, whether the slips are set, whether a new joint is hanging in
// the derrick and how fast the pipe turns. The 3D window draws this pose; it
// never changes the tour.
//
// Pure: no DOM and no three, so the tests can run it.

import tuning from '../data/tuning/render.json';
import { RIGS } from '../sim/data';
import { getWell, type TourState } from '../sim/tour';

const FT = 0.3048;

export interface RigPose {
  /** Height of the top drive's quill (where the pipe hangs) above the rig floor, m. */
  quillM: number;
  /** The slips hold the pipe in the rotary table (connections, trips). */
  slips: boolean;
  /** A new joint hangs between the top drive and the pipe in the table. */
  newJoint: boolean;
  /** Pipe turning speed, rpm (negative while breaking out a connection). */
  rpm: number;
  /** Pumps running, gpm. */
  gpm: number;
  /** Height of the quill at the top of its travel, m (one stand above the table). */
  topM: number;
}

const r = tuning.rig;

/** 0 to 1 within a stretch of `p` from `a` to `b`. */
const span = (p: number, a: number, b: number): number => Math.min(1, Math.max(0, (p - a) / (b - a)));
/** Eases in and out, so the top drive starts and stops gently. */
const ease = (t: number): number => t * t * (3 - 2 * t);

/**
 * The rig floor's pose for a tour. `realSeconds` is a running real-time
 * clock, used only for trips and casing runs, where the crew works stand
 * after stand faster than the game shows them one by one.
 */
export function rigPose(state: TourState, realSeconds: number): RigPose {
  const well = getWell(state.wellId);
  const rig = RIGS[well.rig];
  const standM = rig.standFt * FT;
  const low = r.stickUp;
  const high = r.stickUp + standM;
  // How much of the current stand is drilled down: the quill rides from the
  // top of its travel down to the table as the stand goes in.
  const left = Math.min(rig.standFt, Math.max(0, state.nextConnectionFt - state.holeDepthFt));
  const quillDrilling = low + (left / rig.standFt) * standM;
  const live = { rpm: state.live.rpm, gpm: state.live.gpm };

  switch (state.mode) {
    case 'connection': {
      // A connection, in order: set the slips, break out and spin off, run
      // the top drive up the derrick, latch the new joint, stab and make up,
      // pull the slips. The crew does it in rig.connectionMinutes.
      const total = rig.connectionMinutes * 60;
      const p = total > 0 ? 1 - Math.min(1, Math.max(0, state.modeSecondsLeft / total)) : 1;
      const up = ease(span(p, 0.25, 0.6));
      return {
        quillM: low + (high - low) * up,
        slips: p < 0.92,
        newJoint: p >= 0.6,
        rpm: p >= 0.15 && p < 0.25 ? -30 : p >= 0.8 && p < 0.9 ? 40 : 0,
        gpm: 0,
        topM: high,
      };
    }
    case 'trip':
    case 'casing': {
      // Stand after stand: up the derrick and back down, slips set at the bottom.
      const cycle = 9;
      const p = (((realSeconds % cycle) + cycle) % cycle) / cycle;
      const h = p < 0.5 ? ease(p / 0.5) : ease(1 - (p - 0.5) / 0.5);
      return { quillM: low + (high - low) * h, slips: h < 0.08, newJoint: false, rpm: 0, gpm: 0, topM: high };
    }
    default:
      return { quillM: quillDrilling, slips: false, newJoint: false, rpm: live.rpm, gpm: live.gpm, topM: high };
  }
}
