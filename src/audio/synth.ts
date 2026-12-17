// The game's sound, made live with Web Audio: no sound files, nothing to
// download, nothing to credit (plan v2: free synth sound in milestone 2, the
// way Late Checkout does it). Recorded machinery and voices replace layers of
// this at milestone 7.
//
//   alarms     the danger horn, amber lamp chimes, the all-clear note
//   radio      the click and static of someone keying the radio
//   machinery  the diesel, the mud pump's chuff, the rotary whine, the choke
//
// Each group has its own volume slider on the pause card. The cues come from
// src/audio/cues.ts, which reads the sim; this file only makes the noise.
//
// Browsers only allow sound after the player has touched the page, so
// nothing starts until the first tap or key press. Every number that shapes a
// sound is in src/data/tuning/audio.json.

import t from '../data/tuning/audio.json';
import type { TourState } from '../sim/tour';
import { cuesBetween, dangerLit, machinery, snapshot, type Cue, type SoundSnapshot } from './cues';

export type Bus = 'alarms' | 'radio' | 'machinery';

/** Slider positions, 0 (off) to 1 (full). */
export type Volumes = Record<Bus, number>;

export const DEFAULT_VOLUMES: Volumes = {
  alarms: t.volumes.alarms,
  radio: t.volumes.radio,
  machinery: t.volumes.machinery,
};

export interface Sound {
  /** Call once a frame with the tour as it now stands. */
  update(state: TourState, volumes: Volumes, paused: boolean): void;
  /** A new tour started: forget the old one, so it doesn't sound an all-clear. */
  reset(): void;
  /** A short sample of one group, so the player hears a slider's new level. */
  preview(bus: Bus, volumes: Volumes): void;
}

/** Sliders feel even when the level goes with the square of their position. */
const loudness = (v: number): number => Math.min(1, Math.max(0, v)) ** 2;

/** Everything that exists once the browser has allowed sound. */
interface Engine {
  ctx: AudioContext;
  buses: Record<Bus, GainNode>;
  noise: AudioBuffer;
  hum: Hum;
}

/** The machinery layers: long-running sources whose pitch and level follow the rig. */
interface Hum {
  engineOsc: OscillatorNode[];
  engineFilter: BiquadFilterNode;
  engineGain: GainNode;
  pumpPulse: OscillatorNode;
  pumpDepth: GainNode;
  rotaryOsc: OscillatorNode;
  rotaryGain: GainNode;
  chokeGain: GainNode;
}

export function createSound(): Sound {
  let engine: Engine | null = null;
  let prev: SoundSnapshot | null = null;
  let lastHornAt = -Infinity;
  let lastRadioAt = -Infinity;
  let lastHumAt = -Infinity;

  // The first touch or key press lets the browser start sound; later ones
  // wake it up again if the phone put it to sleep.
  const wake = (): void => {
    if (!engine) engine = start();
    else if (engine.ctx.state === 'suspended') void engine.ctx.resume().catch(() => undefined);
  };
  for (const type of ['pointerdown', 'keydown', 'touchend'] as const) {
    window.addEventListener(type, wake, { capture: true, passive: true });
  }
  // A hidden game makes no sound (and the game pauses itself too).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && engine?.ctx.state === 'running') {
      void engine.ctx.suspend().catch(() => undefined);
    }
  });

  function play(e: Engine, cue: Cue): void {
    const now = e.ctx.currentTime;
    switch (cue.kind) {
      case 'lampDanger':
        horn(e, now, t.horn.blasts, t.horn.blastSeconds, t.horn.level);
        lastHornAt = now;
        break;
      case 'lampWarn':
        chime(e, now, t.chime.warnHz, t.chime.level);
        break;
      case 'allClear':
        chime(e, now, t.chime.clearHz, t.chime.clearLevel);
        break;
      case 'radio':
        if (now - lastRadioAt < t.radio.minGapSeconds) break;
        lastRadioAt = now;
        radioClick(e, now, cue.urgency);
        break;
      case 'bopClose':
        thump(e, now);
        break;
      case 'bopOpen':
        hiss(e, now, 'alarms', t.bop.hissSeconds, t.bop.hissLevel, 'highpass', 1200);
        break;
      case 'wellLost':
        horn(e, now, 1, t.horn.lostSeconds, t.horn.level);
        lastHornAt = now;
        break;
    }
  }

  return {
    update(state, volumes, paused) {
      const snap = snapshot(state);
      if (paused) {
        // Nothing sounds under the pause cover, and the hum fades out. The
        // snapshot isn't kept, so whatever changed shows up on resume.
        if (engine && engine.ctx.currentTime - lastHumAt >= 0.1) {
          lastHumAt = engine.ctx.currentTime;
          setHum(engine, null, 0);
        }
        return;
      }
      const cues = cuesBetween(prev, snap);
      prev = snap;
      if (!engine) return;
      const e = engine;
      if (e.ctx.state === 'suspended') void e.ctx.resume().catch(() => undefined);
      setVolumes(e, volumes);
      for (const cue of cues) play(e, cue);
      // While any lamp stays red, the horn gives a quieter reminder now and then.
      if (dangerLit(snap) && state.mode !== 'lost' && e.ctx.currentTime - lastHornAt >= t.horn.repeatSeconds) {
        horn(e, e.ctx.currentTime, 1, t.horn.blastSeconds, t.horn.repeatLevel);
        lastHornAt = e.ctx.currentTime;
      }
      // The hum follows the rig ten times a second: plenty for the ear, and it
      // keeps Web Audio's list of scheduled changes short.
      if (e.ctx.currentTime - lastHumAt >= 0.1) {
        lastHumAt = e.ctx.currentTime;
        setHum(e, state, 1);
      }
    },
    reset() {
      prev = null;
      lastHornAt = -Infinity;
    },
    preview(bus, volumes) {
      wake();
      if (!engine) return;
      setVolumes(engine, volumes);
      const now = engine.ctx.currentTime;
      if (bus === 'alarms') chime(engine, now, t.chime.warnHz, t.chime.level);
      else if (bus === 'radio') radioClick(engine, now, 'info');
      // The machinery is heard as soon as play resumes.
    },
  };
}

/** Builds the sound graph. Returns null where the browser has no Web Audio. */
function start(): Engine | null {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();

  // Master: a gentle compressor keeps a horn over the hum from clipping.
  const master = ctx.createGain();
  master.gain.value = t.volumes.master;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 6;
  master.connect(limiter).connect(ctx.destination);
  const bus = (): GainNode => {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(master);
    return g;
  };
  const buses: Record<Bus, GainNode> = { alarms: bus(), radio: bus(), machinery: bus() };

  // Two seconds of white noise, looped wherever static or hiss is needed.
  // (Math.random is fine here: sound is not the sim.)
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  return { ctx, buses, noise, hum: startHum(ctx, buses.machinery, noise) };
}

function startHum(ctx: AudioContext, out: GainNode, noise: AudioBuffer): Hum {
  const m = t.machinery;
  // Diesel: two saw waves an octave apart, slightly out of tune, darkened by
  // a low-pass filter, with a slow wobble in level like a big engine.
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = m.engineFilterIdleHz;
  const engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineFilter.connect(engineGain).connect(out);
  const engineOsc = [1, 2.01].map((ratio) => {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = m.engineIdleHz * ratio;
    osc.connect(engineFilter);
    osc.start();
    return osc;
  });
  const wobble = ctx.createOscillator();
  wobble.frequency.value = 5.5;
  const wobbleDepth = ctx.createGain();
  wobbleDepth.gain.value = 0.03;
  wobble.connect(wobbleDepth).connect(engineGain.gain);
  wobble.start();

  // Mud pump: band-passed noise, opened once per piston stroke. A saw wave
  // at the stroke rate, bent into a sharp attack and a slow decay, drives
  // the level: a chuff, chuff, chuff that speeds up with the pump rate.
  const pumpNoise = loop(ctx, noise, 0);
  const pumpFilter = ctx.createBiquadFilter();
  pumpFilter.type = 'bandpass';
  pumpFilter.frequency.value = m.pumpBandHz;
  pumpFilter.Q.value = 0.8;
  const pumpGain = ctx.createGain();
  pumpGain.gain.value = 0;
  pumpNoise.connect(pumpFilter).connect(pumpGain).connect(out);
  const pumpPulse = ctx.createOscillator();
  pumpPulse.type = 'sawtooth';
  pumpPulse.frequency.value = 0.01;
  const shape = ctx.createWaveShaper();
  const curve = new Float32Array(256);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1; // the saw's ramp, -1 to 1
    curve[i] = ((1 - x) / 2) ** 3; // loud just after it resets, fading to nothing
  }
  shape.curve = curve;
  const pumpDepth = ctx.createGain();
  pumpDepth.gain.value = 0;
  pumpPulse.connect(shape).connect(pumpDepth).connect(pumpGain.gain);
  pumpPulse.start();

  // Rotary: a soft triangle whine with a little waver.
  const rotaryOsc = ctx.createOscillator();
  rotaryOsc.type = 'triangle';
  rotaryOsc.frequency.value = 1;
  const rotaryGain = ctx.createGain();
  rotaryGain.gain.value = 0;
  rotaryOsc.connect(rotaryGain).connect(out);
  const waver = ctx.createOscillator();
  waver.frequency.value = 4;
  const waverDepth = ctx.createGain();
  waverDepth.gain.value = 3;
  waver.connect(waverDepth).connect(rotaryOsc.frequency);
  rotaryOsc.start();
  waver.start();

  // Choke: high hiss, only while shut in with fluid coming through it.
  const chokeNoise = loop(ctx, noise, 0.7);
  const chokeFilter = ctx.createBiquadFilter();
  chokeFilter.type = 'highpass';
  chokeFilter.frequency.value = 1500;
  const chokeGain = ctx.createGain();
  chokeGain.gain.value = 0;
  chokeNoise.connect(chokeFilter).connect(chokeGain).connect(out);

  return { engineOsc, engineFilter, engineGain, pumpPulse, pumpDepth, rotaryOsc, rotaryGain, chokeGain };
}

/** Moves the hum toward what the rig is doing, or toward silence (state null). */
function setHum(e: Engine, state: TourState | null, scale: number): void {
  const now = e.ctx.currentTime;
  const tc = t.machinery.smoothSeconds;
  const h = e.hum;
  const m = state ? machinery(state) : null;
  const glide = (param: AudioParam, value: number): void => {
    param.setTargetAtTime(value, now, tc);
  };
  glide(h.engineGain.gain, (m?.engineLevel ?? 0) * scale);
  glide(h.pumpDepth.gain, (m?.pumpLevel ?? 0) * scale);
  glide(h.rotaryGain.gain, (m?.rotaryLevel ?? 0) * scale);
  glide(h.chokeGain.gain, (m?.chokeLevel ?? 0) * scale);
  if (!m) return;
  if (m.engineHz > 0) {
    h.engineOsc.forEach((osc, i) => glide(osc.frequency, m.engineHz * (i === 0 ? 1 : 2.01)));
    glide(h.engineFilter.frequency, m.engineFilterHz);
  }
  glide(h.pumpPulse.frequency, Math.max(0.01, m.pumpPulseHz));
  if (m.rotaryHz > 0) glide(h.rotaryOsc.frequency, m.rotaryHz);
}

function setVolumes(e: Engine, volumes: Volumes): void {
  const now = e.ctx.currentTime;
  for (const bus of ['alarms', 'radio', 'machinery'] as const) {
    e.buses[bus].gain.setTargetAtTime(loudness(volumes[bus]), now, 0.05);
  }
}

/** Looped noise, started at `offset` seconds so two loops don't sound alike. */
function loop(ctx: AudioContext, noise: AudioBuffer, offset: number): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  src.start(0, offset);
  return src;
}

/** A gain node shaped as a note: quick rise, hold, fall. Disconnects itself after. */
function envelope(e: Engine, bus: Bus, at: number, seconds: number, level: number, attack = 0.01, release = 0.05): GainNode {
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(level, at + attack);
  g.gain.setValueAtTime(level, at + Math.max(attack, seconds - release));
  g.gain.linearRampToValueAtTime(0, at + seconds);
  g.connect(e.buses[bus]);
  window.setTimeout(() => g.disconnect(), (at - e.ctx.currentTime + seconds + 0.2) * 1000);
  return g;
}

function tone(e: Engine, bus: Bus, type: OscillatorType, hz: number, at: number, seconds: number, level: number): OscillatorNode {
  const osc = e.ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(hz, at);
  osc.connect(envelope(e, bus, at, seconds, level));
  osc.start(at);
  osc.stop(at + seconds + 0.02);
  return osc;
}

/** The rig's alarm horn: two square waves a third apart, filtered so it honks rather than buzzes. */
function horn(e: Engine, at: number, blasts: number, seconds: number, level: number): void {
  const h = t.horn;
  for (let i = 0; i < blasts; i++) {
    const start = at + i * (seconds + h.gapSeconds);
    const filter = e.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = h.filterHz;
    filter.connect(envelope(e, 'alarms', start, seconds, level, 0.02, 0.06));
    for (const hz of [h.lowHz, h.highHz]) {
      const osc = e.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = hz;
      osc.connect(filter);
      osc.start(start);
      osc.stop(start + seconds + 0.02);
    }
  }
}

/** Soft sine notes one after another (amber chime, all clear). */
function chime(e: Engine, at: number, notes: number[], level: number): void {
  notes.forEach((hz, i) => tone(e, 'alarms', 'sine', hz, at + i * t.chime.noteSeconds, t.chime.noteSeconds * 1.6, level));
}

/** Keying the radio: a click, a burst of static, and beeps for warning or danger calls. */
function radioClick(e: Engine, at: number, urgency: 'info' | 'warn' | 'danger'): void {
  const r = t.radio;
  // The click: a few milliseconds of full noise.
  hiss(e, at, 'radio', 0.004, r.clickLevel, 'highpass', 400);
  // Static through the radio's narrow band.
  hiss(e, at + 0.005, 'radio', r.staticSeconds, r.staticLevel, 'bandpass', r.bandHz, r.bandQ);
  if (urgency === 'info') return;
  const beeps = urgency === 'danger' ? 3 : 2;
  const hz = urgency === 'danger' ? r.dangerBeepHz : r.warnBeepHz;
  for (let i = 0; i < beeps; i++) {
    tone(e, 'radio', 'square', hz, at + r.staticSeconds + 0.03 + i * r.beepSeconds * 1.8, r.beepSeconds, r.beepLevel);
  }
}

/** A burst of filtered noise. */
function hiss(
  e: Engine,
  at: number,
  bus: Bus,
  seconds: number,
  level: number,
  type: BiquadFilterType,
  hz: number,
  q = 0.7,
): void {
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  const filter = e.ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  filter.Q.value = q;
  src.connect(filter).connect(envelope(e, bus, at, seconds, level, 0.002, Math.min(0.05, seconds / 2)));
  src.start(at, Math.random());
  src.stop(at + seconds + 0.02);
}

/** The BOP rams closing: a low note dropping fast, with a dull knock of noise. */
function thump(e: Engine, at: number): void {
  const b = t.bop;
  const osc = e.ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(b.thumpStartHz, at);
  osc.frequency.exponentialRampToValueAtTime(b.thumpEndHz, at + b.thumpSeconds);
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(b.thumpLevel, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + b.thumpSeconds);
  osc.connect(g).connect(e.buses.alarms);
  osc.start(at);
  osc.stop(at + b.thumpSeconds + 0.05);
  window.setTimeout(() => g.disconnect(), (b.thumpSeconds + 0.3) * 1000);
  hiss(e, at, 'alarms', 0.12, b.thumpLevel * 0.5, 'lowpass', 300);
}
