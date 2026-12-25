import { filter, gain, noise, perc, tone } from "./synth";

/**
 * The score: a slow, original pipe-organ pad. Organs are a fitting voice for
 * a ship drifting alone (a church instrument for a cathedral of silence),
 * and an organ tone is easy to synthesise: a sum of "drawbar" harmonics.
 *
 * Four chords loop, ten seconds each, with long overlapping fades. A second
 * layer (a soft echoing arpeggio of the same chord) fades in as `intensity`
 * rises, and the pad's filter opens, so the music tightens during the
 * docking approach and the landing without ever changing tempo or key.
 */

// MIDI note → Hz.
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** [bass, ...pad voices] in MIDI notes. D minor colour, original progression. */
const CHORDS: number[][] = [
  [38, 50, 57, 64, 65], // Dm(add9)
  [34, 46, 53, 57, 62], // B♭maj7
  [33, 53, 60, 67, 69], // F(add9)/A
  [36, 48, 55, 62, 67], // Csus2
];
const CHORD_SECONDS = 10;

function hallImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      lp += (0.35 + 0.5 * Math.exp(-t * 2)) * (rand() - lp);
      d[i] = t < 0.02 ? 0 : lp * Math.exp(-t * (6.9 / seconds)) * 0.6;
    }
  }
  return buf;
}

export class Score {
  private organ: PeriodicWave;
  private pad: GainNode;
  private padLp: BiquadFilterNode;
  private arp: GainNode;
  private out: GainNode;
  private hall: ConvolverNode;
  private nextChord = 0;
  private chordIndex = 0;
  private nextArp = 0;
  private arpStep = 0;
  /** 0 = calm, 1 = full tension. Glides toward `target`. */
  intensity = 0.3;
  target = 0.3;
  private started = false;

  constructor(private ctx: BaseAudioContext, bus: AudioNode) {
    // Drawbars: fundamental strong, octave, twelfth, two octaves, then faint upper partials.
    const amps = [0, 1, 0.55, 0.3, 0.22, 0, 0.1, 0, 0.06];
    this.organ = ctx.createPeriodicWave(new Float32Array(amps.length), new Float32Array(amps));

    this.out = gain(ctx, 0);
    this.out.connect(bus);
    this.hall = ctx.createConvolver();
    this.hall.buffer = hallImpulse(ctx, 4.5);
    const wet = gain(ctx, 0.7);
    this.hall.connect(wet).connect(this.out);

    this.padLp = filter(ctx, "lowpass", 700, 0.4);
    this.pad = gain(ctx, 0.5);
    this.padLp.connect(this.pad);
    this.pad.connect(this.out);
    this.pad.connect(this.hall);

    // Arpeggio → dotted-eighth echo → hall.
    this.arp = gain(ctx, 0);
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.375;
    const fb = gain(ctx, 0.32);
    const echoLp = filter(ctx, "lowpass", 2400);
    this.arp.connect(this.out);
    this.arp.connect(delay).connect(echoLp).connect(fb).connect(delay);
    echoLp.connect(this.out);
    this.arp.connect(this.hall);
    echoLp.connect(this.hall);
  }

  start() {
    if (this.started) return;
    this.started = true;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(1, t, 1.5);
    this.nextChord = t + 0.1;
    this.nextArp = t + 1;
  }

  update(dt: number) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    this.intensity += (this.target - this.intensity) * (1 - Math.exp(-dt / 2.5));
    const k = this.intensity;
    this.padLp.frequency.setTargetAtTime(450 + k * k * 2600, t, 0.5);
    this.pad.gain.setTargetAtTime(0.4 + k * 0.25, t, 0.5);
    this.arp.gain.setTargetAtTime(Math.max(0, (k - 0.4) / 0.6) * 0.5, t, 0.8);

    if (t + 0.3 > this.nextChord) {
      this.playChord(CHORDS[this.chordIndex], this.nextChord);
      this.chordIndex = (this.chordIndex + 1) % CHORDS.length;
      this.nextChord += CHORD_SECONDS;
    }
    if (t + 0.15 > this.nextArp) {
      // The arpeggio walks the current chord's upper voices, an octave up.
      const chord = CHORDS[(this.chordIndex + CHORDS.length - 1) % CHORDS.length];
      const pattern = [1, 2, 3, 4, 3, 2];
      const note = chord[pattern[this.arpStep++ % pattern.length]] + 12;
      if (k > 0.42) {
        tone(this.ctx, this.arp, this.nextArp, hz(note), 0.9, 0.09, "triangle", 0.006);
        tone(this.ctx, this.arp, this.nextArp, hz(note) * 2, 0.4, 0.025, "sine", 0.004);
      }
      this.nextArp += k > 0.8 ? 0.25 : 0.5;
    }
  }

  private playChord(chord: number[], at: number) {
    const ctx = this.ctx;
    const attack = 3.5;
    const hold = CHORD_SECONDS - 1;
    const release = 5;
    chord.forEach((m, i) => {
      const bass = i === 0;
      const g = gain(ctx);
      const peak = bass ? 0.11 : 0.045;
      g.gain.setValueAtTime(1e-4, at);
      g.gain.exponentialRampToValueAtTime(peak, at + attack);
      g.gain.setValueAtTime(peak, at + hold);
      g.gain.exponentialRampToValueAtTime(1e-4, at + hold + release);
      g.connect(bass ? this.pad : this.padLp);
      // Two slightly detuned pipes per note: the slow beating is the organ's shimmer.
      for (const cents of bass ? [0] : [-4, 5]) {
        const o = ctx.createOscillator();
        if (bass) o.type = "sine";
        else o.setPeriodicWave(this.organ);
        o.frequency.value = hz(m);
        o.detune.value = cents;
        o.connect(g);
        o.start(at);
        o.stop(at + hold + release + 0.1);
      }
    });
  }

  /** A short lift: the music leans in (capture, touchdown). */
  swell(amount = 0.25) {
    this.intensity = Math.min(1, this.intensity + amount);
  }

  /** Mission complete: a bright D major (add9) chord blooms over the pad. */
  resolve() {
    const t = this.ctx.currentTime;
    [50, 57, 62, 66, 69, 76].forEach((m, i) => {
      const g = gain(this.ctx);
      perc(g.gain, t + i * 0.09, 0.05, 0.6, 4.5);
      g.connect(this.hall);
      g.connect(this.out);
      const o = this.ctx.createOscillator();
      o.setPeriodicWave(this.organ);
      o.frequency.value = hz(m);
      o.connect(g);
      o.start(t + i * 0.09);
      o.stop(t + 6);
    });
    this.target = 0.3;
  }

  /** Mission failed: a low, unresolved cluster that sinks away. */
  sink() {
    const t = this.ctx.currentTime;
    for (const m of [38, 39, 45]) {
      const o = this.ctx.createOscillator();
      o.setPeriodicWave(this.organ);
      o.frequency.setValueAtTime(hz(m), t);
      o.frequency.exponentialRampToValueAtTime(hz(m) * 0.94, t + 4);
      const g = gain(this.ctx);
      perc(g.gain, t, 0.06, 0.3, 4);
      o.connect(g);
      g.connect(this.out);
      g.connect(this.hall);
      o.start(t);
      o.stop(t + 4.5);
    }
    this.target = 0.2;
  }
}

/**
 * The cockpit's own sounds: room tone (air recycler, fans, mains hum), random
 * telemetry blips, and the frame creaking. Quiet, but without it the cockpit
 * sounds like a vacuum, which is correct physics and bad drama.
 */
export class Ambience {
  private out: GainNode;
  private groanGain: GainNode;
  private groanOscs: OscillatorNode[] = [];
  private nextBlip = 3;
  private nextCreak = 6;
  private clock = 0;

  constructor(private ctx: BaseAudioContext, private bus: AudioNode) {
    this.out = gain(ctx, 0);
    this.out.connect(bus);

    const air = gain(ctx, 0.05);
    noise(ctx, "pink").connect(filter(ctx, "lowpass", 900)).connect(air).connect(this.out);
    // Fan: a resonant band of brown noise, slowly breathing.
    const fan = gain(ctx, 0.022);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const depth = gain(ctx, 0.01);
    lfo.connect(depth).connect(fan.gain);
    lfo.start();
    noise(ctx, "brown").connect(filter(ctx, "bandpass", 180, 3)).connect(fan).connect(this.out);
    for (const [f, a] of [[50, 0.005], [100, 0.004], [150, 0.002]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = gain(ctx, a);
      o.connect(g).connect(this.out);
      o.start();
    }

    // The structure under load: two detuned saws, heavily low-passed.
    this.groanGain = gain(ctx);
    const groanLp = filter(ctx, "lowpass", 150, 2);
    for (const f of [41, 41.6]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.connect(groanLp);
      o.start();
      this.groanOscs.push(o);
    }
    groanLp.connect(this.groanGain).connect(this.out);
  }

  update(dt: number, on: boolean, stress: number, listener: "cockpit" | "station" | "outside" = "cockpit") {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(listener === "outside" ? 0 : on ? (listener === "station" ? 1.35 : 1) : 0.35, t, 0.6);
    this.groanGain.gain.setTargetAtTime(on ? Math.min(1, stress) * 0.07 : 0, t, 0.3);
    for (const o of this.groanOscs) o.frequency.setTargetAtTime(38 + stress * 10, t, 0.6);
    if (!on || listener !== "cockpit") return;
    this.clock += dt;
    if (this.clock > this.nextBlip) {
      this.blips();
      this.nextBlip = this.clock + 4 + Math.random() * 9;
    }
    // Creaks come more often the harder the frame is worked.
    if (this.clock > this.nextCreak) {
      this.creak(0.3 + stress * 0.7, (Math.random() - 0.5) * 1.2);
      this.nextCreak = this.clock + (14 + Math.random() * 14) / (1 + stress * 6);
    }
  }

  /** Telemetry: 2–4 soft pips, like a computer quietly talking to itself. */
  private blips() {
    const t = this.ctx.currentTime;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 1.4;
    pan.connect(this.bus);
    const n = 2 + Math.floor(Math.random() * 3);
    const base = 1600 + Math.random() * 1400;
    for (let i = 0; i < n; i++) tone(this.ctx, pan, t + i * 0.07, base * (Math.random() < 0.5 ? 1 : 1.5), 0.04, 0.012, "sine", 0.003);
  }

  /**
   * A creak is stick-slip friction: a train of tiny clicks whose spacing
   * speeds up and slows down, ringing a resonance in the metal. Built as a
   * one-off buffer of impulses, played through a narrow band-pass.
   */
  creak(strength: number, pan = 0) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dur = 0.35 + Math.random() * 0.5;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let pos = 0;
    let gap = 0.03;
    while (pos < len) {
      const env = Math.sin((Math.PI * pos) / len);
      d[pos] = (Math.random() * 0.5 + 0.5) * env;
      gap = Math.max(0.004, Math.min(0.045, gap * (0.82 + Math.random() * 0.4)));
      pos += Math.floor(gap * ctx.sampleRate);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = filter(ctx, "bandpass", 280 + Math.random() * 600, 9);
    const g = gain(ctx, strength * 1.6);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(bp).connect(g).connect(p).connect(this.bus);
    src.start(t);
  }
}
