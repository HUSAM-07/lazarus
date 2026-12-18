import { gain, filter, hullImpulse } from "./synth";

/**
 * The mixing desk. Every sound plugs into one of five buses:
 *
 *   engine ─┐
 *   sfx ────┼─► world ─► muffle (low-pass) ─┐
 *   ambience┘     │                         ├─► master ─► limiter ─► out
 *                 └─► hull reverb ──────────┤
 *   ui ─────────────────────────────────────┤
 *   music ──────────────────────────────────┘
 *
 * "World" is everything heard through the hull. Pausing muffles only the
 * world, so menus stay crisp and the score plays on. Big hits briefly duck the
 * engine, ambience and music (side-chain ducking, as in a film mix), which is
 * what makes them feel loud without actually being louder.
 */
export class Mixer {
  readonly engine: GainNode;
  readonly sfx: GainNode;
  readonly ambience: GainNode;
  readonly ui: GainNode;
  readonly music: GainNode;
  /** Sends into the hull reverb (add a connection with a gain in front for a partial send). */
  readonly reverb: ConvolverNode;
  readonly analyser: AnalyserNode;

  private readonly world: GainNode;
  private readonly muffleFilter: BiquadFilterNode;
  private readonly master: GainNode;
  private readonly duckable: GainNode;
  private readonly musicVol: GainNode;
  private readonly sfxVol: GainNode;
  private volumes = { master: 0.8, sfx: 0.9, music: 0.6 };
  private muted = false;

  constructor(readonly ctx: BaseAudioContext) {
    this.master = gain(ctx, this.volumes.master);

    // Brick-wall-ish limiter: fast attack, high ratio, a little below 0 dBFS.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 2;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.18;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.master.connect(limiter).connect(this.analyser).connect(ctx.destination);

    this.sfxVol = gain(ctx, this.volumes.sfx);
    this.musicVol = gain(ctx, this.volumes.music);
    this.sfxVol.connect(this.master);
    this.musicVol.connect(this.master);

    this.world = gain(ctx, 1);
    this.muffleFilter = filter(ctx, "lowpass", 20000, 0.5);
    this.world.connect(this.muffleFilter).connect(this.sfxVol);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = hullImpulse(ctx);
    const wet = gain(ctx, 0.55);
    this.reverb.connect(wet).connect(this.muffleFilter);

    this.duckable = gain(ctx, 1);
    this.duckable.connect(this.world);
    this.engine = this.bus(this.duckable, 0.08);
    this.ambience = this.bus(this.duckable, 0.25);
    this.sfx = this.bus(this.world, 0.3);
    this.ui = gain(ctx, 1);
    this.ui.connect(this.sfxVol);
    this.music = gain(ctx, 1);
    this.music.connect(this.musicVol);
  }

  /** A bus feeding `into`, with a fixed send into the reverb. */
  private bus(into: AudioNode, send: number): GainNode {
    const g = gain(this.ctx, 1);
    g.connect(into);
    const s = gain(this.ctx, send);
    g.connect(s).connect(this.reverb);
    return g;
  }

  setVolumes(v: Partial<{ master: number; sfx: number; music: number }>) {
    Object.assign(this.volumes, v);
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, t, 0.05);
    this.sfxVol.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.musicVol.gain.setTargetAtTime(this.volumes.music * 0.8, t, 0.05);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.setVolumes({});
    return this.muted;
  }

  /** Dip the beds (engine, ambience) and the music under a big hit, then recover. */
  duck(depth: number, hold = 0.15, release = 0.6) {
    const t = this.ctx.currentTime;
    const to = Math.max(0.05, 1 - depth);
    for (const p of [this.duckable.gain, this.music.gain]) {
      p.cancelScheduledValues(t);
      p.setTargetAtTime(to, t, 0.01);
      p.setTargetAtTime(1, t + hold, release / 3);
    }
  }

  /** Paused / in menus: the world goes muffled and quieter, as if heard through a helmet. */
  muffle(on: boolean) {
    const t = this.ctx.currentTime;
    this.muffleFilter.frequency.setTargetAtTime(on ? 650 : 20000, t, on ? 0.12 : 0.25);
    this.world.gain.setTargetAtTime(on ? 0.45 : 1, t, 0.15);
  }

  private buf?: Float32Array<ArrayBuffer>;
  /** Dev meter: peak and RMS of the final output (after the limiter), in dBFS. */
  meter(): { peak: number; rms: number } {
    const a = this.analyser;
    const buf = (this.buf ??= new Float32Array(a.fftSize));
    a.getFloatTimeDomainData(buf);
    let peak = 0;
    let sum = 0;
    for (const x of buf) {
      peak = Math.max(peak, Math.abs(x));
      sum += x * x;
    }
    const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
    return { peak: db(peak), rms: db(Math.sqrt(sum / buf.length)) };
  }
}
