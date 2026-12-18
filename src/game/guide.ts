// The guided first tour (plan v2, "Teaching and assists"): on a well with a
// `guide` block, the toolpush stops the clock at a few moments and points at
// the one control that matters then:
//
//   connection   the first connection: pumps off, watch the pit
//   flowCheck    the drilling break into the sand: tap Flow check
//   gain         the well flows: hold Shut in
//   killSheet    shut in and the sheet's up: open the Kill tab
//   dead         the well's dead: open up and drill on
//
// One more stands outside that order: `brake`, the first time the brake
// handle holds the weight (the landscape cab, milestone 9). It shows whenever
// that first happens while drilling, before or after the others.
//
// This file only reads the tour and decides which moment is due. main.ts
// stops the clock while one shows; the screen shows the words and the ring
// around the control. Each moment shows once. A later moment marks the
// earlier ones seen, so a player who shuts in early skips "gain".

import { getWell, type TourState } from '../sim/tour';
import guideTuning from '../data/tuning/guide.json';

export type GuideId = 'connection' | 'flowCheck' | 'gain' | 'killSheet' | 'dead' | 'brake';

/** The moments in the order they come in a tour (the brake moment is outside it). */
export const GUIDE_ORDER: readonly GuideId[] = ['connection', 'flowCheck', 'gain', 'killSheet', 'dead'];

/** The control each moment points at (the screen finds the element). */
export type GuideTarget = 'pit' | 'flowCheck' | 'shutIn' | 'killTab' | 'openUp' | 'brake';

export const GUIDE_TARGET: Record<GuideId, GuideTarget> = {
  connection: 'pit',
  flowCheck: 'flowCheck',
  gain: 'shutIn',
  killSheet: 'killTab',
  dead: 'openUp',
  brake: 'brake',
};

export interface GuideState {
  /** Moments already shown (or skipped past). */
  seen: GuideId[];
  /** The moment on screen now, with the clock stopped; null while playing. */
  showing: GuideId | null;
}

/** A fresh guide for a tour, or null if the well isn't a guided one. */
export function createGuide(tour: TourState): GuideState | null {
  return getWell(tour.wellId).guide ? { seen: [], showing: null } : null;
}

/** Whether a moment's sign is on the tour now. */
function due(id: GuideId, tour: TourState): boolean {
  const well = getWell(tour.wellId);
  switch (id) {
    case 'connection':
      return tour.mode === 'connection';
    case 'flowCheck':
      return tour.mode === 'drilling' && tour.holeDepthFt >= (well.guide?.flowCheckFt ?? Infinity);
    case 'gain':
      // The flow check saw flow, or the pit shows a barrel's gain, and the
      // well isn't shut in yet.
      return (
        tour.mode !== 'shutIn' &&
        tour.mode !== 'flowCheck' &&
        (tour.flowCheck.sawFlow || tour.pit.shownBbl >= guideTuning.gainBbl)
      );
    case 'killSheet':
      return tour.mode === 'shutIn' && tour.killSheet !== null && tour.kill === null;
    case 'dead':
      return tour.mode === 'shutIn' && tour.kill?.phase === 'dead';
    case 'brake':
      return tour.mode === 'drilling';
  }
}

/**
 * The moment to show now, if one is due and not yet seen. Checks the later
 * moments first, so a skipped step never pops up after the fact. `brake` is
 * true while the brake handle holds the weight.
 */
export function dueGuide(tour: TourState, guide: GuideState, brake = false): GuideId | null {
  if (guide.showing) return null;
  if (brake && !guide.seen.includes('brake') && due('brake', tour)) return 'brake';
  for (let i = GUIDE_ORDER.length - 1; i >= 0; i--) {
    const id = GUIDE_ORDER[i] as GuideId;
    if (guide.seen.includes(id)) return null; // nothing earlier can still be due
    if (due(id, tour)) return id;
  }
  return null;
}

/** Puts a moment on screen and marks it and every earlier one seen. */
export function showGuide(guide: GuideState, id: GuideId): void {
  guide.showing = id;
  if (!GUIDE_ORDER.includes(id)) {
    if (!guide.seen.includes(id)) guide.seen.push(id);
    return;
  }
  const upTo = GUIDE_ORDER.indexOf(id);
  for (const earlier of GUIDE_ORDER.slice(0, upTo + 1)) {
    if (!guide.seen.includes(earlier)) guide.seen.push(earlier);
  }
}
