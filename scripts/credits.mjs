// Credits from the attribution ledger.
//
// credits/ledger.json is the single list of every outside file in the game.
// This script turns it into CREDITS.md. Run it with `npm run credits` after
// editing the ledger. tests/credits.test.ts checks the ledger and fails if
// CREDITS.md is out of date, so the two can never drift apart.
//
// Plain Node, no packages.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Licences the studio allows. Never NC, ND, SA or "personal use only". */
export const ALLOWED_LICENCES = [
  'CC0-1.0',
  'CC-BY-3.0',
  'CC-BY-4.0',
  'OFL-1.1',
  'MIT',
  'Apache-2.0',
  'Mixamo',
  'ElevenLabs',
];

/** Licences that need the author named. */
export const NEEDS_AUTHOR = ['CC-BY-3.0', 'CC-BY-4.0', 'OFL-1.1', 'MIT', 'Apache-2.0'];

export const FIELDS = [
  'id',
  'file',
  'title',
  'author',
  'source_url',
  'licence',
  'changes',
  'fetched',
  'used_in',
];

const LEDGER = new URL('../credits/ledger.json', import.meta.url);
const CREDITS = new URL('../CREDITS.md', import.meta.url);

export function readLedger() {
  return JSON.parse(readFileSync(LEDGER, 'utf8'));
}

/** Markdown-safe cell text. */
function cell(text) {
  return String(text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

/** Builds CREDITS.md text from the ledger object. */
export function renderCredits(ledger) {
  const rows = [...ledger.rows].sort((a, b) => a.id.localeCompare(b.id));
  const lines = [
    '# Credits',
    '',
    '<!-- Written by scripts/credits.mjs from credits/ledger.json. Do not edit by hand. -->',
    '',
    'Flare Stack is made by Kelbo / Longlight Interactive.',
    '',
  ];
  if (rows.length === 0) {
    lines.push('No outside files are used yet.', '');
    return lines.join('\n');
  }
  lines.push(
    '| What | By | Licence | Source | Changes |',
    '| --- | --- | --- | --- | --- |',
  );
  for (const r of rows) {
    const source = r.source_url ? `[link](${r.source_url})` : '';
    lines.push(
      `| ${cell(r.title)} | ${cell(r.author || 'unknown')} | ${cell(r.licence)} | ${source} | ${cell(r.changes)} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

// Run directly: rewrite CREDITS.md.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(CREDITS, renderCredits(readLedger()));
  console.log('CREDITS.md written.');
}
