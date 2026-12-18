// The recorded crew voices: every line has its file, its script-sheet row
// and its credit; every radio call the sim can make is either voiced or on
// the short list of calls still waiting for a recording; pools pick the same
// line every time for the same call.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import esker from '../../src/data/voice/esker.json';
import ledger from '../../credits/ledger.json';
import { en as strings } from '../../src/data/strings/en';
import { ROCKS } from '../../src/sim/data';
import { cuesBetween, snapshot, type SoundSnapshot } from '../../src/audio/cues';
import { LAMPS, type LampId, type LampLevel } from '../../src/sim/alarms';
import { VOICE_PACKS, voiceFile, voiceKey, voiceLineFor, voiceLineForEvent } from '../../src/audio/voice';
import { say } from '../../src/sim/radio';
import { createTour } from '../../src/sim/tour';

const root = join(__dirname, '..', '..');
const packDir = (pack: string) => join(root, 'public', pack);

/** Radio calls with no recorded line yet. They click (and beep if urgent) and show on the strip. */
const NOT_VOICED = [
  // Grey Banks (milestone 11): routine radio, kept as text (Kelbo, 18 Dec 2026: voice stays modest).
  'radio.nearMiss.struckByLoad',
  'radio.weatherWait',
  'radio.weatherWaitLong',
  'radio.weatherClear',
  'radio.pitCallSteady',
  'radio.pitCallUp',
  'radio.pitCallDown',
  'radio.frozen',
  'radio.steamStart',
  'radio.steamDone',
  'radio.freshCrew',
  'radio.crewChange',
  // The Senior kill sheet's check results stay radio text: recorded voice is kept
  // to key callouts, danger, tutorial and prep (Kelbo, 18 Dec 2026).
  'radio.killSheetWrong',
  'radio.killSheetRight',
  // Built from the incident list, never said: sour gas work doesn't roll for a near miss.
  'radio.nearMiss.gasExposure',
  // Milestone 10's directional calls: text with the radio crackle until the
  // Fireweed voice batch is quoted and Kelbo says yes.
  'radio.stall',
  'radio.ddCurve',
  'radio.ddCurveAll',
  'radio.ddCurveRotate',
  'radio.ddDone',
  'radio.ddWantHigh',
  'radio.ddWantLow',
  'radio.ddStopSlide',
  'radio.ddWontSlide',
  'radio.ddGiveUp',
  'radio.ddLanded',
  'radio.ddLandedOut',
  'radio.ddHigh',
  'radio.ddLow',
  'radio.ddOutAbove',
  'radio.ddOutBelow',
  // Ossara's salt and heat calls stay radio text: recorded voice is kept to key
  // callouts and danger (Kelbo, 18 Dec 2026), and these are routine.
  'radio.saltTight',
  'radio.mwdDark',
  'radio.mwdBack',
  'radio.drillingBreakLate',
  'radio.heatOn',
  'radio.heatOff',
  // Stuck pipe (0.9.1.0) is radio text for now: no voice batch was quoted for it.
  'radio.stuckDifferential',
  'radio.stuckPackOff',
  'radio.stuckSalt',
  'radio.jarNo',
  'radio.jarFree',
  'radio.fishStart',
  'radio.fishDone',
  'radio.sidetrack',
  'radio.sidetrackDone',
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

/** The rows of every script sheet: Esker's audio/script.csv and Coldspring's audio/script-coldspring.csv. */
function csvRows(): Record<string, string>[] {
  return ['script.csv', 'script-coldspring.csv'].flatMap((name) => sheetRows(name));
}

function sheetRows(name: string): Record<string, string>[] {
  const [head, ...lines] = readFileSync(join(root, 'audio', name), 'utf8').trim().split(/\r?\n/);
  const cols = head!.split(',');
  return lines.map((line) => {
    // Quoted cells may hold commas.
    const cells = [...line.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1]!.replace(/^"|"$/g, '').replace(/""/g, '"'));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
  });
}

describe('the recorded voice packs', () => {
  it('has a file, a script-sheet row with its generation id, and a credit for every line', () => {
    const rows = new Map(csvRows().map((r) => [r.line_id, r]));
    const credited = new Set(ledger.rows.map((r) => r.file));
    expect(Object.keys(esker.lines)).toHaveLength(108);
    for (const pack of VOICE_PACKS) {
      const files = new Set(readdirSync(packDir(pack.pack)));
      const lineIds = Object.keys(pack.lines);
      for (const id of lineIds) {
        const file = pack.lines[id]!.file;
        expect(voiceFile(id)).toBe(`${pack.pack}${file}`);
        expect(files.has(file), `${id}: ${file} is in ${pack.pack}`).toBe(true);
        const row = rows.get(id);
        expect(row?.file_name, `${id} on a script sheet`).toBe(file);
        expect(row?.status).toBe('generated');
        expect(row?.generation_id).toMatch(/^[A-Za-z0-9]{20}$/);
        expect(credited.has(`${pack.pack}${file}`), `${id} has a ledger row`).toBe(true);
      }
      // Nothing in the pack that isn't a line.
      expect([...files].sort()).toEqual(lineIds.map((id) => pack.lines[id]!.file).sort());
    }
  });

  it('uses every recorded line, on a radio call or a named event', () => {
    for (const pack of VOICE_PACKS) {
      const used = [...Object.values(pack.radio), ...Object.values(pack.events)].flat();
      expect([...new Set(used)].sort(), pack.pack).toEqual(Object.keys(pack.lines).sort());
    }
  });

  it('voices each call and event in one pack only, and never reuses a line id', () => {
    for (const part of ['radio', 'events', 'lines'] as const) {
      const keys = VOICE_PACKS.flatMap((p) => Object.keys(p[part]));
      expect(keys.length, part).toBe(new Set(keys).size);
    }
  });

  it('voices every radio call the sim makes, apart from a short known list', () => {
    const radio = Object.assign({}, ...VOICE_PACKS.map((p) => p.radio)) as Record<string, string[]>;
    const voiced = new Set(Object.keys(radio).map((k) => k.split(':')[0]));
    const missing = simRadioKeys().filter((k) => !voiced.has(k) && !NOT_VOICED.includes(k));
    expect(missing, 'radio calls with no voice and not on NOT_VOICED').toEqual([]);
    // And the map names only real calls (a typo would never play).
    for (const key of Object.keys(radio)) expect(strings, key).toHaveProperty(key.split(':')[0]!);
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
    expect(heard.size).toBe(esker.radio['radio.connection'].length);
    expect(voiceKey({ key: 'radio.newRock', params: { rock: 'coal' } })).toBe('radio.newRock:coal');
    expect(voiceLineFor({ id: 1, key: 'radio.pitCallSteady', params: {} })).toBeNull();
    expect(voiceLineForEvent('costDanger')).toBe('DOG-CMAN-0003');
    // A Coldspring call finds its line in the second pack.
    expect(voiceLineFor({ id: 2, key: 'radio.h2sMasks', params: { ppm: 16 } })).toBe('DOG-PUSH-0060');
    expect(voiceFile('DOG-PUSH-0060')).toBe('packs/voice-coldspring/dog_toolpush_dog-push-0060.mp3');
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

  it('stays out of the first load, each region pack under 3 MB (npm run size checks the streamed total)', () => {
    for (const { pack } of VOICE_PACKS) {
      const bytes = readdirSync(packDir(pack)).reduce((sum, f) => sum + readFileSync(join(packDir(pack), f)).length, 0);
      expect(bytes, pack).toBeLessThan(3_000_000);
    }
  });
});
