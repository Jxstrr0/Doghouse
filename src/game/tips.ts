// The toolpush's tips (plan v2, Teaching and assists): "At Relief driller,
// three more short wells each teach one thing: hole cleaning and the pumps,
// bit wear and trips, losses. The toolpush stays on the radio with hints
// that fade as the player shows they know."
//
// A tip has a sign (the trouble showing on the tour), the right response,
// and the control it points at. When the sign appears the toolpush says the
// tip on the radio strip, in full the first time, then a short line, then
// not at all once the player has answered it well twice. A sign left
// unanswered brings the tip back a step. The lesson wells also open with a
// line that sets the scene.
//
// Unlike the guided first tour, tips never stop the clock. This file only
// reads the tour; how well the player knows each tip is kept for the player
// (localStorage doghouse.tips.v1), not the save, because what a player has
// learned carries over to a new career.

import { annularVelocityFtMin } from '../sim/drilling';
import { RIGS, type Lesson } from '../sim/data';
import { dragPct, getWell, type TourState } from '../sim/tour';
import alarms from '../data/tuning/alarms.json';
import drilling from '../data/tuning/drilling.json';
import tuning from '../data/tuning/tutorial.json';

export const TIPS = ['lowFlow', 'dirtyHole', 'bitBounce', 'bitWorn', 'losses'] as const;
export type TipId = (typeof TIPS)[number];

/** The control a tip rings, as the screen knows it. */
export type TipTarget = 'pumps' | 'wob' | 'bitTrip';

export const TIP_TARGET: Record<TipId, TipTarget> = {
  lowFlow: 'pumps',
  dirtyHole: 'wob',
  bitBounce: 'wob',
  bitWorn: 'bitTrip',
  losses: 'pumps',
};

export type TipLevel = 'full' | 'short';

/** What the player has shown they know, per tip. */
export type TipMemory = Partial<Record<TipId, { handled: number }>>;

/** A tip in play on this tour. */
interface Open {
  id: TipId;
  /** Game second the sign appeared. */
  since: number;
  /** How the toolpush said it, or null if the toolpush kept quiet (the player knows it). */
  level: TipLevel | null;
  /** Pump rate when the sign appeared (the losses tip wants it eased). */
  gpm: number;
  /** The player answered it in time. */
  answered: boolean;
}

export interface TipState {
  /** The lesson well's opening line, for the tour's first minutes. */
  intro: Lesson | null;
  open: Open[];
}

/** The line on the radio strip, if a tip is on. */
export interface TipShowing {
  key: string;
  target: TipTarget | null;
}

/** Fresh tips for a tour: the guided first tour has its own guide instead. */
export function createTips(tour: TourState): TipState | null {
  const well = getWell(tour.wellId);
  if (well.guide) return null;
  return { intro: well.tutorial?.lesson ?? null, open: [] };
}

/** The pump rate that lifts cuttings in this hole (annular velocity at the minimum). */
function cleaningGpm(tour: TourState): number {
  const rig = RIGS[getWell(tour.wellId).rig];
  return drilling.hole.minAnnularVelocityFtMin / annularVelocityFtMin(1, rig);
}

const drillingNow = (tour: TourState): boolean => tour.mode === 'drilling';

/** Whether a tip's sign is on the tour now. */
function sign(id: TipId, tour: TourState): boolean {
  const live = tour.live;
  switch (id) {
    case 'lowFlow':
      return drillingNow(tour) && (live.gpm > 0 || live.wobKlb > 0) && live.gpm < cleaningGpm(tour);
    case 'dirtyHole':
      // The hole stays dirty through a connection, so the tip stays open too.
      return (drillingNow(tour) || tour.mode === 'connection') && dragPct(tour) >= alarms.drag.warnPct;
    case 'bitBounce':
      return drillingNow(tour) && live.bitBouncing;
    case 'bitWorn':
      // Open until the trip brings a new bit (the trip itself is the answer).
      return tour.bit.lifePct <= drilling.calls.bitPct;
    case 'losses':
      return live.lossBblMin * 60 >= tuning.lossBblPerHour;
  }
}

/** Whether the player is doing the right thing about it. */
function answering(open: Open, tour: TourState): boolean {
  const live = tour.live;
  switch (open.id) {
    case 'lowFlow':
      return live.gpm >= cleaningGpm(tour);
    case 'dirtyHole':
      // Off bottom, circulating fast enough, pipe turning: cleaning the hole.
      return drillingNow(tour) && live.wobKlb === 0 && live.rpm > 0 && live.gpm >= cleaningGpm(tour);
    case 'bitBounce':
      return drillingNow(tour) && !live.bitBouncing;
    case 'bitWorn':
      return tour.mode === 'trip';
    case 'losses':
      return live.gpm < open.gpm || tour.mud.targetPpg < tour.mud.ppg - 0.05;
  }
}

/** How the toolpush says a tip, given what the player knows. */
export function tipLevel(memory: TipMemory, id: TipId): TipLevel | null {
  const handled = memory[id]?.handled ?? 0;
  if (handled >= tuning.silentAt) return null;
  return handled < tuning.fullUnder ? 'full' : 'short';
}

function remember(memory: TipMemory, id: TipId, change: number): void {
  const handled = Math.min(tuning.maxHandled, Math.max(0, (memory[id]?.handled ?? 0) + change));
  memory[id] = { handled };
}

/**
 * Moves the tips on after a step: opens a tip when its sign appears, marks
 * it answered when the player does the right thing in time, and closes it
 * when the sign clears. Returns true when the memory changed (save it).
 */
export function updateTips(tips: TipState, tour: TourState, memory: TipMemory): boolean {
  let changed = false;
  const now = tour.seconds;
  // The opening line has the strip to itself for the first introMinutes.
  if (tips.intro && now > tuning.introMinutes * 60) tips.intro = null;
  for (const id of TIPS) {
    const on = sign(id, tour);
    const open = tips.open.find((o) => o.id === id);
    if (on && !open) {
      tips.open.push({ id, since: now, level: tipLevel(memory, id), gpm: tour.live.gpm, answered: false });
      continue;
    }
    if (!open) continue;
    if (!open.answered && answering(open, tour) && now - open.since <= tuning.respondMinutes * 60) {
      open.answered = true;
      remember(memory, id, 1);
      changed = true;
    }
    const late = now - open.since > tuning.respondMinutes * 60;
    if (!on || (late && !open.answered)) {
      if (!open.answered && late) {
        remember(memory, id, -1);
        changed = true;
      }
      // Closed: a sign that stays on after an unanswered tip doesn't nag again
      // until it clears and comes back.
      if (!on) tips.open = tips.open.filter((o) => o !== open);
      else open.answered = true;
    }
  }
  return changed;
}

/**
 * The tip on the radio strip now, if any: the first still worth saying, in
 * TIPS order when two signs come together (pumps before the dirty hole they
 * cause).
 */
export function showingTip(tips: TipState | null, tour: TourState): TipShowing | null {
  if (!tips) return null;
  if (tips.intro) return { key: `tip.intro.${tips.intro}`, target: null };
  const now = tour.seconds;
  const open = [...tips.open].sort((a, b) => a.since - b.since || TIPS.indexOf(a.id) - TIPS.indexOf(b.id));
  for (const o of open) {
    if (o.level && !o.answered && now - o.since <= tuning.showMinutes * 60) {
      return { key: `tip.${o.id}.${o.level}`, target: o.level === 'full' ? TIP_TARGET[o.id] : null };
    }
  }
  return null;
}

// --- The player's memory of tips (localStorage, not the save) -----------------

export const TIPS_KEY = 'doghouse.tips.v1';

/** What the player knows, from storage; anything unreadable counts as new. */
export function loadTipMemory(storage: Pick<Storage, 'getItem'> | null): TipMemory {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(TIPS_KEY) ?? '{}');
    const out: TipMemory = {};
    if (raw && typeof raw === 'object') {
      for (const id of TIPS) {
        const handled = (raw as Record<string, { handled?: unknown }>)[id]?.handled;
        if (typeof handled === 'number' && Number.isFinite(handled)) {
          out[id] = { handled: Math.min(tuning.maxHandled, Math.max(0, Math.round(handled))) };
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveTipMemory(storage: Pick<Storage, 'setItem'> | null, memory: TipMemory): void {
  try {
    storage?.setItem(TIPS_KEY, JSON.stringify(memory));
  } catch {
    // Storage full or blocked: tips just start over next time.
  }
}

/** Where the faders start on a lesson well, in real units, if the lesson sets any. */
export function lessonFaders(lesson: Lesson | undefined): { gpm?: number; wobKlb?: number } {
  if (!lesson) return {};
  return (tuning.startFaders as Partial<Record<Lesson, { gpm?: number; wobKlb?: number }>>)[lesson] ?? {};
}
