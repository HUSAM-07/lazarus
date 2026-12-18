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

  start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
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
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.6, this.ctx.currentTime, 0.05);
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
}
