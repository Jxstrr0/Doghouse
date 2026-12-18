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
  /** The newest call's string key (radio.stopWork), so incidents can be heard as such. */
  radioKey: string | null;
  mode: Mode;
}

/** The recorded machinery files in packs/machinery/ (loops, then one-shots). */
export const MACHINERY_FILES = ['engine', 'pump', 'rotary', 'slips', 'clank'] as const;

/** Calls that mean someone got hurt: the rig goes quiet for a beat first (plan v2.1). */
export const INCIDENT_KEYS: readonly string[] = ['radio.recordable', 'radio.stopWork'];

export type Cue =
  | { kind: 'lampWarn'; lamp: LampId } // a lamp turned amber
  | { kind: 'lampDanger'; lamp: LampId } // a lamp turned red: the horn
  | { kind: 'h2sSiren' } // H2S went red: the sour gas siren, not the horn
  | { kind: 'allClear' } // the last warning or danger lamp went dark
  | { kind: 'radio'; urgency: Urgency; line: string | null } // someone keyed the radio, and maybe speaks
  | { kind: 'voice'; line: string } // a recorded line that is not a radio call (the company man on cost)
  | { kind: 'bopClose' } // shut in
  | { kind: 'bopOpen' } // opened up again
  | { kind: 'wellLost' } // a blowout
  | { kind: 'incident' } // someone got hurt: machinery drops away, the radio waits a beat
  | { kind: 'slipsIn' } // a connection starts: slips set, the stand stabbed
  | { kind: 'slipsOut' }; // the connection is made: slips pulled, back to drilling

export function snapshot(state: TourState): SoundSnapshot {
  const call = latest(state.radio);
  return {
    lamps: lamps(state),
    radioId: call?.id ?? 0,
    radioUrgency: call?.urgency ?? 'info',
    radioLine: call ? voiceLineFor(call) : null,
    radioKey: call?.key ?? null,
    mode: state.mode,
  };
}

const lit = (level: LampLevel): boolean => level === 'warn' || level === 'danger';

/** True while any lamp is red (the horn repeats quietly while this holds). */
export function dangerLit(snap: SoundSnapshot): boolean {
  return LAMPS.some((id) => snap.lamps[id] === 'danger');
}

/** True while H2S is the only red lamp: the quiet reminder is the siren, not the horn. */
export function sirenOnly(snap: SoundSnapshot): boolean {
  return snap.lamps.h2s === 'danger' && LAMPS.every((id) => id === 'h2s' || snap.lamps[id] !== 'danger');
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
  if (next.mode === 'connection' && prev.mode !== 'connection') cues.push({ kind: 'slipsIn' });
  if (prev.mode === 'connection' && next.mode !== 'connection' && next.mode !== 'lost') cues.push({ kind: 'slipsOut' });

  // Lamps getting worse. One horn covers several lamps going red together,
  // and a horn makes an amber chime in the same frame unneeded. H2S going
  // red has its own sound, the siren that sends the crew for their air
  // (docs/rules/COLDSPRING.md, section 7), and the horn still sounds if
  // another lamp goes red with it.
  let danger: LampId | null = null;
  let warn: LampId | null = null;
  let siren = false;
  for (const id of LAMPS) {
    const was = prev.lamps[id];
    const now = next.lamps[id];
    if (now === 'danger' && was !== 'danger') {
      if (id === 'h2s') siren = true;
      else danger ??= id;
    } else if (now === 'warn' && was !== 'warn' && was !== 'danger') warn ??= id;
  }
  if (next.mode !== 'lost') {
    if (siren) cues.push({ kind: 'h2sSiren' });
    if (danger) cues.push({ kind: 'lampDanger', lamp: danger });
    else if (warn && !siren) cues.push({ kind: 'lampWarn', lamp: warn });
  }

  // All clear: something was lit, now nothing is.
  const wasLit = LAMPS.some((id) => lit(prev.lamps[id]));
  const nowLit = LAMPS.some((id) => lit(next.lamps[id]));
  if (wasLit && !nowLit && next.mode !== 'lost' && next.mode !== 'done') cues.push({ kind: 'allClear' });

  // A new radio call. A lower id means a new tour started: no click for that.
  // Someone hurt: the quiet comes before the call.
  if (next.radioId > prev.radioId) {
    if (next.radioKey !== null && INCIDENT_KEYS.includes(next.radioKey)) cues.push({ kind: 'incident' });
    cues.push({ kind: 'radio', urgency: next.radioUrgency, line: next.radioLine });
  }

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
  /** Playback speeds for the recorded loops (1 = as recorded). */
  engineRate: number;
  pumpRate: number;
  rotaryRate: number;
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
  engineRate: 1,
  pumpRate: 1,
  rotaryRate: 1,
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
  const r = m.recorded;
  const pumpPulseHz = (strokesPerMin / 60) * m.pumpCylinders;
  return {
    engineHz: lerp(m.engineIdleHz, m.engineFullHz, load),
    engineLevel: lerp(m.engineIdleLevel, m.engineFullLevel, load),
    engineFilterHz: lerp(m.engineFilterIdleHz, m.engineFilterFullHz, load),
    pumpPulseHz,
    pumpLevel: gpm > 0 ? m.pumpLevel * (0.5 + 0.5 * pumpShare) : 0,
    rotaryHz: rpm * m.rotaryHzPerRpm,
    rotaryLevel: rpm > 0 ? m.rotaryLevel * (0.4 + 0.6 * rotaryShare) : 0,
    chokeLevel: shutIn ? m.chokeLevel * clamp01(state.live.flowOutBblMin / m.chokeFullBblMin) : 0,
    engineRate: lerp(r.engineRateIdle, r.engineRateFull, load),
    // The recording's own chuffs, sped up or slowed to the sim's strokes.
    pumpRate: pumpPulseHz > 0 ? Math.min(r.pumpRateMax, Math.max(r.pumpRateMin, pumpPulseHz / r.pumpChuffHz)) : 1,
    rotaryRate: lerp(r.rotaryRateSlow, r.rotaryRateFast, rotaryShare),
  };
}

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}
