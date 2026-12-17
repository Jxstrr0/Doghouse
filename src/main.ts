// Doghouse entry point: loads the fonts and the saved tour, builds the cab
// screen, and runs the clock.
//
// The game pauses whenever the phone hides it (another app, a locked screen,
// a hidden tab), and a tour picks up where it stopped (Kelbo, 17 Dec 2026).

import '@fontsource-variable/sofia-sans-condensed/wght.css';
import dsegUrl from 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Bold.woff2?url';
import { advance } from './sim/clock';
import { inputsFrom, loadSession, newTour, saveSession, type Session } from './game/session';
import { createScreen } from './ui/screen';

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

function boot(): void {
  loadGaugeFont();
  let session: Session = loadSession();
  // A resumed tour starts paused, so the player isn't dropped into it mid-kick.
  let paused = session.tour.seconds > 0;

  const app = document.getElementById('app') as HTMLElement;
  const hooks = {
    onPause(p: boolean): void {
      paused = p;
      saveSession(session);
    },
    onRestart(): void {
      session = newTour(session.settings);
      paused = false;
      saveSession(session);
      // Rebuild the screen so the faders take the new well's starting positions.
      mount();
    },
    onSettings(): void {
      saveSession(session);
    },
  };
  let screen = createScreen(() => session, hooks);
  function mount(): void {
    screen = createScreen(() => session, hooks);
    app.replaceChildren(screen.root);
  }
  app.classList.remove('boot');
  app.replaceChildren(screen.root);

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
    if (!paused) {
      advance(session.tour, inputsFrom(session), dt, session.settings.speed);
      sinceSave += dt;
      if (sinceSave >= AUTOSAVE_S) {
        sinceSave = 0;
        saveSession(session);
      }
    }
    screen.render(session, paused);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot();
