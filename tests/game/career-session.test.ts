// The career in the session: taking a well off the job board, spud, paying
// the finished well in once, the shop, and the career surviving a save.

import { afterEach, describe, expect, it } from 'vitest';
import { jobBoard } from '../../src/game/career';
import { migrate } from '../../src/game/save/migrations';
import { buyKitFor, buyRigFor, newTour, payCareerWell, sessionFromSave, spud, startCareer, takeOffer, toSave } from '../../src/game/session';
import { NO_ASSISTS, setAssists } from '../../src/sim/assists';
import { forgetSavedWells } from '../../src/sim/data';
import { defaultChoices } from '../../src/sim/plan';
import { getWell } from '../../src/sim/tour';

afterEach(() => forgetSavedWells());

describe('a career well', () => {
  it("opens on the plan screen with Sundog's rig and kit, and spud keeps them", () => {
    const session = newTour();
    const career = startCareer(session, 'flow');
    session.career = { ...career, money: 250000 };
    expect(buyKitFor(session, 'ironRoughneck', true)).toBeNull();
    const offer = jobBoard(career)[0]!;
    takeOffer(session, offer);
    const well = getWell(session.tour.wellId);
    expect(session.planning).toBe(true);
    expect(session.guide).toBeNull();
    expect(well.template).toBe(offer.templateId);
    expect(well.contracts).toEqual(['daywork']);
    expect(session.tour.kit).toEqual([{ id: 'ironRoughneck', secondHand: true }]);
    setAssists(session.tour, { ...NO_ASSISTS, slowerKicks: true });
    spud(session, defaultChoices(well));
    expect(session.planning).toBe(false);
    expect(session.tour.kit).toEqual([{ id: 'ironRoughneck', secondHand: true }]);
    expect(session.tour.assists.slowerKicks).toBe(true);
    expect(session.tour.assistedEver).toBe(true);
  });

  it('is paid into the career once, when it ends', () => {
    const session = newTour();
    const career = startCareer(session, 'pay');
    takeOffer(session, jobBoard(career)[0]!);
    spud(session, defaultChoices(getWell(session.tour.wellId)));
    expect(payCareerWell(session)).toBeNull(); // still drilling
    const tour = session.tour;
    tour.seconds = 6 * 3600;
    tour.money.rig = 25000;
    tour.holeDepthFt = getWell(tour.wellId).tdFt;
    tour.mode = 'done';
    const change = payCareerWell(session);
    expect(change).not.toBeNull();
    expect(session.career?.log).toHaveLength(1);
    expect(session.career?.log[0]).toMatchObject({ wellId: tour.wellId, contract: 'daywork', outcome: 'handedOver', assisted: false });
    expect(session.career?.money).toBe(15000 + Math.round(change!.career.log[0]!.profit));
    expect(payCareerWell(session)).toBeNull();
    // The next board is a new draw.
    expect(jobBoard(session.career!)[0]?.wellSeed).not.toBe(jobBoard(career)[0]?.wellSeed);
  });

  it('pays nothing into free play', () => {
    const session = newTour();
    session.tour.mode = 'done';
    expect(payCareerWell(session)).toBeNull();
    expect(buyKitFor(session, 'pvt', false)).toBe('money');
  });

  it('refuses the double to a relief driller', () => {
    const session = newTour();
    startCareer(session, 'rig');
    expect(buyRigFor(session, 'double')).toBe('rank');
    session.career = { ...session.career!, rank: 'driller', money: 1_000_000 };
    expect(buyRigFor(session, 'double')).toBeNull();
    expect(session.career?.rig).toBe('double');
  });

  it('keeps the career through a save and a load', () => {
    const session = newTour();
    startCareer(session, 'save');
    buyKitFor(session, 'pvt', false);
    takeOffer(session, jobBoard(session.career!)[0]!);
    const save = migrate(JSON.parse(JSON.stringify(toSave(session))));
    const loaded = sessionFromSave(save, session.settings);
    expect(loaded.career).toEqual(session.career);
    expect(getWell(loaded.tour.wellId).operator).toBeDefined();
  });
});
