import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";
import { weathered } from "../ship/hullMaterial";
import type { RcsFlight } from "../ship/rcsFlight";
import type { MoonShape } from "../world/moon";
import type { Stage, StageContext, StageEvents } from "./objectives";
import type { LandReadout } from "./readouts";

/**
 * Landing on the broken Moon. Gravity is inverse-square toward the centre
 * (2.4 m/s² at the surface: a bit more than the real Moon's 1.62, so the
 * hover jets have work to do). The Ranger's belly jets give ~5.6 m/s², so
 * you can hover — but fuel is finite.
 *
 * Touchdown is judged on the four gear feet, not the hull's bounding sphere:
 * the first foot to reach the ground decides the contact. A good landing is
 * gear down, slow vertically and sideways, and nearly level.
 */
export const LUNAR_G = 2.4;
const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);
export const TOUCHDOWN = { vs: 2.0, hs: 1.2, tilt: 10 };
const CRASH = { vs: 5, tilt: 25 };
/** Ground slope (°): the legs level the ship up to `ok`; past `tip` she slides over on contact. */
export const SLOPE = { ok: 12, tip: 22 };
export const PAD_RADIUS = 30;
const DEG = 180 / Math.PI;

/** What the landing judge needs from a craft's model: where the feet are and the gear state. */
export interface LanderModel {
  /** Foot pads in the craft's own frame (gear down). */
  readonly feet: Vector3[];
  /** 0 = up, 1 = down and locked. */
  gear: number;
  gearTarget: number;
  /** Optional: extend leg i by `metres` to reach uneven ground (see BellyHardware.reach). */
  reach?(i: number, metres: number): void;
}

export interface LandingOptions {
  /** Surface gravity (m/s²). */
  g?: number;
  /** The hull's lowest point (craft frame, y) for a gear-up contact. */
  bellyY?: number;
  /** How far inside the pad's rim the craft's centre must be to count as on it (m). */
  padMargin?: number;
  /** A gentle touchdown on bare ground also counts as landed. */
  anywhere?: boolean;
  /** Lift (Space) on the ground takes off again. */
  liftOff?: boolean;
  /** Keep the hull level with the local horizon when the stick is centred. */
  levelHold?: boolean;
}

function padTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#a9adb2"; // light concrete: reads against the grey regolith
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? "0,0,0" : "255,255,255"},${Math.random() * 0.05})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 12, 2 + Math.random() * 12);
  }
  g.strokeStyle = "#e2b23a";
  g.lineWidth = 14;
  g.beginPath();
  g.arc(256, 256, 236, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = "rgba(30,32,36,0.85)";
  g.lineWidth = 10;
  g.beginPath();
  g.arc(256, 256, 120, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "rgba(30,32,36,0.9)";
  g.font = "bold 150px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("H", 256, 262);
  for (let k = 0; k < 8; k++) {
    g.save();
    g.translate(256, 256);
    g.rotate((k * Math.PI) / 4);
    g.fillStyle = k % 2 ? "#e2b23a" : "#1b1d21";
    g.fillRect(-10, -232, 20, 40);
    g.restore();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const AMBER = new Color(4, 2.4, 0.4);
const GREEN = new Color(0.4, 4, 0.8);

/** A landing platform on stilts, levelled on uneven ground, with edge lights and a beacon. */
export class LandingPad {
  readonly root = new Group();
  /** World centre of the deck surface and its normal (local vertical). */
  readonly center = new Vector3();
  readonly up = new Vector3();
  readonly radius: number;
  private lights: Mesh[] = [];
  private beacon: Mesh;
  private beaconMat: MeshBasicMaterial;
  private lampMat!: MeshBasicMaterial;
  private wasLanded = false;

  /** `clearance`: deck height above the highest ground under it (m). */
  constructor(moon: MoonShape, dir: Vector3, { radius = PAD_RADIUS, clearance = 4 } = {}) {
    const PAD_RADIUS = (this.radius = radius);
    this.up.copy(dir).normalize();
    // Find the highest ground under the deck so no stilt pokes through it.
    const tangent = new Vector3(0, 1, 0).cross(this.up).normalize();
    const bitangent = new Vector3().crossVectors(this.up, tangent);
    let top = -Infinity;
    let low = Infinity;
    const p = new Vector3();
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (const r of [0, PAD_RADIUS * 0.6, PAD_RADIUS * 1.1]) {
        p.copy(this.up).multiplyScalar(moon.radius).addScaledVector(tangent, Math.cos(a) * r).addScaledVector(bitangent, Math.sin(a) * r).normalize();
        const h = moon.surfaceRadius(p);
        top = Math.max(top, h);
        low = Math.min(low, h);
      }
    }
    const deckR = top + clearance;
    this.center.copy(this.up).multiplyScalar(deckR);
    this.root.position.copy(this.center);
    this.root.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), this.up);

    const rt = { skipShip: false };
    const steel = weathered({ color: 0x8d939a, roughness: 0.5, metalness: 0.6 }, 0.6, "pad-steel", rt);
    const deck = new Mesh(
      new CylinderGeometry(PAD_RADIUS, PAD_RADIUS, 1.6, 48),
      // weathered() already applies the ray-traced shadow patch; wrapping again would break the shader.
      [steel, weathered({ color: 0xffffff, map: padTexture(), roughness: 0.75, metalness: 0.1 }, 0.4, "pad-deck", rt), steel],
    );
    deck.position.y = -0.8;
    this.root.add(deck);
    const legLen = deckR - low + 6;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const leg = new Mesh(new CylinderGeometry(0.9, 1.3, legLen, 10), steel);
      leg.position.set(Math.cos(a) * PAD_RADIUS * 0.8, -legLen / 2, Math.sin(a) * PAD_RADIUS * 0.8);
      this.root.add(leg);
    }
    const lampGeo = new SphereGeometry(0.45, 8, 6);
    const lampMat = (this.lampMat = new MeshBasicMaterial({ color: AMBER.clone(), toneMapped: false }));
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const m = new Mesh(lampGeo, lampMat);
      m.position.set(Math.cos(a) * (PAD_RADIUS - 0.6), 0.3, Math.sin(a) * (PAD_RADIUS - 0.6));
      this.root.add(m);
      this.lights.push(m);
    }
    // Beacon mast beside the deck, visible from kilometres away.
    const mast = new Mesh(new CylinderGeometry(0.35, 0.5, 30, 8), steel);
    mast.position.set(PAD_RADIUS + 3, 15 - 0.8, 0);
    this.root.add(mast);
    this.beaconMat = new MeshBasicMaterial({ color: new Color(8, 0.5, 0.3), toneMapped: false });
    this.beacon = new Mesh(new SphereGeometry(1.4, 12, 10), this.beaconMat);
    this.beacon.position.set(PAD_RADIUS + 3, 30, 0);
    this.root.add(this.beacon);
  }

  update(time: number, landed: boolean) {
    this.beacon.visible = time % 1.5 < 0.5;
    if (landed && this.wasLanded) return;
    this.wasLanded = landed;
    // Chasing lights spiral inward; all steady green once landed.
    const step = Math.floor(time * 12);
    this.lights.forEach((m, i) => (m.visible = landed || (i + step) % 4 === 0));
    this.lampMat.color.copy(landed ? GREEN : AMBER);
  }

  /** Is the world point over the deck (horizontal distance, metres)? */
  horizontalDistance(p: Vector3) {
    const v = p.clone().sub(this.center);
    v.addScaledVector(this.up, -v.dot(this.up));
    return v.length();
  }

  dispose() {
    this.root.removeFromParent();
  }
}

/**
 * Per-frame landing physics and judging: gravity, ground contact on the four
 * feet (deck or raw terrain), touchdown/crash rules, and the HUD readout.
 */
export class LandingSim {
  landed = false;
  settle = 0;
  /** The craft's centre is over the pad deck (as judged at touchdown). */
  onPad = false;
  readonly read: LandReadout = {
    kind: "land",
    alt: 0,
    vs: 0,
    hs: 0,
    tilt: 0,
    gear: false,
    dist: 0,
    relVelocity: new Vector3(),
    checks: { vs: false, hs: false, tilt: false, gear: false, pad: false, slope: true },
    landed: false,
    slope: 0,
    padRequired: true,
  };
  /** Ground normal under the ship (the local vertical over the pad). */
  private normal = new Vector3();
  private e1 = new Vector3();
  private e2 = new Vector3();
  private probe = new Vector3();
  /** Ground point under each foot this frame, and the feet in cyclic order (for the plane fit). */
  private contacts: Vector3[] = [];
  private cyclic: number[] | null = null;
  private heights: number[] = [];
  private lastTime = -1;
  private cooldown = 0;
  private foot = new Vector3();
  private get belly() {
    return (this._belly ??= [new Vector3(0, this.opts.bellyY, 0)]);
  }
  private _belly?: Vector3[];
  private up = new Vector3();
  private tmp = new Vector3();
  private uprightQ = new Quaternion();
  private lift = 0;
  private readonly opts: Required<LandingOptions>;

  constructor(
    readonly moon: MoonShape,
    readonly pad: LandingPad,
    readonly craft: RcsFlight,
    readonly model: LanderModel,
    readonly events: StageEvents,
    options: LandingOptions = {},
  ) {
    this.opts = { g: LUNAR_G, bellyY: -1.6, padMargin: 4, anywhere: false, liftOff: false, levelHold: false, ...options };
    this.read.padRequired = !this.opts.anywhere;
    this.bind();
  }

  /** Point the craft's gravity and brake reference at this Moon (again). */
  bind() {
    const g0 = this.opts.g;
    const R = this.moon.radius;
    this.craft.gravity = (pos, out) => {
      const r = pos.length();
      const g = g0 * (R / r) ** 2;
      return out.copy(pos).multiplyScalar(-g / r);
    };
    // B brakes to a hover (zero velocity relative to the ground).
    this.craft.reference = (out) => out.set(0, 0, 0);
    this.craft.levelHold = this.opts.levelHold;
    // Fine control's sink rate follows the radar altitude.
    this.craft.altitude = () => this.read.alt;
  }

  /**
   * Best-fit plane of the ground points under four feet: the cross product of the quad's two
   * diagonals (feet taken in cyclic order around the hull). Its normal goes to `this.normal`.
   */
  private footprintSlope(feet: Vector3[], up: Vector3) {
    if (!this.cyclic) {
      const ang = feet.map((f, i) => [Math.atan2(f.z, f.x), i] as const).sort((a, b) => a[0] - b[0]);
      this.cyclic = ang.map(([, i]) => i);
    }
    const [a, b, c, d] = this.cyclic.map((i) => this.contacts[i]);
    const n = this.normal.crossVectors(this.e1.subVectors(c, a), this.e2.subVectors(d, b)).normalize();
    if (n.dot(up) < 0) n.negate();
    return Math.acos(Math.min(1, n.dot(up))) * DEG;
  }

  /**
   * Slope of the terrain under `p` (°), from four height samples 3 m around it; the normal goes
   * to `this.normal`. Over the pad deck it's flat by construction.
   */
  private slopeAt(p: Vector3, up: Vector3, overPad: boolean) {
    if (overPad) {
      this.normal.copy(up);
      return 0;
    }
    const e1 = this.e1.crossVectors(up, Math.abs(up.y) < 0.9 ? Y_AXIS : X_AXIS).normalize();
    const e2 = this.e2.crossVectors(up, e1);
    const R = p.length();
    const h = (a: Vector3, s: number) => this.moon.surfaceRadius(this.probe.copy(up).multiplyScalar(R).addScaledVector(a, s).normalize());
    const dx = (h(e1, 3) - h(e1, -3)) / 6;
    const dy = (h(e2, 3) - h(e2, -3)) / 6;
    this.normal.copy(up).addScaledVector(e1, -dx).addScaledVector(e2, -dy).normalize();
    return Math.acos(Math.min(1, this.normal.dot(up))) * DEG;
  }

  /** Back to airborne (a new mission). */
  reset() {
    this.landed = this.read.landed = this.onPad = false;
    this.settle = this.lift = 0;
    this.craft.locked = false;
  }

  /** Ground radius under a world point: the deck if over it, else terrain. */
  private groundAt(p: Vector3, up: Vector3) {
    const overPad = this.pad.horizontalDistance(p) <= this.pad.radius;
    const terrain = this.moon.surfaceRadius(this.tmp.copy(p).normalize());
    if (overPad) {
      // Distance along the local vertical from the deck plane.
      const deckH = this.pad.center.dot(up);
      return { height: p.dot(up) - deckH, pad: true };
    }
    return { height: p.length() - terrain, pad: false };
  }

  update(ctx: StageContext) {
    if (ctx.time === this.lastTime) return;
    this.lastTime = ctx.time;
    const { craft, model, read } = this;
    const dt = ctx.dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.pad.update(ctx.time, this.landed);

    const up = this.up.copy(craft.position).normalize();
    // Lowest foot (gear down) or the belly (gear up).
    const feet = model.gear > 0.5 ? model.feet : this.belly;
    let minH = Infinity;
    let onPad = false;
    feet.forEach((f, i) => {
      this.foot.copy(f).applyQuaternion(craft.quaternion).add(craft.position);
      const g = this.groundAt(this.foot, up);
      (this.contacts[i] ??= new Vector3()).copy(this.foot).addScaledVector(up, -g.height);
      this.heights[i] = g.height;
      if (g.height < minH) {
        minH = g.height;
        onPad = g.pad;
      }
    });
    const v = craft.velocity;
    read.alt = Math.max(0, minH);
    read.vs = -v.dot(up);
    read.hs = this.tmp.copy(v).addScaledVector(up, read.vs).length();
    const craftUp = this.tmp.set(0, 1, 0).applyQuaternion(craft.quaternion);
    read.tilt = Math.acos(Math.max(-1, Math.min(1, craftUp.dot(up)))) * DEG;
    read.gear = model.gearTarget > 0.5;
    read.dist = this.pad.horizontalDistance(craft.position);
    read.relVelocity.copy(v);
    // Ground slope: the plane through the ground under the feet (what the legs will stand on),
    // or a local sample with the gear up. Only worth it near the ground.
    if (minH < 60 && feet.length >= 4) read.slope = this.footprintSlope(feet, up);
    else if (minH < 60) read.slope = this.slopeAt(craft.position, up, this.pad.horizontalDistance(craft.position) <= this.pad.radius);
    else {
      read.slope = 0;
      this.normal.copy(up);
    }
    read.checks = {
      vs: read.vs <= TOUCHDOWN.vs,
      hs: read.hs <= TOUCHDOWN.hs,
      tilt: read.tilt <= TOUCHDOWN.tilt,
      gear: model.gear > 0.95,
      pad: read.dist <= this.pad.radius - this.opts.padMargin,
      slope: read.slope <= SLOPE.ok,
    };

    if (this.landed) {
      this.settle += dt;
      // Lift-off: hold the hover jets (Space) for a moment and she unsticks.
      this.lift = craft.liftInput > 0 && this.opts.liftOff ? this.lift + dt : 0;
      if (this.lift > 0.25) {
        this.landed = read.landed = false;
        this.settle = 0;
        craft.locked = false;
        craft.velocity.copy(up).multiplyScalar(1.2);
        craft.position.addScaledVector(up, 0.3);
        this.events.toast?.("Lift-off", "Hover jets", false);
        return;
      }
      // Settle onto the ground: keep the heading, stand on the legs (level on the deck, with the
      // slope on open ground — the gear takes up to SLOPE.ok).
      const n = this.normal;
      const fwd = craft.forward(this.tmp).addScaledVector(n, -craft.forward(new Vector3()).dot(n)).normalize();
      const save = craft.quaternion.clone();
      craft.setOrientation(fwd, n);
      this.uprightQ.copy(craft.quaternion);
      craft.quaternion.copy(save).slerp(this.uprightQ, 1 - Math.exp(-3 * dt));
      craft.position.addScaledVector(up, -minH);
      craft.velocity.set(0, 0, 0);
      craft.angular.set(0, 0, 0);
      // Each leg's oleo runs out to its own patch of ground.
      if (model.reach) for (let i = 0; i < feet.length; i++) model.reach(i, this.heights[i] - minH);
      return;
    }
    if (model.reach) for (let i = 0; i < model.feet.length; i++) model.reach(i, 0);

    if (minH > 0) return;
    // ---- contact
    const vs = read.vs;
    if (model.gear < 0.5) {
      this.events.crash?.(vs > 1.5 ? "Hit the ground with the gear up." : "Landed on the belly — the hover jets are underneath it.");
      return;
    }
    if (vs > CRASH.vs || read.tilt > CRASH.tilt) {
      this.events.crash?.(vs > CRASH.vs ? `Hit the ground at ${vs.toFixed(1)} m/s. The gear collapsed.` : `Touched down ${read.tilt.toFixed(0)}° off level and tipped over.`);
      return;
    }
    if (read.slope > SLOPE.tip) {
      this.events.crash?.(`The ground slopes ${read.slope.toFixed(0)}° here. She slid and tipped over.`);
      return;
    }
    craft.position.addScaledVector(up, -minH);
    const padOk = onPad && read.checks.pad;
    const ok = read.checks.vs && read.checks.hs && read.checks.tilt && read.checks.gear && read.checks.slope && (padOk || this.opts.anywhere);
    if (ok) {
      this.landed = true;
      this.onPad = padOk;
      this.lift = 0;
      read.landed = true;
      craft.locked = true;
      craft.velocity.set(0, 0, 0);
      this.events.sound?.("touchdown");
      this.events.shake?.(0.3);
      this.events.toast?.(padOk ? "Touchdown" : "Down on the regolith", `${vs.toFixed(2)} m/s · ${padOk ? `${read.tilt.toFixed(1)}°` : `${read.slope.toFixed(0)}° slope`}${this.opts.liftOff ? " · hold Space to lift off" : ""}`, true);
      return;
    }
    // Hard or off-pad contact: the struts absorb most of it, the ship skips.
    if (vs > 0.3) {
      craft.velocity.addScaledVector(up, vs * 1.25); // restitution 0.25
      craft.velocity.multiplyScalar(0.7);
      craft.angular.multiplyScalar(0.5);
      if (this.cooldown <= 0) {
        this.cooldown = 0.8;
        this.events.sound?.("contact");
        this.events.shake?.(Math.min(0.8, vs / 6));
        this.events.damage?.(4 + vs * 5);
        const why = !read.checks.slope ? `too steep here (${read.slope.toFixed(0)}°)` : !onPad && !this.opts.anywhere ? "missed the pad" : !read.checks.vs ? "too fast" : !read.checks.hs ? "sliding sideways" : !read.checks.tilt ? "not level" : "gear not locked";
        this.events.toast?.("Bounced", why);
      }
    } else {
      // Resting on terrain off the pad: stop sinking, scrub sideways speed.
      craft.velocity.addScaledVector(up, Math.max(0, vs));
      craft.velocity.multiplyScalar(Math.exp(-3 * dt));
      if (!read.checks.slope) {
        // Too steep to stand: the feet skid downhill until you lift off.
        const downhill = this.probe.copy(this.normal).addScaledVector(up, -this.normal.dot(up));
        craft.velocity.addScaledVector(downhill, this.opts.g * 2 * dt);
        if (this.cooldown <= 0) {
          this.cooldown = 3;
          this.events.toast?.("Too steep", `${read.slope.toFixed(0)}° under the feet (12° max) · lift off and find flatter ground`);
        }
      }
    }
  }

  dispose() {
    this.craft.gravity = null;
    this.craft.reference = null;
    this.pad.dispose();
  }
}

abstract class LandStage implements Stage {
  done = false;
  failure?: string;
  constructor(
    readonly objective: string,
    protected sim: LandingSim,
  ) {}
  abstract progress(): { value: number; total: number; text: string };
  start() {}
  update(ctx: StageContext) {
    this.sim.update(ctx);
    this.check();
  }
  protected abstract check(): void;
  waypoint(out: Vector3) {
    out.copy(this.sim.pad.center);
    return true;
  }
  readout() {
    return this.sim.read;
  }
  dispose() {}
}

/** 1 — Fly to the pad and get low. */
export class Descent extends LandStage {
  progress() {
    return { value: 0, total: 2, text: `${Math.round(this.sim.read.dist)} m · alt ${Math.round(this.sim.read.alt)} m` };
  }
  protected check() {
    if (this.sim.read.dist < 260 && this.sim.read.alt < 420) {
      this.done = true;
      this.sim.events.step("Over the pad", 1);
    }
    if (this.sim.landed) this.done = true;
  }
}

/** 2 — Put it down gently, gear first. */
export class Touchdown extends LandStage {
  progress() {
    const r = this.sim.read;
    return { value: 1, total: 2, text: r.landed ? "Engines safe…" : `${r.alt.toFixed(1)} m · ${r.vs.toFixed(1)} m/s` };
  }
  protected check() {
    if (this.sim.landed && this.sim.settle > 2) {
      this.done = true;
      this.sim.events.step("The Ranger is down", 2);
    }
  }
  dispose() {
    this.sim.dispose();
  }
}
