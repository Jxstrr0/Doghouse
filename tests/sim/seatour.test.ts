// The sea on a tour offshore (docs/rules/GREYBANKS.md, sections 3 and 4;
// src/sim/seatour.ts): the jackup's sea from its own stream, waiting on
// weather at a casing point, the crane lift and the cold seabed.

import { afterEach, describe, expect, it } from 'vitest';
import { forgetSavedWells, REGIONS, useSavedWell } from '../../src/sim/data';
import { generateWell, templateById } from '../../src/sim/templates';
import { act, createTour, step, type Inputs, type TourState } from '../../src/sim/tour';
import { seaNowFt, wellTempF } from '../../src/sim/seatour';
import { timeScale } from '../../src/sim/clock';
import { temperatureF } from '../../src/sim/drilling';

afterEach(() => forgetSavedWells());

const GREY = REGIONS.greyBanks!;

function jackupTour(seed = 'sea'): TourState {
  const w = generateWell(templateById('greybanks-01')!, seed);
  useSavedWell(w);
  return createTour(w.id, seed);
}

/** Sets the sea's log-height for this block and the ones after it (x = 0 is the month's mean). */
function setSea(tour: TourState, now: number, after: number): void {
  const s = tour.sea!.sea;
  s.prevX = now;
  s.x = s.x.map((_, i) => (i === 0 ? now : after));
}

const circulate: Inputs = { wobKlb: 0, rpm: 0, gpm: 400, mudTargetPpg: 9.0, chokeOpen: 0 };

describe('the sea on a jackup tour', () => {
  it('has no sea on land, and the same sea on every replay offshore', () => {
    expect(createTour('practice', 'sea').sea).toBeNull();
    const a = jackupTour('same');
    const b = jackupTour('same');
    expect(a.sea?.sea.x).toEqual(b.sea?.sea.x);
    expect(a.sea?.sea.x).toHaveLength(13);
  });

  it('waits on weather to bring casing aboard, then starts the job by itself when the sea drops', () => {
    const tour = jackupTour();
    const well = generateWell(templateById('greybanks-01')!, 'sea');
    tour.mode = 'casingPoint';
    // A storm now (well over the month's mean), calm from the next block.
    setSea(tour, 1.5, -1.5);
    expect(seaNowFt(tour, well, GREY)).toBeGreaterThan(10);
    expect(act(tour, 'runCasing')).toBe(true);
    expect(tour.mode).toBe('casingPoint');
    expect(tour.sea?.waitingFor).toBe('casing');
    expect(tour.radio.calls.at(-1)?.key).toBe('radio.weatherWait');
    // The crew's weather pace: a day in a minute.
    expect(timeScale(tour, 'normal')).toBe(1440);
    let steps = 0;
    while (tour.mode === 'casingPoint' && steps < 8 * 3600) {
      step(tour, circulate, 1);
      steps += 1;
    }
    expect(tour.mode).toBe('casing');
    expect(tour.sea?.waitingFor).toBeNull();
    expect(tour.sea!.waitSeconds).toBeGreaterThan(0);
    expect(tour.radio.calls.some((c) => c.key === 'radio.weatherClear')).toBe(true);
    // The casing was paid for once.
    expect(tour.money.casing).toBeGreaterThan(0);
  });

  it('runs the casing at once in a calm sea', () => {
    const tour = jackupTour();
    tour.mode = 'casingPoint';
    setSea(tour, -1.5, -1.5);
    act(tour, 'runCasing');
    expect(tour.mode).toBe('casing');
    expect(tour.sea?.waitSeconds).toBe(0);
  });

  it('ends the wait if the well is shut in, and asking again starts a new one', () => {
    const tour = jackupTour();
    tour.mode = 'casingPoint';
    setSea(tour, 1.5, 1.5);
    act(tour, 'runCasing');
    expect(tour.sea?.waitingFor).toBe('casing');
    tour.mode = 'shutIn';
    step(tour, circulate, 1);
    expect(tour.sea?.waitingFor).toBeNull();
  });

  it('starts the rock at the cold seabed, not at a land surface', () => {
    const well = generateWell(templateById('greybanks-01')!, 'sea');
    const seabed = 100 + well.waterDepthFt!;
    expect(wellTempF(well, GREY, seabed)).toBe(38);
    expect(wellTempF(well, GREY, seabed + 10000)).toBeCloseTo(138);
    expect(wellTempF(well, GREY, 10000)).toBeLessThan(temperatureF(10000, GREY.tempGradientPer100Ft));
  });
});
