// Keyboard and gamepad (milestone 9). Both turn into the same few commands,
// which the screen carries out exactly as a finger on the controls would:
// the faders and the brake move, the buttons press, and Shut in and Bit trip
// still need holding. This file only maps keys and gamepad readings to
// commands, so it can be tested without a browser.
//
// The keyboard map (shown on the pause card):
//
//   W / S        brake handle up (lets the block down) / down; the WOB fader
//                when it holds the weight
//   Space        Set brake
//   Q / A        rotary up / down          E / D   pumps up / down
//   R / F        mud up / down             T / G   choke open / close
//   C            Flow check                V       Casing
//   H            Toolface (high side / low side, directional wells)
//   X (hold)     Shut in, Open up          B (hold) Bit trip
//   1 / 2 / 3    Rig, Hole, Kill view      P, Esc  Pause
//
// A standard gamepad (the browser's "standard" layout: Xbox and PlayStation
// pads alike):
//
//   left stick up / down    brake handle (or WOB fader)
//   right stick             look around the doghouse
//   bumpers (RB / LB)       rotary up / down
//   triggers (RT / LT)      pumps up / down
//   d-pad up / down         mud up / down      d-pad right / left  choke open / close
//   A  Set brake    X  Flow check    B (hold)  Shut in    Y (hold)  Bit trip
//   left stick press  Toolface (directional wells)
//   View / Back  Casing             Menu / Start  Pause

import type { FaderId, View } from '../game/session';

/** The brake handle, or the WOB fader when that holds the weight: the screen decides. */
export type Lever = FaderId | 'brake';

export type Command =
  /** Moves a lever by `by` of its travel (+ up, - down), or by whole key steps with `steps`. */
  | { kind: 'nudge'; lever: Lever; by?: number; steps?: number }
  | { kind: 'press'; action: 'flowCheck' | 'casing' }
  /** A button that fires after a hold: down starts the hold, up lets go. */
  | { kind: 'hold'; action: 'shutIn' | 'bitTrip'; down: boolean }
  | { kind: 'setBrake' }
  /** The Toolface switch on a directional well. */
  | { kind: 'toolface' }
  | { kind: 'view'; view: View }
  | { kind: 'pause' }
  /** Turns the head in the doghouse, degrees (+ right, + up). */
  | { kind: 'look'; yawDeg: number; pitchDeg: number };

const NUDGE_KEYS: Record<string, [Lever, number]> = {
  KeyW: ['brake', 1],
  KeyS: ['brake', -1],
  KeyQ: ['rotary', 1],
  KeyA: ['rotary', -1],
  KeyE: ['pumps', 1],
  KeyD: ['pumps', -1],
  KeyR: ['mud', 1],
  KeyF: ['mud', -1],
  KeyT: ['choke', 1],
  KeyG: ['choke', -1],
};

/**
 * The command for a key going down (`down`) or up, by its physical key
 * (`code`, so the map stays put on any keyboard layout), or null.
 * Held keys repeat their nudges as the keyboard repeats.
 */
export function keyCommand(code: string, down: boolean, repeat: boolean): Command | null {
  const nudge = NUDGE_KEYS[code];
  if (nudge) return down ? { kind: 'nudge', lever: nudge[0], steps: nudge[1] } : null;
  switch (code) {
    case 'KeyX':
      return repeat ? null : { kind: 'hold', action: 'shutIn', down };
    case 'KeyB':
      return repeat ? null : { kind: 'hold', action: 'bitTrip', down };
  }
  if (!down || repeat) return null;
  switch (code) {
    case 'Space':
      return { kind: 'setBrake' };
    case 'KeyC':
      return { kind: 'press', action: 'flowCheck' };
    case 'KeyV':
      return { kind: 'press', action: 'casing' };
    case 'KeyH':
      return { kind: 'toolface' };
    case 'Digit1':
      return { kind: 'view', view: 'rig' };
    case 'Digit2':
      return { kind: 'view', view: 'hole' };
    case 'Digit3':
      return { kind: 'view', view: 'kill' };
    case 'KeyP':
    case 'Escape':
      return { kind: 'pause' };
  }
  return null;
}

/** The controls that show a key hint on a computer (src/ui/screen.ts). */
export type HintTarget = Lever | 'setBrake' | 'flowCheck' | 'casing' | 'shutIn' | 'bitTrip';

/**
 * The keys that work each control, by physical key code, the "up" key first.
 * Read from the same map keyCommand uses, so a hint can't drift from the keys.
 */
export function hintKeys(target: HintTarget): string[] {
  // The WOB fader answers to the brake's keys when it holds the weight.
  const lever = target === 'wob' ? 'brake' : target;
  const nudges = Object.entries(NUDGE_KEYS)
    .filter(([, [l]]) => l === lever)
    .sort(([, [, a]], [, [, b]]) => b - a)
    .map(([code]) => code);
  if (nudges.length) return nudges;
  const single: Partial<Record<HintTarget, string>> = {
    setBrake: 'Space',
    flowCheck: 'KeyC',
    casing: 'KeyV',
    shutIn: 'KeyX',
    bitTrip: 'KeyB',
  };
  const code = single[target];
  return code ? [code] : [];
}

/** A key code as printed on the key: "KeyQ" is Q, "Digit1" is 1. Space comes from the string table. */
export function keyCap(code: string, space: string): string {
  if (code === 'Space') return space;
  return code.replace(/^(Key|Digit)/, '');
}

/** What the gamepad mapper needs from a browser Gamepad. */
export interface PadReading {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

/** Rates for the gamepad's held controls, share of travel per second, and the sticks' dead zone. */
export interface PadTuning {
  deadZone: number;
  brakePerSecond: number;
  faderPerSecond: number;
  lookDegPerSecond: number;
}

/** The standard layout's button numbers. */
const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, ls: 10, up: 12, down: 13, left: 14, right: 15 } as const;

/** A stick past its dead zone, rescaled to start from 0 there. */
function stick(v: number | undefined, dead: number): number {
  const x = v ?? 0;
  if (Math.abs(x) <= dead) return 0;
  return (Math.sign(x) * (Math.abs(x) - dead)) / (1 - dead);
}

/**
 * The commands for one frame of a gamepad: `pad` now, `before` last frame
 * (for presses and releases), `dt` real seconds between them. Held controls
 * (sticks, triggers, bumpers, the d-pad) nudge every frame by rate x dt.
 */
export function padCommands(pad: PadReading, before: PadReading | null, dt: number, t: PadTuning): Command[] {
  const out: Command[] = [];
  const held = (i: number): boolean => pad.buttons[i]?.pressed ?? false;
  const was = (i: number): boolean => before?.buttons[i]?.pressed ?? false;
  const value = (i: number): number => pad.buttons[i]?.value ?? 0;
  const pressed = (i: number): boolean => held(i) && !was(i);
  const released = (i: number): boolean => !held(i) && was(i);

  // Sticks: up is negative on a gamepad.
  const lift = -stick(pad.axes[1], t.deadZone);
  if (lift !== 0) out.push({ kind: 'nudge', lever: 'brake', by: lift * t.brakePerSecond * dt });
  const lookX = stick(pad.axes[2], t.deadZone);
  const lookY = -stick(pad.axes[3], t.deadZone);
  if (lookX !== 0 || lookY !== 0) out.push({ kind: 'look', yawDeg: lookX * t.lookDegPerSecond * dt, pitchDeg: lookY * t.lookDegPerSecond * dt });

  const rate = t.faderPerSecond * dt;
  const pairs: [Lever, number][] = [
    ['rotary', (held(B.rb) ? 1 : 0) - (held(B.lb) ? 1 : 0)],
    ['pumps', value(B.rt) - value(B.lt)],
    ['mud', (held(B.up) ? 1 : 0) - (held(B.down) ? 1 : 0)],
    ['choke', (held(B.right) ? 1 : 0) - (held(B.left) ? 1 : 0)],
  ];
  for (const [lever, dir] of pairs) if (Math.abs(dir) > 0.05) out.push({ kind: 'nudge', lever, by: dir * rate });

  if (pressed(B.a)) out.push({ kind: 'setBrake' });
  if (pressed(B.x)) out.push({ kind: 'press', action: 'flowCheck' });
  if (pressed(B.view)) out.push({ kind: 'press', action: 'casing' });
  if (pressed(B.menu)) out.push({ kind: 'pause' });
  if (pressed(B.ls)) out.push({ kind: 'toolface' });
  if (pressed(B.b)) out.push({ kind: 'hold', action: 'shutIn', down: true });
  if (released(B.b)) out.push({ kind: 'hold', action: 'shutIn', down: false });
  if (pressed(B.y)) out.push({ kind: 'hold', action: 'bitTrip', down: true });
  if (released(B.y)) out.push({ kind: 'hold', action: 'bitTrip', down: false });
  return out;
}
