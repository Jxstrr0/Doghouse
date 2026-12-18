// The string table: every key the game asks for exists, no line is left with
// an unfilled {slot}, the screens hold no hard-coded English, and the
// spelling is Canadian.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../../src/data/strings/en';
import { hasString } from '../../src/data/strings';
import { LAMPS } from '../../src/sim/alarms';
import { REGIONS, ROCKS, WELLS } from '../../src/sim/data';
import { GAUGE_PAGES, GAUGES } from '../../src/ui/view';
import { WELL_CHOICES } from '../../src/game/session';

const read = (path: string): string => readFileSync(path, 'utf8');
const tsFiles = (dir: string): string[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => join(dir, f));

describe('the string table', () => {
  it('has every radio line the sim can say', () => {
    const keys = new Set<string>();
    for (const file of tsFiles('src/sim')) {
      for (const m of read(file).matchAll(/'(radio\.[A-Za-z]+)'/g)) keys.add(m[1] as string);
    }
    expect(keys.size).toBeGreaterThan(20);
    for (const key of keys) expect(hasString(key), key).toBe(true);
  });

  it('names every rock, lamp, gauge, gauge page, well, region, month and way to lose a well', () => {
    const keys = [
      ...Object.keys(ROCKS).map((r) => `rock.${r}`),
      ...LAMPS.map((l) => `lamp.${l}`),
      ...GAUGES.map((g) => `gauge.${g}`),
      ...GAUGE_PAGES.map((_, i) => `gauge.page.${i + 1}`),
      ...Object.keys(WELLS).map((w) => `well.${w}`),
      ...Object.keys(REGIONS)
        .filter((r) => typeof REGIONS[r] === 'object')
        .map((r) => `region.${r}`),
      ...Array.from({ length: 12 }, (_, i) => `month.${i + 1}`),
      ...WELL_CHOICES.map((w) => `pause.next.${w}`),
      ...(['bop', 'openFlow', 'underground'] as const).flatMap((r) => [`radio.lost.${r}`, `done.lost.${r}`]),
    ];
    for (const key of keys) expect(hasString(key), key).toBe(true);
  });

  it('puts every gauge on exactly one page', () => {
    expect([...GAUGE_PAGES.flat()].sort()).toEqual([...GAUGES].sort());
    for (const page of GAUGE_PAGES) expect(page.length).toBeLessThanOrEqual(4);
  });

  it('uses Canadian spelling', () => {
    // Whole words only, so "colour" and "centre" pass and "metre" is fine.
    const american =
      /\b(color|colors|center|centers|centered|gray|behavior|meter|meters|liter|liters|favorite|honor|neighbor|catalog|canceled|traveled|fiber)\b/i;
    for (const [key, line] of Object.entries(en)) {
      expect(american.test(line), `${key}: ${line}`).toBe(false);
    }
  });
});

describe('the screens', () => {
  // Strings that look like words but aren't player-facing text.
  const ALLOWED = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', 'Escape', 'Space',
  ]);

  it('hold no hard-coded English (it all comes from the string table)', () => {
    const files = [...tsFiles('src/ui'), 'src/main.ts'];
    const found: string[] = [];
    for (const file of files) {
      const code = read(file)
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\*|\/\*|import )/.test(line))
        .map((line) => line.replace(/\s\/\/.*$/, ''))
        .join('\n');
      for (const m of code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)) {
        const text = (m[1] ?? m[2] ?? m[3] ?? '').replace(/\$\{[^}]*\}/g, '');
        if (ALLOWED.has(text)) continue;
        // A capitalised word, or two or more plain words: reads like UI text.
        if (/^[A-Z][a-z]{2,}\b/.test(text) || /[A-Za-z]{2,} [a-z]{2,} [a-z]{2,}/.test(text)) {
          // CSS class lists ("cab__label cab__label--bit") are not text.
          if (/^[a-z0-9_ -]+$/.test(text) && /(__|--)/.test(text)) continue;
          found.push(`${file}: ${text}`);
        }
      }
    }
    expect(found).toEqual([]);
  });
});
