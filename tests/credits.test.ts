// Every outside file must be credited before it ships.
// Pattern from Season Ticket's tests/credits.test.ts, written fresh for Doghouse (now Flare Stack).

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_LICENCES,
  FIELDS,
  NEEDS_AUTHOR,
  readLedger,
  renderCredits,
} from '../scripts/credits.mjs';

interface Row {
  [field: string]: string;
}

const root = join(import.meta.dirname, '..');
const publicDir = join(root, 'public');
const ledger = readLedger() as { rows: Row[] };

/** Every file under a folder, as paths relative to public/ with forward slashes. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...filesUnder(full));
    else out.push(relative(publicDir, full).split(sep).join('/'));
  }
  return out;
}

describe('attribution ledger', () => {
  it('has every field on every row', () => {
    for (const row of ledger.rows) {
      for (const field of FIELDS) {
        expect(typeof row[field], `${row.id ?? '?'}.${field}`).toBe('string');
      }
      expect(row.id, 'id').not.toBe('');
      expect(row.file, `${row.id}.file`).not.toBe('');
      expect(row.title, `${row.id}.title`).not.toBe('');
      expect(row.source_url, `${row.id}.source_url`).not.toBe('');
      expect(row.fetched, `${row.id}.fetched`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('uses unique ids and files', () => {
    const ids = ledger.rows.map((r) => r.id);
    const files = ledger.rows.map((r) => r.file);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(files).size).toBe(files.length);
  });

  it('only uses allowed licences, with an author where one is needed', () => {
    for (const row of ledger.rows) {
      const licence = row.licence ?? '';
      expect(ALLOWED_LICENCES, `${row.id} licence ${licence}`).toContain(licence);
      if (NEEDS_AUTHOR.includes(licence)) {
        expect(row.author, `${row.id} needs an author`).not.toBe('');
      }
    }
  });

  it('marks every ElevenLabs file with its generation id', () => {
    for (const row of ledger.rows.filter((r) => r.licence === 'ElevenLabs')) {
      expect(row.changes, `${row.id} needs its generation id in changes`).toMatch(/generation/i);
    }
  });

  it('points at files that exist', () => {
    const deps = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    for (const row of ledger.rows) {
      const file = row.file ?? '';
      if (file.startsWith('npm:')) {
        expect(deps.dependencies ?? {}, `${row.id}: ${file} in dependencies`).toHaveProperty(
          file.slice(4),
        );
      } else if (file.startsWith('https://')) {
        // Big files live on the studio's assets host, in this game's folder
        // only (the page policy allows nothing else), never in this repo.
        expect(file.startsWith('https://assets.longlight.games/flarestack/'), `${row.id}: ${file} on the assets host`).toBe(true);
      } else if (file.startsWith('tools/')) {
        expect(existsSync(join(root, file)), `${row.id}: ${file} exists`).toBe(true);
      } else {
        expect(existsSync(join(publicDir, file)), `${row.id}: public/${file} exists`).toBe(true);
      }
    }
  });

  it('has a row for every file under public/assets', () => {
    const credited = new Set(ledger.rows.map((r) => r.file));
    const missing = filesUnder(join(publicDir, 'assets')).filter((f) => !credited.has(f));
    expect(missing, 'files with no ledger row').toEqual([]);
  });

  it('has a row for every Blender texture, and packs only copy them unchanged', () => {
    const credited = new Set(ledger.rows.map((r) => r.file));
    const textures = join(root, 'tools', 'blender', 'textures');
    const names = existsSync(textures) ? readdirSync(textures) : [];
    const missing = names.map((n) => `tools/blender/textures/${n}`).filter((f) => !credited.has(f));
    expect(missing, 'Blender textures with no ledger row').toEqual([]);
    // Every picture in a rig pack is either a baked lightmap (ours) or a
    // byte-for-byte copy of a credited texture.
    for (const file of filesUnder(join(publicDir, 'packs'))) {
      const name = file.split('/').pop() ?? '';
      if (!/\.(jpe?g|png|webp|ktx2)$/i.test(name) || /^(day|night)-\d+k\./.test(name)) continue;
      expect(names, `${file} is a copy of a tools/blender/textures file`).toContain(name);
      expect(readFileSync(join(publicDir, file)).equals(readFileSync(join(textures, name))), `${file} matches its source`).toBe(true);
    }
  });

  it('matches CREDITS.md (run `npm run credits` if this fails)', () => {
    const written = readFileSync(join(root, 'CREDITS.md'), 'utf8');
    expect(written).toBe(renderCredits(ledger));
  });
});
