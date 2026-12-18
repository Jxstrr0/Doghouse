// Crew skill (docs/rules/OSSARA.md, section 7): what the crew's stars do to
// a tour. 3 stars is Sundog's ordinary crew and changes nothing; each star
// over 3 makes connections quicker, incidents rarer and the warning calls
// sooner, and costs more a day. Under 3 is the reverse. Tuning in
// src/data/tuning/crew.json. Pure.

import tuning from '../data/tuning/crew.json';

/** Stars away from an ordinary crew: +2 for 5 stars, -2 for 1. */
function over(stars: number): number {
  return Math.min(5, Math.max(1, stars)) - 3;
}

/** Connection time factor: 5 stars x0.84, 1 star x1.16. */
export function connectionFactor(stars: number): number {
  return 1 - tuning.connectionShare * over(stars);
}

/** Incident chance factor on every crew task: 5 stars x0.7, 1 star x1.3. */
export function incidentFactor(stars: number): number {
  return 1 - tuning.incidentShare * over(stars);
}

/** Warning call threshold factor (pit gain, gas): 5 stars call at x0.7 the gain, 1 star at x1.3. */
export function callFactor(stars: number): number {
  return 1 - tuning.callShare * over(stars);
}

/** What the crew adds to the rig's day rate, dollars a day (negative for a cheap crew). */
export function wageDollarsPerDay(stars: number): number {
  const n = over(stars);
  return n >= 0 ? n * tuning.wageUpDollars : n * tuning.wageDownDollars;
}
