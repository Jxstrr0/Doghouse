// What the cab screen shows, worked out from the tour state as plain text and
// levels. No DOM here, so tests can check every line the player can read.
// screen.ts puts these values on the page.

import { t, tDynamic, type StringKey } from '../data/strings';
import alarmTuning from '../data/tuning/alarms.json';
import { LAMPS, MORE_LAMPS, lamps, type LampId, type LampLevel } from '../sim/alarms';
import { crewClock, wallClock } from '../sim/clock';
import type { RadioCall, Urgency } from '../sim/radio';
import { freezeWarning } from '../sim/crew';
import { treatDue } from '../sim/h2s';
import { NO_MARGIN, bitTvd, budgetLeft, getWell, holePct, rigOf, sectionReading, shownGasUnits, type SectionReading, type TourState } from '../sim/tour';
import wellTuning from '../data/tuning/well.json';
import { layerAt, REGIONS } from '../sim/data';
import { seaNowFt } from '../sim/seatour';
import { formatter, num, radioValue, type Formatter, type Units } from './format';
import { buildReport } from '../game/report';
import { settle } from '../game/economy';
import { reportView, type ReportView } from './report';
import { feedFtPerSec } from '../sim/hookload';
import type { WeightView } from './weight';

export const GAUGES = ['pit', 'spp', 'ecd', 'gas', 'mud', 'temp', 'returns', 'rate', 'drag', 'hole', 'bit', 'h2s', 'inc', 'zone', 'tf', 'dd'] as const;

/** Gauge pages, swiped left and right: the four core gauges first (plan v2). */
export const GAUGE_PAGES: readonly (readonly GaugeId[])[] = [
  ['pit', 'spp', 'ecd', 'gas'],
  ['mud', 'temp', 'returns', 'rate'],
  ['drag', 'hole', 'bit', 'h2s'],
  // The section gauge, on directional wells only (docs/rules/FIREWEED.md, section 3).
  ['inc', 'zone', 'tf', 'dd'],
];
/** The gauge page that only shows on a directional well. */
export const SECTION_PAGE = 3;
export type GaugeId = (typeof GAUGES)[number];

/** A gauge's colour: clear, amber or red. */
export type GaugeLevel = 'off' | 'warn' | 'danger';

export interface GaugeView {
  /** Number the arc shows (oilfield units; the arc only cares about position). */
  value: number;
  text: string;
  unit: string;
  level: GaugeLevel;
  spoken: string;
}

export interface RadioView {
  id: number;
  speaker: string;
  speakerId: string;
  text: string;
  urgency: Urgency;
}

export interface FaderView {
  readout: string;
  spoken: string;
  disabled: boolean;
}

export interface ActionView {
  label: string;
  enabled: boolean;
  /** Needs a hold to fire (the costly or dangerous ones). */
  hold: boolean;
}

export interface CabView {
  depth: string;
  rate: string;
  budget: string;
  budgetLow: boolean;
  clock: string;
  mode: string;
  crewClock: boolean;
  lamps: Record<LampId, { level: LampLevel; spoken: string }>;
  /** The marker for the second lamp page: the worst lamp lit over there. */
  moreLamps: { level: LampLevel; spoken: string };
  radio: RadioView | null;
  radioLog: RadioView[];
  gauges: Record<GaugeId, GaugeView>;
  /** The ECD gauge's safe band, ppg (null if nothing to show). */
  ecdBand: { pore: number | null; frac: number | null };
  /** The SPP gauge's band during a kill: the schedule, give or take the coach's tolerance, psi. */
  sppBand: { from: number | null; to: number | null };
  /** A directional well: the section gauge page shows, and its zone gauge's band (ft about the centre line). */
  directional: boolean;
  zoneBand: { from: number | null; to: number | null };
  /** The Kill sheet view in the cab window. */
  killSheet: KillSheetView;
  helper: string;
  faders: Record<'wob' | 'rotary' | 'pumps' | 'mud' | 'choke', FaderView>;
  /** The weight indicator on the landscape cab's console. */
  weight: WeightView;
  /** The brake handle's readout: how fast the block is coming down (landscape cab). */
  brake: FaderView;
  actions: Record<'flowCheck' | 'shutIn' | 'casing' | 'bitTrip', ActionView>;
  /** The end-of-well report: handed over, or lost in a blowout (src/ui/report.ts). */
  done: ReportView | null;
  /** Labels for the Hole view, in the player's units. */
  hole: { bit: string; ecd: string; shoe: string; casingPoint: string | null; pore: string; frac: string };
}

/** The Kill sheet view: a status line, the schedule as a chart, and the sheet's rows. */
export interface KillSheetView {
  /** One short line for the Kill tab. */
  status: string;
  /** ICP, FCP and the kill mud on one line (null before a kill sheet). */
  summary: string | null;
  /** What to do next, in full, at the top of the open sheet (null when there's nothing to do). */
  note: string | null;
  /** The drillpipe schedule, psi against strokes, and where the kill is on it (null before a kill sheet). */
  chart: null | {
    icp: number;
    fcp: number;
    toBit: number;
    total: number;
    strokes: number | null;
    dp: number | null;
    /** True for the driller's first circulation, which holds ICP all the way round. */
    flat: boolean;
  };
  rows: [string, string][];
  /** The player's own working, from Senior driller (null when the toolpush fills the sheet in). */
  form: KillFormView | null;
}

/**
 * Where the player's own kill sheet stands (src/game/session.ts, sheetState):
 * 'none' when the toolpush fills it in or the kill is under way, 'open' while
 * it waits to check out, 'checked' once it has.
 */
export type OwnSheet = 'none' | 'open' | 'checked';

/** The four lines the player works out: each with its unit and the formula shown when it's wrong. */
export interface KillFormView {
  checked: boolean;
  /** Changes when a new kill sheet goes up, so the form starts blank. */
  sheetId: number;
  lines: Record<'kmw' | 'icp' | 'fcp' | 'toBit', { label: string; unit: string; formula: string; decimal: boolean }>;
}

/** The fader settings the player has chosen, in real units. */
export interface FaderSettings {
  wobKlb: number;
  rpm: number;
  gpm: number;
  mudTargetPpg: number;
  chokeOpen: number;
  /** The brake handle, when it drives weight on bit (src/sim/hookload.ts). */
  brakeRelease?: number;
}

export function cabView(state: TourState, units: Units, faders: FaderSettings, selected: GaugeId, own: OwnSheet = 'none'): CabView {
  const f = formatter(units);
  const live = state.live;
  const lampLevels = lamps(state);
  const well = getWell(state.wellId);

  // Top readouts.
  const rate =
    state.mode === 'connection'
      ? t('readout.connection')
      : state.mode === 'drilling'
        ? live.ropFtHr > 0
          ? f.full(f.rate, live.ropFtHr)
          : t('readout.offBottom')
        : t(modeKey(state));
  const left = budgetLeft(state);

  // Cab wall.
  const wall = wallClock(state);
  const monthKey = `month.${wall.month}`;
  const clock = t('clock.wall', {
    month: tDynamic(monthKey),
    day: wall.day,
    time: `${String(wall.hour).padStart(2, '0')}:${String(wall.minute).padStart(2, '0')}`,
  });

  // Lamps.
  const lampViews = {} as CabView['lamps'];
  for (const id of LAMPS) {
    const level = lampLevels[id];
    lampViews[id] = { level, spoken: t('lamp.state', { lamp: t(`lamp.${id}`), level: t(`lamp.${level}`) }) };
  }

  // The second lamp page's marker. BOP's white status shows as white.
  const litMore = MORE_LAMPS.filter((id) => lampLevels[id] !== 'off');
  const moreLevel = litMore.reduce<LampLevel>((w, id) => (rank(lampLevels[id]) > rank(w) || w === 'off' ? lampLevels[id] : w), 'off');
  const moreLamps = {
    level: moreLevel,
    spoken: litMore.length
      ? t('lamp.moreLit', { lamps: litMore.map((id) => lampViews[id].spoken).join(', ') })
      : t('lamp.state', { lamp: t('lamp.more'), level: t('lamp.off') }),
  };

  // Gauges.
  const section = sectionReading(state);
  const gauges = gaugeViews(state, f, lampLevels, section);

  // ECD window: the forecast (what the player was told), never the truth.
  const pore = live.windowPorePpg;
  const frac = live.windowFracPpg;

  // Radio.
  const calls = state.radio.calls;
  const radioLog = calls.slice(-8).reverse().map((c) => radioView(c, f));

  return {
    depth: f.full(f.depth, state.holeDepthFt),
    rate,
    budget: f.money(left),
    budgetLow: left < 0,
    clock,
    mode: t(modeKey(state)),
    crewClock: crewClock(state),
    lamps: lampViews,
    moreLamps,
    radio: radioLog[0] ?? null,
    radioLog,
    gauges,
    ecdBand: { pore, frac },
    sppBand:
      live.killTargetPsi === null
        ? { from: null, to: null }
        : { from: live.killTargetPsi - wellTuning.kill.coachTolerancePsi, to: live.killTargetPsi + wellTuning.kill.coachTolerancePsi },
    directional: section !== null,
    zoneBand: section ? { from: -section.halfFt, to: section.halfFt } : { from: null, to: null },
    killSheet: killSheetView(state, f, own),
    // A section gauge chosen on an earlier, directional well: back to the pit.
    helper: helperLine(state, f, gauges, section || !GAUGE_PAGES[SECTION_PAGE]?.includes(selected) ? selected : 'pit', pore, frac, own),
    faders: faderViews(state, f, faders),
    weight: weightView(state, f),
    brake: brakeView(state, f, faders.brakeRelease ?? 0),
    actions: actionViews(state, well.tdFt, f),
    done: state.mode === 'done' || state.mode === 'lost' ? finishedReport(state, f) : null,
    hole: holeLabels(state, f),
  };
}

/** Puts a radio call into words, in the player's units. */
export function radioView(call: RadioCall, f: Formatter): RadioView {
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(call.params)) {
    values[name] = name === 'rock' ? tDynamic(`rock.${String(value)}`) : radioValue(f, name, value);
  }
  return {
    id: call.id,
    speaker: tDynamic(`speaker.${call.speaker}`),
    speakerId: call.speaker,
    text: capitalise(tDynamic(call.key, values)),
    urgency: call.urgency,
  };
}

function modeKey(state: TourState): StringKey {
  const live = state.live;
  if (state.mode === 'drilling') {
    if (live.wobKlb > 0 && live.ropFtHr > 0) return 'mode.drilling';
    return live.gpm > 0 ? 'mode.offBottom' : 'mode.still';
  }
  return `mode.${state.mode}`;
}

function gaugeViews(
  state: TourState,
  f: Formatter,
  lampLevels: Record<LampId, LampLevel>,
  section: SectionReading | null,
): Record<GaugeId, GaugeView> {
  const live = state.live;
  const gas = shownGasUnits(state);
  const pit = state.pit.shownBbl;
  const pitLevel = worst(lampLevels.kick, lampLevels.loss);
  const ecdLevel = forecastVerdict(state) === 'help.verdict.safe' ? 'off' : forecastVerdict(state) === 'help.verdict.thin' ? 'warn' : 'danger';
  const g = (
    label: StringKey,
    value: number,
    text: string,
    unit: string,
    level: GaugeLevel,
  ): GaugeView => ({ value, text, unit, level, spoken: `${t(label)} ${text} ${unit}` });

  return {
    pit: g('gauge.pit', pit, f.gain.value(pit), f.gain.unit, pitLevel),
    spp: g('gauge.spp', live.sppPsi, f.pressure.value(live.sppPsi), f.pressure.unit, 'off'),
    ecd: g('gauge.ecd', live.ecdPpg, f.density.value(live.ecdPpg), f.density.unit, ecdLevel),
    gas: g('gauge.gas', gas, num(gas), t('unit.gasUnits'), toGauge(lampLevels.gas)),
    mud: g('gauge.mud', state.mud.ppg, f.density.value(state.mud.ppg), f.density.unit, 'off'),
    returns: g(
      'gauge.returns',
      live.returnsPct,
      live.gpm > 0 ? num(live.returnsPct) : '0',
      t('unit.pct'),
      live.gpm > 0 && Math.abs(live.returnsPct - 100) >= 2 ? 'warn' : 'off',
    ),
    rate: g(
      'gauge.rate',
      state.mode === 'drilling' ? live.ropFtHr : 0,
      f.rate.value(state.mode === 'drilling' ? live.ropFtHr : 0),
      f.rate.unit,
      'off',
    ),
    temp: g('gauge.temp', live.temperatureF, f.temperature.value(live.temperatureF), f.temperature.unit, 'off'),
    drag: g('gauge.drag', live.dragPct, num(live.dragPct), t('unit.pct'), toGauge(lampLevels.drag)),
    hole: g('gauge.hole', holePct(state), num(holePct(state)), t('unit.pct'), toGauge(lampLevels.hole)),
    bit: g('gauge.bit', state.bit.lifePct, num(state.bit.lifePct), t('unit.pct'), toGauge(lampLevels.bit)),
    // The shakers' H2S sensor (Coldspring's sour gas): reads 0 on a sweet well.
    h2s: g('gauge.h2s', state.h2s.ppm, num(state.h2s.ppm), t('unit.ppm'), toGauge(lampLevels.h2s)),
    ...sectionGauges(section, f, g),
  };
}

/**
 * The section gauge (docs/rules/FIREWEED.md, section 3): inclination, the
 * gamma's height about the zone's centre line (amber in the zone's outer
 * quarters, red out of it, once landed), the toolface (tap to switch) and
 * the DD's call. Zeros on a vertical well, where the page is hidden.
 */
function sectionGauges(
  s: SectionReading | null,
  f: Formatter,
  g: (label: StringKey, value: number, text: string, unit: string, level: GaugeLevel) => GaugeView,
): Pick<Record<GaugeId, GaugeView>, 'inc' | 'zone' | 'tf' | 'dd'> {
  const inc = s?.incDeg ?? 0;
  const off = s?.aboveCentreFt ?? 0;
  const half = s?.halfFt ?? 0;
  const out = Math.abs(off) > half;
  const edge = Math.abs(off) > half / 2;
  const zoneLevel: GaugeLevel = !s?.landed ? 'off' : out ? 'danger' : edge ? 'warn' : 'off';
  const call = s?.call ?? null;
  const pending = call !== null && call.kind === 'slide' && call.leftFt > 0;
  const wrongSide = pending && s !== null && s.toolface !== call.toolface;
  const side = (tf: 'high' | 'low'): string => t(tf === 'high' ? 'gauge.tf.high' : 'gauge.tf.low');
  const ddUnit = !call ? t('gauge.dd.none') : pending ? `${f.depth.unit} ${side(call.toolface)}` : t('gauge.dd.rotate');
  // The MWD over its temperature rating (docs/rules/OSSARA.md, section 4): no inclination, no gamma.
  if (s?.dark) {
    const blank = t('gauge.dark');
    return {
      inc: g('gauge.inc', 0, blank, t('unit.deg'), 'warn'),
      zone: g('gauge.zone', 0, blank, f.depth.unit, 'warn'),
      tf: g('gauge.tf', s.toolface === 'low' ? 0 : 1, side(s.toolface), t('gauge.tf.unit'), wrongSide ? 'warn' : 'off'),
      dd: g('gauge.dd', pending ? call.leftFt : 0, pending ? f.depth.value(call.leftFt) : '0', ddUnit, 'off'),
    };
  }
  return {
    inc: g('gauge.inc', inc, num(inc, 1), t('unit.deg'), 'off'),
    zone: g('gauge.zone', off, `${off > 0 ? '+' : ''}${f.depth.value(off)}`, f.depth.unit, zoneLevel),
    tf: g('gauge.tf', s?.toolface === 'low' ? 0 : 1, side(s?.toolface ?? 'high'), t('gauge.tf.unit'), wrongSide ? 'warn' : 'off'),
    dd: g('gauge.dd', pending ? call.leftFt : 0, pending ? f.depth.value(call.leftFt) : '0', ddUnit, 'off'),
  };
}

/** The one line under the gauges that says what the selected gauge means now. */
function helperLine(
  state: TourState,
  f: Formatter,
  gauges: Record<GaugeId, GaugeView>,
  selected: GaugeId,
  pore: number | null,
  frac: number | null,
  own: OwnSheet,
): string {
  const live = state.live;
  if (own === 'open') {
    return live.gpm > 0 || !live.shutInSettled
      ? t('help.sheetFirst')
      : t('help.shutInYours', { sidpp: f.full(f.pressure, live.sidppPsi), sicp: f.full(f.pressure, live.sicpPsi) });
  }
  if (state.mode === 'shutIn' && live.gpm > 0 && live.killTargetPsi !== null && state.killSheet) {
    const sheet = state.killSheet;
    return t('help.kill', {
      dp: f.full(f.pressure, live.sppPsi),
      target: f.full(f.pressure, live.killTargetPsi),
      verdict: t(scheduleVerdict(live.sppPsi, live.killTargetPsi)),
      strokes: num(live.killStrokes),
      total: num(sheet.strokesToBit + sheet.strokesBitToSurface),
    });
  }
  if (state.mode === 'shutIn') {
    return live.shutInSettled
      ? t('help.shutIn', {
          sidpp: f.full(f.pressure, live.sidppPsi),
          sicp: f.full(f.pressure, live.sicpPsi),
          kmw: f.full(f.density, live.killMudPpg),
        })
      : t('help.shutInBuilding', { sidpp: f.full(f.pressure, live.sidppPsi) });
  }
  const full = (id: GaugeId): string => `${gauges[id].text} ${gauges[id].unit}`;
  switch (selected) {
    case 'ecd': {
      const verdict = forecastVerdict(state);
      const ecd = f.density.value(live.ecdPpg);
      if (frac === null) return t('help.ecdNoPore', { ecd, frac: '?', verdict: t(verdict) });
      if (pore === null) return t('help.ecdNoPore', { ecd, frac: f.density.value(frac), verdict: t(verdict) });
      return t('help.ecd', { ecd, pore: f.density.value(pore), frac: f.density.value(frac), verdict: t(verdict) });
    }
    case 'pit':
      return t('help.pit', { gain: full('pit') });
    case 'spp':
      return t('help.spp', { spp: full('spp') });
    case 'gas':
      return t('help.gas', { units: gauges.gas.text });
    case 'mud':
      return t('help.mud', { mud: full('mud'), target: f.full(f.density, state.mud.targetPpg) });
    case 'returns':
      return t('help.returns', { pct: `${gauges.returns.text}%` });
    case 'temp':
      return t('help.temp', { temp: full('temp') });
    case 'rate':
      return t('help.rate', { rate: full('rate'), avg: f.full(f.rate, state.ropAvgFtHr) });
    case 'drag':
      return t('help.drag', { pct: `${gauges.drag.text}%` });
    case 'hole':
      return t('help.hole', { pct: `${gauges.hole.text}%` });
    case 'bit':
      return t('help.bit', { pct: `${gauges.bit.text}%` });
    case 'h2s':
      return t(state.h2s.scavenger > 0 ? 'help.h2sTreated' : 'help.h2s', { ppm: full('h2s') });
    case 'inc':
      if (state.heat.mwdDark) return t('help.mwdDark');
      return t('help.inc', { inc: gauges.inc.text });
    case 'zone': {
      const s = sectionReading(state);
      if (!s) return t('help.zone.none');
      if (s.dark) return t('help.mwdDark');
      const away = f.full(f.depth, Math.abs(s.aboveCentreFt));
      return t(s.aboveCentreFt >= 0 ? 'help.zone.above' : 'help.zone.below', { away, half: f.full(f.depth, s.halfFt) });
    }
    case 'tf':
      return t(state.path?.toolface === 'low' ? 'help.tf.low' : 'help.tf.high');
    case 'dd': {
      const s = sectionReading(state);
      const call = s?.call;
      if (!s || !call) return t('help.dd.none', { kop: f.full(f.depth, s?.kopFt ?? 0) });
      if (call.kind === 'slide' && call.leftFt > 0) {
        return t(call.toolface === 'high' ? 'help.dd.slideHigh' : 'help.dd.slideLow', { left: f.full(f.depth, call.leftFt) });
      }
      return t('help.dd.rotate');
    }
  }
}

/** On the schedule, or which way to move the choke. */
function scheduleVerdict(dp: number, target: number): StringKey {
  const off = dp - target;
  if (Math.abs(off) <= wellTuning.kill.coachTolerancePsi) return 'kill.verdict.on';
  return off > 0 ? 'kill.verdict.high' : 'kill.verdict.low';
}

/** The Kill sheet view: what the toolpush filled in, and where the kill stands. */
function killSheetView(state: TourState, f: Formatter, own: OwnSheet): KillSheetView {
  const sheet = state.killSheet;
  const live = state.live;
  if (!sheet) return { status: t('kill.none'), summary: null, note: null, chart: null, rows: [], form: null };
  if (own !== 'none') {
    const form = killFormView(sheet.atSeconds, f, own === 'checked');
    if (own === 'open') {
      // The player works the sheet out: show what they work from, not the answers.
      const p = (psi: number): string => f.full(f.pressure, psi);
      const bblPerStroke = wellTuning.geometry.pumpBblPerStroke;
      return {
        status: t('kill.yours'),
        summary: null,
        note: t('kill.yoursNote'),
        chart: null,
        rows: [
          [t('kill.row.sidpp'), p(sheet.sidppPsi)],
          [t('kill.row.sicp'), p(sheet.sicpPsi)],
          [t('kill.row.mud'), f.full(f.density, sheet.mudPpg)],
          // Kill mud works from true vertical depth (a directional well's is less than the hole's length).
          [t('kill.row.depth'), f.full(f.depth, sheet.tvdFt ?? sheet.depthFt)],
          ...(sheet.tvdFt !== undefined && Math.round(sheet.tvdFt) !== Math.round(sheet.depthFt)
            ? ([[t('kill.row.md'), f.full(f.depth, sheet.depthFt)]] as [string, string][])
            : []),
          [t('kill.row.scr'), t('kill.scrValue', { psi: p(sheet.scrPsi), spm: num(sheet.scrSpm), depth: f.full(f.depth, sheet.scrDepthFt) })],
          [t('kill.row.string'), f.full(f.volume, sheet.strokesToBit * bblPerStroke)],
          [t('kill.row.annulus'), f.full(f.volume, sheet.strokesBitToSurface * bblPerStroke)],
          [t('kill.row.pump'), t('kill.pumpValue', { volume: f.full(f.pumpOutput, bblPerStroke) })],
          [t('kill.row.gain'), f.full(f.volume, sheet.gainBbl)],
          [t('kill.row.maasp'), p(sheet.maaspPsi)],
        ],
        form,
      };
    }
    return { ...killSheetView(state, f, 'none'), form };
  }
  const kill = state.kill;
  const total = sheet.strokesToBit + sheet.strokesBitToSurface;
  const p = (psi: number): string => f.full(f.pressure, psi);
  // What the driller needs while pumping comes first: the window shows
  // about five rows before it scrolls.
  const rows: [string, string][] = [
    [t('kill.row.icp'), p(sheet.icpPsi)],
    [t('kill.row.fcp'), p(sheet.fcpPsi)],
    [t('kill.row.kmw'), t('kill.kmwValue', { kmw: f.full(f.density, sheet.killPpg), mix: f.full(f.density, sheet.mixPpg) })],
    [t('kill.row.toBit'), num(sheet.strokesToBit)],
    [t('kill.row.toSurface'), num(sheet.strokesBitToSurface)],
    [t('kill.row.maasp'), t('kill.maaspValue', { now: p(sheet.maaspPsi), kill: p(sheet.maaspKillPsi) })],
    [t('kill.row.sidpp'), p(sheet.sidppPsi)],
    [t('kill.row.sicp'), p(sheet.sicpPsi)],
    [t('kill.row.gain'), f.full(f.volume, sheet.gainBbl)],
    [t('kill.row.mud'), f.full(f.density, sheet.mudPpg)],
    [t('kill.row.scr'), t('kill.scrValue', { psi: p(sheet.scrPsi), spm: num(sheet.scrSpm), depth: f.full(f.depth, sheet.scrDepthFt) })],
  ];
  const mix = f.full(f.density, sheet.mixPpg);
  let status: string;
  let note: string | null = null;
  const open = state.mode === 'shutIn' && sheet.atSeconds >= state.shutIn.startedAt;
  if (!open) status = t('kill.closed');
  else if (!kill) {
    status = t('kill.ready', { mix, icp: p(sheet.icpPsi) });
    note = t('kill.readyNote', { mix, icp: p(sheet.icpPsi) });
  } else if (kill.phase === 'dead') status = t('kill.dead');
  else if (kill.phase === 'check') {
    status = t('kill.check');
    note = t('kill.checkNote');
  } else if (kill.phase === 'weightUp') {
    status = t('kill.weightUp', { mix });
    note = t('kill.weightUpNote', { mix });
  } else
    status = t('kill.circulating', {
      method: t(kill.method === 'waitWeight' ? 'kill.method.waitWeight' : 'kill.method.drillers'),
      n: num(kill.circulation),
      strokes: num(kill.strokes),
      total: num(total),
    });
  const onSchedule = open && kill !== null && (kill.phase === 'circulating' || kill.phase === 'weightUp');
  return {
    status,
    summary: t('kill.summary', { icp: p(sheet.icpPsi), fcp: p(sheet.fcpPsi), mix }),
    note,
    chart: {
      icp: sheet.icpPsi,
      fcp: sheet.fcpPsi,
      toBit: sheet.strokesToBit,
      total,
      strokes: onSchedule ? Math.min(kill.strokes, total) : null,
      dp: onSchedule && live.gpm > 0 ? live.sppPsi : null,
      flat: onSchedule && kill.method === 'drillers' && kill.circulation === 1,
    },
    rows,
    form: null,
  };
}

/** The player's four lines, in their units, with the formula for each. */
function killFormView(sheetId: number, f: Formatter, checked: boolean): KillFormView {
  const metric = f.units === 'metric';
  return {
    checked,
    sheetId,
    lines: {
      kmw: { label: t('kill.form.kmw'), unit: f.density.unit, formula: t(metric ? 'kill.formula.kmwMetric' : 'kill.formula.kmw'), decimal: !metric },
      icp: { label: t('kill.form.icp'), unit: f.pressure.unit, formula: t('kill.formula.icp'), decimal: false },
      fcp: { label: t('kill.form.fcp'), unit: f.pressure.unit, formula: t('kill.formula.fcp'), decimal: false },
      toBit: { label: t('kill.form.toBit'), unit: t('kill.form.strokes'), formula: t('kill.formula.toBit'), decimal: false },
    },
  };
}

/**
 * How the hole pressure sits in the forecast window: the gauge colour and the
 * helper's verdict. Read against the forecast, as the player would; the
 * truth shows itself in kicks, gas and losses.
 */
function forecastVerdict(state: TourState): StringKey {
  const live = state.live;
  const pore = live.windowPorePpg;
  const frac = live.windowFracPpg;
  const poreMargin = pore === null ? NO_MARGIN : live.wellborePpg - pore;
  const fracMargin = frac === null ? NO_MARGIN : frac - live.wellborePpg;
  if (poreMargin < 0) return 'help.verdict.under';
  if (fracMargin < 0) return 'help.verdict.over';
  if (Math.min(poreMargin, fracMargin) < alarmTuning.ecdGauge.thinMarginPpg) return 'help.verdict.thin';
  return 'help.verdict.safe';
}

function faderViews(state: TourState, f: Formatter, s: FaderSettings): CabView['faders'] {
  const shut = state.mode === 'shutIn';
  const weight = f.full(f.weight, s.wobKlb);
  const rpm = t('fader.rpm', { rpm: num(s.rpm) });
  const flow = f.full(f.flow, s.gpm);
  const mud = f.full(f.density, s.mudTargetPpg);
  const choke = t('fader.pctOpen', { pct: num(s.chokeOpen * 100) });
  return {
    wob: { readout: f.weight.value(s.wobKlb), spoken: weight, disabled: false },
    rotary: { readout: num(s.rpm), spoken: rpm, disabled: false },
    pumps: { readout: f.flow.value(s.gpm), spoken: flow, disabled: false },
    mud: { readout: f.density.value(s.mudTargetPpg), spoken: mud, disabled: false },
    choke: shut
      ? { readout: `${num(s.chokeOpen * 100)}%`, spoken: choke, disabled: false }
      : { readout: t('fader.chokeLocked'), spoken: t('fader.chokeLocked'), disabled: true },
  };
}

/** The weight indicator: hook load against the off-bottom weight, and the weight on bit between them. */
export function weightView(state: TourState, f: Formatter): WeightView {
  const live = state.live;
  const rig = rigOf(state);
  const wob = f.weight.value(live.wobKlb);
  const hook = f.weight.value(live.hookLoadKlb);
  return {
    hookKlb: live.hookLoadKlb,
    offBottomKlb: live.offBottomKlb,
    maxKlb: rig.hookLoadKlb,
    wob,
    hook: t('weight.hook', { unit: f.weight.unit, hook }),
    hookValue: hook,
    unit: f.weight.unit,
    level: live.wobKlb > rig.wobKlb[1] ? 'warn' : 'off',
    spoken: t('weight.spoken', { wob: f.full(f.weight, live.wobKlb), hook: f.full(f.weight, live.hookLoadKlb) }),
  };
}

/** The brake handle's readout: the feed rate, or that the crew has the string. */
export function brakeView(state: TourState, f: Formatter, release: number): FaderView {
  if (state.mode !== 'drilling') return { readout: t('brake.crew'), spoken: t('brake.crew'), disabled: true };
  const ftHr = feedFtPerSec(release) * 3600;
  if (ftHr <= 0) return { readout: t('brake.held'), spoken: t('brake.held'), disabled: false };
  return {
    readout: f.full(f.rate, ftHr),
    spoken: t('brake.spoken', { pct: num(release * 100), rate: f.full(f.rate, ftHr) }),
    disabled: false,
  };
}

/** The sea's wave height now, ft (0 on land). */
function seaNow(state: TourState): number {
  const well = getWell(state.wellId);
  return seaNowFt(state, well, REGIONS[well.region]!);
}

/** True when the crew can steam the lines (a freeze-up warning is up and they aren't at it yet). */
export function steamDue(state: TourState): boolean {
  return freezeWarning(state) && state.freeze.steamLeft === 0;
}

/**
 * What the casing button does now: steam frozen lines first, then treat the
 * mud for H2S when the lamp is lit with no scavenger in it, else run casing.
 */
export function casingAction(state: TourState): 'steamLines' | 'treatMud' | 'jar' | 'runCasing' {
  if (steamDue(state)) return 'steamLines';
  if (treatDue(state)) return 'treatMud';
  if (state.stuck.pipe) return 'jar';
  return 'runCasing';
}

/** What the bit trip button does now: fish for stuck pipe, else a bit trip. */
export function tripAction(state: TourState): 'fish' | 'bitTrip' {
  return state.stuck.pipe ? 'fish' : 'bitTrip';
}

/** The casing and bit trip buttons while the string is stuck: Jar it, and Fish it (held, it can't be undone). */
function stuckActions(state: TourState): Pick<CabView['actions'], 'casing' | 'bitTrip'> | null {
  const pipe = state.stuck.pipe;
  if (!pipe) return null;
  const busy = pipe.jarLeft > 0 || pipe.fishLeft > 0 || state.mode === 'shutIn';
  return {
    casing: { label: t(pipe.jarLeft > 0 ? 'action.jarring' : 'action.jar'), enabled: !busy, hold: false },
    bitTrip: { label: t(pipe.fishLeft > 0 ? 'action.fishing' : 'action.fish'), enabled: !busy, hold: true },
  };
}

function actionViews(state: TourState, tdFt: number, f: Formatter): CabView['actions'] {
  const m = state.mode;
  const atTd = state.holeDepthFt >= tdFt;
  return {
    flowCheck: { label: t('action.flowCheck'), enabled: m === 'drilling', hold: false },
    shutIn:
      m === 'shutIn'
        ? { label: t('action.openUp'), enabled: true, hold: true }
        : { label: t('action.shutIn'), enabled: m !== 'done' && m !== 'lost', hold: true },
    // A freeze-up turns the casing button into Steam lines until the lines
    // are clear; H2S with no scavenger in the mud turns it into Treat mud.
    casing: casingAction(state) !== 'runCasing'
      ? { label: t(casingAction(state) === 'steamLines' ? 'action.steamLines' : 'action.treatMud'), enabled: m !== 'done' && m !== 'lost', hold: false }
      : state.sea?.waitingFor
        ? // Offshore, the crew is waiting on weather to bring the casing aboard: the sea now.
          { label: t('action.weatherWait', { sea: f.full(f.depth, Math.round(seaNow(state))) }), enabled: false, hold: false }
        : {
            label: atTd || m === 'casingPoint' ? t('action.runCasing') : t('action.casing'),
            enabled: m === 'td' || m === 'casingPoint',
            hold: false,
          },
    bitTrip: { label: t('action.bitTrip'), enabled: m === 'drilling' || m === 'td' || m === 'casingPoint', hold: true },
    // Stuck pipe takes over both (after steaming and treating, which still come first).
    ...stuckActions(state),
  };
}

/**
 * The well report, built once per finished well and unit system: a finished
 * tour doesn't change, and working out par's curve every frame would be waste.
 */
let reportCache: { tour: TourState; seconds: number; units: Units; view: ReportView } | null = null;
function finishedReport(state: TourState, f: Formatter): ReportView {
  const c = reportCache;
  if (c && c.tour === state && c.seconds === state.seconds && c.units === f.units) return c.view;
  const view = reportView(buildReport(state, settle(state)), f);
  reportCache = { tour: state, seconds: state.seconds, units: f.units, view };
  return view;
}

/** The worse of two lamp levels, as a gauge level (a white status counts as clear). */
function worst(a: LampLevel, b: LampLevel): GaugeLevel {
  return toGauge(rank(a) >= rank(b) ? a : b);
}

function rank(level: LampLevel): number {
  return { off: 0, on: 0, warn: 1, danger: 2 }[level];
}

function toGauge(level: LampLevel): GaugeLevel {
  return level === 'on' ? 'off' : level;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The Hole view's labels: bit depth, hole pressure, shoe, and the layer at the bit. */
function holeLabels(state: TourState, f: Formatter): CabView['hole'] {
  const well = getWell(state.wellId);
  // The Hole view draws by true vertical depth (on a vertical well, the depth).
  const tvd = bitTvd(state);
  const layer = layerAt(well, tvd);
  const planFt = state.plan.casingPoints[state.casing.next];
  return {
    bit: state.path
      ? t('window.bitTvd', { depth: f.full(f.depth, tvd) })
      : t('window.bit', { depth: f.full(f.depth, state.holeDepthFt) }),
    ecd: t('window.ecd', { value: f.density.value(state.live.wellborePpg) }),
    shoe: t('window.shoe', { depth: f.full(f.depth, state.shoe.ft) }),
    casingPoint: planFt === undefined ? null : t('window.casingPoint', { depth: f.full(f.depth, planFt) }),
    pore: t('window.pore', { value: f.density.value(layer.porePpg) }),
    frac: t('window.frac', { value: f.density.value(layer.fracPpg) }),
  };
}
