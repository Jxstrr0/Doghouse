// Runs the balance bot's full report (plan v2.1, Tests and tools) and
// writes docs/BALANCE.md. Plain Node: it runs the bot's test file with
// BALANCE=full. Takes a while (about 20 minutes); the PR check runs only
// the short smoke run.
//
//   npm run balance                      25 seeds a driver (50 careful)
//   BALANCE_SEEDS=5 npm run balance      a quick look
//   BALANCE_REGION=coldspring npm run balance
//                                        Coldspring Foothills instead:
//                                        docs/BALANCE-COLDSPRING.md

import { spawnSync } from 'node:child_process';

const result = spawnSync('npx', ['vitest', 'run', 'tests/balance/balance.test.ts'], {
  stdio: 'inherit',
  env: { ...process.env, BALANCE: 'full' },
});
const file = process.env.BALANCE_REGION === 'coldspring' ? 'docs/BALANCE-COLDSPRING.md' : 'docs/BALANCE.md';
if (result.status === 0) console.log(`Balance report written to ${file}`);
process.exit(result.status ?? 1);
