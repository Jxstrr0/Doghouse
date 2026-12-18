// What a well pays (plan v2, "Contracts" and "Money and reputation"): the
// settlement at the end of a well, read by the well report and its share
// card. It works for a well handed over, a well lost, and a well still
// being drilled (what it would pay if it stopped now).
//
// Pure: it reads the tour and the economy sheet (src/data/tuning/economy.json)
// and changes nothing.

import economy from '../data/tuning/economy.json';
import { kickGrade } from '../sim/kill';
import { markupScale, type ContractType } from '../sim/plan';
import { getWell, inZonePct, rigOf, type TourState } from '../sim/tour';

/** Why reputation moved, for the report to name each line. */
export type ReputationReason =
  | 'cleanWell'
  | 'underPar'
  | 'kickKilledCleanly'
  | 'bigKick'
  | 'blowout'
  | 'recordable'
  | 'lostTime'
  | 'h2sExposure'
  | 'inZone'
  | 'outOfZone';

export interface Settlement {
  contract: ContractType;
  outcome: 'handedOver' | 'lost' | 'drilling';
  parHours: number;
  hours: number;
  /** What Sundog is paid for the work, dollars. */
  fee: number;
  /** Daywork's safety and quality bonus, dollars (0 on other contracts). */
  bonus: number;
  /** What the well cost, dollars. Rig time is Sundog's own cost of running the rig. */
  /** repairs: a blowout's fire damage to the rig, paid by Sundog on any contract. */
  costs: { rig: number; repairs: number; bits: number; mud: number; casing: number; other: number };
  /** Who paid the bits, mud and casing: the operator on daywork, Sundog otherwise. */
  consumablesPaidBy: 'operator' | 'sundog';
  /** Fee and bonus less what Sundog paid, dollars. */
  profit: number;
  reputation: { change: number; reasons: { id: ReputationReason; change: number }[] };
}

/** The settlement for a tour: final once it's handed over or lost, an estimate while drilling. */
export function settle(tour: TourState): Settlement {
  const well = getWell(tour.wellId);
  const plan = tour.plan;
  const c = economy.contracts;
  const outcome = tour.lost ? 'lost' : tour.mode === 'done' ? 'handedOver' : 'drilling';
  const hours = tour.seconds / 3600;
  const weatherHours = (tour.sea?.waitSeconds ?? 0) / 3600;
  // A blowout's fire damages the rig: Sundog pays the repairs on any contract.
  const repairs = outcome === 'lost' ? rigOf(tour).price * economy.blowout.repairShare : 0;
  // Other: fishing tools, string left in the hole and whipstocks after stuck pipe.
  const costs = { rig: tour.money.rig, repairs, bits: tour.money.bits, mud: tour.money.mud, casing: tour.money.casing, other: tour.stuck.dollars };
  const consumables = costs.bits + costs.mud + costs.casing + costs.other;
  const wellCost = costs.rig + consumables;

  let fee = 0;
  let bonus = 0;
  switch (plan.contract) {
    case 'daywork':
      // Every rig hour is paid, even on a lost well: at the rig rate up to the
      // operator's budget of hours (par plus the budget slack), and at
      // Sundog's own rig cost past it, so slow trouble never pays better than
      // a clean well. The bonus needs the well at TD inside the operator's
      // budget with no lost-time incident.
      // Offshore, hours waiting on weather are paid at the rig's cost with no
      // markup, and don't count against the budget (docs/rules/GREYBANKS.md,
      // section 4).
      {
        const budgetHours = plan.parHours * (1 + c.dayworkBudgetSlack);
        // plan.rate is the rig cost with the (region-scaled) markup: take it back off.
        const m = markupScale(well);
        const costRate = plan.rate / (1 + c.dayworkMarkup * m);
        const overtimeRate = costRate * (1 + c.dayworkOvertimeMarkup * m);
        const worked = hours - weatherHours;
        const workFee = Math.min(worked, budgetHours) * plan.rate + Math.max(0, worked - budgetHours) * overtimeRate;
        const weatherCost = weatherHours * costRate;
        fee = workFee + weatherCost * economy.weather.standbyShare;
        if (outcome === 'handedOver' && wellCost - weatherCost <= plan.budget && !incidentsOf(tour, 'lostTime')) {
          bonus = workFee * c.bonusShare * m;
        }
      }
      break;
    case 'footage':
      // Paid by the foot drilled; a lost hole isn't paid for.
      if (outcome !== 'lost') fee = Math.max(0, tour.holeDepthFt - well.startDepthFt) * plan.rate;
      break;
    case 'turnkey':
      // Paid once, for the finished well.
      if (outcome === 'handedOver') fee = plan.rate;
      break;
  }
  const consumablesPaidBy = plan.contract === 'daywork' ? 'operator' : 'sundog';
  const paid = costs.rig + costs.repairs + (consumablesPaidBy === 'sundog' ? consumables : 0);
  return {
    contract: plan.contract,
    outcome,
    parHours: plan.parHours,
    hours,
    fee,
    bonus,
    costs,
    consumablesPaidBy,
    profit: fee + bonus - paid,
    reputation: reputationFor(tour, outcome),
  };
}

/** How many incidents of a kind the crew had on this tour. */
function incidentsOf(tour: TourState, kind: 'recordable' | 'lostTime'): number {
  return tour.crew.incidents.filter((i) => i.kind === kind).length;
}

/** Plan v2's reputation table: the well, its kicks and the crew's incidents. */
function reputationFor(tour: TourState, outcome: Settlement['outcome']): Settlement['reputation'] {
  const r = economy.reputation;
  const reasons: { id: ReputationReason; change: number }[] = [];
  const grades = tour.kicks.map((k) => kickGrade(k));
  if (outcome === 'handedOver') {
    if (!grades.includes('writeUp')) reasons.push({ id: 'cleanWell', change: r.cleanWell });
    // On daywork the weather's hours don't count against par (the operator's sea, not the crew's pace).
    const weather = tour.plan.contract === 'daywork' ? (tour.sea?.waitSeconds ?? 0) : 0;
    if ((tour.seconds - weather) / 3600 <= tour.plan.parHours) reasons.push({ id: 'underPar', change: r.underPar });
    // A horizontal well: how much of the lateral stayed in the target zone.
    const zone = inZonePct(tour);
    if (zone !== null && zone >= r.inZoneAtPct) reasons.push({ id: 'inZone', change: r.inZone });
    if (zone !== null && zone < r.outOfZoneUnderPct) reasons.push({ id: 'outOfZone', change: r.outOfZone });
  }
  for (const [i, kick] of tour.kicks.entries()) {
    if (grades[i] === 'good') reasons.push({ id: 'kickKilledCleanly', change: r.kickKilledCleanly });
    if (kick.sizeBbl > r.bigKickBbl) reasons.push({ id: 'bigKick', change: r.bigKick });
  }
  if (outcome === 'lost') reasons.push({ id: 'blowout', change: r.blowout });
  // Each recordable and lost-time incident on the well (plan v2.1).
  // An H2S exposure is a recordable with its own, bigger cost (plan v2: -10).
  for (const i of tour.crew.incidents) {
    if (i.kind === 'recordable') reasons.push(i.what === 'gasExposure' ? { id: 'h2sExposure', change: r.h2sExposure } : { id: 'recordable', change: r.recordable });
  }
  for (let i = 0; i < incidentsOf(tour, 'lostTime'); i++) reasons.push({ id: 'lostTime', change: r.lostTime });
  return { change: reasons.reduce((sum, x) => sum + x.change, 0), reasons };
}
