/**
 * Procedural engine sound with the Web Audio API — no audio files.
 * Brown noise (deep rumble) → low-pass filter that opens with throttle,
 * plus a low sine hum. Browsers only allow audio after a user gesture,
 * so `start()` is called from the "Launch" click.
 */
export class EngineAudio {
  private ctx?: AudioContext;
  private filter?: BiquadFilterNode;
  private gain?: GainNode;
  private hum?: OscillatorNode;
  private master?: GainNode;
  muted = false;
  private volume = 0.8;

  start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = 0.75 * this.volume;
    this.master.connect(ctx.destination);

    // 2 seconds of looping brown noise
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;

    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 150;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0.2;
    noise.connect(this.filter).connect(this.gain).connect(this.master);
    noise.start();

    this.hum = ctx.createOscillator();
    this.hum.frequency.value = 48;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.05;
    this.hum.connect(humGain).connect(this.master);
    this.hum.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.75 * this.volume, this.ctx.currentTime, 0.05);
  }

  update(throttle: number, boosting: boolean) {
    if (!this.ctx || !this.filter || !this.gain || !this.hum) return;
    const t = this.ctx.currentTime;
    this.filter.frequency.setTargetAtTime(140 + throttle * (boosting ? 1400 : 700), t, 0.1);
    this.gain.gain.setTargetAtTime(0.18 + throttle * 0.35, t, 0.1);
    this.hum.frequency.setTargetAtTime(46 + throttle * 30, t, 0.2);
  }

  /** Plasma cannon "pew": a fast downward pitch sweep plus a click of noise. */
  laser() {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(1300 + Math.random() * 200, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.14);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(3000, t);
    f.frequency.exponentialRampToValueAtTime(400, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(f).connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  /** Rock shattering: a deep boom. */
  explosion() {
    this.impact(160);
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  /** Short filtered noise burst for collisions. */
  impact(strength: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const len = Math.floor(ctx.sampleRate * 0.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 400;
    const g = ctx.createGain();
    g.gain.value = Math.min(1, strength / 120);
    src.connect(f).connect(g).connect(this.master);
    src.start();
  }

  private hiss?: GainNode;

  /**
   * RCS thrusters: a hiss of white noise through a band-pass, faded with how
   * hard the jets are firing (0..1). Real RCS is silent in vacuum, but every
   * film (Interstellar included) lets you hear it through the hull.
   */
  rcs(level: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    if (!this.hiss) {
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 2400;
      bp.Q.value = 0.7;
      this.hiss = ctx.createGain();
      this.hiss.gain.value = 0;
      src.connect(bp).connect(this.hiss).connect(this.master);
      src.start();
    }
    this.hiss.gain.setTargetAtTime(Math.min(1, level) * 0.16, ctx.currentTime, 0.03);
  }

  /** Docking/landing one-shots, built from the same noise + tone parts. */
  event(kind: "contact" | "capture" | "latch" | "touchdown" | "warn") {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    if (kind === "contact") this.impact(14);
    else if (kind === "touchdown") {
      this.impact(10);
      this.tone(70, t, 0.5, 0.25, "sine");
    } else if (kind === "capture") {
      // Metal-on-metal clunk, then the latches ratchet shut.
      this.impact(22);
      this.tone(55, t, 0.7, 0.35, "triangle");
      for (let i = 0; i < 4; i++) this.tone(900 - i * 60, t + 0.35 + i * 0.12, 0.05, 0.12, "square");
    } else if (kind === "latch") this.tone(1200, t, 0.04, 0.1, "square");
    else this.tone(880, t, 0.12, 0.12, "square");
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master && this.ctx && !this.muted) this.master.gain.setTargetAtTime(0.75 * v, this.ctx.currentTime, 0.05);
  }

  /** A soft sine "ping" with a quick decay; the building block of UI sounds. */
  private tone(freq: number, at: number, dur: number, vol: number, type: OscillatorType = "sine") {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** Objective progress: each step climbs a pentatonic scale. */
  chime(step: number) {
    const scale = [0, 2, 4, 7, 9];
    const semis = scale[step % 5] + 12 * Math.floor(step / 5);
    const f = 523.25 * Math.pow(2, semis / 12);
    this.tone(f, 0, 0.5, 0.12);
    this.tone(f * 2, 0.04, 0.35, 0.04);
  }

  /** Mission complete: a rising major arpeggio. */
  success() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, i * 0.11, 0.9, 0.1));
  }

  /** Mission failed: two falling tones. */
  failure() {
    this.tone(220, 0, 0.6, 0.12, "triangle");
    this.tone(155, 0.25, 0.9, 0.12, "triangle");
  }

  /** Low hull warning blip. */
  alarm() {
    this.tone(880, 0, 0.12, 0.06, "square");
    this.tone(660, 0.14, 0.12, 0.06, "square");
  }
}
