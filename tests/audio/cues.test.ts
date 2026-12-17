// Sound cues from state: which changes make which sound, and what the
// machinery hum follows. The Web Audio side (src/audio/synth.ts) is heard,
// not tested; this is the part that decides when to make a noise.

import { describe, expect, it } from 'vitest';
import t from '../../src/data/tuning/audio.json';
import { cuesBetween, dangerLit, machinery, snapshot, type SoundSnapshot } from '../../src/audio/cues';
import { LAMPS, type LampId, type LampLevel } from '../../src/sim/alarms';
import { say } from '../../src/sim/radio';
import { act, createTour, step, type Inputs } from '../../src/sim/tour';

/** A quiet moment: every lamp dark, call 1 on the radio, drilling. */
function quiet(): SoundSnapshot {
  const lamps = Object.fromEntries(LAMPS.map((id) => [id, 'off'])) as Record<LampId, LampLevel>;
  return { lamps, radioId: 1, radioUrgency: 'info', radioLine: null, mode: 'drilling' };
}

function withLamps(base: SoundSnapshot, set: Partial<Record<LampId, LampLevel>>): SoundSnapshot {
  return { ...base, lamps: { ...base.lamps, ...set } };
}

const kinds = (prev: SoundSnapshot | null, next: SoundSnapshot): string[] => cuesBetween(prev, next).map((c) => c.kind);

describe('sound cues', () => {
  it('stay silent when nothing changes, and on the first frame of a loaded tour', () => {
    const a = quiet();
    expect(cuesBetween(a, quiet())).toEqual([]);
    // A tour resumed mid-kick doesn't open with a horn.
    expect(cuesBetween(null, withLamps(a, { kick: 'danger' }))).toEqual([]);
  });

  it('chime once for a lamp turning amber, and sound the horn for red', () => {
    const a = quiet();
    expect(cuesBetween(a, withLamps(a, { kick: 'warn' }))).toEqual([{ kind: 'lampWarn', lamp: 'kick' }]);
    expect(cuesBetween(withLamps(a, { kick: 'warn' }), withLamps(a, { kick: 'danger' }))).toEqual([
      { kind: 'lampDanger', lamp: 'kick' },
    ]);
    // Straight from dark to red: just the horn.
    expect(kinds(a, withLamps(a, { gas: 'danger' }))).toEqual(['lampDanger']);
  });

  it('give one horn for several lamps going red together, and no chime with it', () => {
    const a = quiet();
    expect(kinds(a, withLamps(a, { kick: 'danger', gas: 'danger', loss: 'warn' }))).toEqual(['lampDanger']);
  });

  it("don't chime for a lamp easing from red back to amber", () => {
    const a = withLamps(quiet(), { kick: 'danger' });
    expect(kinds(a, withLamps(a, { kick: 'warn' }))).toEqual([]);
  });

  it('sound the all clear only when the last lit lamp goes dark', () => {
    const two = withLamps(quiet(), { kick: 'warn', gas: 'warn' });
    expect(kinds(two, withLamps(two, { gas: 'off' }))).toEqual([]);
    expect(kinds(withLamps(two, { gas: 'off' }), quiet())).toEqual(['allClear']);
    // The BOP's white status light is not an alarm.
    expect(kinds(withLamps(quiet(), { bop: 'on' }), quiet())).toEqual([]);
  });

  it('key the radio for each new call, with its urgency, but not when a new tour restarts the count', () => {
    const a = quiet();
    expect(cuesBetween(a, { ...a, radioId: 2, radioUrgency: 'danger' })).toEqual([{ kind: 'radio', urgency: 'danger', line: null }]);
    expect(cuesBetween({ ...a, radioId: 9 }, { ...a, radioId: 1 })).toEqual([]);
  });

  it('slam the BOP on shut-in and hiss on opening up', () => {
    const a = quiet();
    const shut = { ...a, mode: 'shutIn' as const };
    expect(kinds(a, shut)).toEqual(['bopClose']);
    expect(kinds(shut, a)).toEqual(['bopOpen']);
  });

  it('sound one long horn for a lost well, and nothing else', () => {
    const shut = withLamps({ ...quiet(), mode: 'shutIn' }, { kick: 'danger' });
    const lost = withLamps({ ...shut, mode: 'lost' }, { shoe: 'danger' });
    expect(kinds(shut, lost)).toEqual(['wellLost']);
  });

  it('know when a red lamp is lit, for the horn reminder', () => {
    expect(dangerLit(quiet())).toBe(false);
    expect(dangerLit(withLamps(quiet(), { kick: 'warn' }))).toBe(false);
    expect(dangerLit(withLamps(quiet(), { hole: 'danger' }))).toBe(true);
  });

  it('read a real tour: the newest call on the radio, and shutting in is heard', () => {
    const tour = createTour('practice', 'sound');
    const before = snapshot(tour);
    expect(before.radioId).toBe(tour.radio.calls[tour.radio.calls.length - 1]?.id);
    expect(act(tour, 'shutIn')).toBe(true);
    say(tour.radio, tour.seconds, 'toolpush', 'radio.connection', 'info', {}, 0);
    expect(kinds(before, snapshot(tour))).toEqual(['bopClose', 'radio']);
  });
});

describe('the machinery hum', () => {
  const DRILL: Inputs = { wobKlb: 35, rpm: 170, gpm: 850, mudTargetPpg: 10.2, chokeOpen: 0 };
  const IDLE: Inputs = { wobKlb: 0, rpm: 0, gpm: 0, mudTargetPpg: 10.2, chokeOpen: 0 };

  it('works harder, faster and brighter with the pumps and rotary on', () => {
    const working = createTour('practice', 'hum');
    step(working, DRILL, 1);
    const idle = createTour('practice', 'hum');
    step(idle, IDLE, 1);
    const w = machinery(working);
    const i = machinery(idle);
    expect(w.engineHz).toBeGreaterThan(i.engineHz);
    expect(w.engineLevel).toBeGreaterThan(i.engineLevel);
    expect(w.engineFilterHz).toBeGreaterThan(i.engineFilterHz);
    expect(i.engineHz).toBeCloseTo(t.machinery.engineIdleHz);
    expect(i.pumpLevel).toBe(0);
    expect(i.rotaryLevel).toBe(0);
    expect(w.pumpLevel).toBeGreaterThan(0);
    expect(w.rotaryLevel).toBeGreaterThan(0);
  });

  it("chuffs once per piston stroke, in step with the sim's strokes a minute", () => {
    const tour = createTour('practice', 'hum');
    step(tour, DRILL, 1);
    expect(tour.live.spm).toBeGreaterThan(0);
    expect(machinery(tour).pumpPulseHz).toBeCloseTo((tour.live.spm / 60) * t.machinery.pumpCylinders);
    expect(machinery(tour).rotaryHz).toBeCloseTo(tour.live.rpm * t.machinery.rotaryHzPerRpm);
  });

  it('hisses through the choke only while shut in with flow coming out', () => {
    const tour = createTour('practice', 'hum');
    step(tour, DRILL, 1);
    expect(machinery(tour).chokeLevel).toBe(0);
    act(tour, 'shutIn');
    tour.live.flowOutBblMin = t.machinery.chokeFullBblMin / 2;
    expect(machinery(tour).chokeLevel).toBeCloseTo(t.machinery.chokeLevel / 2);
  });

  it('goes silent once the well is handed over or lost', () => {
    const tour = createTour('practice', 'hum');
    step(tour, DRILL, 1);
    tour.mode = 'lost';
    const m = machinery(tour);
    expect(m.engineLevel + m.pumpLevel + m.rotaryLevel + m.chokeLevel).toBe(0);
  });
});
