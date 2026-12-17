// Test scenes: `?scene=<id>` opens the game at a set moment of the guided
// first tour, so the layout check (scripts/layout.mjs) and a phone tester
// can see screens that take minutes of play to reach.
//
//   ?scene=killSheet   shut in on the kick, the kill sheet up, Kill tab open
//   ?scene=kill        circulating kill mud, a minute into the kill
//   ?scene=done        the tour handed over, with the kick on the end card
//
// A scene is played the honest way: the sim runs from a fixed seed with the
// controls a driller would use, nothing set by hand. A scene never saves, so
// it can't overwrite the player's own tour, and it sends no play counts.

import { slowRateGpm } from '../sim/kill';
import { act, createTour, step, type Inputs, type TourState } from '../sim/tour';
import { positionsFor, type Session, type Settings } from './session';

export const SCENES = ['killSheet', 'kill', 'done'] as const;
export type SceneId = (typeof SCENES)[number];

/** The scene asked for in the page address, if it names one. */
export function sceneFromUrl(search: string): SceneId | null {
  const id = new URLSearchParams(search).get('scene');
  return SCENES.includes(id as SceneId) ? (id as SceneId) : null;
}

const DRILL: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 9.5, chokeOpen: 0 };

/** Runs the tour with the given controls until `done` says stop (or a long limit). */
function runUntil(tour: TourState, inputs: () => Inputs, done: () => boolean): void {
  // One game second a step, as the tests drive the sim.
  for (let i = 0; i < 100_000 && !done(); i++) step(tour, inputs(), 1);
}

/** The guided well, played by the book up to the scene's moment. */
function playTo(id: SceneId): { tour: TourState; inputs: Inputs } {
  const tour = createTour('first', 'scene');
  const still: Inputs = { ...DRILL, wobKlb: 0, rpm: 0, gpm: 0 };
  // Drill into the sand, flow check, shut in on the flow, wait for the sheet.
  runUntil(tour, () => DRILL, () => tour.holeDepthFt >= 1812);
  act(tour, 'flowCheck');
  runUntil(tour, () => still, () => tour.mode !== 'flowCheck');
  act(tour, 'shutIn');
  runUntil(tour, () => still, () => tour.killSheet !== null);
  const sheet = tour.killSheet;
  if (id === 'killSheet' || !sheet) return { tour, inputs: still };

  // Wait and weight: weight up, then pump kill mud, the choke holding the schedule.
  const mix = sheet.mixPpg;
  runUntil(tour, () => ({ ...still, mudTargetPpg: mix }), () => tour.mud.ppg >= mix - 0.001);
  let choke = 0.45;
  const pumping = (): Inputs => {
    const target = tour.live.killTargetPsi;
    if (target !== null) choke = Math.min(1, Math.max(0, choke + 0.0001 * (tour.live.sppPsi - target)));
    return { ...still, gpm: slowRateGpm(), mudTargetPpg: mix, chokeOpen: choke };
  };
  const started = tour.seconds;
  if (id === 'kill') {
    runUntil(tour, pumping, () => tour.seconds - started >= 60 * 30);
    return { tour, inputs: pumping() };
  }
  runUntil(tour, pumping, () => tour.kill?.phase === 'check');
  // Pumps off holding the choke, then shut it: dead. Open up and drill to TD.
  const quiet = { ...still, mudTargetPpg: mix };
  runUntil(tour, () => ({ ...quiet, chokeOpen: choke }), () => tour.live.sppPsi <= 1);
  runUntil(tour, () => quiet, () => tour.kill?.phase === 'dead');
  act(tour, 'openUp');
  runUntil(tour, () => ({ ...DRILL, mudTargetPpg: mix }), () => tour.mode === 'td');
  act(tour, 'runCasing');
  return { tour, inputs: { ...still, mudTargetPpg: mix } };
}

/** A session at the scene's moment, on the Kill tab for the kill scenes. */
export function sceneSession(id: SceneId, settings: Settings): Session {
  const { tour, inputs } = playTo(id);
  return {
    tour,
    faders: positionsFor(tour, inputs),
    settings: { ...settings, view: id === 'done' ? settings.view : 'kill' },
    guide: null,
    scene: id,
  };
}
