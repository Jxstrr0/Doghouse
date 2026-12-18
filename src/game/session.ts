// The game session: the tour being played, the fader positions, the player's
// settings, and saving them in this browser.
//
// Saves go in localStorage under flarestack.* only (src/game/save/moved.ts also reads the old doghouse.* names once, to bring Doghouse saves over) (never touch another key).
// A tour resumes where it stopped, with no rewinding (Kelbo, 17 Dec 2026):
// it autosaves as it runs, so reloading can't undo a bad call.

import { forgetSavedWells, useSavedWell, type RigId } from '../sim/data';
import { ASSISTS, NO_ASSISTS, setAssists, type Assists } from '../sim/assists';
import { createTour, getWell, kickReport, rigOf, type Inputs, type TourState } from '../sim/tour';
import { feedFtPerSec, releaseFor } from '../sim/hookload';
import { hasKit } from '../sim/kit';
import { buyKit, buyRig, crewHires, crewStarsFor, finishWell, hireCrew, newCareer, quitPad, RANKS, takePad, wellForOffer, type Career, type CareerChange, type Offer, type ShopRefusal, type UpgradeId } from './career';
import { settle } from './economy';
import { makePlan, type PlanChoices } from '../sim/plan';
import { CURRENT_VERSION, fromLocalRecord, migrate, type SaveData } from './save/migrations';
import type { Speed } from '../sim/clock';
import type { Units } from '../ui/format';
import { DEFAULT_VOLUMES, type Volumes } from '../audio/synth';
import { DEFAULT_GRAPHICS, cleanGraphics, type Graphics } from '../render/tiers';
import type { GaugeId } from '../ui/view';
import { createGuide, type GuideState } from './guide';
import { createTips, lessonFaders, type TipState } from './tips';
import { isSlotNo, type SlotNo } from './save/slots';

export type FaderId = 'wob' | 'rotary' | 'pumps' | 'mud' | 'choke';
export type View = 'rig' | 'hole' | 'kill';
/**
 * What drives weight on bit in the landscape cab (Kelbo, 18 Dec 2026): the
 * brake handle, or the weight fader as in portrait. A rig with the
 * autodriller holds the weight for you either way.
 */
export type WeightControl = 'brake' | 'fader';

/**
 * The wells a tour can start on, in menu order: the guided first tour (where
 * every new player starts), the Relief driller's three lesson wells, and the
 * practice well. Each well done moves Next well on to the one after it.
 */
export const WELL_CHOICES = ['first', 'cleanHole', 'bitTrip', 'losses', 'practice'] as const;
export type WellChoice = (typeof WELL_CHOICES)[number];

/** Fader positions, 0 (bottom) to 1 (top). */
export type FaderPositions = Record<FaderId, number>;

export interface Settings {
  units: Units;
  speed: Speed;
  view: View;
  gauge: GaugeId;
  /** Volume sliders on the pause card: alarms, radio, machinery (0 off to 1 full). */
  sound: Volumes;
  /** How the cab window draws the rig, and how often (pause card). */
  graphics: Graphics;
  /** The well the next tour starts on (the pause card's Next well choice). */
  well: WellChoice;
  /** The assists that are on (plan v2.1, Assists): set when a career starts, changeable any time. */
  assists: Assists;
  /** Weight on bit in the landscape cab: the brake handle (the default) or the fader. */
  weight: WeightControl;
}

export interface Session {
  tour: TourState;
  /** The career the tour belongs to, or null for free play (guided, practice and tutorial wells). */
  career: Career | null;
  faders: FaderPositions;
  settings: Settings;
  /** The toolpush's guided moments, on the guided well only. */
  guide: GuideState | null;
  /** The toolpush's tips on every other well (src/game/tips.ts). Not saved. */
  tips: TipState | null;
  /** Set for a test scene (src/game/scenes.ts): nothing is saved. */
  scene?: string;
  /**
   * True while the landscape cab is on screen (src/ui/layout.ts). Not saved:
   * it follows the phone's shape.
   */
  cab?: boolean;
  /**
   * The brake handle, 0 (set) to 1 (fully off). Not saved: a loaded tour, or
   * a turn into the cab, sets the handle to hold the bit where it is
   * (handleToMatch).
   */
  brake?: number;
  /**
   * True while the plan screen is up, before spud: the clock doesn't run.
   * Not saved; a tour that hasn't started yet opens on the plan screen again.
   */
  planning?: boolean;
  /**
   * The kill sheet the player filled in that checked out, by the time the
   * toolpush made it (KillSheet.atSeconds). Not saved: after a reload the
   * player checks their sheet again, unless the kill has started.
   */
  sheetChecked?: number;
}

/** The tour being played: written on every autosave (localStorage finishes before the page closes). */
export const TOUR_KEY = 'flarestack.tour.v1';
const SETTINGS_KEY = 'flarestack.settings.v1';
/** Which save slot (1 to 3) the tour being played belongs to. */
export const ACTIVE_SLOT_KEY = 'flarestack.slots.v1';

const DEFAULT_SETTINGS: Settings = {
  units: 'oilfield',
  speed: 'normal',
  view: 'rig',
  gauge: 'ecd',
  sound: { ...DEFAULT_VOLUMES },
  graphics: { ...DEFAULT_GRAPHICS },
  // A new player starts on the guided first tour (plan v2).
  well: 'first',
  assists: { ...NO_ASSISTS },
  weight: 'brake',
};

/** Kick's usual drilling settings, as fader positions on the starter rig. */
function startingFaders(tour: TourState): FaderPositions {
  const well = getWell(tour.wellId);
  const rig = rigOf(tour);
  // A lesson well may start a fader where the lesson needs it (tuning/tutorial.json).
  const lesson = lessonFaders(well.tutorial?.lesson);
  return {
    wob: toPosition(lesson.wobKlb ?? 35, rig.wobKlb),
    rotary: toPosition(170, rig.rpm),
    pumps: toPosition(lesson.gpm ?? 850, rig.gpm),
    mud: toPosition(well.startMudPpg, rig.mudPpg),
    choke: 0,
  };
}

/**
 * True when the brake handle drives weight on bit: in the landscape cab, with
 * the brake chosen, on a rig without the autodriller (which holds the weight
 * at the fader's setting, as the portrait fader does).
 */
export function brakeInCharge(session: Session): boolean {
  return !!session.cab && session.settings.weight === 'brake' && !hasKit(session.tour.kit, 'autodriller');
}

/**
 * Puts the brake handle where it holds the bit as it is: feeding at today's
 * drilling rate while drilling on bottom, set otherwise. Called when the
 * brake takes over (a turn into the cab, a loaded tour), so the weight
 * doesn't jump.
 */
export function handleToMatch(session: Session): void {
  const live = session.tour.live;
  const drilling = session.tour.mode === 'drilling' && live.wobKlb > 0 && live.ropFtHr > 0;
  session.brake = drilling ? releaseFor(live.ropFtHr / 3600) : 0;
}

/** The brake handle's feed rate now, ft/hr (0 with the brake set). */
export function brakeFeedFtHr(session: Session): number {
  return feedFtPerSec(session.brake ?? 0) * 3600;
}

/**
 * True when the player fills in the kill sheet themselves: a career tour at
 * Senior driller or above, without the Kill coach assist (plan v2: "filled
 * in by the player from Senior driller"; the assist fills it in again).
 */
export function sheetDuty(session: Session): boolean {
  const career = session.career;
  if (!career || session.tour.assists.killCoach) return false;
  return RANKS.indexOf(career.rank) >= RANKS.indexOf('senior');
}

/**
 * The state of the player's own kill sheet now: 'none' when there's nothing
 * for them to fill in (no duty, no sheet for this shut-in, or the kill has
 * already started), 'open' while it waits to check out, 'checked' once it has.
 */
export function sheetState(session: Session): 'none' | 'open' | 'checked' {
  const tour = session.tour;
  const sheet = tour.killSheet;
  if (!sheetDuty(session) || tour.mode !== 'shutIn' || !sheet || sheet.atSeconds < tour.shutIn.startedAt || tour.kill) return 'none';
  return session.sheetChecked === sheet.atSeconds ? 'checked' : 'open';
}

/** Fader positions turned into the sim's inputs, in real units. */
export function inputsFrom(session: Session): Inputs {
  const rig = rigOf(session.tour);
  const p = session.faders;
  const brake = brakeInCharge(session) ? { brakeRelease: session.brake ?? 0 } : {};
  const duty = sheetDuty(session);
  // The pumps stay off until the player's own kill sheet checks out (rules
  // page COLDSPRING.md, section 6): the kill starts when they come up.
  const held = duty && sheetState(session) === 'open';
  return {
    ...brake,
    ...(duty ? { sheetYours: true } : {}),
    wobKlb: Math.round(fromPosition(p.wob, rig.wobKlb)),
    rpm: Math.round(fromPosition(p.rotary, rig.rpm) / 5) * 5,
    gpm: held ? 0 : Math.round(fromPosition(p.pumps, rig.gpm) / 10) * 10,
    mudTargetPpg: Math.round(fromPosition(p.mud, rig.mudPpg) * 10) / 10,
    // Half-percent steps: near shut, a 1% change swings casing pressure by
    // tens of psi, so the kill needs a finer hand than the other faders.
    chokeOpen: Math.round(p.choke * 200) / 200,
  };
}

/** Arrow-key steps for each fader, so one press is one sensible unit. */
export function faderSteps(session: Session): Record<FaderId, number> {
  const rig = rigOf(session.tour);
  return {
    wob: rig.wobKlb[1] - rig.wobKlb[0],
    rotary: (rig.rpm[1] - rig.rpm[0]) / 5,
    pumps: (rig.gpm[1] - rig.gpm[0]) / 10,
    mud: Math.round((rig.mudPpg[1] - rig.mudPpg[0]) * 10),
    choke: 200,
  };
}

/** Fader positions that give these inputs on the tour's rig (the reverse of inputsFrom). */
export function positionsFor(tour: TourState, inputs: Inputs): FaderPositions {
  const rig = rigOf(tour);
  const at = (value: number, range: [number, number]): number => Math.min(1, Math.max(0, toPosition(value, range)));
  return {
    wob: at(inputs.wobKlb, rig.wobKlb),
    rotary: at(inputs.rpm, rig.rpm),
    pumps: at(inputs.gpm, rig.gpm),
    mud: at(inputs.mudTargetPpg, rig.mudPpg),
    choke: inputs.chokeOpen,
  };
}

/** A fresh seed for a new well. Randomness for seeds lives here, never in the sim. */
function newSeed(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36)).join('');
}

/** A free-play tour on the well picked in settings (no career). */
export function newTour(settings: Settings = loadSettings()): Session {
  forgetSavedWells(); // a new tour runs on today's well files
  const tour = createTour(settings.well, newSeed());
  setAssists(tour, settings.assists);
  const guide = createGuide(tour);
  return { tour, career: null, faders: startingFaders(tour), settings, guide, tips: createTips(tour), planning: needsPlan(tour, guide) };
}

// ------------------------------------------------------------- the career

/**
 * Starts a new career on this session (the tour on screen stays until the
 * player takes a well off the job board).
 */
export function startCareer(session: Session, seed: string = newSeed()): Career {
  session.career = newCareer(seed);
  return session.career;
}

/**
 * Takes a well off the job board: the offer's well on Sundog's rig with the
 * kit Sundog owns, opening on the plan screen. Kit bought during a well
 * goes on the rig for the next one.
 */
export function takeOffer(session: Session, offer: Offer): void {
  const career = session.career;
  if (!career) throw new Error('takeOffer needs a career');
  forgetSavedWells();
  const well = wellForOffer(career, offer);
  useSavedWell(well);
  // A pad's first well takes the whole pad.
  session.career = takePad(career, offer);
  const tour = createTour(well.id, newSeed(), undefined, career.upgrades, crewStarsFor(career));
  setAssists(tour, session.settings.assists);
  session.tour = tour;
  session.guide = null;
  session.faders = startingFaders(tour);
  session.tips = createTips(tour);
  session.planning = true;
}

/**
 * Pays the finished well into the career, once: null if there is no career,
 * the well is still being drilled, or it has been paid already.
 */
export function payCareerWell(session: Session): CareerChange | null {
  const { career, tour } = session;
  if (!career || (tour.mode !== 'done' && tour.mode !== 'lost')) return null;
  if (career.log.some((w) => w.wellId === tour.wellId)) return null;
  const change = finishWell(career, {
    wellId: tour.wellId,
    settlement: settle(tour),
    kicksKilledCleanly: kickReport(tour).filter((k) => k.grade === 'good').length,
    nearMisses: tour.crew.incidents.filter((i) => i.kind === 'nearMiss').length,
    recordables: tour.crew.incidents.filter((i) => i.kind === 'recordable').length,
    lostTime: tour.crew.incidents.filter((i) => i.kind === 'lostTime').length,
    assisted: tour.assistedEver,
  });
  session.career = change.career;
  return change;
}

/** Walks away from the pad part-way (between wells): its other wells go, with some reputation. */
export function quitPadFor(session: Session): void {
  if (session.career) session.career = quitPad(session.career);
}

/** Hires crew `index` off the Crew card: it works from the next well. */
export function hireCrewFor(session: Session, index: number): void {
  const career = session.career;
  const hire = career ? crewHires(career)[index] : undefined;
  if (career && hire) session.career = hireCrew(career, hire);
}

/** Buys an upgrade for the career (it goes on the rig from the next well). */
export function buyKitFor(session: Session, id: UpgradeId, secondHand: boolean): ShopRefusal | null {
  if (!session.career) return 'money';
  const out = buyKit(session.career, id, secondHand);
  if (typeof out === 'string') return out;
  session.career = out;
  return null;
}

/** Moves the career to another rig (from the next well). */
export function buyRigFor(session: Session, rig: RigId): ShopRefusal | null {
  if (!session.career) return 'money';
  const out = buyRig(session.career, rig);
  if (typeof out === 'string') return out;
  session.career = out;
  return null;
}

/**
 * A tour opens on the plan screen until it starts. The guided first tour
 * skips it: the toolpush has already planned that well, so a new player is
 * drilling straight away.
 */
function needsPlan(tour: TourState, guide: GuideState | null): boolean {
  return guide === null && tour.seconds === 0;
}

/**
 * Spud: the tour starts again on the player's plan, from the same seed, so
 * the rock is the same rock the plan screen was showing the forecast for.
 */
export function spud(session: Session, choices: PlanChoices): void {
  const { wellId, seed, kit, assists, assistedEver, crew } = session.tour;
  session.tour = createTour(wellId, seed, makePlan(getWell(wellId), choices), kit, crew.stars);
  session.tour.assistedEver = assistedEver;
  setAssists(session.tour, assists);
  session.faders = startingFaders(session.tour);
  session.tips = createTips(session.tour);
  session.planning = false;
}

/** The saved session if there is one that still fits this version, or a new one. */
/** The tour being played, from this browser's last autosave, or null if there's none that loads. */
export function loadWorkingSave(): SaveData | null {
  const saved = read<unknown>(TOUR_KEY);
  if (saved === null) return null;
  try {
    // 0.2.0.0 kept { tour, faders, guide } with no version or well of its own.
    const raw = typeof saved === 'object' && 'version' in saved ? saved : fromLocalRecord(saved);
    return migrate(raw);
  } catch (err) {
    console.warn('Flare Stack: the saved tour could not be read; starting a new one', err);
    return null;
  }
}

export function loadSession(): Session {
  const settings = loadSettings();
  const save = loadWorkingSave();
  return save ? sessionFromSave(save, settings) : newTour(settings);
}

/** The slot the tour being played belongs to (slot 1 for a save from before slots). */
export function activeSlot(): SlotNo {
  const active = read<{ active?: unknown }>(ACTIVE_SLOT_KEY)?.active;
  return isSlotNo(active) ? active : 1;
}

export function setActiveSlot(slot: SlotNo): void {
  write(ACTIVE_SLOT_KEY, { active: slot });
}

// Set when another tab has saved a newer copy of the tour: this tab stops
// writing, so its older copy never lands on top (main.ts offers to load it).
let held = false;

/** Stops (or restarts) every save from this tab. */
export function holdSaves(on: boolean): void {
  held = on;
}

/** What a save keeps of a session: the tour, faders, guide and the well itself. */
export function toSave(session: Session): SaveData {
  return {
    version: CURRENT_VERSION,
    tour: session.tour,
    faders: session.faders,
    guide: session.guide,
    well: getWell(session.tour.wellId),
    career: session.career,
  };
}

/** A session from a loaded save: the tour runs on the save's own copy of its well. */
export function sessionFromSave(save: SaveData, settings: Settings): Session {
  useSavedWell(save.well);
  const guide = save.guide ?? createGuide(save.tour);
  // The settings are where the assists live: a loaded tour takes them.
  setAssists(save.tour, settings.assists);
  return { tour: save.tour, career: save.career, faders: save.faders, settings, guide, tips: createTips(save.tour), planning: needsPlan(save.tour, guide) };
}

export function saveSession(session: Session): void {
  if (session.scene || held) return; // a test scene never touches the player's save
  write(TOUR_KEY, toSave(session));
  write(SETTINGS_KEY, session.settings);
}

export function loadSettings(): Settings {
  const saved = read<Partial<Settings>>(SETTINGS_KEY) ?? {};
  // Settings saved before a slider existed take its default; junk becomes the default too.
  const sound = { ...DEFAULT_VOLUMES };
  for (const bus of Object.keys(sound) as (keyof Volumes)[]) {
    const v = saved.sound?.[bus];
    if (typeof v === 'number' && v >= 0 && v <= 1) sound[bus] = v;
  }
  // Graphics the same way, field by field (src/render/tiers.ts).
  const graphics = cleanGraphics(saved.graphics);
  // A well that no longer exists (or junk) falls back to the guided tour.
  const well = WELL_CHOICES.includes(saved.well as WellChoice) ? (saved.well as WellChoice) : DEFAULT_SETTINGS.well;
  // Assists the same way: an unknown or missing one is off.
  const assists = { ...NO_ASSISTS };
  for (const id of ASSISTS) assists[id] = saved.assists?.[id] === true;
  const weight: WeightControl = saved.weight === 'fader' ? 'fader' : 'brake';
  return { ...DEFAULT_SETTINGS, ...saved, sound, graphics, well, assists, weight };
}

// localStorage can be full, blocked (private mode) or hold junk. The game
// carries on without saving rather than crash.
function read<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not saved this time; the next autosave tries again.
  }
}

function toPosition(value: number, [lo, hi]: [number, number]): number {
  return (value - lo) / (hi - lo);
}

function fromPosition(position: number, [lo, hi]: [number, number]): number {
  return lo + (hi - lo) * Math.min(1, Math.max(0, position));
}
