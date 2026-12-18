// A hand-made vertical well with a thick salt for the salt and oil-mud tests
// (docs/rules/OSSARA.md, section 3): Fireweed (so the plan screen offers
// oil-based mud), the triple, surface casing at 6,000 ft, the bit just above
// a 1,500 ft salt from 8,000 to 9,500 ft. At its base the salt is about
// 155 °F, so it wants about 13.6 ppg to stand still; the well starts on
// 10.0 ppg, so open salt creeps. Not a career well: the tests play it
// through useSavedWell.

import type { WellSpec } from '../../../src/sim/data';

export const SALT: WellSpec = {
  id: 'salt-test',
  region: 'fireweed',
  rig: 'triple',
  bit: 'pdc',
  tdFt: 10000,
  shoeFt: 6000,
  casingPoints: [],
  truthIsForecast: true,
  startDepthFt: 7990,
  startMudPpg: 10.0,
  start: { month: 6, day: 10, minute: 480 },
  layers: [
    { rock: 'shale', topFt: 0, baseFt: 6000, porePpg: 9.0, fracPpg: 15.5, cPerm: 0 },
    { rock: 'limestone', topFt: 6000, baseFt: 8000, porePpg: 9.2, fracPpg: 16.0, cPerm: 0 },
    { rock: 'salt', topFt: 8000, baseFt: 9500, porePpg: 9.2, fracPpg: 18.0, cPerm: 0 },
    { rock: 'limestone', topFt: 9500, baseFt: 10000, porePpg: 9.4, fracPpg: 16.0, cPerm: 0 },
  ],
};
