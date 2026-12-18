// Plays the region music (docs/MUSIC.md) through the sound's Music group.
// The rules (what, when, how loud) are src/audio/music.ts; this file only
// turns the director's orders into sound.
//
// One <audio> element streams the piece from the studio's assets host, so a
// two-minute piece never sits decoded in memory (about 40 MB on a phone). It
// goes through Web Audio: a fade, then the Music slider's group. The host
// lets this game's address read the files (CORS), which Web Audio needs to
// hear them; if that ever fails the music is silent and nothing else breaks.
//
// Phones only let an <audio> element play after a tap. The first tap that
// starts the sound also plays a tiny silent clip on the element, which
// unlocks it for the pieces later.

import { directMusic, musicUrl, newDirector, type MusicFrame, type MusicScene, type Stinger } from './music';

/** One frame of the game, as the music needs it. */
export interface MusicInput {
  scene: MusicScene;
  regionId: string | null;
  quiet: boolean;
  dt: number;
  stinger: Stinger | null;
}

export interface MusicPlayer {
  /** Call from the tap that starts the sound (unlocks the element on phones). */
  unlock(): void;
  /** Call once a frame. */
  frame(input: MusicInput): void;
  /** Lets the player hear the Music slider: a stinger, if nothing is playing. */
  preview(): void;
}

export function createMusicPlayer(ctx: AudioContext, out: AudioNode): MusicPlayer {
  const director = newDirector();
  const el = new Audio();
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  const fade = ctx.createGain();
  fade.gain.value = 0;
  ctx.createMediaElementSource(el).connect(fade).connect(out);

  let ended = false;
  let unlocked = false;
  let previewWanted = false;
  // A piece that ends, or can't load (offline, host down), counts as ended:
  // the silence after it starts, and nothing is retried before the gap.
  el.addEventListener('ended', () => (ended = true));
  el.addEventListener('error', () => {
    if (el.src && !el.src.startsWith('blob:')) ended = true;
  });

  return {
    unlock() {
      if (unlocked) return;
      unlocked = true;
      const url = URL.createObjectURL(silentWav());
      el.src = url;
      void el
        .play()
        .then(() => el.pause())
        .catch(() => undefined)
        .finally(() => URL.revokeObjectURL(url));
    },
    frame(input) {
      const f: MusicFrame = { ...input, ended, stinger: input.stinger ?? (previewWanted ? 'handedOver' : null) };
      ended = false;
      previewWanted = false;
      const orders = directMusic(director, f);
      if (orders.stop) el.pause();
      if (orders.start) {
        el.src = musicUrl(orders.start);
        el.currentTime = 0;
        el.play().catch(() => (ended = true));
      }
      fade.gain.setTargetAtTime(orders.gain, ctx.currentTime, 0.05);
    },
    preview() {
      if (!director.playing) previewWanted = true;
    },
  };
}

/** A tenth of a second of silence as a WAV file (mono, 8 kHz, 8-bit). */
function silentWav(): Blob {
  const samples = 800;
  const buf = new ArrayBuffer(44 + samples);
  const v = new DataView(buf);
  const text = (at: number, s: string): void => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  v.setUint32(4, 36 + samples, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); // format chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 8000, true); // sample rate
  v.setUint32(28, 8000, true); // bytes a second
  v.setUint16(32, 1, true); // bytes a frame
  v.setUint16(34, 8, true); // bits a sample
  text(36, 'data');
  v.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128); // 8-bit silence is 128
  return new Blob([buf], { type: 'audio/wav' });
}
