// The balance bot's drivers (plan v2.1, Tests and tools): four ways of
// playing a well, run headless against the sim. Each driver looks at the
// cab the way a player would (the gauges, the lamps, the radio) every
// quarter of a real second, sets the faders and presses buttons. A kill is
// run by the book with the same methods as tests/sim/kill.test.ts.
//
//   careful   the plan's mud, a flow check on every sign, shuts in on the
//             first gain, steams the lines at the first freeze warning
//   greedy    fast mode everywhere, thin mud, heavy weight, shuts in late,
//             ignores freeze warnings until the lines freeze
//   beginner  never changes the mud from the start, reacts late, a rough
//             hand on the choke
//   killer    the careful driver on light mud: takes kicks on purpose and
//             kills every one by the book

import drillTuning from '../../src/data/tuning/drilling.json';
import wellTuning from '../../src/data/tuning/well.json';
import { lamps } from '../../src/sim/alarms';
import { setAssists } from '../../src/sim/assists';
import { advance, timeScale, warningSign, type Speed } from '../../src/sim/clock';
import { freezeWarning, linesFrozen } from '../../src/sim/crew';
import { h2sStopped, treatDue } from '../../src/sim/h2s';
import { useSavedWell, type WellSpec } from '../../src/sim/data';
import type { KitItem } from '../../src/sim/kit';
import { slowRateGpm } from '../../src/sim/kill';
import { defaultChoices, makePlan, plannedMudPpg, sectionsOf } from '../../src/sim/plan';
import { act, createTour, holePct, rigOf, step, type Inputs, type TourState } from '../../src/sim/tour';
import { settle, type Settlement } from '../../src/game/economy';
import { buyKit, finishWell, jobBoard, newCareer, wellForOffer, type Career, type UpgradeId } from '../../src/game/career';
import { kickReport } from '../../src/sim/tour';
import type { ContractType } from '../../src/sim/plan';

export const DRIVERS = ['careful', 'greedy', 'beginner', 'killer'] as const;
export type Driver = (typeof DRIVERS)[number];

interface Style {
  speed: Speed;
  wobKlb: number;
  rpm: number;
  /** Mud: the plan's section mud, plus this much (negative is light). */
  mudOverPlanPpg: number;
  /** Never touches the mud fader except to kill. */
  fixedMud: boolean;
  /** Shuts in at this shown pit gain, bbl (or the KICK lamp for careful drivers). */
  shutInBbl: number;
  shutInOnLamp: boolean;
  /** Real seconds between seeing a sign and acting on it. */
  reactSeconds: number;
  flowChecks: boolean;
  /** Steams at the warning (else only once frozen). */
  steamEarly: boolean;
  bitTripPct: number;
  /** Choke gain on the kill: a rough hand overshoots. */
  chokeGain: number;
  /** Sour gas: treats the mud when the H2S lamp lights ('early'), or only once drilling has stopped at 50 ppm. */
  treatH2s: 'early' | 'atStop';
  /** On a kill, holds the drillpipe this much over the schedule, psi (a careful hand's safety margin, so a dip doesn't let more gas in). */
  killMarginPsi: number;
  /** After a kill, carries this much over the sheet's kill mud, ppg (a trip margin). */
  tripMarginPpg: number;
  /** Stuck pipe: jar hits before calling it and fishing. */
  jarHits: number;
  /** Circulates the hole clean (HOLE % back to 80, at most an hour) off bottom before a bit trip. */
  cleanBeforeTrip: boolean;
}

const STYLES: Record<Driver, Style> = {
  careful: { speed: 'normal', wobKlb: 35, rpm: 170, mudOverPlanPpg: 0, fixedMud: false, shutInBbl: 3, shutInOnLamp: true, reactSeconds: 1, flowChecks: true, steamEarly: true, bitTripPct: 20, chokeGain: 0.0001, treatH2s: 'early', killMarginPsi: 50, tripMarginPpg: 0.1, jarHits: 4, cleanBeforeTrip: true },
  greedy: { speed: 'fast', wobKlb: 45, rpm: 190, mudOverPlanPpg: -0.2, fixedMud: false, shutInBbl: 12, shutInOnLamp: false, reactSeconds: 3, flowChecks: false, steamEarly: false, bitTripPct: 5, chokeGain: 0.0001, treatH2s: 'atStop', killMarginPsi: 0, tripMarginPpg: 0, jarHits: 8, cleanBeforeTrip: false },
  beginner: { speed: 'normal', wobKlb: 30, rpm: 150, mudOverPlanPpg: 0, fixedMud: true, shutInBbl: 8, shutInOnLamp: false, reactSeconds: 15, flowChecks: false, steamEarly: false, bitTripPct: 10, chokeGain: 0.0002, treatH2s: 'atStop', killMarginPsi: 0, tripMarginPpg: 0, jarHits: 2, cleanBeforeTrip: false },
  killer: { speed: 'normal', wobKlb: 35, rpm: 170, mudOverPlanPpg: -0.4, fixedMud: false, shutInBbl: 3, shutInOnLamp: true, reactSeconds: 1, flowChecks: true, steamEarly: true, bitTripPct: 20, chokeGain: 0.0001, treatH2s: 'early', killMarginPsi: 50, tripMarginPpg: 0.1, jarHits: 4, cleanBeforeTrip: true },
};

/** What one well came to, for the report. */
export interface WellRun {
  wellId: string;
  driver: Driver;
  outcome: 'handedOver' | 'lost' | 'timedOut';
  hours: number;
  parHours: number;
  realMinutes: number;
  kicks: number;
  kickBbl: number[];
  /** Real seconds from the first warning sign to 10 bbl in, for each kick that got there. */
  tenBblSeconds: number[];
  sawSign: boolean;
  nearMisses: number;
  recordables: number;
  lostTime: number;
  freezeWarnings: number;
  /** The well's planned depth, ft. */
  tdFt: number;
  /** Sour gas (Coldspring): the well has an H2S layer, the toolpush's 50 ppm stops, exposures, the peak reading. */
  sour: boolean;
  h2sStops: number;
  h2sExposures: number;
  /** The mud was treated before the first 50 ppm stop (true when there was no stop). */
  treatedBeforeStop: boolean;
  peakPpm: number;
  /** Real seconds by what the rig was doing (shut-in split into reading, waiting on mud and circulating), to see where a long well's time goes. */
  realByMode: Record<string, number>;
  settlement: Settlement;
  tour: TourState;
}

const TICK = 0.25; // real seconds between looks at the cab

/** The bot's real clock, with the time split by what the rig was doing. */
interface Clock {
  real: number;
  byMode: Record<string, number>;
}

function tally(clock: Clock, tour: TourState, real: number): void {
  let key: string = tour.mode;
  if (tour.mode === 'shutIn') key = tour.live.gpm > 0 ? 'killCirculating' : tour.live.shutInSettled ? 'shutInWaiting' : 'shutInReading';
  clock.byMode[key] = (clock.byMode[key] ?? 0) + real;
}

/** The mud the driver wants for the hole the bit is in. */
function mudFor(tour: TourState, well: WellSpec, style: Style, killMud: number | null): number {
  if (killMud !== null) return killMud;
  if (style.fixedMud) return well.startMudPpg;
  const section = sectionsOf(well, tour.plan.casingPoints).find((s) => tour.holeDepthFt < s.baseFt) ?? sectionsOf(well, tour.plan.casingPoints).at(-1);
  const planned = section ? section.mudPpg : plannedMudPpg(well, tour.shoe.ft, well.tdFt);
  return Math.max(well.startMudPpg - 0.2, Math.round((planned + style.mudOverPlanPpg) * 10) / 10);
}

/** Runs a kill by the book from a fresh shut-in. Returns the kill mud weight it ended on. */
function kill(tour: TourState, style: Style, mud: number, clock: Clock): number {
  const still = (mudPpg: number, chokeOpen = 0): Inputs => ({ wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: mudPpg, chokeOpen });
  const tick = (inputs: Inputs): void => {
    const real = 1 / timeScale(tour, style.speed);
    clock.real += real;
    tally(clock, tour, real);
    step(tour, inputs, 1);
  };
  // Wait for the pressures to settle and this shut-in's kill sheet (an old
  // sheet from an earlier kick doesn't count: its mud is the old mud).
  const fresh = (): boolean => tour.killSheet !== null && tour.killSheet.atSeconds >= tour.shutIn.startedAt;
  for (let i = 0; i < 1800 && !fresh() && !ended(tour); i++) {
    if (linesFrozen(tour) || freezeWarning(tour)) act(tour, 'steamLines');
    tick(still(mud));
  }
  let killMud = mud;
  for (let round = 0; round < 3 && tour.mode === 'shutIn' && fresh() && !ended(tour); round++) {
    const sheet = tour.killSheet as NonNullable<TourState['killSheet']>;
    killMud = sheet.mixPpg;
    // Weight up, bleeding a little whenever migrating gas pushes the drillpipe up.
    for (let i = 0; i < 3 * 3600 && tour.mud.ppg < sheet.mixPpg - 0.001 && !ended(tour); i++) {
      if (freezeWarning(tour)) act(tour, 'steamLines');
      tick(still(sheet.mixPpg, tour.live.sidppPsi > sheet.sidppPsi + 50 ? 0.03 : 0));
    }
    // Circulate, holding the drillpipe on the schedule with the choke.
    // A choke move takes about a second per 1,000 ft to reach the drillpipe
    // gauge, so the driver moves the choke, then waits twice that long to
    // see what it did before the next move (a hand that chases the gauge
    // every second overshoots on a deep well).
    let choke = 0.45;
    const wait = Math.max(2, Math.ceil(2 * (tour.holeDepthFt / 1000) * wellTuning.standpipe.lagSecondsPer1000Ft));
    for (let i = 0; i < 12 * 3600 && tour.kill?.phase !== 'check' && tour.kill?.phase !== 'dead' && !ended(tour); i++) {
      if (linesFrozen(tour)) act(tour, 'steamLines');
      tick({ wobKlb: 0, rpm: 0, gpm: slowRateGpm(), mudTargetPpg: sheet.mixPpg, chokeOpen: choke });
      const target = tour.live.killTargetPsi === null ? null : tour.live.killTargetPsi + style.killMarginPsi;
      if (target !== null && i > 5 && i % wait === 0) choke = Math.min(1, Math.max(0, choke + style.chokeGain * 4 * (tour.live.sppPsi - target)));
    }
    // Stop and read; bleed trapped pressure if the toolpush calls it.
    for (let i = 0; i < 600 && !ended(tour); i++) tick(still(sheet.mixPpg));
    // Trapped pressure (the choke shut on the margin held over the schedule):
    // bleed in short goes until both gauges read nothing.
    for (let go = 0; go < 12 && !ended(tour) && tour.radio.calls.some((c) => c.key === 'radio.trapped' && c.atSeconds > tour.seconds - 700); go++) {
      if (tour.live.sidppPsi + tour.live.sicpPsi <= drillTuning.shutIn.deadWithinPsi) break;
      for (let i = 0; i < 30; i++) tick(still(sheet.mixPpg, 0.1));
      for (let i = 0; i < 120 && !ended(tour); i++) tick(still(sheet.mixPpg));
    }
    for (let i = 0; i < 600 && !ended(tour) && tour.kill?.phase !== 'dead'; i++) tick(still(sheet.mixPpg));
    if (tour.kill?.phase === 'dead' || tour.radio.calls.some((c) => c.key === 'radio.wellDead' && c.atSeconds > tour.seconds - 700)) break;
  }
  if (tour.mode === 'shutIn') act(tour, 'openUp');
  // The sheet's kill mud only balances the well standing still; a careful
  // driver carries a little more (a trip margin) so the next trip's swab
  // doesn't bring in another kick.
  return killMud + style.tripMarginPpg;
}

function ended(tour: TourState): boolean {
  return tour.mode === 'done' || tour.mode === 'lost';
}

/** Plays one well with one driver, start to handover (or loss, or a time limit). */
export function playWell(well: WellSpec, seed: string, driver: Driver, kit: readonly KitItem[] = [], contract?: ContractType): WellRun {
  useSavedWell(well);
  const style = STYLES[driver];
  const choices = defaultChoices(well);
  const tour = createTour(well.id, seed, makePlan(well, contract ? { ...choices, contract } : choices), kit);
  // A horizontal well (Fireweed): every driver lets the crew take the DD's
  // slides, so the bot tests the well rather than its own steering.
  if (well.path) setAssists(tour, { ...tour.assists, ddSlides: true });
  const rig = rigOf(tour);
  const clock: Clock = { real: 0, byMode: {} };
  let killMud: number | null = null;
  let signAt: number | null = null; // real time the current sign was first seen
  let sawSign = false;
  let freezeWarnings = 0;
  let wasWarned = false;
  // Kick speed: real seconds from the first sign of a kick to 10 bbl in.
  // 'idle' until a sign shows with gas or mud coming in, then 'running'
  // until 10 bbl ('done', recorded) or the kick is shut in or dies away.
  const tenBblSeconds: number[] = [];
  let timer: { state: 'idle' | 'running' | 'done'; from: number } = { state: 'idle', from: 0 };
  const limitHours = tour.plan.parHours * 4 + 48;
  // Sour gas: the radio log keeps only the latest calls, so count here.
  let h2sStops = 0;
  let wasStopped = false;
  let treatedBeforeStop = true;
  let treated = false;
  let cleaningSince: number | null = null; // game seconds the driver started circulating clean for a trip

  while (!ended(tour) && tour.seconds < limitHours * 3600) {
    // Buttons first, as a player reads the cab.
    if (tour.mode === 'casingPoint' || tour.mode === 'td') {
      act(tour, 'runCasing');
      killMud = null;
    }
    const warned = freezeWarning(tour);
    if (warned && !wasWarned) freezeWarnings += 1;
    wasWarned = warned;
    if ((style.steamEarly && warned) || linesFrozen(tour)) act(tour, 'steamLines');
    // A worn bit: trip, after circulating the hole clean if the driver does (a dirty hole packs off on the way out).
    const worn = tour.mode === 'drilling' && tour.bit.lifePct <= style.bitTripPct;
    if (!worn) cleaningSince = null;
    else if (style.cleanBeforeTrip && holePct(tour) < 80 && (cleaningSince ?? tour.seconds) > tour.seconds - 3600) cleaningSince ??= tour.seconds;
    else act(tour, 'bitTrip');
    if (treatDue(tour) && (style.treatH2s === 'early' || h2sStopped(tour)) && act(tour, 'treatMud')) treated = true;
    // Stuck pipe: jar it a few times, then call it and fish.
    const pipe = tour.stuck.pipe;
    if (pipe && pipe.jarLeft === 0 && pipe.fishLeft === 0) act(tour, pipe.hits < style.jarHits ? 'jar' : 'fish');

    // Signs: watch for them, and react after the driver's reaction time.
    const sign = warningSign(tour);
    if (sign) sawSign = true;
    if (sign && signAt === null) signAt = clock.real;
    if (!sign) signAt = null;
    const gain = tour.pit.influxBbl - tour.pit.kickBaseBbl;
    if (timer.state === 'idle' && sign && gain > 0.2 && gain < 10) timer = { state: 'running', from: clock.real };
    else if (timer.state === 'running' && gain >= 10) {
      tenBblSeconds.push(clock.real - timer.from);
      timer = { state: 'done', from: 0 };
    } else if (timer.state !== 'idle' && gain < 0.2) timer = { state: 'idle', from: 0 };
    const reacting = signAt !== null && clock.real - signAt >= style.reactSeconds;
    const kickLamp = lamps(tour).kick !== 'off';
    const flowing = tour.mode === 'flowCheck' && tour.flowCheck.sawFlow;
    if (tour.mode !== 'shutIn' && reacting && (tour.pit.shownBbl >= style.shutInBbl || (style.shutInOnLamp && kickLamp) || flowing)) {
      act(tour, 'shutIn');
      timer = { state: 'done', from: 0 };
      killMud = kill(tour, style, mudFor(tour, well, style, killMud), clock);
      continue;
    }
    if (style.flowChecks && reacting && tour.mode === 'drilling' && tour.radio.calls.some((c) => c.atSeconds > tour.seconds - 120 && (c.key === 'radio.drillingBreak' || c.key === 'radio.gas'))) {
      act(tour, 'flowCheck');
    }

    const mud = mudFor(tour, well, style, killMud);
    const losing = tour.live.lossBblMin > 0;
    const inputs: Inputs = {
      // A bigger rig's weight fader reaches further; the driver works the
      // triple at the same share of its range as the double.
      wobKlb: cleaningSince !== null ? 0 : Math.min(style.wobKlb * Math.max(1, rig.wobKlb[1] / 60), rig.wobKlb[1]),
      rpm: Math.min(style.rpm, rig.rpm[1]),
      gpm: Math.min(losing && driver !== 'greedy' ? 600 : 850, rig.gpm[1]),
      mudTargetPpg: losing && driver === 'careful' ? Math.max(well.startMudPpg, mud - 0.2) : mud,
      chokeOpen: 0,
    };
    clock.real += TICK;
    tally(clock, tour, TICK);
    advance(tour, inputs, TICK, style.speed);
    if (tour.h2s.stopped && !wasStopped) {
      h2sStops += 1;
      if (h2sStops === 1 && !treated) treatedBeforeStop = false;
    }
    wasStopped = tour.h2s.stopped;
  }

  const settlement = settle(tour);
  const count = (kind: string): number => tour.crew.incidents.filter((i) => i.kind === kind).length;
  return {
    wellId: well.id,
    driver,
    outcome: tour.mode === 'done' ? 'handedOver' : tour.mode === 'lost' ? 'lost' : 'timedOut',
    hours: tour.seconds / 3600,
    parHours: tour.plan.parHours,
    realMinutes: clock.real / 60,
    kicks: tour.kicks.length,
    kickBbl: tour.kicks.map((k) => k.sizeBbl),
    tenBblSeconds,
    sawSign,
    nearMisses: count('nearMiss'),
    recordables: count('recordable'),
    lostTime: count('lostTime'),
    freezeWarnings,
    tdFt: well.tdFt,
    sour: well.layers.some((l) => (l.sour ?? 0) > 0),
    h2sStops,
    h2sExposures: tour.crew.incidents.filter((i) => i.what === 'gasExposure').length,
    treatedBeforeStop,
    peakPpm: tour.h2s.peakPpm,
    realByMode: clock.byMode,
    settlement,
    tour,
  };
}

// ------------------------------------------------------------ careers

/** How each driver runs Sundog: which job, which contract, what it buys. */
interface Boss {
  pick: 'first' | 'deepest';
  contract: 'safest' | 'richest';
  /** Upgrades in the order the driver buys them, and whether second-hand. */
  shopping: UpgradeId[];
  secondHand: boolean;
  /** Money kept back after a purchase, dollars. */
  reserve: number;
}

const BOSSES: Record<Driver, Boss> = {
  careful: { pick: 'first', contract: 'safest', shopping: ['pvt', 'gasDetector', 'heatedFloor', 'ironRoughneck', 'autodriller', 'shakers'], secondHand: false, reserve: 50000 },
  greedy: { pick: 'deepest', contract: 'richest', shopping: ['extraPump', 'autodriller', 'ironRoughneck'], secondHand: true, reserve: 0 },
  beginner: { pick: 'first', contract: 'safest', shopping: ['pvt'], secondHand: false, reserve: 0 },
  killer: { pick: 'first', contract: 'safest', shopping: ['pvt', 'gasDetector', 'heatedFloor', 'ironRoughneck'], secondHand: false, reserve: 50000 },
};

const CONTRACT_RISK: ContractType[] = ['daywork', 'footage', 'turnkey'];

/** One well in a career run. */
export interface CareerStep {
  n: number;
  templateId: string;
  contract: ContractType;
  outcome: WellRun['outcome'];
  profit: number;
  money: number;
  reputation: number;
  rank: string;
  kit: string[];
  /** The career's safety record so far. */
  nearMisses: number;
  recordables: number;
  lostTime: number;
}

/** Plays a whole career with one driver, from a new Sundog: the money and reputation curve. */
export function playCareer(driver: Driver, seed: string, wells: number): CareerStep[] {
  const boss = BOSSES[driver];
  let career: Career = newCareer(seed);
  const steps: CareerStep[] = [];
  for (let n = 1; n <= wells; n++) {
    const board = jobBoard(career);
    if (board.length === 0) break;
    const offer = boss.pick === 'first' ? board[0]! : [...board].sort((a, b) => b.templateId.localeCompare(a.templateId))[0]!;
    const ranked = [...offer.contracts].sort((a, b) => CONTRACT_RISK.indexOf(a) - CONTRACT_RISK.indexOf(b));
    const contract = boss.contract === 'safest' ? ranked[0]! : ranked.at(-1)!;
    const well = wellForOffer(career, offer);
    const run = playWell(well, offer.wellSeed, driver, career.upgrades, contract);
    const change = finishWell(career, {
      wellId: `${well.id}#${n}`,
      settlement: run.settlement,
      kicksKilledCleanly: kickReport(run.tour).filter((k) => k.grade === 'good').length,
      nearMisses: run.nearMisses,
      recordables: run.recordables,
      lostTime: run.lostTime,
      assisted: false,
    });
    career = change.career;
    for (const id of boss.shopping) {
      if (career.upgrades.some((u) => u.id === id)) continue;
      const bought = buyKit(career, id, boss.secondHand);
      if (typeof bought !== 'string' && bought.money >= boss.reserve) career = bought;
      break; // one purchase at a time, in order
    }
    steps.push({
      n,
      templateId: offer.templateId,
      contract,
      outcome: run.outcome,
      profit: run.settlement.profit,
      money: career.money,
      reputation: career.reputation,
      rank: career.rank,
      kit: career.upgrades.map((u) => u.id + (u.secondHand ? '(2nd)' : '')),
      nearMisses: career.safety.nearMisses,
      recordables: career.safety.recordables,
      lostTime: career.safety.lostTime,
    });
  }
  return steps;
}
