// A hand-made horizontal well for the directional tests (docs/rules/FIREWEED.md):
// the triple, intermediate casing already set at 7,200 ft, the bit just above
// a kickoff at 7,264 ft, an 8 degree per 100 ft curve landing at about
// 7,980 ft TVD in a 250 ft target shale (thick, so a slide all the way round lands in it), and a 3,000 ft lateral. Not a career
// well: the tests play it through useSavedWell.

import type { WellSpec } from '../../../src/sim/data';

export const LATERAL: WellSpec = {
  id: 'lateral-test',
  region: 'coldspring',
  rig: 'triple',
  bit: 'pdc',
  tdFt: 7264 + 1125 + 3000,
  shoeFt: 7200,
  casingPoints: [],
  truthIsForecast: true,
  startDepthFt: 7250,
  startMudPpg: 11.2,
  start: { month: 6, day: 10, minute: 480 },
  path: { kopFt: 7264, burPer100Ft: 8, lateralFt: 3000 },
  layers: [
    { rock: 'shale', topFt: 0, baseFt: 7000, porePpg: 9.0, fracPpg: 15.5, cPerm: 0 },
    { rock: 'limestone', topFt: 7000, baseFt: 7760, porePpg: 10.4, fracPpg: 15.0, cPerm: 0.0005, fluid: 'water' },
    { rock: 'shale', topFt: 7760, baseFt: 8010, porePpg: 10.8, fracPpg: 14.6, cPerm: 0.0005, fluid: 'gas', target: true },
    { rock: 'limestone', topFt: 8010, baseFt: 9000, porePpg: 10.8, fracPpg: 15.2, cPerm: 0.0005, fluid: 'water' },
  ],
};
