// The 3D cab window's stage: the WebGL canvas behind the cab window's chips
// and tabs, and everything that keeps it kind to a phone (plan v2, "Speed on
// phones"):
//
//   - quality tiers (src/render/tiers.ts): full, lite, or the flat drawing,
//     picked by the player or by Auto, which steps down when frames drop;
//   - a frame cap: 60, or 30 to save battery and heat on a long tour;
//   - it draws only while the Rig view is showing, the game isn't paused
//     and the page is visible;
//   - graphics loss: when the phone takes the graphics away (iOS does this
//     to a page in the background), the flat drawing shows at once and the
//     3D window rebuilds itself when it can;
//   - ?perf=1 in the address shows the tier, frame rate, draw calls and
//     triangles over the window.
//
// The flat drawing stays in the page under the canvas the whole time, so
// whenever the 3D window can't draw, the cab window still shows the rig.

import * as THREE from 'three';
import type { TourState } from '../sim/tour';
import { blowoutTimes } from './blowout';
import { isSupporter, onSupporter } from '../game/supporter';
import { createRigScene, type RigScene } from './rig';
import type { CabinInput } from './cabin';
import { createGaze, dragGaze, settleGaze, tapGaze, turnGaze } from './gaze';
import renderTuning from '../data/tuning/render.json';
import { TIER_SETTINGS, TierGovernor, dueForFrame, startTier, type Graphics, type Tier } from './tiers';

export interface StageInput {
  state: TourState;
  /** The cab window's view: only 'rig' shows the 3D window. */
  view: string;
  paused: boolean;
  graphics: Graphics;
  /** The landscape cab's controls for the inside of the doghouse; null in portrait. */
  cabin?: CabinInput | null;
}

export interface Stage {
  /** Call every animation frame; the stage decides whether to draw. */
  frame(input: StageInput, nowMs: number): void;
  /** Moves the window into a new cab (the screen is rebuilt when a well starts again). */
  attach(host: HTMLElement): void;
  /** The tier on screen now. */
  readonly tier: Tier;
  /**
   * True while the 3D window is showing a blowout scene that hasn't finished,
   * so the end-of-tour card waits for it. False whenever the window isn't
   * drawing (Flat, another tab, graphics lost): the card shows at once.
   */
  holdingDone(state: TourState): boolean;
  /** A gamepad's right stick: turns the head in the doghouse, degrees right (+) and up (+). */
  look(rightDeg: number, upDeg: number): void;
  dispose(): void;
}

export interface StageHooks {
  /** Auto stepped down a tier: remember it for the next visit. */
  onAutoTier(tier: Tier): void;
}

/** More graphics losses than this in a visit, and the window stays flat until reload. */
const MAX_LOSSES = 3;

export function createStage(firstHost: HTMLElement, hooks: StageHooks): Stage {
  let host = firstHost;
  const params = new URLSearchParams(location.search);
  const urlTier = params.get('gfx');
  const perf = params.get('perf') === '1';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let rig: RigScene | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let tier: Tier = 'flat';
  let choiceSeen = '';
  let governor: TierGovernor | null = null;
  let lastDrawMs: number | null = null;
  let losses = 0;
  let lost = false;
  /** The blowout scene's clock (seconds drawn since the well was lost), or null. */
  let sceneT: number | null = null;
  let lastView = '';
  let noGl = false;
  let width = 0;
  let height = 0;

  const overlay = perf ? document.createElement('div') : null;
  if (overlay) {
    overlay.className = 'perf-readout';
    host.append(overlay);
  }

  /** Shows the flat drawing (data-gfx="flat") or the 3D window (data-gfx="3d"). */
  function show(mode: 'flat' | '3d'): void {
    host.dataset.gfx = mode;
  }
  show('flat');
  const stopSupporter = onSupporter((yes) => rig?.setSupporter(yes));

  function dropRenderer(): void {
    if (renderer) {
      renderer.dispose();
      renderer = null;
    }
    if (canvas) {
      canvas.remove();
      canvas = null;
    }
  }

  function build(next: Tier): void {
    dropRenderer();
    tier = next;
    lastDrawMs = null;
    if (next === 'flat' || noGl) {
      tier = 'flat';
      show('flat');
      return;
    }
    const settings = TIER_SETTINGS[next];
    const c = document.createElement('canvas');
    c.className = 'cab__3d';
    c.setAttribute('aria-hidden', 'true');
    try {
      renderer = new THREE.WebGLRenderer({ canvas: c, antialias: settings.antialias, powerPreference: 'default', alpha: false });
    } catch {
      // No WebGL on this phone or browser: the flat drawing it is.
      noGl = true;
      tier = 'flat';
      show('flat');
      return;
    }
    canvas = c;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.pixelRatioCap));
    c.addEventListener('webglcontextlost', onLost);
    c.addEventListener('webglcontextrestored', onRestored);
    host.prepend(c);
    // Phones and Lite get the 1k lightmaps, the rest the 2k ones (plan v2).
    if (!rig) {
      rig = createRigScene(renderer, next === 'lite' || window.matchMedia('(pointer: coarse)').matches);
      // A Supporter's crew kit (looks only), kept in step if the answer changes.
      rig.setSupporter(isSupporter());
    }
    sizeTo(width, height);
  }

  /** The part of the window not under the chips (top) and tabs (bottom), as -1 to 1. */
  function clearBand(): { bottom: number; top: number } {
    const box = host.getBoundingClientRect();
    const chips = host.querySelector('.cab__top')?.getBoundingClientRect();
    const tabs = host.querySelector('.cab__bottom')?.getBoundingClientRect();
    if (!chips || !tabs || box.height <= 0) return { bottom: -1, top: 1 };
    const toNdc = (y: number): number => 1 - ((y - box.top) / box.height) * 2;
    return { bottom: toNdc(tabs.top), top: toNdc(chips.bottom) };
  }

  function sizeTo(w: number, h: number): void {
    width = w;
    height = h;
    if (!renderer || !rig || w <= 0 || h <= 0) return;
    renderer.setSize(w, h, false);
    rig.resize(w, h, clearBand(), renderer.getPixelRatio());
  }

  // Graphics loss: show the flat drawing straight away and stop drawing.
  // Rebuild with a fresh canvas when the browser says it can, or the next
  // time the page comes back into view.
  function onLost(e: Event): void {
    e.preventDefault();
    if (lost) return;
    lost = true;
    losses++;
    show('flat');
  }
  function onRestored(): void {
    rebuildAfterLoss();
  }
  function rebuildAfterLoss(): void {
    if (!lost) return;
    lost = false;
    if (losses > MAX_LOSSES) {
      dropRenderer();
      tier = 'flat';
      show('flat');
      return;
    }
    build(tier);
  }
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') rebuildAfterLoss();
  };
  document.addEventListener('visibilitychange', onVisible);

  const watcher = new ResizeObserver(() => {
    const box = host.getBoundingClientRect();
    sizeTo(Math.round(box.width), Math.round(box.height));
  });
  function observe(): void {
    watcher.disconnect();
    watcher.observe(host);
    // The chips and tabs grow with big text; the view keeps clear of them.
    for (const part of host.querySelectorAll('.cab__top, .cab__bottom')) watcher.observe(part);
    const box = host.getBoundingClientRect();
    sizeTo(Math.round(box.width), Math.round(box.height));
  }
  observe();

  // --- Looking around the doghouse (landscape cab): drag to turn, tap to lean in.
  const gaze = createGaze();
  let cabinOn = false;
  let held: { id: number; x: number; y: number; startX: number; startY: number; moved: boolean } | null = null;
  function onDown(e: PointerEvent): void {
    if (!cabinOn || !rig || lastView !== 'rig' || held) return;
    // The chips, the tabs and the kill sheet keep their own taps.
    if ((e.target as Element | null)?.closest('button, a, .cab__top, .cab__bottom, .kill-sheet')) return;
    held = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false };
    host.setPointerCapture?.(e.pointerId);
  }
  function onMove(e: PointerEvent): void {
    if (!held || e.pointerId !== held.id || !rig) return;
    if (!held.moved && Math.hypot(e.clientX - held.startX, e.clientY - held.startY) >= renderTuning.cabin.gaze.tapPx) held.moved = true;
    if (held.moved) dragGaze(gaze, e.clientX - held.x, e.clientY - held.y, Math.max(1, height), rig.fovDeg.v);
    held.x = e.clientX;
    held.y = e.clientY;
  }
  function onUp(e: PointerEvent): void {
    if (!held || e.pointerId !== held.id) return;
    if (!held.moved && rig && e.type === 'pointerup') {
      const box = host.getBoundingClientRect();
      const x = ((e.clientX - box.left) / Math.max(1, box.width)) * 2 - 1;
      const y = 1 - ((e.clientY - box.top) / Math.max(1, box.height)) * 2;
      tapGaze(gaze, x, y, rig.fovDeg.h, rig.fovDeg.v);
    }
    held = null;
  }
  function listen(on: HTMLElement, add: boolean): void {
    if (add) {
      on.addEventListener('pointerdown', onDown);
      on.addEventListener('pointermove', onMove);
      on.addEventListener('pointerup', onUp);
      on.addEventListener('pointercancel', onUp);
    } else {
      on.removeEventListener('pointerdown', onDown);
      on.removeEventListener('pointermove', onMove);
      on.removeEventListener('pointerup', onUp);
      on.removeEventListener('pointercancel', onUp);
    }
  }
  listen(host, true);

  function applyChoice(g: Graphics): void {
    const key = `${g.choice}`;
    if (key === choiceSeen) return;
    choiceSeen = key;
    const start = startTier(g, urlTier);
    governor = start.pinned ? null : new TierGovernor(start.tier);
    if (start.tier !== tier || (!renderer && start.tier !== 'flat')) build(start.tier);
  }

  return {
    get tier() {
      return tier;
    },
    look(rightDeg, upDeg) {
      if (cabinOn) turnGaze(gaze, -rightDeg, upDeg);
    },
    holdingDone(state) {
      // Only while the 3D window is up on the Rig tab: flat, another tab or
      // lost graphics show the card at once.
      if (!state.lost || lost || tier === 'flat' || lastView !== 'rig') return false;
      if (sceneT === null) return lastDrawMs !== null; // starts on the next drawn frame
      return sceneT < (rig?.cardAt ?? blowoutTimes(state.lost.reason).cardAt);
    },
    attach(next) {
      if (next === host) return;
      listen(host, false);
      host = next;
      listen(host, true);
      held = null;
      if (canvas) host.prepend(canvas);
      if (overlay) host.append(overlay);
      show(canvas && !lost && lastDrawMs !== null ? '3d' : 'flat');
      observe();
    },
    frame(input, nowMs) {
      applyChoice(input.graphics);
      lastView = input.view;
      if (!input.state.lost) sceneT = null;
      const visible = document.visibilityState === 'visible';
      const drawing = renderer !== null && rig !== null && rig.ready && !lost && input.view === 'rig' && !input.paused && visible;
      if (!drawing) {
        // Measuring starts over when drawing resumes (the first frames back are slow).
        if (lastDrawMs !== null) governor?.reset();
        lastDrawMs = null;
        return;
      }
      const since = lastDrawMs === null ? 0 : (nowMs - lastDrawMs) / 1000;
      if (lastDrawMs !== null && !dueForFrame(since, input.graphics.fps)) return;
      lastDrawMs = nowMs;
      const r = renderer!;
      const scene = rig!;
      const dt = Math.min(0.25, since);
      // The blowout scene's clock runs only while it is on screen.
      if (input.state.lost) sceneT = sceneT === null ? 0 : sceneT + dt;
      scene.update(input.state, dt, reducedMotion.matches, sceneT);
      scene.setCabin(input.cabin ?? null);
      cabinOn = !!input.cabin;
      if (!cabinOn) Object.assign(gaze, createGaze());
      settleGaze(gaze, dt, held !== null);
      scene.setGaze(gaze);
      // Says on the page whether the doghouse's inside is drawn (the 3D window check reads it).
      host.dataset.cabin = input.cabin ? 'on' : 'off';
      r.render(scene.scene, scene.camera);
      show('3d');

      if (governor && since > 0) {
        const down = governor.sample(since, input.graphics.fps);
        if (down) {
          hooks.onAutoTier(down);
          build(down);
        }
      }
      if (overlay) {
        const info = r.info.render;
        const fps = governor?.lastFps;
        overlay.textContent =
          `${tier} · px ${r.getPixelRatio().toFixed(2)} · cap ${input.graphics.fps}` +
          `${fps ? ` · ${Math.round(fps)} fps` : ''}\ncalls ${info.calls} · tris ${(info.triangles / 1000).toFixed(1)}k · rig ${rig?.rigKind ?? '-'}`;
      }
    },
    dispose() {
      stopSupporter();
      listen(host, false);
      watcher.disconnect();
      document.removeEventListener('visibilitychange', onVisible);
      dropRenderer();
      rig?.dispose();
      rig = null;
      overlay?.remove();
      show('flat');
    },
  };
}
