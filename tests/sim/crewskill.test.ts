// Crew skill (docs/rules/OSSARA.md, section 7): what the stars do to a tour.

import { describe, expect, it } from 'vitest';
import { callFactor, connectionFactor, incidentFactor, wageDollarsPerDay } from '../../src/sim/crewskill';
import { RIGS } from '../../src/sim/data';
import { createTour, rigOf } from '../../src/sim/tour';

describe('crew stars', () => {
  it('change nothing at 3 stars', () => {
    expect(connectionFactor(3)).toBe(1);
    expect(incidentFactor(3)).toBe(1);
    expect(callFactor(3)).toBe(1);
    expect(wageDollarsPerDay(3)).toBe(0);
    const tour = createTour('practice', 'stars');
    expect(tour.crew.stars).toBe(3);
    expect(rigOf(tour).connectionMinutes).toBe(RIGS.single.connectionMinutes);
  });

  it('follow the rules page: 5 stars x0.84 connections, x0.7 incidents and calls, $3,000 a day; 1 star the reverse, $2,000 a day less', () => {
    expect(connectionFactor(5)).toBeCloseTo(0.84, 9);
    expect(connectionFactor(1)).toBeCloseTo(1.16, 9);
    expect(incidentFactor(5)).toBeCloseTo(0.7, 9);
    expect(incidentFactor(1)).toBeCloseTo(1.3, 9);
    expect(callFactor(4)).toBeCloseTo(0.85, 9);
    expect(wageDollarsPerDay(5)).toBe(3000);
    expect(wageDollarsPerDay(1)).toBe(-2000);
    // Out of range is held to 1 to 5.
    expect(connectionFactor(9)).toBe(connectionFactor(5));
  });

  it("go on the tour's rig: quicker connections and the wages on the day rate", () => {
    const tour = createTour('practice', 'stars', undefined, undefined, 5);
    const rig = rigOf(tour);
    const base = RIGS.single; // the practice well is on the single
    expect(rig.connectionMinutes).toBeCloseTo(base.connectionMinutes * 0.84, 9);
    expect(rig.dayRate).toBe(base.dayRate + 3000);
  });
});
