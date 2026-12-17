// First-load size check.
//
// The plan's budget: the first load (the page, the code, the starter rig and
// the first region) stays under 6 MB. Later region and rig packs go in
// dist/packs/ and load only when first needed, so they don't count here.
//
// Run after `npm run build`. Exits with an error (a red PR check) if the
// first load is over budget. Plain Node, no packages.

import { appendFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const BUDGET_BYTES = 6_000_000; // 6 MB
// The starter rig (and the decoders that unpack it), streamed in after the
// first frame: plan v2 gives the starter rig and Esker Plains 8 MB.
const PACK_BUDGET_BYTES = 8_000_000;
const DIST = 'dist';
const LAZY_FOLDER = 'packs/'; // loaded later, not part of the first load

if (!existsSync(DIST)) {
  console.error('No dist/ folder. Run `npm run build` first.');
  process.exit(1);
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push({ path: relative(DIST, full).split(sep).join('/'), bytes: statSync(full).size });
  }
  return out;
}

const files = walk(DIST).filter((f) => !f.path.startsWith(LAZY_FOLDER));
const total = files.reduce((sum, f) => sum + f.bytes, 0);
const mb = (b) => (b / 1_000_000).toFixed(2);
const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 5);

const packs = walk(DIST).filter((f) => f.path.startsWith(LAZY_FOLDER));
const packTotal = packs.reduce((sum, f) => sum + f.bytes, 0);
const packOk = packTotal <= PACK_BUDGET_BYTES;

const ok = total <= BUDGET_BYTES && packOk;
const lines = [
  `First load: ${mb(total)} MB of ${mb(BUDGET_BYTES)} MB (${files.length} files) ${total <= BUDGET_BYTES ? 'OK' : 'OVER BUDGET'}`,
  `Streamed after the first frame (packs/): ${mb(packTotal)} MB of ${mb(PACK_BUDGET_BYTES)} MB ${packOk ? 'OK' : 'OVER BUDGET'}`,
  'Largest files:',
  ...largest.map((f) => `  ${mb(f.bytes).padStart(6)} MB  ${f.path}`),
];
console.log(lines.join('\n'));

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### First-load size\n\n${total <= BUDGET_BYTES ? '✅' : '❌'} ${mb(total)} MB of ${mb(BUDGET_BYTES)} MB\n\n` +
      `${packOk ? '✅' : '❌'} streamed packs ${mb(packTotal)} MB of ${mb(PACK_BUDGET_BYTES)} MB\n\n` +
      largest.map((f) => `- ${mb(f.bytes)} MB \`${f.path}\``).join('\n') +
      '\n',
  );
}

if (!ok) process.exit(1);
