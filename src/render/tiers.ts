// Adapted from Lombard src/render/perf.ts (17 Dec 2026)
//
// Quality tiers for the 3D cab window (plan v2, "Speed on phones").
//
//   full  the screen's sharpness up to 2x, smoothed edges (antialiasing)
//   lite  up to 1.5x, no antialiasing: roughly half the pixels of full
//   flat  no 3D at all: the flat cab drawing, for weak phones and as the
//         fallback when the phone has no WebGL or keeps losing it
//
// The player picks one on the pause card, or leaves it on Auto. Auto starts
// at full (or where it ended up last visit) and steps down a tier whenever
// the median frame rate over a few seconds is too low for the frame cap the
// player chose: under 45 fps at 60, under 26 fps at 30. From lite it only
// drops to flat when the phone can't even hold 20 fps, because the 3D window
// is worth a little judder. It never steps back up by itself (a phone with
// headroom still reads 60 fps with vsync, so there is nothing to measure).
//
// Pure: no DOM and no three, so the tests can run it.

export type Tier = 'full' | 'lite' | 'flat';
export type GraphicsChoice = 'auto' | Tier;
/** Frames per second the window may draw: 60, or 30 to save battery and heat. */
export type FrameCap = 60 | 30;

export interface Graphics {
  choice: GraphicsChoice;
  fps: FrameCap;
  /** Where Auto ended up last time, so the next visit starts there. */
  autoTier: Tier;
}

export const DEFAULT_GRAPHICS: Graphics = { choice: 'auto', fps: 60, autoTier: 'full' };

export interface TierSettings {
  /** Cap on the screen's pixel ratio for the 3D picture. */
  pixelRatioCap: number;
  antialias: boolean;
}

export const TIER_SETTINGS: Record<Exclude<Tier, 'flat'>, TierSettings> = {
  full: { pixelRatioCap: 2, antialias: true },
  lite: { pixelRatioCap: 1.5, antialias: false },
};

export const TIERS: readonly Tier[] = ['flat', 'lite', 'full'];

export function isTier(v: unknown): v is Tier {
  return v === 'full' || v === 'lite' || v === 'flat';
}

export function isChoice(v: unknown): v is GraphicsChoice {
  return v === 'auto' || isTier(v);
}

export function isFrameCap(v: unknown): v is FrameCap {
  return v === 60 || v === 30;
}

/** Saved graphics settings, field by field: anything unknown takes the default. */
export function cleanGraphics(saved: unknown): Graphics {
  const g = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof Graphics, unknown>>;
  return {
    choice: isChoice(g.choice) ? g.choice : DEFAULT_GRAPHICS.choice,
    fps: isFrameCap(g.fps) ? g.fps : DEFAULT_GRAPHICS.fps,
    autoTier: isTier(g.autoTier) ? g.autoTier : DEFAULT_GRAPHICS.autoTier,
  };
}

/**
 * The tier to start with. `?gfx=full|lite|flat` in the address pins one for
 * this visit (for testing). Auto that ended on flat last time tries lite
 * again, so one bad evening (a hot phone, a background download) doesn't
 * lose the 3D window for good.
 */
export function startTier(g: Graphics, urlTier: string | null): { tier: Tier; pinned: boolean } {
  if (isTier(urlTier)) return { tier: urlTier, pinned: true };
  if (g.choice !== 'auto') return { tier: g.choice, pinned: true };
  return { tier: g.autoTier === 'flat' ? 'lite' : g.autoTier, pinned: false };
}

/** Auto steps down when the median frame rate is under this, for the frame cap. */
export function minFps(cap: FrameCap): number {
  return cap === 30 ? 26 : 45;
}

/** Below this on lite, Auto gives up on 3D and shows the flat drawing. */
export const FLAT_FPS = 20;

/** Seconds to wait after the 3D window appears (shaders compiling, first uploads). */
const WARMUP_S = 3;
/** Length of one measuring window, s. */
const WINDOW_S = 4;
/** A frame longer than this is a stall or a tab switch, not the frame rate. */
const STALL_S = 0.5;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Auto's frame-rate watcher. Feed it the real time between drawn frames
 * while the 3D window is on screen; it answers with a lower tier when one
 * window's median frame rate is too low. The median ignores the odd hitch.
 */
export class TierGovernor {
  private wait = WARMUP_S;
  private elapsed = 0;
  private deltas: number[] = [];
  /** Median frame rate of the last finished window (for the ?perf=1 readout). */
  lastFps: number | null = null;

  constructor(
    private tier: Tier,
    public enabled = true,
  ) {}

  get current(): Tier {
    return this.tier;
  }

  /** Start measuring again at `tier` (after a choice, a step down or a pause). */
  reset(tier: Tier = this.tier): void {
    this.tier = tier;
    this.wait = WARMUP_S;
    this.elapsed = 0;
    this.deltas = [];
  }

  /** Returns the new tier when it steps down, else null. */
  sample(dt: number, cap: FrameCap): Tier | null {
    if (dt <= 0 || dt > STALL_S || this.tier === 'flat') return null;
    if (this.wait > 0) {
      this.wait -= dt;
      return null;
    }
    this.elapsed += dt;
    this.deltas.push(dt);
    if (this.elapsed < WINDOW_S) return null;
    const fps = 1 / median(this.deltas);
    this.lastFps = fps;
    this.elapsed = 0;
    this.deltas = [];
    if (!this.enabled) return null;
    const floor = this.tier === 'lite' ? FLAT_FPS : minFps(cap);
    if (fps >= floor) return null;
    const down: Tier = this.tier === 'full' ? 'lite' : 'flat';
    this.reset(down);
    return down;
  }
}

/**
 * The frame cap: whether enough time has passed since the last drawn frame.
 * A little slack (`0.9`) keeps a 60 Hz screen from skipping every other
 * frame at a 60 cap, and lands a 30 cap on every second refresh.
 */
export function dueForFrame(sinceLastS: number, cap: FrameCap): boolean {
  return sinceLastS >= 0.9 / cap;
}
