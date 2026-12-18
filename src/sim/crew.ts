// The crew and the cold (plan v2.1, Safety and incidents; docs/rules/ESKER.md
// sections 1, 2, 4 and 5): the air temperature the sim feels, freeze-ups,
// crew tasks rolling for incidents, what each incident does, and the CREW
// lamp. tour.ts calls these from step(); the numbers are in
// src/data/tuning/safety.json and regions.json.
//
// Every roll uses the sim's own `incident` stream and the weather its own
// `weather` stream, so the same seed gives the same incidents and cold
// snaps, and neither shifts the kicks. No assist changes any of it.
//
// Pure: no DOM, no clock, no Math.random.

import safety from '../data/tuning/safety.json';
import h2sTuning from '../data/tuning/h2s.json';
import type { RegionSpec, WellSpec } from './data';
import type { Incident, CrewTask, IncidentCause, IncidentKind, IncidentWhat } from './incidents';
import { hasKit, freezeFactor, secondHandKit, type KitId } from './kit';
import { incidentFactor } from './crewskill';
import heatTuning from '../data/tuning/heat.json';
import { say } from './radio';
import type { Rng } from './rng';
import type { TourState } from './tour';

const HOUR = 3600;

/** What the crew is in the middle of: a task that rolls as it goes (trip stands, casing joints). */
export interface CrewWork {
  mode: 'connection' | 'trip' | 'casing';
  /** Rolls due over the whole job, and rolls made so far. */
  rolls: number;
  done: number;
  /** The job's length, game seconds. */
  seconds: number;
}

/** The crew's state on the tour. */
export interface CrewState {
  incidents: Incident[];
  /** The fast button was on for the last stretch of play (set by the clock). */
  fast: boolean;
  /** A crew member is out after a recordable: connections run slower until this time (the crew change). */
  downUntil: number | null;
  /** A lost-time incident stopped the tour: the next crew carries on at this time. */
  stopUntil: number | null;
  work: CrewWork | null;
  /** A weight-up is under way at the hopper (it rolled when it started). */
  mixing: boolean;
  /** The crew's skill, 1 to 5 stars (docs/rules/OSSARA.md, section 7); 3 changes nothing. Save version 13. */
  stars: number;
}

export interface FreezeState {
  /** Ice in the standpipe, kelly hose and flowline: the freeze-up meter. */
  ice: number;
  /** The floorhand has called the warning (called again only after it clears). */
  warned: boolean;
  /** Steaming the lines: game seconds left, 0 when not steaming. */
  steamLeft: number;
}

/** The air the sim feels: the calendar day's offset from the month's mean. */
export interface WeatherState {
  day: number;
  offsetF: number;
}

export function newCrew(stars = 3): CrewState {
  return { incidents: [], fast: false, downUntil: null, stopUntil: null, work: null, mixing: false, stars };
}

export function newFreeze(): FreezeState {
  return { ice: 0, warned: false, steamLeft: 0 };
}

/** Minutes since midnight on the well's first day. */
function clockMinutes(well: WellSpec, seconds: number): number {
  return well.start.minute + seconds / 60;
}

/** The calendar day (0 = the well's first) at this tour time. */
export function calendarDay(well: WellSpec, seconds: number): number {
  return Math.floor(clockMinutes(well, seconds) / 1440);
}

/** Today's weather: a day's offset, drawn once a calendar day from the weather stream. */
export function drawWeather(well: WellSpec, region: RegionSpec, seconds: number, rng: Rng): WeatherState {
  const spread = region.climate?.daySpreadF ?? 0;
  return { day: calendarDay(well, seconds), offsetF: rng.normal() * spread };
}

/** Draws a new day's weather when the calendar day turns. */
export function updateWeather(state: TourState, well: WellSpec, region: RegionSpec, rng: Rng): void {
  if (calendarDay(well, state.seconds) !== state.weather.day) state.weather = drawWeather(well, region, state.seconds, rng);
}

/**
 * Air temperature, °F: the month's mean, the day's offset and the daily
 * swing, warmest at warmestHour (rules page, section 1).
 */
export function airTempF(state: TourState, well: WellSpec, region: RegionSpec): number {
  const c = region.climate;
  if (!c) return 50;
  const mean = c.monthMeanF[(well.start.month - 1 + 12) % 12] ?? 50;
  const hour = (clockMinutes(well, state.seconds) / 60) % 24;
  return mean + state.weather.offsetF + c.swingF * Math.cos((2 * Math.PI * (hour - c.warmestHour)) / 24);
}

/** Hours into the crew's 12-hour tour (crews change at 06:00 and 18:00). */
export function crewHour(well: WellSpec, seconds: number): number {
  const hour = (clockMinutes(well, seconds) / 60) % 24;
  const [day] = safety.crewChangeHours as [number, number];
  return (hour - day + 24) % 12;
}

/** Tour time of the next crew change, game seconds. */
export function nextCrewChange(well: WellSpec, seconds: number): number {
  return seconds + (12 - crewHour(well, seconds)) * HOUR;
}

/** True while a freeze-up warning is up and not dealt with (the ×3 incident multiplier, the CREW lamp). */
export function freezeWarning(state: TourState): boolean {
  return state.freeze.ice >= safety.freeze.warnAt;
}

/** True when the lines are frozen: the pumps can't move mud until they are steamed. */
export function linesFrozen(state: TourState): boolean {
  return state.freeze.ice >= safety.freeze.frozenAt;
}

/** True while a lost-time incident has the tour stopped. */
export function stoppedWork(state: TourState): boolean {
  return state.crew.stopUntil !== null && state.seconds < state.crew.stopUntil;
}

/**
 * Freeze-ups (rules page, section 2): below freezing with the pumps off the
 * lines ice up; pumping melts them; steaming clears them. Crew jobs (trips,
 * casing, the leak-off test) don't count: the crew drains the lines first.
 */
export function updateFreeze(state: TourState, well: WellSpec, airF: number, gpm: number, minutes: number): void {
  if (!crewTroubles(well)) return;
  // On a trip, a casing job or a leak-off test the crew drains and
  // winterizes the lines; only the driller's own pumps-off time freezes them.
  if (state.mode === 'trip' || state.mode === 'casing' || state.mode === 'leakOff') return;
  const f = safety.freeze;
  const fr = state.freeze;
  const t = state.seconds;
  if (fr.steamLeft > 0) {
    fr.steamLeft = Math.max(0, fr.steamLeft - minutes * 60);
    if (fr.steamLeft === 0) {
      fr.ice = 0;
      fr.warned = false;
      say(state.radio, t, 'floorhand', 'radio.steamDone', 'info', {}, 0);
    }
    return;
  }
  if (gpm > 0) fr.ice = Math.max(0, fr.ice - f.meltPerMin * minutes);
  else if (airF < f.freezeBelowF) fr.ice += ((f.freezeBelowF - airF) / (f.freezeBelowF - f.refF)) * freezeFactor(state.kit) * minutes;
  if (fr.ice >= f.frozenAt) {
    say(state.radio, t, 'toolpush', 'radio.frozen', 'danger', {}, 0);
    fr.warned = true;
  } else if (fr.ice >= f.warnAt && !fr.warned) {
    fr.warned = true;
    say(state.radio, t, 'floorhand', 'radio.freezeWarn', 'warn', {}, 0);
  } else if (fr.ice < f.warnAt) {
    fr.warned = false;
  }
}

/** Starts steaming the lines (a crew task). False if there is nothing to steam or it is under way. */
export function startSteaming(state: TourState, well: WellSpec, rng: Rng): boolean {
  if (!freezeWarning(state) || state.freeze.steamLeft > 0) return false;
  state.freeze.steamLeft = safety.freeze.steamMinutes * 60;
  say(state.radio, state.seconds, 'floorhand', 'radio.steamStart', 'info', {}, 0);
  rollTask(state, well, 'steamLines', rng);
  return true;
}

/** The kit a task touches, if any. */
function taskKit(task: CrewTask): KitId | null {
  return (safety.tasks[task].kit as KitId | null) ?? null;
}

/**
 * True when the crew's troubles (incidents and freeze-ups) happen on this
 * well: never on the guided well or the lesson wells, which teach one thing
 * the same way every time.
 */
export function crewTroubles(well: WellSpec): boolean {
  return !well.truthIsForecast && !(well as { tutorial?: unknown }).tutorial;
}

/**
 * One crew task rolls for an incident (rules page, section 4). What could
 * happen is drawn first, so the heated floor can make a slip less likely;
 * then one roll picks the kind, if any. Returns what happened, or null.
 */
export function rollTask(state: TourState, well: WellSpec, task: CrewTask, rng: Rng, seaFactor = 1): Incident | null {
  if (!crewTroubles(well)) return null;
  const m = safety.multipliers;
  const whats = safety.tasks[task].what as IncidentWhat[];
  const what = whats[Math.min(whats.length - 1, Math.floor(rng.next() * whats.length))] as IncidentWhat;
  const u = rng.next();

  const hour = crewHour(well, state.seconds);
  // On the heat rule the crew tires sooner (docs/rules/OSSARA.md, section 4).
  const fromHour = state.heat.crewHot ? heatTuning.crewTiredFromHour : m.tiredFromHour;
  const tired = 1 + (m.tiredMax - 1) * Math.min(1, Math.max(0, (hour - fromHour) / (m.tiredFullHour - fromHour)));
  const factors: Record<Exclude<IncidentCause, 'none'>, number> = {
    fastMode: state.crew.fast ? m.fast : 1,
    ignoredFreezeUp: freezeWarning(state) ? m.freeze : 1,
    tiredCrew: tired,
    secondHandKit: 1,
    // On breathing air (Coldspring's sour gas): heavy gear, hard to hear.
    breathingAir: state.h2s.masks === 'on' ? h2sTuning.maskIncidentFactor : 1,
    noBreathingAir: 1,
    // A desert afternoon over 104 °F: the heat rule.
    heat: state.heat.crewHot ? heatTuning.crewIncidentFactor : 1,
    // A crane lift in a big sea (Grey Banks): the load swings as the boat rolls.
    heavySea: seaFactor,
  };
  let kit = 1;
  const touched = what === 'slipOnFloor' && task !== 'steamLines' ? ['heatedFloor' as KitId, taskKit(task)] : [taskKit(task)];
  for (const id of touched) {
    if (!id || !hasKit(state.kit, id)) continue;
    kit *= m.kit;
    if (secondHandKit(state.kit, id)) factors.secondHandKit = m.secondHand;
  }
  // The crew's skill comes after the other multipliers (docs/rules/OSSARA.md, section 7).
  const scale = Object.values(factors).reduce((a, b) => a * b, 1) * kit * incidentFactor(state.crew.stars);
  const b = safety.base;
  let kind: IncidentKind | null = null;
  if (u < b.lostTime * scale) kind = 'lostTime';
  else if (u < (b.lostTime + b.recordable) * scale) kind = 'recordable';
  else if (u < (b.lostTime + b.recordable + b.nearMiss) * scale) kind = 'nearMiss';
  if (!kind) return null;

  // The cause the card names: the biggest multiplier that applied.
  let cause: IncidentCause = 'none';
  let biggest = 1;
  for (const [id, f] of Object.entries(factors) as [Exclude<IncidentCause, 'none'>, number][]) {
    if (f > biggest + 1e-9) {
      biggest = f;
      cause = id;
    }
  }
  const incident: Incident = { kind, task, cause, what, atSeconds: Math.round(state.seconds), tourHour: Math.round(hour * 10) / 10, depthFt: Math.round(state.holeDepthFt) };
  applyIncident(state, well, incident);
  return incident;
}

/** What an incident does on the tour (rules page, section 4). */
export function applyIncident(state: TourState, well: WellSpec, incident: Incident): void {
  const t = state.seconds;
  const crew = state.crew;
  crew.incidents.push(incident);
  const params = { what: incident.what };
  switch (incident.kind) {
    case 'nearMiss':
      say(state.radio, t, 'floorhand', `radio.nearMiss.${incident.what}`, 'warn', {}, 0);
      break;
    case 'recordable':
      crew.downUntil = nextCrewChange(well, t);
      // An H2S exposure has its own call: the hand is off to be checked over.
      say(state.radio, t, 'toolpush', incident.what === 'gasExposure' ? 'radio.h2sExposure' : 'radio.recordable', 'warn', params, 0);
      break;
    case 'lostTime':
      crew.stopUntil = nextCrewChange(well, t);
      crew.downUntil = null;
      say(state.radio, t, 'toolpush', 'radio.stopWork', 'danger', params, 0);
      break;
  }
}

/**
 * The crew's work each step: crew changes, a lost-time stop ending, and the
 * tasks that roll as they go (each connection once, a trip stand by stand,
 * casing joint by joint, a weight-up when it starts).
 */
export function crewWork(state: TourState, well: WellSpec, rng: Rng, targetPpg: number, standFt: number): void {
  const crew = state.crew;
  const t = state.seconds;
  if (crew.stopUntil !== null && t >= crew.stopUntil) {
    crew.stopUntil = null;
    say(state.radio, t, 'toolpush', 'radio.freshCrew', 'info', {}, 0);
  }
  if (crew.downUntil !== null && t >= crew.downUntil) {
    crew.downUntil = null;
    say(state.radio, t, 'toolpush', 'radio.crewChange', 'info', {}, 0);
  }

  const mode = state.mode;
  if (mode === 'connection' || mode === 'trip' || mode === 'casing') {
    if (!crew.work || crew.work.mode !== mode) {
      const seconds = Math.max(1, state.modeSecondsLeft);
      let rolls = 1;
      if (mode === 'trip') rolls = Math.max(1, Math.round((2 * state.holeDepthFt) / standFt));
      if (mode === 'casing') rolls = Math.max(1, Math.round(state.holeDepthFt / safety.tasks.casingJointFt));
      crew.work = { mode, rolls, done: 0, seconds };
      // A crew member short: connections take longer until the crew change.
      if (mode === 'connection' && crew.downUntil !== null) state.modeSecondsLeft *= safety.recordableSlowdown;
      // On breathing air every connection takes longer.
      if (mode === 'connection' && state.h2s.masks === 'on') state.modeSecondsLeft *= h2sTuning.maskConnectionFactor;
    }
    const work = crew.work;
    const task: CrewTask = mode === 'connection' ? 'connection' : mode === 'trip' ? 'tripStand' : 'casingJoint';
    const due = mode === 'connection' ? 1 : Math.min(work.rolls, Math.floor((1 - state.modeSecondsLeft / work.seconds) * work.rolls) + 1);
    while (work.done < due) {
      work.done += 1;
      rollTask(state, well, task, rng);
    }
  } else {
    crew.work = null;
  }

  // A weight-up at the hopper rolls when it starts.
  const mixing = targetPpg - state.mud.ppg > safety.tasks.mixAbovePpg;
  if (mixing && !crew.mixing) rollTask(state, well, 'mixMud', rng);
  crew.mixing = mixing;
}

/** The CREW lamp (rules page, section 5): red through a lost-time stop; amber for the cold or a crew member down. */
export function crewLamp(state: TourState): 'off' | 'warn' | 'danger' {
  if (stoppedWork(state)) return 'danger';
  if (freezeWarning(state) || state.freeze.steamLeft > 0 || (state.crew.downUntil !== null && state.seconds < state.crew.downUntil)) return 'warn';
  return 'off';
}
