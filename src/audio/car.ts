import { burst, clamp01, filter, gain, metal, noise, saturationCurve, thump, tone } from "./synth";

/**
 * The car, heard. Same kit and same shape as audio/air.ts: a graph made once, then only steered.
 *
 * - engine: a turbo six fires three times a turn, so its note is rpm / 20 Hz, with half orders below it (the uneven beat
 *   of its two banks) and a filter that opens with load: the same revs are a hum on a light throttle and a snarl on a full one.
 * - motors: the whine of the electric front axle, a high thin tone tied to road speed, louder under power and when it
 *   feeds the battery under braking.
 * - road: tyre roar goes with v² (30 log v in pass-by tests; v³ in power), its peak near 800 Hz whatever the speed;
 *   wind overtakes it above some 100 km/h. A skid is a tread block stick-slipping: a wavering pair of tones round 1 kHz.
 */
export interface CarSound {
  rpm: number;
  throttle: number;
  brake: number;
  /** m/s along the nose. */
  forward: number;
  /** 0..1.5: how far past its grip the worst tyre is. */
  slide: number;
  grounded: number;
  /** Changing gear now. */
  shifting: boolean;
  /** On asphalt (1) .. on grass (0). */
  paved: number;
  /** The camera is in the cabin. */
  cabin: boolean;
  horn: boolean;
  /** Indicator lamp lit now. */
  blink: boolean;
  /** Someone is driving: the engine runs. */
  on: boolean;
}

const glide = (p: AudioParam, v: number, t: number, tc = 0.05) => p.setTargetAtTime(v, t, tc);

export function createCarAudio(ctx: BaseAudioContext, out: AudioNode) {
  const master = gain(ctx, 0), body = filter(ctx, "lowpass", 16000, 0.3), sources: AudioScheduledSourceNode[] = [];
  body.connect(master).connect(out);
  const osc = (type: OscillatorType | PeriodicWave, f: number) => {
    const o = ctx.createOscillator();
    if (typeof type === "string") o.type = type as OscillatorType;
    else o.setPeriodicWave(type);
    o.frequency.value = f;
    o.start();
    sources.push(o);
    return o;
  };
  const src = (color: "white" | "pink" | "brown") => {
    const n = noise(ctx, color);
    sources.push(n);
    return n;
  };

  // Engine: orders of half the firing note, the odd ones weak.
  const orders = [0, 0.22, 1, 0.16, 0.62, 0.12, 0.4, 0.08, 0.24, 0.05, 0.15, 0.03, 0.09], imag = new Float32Array(orders), real = new Float32Array(orders.length);
  const wave = ctx.createPeriodicWave(real, imag), a = osc(wave, 20), b = osc(wave, 20), engine = gain(ctx), tract = filter(ctx, "lowpass", 400, 1.1), growl = ctx.createWaveShaper(), box = filter(ctx, "peaking", 165, 1.2);
  box.gain.value = 7;
  growl.curve = saturationCurve(2.6);
  const drive = gain(ctx, 0.5);
  a.connect(drive);
  b.connect(gain(ctx, 0.6)).connect(drive);
  drive.connect(growl).connect(tract).connect(box).connect(engine).connect(body);
  // Intake and exhaust breath, pulsed by the firing.
  const breath = gain(ctx), pulse = gain(ctx, 0.6), mouth = filter(ctx, "bandpass", 700, 0.7);
  a.connect(gain(ctx, 0.5)).connect(pulse.gain);
  src("pink").connect(mouth).connect(pulse).connect(breath).connect(body);

  const whine = gain(ctx), hum = osc("sine", 200), hum2 = osc("triangle", 300);
  hum.connect(whine);
  hum2.connect(gain(ctx, 0.22)).connect(whine);
  whine.connect(body);

  const roll = gain(ctx), rollBp = filter(ctx, "bandpass", 780, 0.55), rumble = gain(ctx), gravel = gain(ctx);
  src("pink").connect(rollBp).connect(roll).connect(body);
  src("brown").connect(filter(ctx, "lowpass", 120, 0.6)).connect(rumble).connect(body);
  src("white").connect(filter(ctx, "bandpass", 2400, 0.5)).connect(gravel).connect(body);
  const wind = gain(ctx), windLp = filter(ctx, "lowpass", 900, 0.4);
  src("pink").connect(windLp).connect(wind).connect(body);

  const skid = gain(ctx), skidMix = gain(ctx, 1), waver = osc("sine", 6.3), wavering = gain(ctx, 60), squeal: BiquadFilterNode[] = [];
  const hiss = src("white");
  waver.connect(wavering);
  for (const [f, q, k] of [[930, 22, 1], [1240, 26, 0.7], [2150, 12, 0.18]] as const) {
    const bp = filter(ctx, "bandpass", f, q);
    wavering.connect(bp.frequency);
    hiss.connect(bp).connect(gain(ctx, k * 5)).connect(skidMix);
    squeal.push(bp);
  }
  skidMix.connect(skid).connect(body);

  // Horn: two trumpets a third apart.
  const horn = gain(ctx), hornLp = filter(ctx, "lowpass", 2300, 0.9);
  for (const f of [415, 522]) osc("sawtooth", f).connect(gain(ctx, 0.5)).connect(hornLp);
  hornLp.connect(horn).connect(body);

  let dead = false, blinked = false, shifted = false;
  return {
    /** Once a frame; dt 0 while paused holds everything down. */
    update(t: CarSound, dt: number) {
      if (dead) return;
      const now = ctx.currentTime, v = Math.abs(t.forward), on = t.on ? 1 : 0;
      if (dt <= 0) return void glide(master.gain, 0.0001, now, 0.1);
      glide(master.gain, 0.8, now, 0.12);
      glide(body.frequency, t.cabin ? 2600 : 16000, now, 0.1);

      const load = clamp01(t.throttle), rev = t.rpm / 7200, note = Math.max(10, t.rpm / 40), cut = t.shifting ? 0.35 : 1;
      glide(a.frequency, note, now, 0.02);
      glide(b.frequency, note * 1.004, now, 0.02);
      glide(drive.gain, 0.3 + 0.9 * load, now, 0.04);
      glide(tract.frequency, 220 + 900 * rev + 3000 * load * rev, now, 0.05);
      glide(engine.gain, on * cut * (0.075 + 0.07 * rev + 0.13 * load * (0.4 + rev)), now, 0.03);
      glide(breath.gain, on * cut * load * (0.04 + 0.16 * rev), now, 0.05);
      glide(mouth.frequency, 420 + 1300 * rev, now);
      glide(hum.frequency, 90 + v * 44, now, 0.03);
      glide(hum2.frequency, 140 + v * 71, now, 0.03);
      glide(whine.gain, on * clamp01(v / 4) * (0.006 + 0.022 * Math.max(load, t.brake * 0.8)) * (1 - 0.6 * clamp01((v - 25) / 40)), now, 0.06);

      const touch = Math.min(1, t.grounded / 2), k = Math.min(1.3, v / 50), hard = t.paved;
      glide(roll.gain, touch * k * k * 0.36 * hard, now, 0.06);
      glide(rumble.gain, touch * Math.min(1, v / 30) * (0.2 + 0.7 * (1 - hard)), now, 0.06);
      glide(gravel.gain, touch * (1 - hard) * Math.min(1, v / 14) * 0.1, now, 0.06);
      glide(wind.gain, k * k * k * 0.32, now, 0.1);
      glide(windLp.frequency, 380 + v * 24, now);
      const slip = clamp01((t.slide - 0.92) / 0.5) * touch * clamp01(v / 5);
      glide(skid.gain, slip * slip * 0.42 * hard, now, 0.04);
      squeal.forEach((f, i) => glide(f.frequency, [930, 1240, 2150][i] * (0.86 + 0.2 * slip + 0.0016 * v), now, 0.08));

      glide(horn.gain, t.horn ? 0.16 : 0, now, 0.012);
      if (t.blink !== blinked) burst(ctx, body, now, { color: "white", freq: t.blink ? 2900 : 2100, q: 3, peak: t.cabin ? 0.08 : 0.035, attack: 0.001, decay: 0.022 });
      blinked = t.blink;
      // The next gear taking up: a soft thud through the floor.
      if (shifted && !t.shifting && load > 0.4) thump(ctx, body, now, 95, 48, 0.09, 0.12 * load);
      shifted = t.shifting;
    },
    /** `speed`: how fast it was met (m/s). */
    bump(speed: number) {
      if (dead) return;
      const t = ctx.currentTime, k = clamp01(speed / 14);
      thump(ctx, body, t, 130, 38, 0.18 + 0.25 * k, 0.2 + 0.7 * k);
      burst(ctx, body, t, { color: "pink", type: "lowpass", freq: 2600, freqEnd: 260, peak: 0.12 + 0.55 * k, attack: 0.002, decay: 0.12 + 0.25 * k });
      if (k > 0.2) metal(ctx, body, t + 0.01, { size: 1.1, strength: 0.35 * k, brightness: 0.45 });
      if (k > 0.55) for (let i = 0; i < 7; i++) burst(ctx, body, t + 0.05 + Math.random() * 0.4, { color: "white", freq: 3500 + Math.random() * 4000, q: 6, peak: 0.1 * k, attack: 0.001, decay: 0.05 });
    },
    kerb(speed: number) {
      if (dead) return;
      const t = ctx.currentTime, k = clamp01(speed / 12);
      thump(ctx, body, t, 95, 42, 0.12, 0.12 + 0.3 * k);
      burst(ctx, body, t, { color: "pink", type: "lowpass", freq: 700, freqEnd: 200, peak: 0.08 + 0.14 * k, attack: 0.002, decay: 0.08 });
    },
    splash() {
      if (dead) return;
      const t = ctx.currentTime;
      thump(ctx, body, t, 70, 28, 0.5, 0.6);
      burst(ctx, body, t, { color: "white", type: "bandpass", freq: 1900, freqEnd: 400, q: 0.4, peak: 0.5, attack: 0.03, decay: 1.1 });
    },
    /** A latch letting go, or a heavy door shutting on rubber. */
    door(open: boolean) {
      if (dead) return;
      const t = ctx.currentTime;
      glide(master.gain, 0.8, t, 0.02);
      if (open) {
        burst(ctx, body, t, { color: "white", freq: 1700, q: 2, peak: 0.12, attack: 0.001, decay: 0.03 });
        burst(ctx, body, t + 0.05, { color: "white", freq: 900, q: 1.5, peak: 0.08, attack: 0.002, decay: 0.05 });
      } else {
        thump(ctx, body, t, 105, 52, 0.17, 0.42);
        burst(ctx, body, t, { color: "pink", type: "lowpass", freq: 850, freqEnd: 180, peak: 0.24, attack: 0.002, decay: 0.09 });
        burst(ctx, body, t + 0.022, { color: "white", freq: 1500, q: 2.5, peak: 0.07, attack: 0.001, decay: 0.025 });
      }
    },
    /** Ready to drive: two soft notes up; switched off: two down. */
    chime(up: boolean) {
      if (dead) return;
      const t = ctx.currentTime + 0.05;
      for (const [i, f] of (up ? [523, 784] : [784, 523]).entries()) tone(ctx, master, t + i * 0.13, f, 0.45, 0.045);
    },
    /** Fade out and take it all apart: make a new one to start again. */
    stop() {
      if (dead) return;
      dead = true;
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setTargetAtTime(0, t, 0.08);
      for (const s of sources) s.stop(t + 0.6);
      sources[0].onended = () => master.disconnect();
    },
  };
}
