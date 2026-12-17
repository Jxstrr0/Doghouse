// The sim must be pure and seeded: the same seed and inputs always play the
// same well, and it runs the same in a browser, a test or the balance bot.
// This test reads every file in src/sim/ and fails on anything that breaks that.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const simDir = join(root, 'src', 'sim');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sources(full));
    else if (/\.(ts|js|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

/** Strips comments so a comment that names a banned thing doesn't fail. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const BANNED: [RegExp, string][] = [
  [/\bMath\.random\b/, 'Math.random (use the seeded Rng)'],
  [/\bDate\b/, 'Date (the sim has its own clock)'],
  [/\bperformance\b/, 'performance (the sim has its own clock)'],
  [/\b(document|window|navigator|localStorage|sessionStorage|indexedDB)\b/, 'browser APIs'],
  [/\b(setTimeout|setInterval|requestAnimationFrame)\b/, 'timers (the screen drives the clock)'],
  [/\bfetch\s*\(/, 'network'],
  [/from\s+['"]three['"]/, 'three.js'],
];

describe('sim purity', () => {
  const files = sources(simDir);

  it('finds the sim files', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    const name = relative(root, file);
    const text = code(readFileSync(file, 'utf8'));

    it(`${name} uses nothing outside the sim`, () => {
      for (const [pattern, why] of BANNED) {
        expect(pattern.test(text), `${name} uses ${why}`).toBe(false);
      }
    });

    it(`${name} only imports sim code and data`, () => {
      const imports = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1] ?? '');
      for (const spec of imports) {
        const ok = spec.startsWith('./') || spec.startsWith('../data/') || spec.startsWith('../sim/');
        expect(ok, `${name} imports ${spec}`).toBe(true);
      }
    });
  }
});
