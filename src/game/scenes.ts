// Test scenes: `?scene=<id>` opens the game at a set moment of the guided
// first tour, so the layout check (scripts/layout.mjs) and a phone tester
// can see screens that take minutes of play to reach.
//
//   ?scene=killSheet   shut in on the kick, the kill sheet up, Kill tab open
//   ?scene=seniorSheet the same, as a Senior driller who fills the sheet in
//   ?scene=kill        circulating kill mud, a minute into the kill
//   ?scene=done        the tour handed over, with the kick on the end card
//   ?scene=blowout     drilling on through the kick: the well blows out a
//                      moment after the scene opens (the 3D blowout scene)
//   ?scene=lateral     a Fireweed horizontal, sliding round the curve on the
//                      directional driller's call (the section gauges)
//   ?scene=seaPlan     the plan screen for a Grey Banks well on the jackup
//                      in December (the sea, the outlook, the jack-up wait)
//   ?scene=weather     the same well at its casing point, waiting on weather
//                      to bring the casing aboard
//   ?scene=stuck       packed off a few stands down: Jar it and Fish it on
//                      the buttons, DRAG red, the toolpush's call
//
// A scene is played the honest way: the sim runs from a fixed seed with the
// controls a driller would use, nothing set by hand. A scene never saves, so
// it can't overwrite the player's own tour, and it sends no play counts.

import drilling from '../data/tuning/drilling.json';
import { setAssists } from '../sim/assists';
import { useSavedWell } from '../sim/data';
import { slowRateGpm } from '../sim/kill';
import { say } from '../sim/radio';
import { sectionsOf } from '../sim/plan';
import { generateWell, templateById } from '../sim/templates';
import { act, createTour, step, type Inputs, type TourState } from '../sim/tour';
import { newCareer } from './career';
import { positionsFor, type Session, type Settings } from './session';

export const SCENES = ['killSheet', 'seniorSheet', 'kill', 'done', 'blowout', 'incident', 'lateral', 'seaPlan', 'weather', 'stuck'] as const;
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

/**
 * Fireweed's first horizontal, picked up below the intermediate casing just
 * above the kickoff (so the scene opens in a few seconds), then drilled with
 * "DD slides for you" until a slide is under way round the curve.
 */
function playLateral(): { tour: TourState; inputs: Inputs } {
  const well = generateWell(templateById('fireweed-01')!, 'scene');
  const kop = well.path!.kopFt;
  const mud = sectionsOf(well, well.casingPoints).at(-1)!.mudPpg;
  useSavedWell({
    ...well,
    id: 'scene-lateral',
    shoeFt: well.casingPoints[0] ?? well.shoeFt,
    casingPoints: [],
    startDepthFt: kop - 30,
    startMudPpg: mud,
    truthIsForecast: true,
  });
  const tour = createTour('scene-lateral', 'scene');
  setAssists(tour, { ...tour.assists, ddSlides: true });
  const drill: Inputs = { wobKlb: 30, rpm: 120, gpm: 600, mudTargetPpg: mud, chokeOpen: 0 };
  const idle: Inputs = { ...drill, wobKlb: 0, rpm: 0, gpm: 0 };
  const inputs = (): Inputs => (tour.mode === 'connection' ? idle : drill);
  runUntil(tour, inputs, () => tour.holeDepthFt >= kop + 150 && (tour.path?.call?.leftFt ?? 0) > 5);
  return { tour, inputs: drill };
}

/**
 * Grey Banks' first jackup well in a December sea (the seed is picked for
 * its storm). The weather scene picks it up just above the casing point,
 * drills down to it and asks for casing: the sea is over the crane's limit,
 * so the crew waits on weather.
 */
function playSea(id: 'seaPlan' | 'weather'): { tour: TourState; inputs: Inputs } {
  const well = generateWell(templateById('greybanks-01')!, 'scene-2');
  const casingFt = well.casingPoints[0] ?? well.tdFt;
  const drill: Inputs = { wobKlb: 30, rpm: 140, gpm: 900, mudTargetPpg: 9.6, chokeOpen: 0 };
  const idle: Inputs = { ...drill, wobKlb: 0, rpm: 0, gpm: 400 };
  if (id === 'seaPlan') {
    useSavedWell({ ...well, id: 'scene-sea' });
    return { tour: createTour('scene-sea', 'scene'), inputs: drill };
  }
  useSavedWell({ ...well, id: 'scene-sea', startDepthFt: casingFt - 30, startMudPpg: 9.6, truthIsForecast: true });
  const tour = createTour('scene-sea', 'scene');
  runUntil(tour, () => (tour.mode === 'connection' ? idle : drill), () => tour.mode === 'casingPoint');
  act(tour, 'runCasing');
  return { tour, inputs: idle };
}

/** The guided well, played by the book up to the scene's moment. */
function playTo(id: SceneId): { tour: TourState; inputs: Inputs } {
  if (id === 'lateral') return playLateral();
  if (id === 'seaPlan' || id === 'weather') return playSea(id);
  const tour = createTour('first', 'scene');
  const still: Inputs = { ...DRILL, wobKlb: 0, rpm: 0, gpm: 0 };
  if (id === 'stuck') {
    // Stuck pipe, set by hand like the incident card (the guided well never
    // sticks by itself): the buttons, the lamp and the call are the sim's own.
    runUntil(tour, () => DRILL, () => tour.holeDepthFt >= 1600);
    tour.stuck.pipe = { kind: 'packOff', atSeconds: tour.seconds, depthFt: Math.round(tour.holeDepthFt), hits: 0, jarLeft: 0, fishLeft: 0, sidetrack: false };
    tour.stuck.times = 1;
    say(tour.radio, tour.seconds, 'toolpush', 'radio.stuckPackOff', 'danger', { depthFt: Math.round(tour.holeDepthFt) }, 0);
    return { tour, inputs: { ...DRILL, wobKlb: 0, rpm: 0 } };
  }
  if (id === 'incident') {
    // The incident card over the cab: a few stands down, then the longest
    // card there is (a lost-time incident), set by hand. Only the card is
    // shown; the sim's own rolls make the real ones.
    runUntil(tour, () => DRILL, () => tour.holeDepthFt >= 1600);
    tour.crew.incidents.push({
      kind: 'lostTime',
      task: 'tripStand',
      cause: 'ignoredFreezeUp',
      what: 'struckByPipe',
      atSeconds: Math.round(tour.seconds),
      tourHour: 7.5,
      depthFt: Math.round(tour.holeDepthFt),
    });
    return { tour, inputs: still };
  }
  // Drill into the sand, flow check, shut in on the flow, wait for the sheet.
  runUntil(tour, () => DRILL, () => tour.holeDepthFt >= 1812);
  if (id === 'blowout') {
    // The wrong way: keep drilling through the kick until the pits are
    // nearly past the point of no return (a few real seconds short, so the
    // 3D window is up before it goes), and let the player watch it go.
    const brink = drilling.blowout.openGainBbl - 3;
    runUntil(tour, () => DRILL, () => tour.pit.gainBbl >= brink || tour.mode === 'lost');
    return { tour, inputs: DRILL };
  }
  act(tour, 'flowCheck');
  runUntil(tour, () => still, () => tour.mode !== 'flowCheck');
  act(tour, 'shutIn');
  runUntil(tour, () => still, () => tour.killSheet !== null);
  const sheet = tour.killSheet;
  if (id === 'killSheet' || id === 'seniorSheet' || !sheet) return { tour, inputs: still };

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

/** A session at the scene's moment, on the Kill tab for the kill scenes and the Rig tab for the blowout. */
export function sceneSession(id: SceneId, settings: Settings): Session {
  const { tour, inputs } = playTo(id);
  const offshore = id === 'seaPlan' || id === 'weather';
  return {
    tour,
    // A Senior driller's career, so the player fills in the kill sheet (src/ui/killform.ts);
    // a Toolpush on the jackup offshore.
    career:
      id === 'seniorSheet'
        ? { ...newCareer('scene'), rank: 'senior' }
        : offshore
          ? { ...newCareer('scene'), rank: 'toolpush', rig: 'jackup', reputation: 75 }
          : null,
    faders: positionsFor(tour, inputs),
    settings: {
      ...settings,
      view: id === 'done' || id === 'lateral' || offshore ? settings.view : id === 'blowout' ? 'rig' : 'kill',
    },
    planning: id === 'seaPlan',
    guide: null,
    tips: null,
    scene: id,
  };
}
