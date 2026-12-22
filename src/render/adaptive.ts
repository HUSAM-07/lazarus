/**
 * Adaptive resolution: a safety net, not a quality knob.
 *
 * On a machine that holds frame rate this never does anything: the game
 * renders at the full device pixel ratio (up to 2×). Only when frames are
 * actually being dropped does it lower the internal resolution in small
 * steps, because a smooth 60 fps at 1.75× looks better than a juddering 30
 * at 2×. Fill rate (pixels × per-pixel shader cost) is what limits this game,
 * and pixel count scales with the square of the ratio: 1.75× is 23% fewer
 * pixels than 2×.
 *
 * Hysteresis keeps it from flickering between sizes: it steps down only after
 * two bad seconds in a row, steps back up only after several clean seconds,
 * and if a step up is immediately undone it waits twice as long next time.
 *
 * A place can also start below its ceiling (the Earth does: see resolution.ts).
 * Then it climbs while frames stay clean, but above the start the bar is higher
 * (1 late frame in 10, not 1 in 4), and the first step down is the new ceiling:
 * what an empty coast allows, the city may not, and going back and forth stutters.
 */
export class AdaptiveResolution {
  ratio: number;
  private frames = 0;
  private slow = 0;
  private elapsed = 0;
  private badWindows = 0;
  private goodWindows = 0;
  private upgradeWait = 4;
  private sinceUpgrade = Infinity;
  /** Climbing from a careful start: the first step down sets the ceiling. */
  private climbing = false;

  min: number;

  constructor(
    private apply: (ratio: number) => void,
    public max: number,
    /** A frame slower than this (ms) counts as missed: under 45 fps. */
    private slowMs = 22,
  ) {
    this.ratio = max;
    this.min = Math.max(1, max * 0.7);
  }

  /** A new ceiling (window resized, quality changed): start from it again. */
  setMax(max: number, start = max) {
    this.max = max;
    this.min = Math.max(1, start * 0.7);
    this.climbing = start < max;
    this.badWindows = this.goodWindows = 0;
    this.upgradeWait = 4;
    this.sinceUpgrade = Infinity;
    this.frames = this.slow = this.elapsed = 0;
    this.set(start);
  }

  /** Feed the real time between frames, in ms. */
  sample(dtMs: number) {
    if (dtMs > 250) return; // tab switch or a pause: not a rendering problem
    this.frames++;
    if (dtMs > this.slowMs) this.slow++;
    this.elapsed += dtMs;
    if (this.elapsed < 1000) return;

    const bad = this.slow / this.frames > (this.climbing ? 0.1 : 0.25);
    const clean = this.slow === 0;
    this.frames = this.slow = this.elapsed = 0;
    this.sinceUpgrade++;
    this.badWindows = bad ? this.badWindows + 1 : 0;
    this.goodWindows = clean ? this.goodWindows + 1 : 0;

    if (this.badWindows >= 2 && this.ratio > this.min) {
      if (this.sinceUpgrade <= 5) this.upgradeWait = Math.min(this.upgradeWait * 2, 64);
      this.set(this.ratio - 0.25);
      if (this.climbing) this.max = this.ratio;
      this.badWindows = 0;
    } else if (this.goodWindows >= this.upgradeWait && this.ratio < this.max) {
      this.set(this.ratio + 0.25);
      this.goodWindows = 0;
      this.sinceUpgrade = 0;
    }
  }

  private set(r: number) {
    this.ratio = Math.min(this.max, Math.max(this.min, r));
    this.apply(this.ratio);
  }
}
