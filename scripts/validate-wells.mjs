// The well validator (plan v2, Well content pipeline): checks every
// hand-made well, every template and 50 generated wells from each against
// src/data/tuning/wells.json. The checks live in src/sim/wellcheck.ts and
// run as tests/wells/wells.test.ts, which the PR check runs with the rest of
// the tests; this script runs only those, for working on wells.

import { spawnSync } from 'node:child_process';

const run = spawnSync('npx', ['vitest', 'run', 'tests/wells'], { stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(run.status ?? 1);
