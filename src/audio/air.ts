import { AirfieldAudio } from "./airfield";
import type { AirTelemetry } from "../earth/flight/types";
import type { GroundKind } from "../earth/types";
import { burst, clamp01, filter, gain, metal, noise, perc, saturationCurve, thump } from "./synth";

/**
 * The sound of air. In space you only hear the ship; here something outside
 * is touching it, and how it sounds tells you how you fly before the numbers
 * do. Built from the same kit as the engines (synth.ts): each voice is a small
 * graph made once, then only steered.
 *
 * - wind: airflow noise is a dipole source: its pressure goes with v³ and its
 *   pitch with v (Curle; a Strouhal number of 0.2). True v³ is far too much
 *   range for a loudspeaker, so level follows √q and pitch follows speed.
 *   Behind the shock of supersonic flight the high hiss falls away.
 * - entry: a low roar that shakes, and the crackle of plasma, steered by heat.
 * - buffet: slow, uneven thuds of separated flow near the stall and at Mach 1.
 * - jets: the hover engines heard back off the ground.
 * - the place itself, low and slow: surf over the bay, a city's hum over land.
 */
const glide = (p: AudioParam, v: number, t: number, tc = 0.12) => p.setTargetAtTime(v, t, tc);
const ramp = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function createAirAudio(ctx: BaseAudioContext, out: AudioNode) {
  const master = gain(ctx, 0);
  master.connect(out);
  glide(master.gain, 1, ctx.currentTime, 0.4);
  const sources: AudioScheduledSourceNode[] = [];
  const src = (color: "white" | "pink" | "brown") => {
    const n = noise(ctx, color);
    sources.push(n);
    return n;
  };
  /** An LFO on a param: rate (Hz) and depth. Pairs at unrelated rates never repeat. */
  const wobble = (p: AudioParam, rates: [number, number][], type: OscillatorType = "sine") => {
    for (const [rate, depth] of rates) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = rate;
      const d = gain(ctx, depth);
      o.connect(d).connect(p);
      o.start();
      sources.push(o);
    }
  };

  // Wind: a body that follows speed, a hiss over the canopy, and left/right decorrelated so it surrounds you.
  const bodies: BiquadFilterNode[] = [];
  const wind = gain(ctx), gust = gain(ctx, 0.85);
  wobble(gust.gain, [[0.31, 0.09], [0.83, 0.06]]);
  gust.connect(wind).connect(master);
  for (const pan of [-0.7, 0.7]) {
    const p = ctx.createStereoPanner(), f = filter(ctx, "bandpass", 200, 0.45);
    p.pan.value = pan;
    src("pink").connect(f).connect(p).connect(gust);
    bodies.push(f);
  }
  const hiss = gain(ctx), hissHp = filter(ctx, "highpass", 2600, 0.5);
  src("white").connect(hissHp).connect(hiss).connect(master);

  // Entry: rumble you feel, a saturated roar that heaves, crackle on top.
  const entry = gain(ctx);
  entry.connect(master);
  const heave = gain(ctx, 0.75);
  wobble(heave.gain, [[3.7, 0.16], [5.9, 0.12], [0.43, 0.1]]);
  const shaper = ctx.createWaveShaper();
  shaper.curve = saturationCurve(3);
  src("brown").connect(filter(ctx, "lowpass", 95, 0.9)).connect(heave);
  const roarLp = filter(ctx, "lowpass", 420, 0.6), roar = gain(ctx, 0.4);
  src("pink").connect(shaper).connect(roarLp).connect(roar).connect(heave);
  heave.connect(entry);
  // Crackle: noise gated hard by square waves at unrelated rates, so it spits rather than hisses.
  const spit = gain(ctx, 0), spitLevel = gain(ctx, 0);
  wobble(spit.gain, [[17.3, 0.34], [29.1, 0.3], [41.7, 0.28]], "square");
  src("white").connect(filter(ctx, "bandpass", 1500, 0.6)).connect(spit).connect(spitLevel).connect(entry);

  // Buffet: low noise, chopped at the 7–11 Hz a wing shakes at.
  const buffet = gain(ctx), chop = gain(ctx, 0.35);
  wobble(chop.gain, [[7.1, 0.4], [10.7, 0.3]]);
  src("brown").connect(filter(ctx, "bandpass", 85, 0.8)).connect(chop).connect(buffet).connect(master);
  src("pink").connect(filter(ctx, "bandpass", 340, 0.7)).connect(gain(ctx, 0.22)).connect(chop);

  // Hover jets off the ground, and gear and airbrake in the stream.
  const jets = gain(ctx), jetLp = filter(ctx, "lowpass", 500, 0.8);
  src("pink").connect(jetLp).connect(jets).connect(master);
  const drag = gain(ctx), dragBp = filter(ctx, "bandpass", 150, 1.6);
  src("pink").connect(dragBp).connect(drag).connect(master);

  // The place: surf in slow sets, and the hum of a city.
  const sea = gain(ctx), swell = gain(ctx, 0.6);
  wobble(swell.gain, [[0.09, 0.26], [0.137, 0.14]]);
  src("pink").connect(filter(ctx, "bandpass", 620, 0.35)).connect(swell).connect(sea).connect(master);
  const city = gain(ctx);
  src("brown").connect(filter(ctx, "lowpass", 240, 0.5)).connect(city).connect(master);
  src("pink").connect(filter(ctx, "bandpass", 480, 0.5)).connect(gain(ctx, 0.12)).connect(city);

  const airfield = new AirfieldAudio(ctx, master);
  let gearWas = -1, moving = false, dead = false;

  return {
    airfield,
    /** Once a frame; dt 0 while paused holds everything down. */
    update(t: AirTelemetry, dt: number) {
      if (dead) return;
      const now = ctx.currentTime;
      if (dt <= 0) return void glide(master.gain, 0.15, now, 0.2);
      glide(master.gain, 1, now, 0.25);
      // 15 kPa (160 m/s at sea level) is loud; 50 kPa is as loud as it gets.
      const push = Math.min(1, Math.sqrt(Math.max(0, t.q) / 50000)), v = t.airspeed;
      const quiet = 1 - 0.55 * ramp(1, 1.25, t.mach); // you outrun your own noise
      glide(wind.gain, push * 0.62 * quiet, now);
      bodies[0].frequency.setTargetAtTime(110 + Math.min(v, 420) * 2.1, now, 0.15);
      bodies[1].frequency.setTargetAtTime(124 + Math.min(v, 420) * 2.35, now, 0.15);
      glide(hiss.gain, push * push * 0.11 * quiet * (1 - 0.7 * ramp(1.2, 2.5, t.mach)), now);
      glide(hissHp.frequency, 3400 - 1500 * push, now);

      glide(entry.gain, t.heat * 0.85, now, 0.2);
      glide(roarLp.frequency, 260 + 620 * t.heat, now, 0.2);
      glide(spitLevel.gain, t.heat * t.heat * 0.34, now, 0.1);

      const shock = Math.exp(-(((t.mach - 0.98) / 0.05) ** 2)) * push;
      glide(buffet.gain, Math.min(1, ramp(0.25, 0.9, t.stall) * (t.landed ? 0 : 1) * (0.35 + push) + shock * 0.9) * 0.8, now, 0.08);

      const low = Math.max(0, 1 - Math.max(0, t.agl) / 90), hover = t.hover * (t.landed ? t.thrust : 1);
      glide(jets.gain, hover * (0.12 + 0.36 * low), now, 0.1);
      glide(jetLp.frequency, 380 + 900 * low * hover, now);
      glide(drag.gain, Math.min(1, t.gear * 0.7 + t.airbrake) * push * 0.5, now);
      glide(dragBp.frequency, 95 + Math.min(v, 250) * 0.7, now);

      // Heard only when low, and not over your own wind.
      const near = (1 - ramp(60, 700, t.agl)) * (1 - ramp(20, 110, v));
      glide(sea.gain, near * (t.surface === "water" ? 0.17 : 0.035), now, 0.8);
      glide(city.gain, near * (t.surface === "water" ? 0.05 : 0.16), now, 0.8);

      // Gear legs into the stream: a clunk as they start, a heavier one as they lock.
      if (gearWas >= 0) {
        const go = Math.abs(t.gear - gearWas) > 1e-4;
        if (go && !moving) metal(ctx, master, now, { size: 1.5, strength: 0.16, brightness: 0.35 });
        if (!go && moving) {
          metal(ctx, master, now, { size: 2.2, strength: 0.3, brightness: 0.4 });
          thump(ctx, master, now, 90, 42, 0.22, 0.25);
        }
        moving = go;
      }
      gearWas = t.gear;
    },
    /** Through Mach 1: the bow and tail shocks go past, then the thunder of them. */
    boom() {
      const t = ctx.currentTime;
      for (const [at, k] of [[0, 1], [0.13, 0.8]]) {
        thump(ctx, master, t + at, 120, 24, 0.55, 0.85 * k);
        burst(ctx, master, t + at, { color: "pink", type: "lowpass", freq: 2400, freqEnd: 160, peak: 0.6 * k, attack: 0.002, decay: 0.32 });
      }
      burst(ctx, master, t + 0.2, { color: "brown", type: "lowpass", freq: 260, freqEnd: 60, peak: 0.8, attack: 0.05, decay: 1.4 });
    },
    /** vs: sink rate at contact (m/s). */
    touchdown(kind: GroundKind, vs: number) {
      const t = ctx.currentTime, k = clamp01(0.3 + Math.abs(vs) / 6);
      thump(ctx, master, t, 80, 32, 0.4, 0.8 * k);
      metal(ctx, master, t + 0.02, { size: 3, strength: 0.3 * k, brightness: 0.3 });
      // The far legs land a moment after the near ones.
      thump(ctx, master, t + 0.12, 72, 34, 0.3, 0.5 * k);
      if (kind === "paved" || kind === "roof") for (const pan of [-0.5, 0.5]) burst(ctx, master, t + (pan > 0 ? 0.09 : 0), { color: "white", freq: 1250, freqEnd: 760, q: 5, peak: 0.3 * k, attack: 0.012, decay: 0.24, pan });
      else burst(ctx, master, t, { color: "pink", type: "lowpass", freq: 900, freqEnd: 200, peak: 0.5 * k, attack: 0.01, decay: 0.5 });
    },
    splash(vs: number) {
      const t = ctx.currentTime, k = clamp01(0.35 + Math.abs(vs) / 8);
      thump(ctx, master, t, 65, 26, 0.6, 0.8 * k);
      burst(ctx, master, t, { color: "white", type: "bandpass", freq: 2200, freqEnd: 420, q: 0.4, peak: 0.6 * k, attack: 0.03, decay: 1.1 });
      // Water falling back.
      const n = noise(ctx, "pink", false, t + 0.35), g = gain(ctx);
      perc(g.gain, t + 0.35, 0.3 * k, 0.4, 2);
      n.connect(filter(ctx, "highpass", 900, 0.5)).connect(g).connect(master);
      n.stop(t + 2.9);
    },
    /** Fade out and take it all apart: make a new one to start again. */
    stop() {
      if (dead) return;
      dead = true;
      airfield.stop();
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setTargetAtTime(0, t, 0.12);
      for (const s of sources) s.stop(t + 0.8);
      sources[0].onended = () => master.disconnect();
    },
  };
}
