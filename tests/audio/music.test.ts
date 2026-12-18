// Region music (docs/MUSIC.md; src/audio/music.ts): which track, and the
// rule that it never plays during well control or a stop-work.

import { describe, expect, it } from 'vitest';
import { calmAfter, dbToGain, directMusic, fadeStep, mayStart, musicGain, musicUrl, newDirector, stingerFor, trackFor, wellIsQuiet, type MusicFrame, type MusicWatch } from '../../src/audio/music';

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

describe('the director, frame by frame', () => {
  const frame = (f: Partial<MusicFrame>): MusicFrame => ({ scene: 'menu', regionId: null, quiet: true, dt: 1, ended: false, stinger: null, ...f });

  it('starts the menu piece on arrival, fades it in, then waits five minutes after it ends', () => {
    const d = newDirector();
    expect(directMusic(d, frame({})).start).toBe('menu');
    expect(directMusic(d, frame({ dt: 4 })).gain).toBeCloseTo(0.5);
    expect(directMusic(d, frame({ ended: true })).start).toBeNull();
    for (let s = 0; s < 298; s++) expect(directMusic(d, frame({})).start).toBeNull();
    expect(directMusic(d, frame({})).start).toBe('menu');
  });

  it('fades a menu piece out for good at spud, and the cab waits for the calm and the gap', () => {
    const d = newDirector();
    for (let s = 0; s < 10; s++) directMusic(d, frame({ scene: 'region', regionId: 'greyBanks' }));
    expect(d.playing).toBe('greybanks');
    expect(d.gain).toBe(1);
    // Into the cab: the piece is over and fades out over two seconds.
    expect(directMusic(d, frame({ scene: 'cab', regionId: 'greyBanks' })).stop).toBe(false);
    expect(directMusic(d, frame({ scene: 'cab', regionId: 'greyBanks' })).stop).toBe(true);
    expect(d.playing).toBeNull();
    // Fifteen quiet minutes (the gap) also cover the three calm ones.
    let started: string | null = null;
    for (let s = 0; s < 900 && !started; s++) started = directMusic(d, frame({ scene: 'cab', regionId: 'greyBanks' })).start;
    expect(started).toBe('greybanks');
  });

  it('drops a cab piece the moment a lamp lights, and it doesn\'t come back when the lamp goes out', () => {
    const d = newDirector();
    d.sinceEnd = 1e6;
    d.calm = 200;
    const cab = (quiet: boolean): ReturnType<typeof directMusic> => directMusic(d, frame({ scene: 'cab', regionId: 'frostbank', quiet }));
    expect(cab(true).start).toBe('frostbank');
    for (let s = 0; s < 10; s++) cab(true);
    expect(d.gain).toBeCloseTo(dbToGain(-18));
    // A lamp: the piece fades out (two seconds from full; it was 18 dB under, so it's gone at once).
    expect(cab(false).stop).toBe(true);
    expect(d.playing).toBeNull();
    // Quiet again, but nothing new for the fifteen-minute gap.
    for (let s = 0; s < 600; s++) expect(cab(true).start).toBeNull();
  });

  it('plays a stinger at once over whatever is on, then the silence counts from its end', () => {
    const d = newDirector();
    directMusic(d, frame({}));
    const o = directMusic(d, frame({ stinger: 'handedOver' }));
    expect(o.start).toBe('sting-td');
    expect(o.gain).toBe(1);
    directMusic(d, frame({ ended: true }));
    expect(d.playing).toBeNull();
    expect(d.sinceEnd).toBeLessThanOrEqual(1);
  });
});
