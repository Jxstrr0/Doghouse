// Test scenes: each one reaches its moment by playing the guided well by the
// book, and none of them saves.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { sceneFromUrl, sceneSession } from '../../src/game/scenes';
import { inputsFrom, loadSettings, saveSession } from '../../src/game/session';

afterEach(() => vi.unstubAllGlobals());

describe('test scenes', () => {
  it('read only known scene names from the address', () => {
    expect(sceneFromUrl('?scene=kill')).toBe('kill');
    expect(sceneFromUrl('?scene=nope')).toBeNull();
    expect(sceneFromUrl('')).toBeNull();
  });

  it('killSheet: shut in with the sheet up, on the Kill tab', () => {
    const s = sceneSession('killSheet', loadSettings());
    expect(s.tour.mode).toBe('shutIn');
    expect(s.tour.killSheet).not.toBeNull();
    expect(s.tour.kill).toBeNull();
    expect(s.settings.view).toBe('kill');
  });

  it('kill: circulating kill mud by wait and weight, faders where the driller has them', () => {
    const s = sceneSession('kill', loadSettings());
    expect(s.tour.kill?.method).toBe('waitWeight');
    expect(s.tour.kill?.phase).toBe('circulating');
    expect(inputsFrom(s).gpm).toBe(130);
  });

  it('done: handed over with one kick, killed', { timeout: 30_000 }, () => {
    const s = sceneSession('done', loadSettings());
    expect(s.tour.mode).toBe('done');
    expect(s.tour.kicks).toHaveLength(1);
    expect(s.tour.kicks[0]?.deadAt).not.toBeNull();
  });

  it('lateral: sliding round the curve on the directional driller\'s call', () => {
    const s = sceneSession('lateral', loadSettings());
    const path = s.tour.path!;
    expect(path.incDeg).toBeGreaterThan(5);
    expect(path.incDeg).toBeLessThan(80);
    expect(path.call?.kind).toBe('slide');
    expect(path.call!.leftFt).toBeGreaterThan(5);
    expect(s.tour.mode).toBe('drilling');
  });

  it('never save', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem, removeItem: vi.fn() });
    saveSession(sceneSession('killSheet', loadSettings()));
    expect(setItem).not.toHaveBeenCalled();
  });
});
