// Flare Stack entry point: loads the fonts and the saved tour, builds the cab
// screen, and runs the clock.
//
// The game pauses whenever the phone hides it (another app, a locked screen,
// a hidden tab), and a tour picks up where it stopped (Kelbo, 17 Dec 2026).
//
// Sound (src/audio/) listens to the tour each frame: alarms, the radio and
// the machinery hum, all synthesized, starting at the first tap.
//
// On the guided first tour, the toolpush stops the clock at a few moments
// (src/game/guide.ts) until the player carries on or uses the control.
//
// The 3D cab window (src/render/) loads after the first frame, so the panel
// shows at once; until it draws, and whenever it can't, the flat drawing shows.
//
// Anonymous play counts (src/game/analytics.ts) note when the game is ready,
// when a tour starts and when one is handed over: numbers only, never a save.
//
// A new tour on any well but the guided one opens on the plan screen
// (src/ui/plan.ts): the clock waits until the player taps Spud.
//
// Offline (src/pwa/): a service worker keeps the game for play with no
// signal; a new version waits for the player's Reload on a small bar.
//
// Saves (docs/SAVES.md): the tour being played is written to localStorage
// every few seconds and when the page hides; its save slot in IndexedDB is
// written at each connection, lamp change, pause and hide. If another tab
// saves this tour, this tab stops saving and offers to load the newer one.

import '@fontsource-variable/sofia-sans-condensed/wght.css';
import dsegUrl from 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Bold.woff2?url';
import { advance, steadyFastDrops } from './sim/clock';
import { setAssists } from './sim/assists';
import { incidentView } from './ui/incident';
import type { CareerChange, Offer, ShopRefusal, UpgradeId } from './game/career';
import type { RigId } from './sim/data';
import { buildReport } from './game/report';
import { settle } from './game/economy';
import {
  ACTIVE_SLOT_KEY,
  activeSlot,
  buyKitFor,
  buyRigFor,
  quitPadFor,
  hireCrewFor,
  holdSaves,
  inputsFrom,
  loadSettings,
  loadWorkingSave,
  newTour,
  payCareerWell,
  saveSession,
  sessionFromSave,
  setActiveSlot,
  spud,
  startCareer,
  takeOffer,
  toSave,
  WELL_CHOICES,
  type WellChoice,
  TOUR_KEY,
  type Session,
  brakeInCharge,
} from './game/session';
import { openSlotStore, switchSlot, type SlotNo, type SlotRecord, type SlotStore } from './game/save/slots';
import { moveSavesIn } from './game/save/moved';
import { encodeSaveCode } from './game/save/code';
import {
  backupFileName,
  backupReminderDue,
  backupText,
  hasProgress,
  keepStorage,
  lastBackupAt,
  saveBackupFile,
  storageKept,
  type FileResult,
} from './game/save/safety';
import { lamps } from './sim/alarms';
import type { TourState } from './sim/tour';
import { t } from './data/strings';
import type { SaveData } from './game/save/migrations';
import { sceneFromUrl, sceneSession } from './game/scenes';
import { startCounts, track } from './game/analytics';
import { registerServiceWorker } from './pwa/register';
import { CLOUD_LIVE, Cloud, cloudCopy } from './game/save/cloud';
import { createCloudControls, type CloudControls } from './ui/cloud';
import { createStudioControls } from './ui/studio';
import { keepStamp } from './game/passport';
import { startSupporter } from './game/supporter';
import { dueGuide, showGuide } from './game/guide';
import { loadTipMemory, saveTipMemory, updateTips } from './game/tips';
import { createScreen } from './ui/screen';
import { createSound, type Bus } from './audio/synth';
import { wellIsQuiet, type MusicScene, type Stinger } from './audio/music';
import type { MusicInput } from './audio/musicplayer';
import { stoppedWork } from './sim/crew';
import { wellById } from './sim/data';
import type { Stage } from './render/stage';
import { keyCommand, padCommands, type Command, type PadReading } from './ui/controls';
import controlsTuning from './data/tuning/controls.json';
import type { PlanChoices } from './sim/plan';

/** Seven-segment digits for the gauges, as Kick had. */
function loadGaugeFont(): void {
  if (!('fonts' in document)) return;
  const face = new FontFace('DSEG7', `url(${dsegUrl}) format('woff2')`, { weight: '700', display: 'swap' });
  face.load().then((f) => document.fonts.add(f), () => undefined);
}

/** Longest real time one frame may cover, s (a slow frame doesn't skip a kick). */
const MAX_FRAME_S = 0.25;
/** Autosave every this many real seconds while playing. */
const AUTOSAVE_S = 5;

/** Changes at each connection and each lamp change: the moments a save slot is written. */
function momentKey(tour: TourState): string {
  return `${tour.mode}|${Object.values(lamps(tour)).join(',')}`;
}

/** A copy of the tour as it is now (a slot write may finish a moment later, after the tour has moved on). */
function snapshot(session: Session): SaveData {
  return structuredClone(toSave(session));
}

/** False on a test scene: nothing is counted. */
let counting = true;

/** A play-count note (src/game/analytics.ts), unless this is a test scene. */
function count(name: string, props: Record<string, unknown>): void {
  if (counting) track(name, props);
}

/** The play-count note for a tour handed over: plain numbers about how it went. */
function noteFinished(session: Session): void {
  const { tour } = session;
  count('tour_finished', {
    hours: Math.round((tour.seconds / 3600) * 10) / 10,
    shut_ins: tour.stats.shutIns,
    max_gain_bbl: Math.round(tour.stats.maxGainBbl * 10) / 10,
    speed: session.settings.speed,
    units: session.settings.units,
  });
}

async function boot(): Promise<void> {
  loadGaugeFont();
  // ?scene=kill and friends (src/game/scenes.ts): a set moment for testing,
  // never saved and never counted.
  const scene = sceneFromUrl(location.search);
  counting = scene === null;
  if (counting) startCounts();
  // Saves from when the game was called Doghouse come over first, once
  // (src/game/save/moved.ts): the first visit may wait a few seconds for the
  // old address to hand them over.
  if (!scene) await moveSavesIn();
  // The save slots open in the background; a scene never touches them.
  const storeReady: Promise<SlotStore | null> = scene ? Promise.resolve(null) : openSlotStore();
  let store: SlotStore | null = null;
  let slot: SlotNo = activeSlot();
  let session: Session;
  if (scene) session = sceneSession(scene, loadSettings());
  else {
    // The working copy in localStorage is the newest. Only without one (a
    // first visit, or a browser that kept IndexedDB but not localStorage)
    // does the boot wait for the slot.
    const working = loadWorkingSave();
    const record = working ? null : await (await storeReady)?.get(slot);
    const save = working ?? record?.save ?? null;
    session = save ? sessionFromSave(save, loadSettings()) : newTour(loadSettings());
  }
  // A resumed tour starts paused, so the player isn't dropped into it mid-kick.
  let paused = !scene && session.tour.seconds > 0;
  const resumed = paused;
  // A tour already handed over when the page loads was noted then, not now.
  let finishNoted = session.tour.mode === 'done';
  // game_started goes once a visit: the first time a tour actually runs.
  let started = false;
  function noteStarted(how: string): void {
    if (started) return;
    started = true;
    count('game_started', { how, first: !resumed });
  }

  // Set when another tab has saved this tour since this one last did.
  let elsewhere = false;
  let lastMoment = momentKey(session.tour);

  /** Writes the tour into its save slot (in the background). */
  function storeSlot(): void {
    if (!store || session.scene || elsewhere) return;
    void store.put({ slot, savedAt: Date.now(), save: snapshot(session) });
    // Cloud backup (if switched on) sends every slot once the tour is paused.
    cloud.soon();
    // Once there's a tour worth keeping, ask the browser to keep our storage (once a visit).
    if (hasProgress(session.tour.seconds)) void keepStorage();
  }
  // The other slots' tours as last read, so a backup file can be made the
  // moment it's tapped (the share sheet needs the tap, and a database read
  // in between can lose it).
  let otherSlots: SlotRecord[] = [];
  /** Every slot's tour: the others as stored, the one being played as it is now. */
  function allSlots(): SlotRecord[] {
    return [...otherSlots, { slot, savedAt: Date.now(), save: toSave(session) }].sort((a, b) => a.slot - b.slot);
  }
  /** Reads the slots and shows them, and the Backups group, on the pause card. */
  async function refreshSlots(): Promise<void> {
    if (session.scene) return;
    otherSlots = store ? (await store.list()).filter((r) => r.slot !== slot) : [];
    const now = Date.now();
    if (store && store.kind !== 'none') screen.showSlots(allSlots(), slot, now);
    const last = lastBackupAt();
    const progress = allSlots().some((r) => hasProgress(r.save.tour.seconds));
    screen.showBackup({ last, kept: await storageKept(), due: backupReminderDue(progress, last, now), now });
  }
  /** Replaces the tour being played (a slot, a code or a backup), paused. */
  function replaceTour(next: Session): void {
    session = next;
    sound.reset();
    paused = true;
    finishNoted = session.tour.mode === 'done';
    lastMoment = momentKey(session.tour);
    saveSession(session);
    storeSlot();
    mount();
  }
  function pause(): void {
    paused = true;
    // The Longlight Passport's stamp (src/game/passport.ts), from the career.
    if (!session.scene) keepStamp(session.career);
    saveSession(session);
    storeSlot();
    void refreshSlots();
  }

  // Cloud backup (src/game/save/cloud.ts): off until switched on. The copy is
  // every slot, only from the tab that holds the tour, and only once there's
  // a tour worth keeping; it waits while the clock runs.
  let cloudControls: CloudControls | null = null;
  const cloud = new Cloud({
    copy: async () => {
      if (session.scene || elsewhere) return null;
      const all = allSlots();
      if (!all.some((r) => hasProgress(r.save.tour.seconds))) return null;
      return cloudCopy(all.map((r) => ({ slot: r.slot, code: encodeSaveCode(r.save) })));
    },
    busy: () => !paused,
    changed: () => cloudControls?.sync(),
  });

  const sound = createSound();
  const app = document.getElementById('app') as HTMLElement;
  const hooks = {
    onPause(p: boolean): void {
      if (p) return pause();
      paused = false;
      if (!session.planning) noteStarted('continue');
      saveSession(session);
    },
    onRestart(): void {
      // A finished career well goes back to the job board, not to free play.
      if (careerWell() && (session.tour.mode === 'done' || session.tour.mode === 'lost')) {
        payCareer();
        openCareer(true);
        return;
      }
      // Free play keeps the career (it waits on the career screen).
      const career = session.career;
      session = { ...newTour(session.settings), career, ...(session.scene ? { scene: session.scene } : {}) };
      sound.reset();
      paused = false;
      finishNoted = false;
      if (!session.planning) noteStarted('again');
      saveSession(session);
      storeSlot();
      // Rebuild the screen so the faders take the new well's starting positions.
      mount();
    },
    onSettings(): void {
      // An assist turned on or off reaches the tour at once (and marks it Assisted).
      setAssists(session.tour, session.settings.assists);
      saveSession(session);
    },
    onSoundPreview(bus: Bus): void {
      sound.preview(bus, session.settings.sound);
    },
    onGuideDone(): void {
      if (!session.guide?.showing) return;
      session.guide.showing = null;
      saveSession(session);
    },
    onLoadSave(save: SaveData): void {
      // A loaded code replaces the tour, like starting a new one, but stays
      // paused so the player can look before carrying on. A test scene stays
      // a scene, so it still never writes the player's save.
      replaceTour({ ...sessionFromSave(save, session.settings), ...(session.scene ? { scene: session.scene } : {}) });
      screen.saveLoaded(session);
    },
    onBackup(): Promise<FileResult> {
      const now = new Date();
      const codes = allSlots().map((r) => ({ slot: r.slot, code: encodeSaveCode(r.save) }));
      return saveBackupFile(backupText(codes, now), backupFileName(now));
    },
    async onRestore(saves: { slot: SlotNo; save: SaveData }[]): Promise<void> {
      if (session.scene || elsewhere) return;
      // Every other slot in the file goes into storage; the slot being
      // played (if the file has it) becomes the tour on screen.
      const now = Date.now();
      for (const s of saves) if (s.slot !== slot && store) await store.put({ slot: s.slot, savedAt: now, save: s.save });
      const mine = saves.find((s) => s.slot === slot);
      if (mine) replaceTour(sessionFromSave(mine.save, session.settings));
      else await refreshSlots();
      screen.backupRestored();
    },
    async onSlot(target: SlotNo): Promise<void> {
      if (!store || session.scene || elsewhere) return;
      // This tour goes into its own slot first; if that fails, nothing moves.
      const result = await switchSlot(store, { slot, save: snapshot(session) }, target, Date.now());
      if (!result.ok) {
        screen.slotNote(t('slots.switchFailed'));
        return;
      }
      slot = target;
      setActiveSlot(target);
      // An empty slot starts a new tour on the Next well.
      replaceTour(result.save ? sessionFromSave(result.save, session.settings) : newTour(session.settings));
    },
    onReloadSave(): void {
      location.reload();
    },
    pauseExtras(holdButton: (id: string, onFire: () => void) => HTMLButtonElement): HTMLElement[] {
      if (session.scene) return [];
      const groups: HTMLElement[] = [];
      if (CLOUD_LIVE) {
        cloudControls = createCloudControls(cloud, () => session, (saves) => void hooks.onRestore(saves), holdButton);
        groups.push(cloudControls.root);
      }
      groups.push(createStudioControls(() => session).root);
      return groups;
    },
    onCareer(open: boolean): void {
      openCareer(open);
    },
    onCareerStart(): void {
      startCareer(session);
      saveSession(session);
      openCareer(true);
    },
    onTakeOffer(offer: Offer): void {
      // The offer's well on Sundog's rig, opening on the plan screen.
      takeOffer(session, offer);
      careerOpen = false;
      careerChange = null;
      sound.reset();
      paused = false;
      finishNoted = false;
      lastMoment = momentKey(session.tour);
      saveSession(session);
      storeSlot();
      mount();
    },
    onBuyKit(id: UpgradeId, secondHand: boolean): ShopRefusal | null {
      const refusal = buyKitFor(session, id, secondHand);
      if (!refusal) {
        saveSession(session);
        storeSlot();
        screen.showCareer(careerOpen, careerChange);
      }
      return refusal;
    },
    onBuyRig(rig: RigId): ShopRefusal | null {
      const refusal = buyRigFor(session, rig);
      if (!refusal) {
        saveSession(session);
        storeSlot();
        sound.event('newRig');
        screen.showCareer(careerOpen, careerChange);
      }
      return refusal;
    },
    onHireCrew(index: number): void {
      hireCrewFor(session, index);
      saveSession(session);
      storeSlot();
      screen.showCareer(careerOpen, careerChange);
    },
    onQuitPad(): void {
      quitPadFor(session);
      saveSession(session);
      storeSlot();
      screen.showCareer(careerOpen, careerChange);
    },
    onSpud(choices: PlanChoices): void {
      spud(session, choices);
      sound.reset();
      paused = false;
      lastMoment = momentKey(session.tour);
      noteStarted('spud');
      // The company man introduces himself on a footage or turnkey well.
      if (careerWell() && session.tour.plan.contract !== 'daywork') sound.event('contractStart');
      saveSession(session);
      storeSlot();
      mount();
    },
  };

  // The career (milestone 6): the career screen, and paying each career well
  // into it once it is handed over or lost. A well off the job board is a
  // career well; the guided, lesson and practice wells are free play.
  let careerOpen = false;
  /** What the last career well did, for the career screen to say. */
  let careerChange: CareerChange | null = null;
  /** The well that earned a promotion, for the report's stinger. */
  let promotedOn: TourState | null = null;
  function careerWell(): boolean {
    return session.career !== null && !session.scene && !WELL_CHOICES.includes(session.tour.wellId as WellChoice);
  }
  function openCareer(open: boolean): void {
    careerOpen = open;
    screen.showCareer(open, careerChange);
    if (open && session.career) sound.event('jobBoard', session.career.log.length);
  }
  /** Pays a finished career well in (once), with the office's calls about it. */
  function payCareer(): void {
    const change = payCareerWell(session);
    if (!change) return;
    careerChange = change;
    if (change.promotedTo) promotedOn = session.tour;
    // The company man on how it went, then the office (each waits its turn).
    const verdict = buildReport(session.tour, settle(session.tour)).verdict;
    if (verdict === 'clean') sound.event('underPar');
    else if (verdict === 'writeUp') sound.event('writeUp');
    const last = change.career.log[change.career.log.length - 1];
    if (last && last.lostTime > 0) sound.event('lostTimeRecord');
    else if (change.promotedTo) sound.event('promotion');
    saveSession(session);
    storeSlot();
  }
  let screen = createScreen(() => session, hooks);
  // The incident card (milestone 6) stops the clock while it shows. Only
  // incidents that happen while playing get a card, not ones in a loaded save.
  let incidentOpen = false;
  let incidentsSeen = session.tour.crew.incidents.length;
  // ?scene=incident: the card for the scene's incident, for the layout check.
  const sceneIncident = session.scene === 'incident' ? session.tour.crew.incidents.at(-1) : undefined;
  const sceneCard = sceneIncident ? incidentView(sceneIncident) : null;
  if (sceneCard) {
    incidentOpen = true;
    screen.showIncident(sceneCard, () => {
      incidentOpen = false;
    });
  }
  let stage: Stage | null = null;
  const cabOf = (): HTMLElement => screen.root.querySelector('.cab') as HTMLElement;
  function mount(): void {
    screen = createScreen(() => session, hooks);
    screen.showCareer(careerOpen, careerChange);
    incidentOpen = false;
    incidentsSeen = session.tour.crew.incidents.length;
    screen.setElsewhere(elsewhere);
    app.replaceChildren(screen.root);
    stage?.attach(cabOf());
    void refreshSlots();
  }
  app.classList.remove('boot');
  app.replaceChildren(screen.root);
  count('game_ready', { load_s: Math.round(performance.now() / 100) / 10, resumed });
  // Offline play and the New version bar (src/pwa/), on the built game only.
  registerServiceWorker();
  // Longlight Supporter: a yes or no from the account service (src/game/supporter.ts).
  if (!scene) startSupporter();
  if (!paused && !session.planning) noteStarted('new');

  // Pause the moment the page is hidden, and save.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pause();
  });
  window.addEventListener('pagehide', () => saveSession(session));

  // Another tab or window saved the tour (the storage event only fires in
  // the other tabs): stop saving here, so this older copy never lands on top.
  window.addEventListener('storage', (e) => {
    if (session.scene || (e.key !== TOUR_KEY && e.key !== ACTIVE_SLOT_KEY)) return;
    elsewhere = true;
    holdSaves(true);
    paused = true;
    screen.setElsewhere(true);
  });

  // Once the slots open: a save from before slots becomes slot 1's tour.
  void storeReady.then((opened) => {
    store = opened;
    storeSlot();
    void refreshSlots();
  });

  // What the player has shown they know of the toolpush's tips (player-wide,
  // not the save). Private mode can block localStorage outright.
  const safeStorage = (): Storage | null => {
    try {
      return localStorage;
    } catch {
      return null;
    }
  };
  const tipMemory = loadTipMemory(safeStorage());

  // --- Keyboard and gamepad (milestone 9, src/ui/controls.ts) ------------------
  // Commands only reach the cab while it is in play; Pause (P, Esc, the
  // gamepad's Menu) opens and closes the pause card.
  function run(c: Command): void {
    const cardOpen = !!session.planning || incidentOpen || careerOpen;
    if (c.kind === 'pause') {
      if (!cardOpen) screen.command(c);
      return;
    }
    if (paused || cardOpen) return;
    if (c.kind === 'look') stage?.look(c.yawDeg, c.pitchDeg);
    else screen.command(c);
  }
  /** Keys typed into a box, or meant for the focused control or the kill sheet, stay theirs. */
  function keyIsTheirs(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return true;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], .kill-sheet')) return true;
    // Space presses a focused button or steps a focused slider, as browsers do.
    return e.code === 'Space' && !!target?.closest('button, [role="slider"]');
  }
  for (const type of ['keydown', 'keyup'] as const) {
    window.addEventListener(type, (e) => {
      if (keyIsTheirs(e)) return;
      const c = keyCommand(e.code, type === 'keydown', e.repeat);
      if (!c) return;
      e.preventDefault();
      run(c);
    });
  }
  // Gamepads are read each frame (the browser has no events for sticks).
  let padBefore: PadReading | null = null;
  function readPad(dt: number): void {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const pad = [...pads].find((p) => p && p.connected && p.mapping === 'standard') ?? null;
    if (!pad) {
      padBefore = null;
      return;
    }
    const now: PadReading = { axes: [...pad.axes], buttons: pad.buttons.map((b) => ({ pressed: b.pressed, value: b.value })) };
    for (const c of padCommands(now, padBefore, dt, controlsTuning)) run(c);
    padBefore = now;
  }

  // --- Region music (milestone 11, docs/MUSIC.md) -----------------------------
  // The rules live in src/audio/music.ts; this only says where the player is.
  /** The well whose report a stinger last looked at, and whether its report was up. */
  let musicTour: TourState | null = null;
  let reportWasUp = false;
  function musicInput(dt: number): MusicInput {
    const tour = session.tour;
    const ended = tour.mode === 'done' || tour.mode === 'lost';
    const reportUp = ended && !(stage?.holdingDone(tour) ?? false);
    // A stinger plays once as a well's report opens; a save that loads
    // already finished gets none.
    if (musicTour !== tour) {
      musicTour = tour;
      reportWasUp = reportUp;
    }
    let stinger: Stinger | null = null;
    if (reportUp && !reportWasUp) stinger = tour.mode === 'lost' ? 'lost' : promotedOn === tour ? 'promotion' : 'handedOver';
    reportWasUp = reportUp;
    // Off the rig floor: the career screen is the menu; the plan screen and
    // the report belong to the well's region. The rest is the cab, the
    // blowout scene included (no music there).
    const scene: MusicScene = careerOpen ? 'menu' : session.planning || reportUp ? 'region' : 'cab';
    const inCab = scene === 'cab';
    // In the cab the calm only counts while the clock runs.
    const clockStill = paused || !!session.guide?.showing || incidentOpen;
    const quiet = !inCab || wellIsQuiet({ lamps: lamps(tour), mode: tour.mode, stopWork: stoppedWork(tour), lost: tour.mode === 'lost', killing: tour.kill !== null });
    return { scene, regionId: wellById(tour.wellId)?.region ?? null, quiet, dt: inCab && clockStill ? 0 : dt, stinger };
  }

  let last = performance.now();
  let sinceSave = 0;
  function frame(now: number): void {
    const dt = Math.min(MAX_FRAME_S, Math.max(0, (now - last) / 1000));
    last = now;
    readPad(dt);
    // The guide card stops the clock while it shows.
    // The clock stands still on the plan screen too, until spud.
    if (!paused && !session.planning && !session.guide?.showing && !incidentOpen && !careerOpen) {
      advance(session.tour, inputsFrom(session), dt, session.settings.speed);
      // A career well handed over or lost is paid into the career at once.
      if (careerWell() && (session.tour.mode === 'done' || session.tour.mode === 'lost')) payCareer();
      // Someone hurt: the card says what happened and why, and the clock
      // waits until the player carries on. The worst new incident gets it.
      const incidents = session.tour.crew.incidents;
      if (incidents.length > incidentsSeen) {
        const fresh = incidents.slice(incidentsSeen);
        incidentsSeen = incidents.length;
        const worst = fresh.find((i) => i.kind === 'lostTime') ?? fresh.find((i) => i.kind === 'recordable');
        const view = worst && !session.scene ? incidentView(worst) : null;
        if (view) {
          incidentOpen = true;
          saveSession(session);
          screen.showIncident(view, () => {
            incidentOpen = false;
          });
        }
      }
      // Steady fast mode (an assist): a warning sign turns fast mode off,
      // and it stays off until the player turns it on again.
      if (steadyFastDrops(session.tour, session.settings.speed)) session.settings.speed = 'normal';
      const moment = session.guide && dueGuide(session.tour, session.guide, brakeInCharge(session));
      if (session.guide && moment) {
        showGuide(session.guide, moment);
        saveSession(session);
      }
      if (session.tips && updateTips(session.tips, session.tour, tipMemory) && !session.scene) {
        saveTipMemory(safeStorage(), tipMemory);
      }
      if (session.tour.mode === 'done' && !finishNoted) {
        finishNoted = true;
        noteFinished(session);
        // Each teaching well is done once: Next well moves on from the guided
        // tour through the three lesson wells to the practice well (the pause
        // card's Next well can pick any of them again).
        const at = WELL_CHOICES.indexOf(session.tour.wellId as WellChoice);
        if (session.settings.well === session.tour.wellId && at >= 0 && at < WELL_CHOICES.length - 1) {
          session.settings.well = WELL_CHOICES[at + 1] as WellChoice;
        }
        saveSession(session);
      }
      // Each connection and lamp change also writes the save slot.
      const key = momentKey(session.tour);
      if (key !== lastMoment) {
        lastMoment = key;
        storeSlot();
      }
      sinceSave += dt;
      if (sinceSave >= AUTOSAVE_S) {
        sinceSave = 0;
        saveSession(session);
      }
    }
    const still = paused || !!session.planning;
    sound.update(session.tour, session.settings.sound, still);
    sound.music(musicInput(dt));
    screen.render(session, paused, stage?.holdingDone(session.tour) ?? false);
    stage?.frame({ state: session.tour, view: session.settings.view, paused: still, graphics: session.settings.graphics, cabin: screen.cabin() }, now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // The 3D window after the first frame. Auto's step-downs are remembered.
  requestAnimationFrame(() => {
    void import('./render/stage').then(({ createStage }) => {
      stage = createStage(cabOf(), {
        onAutoTier(tier) {
          session.settings.graphics.autoTier = tier;
          saveSession(session);
        },
      });
    });
  });
}

void boot();
