// The recorded crew voices: every line has its file, its script-sheet row
// and its credit; every radio call the sim can make is either voiced or on
// the short list of calls still waiting for a recording; pools pick the same
// line every time for the same call.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import pack from '../../src/data/voice/esker.json';
import ledger from '../../credits/ledger.json';
import { en as strings } from '../../src/data/strings/en';
import { ROCKS } from '../../src/sim/data';
import { cuesBetween, snapshot, type SoundSnapshot } from '../../src/audio/cues';
import { LAMPS, type LampId, type LampLevel } from '../../src/sim/alarms';
import { VOICE_PACK, voiceFile, voiceKey, voiceLineFor, voiceLineForEvent } from '../../src/audio/voice';
import { say } from '../../src/sim/radio';
import { createTour } from '../../src/sim/tour';

const root = join(__dirname, '..', '..');
const packDir = join(root, 'public', VOICE_PACK);

/** Radio calls with no recorded line yet. They click (and beep if urgent) and show on the strip. */
const NOT_VOICED = [
  'radio.pitCallSteady',
  'radio.pitCallUp',
  'radio.pitCallDown',
  'radio.frozen',
  'radio.steamStart',
  'radio.steamDone',
  'radio.freshCrew',
  'radio.crewChange',
  'radio.washout',
  // Milestone 9's brake call: waits for the next voice batch.
  'radio.overload',
  // Milestone 8's sour gas calls: text with the radio crackle until Kelbo
  // says yes to a quote for the Coldspring voice batch.
  'radio.h2sWarn',
  'radio.h2sMasks',
  'radio.h2sClear',
  'radio.h2sStop',
  'radio.h2sGo',
  'radio.h2sTreat',
  'radio.h2sTreated',
  'radio.h2sExposure',
  // Milestone 10's directional calls: text with the radio crackle until the
  // Fireweed voice batch is quoted and Kelbo says yes.
  'radio.stall',
  // Built from the incident list, never said: sour gas work doesn't roll for a near miss.
  'radio.nearMiss.gasExposure',
];

/** Every radio key the sim can say: plain keys in src/sim, plus the ones it builds. */
function simRadioKeys(): string[] {
  const dir = join(root, 'src', 'sim');
  const keys = new Set<string>();
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    const text = readFileSync(join(dir, f), 'utf8');
    for (const m of text.matchAll(/'(radio\.[A-Za-z.]+)'/g)) keys.add(m[1]!);
  }
  // Built from a value: `radio.lost.${reason}` and `radio.nearMiss.${what}`.
  for (const k of Object.keys(strings)) {
    if (k.startsWith('radio.lost.') || k.startsWith('radio.nearMiss.')) keys.add(k);
  }
  for (const k of ['radio.label', 'radio.log', 'radio.quiet']) keys.delete(k); // screen labels, not calls
  return [...keys].sort();
}

function csvRows(): Record<string, string>[] {
  const [head, ...lines] = readFileSync(join(root, 'audio', 'script.csv'), 'utf8').trim().split(/\r?\n/);
  const cols = head!.split(',');
  return lines.map((line) => {
    // Quoted cells may hold commas.
    const cells = [...line.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1]!.replace(/^"|"$/g, '').replace(/""/g, '"'));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
  });
}

describe('the Esker voice pack', () => {
  const lineIds = Object.keys(pack.lines);

  it('has a file, a script-sheet row with its generation id, and a credit for every line', () => {
    const files = new Set(readdirSync(packDir));
    const rows = new Map(csvRows().map((r) => [r.line_id, r]));
    const credited = new Set(ledger.rows.map((r) => r.file));
    expect(lineIds).toHaveLength(108);
    for (const id of lineIds) {
      const file = voiceFile(id)!;
      expect(files.has(file), `${id}: ${file} is in the pack`).toBe(true);
      const row = rows.get(id);
      expect(row?.file_name, `${id} in audio/script.csv`).toBe(file);
      expect(row?.status).toBe('generated');
      expect(row?.generation_id).toMatch(/^[A-Za-z0-9]{20}$/);
      expect(credited.has(`${VOICE_PACK}${file}`), `${id} has a ledger row`).toBe(true);
    }
    // Nothing in the pack that isn't a line.
    expect([...files].sort()).toEqual(lineIds.map((id) => voiceFile(id)).sort());
  });

  it('uses every recorded line, on a radio call or a named event', () => {
    const used = [...Object.values(pack.radio), ...Object.values(pack.events)].flat();
    expect([...new Set(used)].sort()).toEqual([...lineIds].sort());
  });

  it('voices every radio call the sim makes, apart from a short known list', () => {
    const voiced = new Set(Object.keys(pack.radio).map((k) => k.split(':')[0]));
    const missing = simRadioKeys().filter((k) => !voiced.has(k) && !NOT_VOICED.includes(k));
    expect(missing, 'radio calls with no voice and not on NOT_VOICED').toEqual([]);
    // And the map names only real calls (a typo would never play).
    for (const key of Object.keys(pack.radio)) expect(strings, key).toHaveProperty(key.split(':')[0]!);
  });

  it('has a line for every rock the mud logger can call', () => {
    for (const rock of Object.keys(ROCKS)) {
      expect(voiceLineFor({ id: 1, key: 'radio.newRock', params: { rock, depthFt: 900 } }), rock).not.toBeNull();
    }
  });

  it('picks from a pool by the call id: the same call always gets the same line, and every line gets a turn', () => {
    const call = (id: number) => ({ id, key: 'radio.connection', params: {} });
    expect(voiceLineFor(call(7))).toBe(voiceLineFor(call(7)));
    const heard = new Set(Array.from({ length: 12 }, (_, i) => voiceLineFor(call(i + 1))));
    expect(heard.size).toBe(pack.radio['radio.connection'].length);
    expect(voiceKey({ key: 'radio.newRock', params: { rock: 'coal' } })).toBe('radio.newRock:coal');
    expect(voiceLineFor({ id: 1, key: 'radio.pitCallSteady', params: {} })).toBeNull();
    expect(voiceLineForEvent('costDanger')).toBe('DOG-CMAN-0003');
  });

  it('puts the line on the radio cue, and the company man on the COST lamp', () => {
    const tour = createTour('first', 'voice-test');
    const before = snapshot(tour);
    say(tour.radio, tour.seconds, 'floorhand', 'radio.connection', 'info');
    const after = snapshot(tour);
    const cue = cuesBetween(before, after).find((c) => c.kind === 'radio');
    expect(cue).toEqual({ kind: 'radio', urgency: 'info', line: voiceLineFor(tour.radio.calls.at(-1)!) });

    const lamps = Object.fromEntries(LAMPS.map((id) => [id, 'off'])) as Record<LampId, LampLevel>;
    const quiet: SoundSnapshot = { lamps, radioId: 1, radioUrgency: 'info', radioLine: null, radioKey: null, mode: 'drilling' };
    const cost = (level: LampLevel): SoundSnapshot => ({ ...quiet, lamps: { ...lamps, cost: level } });
    expect(cuesBetween(quiet, cost('warn'))).toContainEqual({ kind: 'voice', line: 'DOG-CMAN-0002' });
    expect(cuesBetween(cost('warn'), cost('danger'))).toContainEqual({ kind: 'voice', line: 'DOG-CMAN-0003' });
    // Coming back down from red to amber is not a new warning.
    expect(cuesBetween(cost('danger'), cost('warn')).some((c) => c.kind === 'voice')).toBe(false);
  });

  it('stays out of the first load and inside the streamed budget with the rig', () => {
    const bytes = readdirSync(packDir).reduce((sum, f) => sum + readFileSync(join(packDir, f)).length, 0);
    expect(bytes).toBeLessThan(3_000_000);
  });
});
