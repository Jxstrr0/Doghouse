// Seeded random numbers for the sim.
//
// Follows Burn Rate's src/sim/rng.js design as the studio catalogue describes
// it (sfc32 seeded by cyrb128, one named stream per system, saveable state),
// written fresh in TypeScript for Doghouse on 17 Dec 2026. Both algorithms are
// public domain (bryc's "PRNGs" notes).
//
// Why named streams: each system (rock, kicks, gas, radio...) draws from its
// own stream, so adding one extra draw in the gas code never changes which
// kicks happen. The same seed always plays the same well.
//
// The sim never uses Math.random. tests/sim/purity.test.ts enforces that.

/** The four 32-bit words of an sfc32 generator. Saved as plain numbers. */
export type RngState = [number, number, number, number];

/**
 * cyrb128: hashes a string into four 32-bit words, used to seed sfc32.
 * Different strings give unrelated seeds, even when they differ by one letter.
 */
export function cyrb128(text: string): RngState {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** One random stream. Every method moves the stream forward. */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(state: RngState) {
    [this.a, this.b, this.c, this.d] = state;
  }

  /** A stream seeded from any text, for example `${wellSeed}:kick`. */
  static fromSeed(seed: string): Rng {
    return new Rng(cyrb128(seed));
  }

  /** sfc32 step: a float from 0 (included) to 1 (not included). */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return (t >>> 0) / 4294967296;
  }

  /** A float from min (included) to max (not included). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** A whole number from min to max, both included. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** True with probability p (0 to 1). */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** One item from a non-empty list. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick needs at least one item');
    return items[this.int(0, items.length - 1)] as T;
  }

  /**
   * A bell-curve number (mean 0, spread 1), by the Box-Muller method.
   * Uses two draws every time, so the stream stays in step.
   */
  normal(): number {
    const u = 1 - this.next(); // (0, 1], so the log never sees 0
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** The stream's position, for a save. */
  getState(): RngState {
    return [this.a >>> 0, this.b >>> 0, this.c >>> 0, this.d >>> 0];
  }

  /** Puts the stream back where a save left it. */
  setState(state: RngState): void {
    [this.a, this.b, this.c, this.d] = state;
  }
}

/** The named streams the sim uses. Add a name here before using a new one. */
export const STREAM_NAMES = ['rock', 'kick', 'gas', 'noise', 'radio', 'bit', 'weather', 'incident', 'steer', 'sea', 'stuck'] as const;
export type StreamName = (typeof STREAM_NAMES)[number];

export type RngStreams = Record<StreamName, Rng>;
export type RngStreamsState = Record<StreamName, RngState>;

/** One stream per system, all from one well seed. */
export function createStreams(seed: string): RngStreams {
  const out = {} as RngStreams;
  for (const name of STREAM_NAMES) out[name] = Rng.fromSeed(`${seed}:${name}`);
  return out;
}

/** Every stream's position, for a save. */
export function saveStreams(streams: RngStreams): RngStreamsState {
  const out = {} as RngStreamsState;
  for (const name of STREAM_NAMES) out[name] = streams[name].getState();
  return out;
}

/** Streams back from a save. */
export function loadStreams(state: RngStreamsState): RngStreams {
  const out = {} as RngStreams;
  for (const name of STREAM_NAMES) out[name] = new Rng(state[name]);
  return out;
}
