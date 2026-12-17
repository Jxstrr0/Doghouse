import { describe, expect, it } from 'vitest';
import tuning from '../../src/data/tuning/render.json';
import { rigPose } from '../../src/render/pose';
import { RIGS } from '../../src/sim/data';
import { createTour, getWell } from '../../src/sim/tour';

const FT = 0.3048;

describe('rig floor pose', () => {
  const tour = createTour('practice', 'pose-test');
  const rig = RIGS[getWell(tour.wellId).rig];
  const low = tuning.rig.stickUp;
  const high = low + rig.standFt * FT;

  it('hangs the top drive a stand up at the start and brings it down as the stand is drilled', () => {
    const t = structuredClone(tour);
    expect(rigPose(t, 0).quillM).toBeCloseTo(high, 5);
    t.holeDepthFt = t.nextConnectionFt - rig.standFt / 2;
    expect(rigPose(t, 0).quillM).toBeCloseTo((low + high) / 2, 5);
    t.holeDepthFt = t.nextConnectionFt;
    expect(rigPose(t, 0).quillM).toBeCloseTo(low, 5);
  });

  it('runs a connection: slips in, top drive up, new joint, slips out', () => {
    const t = structuredClone(tour);
    t.mode = 'connection';
    const total = rig.connectionMinutes * 60;
    const at = (p: number) => {
      t.modeSecondsLeft = total * (1 - p);
      return rigPose(t, 0);
    };
    expect(at(0).slips).toBe(true);
    expect(at(0).quillM).toBeCloseTo(low, 5);
    expect(at(0.5).quillM).toBeGreaterThan(low);
    expect(at(0.7).quillM).toBeCloseTo(high, 5);
    expect(at(0.7).newJoint).toBe(true);
    expect(at(0.99).slips).toBe(false);
    expect(at(0.3).rpm).toBe(0);
    expect(at(0.3).gpm).toBe(0);
  });

  it('turns the pipe at the rotary speed while drilling', () => {
    const t = structuredClone(tour);
    t.live.rpm = 120;
    expect(rigPose(t, 0).rpm).toBe(120);
  });

  it('never changes the tour', () => {
    const t = structuredClone(tour);
    const before = JSON.stringify(t);
    for (const mode of ['drilling', 'connection', 'trip', 'casing', 'shutIn', 'lost'] as const) {
      t.mode = mode;
      rigPose(t, 12.3);
    }
    t.mode = tour.mode;
    expect(JSON.stringify(t)).toBe(before);
  });
});
