// Sound cues from the sim's state (plan v2: sound comes from state changes).
//
// Each frame the game takes a small snapshot of what can be heard: the lamps,
// the newest radio call, the rig state. Comparing it with the last frame's
// snapshot gives the one-off cues (a lamp going red sounds the horn, a new
// call keys the radio, shutting in slams the BOP). The machinery hum is not a
// cue: it follows the live pump rate, rotary speed and choke flow all the time.
//
// Pure: reads the sim, changes nothing, no Web Audio. src/audio/synth.ts
// turns the cues and the hum into sound.

import t from '../data/tuning/audio.json';
import { lamps, LAMPS, type LampId, type LampLevel } from '../sim/alarms';
import { RIGS } from '../sim/data';
import { latest, type Urgency } from '../sim/radio';
import { getWell, type Mode, type TourState } from '../sim/tour';
import { voiceLineFor, voiceLineForEvent } from './voice';

/** What can be heard of the tour at one moment. */
export interface SoundSnapshot {
  lamps: Record<LampId, LampLevel>;
  /** The newest radio call's id (0 before the first call). */
  radioId: number;
  radioUrgency: Urgency;
  /** The recorded crew line for the newest call, if it has one (src/audio/voice.ts). */
  radioLine: string | null;
  mode: Mode;
}

export type Cue =
  | { kind: 'lampWarn'; lamp: LampId } // a lamp turned amber
  | { kind: 'lampDanger'; lamp: LampId } // a lamp turned red: the horn
  | { kind: 'allClear' } // the last warning or danger lamp went dark
  | { kind: 'radio'; urgency: Urgency; line: string | null } // someone keyed the radio, and maybe speaks
  | { kind: 'voice'; line: string } // a recorded line that is not a radio call (the company man on cost)
  | { kind: 'bopClose' } // shut in
  | { kind: 'bopOpen' } // opened up again
  | { kind: 'wellLost' }; // a blowout

export function snapshot(state: TourState): SoundSnapshot {
  const call = latest(state.radio);
  return {
    lamps: lamps(state),
    radioId: call?.id ?? 0,
    radioUrgency: call?.urgency ?? 'info',
    radioLine: call ? voiceLineFor(call) : null,
    mode: state.mode,
  };
}

const lit = (level: LampLevel): boolean => level === 'warn' || level === 'danger';

/** True while any lamp is red (the horn repeats quietly while this holds). */
export function dangerLit(snap: SoundSnapshot): boolean {
  return LAMPS.some((id) => snap.lamps[id] === 'danger');
}

/**
 * The one-off cues between two snapshots, in the order they should sound.
 * With no earlier snapshot (a tour just loaded) nothing sounds: a resumed
 * tour doesn't open with a horn for a lamp that was already lit.
 */
export function cuesBetween(prev: SoundSnapshot | null, next: SoundSnapshot): Cue[] {
  if (!prev) return [];
  const cues: Cue[] = [];

  if (next.mode === 'lost' && prev.mode !== 'lost') cues.push({ kind: 'wellLost' });
  if (next.mode === 'shutIn' && prev.mode !== 'shutIn') cues.push({ kind: 'bopClose' });
  if (prev.mode === 'shutIn' && next.mode !== 'shutIn' && next.mode !== 'lost') cues.push({ kind: 'bopOpen' });

  // Lamps getting worse. One horn covers several lamps going red together,
  // and a horn makes an amber chime in the same frame unneeded.
  let danger: LampId | null = null;
  let warn: LampId | null = null;
  for (const id of LAMPS) {
    const was = prev.lamps[id];
    const now = next.lamps[id];
    if (now === 'danger' && was !== 'danger') danger ??= id;
    else if (now === 'warn' && was !== 'warn' && was !== 'danger') warn ??= id;
  }
  if (danger && next.mode !== 'lost') cues.push({ kind: 'lampDanger', lamp: danger });
  else if (warn && next.mode !== 'lost') cues.push({ kind: 'lampWarn', lamp: warn });

  // All clear: something was lit, now nothing is.
  const wasLit = LAMPS.some((id) => lit(prev.lamps[id]));
  const nowLit = LAMPS.some((id) => lit(next.lamps[id]));
  if (wasLit && !nowLit && next.mode !== 'lost' && next.mode !== 'done') cues.push({ kind: 'allClear' });

  // A new radio call. A lower id means a new tour started: no click for that.
  if (next.radioId > prev.radioId) cues.push({ kind: 'radio', urgency: next.radioUrgency, line: next.radioLine });

  // The company man calls when the spend gets near the budget, and again
  // when it goes over (the COST lamp, amber then red).
  if (next.mode !== 'lost' && next.lamps.cost !== prev.lamps.cost) {
    const event = next.lamps.cost === 'danger' ? 'costDanger' : next.lamps.cost === 'warn' && prev.lamps.cost !== 'danger' ? 'costWarn' : null;
    const line = event ? voiceLineForEvent(event) : null;
    if (line) cues.push({ kind: 'voice', line });
  }
  return cues;
}

/** What the machinery hum should be doing now: pitches in Hz, levels 0 to 1. */
export interface Machinery {
  /** The diesel's firing note. */
  engineHz: number;
  engineLevel: number;
  /** How far the engine's filter opens, Hz (a working engine sounds brighter). */
  engineFilterHz: number;
  /** Mud pump chuffs a second (every piston stroke). */
  pumpPulseHz: number;
  pumpLevel: number;
  /** The rotary's whine. */
  rotaryHz: number;
  rotaryLevel: number;
  /** Hiss of fluid through the choke while shut in. */
  chokeLevel: number;
}

const SILENT: Machinery = {
  engineHz: 0,
  engineLevel: 0,
  engineFilterHz: 0,
  pumpPulseHz: 0,
  pumpLevel: 0,
  rotaryHz: 0,
  rotaryLevel: 0,
  chokeLevel: 0,
};

/**
 * The hum for this moment. It follows what the rig is actually doing (the
 * live values after the rig state has its say, so a connection really goes
 * quiet), not where the faders are.
 */
export function machinery(state: TourState): Machinery {
  // Handed over or lost: the rig is shut down.
  if (state.mode === 'done' || state.mode === 'lost') return { ...SILENT };
  const m = t.machinery;
  const rig = RIGS[getWell(state.wellId).rig];
  const { gpm, rpm } = state.live;
  const pumpShare = clamp01(gpm / rig.gpm[1]);
  const rotaryShare = clamp01(rpm / rig.rpm[1]);
  // Engine load: the pumps take most of the power, the rotary the rest.
  const load = m.pumpLoadShare * pumpShare + (1 - m.pumpLoadShare) * rotaryShare;
  // The sim's own pump strokes a minute (the number on the kill sheet); each
  // stroke of a triplex pump is three chuffs.
  const strokesPerMin = state.live.spm;
  const shutIn = state.mode === 'shutIn';
  return {
    engineHz: lerp(m.engineIdleHz, m.engineFullHz, load),
    engineLevel: lerp(m.engineIdleLevel, m.engineFullLevel, load),
    engineFilterHz: lerp(m.engineFilterIdleHz, m.engineFilterFullHz, load),
    pumpPulseHz: (strokesPerMin / 60) * m.pumpCylinders,
    pumpLevel: gpm > 0 ? m.pumpLevel * (0.5 + 0.5 * pumpShare) : 0,
    rotaryHz: rpm * m.rotaryHzPerRpm,
    rotaryLevel: rpm > 0 ? m.rotaryLevel * (0.4 + 0.6 * rotaryShare) : 0,
    chokeLevel: shutIn ? m.chokeLevel * clamp01(state.live.flowOutBblMin / m.chokeFullBblMin) : 0,
  };
}

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}
