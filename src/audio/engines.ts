import type { Vector3 } from "three";
import { burst, clamp01, filter, gain, noise, saturationCurve } from "./synth";

/**
 * Continuous engine voices. Each is a small graph built once and then only
 * steered: update() moves gains, filter cutoffs and pitches with
 * setTargetAtTime, so the sound glides instead of stepping each frame.
 */

const glide = (p: AudioParam, v: number, t: number, tc = 0.08) => p.setTargetAtTime(v, t, tc);

/**
 * The Lazarus: a big ship, so a big layered engine.
 * - sub: brown-noise rumble you feel more than hear
 * - roar: saturated pink noise through a band-pass that opens with throttle
 * - whine: two detuned saw "turbines" whose pitch climbs with throttle
 * - burner: on boost, a crackling band of noise (amplitude-modulated by a
 *   fast random-ish LFO pair) and a pitch jump in the whine
 */
export class LazarusEngine {
  private sub: GainNode;
  private subLp: BiquadFilterNode;
  private roar: GainNode;
  private roarBp: BiquadFilterNode;
  private whine: GainNode;
  private turbines: OscillatorNode[] = [];
  private burner: GainNode;
  private thrusters: GainNode;
  private out: GainNode;

  constructor(private ctx: BaseAudioContext, bus: AudioNode) {
    this.out = gain(ctx, 0);
    this.out.connect(bus);

    this.subLp = filter(ctx, "lowpass", 80);
    this.sub = gain(ctx);
    noise(ctx, "brown").connect(this.subLp).connect(this.sub).connect(this.out);

    const shaper = ctx.createWaveShaper();
    shaper.curve = saturationCurve(2);
    this.roarBp = filter(ctx, "bandpass", 300, 0.55);
    this.roar = gain(ctx);
    noise(ctx, "pink").connect(shaper).connect(this.roarBp).connect(this.roar).connect(this.out);

    const whineBp = filter(ctx, "bandpass", 1100, 3);
    this.whine = gain(ctx);
    for (const detune of [0, 7]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = 180;
      o.detune.value = detune;
      o.connect(whineBp);
      o.start();
      this.turbines.push(o);
    }
    whineBp.connect(this.whine).connect(this.out);

    // Afterburner crackle: noise × (two LFOs at unrelated rates), so the flutter never repeats.
    const crackle = gain(ctx, 0.5);
    for (const [rate, depth] of [[23, 0.3], [37.3, 0.2]]) {
      const lfo = ctx.createOscillator();
      lfo.type = "square";
      lfo.frequency.value = rate;
      const d = gain(ctx, depth);
      lfo.connect(d).connect(crackle.gain);
      lfo.start();
    }
    this.burner = gain(ctx);
    noise(ctx, "white").connect(filter(ctx, "bandpass", 900, 0.5)).connect(crackle).connect(this.burner).connect(this.out);

    // Manoeuvring thrusters (strafe / lift): a soft hiss.
    this.thrusters = gain(ctx);
    noise(ctx, "white").connect(filter(ctx, "bandpass", 2600, 0.8)).connect(this.thrusters).connect(this.out);
  }

  update(on: boolean, throttle: number, boosting: boolean, manoeuvre: number) {
    const t = this.ctx.currentTime;
    const th = clamp01(throttle);
    glide(this.out.gain, on ? 1 : 0, t, 0.25);
    glide(this.sub.gain, 0.1 + th * 0.4, t);
    glide(this.subLp.frequency, 60 + th * 70, t);
    glide(this.roar.gain, 0.025 + th * (boosting ? 0.45 : 0.28), t);
    glide(this.roarBp.frequency, 220 + th * (boosting ? 1500 : 800), t, 0.15);
    const f = 140 + th * 220 * (boosting ? 1.45 : 1);
    for (const o of this.turbines) glide(o.frequency, f, t, 0.35);
    glide(this.whine.gain, 0.012 + th * 0.03, t);
    glide(this.burner.gain, boosting ? 0.22 * th : 0, t, 0.06);
    glide(this.thrusters.gain, clamp01(manoeuvre) * 0.06, t, 0.04);
  }
}

/**
 * The Ranger: a small lander, so the drama is in the RCS.
 * - main: a deep, rough roar on Shift+W
 * - hover jets: a softer mid roar driven by upward thrust
 * - RCS: every jet that turns on (or reverses) fires a short gas "pfft",
 *   panned to the side of the ship it comes from; a sustained hiss follows
 *   while jets keep firing. Tapping keys therefore sounds like real
 *   pulse-mode thrusters: pfft, pfft, pfft.
 */
export class RangerEngine {
  private main: GainNode;
  private mainLp: BiquadFilterNode;
  private hover: GainNode;
  private hiss: GainNode;
  private hissPan: StereoPannerNode;
  private out: GainNode;
  /** Last command per channel: linear x, y, z, angular x, y, z. */
  private last = [0, 0, 0, 0, 0, 0];

  constructor(private ctx: BaseAudioContext, private bus: AudioNode) {
    this.out = gain(ctx, 0);
    this.out.connect(bus);

    const shaper = ctx.createWaveShaper();
    shaper.curve = saturationCurve(3);
    this.mainLp = filter(ctx, "lowpass", 300, 0.9);
    this.main = gain(ctx);
    noise(ctx, "pink").connect(shaper).connect(this.mainLp).connect(this.main).connect(this.out);
    const sub = filter(ctx, "lowpass", 70);
    noise(ctx, "brown").connect(sub).connect(this.main);

    this.hover = gain(ctx);
    noise(ctx, "pink").connect(filter(ctx, "bandpass", 520, 0.6)).connect(this.hover).connect(this.out);

    this.hissPan = ctx.createStereoPanner();
    this.hiss = gain(ctx);
    noise(ctx, "white").connect(filter(ctx, "bandpass", 3200, 0.9)).connect(this.hiss).connect(this.hissPan).connect(this.out);
  }

  update(on: boolean, throttle: number, boosting: boolean, lin: Vector3, ang: Vector3) {
    const t = this.ctx.currentTime;
    glide(this.out.gain, on ? 1 : 0, t, 0.2);
    const main = boosting ? clamp01(throttle) : 0;
    glide(this.main.gain, main * 0.16, t, 0.06);
    glide(this.mainLp.frequency, 260 + main * 900, t, 0.1);
    glide(this.hover.gain, Math.max(0, lin.y) * 0.18, t, 0.05);

    // Pan: a jet pushing the ship right (+x) sits on the left side, and so on.
    const pan = Math.max(-0.8, Math.min(0.8, -lin.x * 0.7 - ang.y * 0.4 - ang.z * 0.2));
    const level = clamp01(lin.length() * 0.8 + ang.length() * 0.45);
    glide(this.hiss.gain, on ? level * 0.09 : 0, t, 0.03);
    glide(this.hissPan.pan, pan, t, 0.05);

    const now = [lin.x, lin.y, lin.z, ang.x, ang.y, ang.z];
    for (let i = 0; i < 6; i++) {
      const was = this.last[i];
      const is = now[i];
      const onset = Math.abs(is) > 0.04 && (Math.abs(was) <= 0.04 || Math.sign(was) !== Math.sign(is));
      if (on && onset) {
        const amt = Math.min(1, Math.abs(is));
        const side = i === 0 ? -Math.sign(is) * 0.7 : i === 4 ? -Math.sign(is) * 0.5 : i === 5 ? Math.sign(is) * 0.3 : (Math.random() - 0.5) * 0.4;
        burst(this.ctx, this.bus, t, { freq: 2200 + Math.random() * 1400, freqEnd: 1200, q: 0.9, peak: 0.08 + amt * 0.14, attack: 0.002, decay: 0.09 + amt * 0.06, pan: side });
      }
      this.last[i] = is;
    }
  }
}
