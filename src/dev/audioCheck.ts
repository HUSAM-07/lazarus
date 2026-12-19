import { PerspectiveCamera, Vector3 } from "three";
import { Sound, type SoundFrame } from "../audio/sound";
import type { DockReadout, LandReadout } from "../game/readouts";

/**
 * Dev only (?audiocheck): render every sound offline, faster than real time,
 * through the real mixer, and measure it. Returns peak / RMS / clipping /
 * NaN per scenario, WAV files, and one PNG sheet of waveforms + spectrograms.
 * The point: a sound you can't hear can still be checked for level, balance,
 * clipping and frequency content.
 */

const RATE = 44100;

interface Scenario {
  name: string;
  seconds: number;
  volumes?: { sfx?: number; music?: number };
  /** Called once at t = 0. */
  start?(s: Sound): void;
  /** Called every 1/30 s of render time, with a base frame to modify. */
  step?(s: Sound, t: number, f: SoundFrame): void;
}

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

function baseFrame(): SoundFrame {
  return {
    dt: 1 / 30, mode: "flying", active: true, vehicle: "lazarus",
    rcs: false, throttle: 0, boosting: false, manoeuvre: 0,
    rcsLinear: v(), rcsAngular: v(), turnRate: 0, rcsFuel: 1, mainFuel: 1, gear: 0, gearTarget: 0,
    deploy: 1, overheated: false, hull: 100, nearest: Infinity, speed: 0, mission: true,
  };
}

function dock(range: number, ok: boolean, docked = false, decay = Infinity, spin = 24): DockReadout {
  return {
    kind: "dock", range, closing: 0.5, lateralX: 0, lateralY: 0, angle: 1, spinDelta: 0, stationSpin: spin, clock: 0,
    relVelocity: v(), checks: { lateral: ok, angle: ok, closing: ok, spin: ok, clock: ok }, docked, decay,
  };
}

function land(alt: number): LandReadout {
  return { kind: "land", alt, vs: 1, hs: 0, tilt: 0, gear: true, dist: 0, relVelocity: v(), checks: { vs: true, hs: true, tilt: true, gear: true, pad: true, slope: true }, landed: false, slope: 0, padRequired: true };
}

const SFX_ONLY = { music: 0 };

const SCENARIOS: Scenario[] = [
  { name: "ui: hover, click, back, launch", seconds: 2.4, volumes: SFX_ONLY, start: (s) => s.ui("hover"),
    step: (s, t) => { if (near(t, 0.3)) s.ui("click"); if (near(t, 0.7)) s.ui("back"); if (near(t, 1.1)) s.launch(); } },
  { name: "objective chimes 0..5, success", seconds: 4, volumes: SFX_ONLY,
    step: (s, t) => { for (let i = 0; i < 6; i++) if (near(t, i * 0.3)) s.chime(i); if (near(t, 2)) s.success(); } },
  { name: "lasers ×8 (alternating guns)", seconds: 1.6, volumes: SFX_ONLY,
    step: (s, t) => { for (let i = 0; i < 8; i++) if (near(t, i * 0.12)) s.cannon(); } },
  { name: "rock explosion: 60 m right, then 900 m", seconds: 4.5, volumes: SFX_ONLY,
    step: (s, t) => { if (near(t, 0)) s.explosion(v(60, 0, -20)); if (near(t, 2.2)) s.explosion(v(-200, 0, -880)); } },
  { name: "hull impacts 8, 20, 45 m/s", seconds: 4, volumes: SFX_ONLY,
    step: (s, t) => { if (near(t, 0)) s.impact(8); if (near(t, 1.2)) s.impact(20); if (near(t, 2.4)) s.impact(45); } },
  { name: "lazarus engine: idle → cruise → boost → off", seconds: 8, volumes: SFX_ONLY,
    step: (_s, t, f) => { f.throttle = t < 1.5 ? 0.05 : t < 4 ? Math.min(0.7, (t - 1.5) / 1.5) : 1; f.boosting = t > 4 && t < 6.5; if (t > 6.5) f.mode = "paused"; f.manoeuvre = t > 2 && t < 3 ? 1 : 0; } },
  { name: "lazarus: wings fold + deploy, overheat, cooled", seconds: 5, volumes: SFX_ONLY,
    step: (_s, t, f) => { f.deploy = t < 0.3 ? 1 : t < 1.0 ? 1 - (t - 0.3) / 0.7 : t < 1.6 ? 0 : Math.min(1, (t - 1.6) / 0.7); f.overheated = t > 2.8 && t < 4.3; } },
  { name: "ranger RCS taps (x, y, yaw, roll) + hover + main", seconds: 6, volumes: SFX_ONLY,
    step: (_s, t, f) => {
      f.vehicle = "ranger";
      const tap = (a: number) => t > a && t < a + 0.18;
      f.rcsLinear.set(tap(0.2) ? 1 : tap(0.6) ? -1 : 0, tap(1.0) || (t > 2.6 && t < 4) ? 1 : 0, 0);
      f.rcsAngular.set(0, tap(1.4) ? 1 : tap(1.8) ? -1 : 0, tap(2.2) ? 0.25 : 0);
      f.boosting = t > 4.2 && t < 5.6; f.throttle = f.boosting ? 1 : 0.1;
    } },
  { name: "ranger gear down → lock", seconds: 2.5, volumes: SFX_ONLY,
    step: (_s, t, f) => { f.vehicle = "ranger"; f.gearTarget = 1; f.gear = Math.min(1, 1 - Math.exp(-2.5 * t)); } },
  { name: "docking pings 90 → 0 m (bad, then good)", seconds: 9, volumes: SFX_ONLY,
    step: (_s, t, f) => { f.vehicle = "ranger"; f.readout = dock(90 - t * 10, t > 4.5); } },
  { name: "docking: contact, capture, then stack groan", seconds: 7, volumes: SFX_ONLY,
    step: (s, t, f) => { f.vehicle = "ranger"; if (near(t, 0)) s.event("contact"); if (near(t, 1.2)) s.event("capture"); f.readout = dock(0, true, t > 1.2, Infinity, t > 1.2 ? 24 - (t - 1.2) * 3 : 24); } },
  { name: "orbit decay klaxon", seconds: 4, volumes: SFX_ONLY,
    step: (_s, _t, f) => { f.vehicle = "ranger"; f.readout = dock(200, false, false, 12); } },
  { name: "landing: regolith hiss → touchdown", seconds: 5, volumes: SFX_ONLY,
    step: (s, t, f) => { f.vehicle = "ranger"; f.rcsLinear.set(0, t < 3.5 ? 0.8 : 0, 0); f.readout = land(Math.max(0, 40 - t * 11)); if (near(t, 3.6)) s.event("touchdown"); } },
  { name: "near-miss whoosh at 180 m/s", seconds: 2, volumes: SFX_ONLY,
    step: (_s, t, f) => { f.speed = 180; f.nearest = t < 0.2 ? 80 : 20; } },
  { name: "cockpit ambience (stress 0.8)", seconds: 12, volumes: SFX_ONLY,
    step: (_s, _t, f) => { f.turnRate = 2; } },
  { name: "score: calm (0.3) → tense (0.95)", seconds: 40, volumes: { sfx: 0 },
    step: (_s, t, f) => { f.mode = t < 15 ? "menu" : "flying"; f.vehicle = "ranger"; f.readout = t < 15 ? undefined : dock(Math.max(0, 160 - (t - 15) * 9), true); } },
  { name: "STRESS: boost + guns + blasts + impacts + music", seconds: 5,
    start: (s) => s.explosion(v(10, 0, -30)),
    step: (s, t, f) => {
      f.throttle = 1; f.boosting = true;
      if (Math.round(t * 30) % 3 === 0) s.cannon();
      if (near(t, 1)) s.impact(45);
      if (near(t, 1.05)) s.explosion(v(-5, 0, -10));
      if (near(t, 2.5)) s.event("capture");
      if (near(t, 2.6)) s.impact(40);
    } },
];

let stepT = 0;
const near = (t: number, at: number) => at >= stepT && at < stepT + 1 / 30 && Math.abs(t - stepT) < 1e-6;

async function render(sc: Scenario) {
  const ctx = new OfflineAudioContext(2, Math.ceil(sc.seconds * RATE), RATE);
  const s = new Sound();
  const cam = new PerspectiveCamera();
  cam.position.set(0, 0, 0);
  s.listen(cam);
  s.setVolumes({ master: 1, sfx: sc.volumes?.sfx ?? 1, music: sc.volumes?.music ?? 1 });
  s.build(ctx);
  const frames = Math.floor(sc.seconds * 30);
  for (let i = 0; i < frames; i++) {
    const t = i / 30;
    void ctx.suspend(t).then(() => {
      stepT = t;
      if (i === 0) sc.start?.(s);
      const f = baseFrame();
      sc.step?.(s, t, f);
      s.frame(f);
      void ctx.resume();
    });
  }
  return ctx.startRendering();
}

function stats(buf: AudioBuffer) {
  let peak = 0, sum = 0, clip = 0, nan = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    for (const x of buf.getChannelData(c)) {
      if (Number.isNaN(x)) { nan++; continue; }
      const a = Math.abs(x);
      if (a > peak) peak = a;
      if (a >= 0.999) clip++;
      sum += x * x;
      n++;
    }
  }
  const db = (x: number) => (x > 0 ? Math.round(20 * Math.log10(x) * 10) / 10 : -Infinity);
  // Stereo balance: RMS(L) vs RMS(R) in dB.
  const ch = (c: number) => Math.sqrt(buf.getChannelData(c).reduce((s, x) => s + x * x, 0) / buf.length);
  return { peak: db(peak), rms: db(Math.sqrt(sum / Math.max(1, n))), clip, nan, lr: db(ch(0) / Math.max(1e-9, ch(1))) };
}

function wav(buf: AudioBuffer): string {
  const n = buf.length, chs = buf.numberOfChannels;
  const out = new DataView(new ArrayBuffer(44 + n * chs * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); out.setUint32(4, 36 + n * chs * 2, true); str(8, "WAVEfmt ");
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, chs, true);
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * chs * 2, true); out.setUint16(32, chs * 2, true); out.setUint16(34, 16, true);
  str(36, "data"); out.setUint32(40, n * chs * 2, true);
  const data = [...Array(chs)].map((_, c) => buf.getChannelData(c));
  for (let i = 0; i < n; i++) for (let c = 0; c < chs; c++) out.setInt16(44 + (i * chs + c) * 2, Math.max(-1, Math.min(1, data[c][i])) * 32767, true);
  let bin = "";
  const bytes = new Uint8Array(out.buffer);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** In-place radix-2 FFT magnitude of `re` (length power of two). */
function fftMag(re: Float32Array): Float32Array {
  const n = re.length;
  const im = new Float32Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
        const a = i + k, b = a + len / 2;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
  const mag = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

/** One row of the sheet: label, waveform (L up, R down), and a log-frequency spectrogram. */
function drawRow(g: CanvasRenderingContext2D, y: number, w: number, label: string, st: ReturnType<typeof stats>, buf: AudioBuffer) {
  const H = 150, WAVE = 50;
  g.fillStyle = "#0b0d12"; g.fillRect(0, y, w, H);
  g.fillStyle = "#e8ecf2"; g.font = "13px monospace";
  g.fillText(`${label}   peak ${st.peak} dBFS · rms ${st.rms} · L/R ${st.lr} dB${st.clip ? ` · CLIP ${st.clip}` : ""}${st.nan ? ` · NaN ${st.nan}` : ""}`, 8, y + 15);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const per = Math.max(1, Math.floor(buf.length / w));
  for (let x = 0; x < w; x++) {
    let l = 0, r = 0;
    for (let i = x * per; i < (x + 1) * per && i < buf.length; i++) { l = Math.max(l, Math.abs(L[i])); r = Math.max(r, Math.abs(R[i])); }
    g.fillStyle = l > 0.99 ? "#ff5040" : "#7fb2ff"; g.fillRect(x, y + 20 + WAVE / 2 - l * WAVE / 2, 1, l * WAVE / 2);
    g.fillStyle = r > 0.99 ? "#ff5040" : "#9fd18b"; g.fillRect(x, y + 20 + WAVE / 2, 1, r * WAVE / 2);
  }
  // Spectrogram: 20 Hz – 20 kHz on a log axis, 70 dB range.
  const N = 2048, SY = y + 20 + WAVE + 4, SH = H - WAVE - 26;
  const img = g.createImageData(w, SH);
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  for (let x = 0; x < w; x++) {
    const start = Math.floor((x / w) * Math.max(0, buf.length - N));
    const frame = new Float32Array(N);
    for (let i = 0; i < N; i++) frame[i] = ((L[start + i] ?? 0) + (R[start + i] ?? 0)) * 0.5 * win[i];
    const mag = fftMag(frame);
    for (let row = 0; row < SH; row++) {
      const f = 20 * Math.pow(1000, 1 - row / SH);
      const bin = Math.min(N / 2 - 1, Math.round((f / RATE) * N));
      const db = 20 * Math.log10(mag[bin] / (N / 4) + 1e-9);
      const k = Math.max(0, Math.min(1, (db + 75) / 65));
      const o = (row * w + x) * 4;
      img.data[o] = 255 * Math.min(1, k * 1.6); img.data[o + 1] = 255 * Math.max(0, k * 1.4 - 0.4); img.data[o + 2] = 120 * (1 - k) + 60 * k; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, SY);
  g.fillStyle = "#8892a0"; g.font = "10px monospace";
  for (const f of [100, 1000, 10000]) g.fillText(`${f >= 1000 ? f / 1000 + "k" : f}`, 2, SY + SH * (1 - Math.log10(f / 20) / 3) + 3);
}

export async function audioCheck(only?: string) {
  const list = SCENARIOS.filter((s) => !only || s.name.includes(only));
  const W = 900, H = 150;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H * list.length;
  const g = canvas.getContext("2d")!;
  const results: { name: string; stats: ReturnType<typeof stats>; wav: string }[] = [];
  for (let i = 0; i < list.length; i++) {
    const buf = await render(list[i]);
    const st = stats(buf);
    drawRow(g, i * H, W, list[i].name, st, buf);
    results.push({ name: list[i].name, stats: st, wav: wav(buf) });
  }
  return { results, sheet: canvas.toDataURL("image/png") };
}
