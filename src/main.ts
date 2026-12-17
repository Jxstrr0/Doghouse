// Doghouse entry point: loads the fonts and the saved tour, builds the cab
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

import '@fontsource-variable/sofia-sans-condensed/wght.css';
import dsegUrl from 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Bold.woff2?url';
import { advance } from './sim/clock';
import { inputsFrom, loadSession, loadSettings, newTour, saveSession, sessionFromSave, type Session } from './game/session';
import type { SaveData } from './game/save/migrations';
import { sceneFromUrl, sceneSession } from './game/scenes';
import { startCounts, track } from './game/analytics';
import { dueGuide, showGuide } from './game/guide';
import { createScreen } from './ui/screen';
import { createSound, type Bus } from './audio/synth';
import type { Stage } from './render/stage';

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

function boot(): void {
  loadGaugeFont();
  // ?scene=kill and friends (src/game/scenes.ts): a set moment for testing,
  // never saved and never counted.
  const scene = sceneFromUrl(location.search);
  counting = scene === null;
  if (counting) startCounts();
  let session: Session = scene ? sceneSession(scene, loadSettings()) : loadSession();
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

  const sound = createSound();
  const app = document.getElementById('app') as HTMLElement;
  const hooks = {
    onPause(p: boolean): void {
      paused = p;
      if (!p) noteStarted('continue');
      saveSession(session);
    },
    onRestart(): void {
      session = { ...newTour(session.settings), ...(session.scene ? { scene: session.scene } : {}) };
      sound.reset();
      paused = false;
      finishNoted = false;
      noteStarted('again');
      saveSession(session);
      // Rebuild the screen so the faders take the new well's starting positions.
      mount();
    },
    onSettings(): void {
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
      session = { ...sessionFromSave(save, session.settings), ...(session.scene ? { scene: session.scene } : {}) };
      sound.reset();
      paused = true;
      finishNoted = session.tour.mode === 'done';
      saveSession(session);
      mount();
      screen.saveLoaded(session);
    },
  };
  let screen = createScreen(() => session, hooks);
  let stage: Stage | null = null;
  const cabOf = (): HTMLElement => screen.root.querySelector('.cab') as HTMLElement;
  function mount(): void {
    screen = createScreen(() => session, hooks);
    app.replaceChildren(screen.root);
    stage?.attach(cabOf());
  }
  app.classList.remove('boot');
  app.replaceChildren(screen.root);
  count('game_ready', { load_s: Math.round(performance.now() / 100) / 10, resumed });
  if (!paused) noteStarted('new');

  // Pause the moment the page is hidden, and save.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      paused = true;
      saveSession(session);
    }
  });
  window.addEventListener('pagehide', () => saveSession(session));

  let last = performance.now();
  let sinceSave = 0;
  function frame(now: number): void {
    const dt = Math.min(MAX_FRAME_S, Math.max(0, (now - last) / 1000));
    last = now;
    // The guide card stops the clock while it shows.
    if (!paused && !session.guide?.showing) {
      advance(session.tour, inputsFrom(session), dt, session.settings.speed);
      const moment = session.guide && dueGuide(session.tour, session.guide);
      if (session.guide && moment) {
        showGuide(session.guide, moment);
        saveSession(session);
      }
      if (session.tour.mode === 'done' && !finishNoted) {
        finishNoted = true;
        noteFinished(session);
        // The guided tour is done once: the next well is the practice well
        // (the pause card's Next well can pick the guided one again).
        if (session.settings.well === 'first' && session.tour.wellId === 'first') session.settings.well = 'practice';
        saveSession(session);
      }
      sinceSave += dt;
      if (sinceSave >= AUTOSAVE_S) {
        sinceSave = 0;
        saveSession(session);
      }
    }
    sound.update(session.tour, session.settings.sound, paused);
    screen.render(session, paused);
    stage?.frame({ state: session.tour, view: session.settings.view, paused, graphics: session.settings.graphics }, now);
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

boot();
