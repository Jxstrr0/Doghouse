// Directional wells (docs/rules/FIREWEED.md, sections 2, 3 and 5): the well
// path, and the sums that turn it into depths, weights and friction.
//
// Measured depth (MD) is the length of hole along its path; true vertical
// depth (TVD) is how far straight down that is. On a vertical well the two
// are the same, and a vertical well has no path at all: every function here
// gives MD back as TVD when there isn't one, so vertical wells play exactly
// as they did before.
//
// The sim keeps the path the bit actually drilled (it wanders from the plan
// with every slide): a survey station every 93 ft (MD, inclination, TVD) and
// the bit's own inclination and TVD. Between stations TVD is a straight line,
// which is close enough over 93 ft. Inclination is degrees from vertical:
// 0 straight down, 90 flat.
//
// Steering is in the vertical plane only: the lateral runs straight away from
// the pad, and the game never asks which compass direction it points.
//
// Pure: no DOM, no clock, no Math.random.

import tuning from '../data/tuning/path.json';

const DEG = Math.PI / 180;

/** The well file's planned path. */
export interface PathPlan {
  /** Kickoff point: where the curve starts, ft (MD = TVD above it). */
  kopFt: number;
  /** The curve's build rate, degrees per 100 ft. */
  burPer100Ft: number;
  /** Length of the lateral past the end of the curve, ft. */
  lateralFt: number;
}

/** One survey: where the hole was at a measured depth. */
export interface Station {
  md: number;
  /** Inclination, degrees from vertical. */
  inc: number;
  tvd: number;
}

export type Toolface = 'high' | 'low';

/** What the directional driller last asked for (the radio and the section gauge). */
export interface DdCall {
  kind: 'slide' | 'rotate';
  /** Feet to slide, as called (0 for a rotate call). */
  ft: number;
  /** Feet of the called slide still to go, on the called toolface. */
  leftFt: number;
  toolface: Toolface;
  atSeconds: number;
  /** The DD makes his next call once the bit is past this MD (the next stand in the curve). */
  untilMd: number;
  /** Game second the called slide was last taking weight (one that hangs up too long gets called off). */
  progressAt?: number;
}

/** The path the bit has drilled, saved with the tour (save version 12). */
export interface PathState {
  /** Surveys from the surface down, every surveyEveryFt. */
  stations: Station[];
  /** The bit's inclination, degrees. */
  incDeg: number;
  /** The bit's true vertical depth, ft. */
  tvdFt: number;
  /** How far the bit is from straight under the rig, ft (the departure). */
  departFt: number;
  toolface: Toolface;
  /** The slide in progress: its yield (degrees per 100 ft) and feet slid so far; null while rotating. */
  slide: { yieldPer100Ft: number; ft: number } | null;
  /** Feet slid this well, for the report. */
  slidFt: number;
  /** Lateral feet drilled, and of those inside the target zone (Fireweed's in-zone %). */
  lateralFt: number;
  inZoneFt: number;
  /** The directional driller's last call. */
  call: DdCall | null;
  /** The DD has called the landing: the curve is done and the lateral calls begin. */
  landed?: boolean;
  /**
   * How the rock really dips along the lateral, degrees (+ the layers get
   * deeper away from the pad), drawn once from the truth (Fireweed section 4).
   * The forecast draws them flat.
   */
  dipDeg: number;
}

/** Where the hole runs, for the pressure and weight sums. */
export interface Profile {
  stations: readonly Station[];
  bitMd: number;
  bitTvd: number;
  bitInc: number;
}

/** The target zone in flat layer depths (before the dip), ft. */
export interface Zone {
  topFt: number;
  baseFt: number;
}

const dd = tuning.dd;

/** Rounds to the DD's slide footage step. */
function roundSlide(ft: number): number {
  return Math.round(ft / dd.roundFt) * dd.roundFt;
}

/**
 * The slide the DD calls for the rest of a stand in the curve, ft, high side:
 * the build that lands the hole flat at the zone's centre line.
 *   TVD to go = zone centre (at the landing's departure, with the dip) - TVD
 *   BUR needed = 5,729.6 x (1 - sin inc) / TVD to go   (a circle from here to flat)
 *   slide ft  = stand ft x BUR needed / slide yield, rounded to 5 ft
 * The whole stand if the hole is already as deep as the zone.
 */
export function curveSlideFt(path: PathState, plan: PathPlan, zone: Zone, standLeftFt: number): number {
  const inc = path.incDeg * DEG;
  const room = 1 - Math.sin(inc);
  if (room <= 1e-9 || standLeftFt <= 0) return 0;
  // The planned curve still has R x cos(inc) to go sideways before it lands.
  const landDepart = path.departFt + curveRadiusFt(plan.burPer100Ft) * Math.cos(inc);
  const centre = (zone.topFt + zone.baseFt) / 2 + landDepart * Math.tan(path.dipDeg * DEG);
  const toGo = centre - path.tvdFt;
  if (toGo <= 0) return standLeftFt;
  const need = (18000 / Math.PI) * (room / toGo);
  const ft = roundSlide((standLeftFt * need) / tuning.slideYieldPer100Ft);
  return ft >= standLeftFt - dd.roundFt / 2 ? standLeftFt : Math.max(0, ft);
}

/**
 * How far the gamma sensor (gammaLagFt behind the bit) sits from the zone's
 * centre line, ft TVD in the zone's own frame: + below it, - above it.
 */
export function sensorOffsetFt(path: PathState, zone: Zone): number {
  const inc = path.incDeg * DEG;
  const tvd = path.tvdFt - dd.gammaLagFt * Math.cos(inc);
  const depart = path.departFt - dd.gammaLagFt * Math.sin(inc);
  return tvd - depart * Math.tan(path.dipDeg * DEG) - (zone.topFt + zone.baseFt) / 2;
}

/**
 * The DD's correction in the lateral, or null while his projection (the hole
 * carried on at its angle to projectFt past the bit) stays in the middle half
 * of the zone. The hole follows the zone at 90 - dip degrees; the call turns
 * it back toward the centre over backToCentreFt:
 *   wanted inc = 90 - dip + atan(projected offset / backToCentreFt)
 *   slide ft   = |wanted - inc| / slide yield x 100, rounded, 10 to 60 ft
 */
export function lateralCall(path: PathState, zone: Zone): { toolface: Toolface; ft: number } | null {
  const inc = path.incDeg * DEG;
  const tanDip = Math.tan(path.dipDeg * DEG);
  const ahead = dd.gammaLagFt + dd.projectFt;
  const projected = sensorOffsetFt(path, zone) + ahead * (Math.cos(inc) - Math.sin(inc) * tanDip);
  if (Math.abs(projected) <= (zone.baseFt - zone.topFt) / 4) return null;
  const wanted = 90 - path.dipDeg + Math.atan(projected / dd.backToCentreFt) / DEG;
  const turn = wanted - path.incDeg;
  const raw = (Math.abs(turn) / tuning.slideYieldPer100Ft) * 100;
  if (raw < dd.minSlideFt / 2) return null; // already turning back: let it come
  return { toolface: turn > 0 ? 'high' : 'low', ft: Math.min(dd.maxSlideFt, Math.max(dd.minSlideFt, roundSlide(raw))) };
}

/** The radius of a curve built at `burPer100Ft`, ft: R = 5,729.6 / BUR. */
export function curveRadiusFt(burPer100Ft: number): number {
  return 18000 / Math.PI / burPer100Ft;
}

/** Planned length of the curve from vertical to flat, ft: a quarter circle. */
export function curveFt(plan: PathPlan): number {
  return (Math.PI / 2) * curveRadiusFt(plan.burPer100Ft);
}

/** Planned TVD of the lateral (the landing), ft: the KOP plus the curve's radius. */
export function landingTvdFt(plan: PathPlan): number {
  return plan.kopFt + curveRadiusFt(plan.burPer100Ft);
}

/** Planned MD at the end of the curve, ft. */
export function landingMdFt(plan: PathPlan): number {
  return plan.kopFt + curveFt(plan);
}

/** Planned TD, ft MD: the curve plus the lateral. */
export function plannedTdFt(plan: PathPlan): number {
  return landingMdFt(plan) + plan.lateralFt;
}

/**
 * The planned inclination at a measured depth, degrees:
 *   0 above the KOP, (MD - KOP) / R in the curve, 90 in the lateral.
 */
export function plannedIncAt(plan: PathPlan, md: number): number {
  if (md <= plan.kopFt) return 0;
  const theta = (md - plan.kopFt) / curveRadiusFt(plan.burPer100Ft);
  return Math.min(90, theta / DEG);
}

/**
 * The planned TVD at a measured depth, ft:
 *   MD above the KOP, KOP + R sin(theta) in the curve, the landing TVD in the lateral.
 */
export function plannedTvdAt(plan: PathPlan, md: number): number {
  if (md <= plan.kopFt) return md;
  const r = curveRadiusFt(plan.burPer100Ft);
  const theta = Math.min(Math.PI / 2, (md - plan.kopFt) / r);
  return plan.kopFt + r * Math.sin(theta);
}

/** A new path with the bit straight down at `md`, over rock that dips `dipDeg`. */
export function createPath(md: number, dipDeg = 0): PathState {
  return {
    stations: [{ md: 0, inc: 0, tvd: 0 }, ...(md > 0 ? [{ md, inc: 0, tvd: md }] : [])],
    incDeg: 0,
    tvdFt: md,
    departFt: 0,
    toolface: 'high',
    slide: null,
    slidFt: 0,
    lateralFt: 0,
    inZoneFt: 0,
    call: null,
    dipDeg,
  };
}

/**
 * The depth to read the rock layers at for the bit, ft: its TVD shifted by the
 * dip over its departure (layers dipping away from the pad sit deeper there),
 *   TVD_layers = TVD - departure x tan(dip)
 * The dip moves the rock the bit drills, not the pressure layers (a known
 * simplification, docs/SIM.md).
 */
export function bitLayerTvd(path: PathState | null, md: number): number {
  if (!path) return md;
  return path.tvdFt - path.departFt * Math.tan(path.dipDeg * DEG);
}

/** The profile for the pressure and weight sums (null on a vertical well). */
export function profileOf(path: PathState | null, bitMd: number): Profile | null {
  return path ? { stations: path.stations, bitMd, bitTvd: path.tvdFt, bitInc: path.incDeg } : null;
}

/** The last station at or above `md` (index), by halving. */
function stationIndex(stations: readonly Station[], md: number): number {
  let lo = 0;
  let hi = stations.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((stations[mid] as Station).md <= md) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * TVD at a measured depth, ft. A straight line between surveys (and from the
 * last survey to the bit); past the bit, on along the bit's inclination.
 */
export function tvdAt(profile: Profile | null | undefined, md: number): number {
  if (!profile) return md;
  if (md <= 0) return md;
  if (md >= profile.bitMd) return profile.bitTvd + (md - profile.bitMd) * Math.cos(profile.bitInc * DEG);
  const s = profile.stations;
  const i = stationIndex(s, md);
  const a = s[i] as Station;
  const next = s[i + 1];
  const b = next && next.md <= profile.bitMd ? next : { md: profile.bitMd, tvd: profile.bitTvd, inc: profile.bitInc };
  if (b.md <= a.md) return a.tvd;
  return a.tvd + ((md - a.md) / (b.md - a.md)) * (b.tvd - a.tvd);
}

/** Inclination at a measured depth, degrees (straight line between surveys). */
export function incAt(profile: Profile | null | undefined, md: number): number {
  if (!profile) return 0;
  if (md >= profile.bitMd) return profile.bitInc;
  const s = profile.stations;
  const i = stationIndex(s, Math.max(0, md));
  const a = s[i] as Station;
  const next = s[i + 1];
  const b = next && next.md <= profile.bitMd ? next : { md: profile.bitMd, tvd: profile.bitTvd, inc: profile.bitInc };
  if (b.md <= a.md) return a.inc;
  return a.inc + ((md - a.md) / (b.md - a.md)) * (b.inc - a.inc);
}

/**
 * The deepest measured depth (up to the bit) whose TVD is at most `tvd`, ft:
 * where a layer's top or base meets the hole, nearest the bit. On a vertical
 * well that is just `tvd` (capped at the bit).
 */
export function mdAtTvd(profile: Profile | null | undefined, tvd: number, bitMd: number): number {
  if (!profile) return Math.min(tvd, bitMd);
  if (profile.bitTvd <= tvd) return profile.bitMd;
  const s = profile.stations;
  // Walk back from the bit to the first stretch that comes up to `tvd`.
  let below = { md: profile.bitMd, tvd: profile.bitTvd };
  for (let i = s.length - 1; i >= 0; i--) {
    const a = s[i] as Station;
    if (a.md > profile.bitMd) continue;
    if (a.tvd <= tvd) {
      if (below.tvd <= a.tvd) return a.md;
      return a.md + ((tvd - a.tvd) / (below.tvd - a.tvd)) * (below.md - a.md);
    }
    below = a;
  }
  return 0;
}

/**
 * Feet of hole along the path whose TVD lies between `top` and `base`, from
 * `fromMd` down to the bit at `bitMd`, counting only the `nearBitFt` nearest
 * the bit on a directional well (the influx cap, Fireweed section 2). On a
 * vertical well it is the plain overlap, as before.
 */
export function openFtBetween(
  profile: Profile | null | undefined,
  top: number,
  base: number,
  fromMd: number,
  bitMd: number,
  nearBitFt: number = tuning.influxOpenFtMax,
): number {
  if (!profile) return Math.max(0, Math.min(base, bitMd) - Math.max(top, fromMd));
  const from = Math.max(fromMd, bitMd - nearBitFt);
  if (from >= bitMd) return 0;
  // Walk the stretches between stations (and the bit) and add up the parts inside the band.
  const points: { md: number; tvd: number }[] = [{ md: from, tvd: tvdAt(profile, from) }];
  for (const st of profile.stations) if (st.md > from && st.md < bitMd) points.push(st);
  points.push({ md: bitMd, tvd: tvdAt(profile, bitMd) });
  let ft = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as { md: number; tvd: number };
    const b = points[i] as { md: number; tvd: number };
    const len = b.md - a.md;
    if (len <= 0) continue;
    const lo = Math.min(a.tvd, b.tvd);
    const hi = Math.max(a.tvd, b.tvd);
    if (hi - lo < 1e-9) {
      if (lo >= top && lo < base) ft += len;
      continue;
    }
    const inside = Math.max(0, Math.min(hi, base) - Math.max(lo, top));
    ft += (len * inside) / (hi - lo);
  }
  return ft;
}

/**
 * Drills `ft` more hole: the inclination moves (a slide builds or drops at its
 * yield; rotating holds in the curve and sags in the lateral), the TVD and
 * departure follow by the average angle, and a survey goes in every
 * surveyEveryFt. `md` is the bit's measured depth before this footage.
 */
export function drillPath(path: PathState, md: number, ft: number): void {
  if (ft <= 0) return;
  const before = path.incDeg;
  let after = before;
  if (path.slide) {
    const sign = path.toolface === 'high' ? 1 : -1;
    after = before + (sign * path.slide.yieldPer100Ft * ft) / 100;
    path.slide.ft += ft;
    path.slidFt += ft;
  } else if (before >= tuning.rotateDropAboveDeg) {
    after = before - (tuning.rotateDropPer100Ft * ft) / 100;
  }
  after = Math.min(tuning.maxIncDeg, Math.max(0, after));
  const mean = ((before + after) / 2) * DEG;
  path.tvdFt += ft * Math.cos(mean);
  path.departFt += ft * Math.sin(mean);
  path.incDeg = after;
  const last = path.stations[path.stations.length - 1] as Station;
  const end = md + ft;
  if (end - last.md >= tuning.surveyEveryFt) path.stations.push({ md: end, inc: after, tvd: path.tvdFt });
}

/**
 * Starts or ends a slide. Sliding is the rotary at zero while the bit drills
 * on a directional well; each slide draws its yield once (`noise` from -1 to 1).
 */
export function setSliding(path: PathState, sliding: boolean, noise: number): void {
  if (sliding && !path.slide) {
    path.slide = { yieldPer100Ft: tuning.slideYieldPer100Ft * (1 + tuning.slideYieldNoise * noise), ft: 0 };
  } else if (!sliding && path.slide) {
    path.slide = null;
  }
}

/** The bit's rpm with a mud motor: surface rpm + motorRevPerGal x gpm (no motor on a vertical well). */
export function bitRpm(surfaceRpm: number, gpm: number, motor: boolean): number {
  return motor ? surfaceRpm + tuning.motorRevPerGal * Math.max(0, gpm) : surfaceRpm;
}

/**
 * The string's weight split by where it lies, klb in air:
 *   axial  = sum of w x dMD x cos(inc)   (hangs from the hook)
 *   normal = sum of w x dMD x sin(inc)   (lies on the low side and drags),
 *            split at the casing shoe (casing is smoother than open hole)
 * `lbPerFtAt(md)` is the pipe's weight in air at a measured depth (collars
 * near the bit, drill pipe above). On a vertical well everything is axial.
 */
export function stringLoads(
  profile: Profile | null | undefined,
  bitMd: number,
  shoeMd: number,
  lbPerFtAt: (md: number) => number,
  stepFt: number = tuning.surveyEveryFt,
): { axialKlb: number; casedKlb: number; openKlb: number } {
  let axial = 0;
  let cased = 0;
  let open = 0;
  for (let md = 0; md < bitMd; md += stepFt) {
    const len = Math.min(stepFt, bitMd - md);
    const mid = md + len / 2;
    const w = lbPerFtAt(mid) * len;
    const inc = profile ? incAt(profile, mid) * DEG : 0;
    axial += w * Math.cos(inc);
    const n = w * Math.sin(inc);
    if (mid < shoeMd) cased += n;
    else open += n;
  }
  return { axialKlb: axial / 1000, casedKlb: cased / 1000, openKlb: open / 1000 };
}

/**
 * Friction holding the string back along the hole, klb (buoyed):
 *   F = (muCased x N_cased + mu_open x N_open) x BF x (1 + cuttings / bedMuPct)
 * mu_open is muWater or muOil by the mud system. The bed only roughens open hole.
 */
export function frictionKlb(p: { casedKlb: number; openKlb: number; buoyancy: number; oilMud: boolean; cuttingsPct: number }): number {
  const f = tuning.friction;
  const muOpen = (p.oilMud ? f.muOil : f.muWater) * (1 + Math.max(0, p.cuttingsPct) / f.bedMuPct);
  return (f.muCased * p.casedKlb + muOpen * p.openKlb) * p.buoyancy;
}

/** How much of the friction the weight on bit loses: all of it sliding, a little rotating. */
export function wobLossKlb(frictionKlb: number, rotating: boolean): number {
  return rotating ? tuning.friction.rotateDragShare * frictionKlb : frictionKlb;
}

/**
 * Surface torque, kft-lb, while rotating:
 *   T = F x r_pipe + bitMu x WOB x D_bit / 36
 * with r_pipe = OD / 24 ft (the friction is turned at the pipe's outside),
 * WOB in klb and the bit's diameter in inches (the bit term in kft-lb).
 */
export function torqueKftLb(p: { frictionKlb: number; pipeOdIn: number; wobKlb: number; bitIn: number }): number {
  return p.frictionKlb * (p.pipeOdIn / 24) + (tuning.friction.bitMu * p.wobKlb * p.bitIn) / 36;
}

/**
 * The minimum annular velocity that keeps a section clean, ft/min, by its
 * inclination (plan v2: 120 ft/min vertical, 180 ft/min in a horizontal; the
 * 30 to 60 degree band is worst, where cuttings slide back down a bed).
 */
export function minAnnularVelocity(incDeg: number): number {
  let ftMin = tuning.cleaning.minAvFtMin[0]?.ftMin ?? 120;
  for (const row of tuning.cleaning.minAvFtMin) if (incDeg >= row.fromDeg) ftMin = row.ftMin;
  return ftMin;
}

/** True if a section at this inclination needs the pipe turning fast to clean. */
export function needsRotationToClean(incDeg: number): boolean {
  return incDeg >= tuning.cleaning.cleanAboveDeg;
}

export const pathTuning = tuning;
