// The portrait cab screen: one window, one panel, nothing clipped.
//
//   readouts   depth · rate · budget left
//   window     the rig or the hole, wall clock, rig state, pause and speed
//   lamps      the annunciator: dark until something is wrong
//   radio      the crew talking: speaker, line, colour by urgency (on the
//              guided tour, the toolpush's guide card takes its place while
//              the clock is stopped, and a ring marks the control to use)
//   gauges     four core gauges, swipe for six more; a helper line under them
//   faders     WOB, rotary, pumps, mud, choke
//   actions    flow check, shut in (hold), casing, bit trip (hold)
//
// On a phone on its side (or a computer) the same parts are laid out as the
// landscape cab (milestone 9, src/ui/layout.ts): the brake handle and the
// weight indicator under the driller's left hand, the window and the gauges
// in front, the lamp panel, faders and buttons on the right.
//
// The screen reads the session and sends it inputs; it never changes the
// sim's state itself. All words come from the string table.

import { t, tDynamic, type StringKey } from '../data/strings';
import { LAMPS, MAIN_LAMPS, MORE_LAMPS, type LampId } from '../sim/alarms';
import type { CabinInput } from '../render/cabin';
import type { Command } from './controls';
import { act, checkKillSheet, getWell, type Action } from '../sim/tour';
import { RIGS, type RigId } from '../sim/data';
import { slowRateGpm } from '../sim/kill';
import { formatter, readNumber } from './format';
import {
  brakeInCharge,
  faderSteps,
  handleToMatch,
  inputsFrom,
  positionsFor,
  sheetState,
  WELL_CHOICES,
  type FaderId,
  type Session,
  type WeightControl,
  type WellChoice,
} from '../game/session';
import { createBrake } from './brake';
import { createWeightIndicator } from './weight';
import { currentLayout, isDesk, type Layout } from './layout';
import { hintKeys, keyCap, type HintTarget } from './controls';
import { GUIDE_TARGET, type GuideTarget } from '../game/guide';
import guideTuning from '../data/tuning/guide.json';
import type { TipTarget } from '../game/tips';
import { tipView } from './tips';
import { countsWanted, setCountsOn } from '../game/analytics';
import { el, setAttr, setData, setText, svg } from './dom';
import { createFader, type Fader } from './fader';
import { createGauge, type Gauge } from './gauge';
import { TrendRecorder } from './trends';
import { createTrendPanel } from './trendpanel';
import { cabView, casingAction, tripAction, GAUGE_PAGES, GAUGES, SECTION_PAGE, type GaugeId } from './view';
import { createCabWindow } from './window';
import { createSoundControls } from './sound';
import { createGraphicsControls } from './graphics';
import { createAssistControls } from './assists';
import { createIncidentCard, type IncidentView } from './incident';
import { createCareerScreen } from './career';
import { wellName } from '../game/wellname';
import type { CareerChange, Offer, ShopRefusal, UpgradeId } from '../game/career';
import { createReport } from './report';
import { createSaveControls, type BackupState } from './savecode';
import type { FileResult } from '../game/save/safety';
import { createSlotControls } from './slots';
import type { SlotNo, SlotRecord } from '../game/save/slots';
import type { SaveData } from '../game/save/migrations';
import type { Bus } from '../audio/synth';
import type { PlanChoices } from '../sim/plan';
import { createPlanScreen } from './plan';


/** The Longlight maple leaf (24 by 24), the same drawing in every Longlight game and on longlight.games. */
const MAPLE_LEAF =
  'm11.46 24 0.27-5.14a0.57 0.57 0 0 0-0.66-0.58l-5.12 0.9 0.69-1.91a0.39 0.39 0 0 0-0.12-0.43l-5.6-4.54 1.26-0.59a0.39 0.39 0 0 0 0.2-0.47l-1.11-3.41 3.23 0.68a0.39 0.39 0 0 0 0.43-0.23l0.63-1.47 2.52 2.7a0.39 0.39 0 0 0 0.66-0.34l-1.21-6.27 1.95 1.13a0.39 0.39 0 0 0 0.54-0.16l1.98-3.88 1.98 3.88a0.39 0.39 0 0 0 0.54 0.16l1.95-1.13-1.21 6.27a0.39 0.39 0 0 0 0.66 0.34l2.52-2.7 0.63 1.47a0.39 0.39 0 0 0 0.43 0.23l3.23-0.68-1.11 3.41a0.39 0.39 0 0 0 0.2 0.47l1.26 0.59-5.6 4.54a0.39 0.39 0 0 0-0.12 0.43l0.69 1.91-5.12-0.9a0.57 0.57 0 0 0-0.66 0.58l0.27 5.14z';

/** The leaf as a small inline mark in the text colour. */
function mapleLeaf(): SVGSVGElement {
  return svg('svg', { class: 'leaf', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, [
    svg('path', { d: MAPLE_LEAF }),
  ]);
}

export interface ScreenHooks {
  /** The player paused, or asked to resume. */
  onPause: (paused: boolean) => void;
  /** The player wants a fresh well. */
  onRestart: () => void;
  /** Settings changed (save them). */
  onSettings: () => void;
  /** A sound slider was let go: play a sample at its new level. */
  onSoundPreview: (bus: Bus) => void;
  /** The guided tour's card was answered (Carry on, or the control it pointed at). */
  onGuideDone: () => void;
  /** A pasted save code was loaded: replace the tour with it. */
  onLoadSave: (save: SaveData) => void;
  /** Save a backup file of every slot. */
  onBackup: () => Promise<FileResult>;
  /** A backup file's tours, to put in their slots. */
  onRestore: (saves: { slot: SlotNo; save: SaveData }[]) => void;
  /** Another save slot was picked on the pause card. */
  onSlot: (slot: SlotNo) => void;
  /** Another tab saved this tour since: load that newer save here. */
  onReloadSave: () => void;
  /** Spud: start the tour on the plan screen's choices. */
  onSpud: (choices: PlanChoices) => void;
  /** The pause card's Career button, or the career screen's Back (false). */
  onCareer: (open: boolean) => void;
  /** Start a career (the career screen's button, before there is one). */
  onCareerStart: () => void;
  /** Take a well off the job board. */
  onTakeOffer: (offer: Offer) => void;
  /** Buy an upgrade in the rig shop; null when it went through, else why not. */
  onBuyKit: (id: UpgradeId, secondHand: boolean) => ShopRefusal | null;
  /** Move Sundog to another rig; null when it went through, else why not. */
  onBuyRig: (rig: RigId) => ShopRefusal | null;
  /** Walk away from the pad, between its wells. */
  onQuitPad: () => void;
  /** Hire a crew off the Crew card (Toolpush and up), between wells. */
  onHireCrew: (index: number) => void;
  /** Studio groups for the pause card, after Backups (cloud backup): built with the card's hold button. */
  pauseExtras?: (holdButton: (id: string, onFire: () => void) => HTMLButtonElement) => HTMLElement[];
}

export interface Screen {
  root: HTMLElement;
  /**
   * Draws the cab. `holdDone` keeps the end-of-tour card back while the 3D
   * window plays the blowout scene.
   */
  render(session: Session, paused: boolean, holdDone?: boolean): void;
  /**
   * The landscape cab's controls as the last render left them, for the 3D
   * doghouse (src/render/cabin.ts); null in portrait.
   */
  cabin(): CabinInput | null;
  /**
   * A keyboard or gamepad command (src/ui/controls.ts), carried out as a
   * finger on the controls would. 'look' is the stage's, not the screen's.
   */
  command(c: Command): void;
  /** Says on the pause card which tour a save code just loaded. */
  saveLoaded(session: Session): void;
  /** The save slots, once main has read them (hidden until then, and where nothing can be stored). */
  showSlots(records: SlotRecord[], active: SlotNo, now: number): void;
  /** A line under the slots, or null to clear it. */
  slotNote(text: string | null): void;
  /** Another tab saved this tour since: the pause card says so and offers to load it. */
  setElsewhere(on: boolean): void;
  /** The Backups group: last backup, whether storage is kept, and the reminder. */
  showBackup(state: BackupState): void;
  /** Says a backup file was restored. */
  backupRestored(): void;
  /** The incident report card; `onClose` runs when the player taps its button. */
  showIncident(view: IncidentView, onClose: () => void): void;
  /** Takes the incident card down (a new tour, or a loaded one). */
  hideIncident(): void;
  /** Shows or hides the career screen; `change` is what the last career well did, if one was just paid. */
  showCareer(open: boolean, change: CareerChange | null): void;
}

const FADERS: { id: FaderId; label: StringKey; long: StringKey }[] = [
  { id: 'wob', label: 'fader.wob', long: 'fader.wobLong' },
  { id: 'rotary', label: 'fader.rotary', long: 'fader.rotaryLong' },
  { id: 'pumps', label: 'fader.pumps', long: 'fader.pumpsLong' },
  { id: 'mud', label: 'fader.mud', long: 'fader.mudLong' },
  { id: 'choke', label: 'fader.choke', long: 'fader.chokeLong' },
];

/** How long a hold-to-fire button must be held, ms. */
const HOLD_MS = 600; // plan v2: SHUT IN is held for 0.6 s

/** Keyboard steps across the brake handle's travel, as its arrow keys step it. */
const BRAKE_KEY_STEPS = 100;

/** How long the handset in the 3D doghouse stays lit after a call comes in, ms. */
const CALL_LIGHT_MS = 4000;

export function createScreen(getSession: () => Session, hooks: ScreenHooks): Screen {
  // --- Readouts -----------------------------------------------------------
  const readout = (label: StringKey): [HTMLElement, HTMLElement] => {
    const value = el('span', { class: 'readout__value' });
    return [el('div', { class: 'readout' }, [el('span', { class: 'readout__label' }, [t(label)]), value]), value];
  };
  const [depthBox, depthValue] = readout('readout.depth');
  const [rateBox, rateValue] = readout('readout.rate');
  const [budgetBox, budgetValue] = readout('readout.budget');
  const readouts = el('header', { class: 'readouts' }, [depthBox, rateBox, budgetBox]);

  // --- Cab window ------------------------------------------------------------
  const cab = createCabWindow(
    (view) => {
      getSession().settings.view = view;
      hooks.onSettings();
      if (view === 'kill') hooks.onGuideDone();
    },
    // The player's own kill sheet (Senior driller): read what they typed in
    // their units, and hand it to the toolpush (the sim) to check.
    (typed) => {
      const session = getSession();
      const sheet = session.tour.killSheet;
      if (sheetState(session) !== 'open' || !sheet) return null;
      const read = formatter(session.settings.units).read;
      const marks = checkKillSheet(session.tour, {
        kmw: read.density(typed.kmw),
        icp: read.pressure(typed.icp),
        fcp: read.pressure(typed.fcp),
        toBit: readNumber(typed.toBit),
      });
      if (marks && marks.kmw && marks.icp && marks.fcp && marks.toBit) session.sheetChecked = sheet.atSeconds;
      return marks;
    },
  );
  const pauseButton = el('button', { class: 'icon-button', type: 'button', 'aria-label': t('action.pause') }, [
    el('span', { class: 'icon icon--pause', 'aria-hidden': 'true' }),
  ]);
  pauseButton.addEventListener('click', () => hooks.onPause(true));
  const speedButton = el('button', { class: 'speed-button', type: 'button', 'aria-pressed': 'false' }, [
    t('action.fast'),
  ]);
  speedButton.addEventListener('click', () => {
    const s = getSession().settings;
    s.speed = s.speed === 'fast' ? 'normal' : 'fast';
    hooks.onSettings();
  });
  cab.corners.left.append(pauseButton);
  cab.corners.right.append(speedButton);

  // --- Lamps -------------------------------------------------------------------
  // Eight lamps in fixed places on page one; swipe for TEMP, COST and BOP.
  // The narrow last cell on page one lights to match the worst lamp over there.
  const lampEls = new Map<string, HTMLElement>();
  const makeLamp = (id: LampId): HTMLElement => {
    const lamp = el('span', { class: 'lamp', role: 'img', 'data-level': 'off' }, [t(`lamp.${id}`)]);
    lampEls.set(id, lamp);
    return lamp;
  };
  const moreLamp = el('span', { class: 'lamp lamp--more', role: 'img', 'data-level': 'off' }, ['›']);
  const lampRow = el('div', { class: 'lamps', role: 'group', 'aria-label': t('lamp.panel'), tabindex: 0 }, [
    el('div', { class: 'lamps__page' }, [...MAIN_LAMPS.map(makeLamp), moreLamp]),
    el('div', { class: 'lamps__page', role: 'group', 'aria-label': t('lamp.more') }, MORE_LAMPS.map(makeLamp)),
  ]);

  // --- Radio -------------------------------------------------------------------
  const radioSpeaker = el('span', { class: 'radio__speaker' });
  const radioText = el('span', { class: 'radio__text' });
  const radioButton = el(
    'button',
    { class: 'radio', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'radio-log', 'data-urgency': 'info' },
    [radioSpeaker, radioText],
  );
  const radioLog = el('ol', { class: 'radio-log', id: 'radio-log', hidden: true, 'aria-label': t('radio.log') });
  // A polite live region reads each new line aloud to screen readers.
  const radioLive = el('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  radioButton.addEventListener('click', () => {
    radioLog.hidden = !radioLog.hidden;
    setAttr(radioButton, 'aria-expanded', radioLog.hidden ? 'false' : 'true');
    lastLogId = -1; // redraw
  });
  const radioBox = el('section', { class: 'radio-box', 'aria-label': t('radio.label') }, [radioButton, radioLog, radioLive]);

  // --- Guide card (guided tour only) ------------------------------------------------
  // Takes the place of the lamps and the radio while the clock is stopped
  // (the phone has no room for both). The card is a button: tapping it
  // carries on, and so does using the control it points at.
  const guideText = el('span', { class: 'guide__text', 'aria-live': 'polite' });
  const guideBox = el('button', { class: 'guide', type: 'button', hidden: true }, [
    el('span', { class: 'guide__speaker' }, [t('speaker.toolpush')]),
    guideText,
    el('span', { class: 'visually-hidden' }, [` ${t('guide.carryOn')}`]),
  ]);
  guideBox.addEventListener('click', () => hooks.onGuideDone());
  let guideShown: string | null = null;

  // --- Gauges ------------------------------------------------------------------
  const ranges: Record<GaugeId, [number, number, number?]> = {
    pit: [-25, 25, 0],
    spp: [0, 5000],
    ecd: [8, 18],
    gas: [0, 500],
    mud: [8, 18],
    returns: [80, 120, 100],
    temp: [0, 300],
    rate: [0, 400],
    drag: [0, 50],
    hole: [0, 100],
    bit: [0, 100],
    h2s: [0, 100],
    inc: [0, 100],
    zone: [-60, 60, 0],
    tf: [0, 1],
    dd: [0, 100],
  };
  const gauges = new Map<GaugeId, Gauge>();
  // The last half hour of every gauge's reading, drawn faintly behind it.
  const trends = new TrendRecorder();
  let trendsDrawn = -1;
  for (const id of GAUGES) {
    const [min, max, origin] = ranges[id];
    gauges.set(
      id,
      createGauge({
        id,
        label: t(`gauge.${id}`),
        min,
        max,
        ...(origin !== undefined ? { origin } : {}),
        onSelect: (g) => {
          getSession().settings.gauge = g as GaugeId;
          // The toolface gauge is the Toolface switch: a tap flips it.
          if (g === 'tf') act(getSession().tour, 'toolface');
          hooks.onSettings();
        },
      }),
    );
  }
  const pages = GAUGE_PAGES.map((ids, i) =>
    el(
      'div',
      { class: 'gauges__page', role: 'group', 'aria-label': tDynamic(`gauge.page.${i + 1}`) },
      ids.map((id) => (gauges.get(id) as Gauge).root),
    ),
  );
  const pager = el('div', { class: 'gauges__pager' }, pages);
  const dots = pages.map((_, i) =>
    el('button', {
      class: 'dot',
      type: 'button',
      'aria-label': t('gauge.pages', { page: i + 1, pages: pages.length }),
      'aria-pressed': i === 0 ? 'true' : 'false',
    }),
  );
  dots.forEach((dot, i) =>
    dot.addEventListener('click', () => pager.scrollTo({ left: i * pager.clientWidth, behavior: 'smooth' })),
  );
  pager.addEventListener(
    'scroll',
    () => {
      const i = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
      dots.forEach((d, j) => setAttr(d, 'aria-pressed', i === j ? 'true' : 'false'));
    },
    { passive: true },
  );
  // Whether the section page is showing (null until the first update).
  let sectionShown: boolean | null = null;
  const helper = el('p', { class: 'helper' });
  const gaugesBox = el('section', { class: 'gauges' }, [pager, el('div', { class: 'dots' }, dots), helper]);
  // The computer cab's standing trend tracks, beside the window.
  const TRACKS = ['hook', 'spp', 'pit', 'gas'] as const;
  const trendPanel = createTrendPanel({
    title: t('trend.title'),
    now: t('trend.now'),
    span: t('trend.span'),
    tracks: TRACKS.map((id) => ({ id, label: id === 'hook' ? t('trend.hook') : t(`gauge.${id}`) })),
  });
  // Each track's narrowest scale: a twentieth of its gauge (hook load: of the rig's limit).
  const trackLeast: Record<string, number> = {};
  for (const id of GAUGES) trackLeast[id] = (ranges[id][1] - ranges[id][0]) / 20;
  let trendsOnPanel = -1;

  // --- Faders ------------------------------------------------------------------
  const session0 = getSession();
  const steps = faderSteps(session0);
  const faders = new Map<FaderId, Fader>();
  for (const spec of FADERS) {
    faders.set(
      spec.id,
      createFader({
        id: spec.id,
        label: t(spec.label),
        longLabel: t(spec.long),
        value: session0.faders[spec.id],
        steps: steps[spec.id],
        onChange: (v) => {
          getSession().faders[spec.id] = v;
        },
      }),
    );
  }
  const faderRow = el(
    'section',
    { class: 'faders' },
    FADERS.map((s) => (faders.get(s.id) as Fader).root),
  );

  // --- The driller's left hand (landscape cab) ---------------------------------
  // The weight indicator, and under it the brake handle, or the WOB fader
  // when the player picks it (or the rig's autodriller holds the weight).
  const weightDial = createWeightIndicator(t('weight.label'), t('weight.caption'));
  const brake = createBrake({
    label: t('brake.label'),
    longLabel: t('brake.long'),
    setLabel: t('brake.set'),
    offMark: t('brake.offMark'),
    setMark: t('brake.setMark'),
    onChange: (v) => {
      getSession().brake = v;
      hooks.onGuideDone();
    },
  });
  const leverSlot = el('div', { class: 'weight-box__lever' }, [brake.root]);
  const weightBox = el('section', { class: 'weight-box', 'aria-label': t('weight.label') }, [weightDial.root, leverSlot]);

  // --- Actions -----------------------------------------------------------------
  const actionButton = (id: string, onFire: () => void): HTMLButtonElement => {
    const fill = el('span', { class: 'action__fill', 'aria-hidden': 'true' });
    const label = el('span', { class: 'action__label' });
    const button = el('button', { class: 'action', type: 'button', 'data-action': id }, [fill, label]);
    let timer = 0;
    const start = (): void => {
      if (button.dataset.hold !== 'true') return;
      setData(button, 'holding', 'true');
      timer = window.setTimeout(() => {
        setData(button, 'holding', 'false');
        onFire();
      }, HOLD_MS);
    };
    const stop = (): void => {
      window.clearTimeout(timer);
      setData(button, 'holding', 'false');
    };
    button.addEventListener('pointerdown', start);
    button.addEventListener('pointerup', stop);
    button.addEventListener('pointerleave', stop);
    button.addEventListener('pointercancel', stop);
    button.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        e.preventDefault();
        start();
      }
    });
    button.addEventListener('keyup', (e) => {
      if (e.key === 'Enter' || e.key === ' ') stop();
    });
    button.addEventListener('click', () => {
      if (button.dataset.hold !== 'true') onFire();
    });
    button.addEventListener('contextmenu', (e) => e.preventDefault());
    return button;
  };
  const press = (action: Action): void => {
    const session = getSession();
    hooks.onGuideDone(); // using a control answers the guide card
    if (act(session.tour, action) && action === 'shutIn') {
      // Shutting in: the crew picks up, stops the rotary and the pumps as the
      // BOP closes. The faders follow, so pumping again is a choice.
      for (const id of ['wob', 'rotary', 'pumps', 'choke'] as const) {
        session.faders[id] = 0;
        faders.get(id)?.set(0);
      }
      session.brake = 0;
      brake.set(0);
    }
    hooks.onSettings(); // saves straight away after a button
  };
  const actions = {
    flowCheck: actionButton('flowCheck', () => press('flowCheck')),
    shutIn: actionButton('shutIn', () => press(getSession().tour.mode === 'shutIn' ? 'openUp' : 'shutIn')),
    casing: actionButton('casing', () => press(casingAction(getSession().tour))),
    bitTrip: actionButton('bitTrip', () => press(tripAction(getSession().tour))),
  };
  const actionBar = el('nav', { class: 'actions' }, Object.values(actions));

  // Key hints for a mouse and keyboard: small key caps on the controls, shown
  // by the CSS only in the computer cab with a mouse (src/ui/controls.ts).
  const addKeys = (into: Element | null, target: HintTarget): void => {
    const caps = hintKeys(target).map((code) => el('kbd', { class: 'key' }, [keyCap(code, t('keys.space'))]));
    into?.append(el('span', { class: 'keys', 'aria-hidden': 'true' }, caps));
  };
  for (const [id, fader] of faders) addKeys(fader.root.querySelector('.fader__label'), id);
  addKeys(brake.root.querySelector('.brake__label'), 'brake');
  addKeys(brake.root.querySelector('.brake__set'), 'setBrake');
  for (const [id, button] of Object.entries(actions)) addKeys(button, id as HintTarget);

  // --- Pause and end-of-well overlays --------------------------------------------
  const unitsOilfield = el('button', { class: 'choice', type: 'button' }, [t('pause.unitsOilfield')]);
  const unitsMetric = el('button', { class: 'choice', type: 'button' }, [t('pause.unitsMetric')]);
  unitsOilfield.addEventListener('click', () => {
    getSession().settings.units = 'oilfield';
    hooks.onSettings();
  });
  unitsMetric.addEventListener('click', () => {
    getSession().settings.units = 'metric';
    hooks.onSettings();
  });
  // Play counts: the anonymous notes in src/game/analytics.ts. On unless switched off here.
  const countsOnButton = el('button', { class: 'choice', type: 'button' }, [t('pause.countsOn')]);
  const countsOffButton = el('button', { class: 'choice', type: 'button' }, [t('pause.countsOff')]);
  countsOnButton.addEventListener('click', () => setCountsOn(true));
  countsOffButton.addEventListener('click', () => setCountsOn(false));
  // Weight in the landscape cab: the brake handle or the WOB fader (Kelbo, 18 Dec 2026).
  const weightChoices = (['brake', 'fader'] as const).map((id) => {
    const button = el('button', { class: 'choice', type: 'button', 'data-weight': id }, [tDynamic(`pause.weight.${id}`)]);
    button.addEventListener('click', () => {
      getSession().settings.weight = id;
      hooks.onSettings();
    });
    return button;
  });
  const sound = createSoundControls(getSession, hooks.onSettings, hooks.onSoundPreview);
  const graphics = createGraphicsControls(getSession, hooks.onSettings);
  const assists = createAssistControls(getSession, hooks.onSettings);
  const resume = el('button', { class: 'big-button', type: 'button' }, [t('pause.resume')]);
  resume.addEventListener('click', () => hooks.onPause(false));
  // The career screen: Sundog's numbers and the job board (src/ui/career.ts).
  const careerButton = el('button', { class: 'choice', type: 'button' }, [t('career.button')]);
  careerButton.addEventListener('click', () => hooks.onCareer(true));
  // Next well: where "Hold to start again" (and Drill another) starts.
  const wellChoices = WELL_CHOICES.map((id) => {
    const button = el('button', { class: 'choice', type: 'button', 'data-well': id }, [tDynamic(`pause.next.${id}`)]);
    button.addEventListener('click', () => {
      getSession().settings.well = id;
      hooks.onSettings();
    });
    return button;
  });
  const restart = actionButton('restart', () => hooks.onRestart());
  restart.dataset.hold = 'true';
  setText(restart.querySelector('.action__label') as HTMLElement, t('pause.restartConfirm'));
  const saveCode = createSaveControls(
    getSession,
    { onLoad: hooks.onLoadSave, onBackup: hooks.onBackup, onRestore: hooks.onRestore },
    actionButton,
  );
  const slots = createSlotControls(hooks.onSlot);
  // Shown instead of Resume when another tab has saved this tour since.
  const reload = el('button', { class: 'big-button', type: 'button' }, [t('slots.reload')]);
  reload.addEventListener('click', () => hooks.onReloadSave());
  const elsewhere = el('div', { class: 'overlay__warn', role: 'alert', hidden: true }, [
    el('p', { class: 'overlay__note' }, [t('slots.elsewhere')]),
    reload,
  ]);
  // The keyboard and gamepad map (src/ui/controls.ts), folded away; phones hide it.
  const keyList = (head: StringKey, keys: readonly StringKey[]): HTMLElement[] => [
    el('p', { class: 'keys-help__head' }, [t(head)]),
    el('ul', { class: 'keys-help__list' }, keys.map((k) => el('li', {}, [t(k)]))),
  ];
  const keysHelp = el('details', { class: 'keys-help' }, [
    el('summary', {}, [t('keys.title')]),
    ...keyList('keys.keyboard', ['keys.k.brake', 'keys.k.setBrake', 'keys.k.faders', 'keys.k.buttons', 'keys.k.views']),
    ...keyList('keys.gamepad', ['keys.g.brake', 'keys.g.faders', 'keys.g.buttons', 'keys.g.look']),
  ]);
  const pauseWell = el('p', { class: 'overlay__note' });
  const pauseClock = el('p', { class: 'overlay__clock' });
  const pauseOverlay = el(
    'div',
    { class: 'overlay overlay--cover', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pause-title', hidden: true },
    [
      // On a wide screen the card splits in two (style.css, "Wide menus"): the
      // tour on the left, the settings on the right. A phone sees one column.
      el('div', { class: 'overlay__card overlay__card--wide split' }, [
        el('div', { class: 'split__col' }, [
          el('h2', { id: 'pause-title', class: 'overlay__title' }, [t('pause.title')]),
          pauseWell,
          pauseClock,
          el('p', { class: 'overlay__note' }, [t('pause.note')]),
          saveCode.reminder,
          elsewhere,
          resume,
          careerButton,
        ]),
        el('div', { class: 'split__col split__col--right split__col--tall' }, [
          el('div', { class: 'choices', role: 'group', 'aria-label': t('pause.units') }, [
            el('span', { class: 'choices__label' }, [t('pause.units')]),
            unitsOilfield,
            unitsMetric,
        ]),
        assists.root,
        el('div', { class: 'choices', role: 'group', 'aria-label': t('pause.weight') }, [
          el('span', { class: 'choices__label' }, [t('pause.weight')]),
          ...weightChoices,
        ]),
        el('p', { class: 'overlay__fine' }, [t('pause.weightNote')]),
        keysHelp,
        sound.root,
        graphics.root,
        el('div', { class: 'choices', role: 'group', 'aria-label': t('pause.counts') }, [
          el('span', { class: 'choices__label' }, [t('pause.counts')]),
          countsOnButton,
          countsOffButton,
        ]),
        el('p', { class: 'overlay__fine' }, [t('pause.countsNote')]),
        ]),
        el('div', { class: 'split__col' }, [
          el('div', { class: 'choices', role: 'group', 'aria-label': t('pause.next') }, [
            el('span', { class: 'choices__label' }, [t('pause.next')]),
            ...wellChoices,
        ]),
        restart,
        slots.root,
        saveCode.root,
        saveCode.backupRoot,
        ...(hooks.pauseExtras?.(actionButton) ?? []),
        el('p', { class: 'overlay__fine' }, [t('game.made'), mapleLeaf()]),
        el('p', { class: 'overlay__fine' }, [
          `${t('game.title')} ${t('game.version', { version: __APP_VERSION__ })} · `,
          t('game.copyright', { year: 2026 }),
        ]),
        ]),
      ]),
    ],
  );
  // The end-of-well report covers the cab once the well is handed over or lost.
  const report = createReport({ onAgain: () => hooks.onRestart() });

  // The plan screen covers the cab before spud; the pause card opens over it from Menu.
  const plan = createPlanScreen({ onSpud: hooks.onSpud, onMenu: () => hooks.onPause(true) });

  // The kill sheet opens over the top of the panel, under the cab window.
  const panel = el('div', { class: 'panel' }, [cab.sheet, lampRow, guideBox, radioBox, gaugesBox, faderRow, actionBar]);

  /** The control a toolpush tip rings (src/game/tips.ts). */
  const tipTargets: Record<TipTarget, HTMLElement> = {
    pumps: (faders.get('pumps') as Fader).root,
    wob: (faders.get('wob') as Fader).root,
    bitTrip: actions.bitTrip,
  };
  let tipShown: string | null = null;

  /** The element the guide card points at. */
  const guideTargets: Record<GuideTarget, HTMLElement> = {
    pit: (gauges.get('pit') as Gauge).root,
    flowCheck: actions.flowCheck,
    shutIn: actions.shutIn,
    openUp: actions.shutIn,
    killTab: cab.tabs.kill,
    brake: brake.root,
  };
  const incident = createIncidentCard();
  const career = createCareerScreen({
    onStart: () => hooks.onCareerStart(),
    onTake: (offer) => hooks.onTakeOffer(offer),
    onClose: () => hooks.onCareer(false),
    onBuyKit: (id, secondHand) => hooks.onBuyKit(id, secondHand),
    onBuyRig: (rig) => hooks.onBuyRig(rig),
    onQuitPad: () => hooks.onQuitPad(),
    onHireCrew: (index) => hooks.onHireCrew(index),
  });
  const root = el('main', { class: 'screen' }, [
    el('h1', { class: 'visually-hidden' }, [t('game.title')]),
    readouts,
    cab.root,
    panel,
    plan.root,
    pauseOverlay,
    report.root,
    incident.root,
    career.root,
  ]);

  // --- Portrait panel or landscape cab -------------------------------------------
  // The same parts, moved into three columns for the cab (CSS lays them out).
  const cabLeft = el('div', { class: 'cab-col cab-col--left' });
  const cabCentre = el('div', { class: 'cab-col cab-col--centre' });
  const cabRight = el('div', { class: 'cab-col cab-col--right' });
  const wobFader = (faders.get('wob') as Fader).root;
  // In the computer cab the window and the trend tracks share a row.
  const frontRow = el('div', { class: 'front-row' });
  let layout: Layout | null = null;
  let desk: boolean | null = null;
  let leverIs: 'brake' | 'fader' | null = null;
  function arrange(next: Layout, nextDesk: boolean): void {
    const wide = next === 'cab' && nextDesk;
    if (wide !== desk) {
      desk = wide;
      setData(root, 'desk', wide ? 'true' : 'false');
      if (wide) {
        frontRow.replaceChildren(cab.root, trendPanel.root);
        if (layout === 'cab') cabCentre.insertBefore(frontRow, guideBox);
      } else {
        frontRow.remove();
        trendPanel.root.remove();
        if (layout === 'cab') cabCentre.insertBefore(cab.root, guideBox);
      }
    }
    if (next === layout) return;
    layout = next;
    leverIs = null;
    setData(root, 'layout', next);
    if (next === 'cab') {
      cabLeft.replaceChildren(weightBox);
      cabCentre.replaceChildren(readouts, desk ? frontRow : cab.root, guideBox, radioBox, gaugesBox, cab.sheet);
      if (desk) frontRow.replaceChildren(cab.root, trendPanel.root);
      cabRight.replaceChildren(lampRow, faderRow, actionBar);
      panel.remove();
      root.insertBefore(cabLeft, plan.root);
      root.insertBefore(cabCentre, plan.root);
      root.insertBefore(cabRight, plan.root);
    } else {
      faderRow.prepend(wobFader);
      pointWeightTipAt(wobFader);
      panel.replaceChildren(cab.sheet, lampRow, guideBox, radioBox, gaugesBox, faderRow, actionBar);
      cabLeft.remove();
      cabCentre.remove();
      cabRight.remove();
      root.insertBefore(readouts, plan.root);
      root.insertBefore(cab.root, plan.root);
      root.insertBefore(panel, plan.root);
    }
  }
  /** Under the left hand: the brake handle, or the WOB fader. */
  function placeLever(want: 'brake' | 'fader'): void {
    if (want === leverIs) return;
    leverIs = want;
    leverSlot.replaceChildren(want === 'brake' ? brake.root : wobFader);
    if (want === 'brake') faderRow.querySelector('[data-fader="wob"]')?.remove();
    pointWeightTipAt(want === 'brake' ? brake.root : wobFader);
  }
  /** A weight tip rings whichever control holds the weight; a tip that's up moves with it. */
  function pointWeightTipAt(target: HTMLElement): void {
    if (tipTargets.wob === target) return;
    delete tipTargets.wob.dataset.tip;
    tipTargets.wob = target;
    tipShown = null;
  }
  arrange(currentLayout(), isDesk());

  let lastRadioId = -1;
  let lastLogId = -1;
  // The handset in the 3D doghouse lights while a call is fresh (real seconds).
  let radioAtMs = -Infinity;
  let cabinNow: CabinInput | null = null;
  let wasPaused = false;
  let doneShown = false;

  return {
    root,
    saveLoaded: (session) => saveCode.loaded(session),
    showSlots: (records, active, now) => slots.show(records, active, getSession().settings.units, now),
    slotNote: (text) => slots.note(text),
    showBackup: (state) => saveCode.showBackup(state),
    backupRestored: () => saveCode.restored(),
    showIncident(view, onClose) {
      incident.show(view, () => {
        incident.hide();
        onClose();
      });
    },
    hideIncident: () => incident.hide(),
    showCareer: (open, change) => career.show(getSession(), open, change),
    setElsewhere(on) {
      elsewhere.hidden = !on;
      resume.hidden = on;
    },
    cabin: () => cabinNow,
    command(c) {
      // main.ts only sends these while the cab is in play (no pause card,
      // plan screen or open card), except 'pause', which opens and closes the card.
      const session = getSession();
      switch (c.kind) {
        case 'nudge': {
          const steps = faderSteps(session);
          if (c.lever === 'brake' && leverIs === 'brake' && layout === 'cab') {
            if (brake.root.dataset.disabled === 'true') return;
            const by = c.by ?? (c.steps ?? 0) / BRAKE_KEY_STEPS;
            const next = Math.min(1, Math.max(0, (session.brake ?? 0) + by));
            brake.set(next);
            session.brake = next;
            hooks.onGuideDone();
            return;
          }
          const id = c.lever === 'brake' ? 'wob' : c.lever;
          const fader = faders.get(id);
          if (!fader || fader.root.dataset.disabled === 'true') return;
          const by = c.by ?? (c.steps ?? 0) / steps[id];
          const next = Math.min(1, Math.max(0, fader.value() + by));
          fader.set(next);
          session.faders[id] = next;
          return;
        }
        case 'setBrake':
          if (leverIs === 'brake' && layout === 'cab' && brake.root.dataset.disabled !== 'true') {
            brake.set(0);
            session.brake = 0;
          }
          return;
        case 'toolface':
          if (act(session.tour, 'toolface')) hooks.onSettings();
          return;
        case 'press': {
          const button = actions[c.action];
          if (!button.disabled) button.click();
          return;
        }
        case 'hold': {
          const button = actions[c.action];
          if (button.disabled && c.down) return;
          // A button that needs no hold right now fires as the key goes down.
          if (button.dataset.hold !== 'true') {
            if (c.down) button.click();
            return;
          }
          button.dispatchEvent(new Event(c.down ? 'pointerdown' : 'pointerup'));
          return;
        }
        case 'view':
          cab.tabs[c.view].click();
          return;
        case 'pause':
          hooks.onPause(pauseOverlay.hasAttribute('hidden'));
          return;
        case 'look':
          return;
      }
    },
    render(session, paused, holdDone = false) {
      const { tour, settings } = session;
      // The layout follows the phone's shape; the brake takes over in the cab.
      arrange(currentLayout(), isDesk());
      const wasBrake = brakeInCharge(session);
      session.cab = layout === 'cab';
      const brakeOn = brakeInCharge(session);
      if (brakeOn && (!wasBrake || session.brake === undefined)) {
        // The handle starts where it holds the bit as it is, so nothing jumps.
        handleToMatch(session);
        brake.set(session.brake ?? 0);
      } else if (!brakeOn && wasBrake) {
        // Back to the fader: it picks up the weight the brake had on.
        session.faders.wob = positionsFor(tour, { ...inputsFrom(session), wobKlb: tour.live.wobKlb }).wob;
        (faders.get('wob') as Fader).set(session.faders.wob);
        delete session.brake;
      }
      if (layout === 'cab') placeLever(brakeOn ? 'brake' : 'fader');
      const inputs = inputsFrom(session);
      const view = cabView(tour, settings.units, inputs, settings.gauge, sheetState(session));

      setText(depthValue, view.depth);
      setText(rateValue, view.rate);
      setText(budgetValue, view.budget);
      setData(budgetBox, 'low', view.budgetLow ? 'true' : 'false');

      cab.update(tour, settings.view, view);

      // The guide card, and the ring on the control it points at.
      const showing = session.guide?.showing ?? null;
      const guideKey = showing && `${showing}:${settings.units}`;
      if (guideKey !== guideShown) {
        guideShown = guideKey;
        guideBox.hidden = showing === null;
        radioBox.hidden = showing !== null;
        lampRow.hidden = showing !== null;
        for (const target of Object.values(guideTargets)) delete target.dataset.guide;
        if (showing) {
          const f = formatter(settings.units);
          setText(
            guideText,
            tDynamic(`guide.${showing}`, {
              joint: f.full(f.depth, RIGS[getWell(tour.wellId).rig].standFt),
              // The kill rate, as the pumps fader shows it (to the nearest 10 gpm).
              rate: f.full(f.flow, Math.round(slowRateGpm() / 10) * 10),
              wob: f.full(f.weight, guideTuning.brakeWobKlb),
            }),
          );
          const target = GUIDE_TARGET[showing];
          guideTargets[target].dataset.guide = 'on';
          // The pit gauge is on the first page of gauges.
          if (target === 'pit') pager.scrollTo({ left: 0, behavior: 'instant' });
        }
      }
      setAttr(speedButton, 'aria-pressed', settings.speed === 'fast' ? 'true' : 'false');
      setText(speedButton, settings.speed === 'fast' ? t('action.fastOn') : t('action.fast'));

      for (const id of LAMPS) {
        const lamp = lampEls.get(id) as HTMLElement;
        setData(lamp, 'level', view.lamps[id].level);
        setAttr(lamp, 'aria-label', view.lamps[id].spoken);
      }
      setData(moreLamp, 'level', view.moreLamps.level);
      setAttr(moreLamp, 'aria-label', view.moreLamps.spoken);

      // A toolpush tip, while one is on, has the radio strip; the crew's calls
      // still go to the radio log under it.
      const tip = tipView(session.tips, tour, settings.units);
      if ((tip?.key ?? null) !== tipShown) {
        tipShown = tip?.key ?? null;
        for (const target of Object.values(tipTargets)) delete target.dataset.tip;
        if (tip) {
          setText(radioSpeaker, `${t('speaker.toolpush')} \u00b7 ${t('tip.label')}`);
          setText(radioText, tip.text);
          setData(radioButton, 'urgency', 'info');
          setData(radioButton, 'speaker', 'toolpush');
          setData(radioButton, 'tipline', 'on');
          setText(radioLive, `${t('speaker.toolpush')}: ${tip.text}`);
          if (tip.target) tipTargets[tip.target].dataset.tip = 'on';
        } else {
          delete radioButton.dataset.tipline;
          lastRadioId = -1; // back to the newest crew call
        }
      }
      if (!tip && view.radio && view.radio.id !== lastRadioId) {
        lastRadioId = view.radio.id;
        radioAtMs = performance.now();
        setText(radioSpeaker, view.radio.speaker);
        setText(radioText, view.radio.text);
        setData(radioButton, 'urgency', view.radio.urgency);
        setData(radioButton, 'speaker', view.radio.speakerId);
        setText(radioLive, `${view.radio.speaker}: ${view.radio.text}`);
      } else if (!tip && !view.radio) {
        setText(radioText, t('radio.quiet'));
      }
      if (!radioLog.hidden && view.radio && view.radio.id !== lastLogId) {
        lastLogId = view.radio.id;
        radioLog.replaceChildren(
          ...view.radioLog.map((r) =>
            el('li', { class: 'radio-log__item', 'data-urgency': r.urgency }, [
              el('span', { class: 'radio__speaker', 'data-speaker': r.speakerId }, [r.speaker]),
              ` ${r.text}`,
            ]),
          ),
        );
      }

      const readings: Record<string, number> = {};
      for (const id of GAUGES) {
        const g = view.gauges[id];
        const gauge = gauges.get(id) as Gauge;
        gauge.show(g.value, g.text, g.unit, g.level, g.spoken);
        gauge.setSelected(settings.gauge === id);
        readings[id] = g.value;
      }
      readings.hook = view.weight.hookKlb;
      trends.record(tour.seconds, readings);
      if (trends.version !== trendsDrawn) {
        trendsDrawn = trends.version;
        for (const id of GAUGES) (gauges.get(id) as Gauge).trend(trends.get(id));
      }
      if (desk) {
        for (const id of TRACKS) {
          if (id === 'hook') trendPanel.show(id, view.weight.hookValue, view.weight.unit, view.weight.level);
          else trendPanel.show(id, view.gauges[id].text, view.gauges[id].unit, view.gauges[id].level);
        }
        if (trends.version !== trendsOnPanel) {
          trendsOnPanel = trends.version;
          trendPanel.draw(trends, { ...trackLeast, hook: view.weight.maxKlb / 20 });
        }
      }
      (gauges.get('ecd') as Gauge).band(view.ecdBand.pore, view.ecdBand.frac);
      // During a kill the SPP gauge marks where drillpipe pressure should be.
      (gauges.get('spp') as Gauge).band(view.sppBand.from, view.sppBand.to);
      (gauges.get('zone') as Gauge).band(view.zoneBand.from, view.zoneBand.to);
      // The section gauge page only on a directional well.
      if (view.directional !== sectionShown) {
        sectionShown = view.directional;
        (pages[SECTION_PAGE] as HTMLElement).hidden = !sectionShown;
        (dots[SECTION_PAGE] as HTMLElement).hidden = !sectionShown;
        const shown = sectionShown ? pages.length : pages.length - 1;
        dots.forEach((d, i) => setAttr(d, 'aria-label', t('gauge.pages', { page: i + 1, pages: shown })));
      }
      setText(helper, view.helper);

      for (const spec of FADERS) {
        const fader = faders.get(spec.id) as Fader;
        const fv = view.faders[spec.id];
        fader.setDisabled(fv.disabled, fv.readout);
        if (!fv.disabled) fader.show(fv.readout, fv.spoken);
      }

      if (layout === 'cab') {
        weightDial.show(view.weight);
        brake.setDisabled(view.brake.disabled, view.brake.readout);
        if (!view.brake.disabled) brake.show(view.brake.readout, view.brake.spoken);
      }
      cabinNow =
        layout === 'cab'
          ? {
              brake: brakeOn ? (session.brake ?? 0) : session.faders.wob,
              rotary: session.faders.rotary,
              lamps: LAMPS.map((id) => view.lamps[id].level),
              talking: performance.now() - radioAtMs < CALL_LIGHT_MS,
            }
          : null;

      for (const [id, button] of Object.entries(actions)) {
        const a = view.actions[id as keyof typeof actions];
        setText(button.querySelector('.action__label') as HTMLElement, a.label);
        button.disabled = !a.enabled;
        setData(button, 'hold', a.hold ? 'true' : 'false');
        setAttr(button, 'aria-description', a.hold ? t('action.hold') : null);
        if (id === 'shutIn') setData(button, 'kind', 'danger');
      }

      // Pause covers the gauges, so a kick can't be frozen and studied.
      pauseOverlay.hidden = !paused;
      if (paused) {
        const well = getWell(tour.wellId);
        setText(pauseWell, t('pause.well', { well: wellName(well), region: tDynamic(`region.${well.region}`) }));
        setText(pauseClock, t('pause.clock', { clock: view.clock, mode: view.mode }));
      }
      setData(root, 'paused', paused ? 'true' : 'false');
      const planning = !!session.planning;
      plan.show(session, planning && !paused);
      for (const part of [panel, cabLeft, cabCentre, cabRight]) setAttr(part, 'inert', paused || planning ? '' : null);
      if (paused && !wasPaused) resume.focus();
      wasPaused = paused;
      for (const b of wellChoices) setAttr(b, 'aria-pressed', b.dataset.well === settings.well ? 'true' : 'false');
      for (const b of weightChoices) setAttr(b, 'aria-pressed', (b.dataset.weight as WeightControl) === settings.weight ? 'true' : 'false');
      setAttr(unitsOilfield, 'aria-pressed', settings.units === 'oilfield' ? 'true' : 'false');
      setAttr(unitsMetric, 'aria-pressed', settings.units === 'metric' ? 'true' : 'false');
      if (paused) {
        const counting = countsWanted();
        setAttr(countsOnButton, 'aria-pressed', counting ? 'true' : 'false');
        setAttr(countsOffButton, 'aria-pressed', counting ? 'false' : 'true');
        sound.sync(session);
        graphics.sync(session);
        assists.sync(session);
        // No starting again part-way through a career well (no rewinding, Kelbo, 17 Dec 2026).
        const tour = session.tour;
        restart.hidden =
          session.career !== null &&
          !session.scene &&
          !WELL_CHOICES.includes(tour.wellId as WellChoice) &&
          tour.mode !== 'done' &&
          tour.mode !== 'lost';
      }

      // Once the card is up it stays up, even if the 3D window starts the scene late.
      const done = holdDone && !doneShown ? null : view.done;
      report.root.hidden = !done;
      if (done && !doneShown) report.show(done);
      doneShown = !!done;
    },
  };
}
