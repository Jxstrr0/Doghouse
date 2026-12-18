// Adapted from Lombard src/game/save/migrations.ts (17 Dec 2026)
//
// What a save holds, and how older saves are brought up to date.
//
// A save is one tour: the sim's whole state, the fader positions, the guided
// tour's progress and the well itself, plus the career it belongs to (from
// version 8; null for free play). Storing the well (not only its id and
// seed) means a later change to a well file, or to the well generator, never
// changes a well in progress (plan v2, "Saves").
//
// RULE: every change to the shape of TourState (or WellSpec) bumps
// TOUR_STATE_VERSION in src/sim/tour.ts, adds a step to MIGRATIONS below,
// and adds a frozen fixture for the new version in tests/fixtures/saves/.
// Saves and save codes from every version since FIRST_KEPT_VERSION must keep
// loading. Steps work on plain data (`Raw`), never on TourState, because the
// old shape no longer exists in the code.

import { getWell, TOUR_STATE_VERSION, type TourState } from '../../sim/tour';
import type { BitType, WellSpec } from '../../sim/data';
import { defaultChoices, makePlan } from '../../sim/plan';
import type { GuideState } from '../guide';
import careerTuning from '../../data/tuning/career.json';
import drillingTuning from '../../data/tuning/drilling.json';
import type { Career } from '../career';
import { NO_ASSISTS } from '../../sim/assists';
import { KIT } from '../../sim/kit';
import { drawWeather, newCrew, newFreeze } from '../../sim/crew';
import { REGIONS } from '../../sim/data';
import { Rng } from '../../sim/rng';
import { pickedUp } from '../../sim/hookload';
import { newH2s } from '../../sim/h2s';

const KIT_IDS: readonly string[] = KIT;

/** The save version is the tour state's version. */
export const CURRENT_VERSION = TOUR_STATE_VERSION;

/**
 * The oldest version still loaded: the 0.2.0.0 release, the first with saves
 * meant to last. Tours from 0.1.x were test builds and started over then.
 */
export const FIRST_KEPT_VERSION = 5;

/** Fader positions, 0 (bottom) to 1 (top). */
export interface SavedFaders {
  wob: number;
  rotary: number;
  pumps: number;
  mud: number;
  choke: number;
}

export interface SaveData {
  version: number;
  tour: TourState;
  faders: SavedFaders;
  guide: GuideState | null;
  well: WellSpec;
  /** The career this tour belongs to, or null for free play (the guided, practice and tutorial wells). */
  career: Career | null;
}

/** Thrown for anything that isn't a loadable save. `kind` tells the screen why. */
export class SaveFormatError extends Error {
  readonly kind: 'invalid' | 'future';
  constructor(message: string, kind: 'invalid' | 'future' = 'invalid') {
    super(message);
    this.name = 'SaveFormatError';
    this.kind = kind;
  }
}

export type Raw = Record<string, unknown>;

export interface Migration {
  from: number;
  to: number;
  up(raw: Raw): Raw;
}

const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** One step per version change, in order. */
export const MIGRATIONS: readonly Migration[] = [
  {
    // 0.5.0.0: the tour carries its plan (contract, bit, casing points, par,
    // pay and budget). A tour from before plans is priced as the well file's
    // own plan, on the bit it was spudded with, at today's economy sheet.
    from: 5,
    to: 6,
    up(raw) {
      const { tour, well } = raw;
      if (!isRecord(tour) || !isRecord(well) || !Array.isArray(well.layers)) throw new SaveFormatError('v5 tour');
      const spec = well as unknown as WellSpec;
      const bit = isRecord(tour.bit) && (tour.bit.type === 'pdc' || tour.bit.type === 'tricone') ? (tour.bit.type as BitType) : spec.bit;
      let plan;
      try {
        plan = makePlan(spec, { ...defaultChoices(spec), bit });
      } catch {
        throw new SaveFormatError('v5 well');
      }
      // Wells before version 6 carried their own budget. A tour already
      // under way keeps it, so the COST lamp doesn't change mid-well.
      if (typeof well.budget === 'number' && well.budget > 0) plan = { ...plan, budget: well.budget };
      return { ...raw, tour: { ...tour, version: 6, plan } };
    },
  },
  {
    // 0.5.0.0: the tour logs its depth for the well report's drilling curve.
    // A tour already under way has no history to rebuild, so its log starts
    // empty and fills from here: the report draws only the part it saw.
    from: 6,
    to: 7,
    up(raw) {
      const { tour } = raw;
      if (!isRecord(tour)) throw new SaveFormatError('v6 tour');
      return { ...raw, tour: { ...tour, version: 7, log: { seconds: [], depthFt: [] } } };
    },
  },
  {
    // 0.6.0.0: the rig carries kit, the tour carries assists, the gas readout
    // can lag the gas, and the crew can flow check before a connection. Every
    // tour before this was free play on the free-play rig (pit sensors and a
    // gas detector), so it plays on exactly as it did, with no assists and
    // no career.
    from: 7,
    to: 8,
    up(raw) {
      const { tour } = raw;
      if (!isRecord(tour) || !isRecord(tour.gas) || !isRecord(tour.flowCheck)) throw new SaveFormatError('v7 tour');
      const g = tour.gas;
      const shown = [g.backgroundUnits, g.creepUnits, g.arrivedUnits].reduce<number>((sum, v) => sum + (isNumber(v) ? v : 0), 0);
      return {
        ...raw,
        career: null,
        tour: {
          ...tour,
          version: 8,
          kit: [
            { id: 'pvt', secondHand: false },
            { id: 'gasDetector', secondHand: false },
          ],
          assists: { ...NO_ASSISTS },
          assistedEver: false,
          gas: { ...g, shownUnits: shown, nextReadAt: isNumber(tour.seconds) ? tour.seconds : 0 },
          flowCheck: { ...tour.flowCheck, thenConnection: false },
        },
      };
    },
  },
  {
    // 0.6.0.0: the crew (incidents, stop-work), freeze-ups, the weather and
    // shallow water flows. A tour under way starts with a clean crew and dry
    // lines; its two new random streams (weather, incident) start from its
    // seed as a new tour's would, and its truth keeps no shallow water flow
    // (it was drawn before they existed).
    from: 8,
    to: 9,
    up(raw) {
      const { tour, well } = raw;
      if (!isRecord(tour) || !isRecord(tour.rng) || !isRecord(tour.truth) || !isRecord(tour.shoe) || !isRecord(tour.live) || !isRecord(well)) {
        throw new SaveFormatError('v8 tour');
      }
      if (typeof tour.wellId !== 'string' || typeof tour.seed !== 'string' || !isRecord(well.start)) throw new SaveFormatError('v8 tour');
      const streams = { weather: Rng.fromSeed(`${tour.wellId}:${tour.seed}:weather`), incident: Rng.fromSeed(`${tour.wellId}:${tour.seed}:incident`) };
      const spec = well as unknown as WellSpec;
      const seconds = isNumber(tour.seconds) ? tour.seconds : 0;
      const region = REGIONS[spec.region];
      const weather = region ? drawWeather(spec, region, seconds, streams.weather) : { day: 0, offsetF: 0 };
      return {
        ...raw,
        tour: {
          ...tour,
          version: 9,
          rng: { ...tour.rng, weather: streams.weather.getState(), incident: streams.incident.getState() },
          truth: { ...tour.truth, flows: [] },
          shoe: { ...tour.shoe, washedPpg: 0 },
          live: { ...tour.live, airTempF: 50 },
          crew: newCrew(),
          freeze: newFreeze(),
          weather,
          water: { parcels: [] },
        },
      };
    },
  },
  {
    // 0.9.0.0 (milestone 9): the string under the brake and the weight
    // indicator. The bit sits where the fader left it: on bottom with the
    // fader's weight while drilling, picked up off bottom otherwise. The
    // weight indicator reads again on the next step.
    from: 9,
    to: 10,
    up(raw) {
      const { tour } = raw;
      if (!isRecord(tour) || !isRecord(tour.live)) throw new SaveFormatError('v9 tour');
      const wob = isNumber(tour.live.wobKlb) ? tour.live.wobKlb : 0;
      const drilling = tour.mode === 'drilling';
      const string = drilling ? { offBottomFt: wob > 0 ? 0 : pickedUp().offBottomFt, wobKlb: wob } : pickedUp();
      return {
        ...raw,
        tour: {
          ...tour,
          version: 10,
          string,
          live: { ...tour.live, hookLoadKlb: 0, offBottomKlb: 0, bitOffBottomFt: string.offBottomFt },
        },
      };
    },
  },
  {
    // 0.8.0.0 (milestone 8): sour gas on Coldspring Foothills. Every older
    // save is on a sweet well (Esker Plains), so its H2S reads nothing, the
    // mud holds no scavenger and the crew is off air.
    from: 10,
    to: 11,
    up(raw) {
      const { tour } = raw;
      if (!isRecord(tour)) throw new SaveFormatError('v10 tour');
      return { ...raw, tour: { ...tour, version: 11, h2s: newH2s() } };
    },
  },
  {
    // 0.9.0.0 (milestone 10): directional wells. Every older save is on a
    // vertical well, so it has no path (TVD is the measured depth) and its
    // top drive isn't stalled. Its new random stream (steer) starts from its
    // seed as a new tour's would; the new readings fill in on the next step.
    from: 11,
    to: 12,
    up(raw) {
      const { tour } = raw;
      if (!isRecord(tour) || !isRecord(tour.rng) || !isRecord(tour.live)) throw new SaveFormatError('v11 tour');
      if (typeof tour.wellId !== 'string' || typeof tour.seed !== 'string') throw new SaveFormatError('v11 tour');
      const steer = Rng.fromSeed(`${tour.wellId}:${tour.seed}:steer`);
      const depth = isNumber(tour.holeDepthFt) ? tour.holeDepthFt : 0;
      const wob = isNumber(tour.live.wobKlb) ? tour.live.wobKlb : 0;
      return {
        ...raw,
        tour: {
          ...tour,
          version: 12,
          rng: { ...tour.rng, steer: steer.getState() },
          path: null,
          stalled: false,
          live: { ...tour.live, tvdFt: depth, incDeg: 0, bitWobKlb: wob, frictionKlb: 0, torqueKftLb: 0, sliding: false },
        },
      };
    },
  },
  {
    // 0.9.0.0 (milestone 10): pads and the crew's stars. An older career is
    // between pads with Sundog's own 3-star crew, and the tour's crew is 3
    // stars, which plays exactly as before. Free play has no career.
    from: 12,
    to: 13,
    up(raw) {
      const { tour, career } = raw;
      if (!isRecord(tour) || !isRecord(tour.crew)) throw new SaveFormatError('v12 tour');
      const moved = isRecord(career) ? { ...career, pad: null, crew: { stars: careerTuning.crew.startStars, cleanWells: 0 } } : career;
      return { ...raw, career: moved, tour: { ...tour, version: 13, crew: { ...tour.crew, stars: 3 } } };
    },
  },
  {
    // 0.9.0.0 (milestone 10): salt, heat and the mud system. An older tour
    // has open salt untouched and nothing washed out, the bottom of the hole
    // at the temperature the TEMP gauge last read with the MWD alive and the
    // crew off the heat rule, and its plan's mud is water-based (plan.mud left
    // out means water). None of the wells before Ossara has salt or that heat,
    // so it plays exactly as before.
    from: 13,
    to: 14,
    up(raw) {
      const { tour } = raw;
      if (!isRecord(tour) || !isRecord(tour.live)) throw new SaveFormatError('v13 tour');
      const bottomF = isNumber(tour.live.temperatureF) ? tour.live.temperatureF : drillingTuning.temperature.surfaceF;
      return {
        ...raw,
        tour: {
          ...tour,
          version: 14,
          salt: { tightPct: 0, washoutPct: 0 },
          heat: { bottomF, mwdDark: false, lateBreak: null, crewHot: false },
        },
      };
    },
  },
  {
    // 0.10.0.0 (milestone 11): Grey Banks and the sea. Every older save is
    // a land well, so it has no sea (and no water depth). Its new random
    // stream (sea) starts from its seed as a new tour's would.
    from: 14,
    to: 15,
    up(raw) {
      const { tour } = raw;
      if (!isRecord(tour) || !isRecord(tour.rng)) throw new SaveFormatError('v14 tour');
      if (typeof tour.wellId !== 'string' || typeof tour.seed !== 'string') throw new SaveFormatError('v14 tour');
      const sea = Rng.fromSeed(`${tour.wellId}:${tour.seed}:sea`);
      return { ...raw, tour: { ...tour, version: 15, rng: { ...tour.rng, sea: sea.getState() }, sea: null } };
    },
  },
  {
    // 0.9.1.0: stuck pipe. Older saves have never stuck; the new random
    // stream (stuck) starts from its seed as a new tour's would.
    from: 15,
    to: 16,
    up(raw) {
      const { tour } = raw;
      if (!isRecord(tour) || !isRecord(tour.rng)) throw new SaveFormatError('v15 tour');
      if (typeof tour.wellId !== 'string' || typeof tour.seed !== 'string') throw new SaveFormatError('v15 tour');
      const stuck = Rng.fromSeed(`${tour.wellId}:${tour.seed}:stuck`);
      return {
        ...raw,
        tour: { ...tour, version: 16, rng: { ...tour.rng, stuck: stuck.getState() }, stuck: { pipe: null, dollars: 0, times: 0, sidetracks: 0 } },
      };
    },
  },
];

/**
 * The tour as 0.2.0.0 kept it in localStorage (`flarestack.tour.v1`):
 * { tour, faders, guide? }, with no version of its own and no well. The well
 * is taken from the well file it was started on.
 */
export function fromLocalRecord(raw: unknown): Raw {
  if (!isRecord(raw) || !isRecord(raw.tour)) throw new SaveFormatError('not a tour record');
  const wellId = raw.tour.wellId;
  if (typeof wellId !== 'string') throw new SaveFormatError('no well');
  let well: WellSpec;
  try {
    well = getWell(wellId);
  } catch {
    throw new SaveFormatError(`unknown well ${wellId}`);
  }
  return { version: raw.tour.version, tour: raw.tour, faders: raw.faders, guide: raw.guide ?? null, well };
}

/** Brings any kept save up to the current version and checks its shape. Throws SaveFormatError. */
export function migrate(input: unknown): SaveData {
  if (!isRecord(input)) throw new SaveFormatError('not an object');
  let raw: Raw = input;
  const stated = raw.version;
  if (!isNumber(stated) || !Number.isInteger(stated)) throw new SaveFormatError('no version');
  let version: number = stated;
  if (version > CURRENT_VERSION) throw new SaveFormatError(`version ${version} is newer than this game`, 'future');
  if (version < FIRST_KEPT_VERSION) throw new SaveFormatError(`version ${version} is too old`);
  while (version < CURRENT_VERSION) {
    const step = MIGRATIONS.find((m) => m.from === version);
    if (!step) throw new SaveFormatError(`no migration from version ${version}`);
    raw = { ...step.up(raw), version: step.to };
    version = step.to;
  }
  return check(raw);
}

/**
 * The shape checks a save must pass before the sim gets it. Not every field:
 * enough that a bent or hand-edited save is refused rather than crashing the
 * game a minute later.
 */
function check(raw: Raw): SaveData {
  const { tour, faders, guide, well, career } = raw;
  if (!isRecord(tour) || tour.version !== CURRENT_VERSION) throw new SaveFormatError('tour version');
  if (typeof tour.wellId !== 'string' || typeof tour.seed !== 'string' || typeof tour.mode !== 'string') {
    throw new SaveFormatError('tour basics');
  }
  for (const key of ['seconds', 'holeDepthFt'] as const) {
    if (!isNumber(tour[key]) || (tour[key] as number) < 0) throw new SaveFormatError(`tour ${key}`);
  }
  for (const key of ['column', 'pit', 'mud', 'live', 'radio', 'truth', 'shoe', 'plan', 'assists', 'gas', 'flowCheck', 'crew', 'freeze', 'weather', 'water', 'string', 'h2s'] as const) {
    if (!isRecord(tour[key])) throw new SaveFormatError(`tour ${key}`);
  }
  if (!isRecord(tour.crew) || !Array.isArray(tour.crew.incidents)) throw new SaveFormatError('tour crew');
  if (!isNumber(tour.crew.stars) || tour.crew.stars < 1 || tour.crew.stars > 5) throw new SaveFormatError('tour crew stars');
  const { salt, heat } = tour;
  if (!isRecord(salt) || !isNumber(salt.tightPct) || !isNumber(salt.washoutPct)) throw new SaveFormatError('tour salt');
  if (!isRecord(heat) || !isNumber(heat.bottomF) || typeof heat.mwdDark !== 'boolean' || typeof heat.crewHot !== 'boolean') throw new SaveFormatError('tour heat');
  if (heat.lateBreak !== null && (!isRecord(heat.lateBreak) || !isNumber(heat.lateBreak.atSeconds) || !isNumber(heat.lateBreak.ftHr))) throw new SaveFormatError('tour heat');
  if (isRecord(tour.plan) && tour.plan.mud !== undefined && tour.plan.mud !== 'water' && tour.plan.mud !== 'oil') throw new SaveFormatError('tour plan mud');
  if (tour.path !== null && (!isRecord(tour.path) || !Array.isArray(tour.path.stations) || !isNumber(tour.path.incDeg) || !isNumber(tour.path.tvdFt))) {
    throw new SaveFormatError('tour path');
  }
  if (tour.path !== null && !(isRecord(well) && isRecord(well.path))) throw new SaveFormatError('tour path without a planned path');
  if (!Array.isArray(tour.kit) || !tour.kit.every((k) => isRecord(k) && KIT_IDS.includes(k.id as string))) throw new SaveFormatError('tour kit');
  // Offshore (Grey Banks): the sea's blocks and the weather wait, only on a well with water under it.
  const sea = tour.sea;
  if (sea !== null) {
    if (!isRecord(sea) || !isRecord(sea.sea) || !Array.isArray(sea.sea.x) || !Array.isArray(sea.sea.fc) || !isNumber(sea.sea.block) || !isNumber(sea.waitSeconds) || !isNumber(sea.craneBbl)) {
      throw new SaveFormatError('tour sea');
    }
    if (sea.waitingFor !== null && sea.waitingFor !== 'casing') throw new SaveFormatError('tour sea wait');
    if (!(isRecord(well) && isNumber(well.waterDepthFt))) throw new SaveFormatError('tour sea without water');
  }
  if (!isRecord(tour.rng) || !Array.isArray(tour.rng.sea)) throw new SaveFormatError('tour rng sea');
  if (!Array.isArray(tour.rng.stuck)) throw new SaveFormatError('tour rng stuck');
  // Stuck pipe: the string held (or free), and what it has cost.
  const stuck = tour.stuck;
  if (!isRecord(stuck) || !isNumber(stuck.dollars) || !isNumber(stuck.times) || !isNumber(stuck.sidetracks)) throw new SaveFormatError('tour stuck');
  const pipe = stuck.pipe;
  if (
    pipe !== null &&
    (!isRecord(pipe) ||
      (pipe.kind !== 'differential' && pipe.kind !== 'packOff' && pipe.kind !== 'salt') ||
      !isNumber(pipe.atSeconds) ||
      !isNumber(pipe.depthFt) ||
      !isNumber(pipe.hits) ||
      !isNumber(pipe.jarLeft) ||
      !isNumber(pipe.fishLeft) ||
      typeof pipe.sidetrack !== 'boolean')
  ) {
    throw new SaveFormatError('tour stuck pipe');
  }
  if (career !== null && career !== undefined) {
    if (!isRecord(career) || !isNumber(career.money) || !isNumber(career.reputation) || typeof career.rank !== 'string' || !Array.isArray(career.log) || !Array.isArray(career.upgrades)) {
      throw new SaveFormatError('career');
    }
    const pad = career.pad;
    if (
      pad !== null &&
      (!isRecord(pad) || typeof pad.templateId !== 'string' || typeof pad.seed !== 'string' || !isNumber(pad.wells) || !isNumber(pad.done) || pad.done < 0 || pad.done >= pad.wells)
    ) {
      throw new SaveFormatError('career pad');
    }
    const crew = career.crew;
    if (!isRecord(crew) || !isNumber(crew.stars) || crew.stars < 1 || crew.stars > 5 || !isNumber(crew.cleanWells)) throw new SaveFormatError('career crew');
  }
  const log = tour.log;
  if (
    !isRecord(log) ||
    !Array.isArray(log.seconds) ||
    !Array.isArray(log.depthFt) ||
    log.seconds.length !== log.depthFt.length ||
    !log.seconds.every(isNumber) ||
    !log.depthFt.every(isNumber)
  ) {
    throw new SaveFormatError('tour log');
  }
  if (!isRecord(well) || well.id !== tour.wellId || !Array.isArray(well.layers) || well.layers.length === 0) {
    throw new SaveFormatError('well');
  }
  if (!isRecord(faders)) throw new SaveFormatError('faders');
  const kept: SavedFaders = { wob: 0, rotary: 0, pumps: 0, mud: 0, choke: 0 };
  for (const key of Object.keys(kept) as (keyof SavedFaders)[]) {
    const v = faders[key];
    if (!isNumber(v)) throw new SaveFormatError(`fader ${key}`);
    kept[key] = Math.min(1, Math.max(0, v));
  }
  if (guide !== null && guide !== undefined) {
    if (!isRecord(guide) || !Array.isArray(guide.seen)) throw new SaveFormatError('guide');
  }
  return {
    version: CURRENT_VERSION,
    tour: tour as unknown as TourState,
    faders: kept,
    guide: (guide ?? null) as GuideState | null,
    well: well as unknown as WellSpec,
    career: (career ?? null) as Career | null,
  };
}
