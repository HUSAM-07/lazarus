import { Vector3, type Camera } from "three";
import type { Readout } from "../game/readouts";
import { Mixer } from "./mixer";
import { LazarusEngine, RangerEngine } from "./engines";
import { Ambience, Score } from "./score";
import { burst, clamp01, filter, gain, metal, noise, perc, thump, tone } from "./synth";

/**
 * Sound design, "heard through the hull": space is silent, so what you hear
 * is either conducted through the ship's frame (engines, jets, clangs, all
 * reverberating in a small metal room) or made by the cockpit itself (air,
 * telemetry, alarms). Events far from the camera are panned, quieter and
 * muffled. A slow organ score leans in as the mission gets tense.
 *
 * main.ts hands this class one snapshot of the game per frame (frame()), plus
 * one-shot calls for discrete events. Everything stateful — "the gear just
 * locked", "the guns just overheated" — is detected here by comparing
 * snapshots, so the game code doesn't have to know about sound.
 */

export type Mode = "menu" | "flying" | "paused" | "results";
export type UiSound = "hover" | "click" | "back";
export type EventSound = "contact" | "capture" | "latch" | "touchdown" | "warn";

export interface SoundFrame {
  dt: number;
  mode: Mode;
  /** Flying, controllable and alive. */
  active: boolean;
  vehicle: "lazarus" | "ranger";
  listener?: "cockpit" | "station" | "outside";
  throttle: number;
  boosting: boolean;
  /** Lazarus strafe/lift input magnitude (0..1). */
  manoeuvre: number;
  /** Flying on RCS (Ranger, or the Lazarus in landing mode). */
  rcs: boolean;
  /** RCS commands (per-axis, −1..1); zero when the jets are off. */
  rcsLinear: Vector3;
  rcsAngular: Vector3;
  /** Craft angular rate (rad/s): hard turns make the frame creak. */
  turnRate: number;
  rcsFuel: number;
  mainFuel: number;
  /** Ranger gear position (0 up, 1 down) and target. */
  gear: number;
  gearTarget: number;
  /** Lazarus weapons: wing deploy (0..1), overheated flag. */
  deploy: number;
  overheated: boolean;
  readout?: Readout;
  hull: number;
  /** Gap to the nearest rock or the surface (m) and speed (m/s): for near-miss whooshes. */
  nearest: number;
  speed: number;
  /** A mission (not free flight) is running. */
  mission: boolean;
}

const RIGHT = new Vector3();
const TO = new Vector3();

export class Sound {
  private ctx?: AudioContext;
  private mix?: Mixer;
  private lazarus?: LazarusEngine;
  private ranger?: RangerEngine;
  private score?: Score;
  private ambience?: Ambience;
  private servo?: { gain: GainNode; osc: OscillatorNode };
  private dust?: GainNode;
  private camera?: Camera;
  private volumes = { master: 0.8, sfx: 0.9, music: 0.6 };

  // Previous-frame state, for edge detection.
  private prev: Partial<SoundFrame> & { moving?: boolean } = {};
  private clock = 0;
  private nextPing = 0;
  private nextKlaxon = 0;
  private nextCaution = 0;
  private lastWhoosh = -9;
  private shot = 0;

  /** Create the audio graph. Must run inside a user gesture (browser autoplay rules). */
  start() {
    if (this.ctx) {
      if (this.ctx.state === "suspended" && !document.hidden) void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext({ latencyHint: "interactive" }));
    this.build(ctx);
    document.addEventListener("visibilitychange", () => {
      // A hidden tab gets throttled frames: rather than stutter, go silent.
      if (document.hidden) void ctx.suspend();
      else void ctx.resume();
    });
  }

  /** Build every voice on a context. Public for the offline renderer in dev/audioCheck.ts. */
  /** The effects bus, for sound sources that live elsewhere (null until the first gesture starts the audio). */
  get effects() {
    return this.ctx && this.mix ? { ctx: this.ctx, out: this.mix.sfx as AudioNode } : null;
  }

  build(ctx: BaseAudioContext) {
    const mix = (this.mix = new Mixer(ctx));
    mix.setVolumes(this.volumes);
    this.lazarus = new LazarusEngine(ctx, mix.engine);
    this.ranger = new RangerEngine(ctx, mix.engine);
    this.ambience = new Ambience(ctx, mix.ambience);
    this.score = new Score(ctx, mix.music);
    this.score.start();

    // Servo motor for wings and landing gear: a buzzy saw through a narrow band.
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = 110;
    const g = gain(ctx);
    osc.connect(filter(ctx, "bandpass", 820, 2.5)).connect(g).connect(mix.sfx);
    osc.start();
    this.servo = { gain: g, osc };

    // Regolith blasted by the jets near the ground.
    this.dust = gain(ctx);
    noise(ctx, "white").connect(filter(ctx, "lowpass", 1800)).connect(this.dust).connect(mix.sfx);
    noise(ctx, "brown").connect(filter(ctx, "lowpass", 160)).connect(this.dust);
  }

  /** The camera is the listener: one-shots in the world are panned and attenuated from it. */
  listen(camera: Camera) {
    this.camera = camera;
  }

  setVolumes(v: Partial<{ master: number; sfx: number; music: number }>) {
    Object.assign(this.volumes, v);
    this.mix?.setVolumes(this.volumes);
  }

  toggleMute() {
    this.mix?.toggleMute();
  }

  meter() {
    return this.mix?.meter() ?? { peak: -Infinity, rms: -Infinity };
  }

  private get t() {
    return this.mix!.ctx.currentTime;
  }

  // ---------------------------------------------------------------- per frame

  frame(f: SoundFrame) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = ctx.currentTime;
    const p = this.prev;
    this.clock += f.dt;
    const flying = f.mode === "flying";

    if (p.mode !== f.mode) mix.muffle(!flying);

    // Engines.
    const cabin = !f.listener || f.listener === "cockpit";
    const engineOn = cabin && flying && f.hull > 0;
    this.lazarus!.update(engineOn && f.vehicle === "lazarus", f.throttle, f.boosting && f.active, f.manoeuvre);
    // The Ranger's voice is its RCS: the Lazarus borrows the jets in landing mode, not the engine.
    const ownEngine = f.vehicle === "ranger";
    this.ranger!.update(engineOn && f.rcs, ownEngine ? f.throttle : 0, ownEngine && f.boosting && f.active, f.rcsLinear, f.rcsAngular);

    // Servo: wings deploying or gear moving.
    const moving =
      flying && (Math.abs(f.gearTarget - f.gear) > 0.02 || (f.vehicle === "lazarus" && Math.abs(f.deploy - (p.deploy ?? f.deploy)) > 1e-4));
    const servoRate = f.vehicle === "lazarus" ? Math.abs(f.deploy - (p.deploy ?? f.deploy)) / Math.max(f.dt, 1e-3) : Math.abs(f.gearTarget - f.gear) * 2.5;
    this.servo!.gain.gain.setTargetAtTime(moving ? 0.035 : 0, t, 0.05);
    this.servo!.osc.frequency.setTargetAtTime(90 + Math.min(1.5, servoRate) * 60, t, 0.1);
    if (p.moving && !moving && flying) this.lock();
    p.moving = moving;

    // Weapons heat.
    if (flying && f.overheated && !p.overheated) this.overheat();
    if (flying && !f.overheated && p.overheated) this.ready();

    // Docking and landing instruments.
    const r = f.readout;
    let intensity = f.mode === "menu" ? 0.3 : f.mission ? 0.38 : 0.25;
    let stress = clamp01(f.turnRate / 1.2) * 0.5;
    let dust = 0;
    if (flying && f.active && r?.kind === "dock") {
      if (!r.docked) {
        intensity = 0.38 + 0.5 * clamp01(1 - r.range / 160);
        if (r.range < 90 && this.clock > this.nextPing) this.ping(r);
      } else {
        intensity = 0.62;
        stress = Math.max(stress, clamp01(Math.abs(r.stationSpin) / 24) * 0.9);
      }
      if (r.decay < 45) {
        intensity = Math.max(intensity, 0.85);
        if (this.clock > this.nextKlaxon) {
          this.klaxon();
          this.nextKlaxon = this.clock + (r.decay < 15 ? 1.4 : 2.8);
        }
      }
    } else if (flying && f.active && r?.kind === "land" && !r.landed) {
      intensity = 0.4 + 0.45 * clamp01(1 - r.alt / 320);
      const jets = Math.max(f.rcsLinear.y, f.boosting ? f.throttle : 0);
      dust = jets * clamp01(1 - r.alt / 45);
    }
    if (flying && f.hull < 30) intensity = Math.max(intensity, 0.85);
    this.score!.target = intensity;
    this.score!.update(f.dt);
    this.ambience!.update(f.dt, flying, flying && cabin ? stress : 0, f.listener);
    this.dust!.gain.setTargetAtTime(dust * 0.25, t, 0.15);

    // Low propellant: a caution chime every 8 s.
    if (flying && f.active && f.rcs && (f.rcsFuel < 0.15 || (f.mainFuel < 0.12 && f.boosting)) && this.clock > this.nextCaution) {
      this.caution();
      this.nextCaution = this.clock + 8;
    }

    // Near miss: something big slid past at speed.
    if (flying && f.active && f.speed > 55 && f.nearest < 35 && (p.nearest ?? Infinity) >= 35 && this.clock - this.lastWhoosh > 0.8) {
      this.lastWhoosh = this.clock;
      this.whoosh(clamp01(f.speed / 200));
    }

    Object.assign(p, { mode: f.mode, deploy: f.deploy, overheated: f.overheated, nearest: f.nearest });
  }

  // ---------------------------------------------------------------- placement

  /** Pan (−1..1) and distance of a world point from the listener. */
  private place(at?: Vector3): { pan: number; dist: number } {
    const cam = this.camera;
    if (!at || !cam) return { pan: 0, dist: 0 };
    TO.copy(at).sub(cam.position);
    const dist = TO.length();
    RIGHT.set(1, 0, 0).applyQuaternion(cam.quaternion);
    return { pan: dist > 1e-3 ? Math.max(-0.9, Math.min(0.9, TO.dot(RIGHT) / dist)) : 0, dist };
  }

  /** A per-event output: panned, quieter and darker with distance. */
  private spot(at?: Vector3, ref = 250): AudioNode {
    const mix = this.mix!;
    const { pan, dist } = this.place(at);
    const p = mix.ctx.createStereoPanner();
    p.pan.value = pan;
    const lp = filter(mix.ctx, "lowpass", 300 + 12000 / (1 + dist / 120), 0.5);
    // Falls off faster than 1/d: distant blasts should be a dull thud at most (it is a vacuum, after all).
    const g = gain(mix.ctx, 1 / (1 + Math.pow(dist / ref, 1.6)));
    lp.connect(g).connect(p).connect(mix.sfx);
    return lp;
  }

  // ---------------------------------------------------------------- weapons

  /**
   * One cannon round, built like a film gunshot from four layers that each
   * own a slice of the spectrum, so together they hit hard without mud:
   *  - crack: 1 ms of bright noise, the transient the ear locks onto
   *  - breech: the bolt carrier slamming, as struck metal through the frame
   *  - punch: a sine diving 240 → 60 Hz in ~50 ms, the chest hit
   *  - tail: a short dark noise decay, the hull ringing after
   * ±6 % pitch per shot so a burst never machine-guns the same sample. The
   * nose guns alternate sides; turret rounds are lighter, higher and tighter:
   * nimble rather than heavy, so the two groups are told apart by ear.
   */
  cannon(kind: "nose" | "turret" = "nose", where = 0) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    const pan = ctx.createStereoPanner();
    const turret = kind === "turret";
    pan.pan.value = turret ? where * 0.25 : this.shot++ % 2 ? 0.32 : -0.32;
    pan.connect(mix.sfx);
    const p = (1 + (Math.random() - 0.5) * 0.12) * (turret ? 1.35 : 1);
    const k = turret ? 0.7 : 1;
    burst(ctx, pan, t, { type: "highpass", freq: 3600 * p, peak: 0.26 * k, attack: 0.0008, decay: 0.016 });
    burst(ctx, pan, t, { freq: 1700 * p, q: 1.1, peak: 0.16 * k, attack: 0.001, decay: 0.035 });
    metal(ctx, pan, t + 0.004, { size: turret ? 0.22 : 0.3, strength: 0.16 * k, brightness: 0.75 });
    thump(ctx, pan, t, 240 * p, 60 * p, turret ? 0.07 : 0.1, 0.42 * k);
    thump(ctx, pan, t, 95, 36, turret ? 0.1 : 0.17, turret ? 0.16 : 0.34);
    burst(ctx, pan, t + 0.01, { color: "pink", type: "lowpass", freq: 900, freqEnd: 260, peak: 0.07 * k, attack: 0.004, decay: turret ? 0.09 : 0.16 });
    // A faint plasma zip on top: it is still a sci-fi gun.
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(2200 * p, t);
    o.frequency.exponentialRampToValueAtTime(420 * p, t + 0.05);
    const g = gain(ctx);
    perc(g.gain, t, 0.035 * k, 0.002, 0.05);
    o.connect(filter(ctx, "lowpass", 5000)).connect(g).connect(pan);
    o.start(t);
    o.stop(t + 0.08);
  }

  /**
   * Missile away: the pylon's release latch, a hiss as the ejector kicks it
   * clear, then the motor lights and roars past on its side, rising in pitch
   * as it accelerates and fading as it leaves.
   */
  missileLaunch(side: number) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    const pan = ctx.createStereoPanner();
    pan.pan.value = side * 0.55;
    pan.connect(mix.sfx);
    metal(ctx, pan, t, { size: 0.9, strength: 0.45, brightness: 0.55 });
    thump(ctx, pan, t, 140, 70, 0.14, 0.35);
    burst(ctx, pan, t + 0.02, { freq: 3200, freqEnd: 1200, q: 0.8, peak: 0.08, attack: 0.01, decay: 0.25 });
    // Ignition at +0.32 s: a crack, then the roar.
    const ign = t + 0.32;
    burst(ctx, pan, ign, { type: "highpass", freq: 1800, peak: 0.28, attack: 0.002, decay: 0.08 });
    thump(ctx, pan, ign, 110, 40, 0.5, 0.55);
    const roar = noise(ctx, "brown", false, ign);
    const bp = filter(ctx, "bandpass", 220, 0.9);
    bp.frequency.setValueAtTime(220, ign);
    bp.frequency.exponentialRampToValueAtTime(900, ign + 1.6);
    const hiss = noise(ctx, "pink", false, ign);
    const hp = filter(ctx, "bandpass", 2400, 0.7);
    const g = gain(ctx);
    g.gain.setValueAtTime(1e-4, ign);
    g.gain.exponentialRampToValueAtTime(0.55, ign + 0.04);
    g.gain.exponentialRampToValueAtTime(0.18, ign + 0.7);
    g.gain.exponentialRampToValueAtTime(1e-4, ign + 2.6);
    roar.connect(bp).connect(g);
    hiss.connect(hp).connect(g);
    g.connect(pan);
    roar.stop(ign + 2.7);
    hiss.stop(ign + 2.7);
    pan.pan.setValueAtTime(side * 0.55, ign);
    pan.pan.linearRampToValueAtTime(side * 0.15, ign + 1.2);
  }

  // ------------------------------------------------------------------ EVA
  // In vacuum nothing reaches you through the air: every sound on the
  // surface is conducted through your boots and suit (low, dull, close), or
  // comes over the radio.

  private hardwareAt = -1;
  /** Close mechanical sounds in the pressurized station. Continuous travel shares a short contact budget. */
  hardware(kind: import("../station/interact").ControlKind | "impact", strength: number) {
    const m = this.mix;
    if (!m || this.t < this.hardwareAt) return;
    const t = this.t;
    const slides = kind === "drawer" || kind === "door" || kind === "lever";
    this.hardwareAt = t + (slides ? .14 : .055);
    const heavy = slides || kind === "latch" || kind === "breaker" || kind === "impact";
    thump(m.ctx, m.sfx, t, heavy ? 225 : 810, heavy ? 72 : 340, heavy ? .10 : .027, strength * (heavy ? .15 : .055));
    burst(m.ctx, m.sfx, t, { color: "pink", freq: slides ? 850 : 2450, freqEnd: slides ? 430 : 1200,
      peak: strength * (slides ? .11 : .08), attack: slides ? .02 : .002, decay: slides ? .15 : .032 });
  }

  /** A boot landing: felt through the suit more than heard. */
  footstep(strength: number) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    const s = clamp01(strength);
    thump(ctx, mix.sfx, t, 120 + Math.random() * 30, 45, 0.16, 0.22 * s);
    burst(ctx, mix.sfx, t, { color: "brown", type: "lowpass", freq: 420 + Math.random() * 120, peak: 0.12 * s, attack: 0.004, decay: 0.12 });
    burst(ctx, mix.sfx, t + 0.02, { color: "pink", type: "bandpass", freq: 1400, q: 1.2, peak: 0.02 * s, decay: 0.08 });
  }

  /** Coming down from a jump. */
  landThud(speed: number) {
    const mix = this.mix;
    if (!mix) return;
    const s = clamp01(speed / 2);
    thump(mix.ctx, mix.sfx, this.t, 95, 32, 0.3, 0.35 * s + 0.1);
    metal(mix.ctx, mix.sfx, this.t + 0.01, { size: 0.5, strength: 0.06 + 0.1 * s, brightness: 0.2 });
  }

  /** Inside the helmet: one breath in or out; effort 0..1 deepens it. */
  breath(inhale: boolean, effort: number) {
    const mix = this.mix;
    if (!mix) return;
    const e = clamp01(effort);
    const dur = inhale ? 0.9 - 0.35 * e : 1.1 - 0.4 * e;
    burst(mix.ctx, mix.sfx, this.t, {
      color: "pink",
      type: "bandpass",
      freq: inhale ? 950 : 700,
      freqEnd: inhale ? 1300 : 480,
      q: 0.9,
      peak: 0.016 + 0.03 * e,
      attack: dur * 0.4,
      decay: dur * 0.6,
    });
  }

  /**
   * Quindar tones: the beeps on every Apollo transmission — a 250 ms tone at
   * 2525 Hz keyed the transmitter on, 2475 Hz keyed it off.
   */
  quindar(on: boolean) {
    const mix = this.mix;
    if (!mix) return;
    tone(mix.ctx, mix.sfx, this.t, on ? 2525 : 2475, 0.25, 0.05, "sine", 0.005);
  }

  /** The flag staff driven into compacted regolith. */
  flagThud(n: number) {
    const mix = this.mix;
    if (!mix) return;
    thump(mix.ctx, mix.sfx, this.t, 160 - n * 15, 60, 0.12, 0.2);
    metal(mix.ctx, mix.sfx, this.t, { size: 0.25, strength: 0.12, brightness: 0.7 });
  }

  /** Ramp actuators: a long whine and the end-stop clunk. */
  rampMotor(seconds: number) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    burst(ctx, mix.sfx, t, { color: "pink", freq: 300, freqEnd: 520, q: 4, peak: 0.05, attack: 0.3, decay: seconds });
    metal(ctx, mix.sfx, t + seconds, { size: 0.9, strength: 0.25, brightness: 0.3 });
  }

  /** A missile cell's clamshell doors: an actuator whine and two latch clunks. */
  bayDoors(side: number) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    const pan = ctx.createStereoPanner();
    pan.pan.value = side * 0.5;
    pan.connect(mix.sfx);
    metal(ctx, pan, t, { size: 0.6, strength: 0.22, brightness: 0.45 });
    burst(ctx, pan, t, { freq: 900, freqEnd: 1500, q: 3, peak: 0.05, attack: 0.03, decay: 0.25 });
    metal(ctx, pan, t + 0.28, { size: 0.7, strength: 0.18, brightness: 0.35 });
  }

  /** Seeker lock: the classic rising two-tone. */
  missileLock() {
    const mix = this.mix;
    if (!mix) return;
    const t = this.t;
    tone(mix.ctx, mix.ui, t, 1175, 0.07, 0.045, "square");
    tone(mix.ctx, mix.ui, t + 0.08, 1568, 0.16, 0.045, "square");
  }

  /** A warhead: everything a rock shattering has, plus a sharper crack and a longer, deeper tail. */
  missileBlast(at?: Vector3) {
    const mix = this.mix;
    if (!mix) return;
    this.explosion(at);
    const ctx = mix.ctx;
    const t = this.t;
    const out = this.spot(at, 320);
    burst(ctx, out, t, { type: "highpass", freq: 2600, peak: 0.6, attack: 0.001, decay: 0.05 });
    thump(ctx, out, t + 0.01, 70, 22, 1.8, 1);
    burst(ctx, out, t + 0.05, { color: "brown", type: "lowpass", freq: 90, peak: 1, attack: 0.05, decay: 3.4 });
  }

  private overheat() {
    const mix = this.mix!;
    const t = this.t;
    tone(mix.ctx, mix.ui, t, 740, 0.18, 0.05, "square");
    tone(mix.ctx, mix.ui, t + 0.2, 523, 0.3, 0.05, "square");
    // Coolant venting.
    burst(mix.ctx, mix.sfx, t + 0.05, { freq: 5200, freqEnd: 1800, q: 0.6, peak: 0.16, attack: 0.04, decay: 1.6 });
  }

  private ready() {
    const mix = this.mix!;
    const t = this.t;
    tone(mix.ctx, mix.ui, t, 880, 0.12, 0.035);
    tone(mix.ctx, mix.ui, t + 0.09, 1320, 0.18, 0.035);
  }

  /** Servo reached its stop: a mechanical lock. */
  private lock() {
    const mix = this.mix!;
    const t = this.t;
    metal(mix.ctx, mix.sfx, t, { size: 0.7, strength: 0.35, brightness: 0.35 });
    thump(mix.ctx, mix.sfx, t, 120, 60, 0.12, 0.18);
  }

  // ---------------------------------------------------------------- impacts

  /** A rock shattering somewhere in the world. */
  explosion(at?: Vector3) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    const out = this.spot(at, 180);
    const near = at ? this.place(at).dist < 200 : true;
    burst(ctx, out, t, { type: "highpass", freq: 1200, peak: 0.5, attack: 0.002, decay: 0.18 });
    thump(ctx, out, t, 95, 28, 1.1, 1);
    // Body: the mid-range "crump" that makes a blast read on small speakers too.
    burst(ctx, out, t, { color: "pink", type: "bandpass", freq: 520, freqEnd: 160, q: 0.7, peak: 0.75, attack: 0.004, decay: 0.7 });
    burst(ctx, out, t, { color: "brown", type: "lowpass", freq: 140, peak: 0.9, attack: 0.02, decay: 2.2 });
    // Debris rattle: a scatter of small bright ticks over the next second.
    for (let i = 0; i < 12; i++) {
      const at2 = t + 0.08 + Math.random() * 0.9;
      burst(ctx, out, at2, { freq: 2000 + Math.random() * 3000, q: 3, peak: 0.05 * Math.random(), attack: 0.001, decay: 0.03 });
    }
    if (near) mix.duck(0.45, 0.2, 0.8);
  }

  /** The hull hit something: a clang sized by the impact speed (m/s). */
  impact(strength: number) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    const s = clamp01(strength / 40);
    metal(ctx, mix.sfx, t, { size: 1.6 + s, strength: 0.4 + s * 0.6, brightness: 0.4 });
    thump(ctx, mix.sfx, t, 90, 35, 0.5, 0.3 + s * 0.5);
    burst(ctx, mix.sfx, t, { type: "lowpass", freq: 900, color: "pink", peak: 0.2 + s * 0.3, attack: 0.003, decay: 0.4 });
    this.ambience!.creak(0.6 + s * 0.4, (Math.random() - 0.5));
    mix.duck(0.3 + s * 0.4, 0.1, 0.5);
  }

  private whoosh(amount: number) {
    const mix = this.mix!;
    const ctx = mix.ctx;
    const t = this.t;
    const n = noise(ctx, "pink", false, t);
    const bp = filter(ctx, "bandpass", 300, 1.2);
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(1600, t + 0.35);
    bp.frequency.exponentialRampToValueAtTime(250, t + 0.9);
    const g = gain(ctx);
    g.gain.setValueAtTime(1e-4, t);
    g.gain.exponentialRampToValueAtTime(0.5 * amount + 0.05, t + 0.32);
    g.gain.exponentialRampToValueAtTime(1e-4, t + 0.95);
    n.connect(bp).connect(g).connect(mix.sfx);
    n.stop(t + 1);
  }

  // ---------------------------------------------------------------- docking / landing

  /**
   * Range pings, like a parking sensor: faster as the port gets closer. A
   * clean high ping means every capture check is green; a low, beating
   * double ping means something is out of tolerance.
   */
  private ping(r: Extract<Readout, { kind: "dock" }>) {
    const mix = this.mix!;
    const t = this.t;
    const ok = r.checks.lateral && r.checks.angle && r.checks.closing && r.checks.spin && r.checks.clock;
    if (ok) tone(mix.ctx, mix.ui, t, 1320, 0.12, 0.07, "sine", 0.004);
    else {
      tone(mix.ctx, mix.ui, t, 784, 0.12, 0.05, "triangle", 0.004);
      tone(mix.ctx, mix.ui, t, 831, 0.12, 0.04, "triangle", 0.004);
    }
    this.nextPing = this.clock + 0.22 + 1.5 * clamp01(r.range / 90);
  }

  private klaxon() {
    const mix = this.mix!;
    const ctx = mix.ctx;
    const t = this.t;
    for (const [f, at] of [[392, 0], [311, 0.32]] as const) {
      const o = ctx.createOscillator();
      o.type = "square";
      o.frequency.value = f;
      const lp = filter(ctx, "lowpass", 1400);
      const g = gain(ctx);
      g.gain.setValueAtTime(1e-4, t + at);
      g.gain.exponentialRampToValueAtTime(0.07, t + at + 0.02);
      g.gain.setValueAtTime(0.07, t + at + 0.26);
      g.gain.exponentialRampToValueAtTime(1e-4, t + at + 0.3);
      o.connect(lp).connect(g).connect(mix.ui);
      o.start(t + at);
      o.stop(t + at + 0.32);
    }
  }

  private caution() {
    const mix = this.mix!;
    const t = this.t;
    tone(mix.ctx, mix.ui, t, 1046, 0.25, 0.03, "triangle");
    tone(mix.ctx, mix.ui, t + 0.18, 1046, 0.4, 0.03, "triangle");
  }

  /** Docking and landing one-shots (from the mission stages). */
  event(kind: EventSound) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    if (kind === "contact") {
      // Probe glances off the port collar.
      metal(ctx, mix.sfx, t, { size: 1.3, strength: 0.6, brightness: 0.55 });
      thump(ctx, mix.sfx, t, 110, 45, 0.3, 0.35);
      mix.duck(0.3);
    } else if (kind === "capture") {
      // Soft capture → the probe seats → four latches close in turn → hydraulics → the stack groans.
      thump(ctx, mix.sfx, t, 80, 32, 0.9, 0.75);
      metal(ctx, mix.sfx, t, { size: 3, strength: 0.9, brightness: 0.3 });
      for (let i = 0; i < 4; i++) {
        const at = t + 0.45 + i * 0.16 + Math.random() * 0.03;
        metal(ctx, mix.sfx, at, { size: 0.55, strength: 0.5, brightness: 0.6, pan: [-0.7, 0.7, 0.35, -0.35][i] });
        thump(ctx, mix.sfx, at, 200, 90, 0.08, 0.15);
      }
      burst(ctx, mix.sfx, t + 1.2, { freq: 3200, freqEnd: 900, q: 0.7, peak: 0.14, attack: 0.08, decay: 1.6 });
      setTimeout(() => this.ambience?.creak(1, -0.3), 1900);
      mix.duck(0.55, 0.4, 1.2);
      this.score!.swell(0.3);
    } else if (kind === "latch") {
      metal(ctx, mix.sfx, t, { size: 0.55, strength: 0.45, brightness: 0.6, pan: (Math.random() - 0.5) * 1.2 });
    } else if (kind === "touchdown") {
      thump(ctx, mix.sfx, t, 70, 28, 0.8, 0.8);
      metal(ctx, mix.sfx, t, { size: 2.4, strength: 0.4, brightness: 0.2 });
      burst(ctx, mix.sfx, t, { color: "brown", type: "lowpass", freq: 600, peak: 0.5, attack: 0.01, decay: 1.4 });
      setTimeout(() => this.ambience?.creak(0.7, 0.2), 350);
      mix.duck(0.45, 0.25, 0.9);
      this.score!.swell(0.2);
    } else {
      tone(ctx, mix.ui, t, 880, 0.12, 0.04, "square");
    }
  }

  // ---------------------------------------------------------------- mission & UI

  /** Objective progress: a warm pluck climbing a pentatonic scale. */
  chime(step: number) {
    const mix = this.mix;
    if (!mix) return;
    const scale = [0, 2, 4, 7, 9];
    const semis = scale[step % 5] + 12 * Math.floor(step / 5);
    const f = 587.33 * Math.pow(2, semis / 12);
    const t = this.t;
    tone(mix.ctx, mix.ui, t, f, 0.6, 0.09, "triangle", 0.005);
    tone(mix.ctx, mix.ui, t + 0.03, f * 2, 0.45, 0.035, "sine", 0.005);
    const send = gain(mix.ctx, 0.5);
    send.connect(mix.reverb);
    tone(mix.ctx, send, t, f, 0.6, 0.06, "triangle", 0.005);
  }

  success() {
    const mix = this.mix;
    if (!mix) return;
    const t = this.t;
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => tone(mix.ctx, mix.ui, t + i * 0.1, f, 1.1, 0.05, "triangle", 0.006));
    this.score!.resolve();
  }

  failure() {
    const mix = this.mix;
    if (!mix) return;
    const t = this.t;
    tone(mix.ctx, mix.ui, t, 233, 0.7, 0.06, "triangle");
    tone(mix.ctx, mix.ui, t + 0.25, 155, 1.1, 0.06, "triangle");
    this.score!.sink();
  }

  /** Low hull: master caution, two tones. */
  alarm() {
    const mix = this.mix;
    if (!mix) return;
    const t = this.t;
    tone(mix.ctx, mix.ui, t, 988, 0.12, 0.04, "square");
    tone(mix.ctx, mix.ui, t + 0.14, 740, 0.12, 0.04, "square");
  }

  /** Launch: a filtered-noise swell that rises into a low hit. */
  launch() {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    const n = noise(ctx, "pink", false, t);
    const bp = filter(ctx, "bandpass", 200, 1.4);
    bp.frequency.exponentialRampToValueAtTime(2400, t + 0.9);
    const g = gain(ctx);
    g.gain.setValueAtTime(1e-4, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.85);
    g.gain.exponentialRampToValueAtTime(1e-4, t + 1.1);
    n.connect(bp).connect(g).connect(mix.ui);
    n.stop(t + 1.2);
    thump(ctx, mix.ui, t + 0.85, 90, 32, 0.9, 0.5);
  }

  ui(kind: UiSound) {
    const mix = this.mix;
    if (!mix) return;
    const ctx = mix.ctx;
    const t = this.t;
    if (kind === "hover") tone(ctx, mix.ui, t, 2600, 0.018, 0.012, "sine", 0.001);
    else {
      const f = kind === "back" ? 520 : 880;
      burst(ctx, mix.ui, t, { type: "highpass", freq: 3000, peak: 0.05, attack: 0.001, decay: 0.01 });
      tone(ctx, mix.ui, t, f, 0.06, 0.05, "sine", 0.002);
      tone(ctx, mix.ui, t + 0.035, f * (kind === "back" ? 0.75 : 1.5), 0.08, 0.03, "sine", 0.002);
    }
  }
}
