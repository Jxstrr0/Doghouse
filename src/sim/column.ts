// The fluid column (plan v2): what is in the hole, and where.
//
// The well is two columns joined at the bit:
//   - the drill string, filled from the surface down (index 0 is at the top),
//   - the annulus, the ring between the pipe and the hole wall, filled from
//     the bit up (index 0 is at the bottom).
// Each column is a stack of slugs: mud, kill mud, gas, oil or water, each
// with a volume and a density. Pumping pushes slugs down the string and up
// the annulus, so volumes going in and out always balance. That gives the
// pit gain, bottoms-up time and the kill mud's journey round the well for
// free, instead of being worked out separately.
//
// Gas is the one fluid that changes size: its volume follows Boyle's law
// (absolute pressure x volume stays the same), so a gas kick grows as it
// rises and speeds up near the surface. With the pumps off it also migrates
// up through the mud by itself.
//
// Positions are measured depth, ft along the hole; a slug's weight acts only
// over the true vertical depth it spans (`profile`, docs/rules/FIREWEED.md
// section 2), so mud lying in a horizontal lateral weighs nothing on the
// bottom. On a vertical well there is no profile and the two are the same.
// Volumes are bbl.
// Pure: no DOM, no clock, no Math.random.

import tuning from '../data/tuning/well.json';
import { incAt, tvdAt, type Profile } from './path';

const PSI_PER_FT_PER_PPG = tuning.psiPerFtPerPpg;
const ATMOSPHERIC_PSI = tuning.fluids.atmosphericPsi;

export type Fluid = 'mud' | 'gas' | 'oil' | 'water';

export interface Slug {
  fluid: Fluid;
  /** Density, ppg. */
  ppg: number;
  /** Volume, bbl (for gas, at the pressure it is at now). */
  bbl: number;
  /** Gas only: absolute pressure x volume, psi·bbl. Stays fixed as gas rises. 0 for liquids. */
  pv: number;
}

export interface Column {
  /** Drill string, top (surface) first. */
  string: Slug[];
  /** Annulus, bottom (bit) first. */
  annulus: Slug[];
}

/** The hole's shape, from the rig's pipe and hole sizes. */
export interface Geometry {
  /** Measured depth of the bit, ft. */
  depthFt: number;
  stringBblPerFt: number;
  annulusBblPerFt: number;
  /** The hole's path, on a directional well (null or missing: vertical). */
  profile?: Profile | null;
}

/** A slug and where it sits in the annulus, ft (top can't go above the surface). */
export interface Placed {
  slug: Slug;
  topFt: number;
  baseFt: number;
}

/** Density of a formation fluid, ppg. */
export function fluidPpg(fluid: Exclude<Fluid, 'mud'>): number {
  const f = tuning.fluids;
  return fluid === 'gas' ? f.gasPpg : fluid === 'oil' ? f.oilPpg : f.waterPpg;
}

export function mud(ppg: number, bbl: number): Slug {
  return { fluid: 'mud', ppg, bbl, pv: 0 };
}

/** A formation fluid entering the hole at an absolute pressure (psi gauge given). */
export function influx(fluid: Exclude<Fluid, 'mud'>, bbl: number, atPsi: number): Slug {
  return { fluid, ppg: fluidPpg(fluid), bbl, pv: fluid === 'gas' ? bbl * (atPsi + ATMOSPHERIC_PSI) : 0 };
}

/** A hole full of one mud. */
export function createColumn(geo: Geometry, ppg: number): Column {
  return {
    string: [mud(ppg, stringCapacityBbl(geo))],
    annulus: [mud(ppg, annulusCapacityBbl(geo))],
  };
}

export function stringCapacityBbl(geo: Geometry): number {
  return geo.depthFt * geo.stringBblPerFt;
}

export function annulusCapacityBbl(geo: Geometry): number {
  return geo.depthFt * geo.annulusBblPerFt;
}

export function volumeBbl(slugs: readonly Slug[]): number {
  let v = 0;
  for (const s of slugs) v += s.bbl;
  return v;
}

/** Liquid (everything but gas) in both columns, bbl. */
export function liquidBbl(col: Column): number {
  let v = 0;
  for (const s of col.string) if (s.fluid !== 'gas') v += s.bbl;
  for (const s of col.annulus) if (s.fluid !== 'gas') v += s.bbl;
  return v;
}

/** Gas in the annulus at its present size, bbl. */
export function gasBbl(col: Column): number {
  let v = 0;
  for (const s of col.annulus) if (s.fluid === 'gas') v += s.bbl;
  return v;
}

/** Formation fluid (gas, oil, water) in the annulus, bbl. */
export function kickFluidBbl(col: Column): number {
  let v = 0;
  for (const s of col.annulus) if (s.fluid !== 'mud') v += s.bbl;
  return v;
}

/**
 * Stacks the annulus from the bit up. If the annulus holds less than it
 * can (mud lost to the rock with the pumps off), the top is empty and the
 * fluid level sits below the surface.
 */
export function annulusLayout(col: Column, geo: Geometry): Placed[] {
  const out: Placed[] = [];
  let base = geo.depthFt;
  for (const slug of col.annulus) {
    const top = base - slug.bbl / geo.annulusBblPerFt;
    out.push({ slug, topFt: Math.max(0, top), baseFt: Math.max(0, base) });
    base = top;
  }
  return out;
}

/** Depth of the fluid level in the annulus, ft (0 when the hole is full). */
export function fluidLevelFt(col: Column, geo: Geometry): number {
  return Math.max(0, geo.depthFt - volumeBbl(col.annulus) / geo.annulusBblPerFt);
}

/**
 * Weight of the annulus fluid above a (measured) depth, psi: the sum of
 * 0.052 x density x vertical height, the height being the TVD the slug spans.
 */
export function annulusHydrostaticPsi(layout: readonly Placed[], depthFt: number, profile?: Profile | null): number {
  let psi = 0;
  for (const p of layout) {
    const base = Math.min(p.baseFt, depthFt);
    if (base <= p.topFt) continue;
    // Up-dip stretches of a lateral count against (h < 0): weight is TVD only.
    const h = profile ? tvdAt(profile, base) - tvdAt(profile, p.topFt) : base - p.topFt;
    psi += PSI_PER_FT_PER_PPG * p.slug.ppg * h;
  }
  return psi;
}

/**
 * Pressure in the annulus at a depth, psi: what is held at the surface, the
 * weight of the fluid above, and the friction of pumping it up from there
 * (a share of the annular pressure loss, by depth).
 */
export function annulusPsiAt(
  layout: readonly Placed[],
  depthFt: number,
  surfacePsi: number,
  frictionPsi: number,
  holeDepthFt: number,
  profile?: Profile | null,
): number {
  const share = holeDepthFt > 0 ? Math.min(1, depthFt / holeDepthFt) : 0;
  return surfacePsi + annulusHydrostaticPsi(layout, depthFt, profile) + frictionPsi * share;
}

/** Weight of everything in the drill string, psi. */
export function stringHydrostaticPsi(col: Column, geo: Geometry): number {
  let psi = 0;
  let top = 0;
  for (const slug of col.string) {
    const base = top + slug.bbl / geo.stringBblPerFt;
    const lo = Math.min(top, geo.depthFt);
    const hi = Math.min(base, geo.depthFt);
    if (hi <= lo) {
      top = base;
      continue;
    }
    const h = geo.profile ? tvdAt(geo.profile, hi) - tvdAt(geo.profile, lo) : hi - lo;
    psi += PSI_PER_FT_PER_PPG * slug.ppg * h;
    top = base;
  }
  return psi;
}

/** Volume-weighted density of a column, ppg (what friction is worked out with). */
export function averagePpg(slugs: readonly Slug[]): number {
  let v = 0;
  let m = 0;
  for (const s of slugs) {
    v += s.bbl;
    m += s.bbl * s.ppg;
  }
  return v > 0 ? m / v : 0;
}

/**
 * Pumps `bbl` of pit mud at `ppg` down the string. The same volume leaves
 * the bit into the bottom of the annulus, pushing everything above it up.
 * The annulus may now overflow; overflowTop() takes the excess off.
 */
export function pump(col: Column, bbl: number, ppg: number): void {
  if (bbl <= 0) return;
  col.string.unshift(mud(ppg, bbl));
  // What leaves the bit first ends up highest, so each piece taken from the
  // bottom of the string goes in under the ones before it.
  for (const piece of takeFromEnd(col.string, bbl)) col.annulus.unshift(piece);
  normalize(col.string);
  normalize(col.annulus);
}

/** Puts a slug in at the bottom of the annulus (a kick coming in at the bit). */
export function addAtBottom(col: Column, slug: Slug): void {
  if (slug.bbl <= 0) return;
  col.annulus.unshift(slug);
  normalize(col.annulus);
}

/**
 * Oil or water coming in while the pumps run mixes into the mud passing the
 * bit (cut mud) instead of riding up as its own slug: the mud gets lighter
 * by the share it took. Gas never mixes (it has to follow Boyle's law), and
 * with nothing moving the fluid stays a slug of its own.
 */
export function cutAtBottom(col: Column, slug: Slug): void {
  const bottom = col.annulus[0];
  if (slug.bbl <= 0) return;
  if (!bottom || bottom.fluid !== 'mud' || slug.fluid === 'gas') {
    addAtBottom(col, slug);
    return;
  }
  const bbl = bottom.bbl + slug.bbl;
  bottom.ppg = (bottom.ppg * bottom.bbl + slug.ppg * slug.bbl) / bbl;
  bottom.bbl = bbl;
  normalize(col.annulus);
}

/**
 * The hole got `ft` deeper. The string grows by a joint's worth of pit mud
 * and the new hole below the bit fills with what is coming out of the bit.
 * Returns the extra volume the hole now holds, bbl (the mud hand tops the
 * pits up by this much, so it never shows as a loss).
 */
export function deepen(col: Column, geo: Geometry, ft: number, pitPpg: number): number {
  if (ft <= 0) return 0;
  const stringBbl = ft * geo.stringBblPerFt;
  const annulusBbl = ft * geo.annulusBblPerFt;
  const atBit = col.string[col.string.length - 1]?.ppg ?? pitPpg;
  col.string.unshift(mud(pitPpg, stringBbl));
  col.annulus.unshift(mud(atBit, annulusBbl));
  normalize(col.string);
  normalize(col.annulus);
  return stringBbl + annulusBbl;
}

/** Takes whatever no longer fits off the top of the annulus. Returns it, top first. */
export function overflowTop(col: Column, geo: Geometry): Slug[] {
  const excess = volumeBbl(col.annulus) - annulusCapacityBbl(geo);
  return excess > 1e-12 ? takeFromEnd(col.annulus, excess) : [];
}

/** Takes `bbl` off the top of the annulus (out through the choke). Returns it, top first. */
export function takeTop(col: Column, bbl: number): Slug[] {
  return bbl > 0 ? takeFromEnd(col.annulus, bbl) : [];
}

/**
 * Mud lost to the rock at a depth: taken from the slug there, and from the
 * ones above if that isn't enough (the fluid above falls into the zone).
 * Returns the bbl actually lost (less than asked if the level is below it).
 */
export function loseAt(col: Column, geo: Geometry, depthFt: number, bbl: number): number {
  if (bbl <= 0) return 0;
  const layout = annulusLayout(col, geo);
  let i = layout.findIndex((p) => p.topFt <= depthFt && depthFt <= p.baseFt && p.baseFt > p.topFt);
  if (i < 0) return 0;
  let left = bbl;
  for (; i < col.annulus.length && left > 0; i++) {
    const slug = col.annulus[i] as Slug;
    const take = Math.min(slug.bbl, left);
    shrink(slug, take);
    left -= take;
  }
  normalize(col.annulus);
  return bbl - left;
}

/**
 * Gas migrating up through still mud: each gas slug swaps places with `ft`
 * worth of the liquid just above it. Worked from the bottom up, so a gas
 * slug that catches the one above joins it (a stream of bubbles rises as
 * one gas cut zone instead of a stack of thin slices). Gas at the top of the
 * fluid stays put. Up a slanted hole gas climbs `ft` times cos(inclination)
 * along it (Fireweed section 2): it sits still in a horizontal lateral.
 */
export function migrate(col: Column, geo: Geometry, ft: number): void {
  if (ft <= 0) return;
  const a = col.annulus;
  let i = 0;
  while (i < a.length) {
    if (a[i]?.fluid !== 'gas') {
      i++;
      continue;
    }
    const moved: Slug[] = [];
    let need = ft * geo.annulusBblPerFt * slantFactor(a, i, geo);
    let j = i + 1;
    for (; j < a.length && need > 0; j++) {
      const above = a[j] as Slug;
      if (above.fluid === 'gas') break;
      const take = Math.min(above.bbl, need);
      moved.push({ ...above, bbl: take });
      above.bbl -= take;
      need -= take;
    }
    // The liquid drops in under the gas, keeping its own order.
    a.splice(i, 0, ...moved);
    i += moved.length;
    // Skip emptied liquid; if the next slug up is gas, join it.
    while (i + 1 < a.length && (a[i + 1] as Slug).bbl <= 1e-12) a.splice(i + 1, 1);
    const next = a[i + 1];
    if (next && next.fluid === 'gas') {
      const gas = a[i] as Slug;
      next.bbl += gas.bbl;
      next.pv += gas.pv;
      a.splice(i, 1);
      continue; // the joined slug is now at i and still to move
    }
    i++;
  }
  normalize(a);
}

/** cos(inclination) where annulus slug `i` sits (1 on a vertical well). */
function slantFactor(a: readonly Slug[], i: number, geo: Geometry): number {
  if (!geo.profile) return 1;
  let below = 0;
  for (let k = 0; k < i; k++) below += (a[k] as Slug).bbl;
  const base = geo.depthFt - below / geo.annulusBblPerFt;
  const mid = base - (a[i] as Slug).bbl / geo.annulusBblPerFt / 2;
  return Math.max(0, Math.cos((incAt(geo.profile, Math.max(0, mid)) * Math.PI) / 180));
}

/**
 * Sets every gas slug's volume from its pressure (Boyle's law). Two passes,
 * because a slug's size moves the depths and so the pressures.
 */
export function expandGas(col: Column, geo: Geometry, surfacePsi: number, frictionPsi: number): void {
  if (!col.annulus.some((s) => s.fluid === 'gas')) return;
  for (let pass = 0; pass < 2; pass++) {
    const layout = annulusLayout(col, geo);
    for (const p of layout) {
      if (p.slug.fluid !== 'gas') continue;
      const mid = (p.topFt + p.baseFt) / 2;
      const psi = annulusPsiAt(layout, mid, surfacePsi, frictionPsi, geo.depthFt, geo.profile);
      p.slug.bbl = p.slug.pv / (psi + ATMOSPHERIC_PSI);
    }
  }
}

/**
 * How springy the closed well is: psi per bbl squeezed into the liquid.
 *   K = 1 / (compressibility x liquid volume)
 */
export function stiffnessPsiPerBbl(col: Column): number {
  const liquid = Math.max(1, liquidBbl(col));
  return 1 / (tuning.column.liquidCompressibilityPerPsi * liquid);
}

export interface ClosedWellResult {
  /** Pressure held at the surface (the casing gauge), psi. */
  surfacePsi: number;
  /** What left through the choke this step, bbl, at that pressure. */
  outBbl: number;
}

/**
 * The well with the BOP closed. Fluid can only leave through the choke, so
 * whatever comes in (pumps, a kick, gas growing) has to squeeze the closed
 * well until the choke passes it. Finds the surface pressure where
 *   pressure = K x (liquid + gas at that pressure - choke outflow - hole volume)
 * by halving the search range (the left side falls as pressure rises, so
 * there is exactly one answer).
 *
 * `chokeBbl(psi, ppg)` says how much the choke passes this step at a surface
 * pressure, for fluid of that density.
 */
export function solveClosedWell(
  col: Column,
  geo: Geometry,
  frictionPsi: number,
  chokeBbl: (psi: number, ppg: number) => number,
): ClosedWellResult {
  const k = stiffnessPsiPerBbl(col);
  const room = stringCapacityBbl(geo) + annulusCapacityBbl(geo);
  const liquid = liquidBbl(col);
  const layout = annulusLayout(col, geo);
  const gas = layout
    .filter((p) => p.slug.fluid === 'gas')
    .map((p) => {
      const mid = (p.topFt + p.baseFt) / 2;
      return { pv: p.slug.pv, below: annulusPsiAt(layout, mid, 0, frictionPsi, geo.depthFt, geo.profile) };
    });
  const topPpg = col.annulus[col.annulus.length - 1]?.ppg ?? 0;
  const excess = (psi: number): number => {
    let v = liquid - room - chokeBbl(psi, topPpg);
    for (const g of gas) v += g.pv / (psi + g.below + ATMOSPHERIC_PSI);
    return k * v - psi;
  };

  if (excess(0) <= 0) return { surfacePsi: 0, outBbl: chokeBbl(0, topPpg) };
  let lo = 0;
  let hi = 1000;
  const max = tuning.column.maxSurfacePsi;
  while (excess(hi) > 0 && hi < max) hi = Math.min(max, hi * 2);
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (excess(mid) > 0) lo = mid;
    else hi = mid;
  }
  const surfacePsi = (lo + hi) / 2;
  return { surfacePsi, outBbl: chokeBbl(surfacePsi, topPpg) };
}

// ---------------------------------------------------------------------------
// Keeping the stacks tidy.

/** Takes `bbl` off the end of a stack (the top of the annulus, the bottom of the string). */
function takeFromEnd(slugs: Slug[], bbl: number): Slug[] {
  const out: Slug[] = [];
  let left = bbl;
  while (left > 1e-12 && slugs.length) {
    const last = slugs[slugs.length - 1] as Slug;
    if (last.bbl <= left + 1e-12) {
      out.push(slugs.pop() as Slug);
      left -= last.bbl;
    } else {
      const piece = { ...last, bbl: left, pv: last.fluid === 'gas' ? (last.pv * left) / last.bbl : 0 };
      shrink(last, left);
      out.push(piece);
      left = 0;
    }
  }
  return out;
}

/** Takes `bbl` out of a slug, keeping a gas slug's pressure x volume in step. */
function shrink(slug: Slug, bbl: number): void {
  const keep = slug.bbl > 0 ? Math.max(0, slug.bbl - bbl) / slug.bbl : 0;
  slug.bbl = Math.max(0, slug.bbl - bbl);
  if (slug.fluid === 'gas') slug.pv *= keep;
}

function canMerge(a: Slug, b: Slug): boolean {
  if (a.fluid !== b.fluid) return false;
  if (a.fluid === 'gas') return true;
  return Math.abs(a.ppg - b.ppg) <= tuning.column.mergePpg;
}

function merge(a: Slug, b: Slug): Slug {
  const bbl = a.bbl + b.bbl;
  const ppg = bbl > 0 ? (a.ppg * a.bbl + b.ppg * b.bbl) / bbl : a.ppg;
  return { fluid: a.fluid, ppg, bbl, pv: a.pv + b.pv };
}

/**
 * Drops empty slugs, blends neighbours that are the same fluid (mud within
 * mergePpg of each other), and keeps the stack under maxSlugs.
 */
export function normalize(slugs: Slug[]): void {
  const out: Slug[] = [];
  for (const s of slugs) {
    if (!(s.bbl > 1e-9)) continue;
    const last = out[out.length - 1];
    if (last && canMerge(last, s)) out[out.length - 1] = merge(last, s);
    else out.push({ ...s });
  }
  // Too many slugs: blend the neighbouring pair that blending changes
  // least, by volume moved times the change in weight: a thin slice of oil
  // or water goes into the mud around it long before two big bodies of mud
  // (kill mud and the old mud ahead of it, say) are averaged together. Gas
  // only blends with gas. A blend with mud in it is mud; otherwise it is
  // labelled by whichever there is more of.
  while (out.length > tuning.column.maxSlugs) {
    let best = -1;
    let cost = Infinity;
    for (let i = 0; i + 1 < out.length; i++) {
      const a = out[i] as Slug;
      const b = out[i + 1] as Slug;
      if ((a.fluid === 'gas') !== (b.fluid === 'gas')) continue;
      const c = Math.min(a.bbl, b.bbl) * Math.abs(a.ppg - b.ppg);
      if (c < cost) {
        cost = c;
        best = i;
      }
    }
    if (best < 0) {
      // Only gas with thin liquid between (gas coming in while it migrates):
      // let the thinnest liquid slice sink below the gas above it, so the
      // two gas slugs join. Moves that liquid up by at most a few feet.
      let k = -1;
      let thinnest = Infinity;
      for (let i = 0; i + 2 < out.length; i++) {
        const mid = out[i + 1] as Slug;
        if (out[i]?.fluid === 'gas' && mid.fluid !== 'gas' && out[i + 2]?.fluid === 'gas' && mid.bbl < thinnest) {
          thinnest = mid.bbl;
          k = i;
        }
      }
      if (k < 0) break;
      const [low, mid, high] = out.slice(k, k + 3) as [Slug, Slug, Slug];
      out.splice(k, 3, mid, merge(low, high));
      continue;
    }
    const a = out[best] as Slug;
    const b = out[best + 1] as Slug;
    // Mud with anything in it is still mud (cut mud): otherwise a slice of
    // oil could take in the mud pumped past it and pass for a big kick.
    const first = a.fluid === 'mud' ? a : b.fluid === 'mud' ? b : a.bbl >= b.bbl ? a : b;
    const blended = merge(first, first === a ? b : a);
    out.splice(best, 2, blended);
  }
  slugs.splice(0, slugs.length, ...out);
}
