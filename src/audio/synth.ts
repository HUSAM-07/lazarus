/**
 * The synth kit every sound in the game is built from. No audio files: noise
 * buffers, oscillators, filters and envelopes, generated at start-up.
 *
 * All helpers take a BaseAudioContext, so the same code can render into an
 * OfflineAudioContext (dev/audioCheck.ts uses that to measure every sound).
 */

export type NoiseColor = "white" | "pink" | "brown";

const noiseCache = new WeakMap<BaseAudioContext, Map<NoiseColor, AudioBuffer>>();

/**
 * Looping noise, 3 s long (long enough that the loop point is inaudible).
 * - white: flat spectrum (hiss, RCS gas)
 * - pink: −3 dB/octave, like most natural roar (engines, wind)
 * - brown: −6 dB/octave, a deep rumble
 */
export function noiseBuffer(ctx: BaseAudioContext, color: NoiseColor): AudioBuffer {
  let byColor = noiseCache.get(ctx);
  if (!byColor) noiseCache.set(ctx, (byColor = new Map()));
  const hit = byColor.get(color);
  if (hit) return hit;

  const len = Math.floor(ctx.sampleRate * 3);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  // Seeded so offline renders are repeatable.
  let seed = color === "white" ? 1 : color === "pink" ? 2 : 3;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  if (color === "white") for (let i = 0; i < len; i++) d[i] = rand() * 0.6;
  else if (color === "brown") {
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * rand()) / 1.02;
      d[i] = last * 3.5;
    }
  } else {
    // Paul Kellet's economy pink filter.
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = rand();
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    }
  }
  // Cross-fade the ends so the loop has no click.
  const fade = Math.floor(ctx.sampleRate * 0.05);
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    d[len - fade + i] = d[len - fade + i] * (1 - t) + d[i] * t;
  }
  byColor.set(color, buf);
  return buf;
}

/** A started noise source, optionally from a random offset so layers don't phase. */
export function noise(ctx: BaseAudioContext, color: NoiseColor, loop = true, at = ctx.currentTime): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, color);
  src.loop = loop;
  src.start(at, loop ? Math.random() * 2.5 : Math.random() * 1.5);
  return src;
}

export function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

export function gain(ctx: BaseAudioContext, value = 0): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

/**
 * Percussive envelope on a gain param: silence → peak in `attack` → exponential
 * decay to silence over `decay`. Exponential ramps can't touch 0, hence 1e-4.
 */
export function perc(p: AudioParam, t: number, peak: number, attack: number, decay: number) {
  p.cancelScheduledValues(t);
  p.setValueAtTime(1e-4, t);
  p.exponentialRampToValueAtTime(Math.max(peak, 2e-4), t + attack);
  p.exponentialRampToValueAtTime(1e-4, t + attack + decay);
}

/** Stop a one-shot source after its tail, and let it be garbage collected. */
export function stopAfter(node: AudioScheduledSourceNode, t: number) {
  node.stop(t);
}

/**
 * Modal synthesis of struck metal. Real plates and beams ring at inharmonic
 * frequencies (not 1×, 2×, 3× like a string), each decaying at its own rate;
 * that inharmonicity is what the ear hears as "metal". `size` scales pitch
 * down and ring time up: a bigger structure rings lower and longer.
 */
export function metal(ctx: BaseAudioContext, out: AudioNode, t: number, opts: { size: number; strength: number; brightness?: number; pan?: number }) {
  const { size, strength } = opts;
  const bright = opts.brightness ?? 0.5;
  const ratios = [1, 1.59, 2.14, 2.83, 3.61, 4.47, 5.27];
  const base = 190 / size;
  const panner = ctx.createStereoPanner();
  panner.pan.value = opts.pan ?? 0;
  panner.connect(out);
  for (let i = 0; i < ratios.length; i++) {
    const o = ctx.createOscillator();
    o.type = "sine";
    // ±1.5 % random detune per hit: no two clangs are identical.
    o.frequency.value = base * ratios[i] * (1 + (Math.random() - 0.5) * 0.03);
    const g = gain(ctx);
    const amp = (strength * Math.pow(bright, i * 0.45)) / (1 + i * 0.6);
    const ring = (1.6 * size) / (1 + i * 0.7);
    perc(g.gain, t, amp * 0.22, 0.002, ring);
    o.connect(g).connect(panner);
    o.start(t);
    o.stop(t + ring + 0.1);
  }
  // The strike itself: a short band of noise.
  const n = noise(ctx, "white", false, t);
  const bp = filter(ctx, "bandpass", 1800 * bright + 300, 0.9);
  const ng = gain(ctx);
  perc(ng.gain, t, strength * 0.35, 0.001, 0.05);
  n.connect(bp).connect(ng).connect(panner);
  n.stop(t + 0.15);
}

/** A low "thump": a sine whose pitch drops fast. The body of every impact. */
export function thump(ctx: BaseAudioContext, out: AudioNode, t: number, from: number, to: number, dur: number, peak: number) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur * 0.7);
  const g = gain(ctx);
  perc(g.gain, t, peak, 0.004, dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** A burst of filtered noise with a percussive envelope (hiss, crack, puff). */
export function burst(
  ctx: BaseAudioContext,
  out: AudioNode,
  t: number,
  opts: { color?: NoiseColor; type?: BiquadFilterType; freq: number; freqEnd?: number; q?: number; peak: number; attack?: number; decay: number; pan?: number },
) {
  const n = noise(ctx, opts.color ?? "white", false, t);
  const f = filter(ctx, opts.type ?? "bandpass", opts.freq, opts.q ?? 0.8);
  if (opts.freqEnd) f.frequency.exponentialRampToValueAtTime(opts.freqEnd, t + opts.decay);
  const g = gain(ctx);
  perc(g.gain, t, opts.peak, opts.attack ?? 0.003, opts.decay);
  let tail: AudioNode = g;
  if (opts.pan) {
    const p = ctx.createStereoPanner();
    p.pan.value = opts.pan;
    g.connect(p);
    tail = p;
  }
  n.connect(f).connect(g);
  tail.connect(out);
  n.stop(t + (opts.attack ?? 0.003) + opts.decay + 0.05);
}

/** A tone with a soft attack and exponential release. */
export function tone(ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, dur: number, peak: number, type: OscillatorType = "sine", attack = 0.01) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = gain(ctx);
  perc(g.gain, t, peak, attack, dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + attack + dur + 0.05);
  return o;
}

/**
 * The impulse response of a small metal hull: dense noise decaying over
 * `seconds`, with the highs dying faster than the lows (air and padding absorb
 * them), plus a few resonant modes of the frame. Stereo, decorrelated per
 * channel so the reverb sounds wide.
 */
export function hullImpulse(ctx: BaseAudioContext, seconds = 1.4): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  const modes = [87, 143, 231, 389, 612];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const env = Math.exp(-t * (4.2 / seconds) * 1.6);
      // One-pole low-pass whose cutoff falls over time: dark tail, bright start.
      const k = 0.15 + 0.8 * Math.exp(-t * 6);
      lp += k * (rand() - lp);
      let s = lp * env;
      for (let m = 0; m < modes.length; m++) s += Math.sin(2 * Math.PI * modes[m] * (1 + ch * 0.004) * t + m) * Math.exp(-t * (3 + m)) * 0.05;
      // Pre-delay: the first reflections arrive after ~8 ms.
      d[i] = t < 0.008 ? 0 : s;
    }
  }
  return buf;
}

/** Soft saturation curve for a WaveShaper: adds warm harmonics to a roar. */
export function saturationCurve(amount = 2.5): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
