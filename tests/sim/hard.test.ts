// Hard rock (docs/rules/COLDSPRING.md, section 4): a layer's `hard` factor
// slows the bit and wears it faster, a tricone less so than a PDC.

import { describe, expect, it } from 'vitest';
import tuning from '../../src/data/tuning/drilling.json';
import { bitWearPct, ropFtPerHr } from '../../src/sim/drilling';

const drill = { rock: 'dolomite', wobKlb: 40, rpm: 140, bitLifePct: 100, overbalancePsi: 200, holePct: 100 } as const;
const wear = { rock: 'dolomite', wobKlb: 40, rpm: 140, feet: 100 } as const;

describe('hard rock', () => {
  it('drills hard times slower, with either bit', () => {
    for (const bit of ['pdc', 'tricone'] as const) {
      const soft = ropFtPerHr({ ...drill, bit });
      expect(ropFtPerHr({ ...drill, bit, hard: 1.5 })).toBeCloseTo(soft / 1.5, 9);
      expect(ropFtPerHr({ ...drill, bit, hard: 1 })).toBeCloseTo(soft, 9);
    }
  });

  it('wears a PDC hard times as fast', () => {
    const soft = bitWearPct({ ...wear, bit: 'pdc' });
    expect(bitWearPct({ ...wear, bit: 'pdc', hard: 1.5 })).toBeCloseTo(soft * 1.5, 9);
  });

  it('wears a tricone by only its share of the extra', () => {
    const soft = bitWearPct({ ...wear, bit: 'tricone' });
    const share = tuning.bit.hardTriconeWearShare;
    expect(bitWearPct({ ...wear, bit: 'tricone', hard: 1.5 })).toBeCloseTo(soft * (1 + 0.5 * share), 9);
    // Never less wear than in ordinary rock.
    expect(bitWearPct({ ...wear, bit: 'tricone', hard: 1.5 })).toBeGreaterThan(soft);
  });
});
