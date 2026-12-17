// The recorded machinery pack: every file the game loads is there, credited,
// and small; the loops' lengths in the tuning fit the files.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import t from '../../src/data/tuning/audio.json';
import { MACHINERY_FILES } from '../../src/audio/cues';

const DIR = 'public/packs/machinery/';
const ledger = JSON.parse(readFileSync('credits/ledger.json', 'utf8')) as { rows: { file: string; licence: string }[] };

describe('the machinery pack', () => {
  it('holds exactly the files the game loads, each with a credit', () => {
    expect(t.machinery.recorded.pack).toBe('packs/machinery/');
    const files = readdirSync(DIR).sort();
    expect(files).toEqual(MACHINERY_FILES.map((name) => `${name}.mp3`).sort());
    for (const file of files) {
      const row = ledger.rows.find((r) => r.file === `packs/machinery/${file}`);
      expect(row, `${file} needs a ledger row`).toBeDefined();
    }
  });

  it('gives every loop a length, padded on both sides in its file', () => {
    const r = t.machinery.recorded;
    for (const name of ['engine', 'pump', 'rotary'] as const) {
      const seconds = r.loopSeconds[name];
      expect(seconds).toBeGreaterThan(1);
      // At 64 kbps a file holds about 8 kB a second: loop plus both pads.
      const kb = statSync(`${DIR}${name}.mp3`).size / 1000;
      expect(kb).toBeGreaterThan((seconds + 2 * r.loopPadSeconds) * 7.5);
      expect(kb).toBeLessThan((seconds + 2 * r.loopPadSeconds) * 8.5 + 2);
    }
  });

  it('stays small: under 300 kB for the lot', () => {
    const total = MACHINERY_FILES.reduce((sum, name) => sum + statSync(`${DIR}${name}.mp3`).size, 0);
    expect(total).toBeLessThan(300_000);
  });
});
