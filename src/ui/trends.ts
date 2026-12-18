// Trend tracks: the last half hour of a few readings, the way a rig's control
// screens draw them, so a kick shows as a pit line bending up rather than one
// number that changed a little.
//
// This lives on the screen side: it only reads what the sim already shows and
// keeps a short memory of it. It is not saved, so after a reload the tracks
// start again from the moment the game opened (the well itself is unchanged).

/** One sample every this many seconds of well time. */
export const TREND_STEP_S = 20;
/** Samples kept per reading: 90 x 20 s = the last 30 minutes of well time. */
export const TREND_SAMPLES = 90;

export class TrendRecorder {
  private readonly series = new Map<string, number[]>();
  private lastSampleS = Number.NEGATIVE_INFINITY;
  /** Goes up by one each time a sample is taken, so a screen redraws only then. */
  version = 0;

  /**
   * Called every frame with the well's clock and the readings to keep. Takes a
   * sample when TREND_STEP_S of well time has passed since the last one. If the
   * clock goes backwards (a new well, a loaded save), the tracks start again.
   */
  record(seconds: number, readings: Readonly<Record<string, number>>): boolean {
    if (seconds < this.lastSampleS) this.clear();
    if (seconds - this.lastSampleS < TREND_STEP_S) return false;
    // After a long jump (fast mode, a crew job) this takes one sample, not a
    // run of copies, so the track simply steps.
    this.lastSampleS = seconds;
    for (const [id, value] of Object.entries(readings)) {
      let list = this.series.get(id);
      if (!list) {
        list = [];
        this.series.set(id, list);
      }
      list.push(value);
      if (list.length > TREND_SAMPLES) list.shift();
    }
    this.version++;
    return true;
  }

  /** The samples for one reading, oldest first (empty until the first sample). */
  get(id: string): readonly number[] {
    return this.series.get(id) ?? [];
  }

  clear(): void {
    this.series.clear();
    this.lastSampleS = Number.NEGATIVE_INFINITY;
    this.version++;
  }
}

/**
 * SVG polyline points for samples drawn left to right in a `width` x `height`
 * box, scaled between `min` (bottom) and `max` (top) and clamped to the box.
 * A full track spans the whole width; a short one sits at the right-hand end,
 * so "now" is always on the right.
 */
export function trendPoints(
  samples: readonly number[],
  min: number,
  max: number,
  width: number,
  height: number,
): string {
  if (samples.length < 2 || max <= min) return '';
  const step = width / (TREND_SAMPLES - 1);
  const x0 = width - step * (samples.length - 1);
  return samples
    .map((v, i) => {
      const f = Math.min(1, Math.max(0, (v - min) / (max - min)));
      return `${(x0 + i * step).toFixed(1)},${(height - f * height).toFixed(1)}`;
    })
    .join(' ');
}

/**
 * The range a track is drawn over: its own recent low and high, like a
 * sparkline, so a slow climb shows; but never narrower than `least`, so
 * ordinary wobble stays a nearly flat line.
 */
export function trendRange(samples: readonly number[], least: number): [number, number] {
  if (samples.length === 0) return [0, least];
  let lo = Math.min(...samples);
  let hi = Math.max(...samples);
  if (hi - lo < least) {
    const mid = (hi + lo) / 2;
    lo = mid - least / 2;
    hi = mid + least / 2;
  }
  return [lo, hi];
}

/**
 * SVG polyline points for a standing track, the way a rig's trend screen
 * draws one: time runs down the `height` (now at the top, half an hour ago
 * at the bottom) and the reading runs across the `width`, `min` on the left.
 * A short track hangs from the top.
 */
export function columnPoints(
  samples: readonly number[],
  min: number,
  max: number,
  width: number,
  height: number,
): string {
  if (samples.length < 2 || max <= min) return '';
  const step = height / (TREND_SAMPLES - 1);
  const last = samples.length - 1;
  return samples
    .map((v, i) => {
      const f = Math.min(1, Math.max(0, (v - min) / (max - min)));
      return `${(f * width).toFixed(1)},${((last - i) * step).toFixed(1)}`;
    })
    .join(' ');
}
