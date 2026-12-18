// Region music (docs/MUSIC.md; src/audio/music.ts): which track, and the
// rule that it never plays during well control or a stop-work.

import { describe, expect, it } from 'vitest';
import { calmAfter, dbToGain, fadeStep, mayStart, musicGain, musicUrl, stingerFor, trackFor, wellIsQuiet, type MusicWatch } from '../../src/audio/music';

const calm: MusicWatch = { lamps: { KICK: 'off', PUMP: 'on' }, mode: 'drilling', stopWork: false, lost: false, killing: false };

describe('which track plays', () => {
  it('plays the menu off a region and each region its own', () => {
    expect(trackFor('menu', 'esker')).toBe('menu');
    expect(trackFor('region', 'greyBanks')).toBe('greybanks');
    expect(trackFor('cab', 'frostbank')).toBe('frostbank');
    expect(trackFor('cab', 'practice')).toBe('menu');
    expect(trackFor('region', null)).toBe('menu');
  });

  it('loads from the studio\'s assets host, Flare Stack\'s folder', () => {
    expect(musicUrl('greybanks')).toBe('https://assets.longlight.games/flarestack/music/greybanks-v1.mp3');
    expect(stingerFor('promotion')).toBe('sting-promotion');
  });
});

describe('never during well control or a stop-work', () => {
  it('lets the music in only while every lamp is dark or white', () => {
    expect(wellIsQuiet(calm)).toBe(true);
    expect(wellIsQuiet({ ...calm, lamps: { KICK: 'warn' } })).toBe(false);
    expect(wellIsQuiet({ ...calm, lamps: { KICK: 'danger' } })).toBe(false);
  });

  it('keeps it out through a flow check, a shut-in, a kill, a stop-work and a lost well', () => {
    expect(wellIsQuiet({ ...calm, mode: 'flowCheck' })).toBe(false);
    expect(wellIsQuiet({ ...calm, mode: 'shutIn' })).toBe(false);
    expect(wellIsQuiet({ ...calm, killing: true })).toBe(false);
    expect(wellIsQuiet({ ...calm, stopWork: true })).toBe(false);
    expect(wellIsQuiet({ ...calm, lost: true })).toBe(false);
    expect(wellIsQuiet({ ...calm, mode: 'connection' })).toBe(true);
  });

  it('waits three calm minutes in the cab, then plays 18 dB under', () => {
    let c = 0;
    for (let i = 0; i < 179; i++) c = calmAfter(c, true, 1);
    expect(musicGain('cab', c, true)).toBe(0);
    c = calmAfter(c, true, 1);
    expect(musicGain('cab', c, true)).toBeCloseTo(dbToGain(-18), 9);
    expect(calmAfter(c, false, 1)).toBe(0);
    expect(musicGain('cab', 500, false)).toBe(0);
  });

  it('plays at full level off the rig floor', () => {
    expect(musicGain('menu', 0, false)).toBe(1);
    expect(musicGain('region', 0, true)).toBe(1);
  });

  it('fades out in 2 seconds and back in over 8', () => {
    expect(fadeStep(1, 0, 1)).toBe(0.5);
    expect(fadeStep(1, 0, 3)).toBe(0);
    expect(fadeStep(0, 1, 4)).toBe(0.5);
    expect(fadeStep(0.9, 1, 4)).toBe(1);
  });
});

describe('modest: mostly silence (Kelbo, 18 Dec 2026)', () => {
  it('starts a piece on arriving at a menu, then waits five minutes after it ends', () => {
    expect(mayStart('menu', Infinity, 0, false)).toBe(true);
    expect(mayStart('region', 120, 0, false)).toBe(false);
    expect(mayStart('region', 300, 0, false)).toBe(true);
  });

  it('plays rarely in the cab: calm for three minutes and fifteen since the last piece', () => {
    expect(mayStart('cab', Infinity, 180, true)).toBe(true);
    expect(mayStart('cab', Infinity, 100, true)).toBe(false);
    expect(mayStart('cab', Infinity, 500, false)).toBe(false);
    expect(mayStart('cab', 600, 500, true)).toBe(false);
    expect(mayStart('cab', 900, 500, true)).toBe(true);
  });
});
