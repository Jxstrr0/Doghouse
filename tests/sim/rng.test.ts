import { describe, expect, it } from 'vitest';
import { Rng, STREAM_NAMES, createStreams, cyrb128, loadStreams, saveStreams } from '../../src/sim/rng';

describe('seeded random numbers', () => {
  it('plays the same numbers from the same seed', () => {
    const a = Rng.fromSeed('esker-001');
    const b = Rng.fromSeed('esker-001');
    for (let i = 0; i < 1000; i++) expect(a.next()).toBe(b.next());
  });

  it('plays different numbers from different seeds', () => {
    const a = Rng.fromSeed('esker-001');
    const b = Rng.fromSeed('esker-002');
    const same = Array.from({ length: 100 }, () => a.next() === b.next()).filter(Boolean);
    expect(same.length).toBe(0);
  });

  it('hashes seeds into four 32-bit words', () => {
    const words = cyrb128('doghouse');
    expect(words).toHaveLength(4);
    for (const w of words) {
      expect(Number.isInteger(w)).toBe(true);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThan(2 ** 32);
    }
    expect(cyrb128('doghouse')).toEqual(words);
  });

  it('stays between 0 and 1 and averages about a half', () => {
    const r = Rng.fromSeed('spread');
    let sum = 0;
    const n = 20_000;
    for (let i = 0; i < n; i++) {
      const x = r.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      sum += x;
    }
    expect(sum / n).toBeGreaterThan(0.49);
    expect(sum / n).toBeLessThan(0.51);
  });

  it('gives whole numbers with both ends included', () => {
    const r = Rng.fromSeed('dice');
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const x = r.int(1, 6);
      expect(Number.isInteger(x)).toBe(true);
      seen.add(x);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('gives a bell curve with mean 0 and spread 1', () => {
    const r = Rng.fromSeed('bell');
    const n = 20_000;
    const xs = Array.from({ length: n }, () => r.normal());
    const mean = xs.reduce((s, x) => s + x, 0) / n;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / n);
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(sd).toBeGreaterThan(0.97);
    expect(sd).toBeLessThan(1.03);
  });

  it('picks from a list and refuses an empty one', () => {
    const r = Rng.fromSeed('pick');
    expect(['a', 'b', 'c']).toContain(r.pick(['a', 'b', 'c']));
    expect(() => r.pick([])).toThrow();
  });

  it('carries on exactly where a save left it', () => {
    const r = Rng.fromSeed('save-me');
    for (let i = 0; i < 37; i++) r.next();
    const saved = r.getState();
    const expected = Array.from({ length: 10 }, () => r.next());
    const restored = new Rng(saved);
    expect(Array.from({ length: 10 }, () => restored.next())).toEqual(expected);
  });
});

describe('named streams', () => {
  it('keeps each system on its own stream', () => {
    const one = createStreams('well-7');
    const two = createStreams('well-7');
    // Extra draws on the gas stream must not move the kick stream.
    for (let i = 0; i < 50; i++) one.gas.next();
    expect(one.kick.next()).toBe(two.kick.next());
  });

  it('gives every stream different numbers', () => {
    const s = createStreams('well-7');
    const firsts = STREAM_NAMES.map((n) => s[n].next());
    expect(new Set(firsts).size).toBe(STREAM_NAMES.length);
  });

  it('saves and loads every stream', () => {
    const s = createStreams('well-9');
    s.rock.next();
    s.kick.next();
    s.kick.next();
    const copy = loadStreams(JSON.parse(JSON.stringify(saveStreams(s))));
    for (const name of STREAM_NAMES) expect(copy[name].next()).toBe(s[name].next());
  });
});
