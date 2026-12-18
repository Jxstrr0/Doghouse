// Keyboard and gamepad (milestone 9): keys and pad readings become the same
// commands a finger on the controls gives.

import { describe, expect, it } from 'vitest';
import { hintKeys, keyCap, keyCommand, padCommands, type HintTarget, type PadReading } from '../../src/ui/controls';
import tuning from '../../src/data/tuning/controls.json';

/** A gamepad at rest with 17 buttons (the standard layout), changed as given. */
function pad(axes: number[] = [0, 0, 0, 0], pressed: Record<number, number> = {}): PadReading {
  return {
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: (pressed[i] ?? 0) > 0.5, value: pressed[i] ?? 0 })),
  };
}

describe('the keyboard', () => {
  it('nudges the levers a key step at a time, repeating while held', () => {
    expect(keyCommand('KeyW', true, false)).toEqual({ kind: 'nudge', lever: 'brake', steps: 1 });
    expect(keyCommand('KeyS', true, true)).toEqual({ kind: 'nudge', lever: 'brake', steps: -1 });
    expect(keyCommand('KeyE', true, false)).toEqual({ kind: 'nudge', lever: 'pumps', steps: 1 });
    expect(keyCommand('KeyG', true, false)).toEqual({ kind: 'nudge', lever: 'choke', steps: -1 });
    expect(keyCommand('KeyW', false, false)).toBeNull();
  });

  it('holds Shut in and Bit trip for as long as the key is down', () => {
    expect(keyCommand('KeyX', true, false)).toEqual({ kind: 'hold', action: 'shutIn', down: true });
    expect(keyCommand('KeyX', true, true)).toBeNull(); // the key repeating doesn't start it again
    expect(keyCommand('KeyX', false, false)).toEqual({ kind: 'hold', action: 'shutIn', down: false });
    expect(keyCommand('KeyB', true, false)).toEqual({ kind: 'hold', action: 'bitTrip', down: true });
  });

  it('presses the rest once', () => {
    expect(keyCommand('Space', true, false)).toEqual({ kind: 'setBrake' });
    expect(keyCommand('KeyC', true, false)).toEqual({ kind: 'press', action: 'flowCheck' });
    expect(keyCommand('KeyC', true, true)).toBeNull();
    expect(keyCommand('Digit3', true, false)).toEqual({ kind: 'view', view: 'kill' });
    expect(keyCommand('Escape', true, false)).toEqual({ kind: 'pause' });
    expect(keyCommand('KeyH', true, false)).toEqual({ kind: 'toolface' });
    expect(keyCommand('KeyZ', true, false)).toBeNull();
  });
});

describe('the gamepad', () => {
  it('does nothing at rest or inside the dead zone', () => {
    expect(padCommands(pad(), pad(), 1 / 60, tuning)).toEqual([]);
    expect(padCommands(pad([0, -0.1, 0.1, 0]), pad(), 1 / 60, tuning)).toEqual([]);
  });

  it('lifts the brake with the left stick pushed up, at the tuned rate', () => {
    const [c] = padCommands(pad([0, -1, 0, 0]), pad(), 0.5, tuning);
    expect(c).toEqual({ kind: 'nudge', lever: 'brake', by: tuning.brakePerSecond * 0.5 });
  });

  it('moves the faders while bumpers, triggers and the d-pad are held', () => {
    const cs = padCommands(pad([0, 0, 0, 0], { 5: 1, 7: 0.5, 13: 1, 14: 1 }), pad(), 1, tuning);
    expect(cs).toContainEqual({ kind: 'nudge', lever: 'rotary', by: tuning.faderPerSecond });
    expect(cs).toContainEqual({ kind: 'nudge', lever: 'pumps', by: 0.5 * tuning.faderPerSecond });
    expect(cs).toContainEqual({ kind: 'nudge', lever: 'mud', by: -tuning.faderPerSecond });
    expect(cs).toContainEqual({ kind: 'nudge', lever: 'choke', by: -tuning.faderPerSecond });
  });

  it('presses buttons once, and holds B and Y until they are let go', () => {
    const down = pad([0, 0, 0, 0], { 0: 1, 1: 1 });
    expect(padCommands(down, pad(), 1 / 60, tuning)).toEqual([
      { kind: 'setBrake' },
      { kind: 'hold', action: 'shutIn', down: true },
    ]);
    expect(padCommands(down, down, 1 / 60, tuning)).toEqual([]); // still held: nothing new
    expect(padCommands(pad(), down, 1 / 60, tuning)).toEqual([{ kind: 'hold', action: 'shutIn', down: false }]);
    expect(padCommands(pad([0, 0, 0, 0], { 10: 1 }), pad(), 1 / 60, tuning)).toEqual([{ kind: 'toolface' }]);
  });

  it('looks around with the right stick', () => {
    const [c] = padCommands(pad([0, 0, 1, 0]), pad(), 0.1, tuning);
    expect(c).toEqual({ kind: 'look', yawDeg: tuning.lookDegPerSecond * 0.1, pitchDeg: -0 });
  });
});

describe('the key hints on a computer', () => {
  it('show the keys that really work each control', () => {
    expect(hintKeys('rotary')).toEqual(['KeyQ', 'KeyA']);
    expect(hintKeys('choke')).toEqual(['KeyT', 'KeyG']);
    expect(hintKeys('wob')).toEqual(['KeyW', 'KeyS']);
    const commands: Record<HintTarget, string> = {
      brake: 'nudge',
      wob: 'nudge',
      rotary: 'nudge',
      pumps: 'nudge',
      mud: 'nudge',
      choke: 'nudge',
      setBrake: 'setBrake',
      flowCheck: 'press',
      casing: 'press',
      shutIn: 'hold',
      bitTrip: 'hold',
    };
    for (const [target, kind] of Object.entries(commands) as [HintTarget, string][]) {
      const keys = hintKeys(target);
      expect(keys.length, target).toBeGreaterThan(0);
      for (const code of keys) expect(keyCommand(code, true, false)?.kind, `${target} ${code}`).toBe(kind);
    }
  });

  it('print keys as they look on the keyboard', () => {
    expect(keyCap('KeyQ', 'Space')).toBe('Q');
    expect(keyCap('Digit2', 'Space')).toBe('2');
    expect(keyCap('Space', 'Space bar')).toBe('Space bar');
  });
});
