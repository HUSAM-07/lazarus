import { Matrix4, Quaternion, Vector3, type Object3D } from "three";

/**
 * What a hand can do aboard, as data. Three kinds of thing:
 *
 *  - a Handhold is a bar (or an edge) a hand can close on: rails, hatch rims, rack handles;
 *  - a Control is fixed to the station and moves on one axis: switch, breaker, button, knob,
 *    crank, lever, door, drawer, latch, key, trackpad, bolt, writing pad;
 *  - a Prop is loose: it is stowed somewhere, taken, held, used, passed, let go, thrown.
 *
 * Builders describe them (plain numbers, station-local metres, +Y up, as layout.ts) and add
 * them to the one `Interactions` the station has; the hands (src/station/hands/) read nothing
 * else. Nothing here knows how a hand moves, and nothing in the hands knows what a torch is.
 *
 * Every grip is given from the thing's side: where on it, which way is free (`out`: the side
 * the hand comes from), and one more direction (`axis`) whose meaning depends on the shape.
 * Which hand, which way round, and how the fingers land are worked out from that.
 */

export type V3 = readonly [number, number, number];
export type Side = "L" | "R";

/**
 * How the hand closes (after Feix's grasp taxonomy, the few that a station needs):
 *  - wrap   power grip round a bar: `axis` along the bar, `radius` the bar's. Rails, handles, torches.
 *  - clamp  thumb on one face, fingers on the other: `axis` through the thickness, `radius` half of it. Cameras, pouches, books.
 *  - pinch  pads of thumb and index: `axis` through the thing pinched, `radius` half its thickness. Toggle bats, tabs, zips.
 *  - pen    thumb, index and middle round a shaft: `axis` along the shaft towards its working end.
 *  - turn   fingertips round a knob: `axis` is the knob's own axis (usually = out), `radius` the knob's.
 *  - press  index fingertip on `at`, coming down along −out. Buttons, keys, breakers.
 *  - flat   open palm on `at`. Doors pushed, lids, a wall to push off.
 */
export type HandShape = "wrap" | "clamp" | "pinch" | "pen" | "turn" | "press" | "flat";

export interface GripDef {
  /** To ask for it by name ("hold", "use"…). The first grip of a prop is how it is carried. */
  name?: string;
  shape: HandShape;
  /** The point of the thing the hand closes on (centre of the bar, of the bat, of the key's top). */
  at: V3;
  /** Unit: the free side, where the hand comes from. */
  out: V3;
  /** Unit: see HandShape. Not needed for press and flat. */
  axis?: V3;
  /** See HandShape (m). Default 0.017. */
  radius?: number;
  /** Only this hand. */
  hand?: Side;
  /** The hand may also come turned half round `out` (a plain bar: true by default for wrap, clamp and turn). */
  flip?: boolean;
  /** A clamp's thumb goes here (on the surface), not through the thing to meet the fingers: on the margin of a page. */
  thumb?: V3;
  /** Held exactly as given, never leaned round its axis to suit the arm (a camera's grip: the hand belongs one way on it). */
  exact?: boolean;
}

// ------------------------------------------------------------------ handholds

export interface Handhold {
  id?: string;
  /** The two ends of what can be held, centre line. */
  a: V3;
  b: V3;
  /** Of the bar (m). An edge: half its thickness. */
  radius: number;
  /** Unit: away from the wall it is on. Hands come from there. */
  out: V3;
  /** rail: fingers go right round. edge: a rim or lip, fingers hook over it (hatch frames, rack fronts). */
  kind?: "rail" | "edge";
}

// ------------------------------------------------------------------ controls

export type ControlKind = "toggle" | "breaker" | "button" | "key" | "latch" | "knob" | "crank" | "lever" | "door" | "drawer" | "trackpad" | "bolt" | "pad";

/**
 * Something fixed that moves on one axis. All of it is given for value 0; the hands carry the
 * grip (and `node`, if there is one) along as the value changes.
 *
 * With `detents`, F takes the hand there and moves it to the next detent (back again from the
 * last). Without, the hand stays on it while F is held and Q / E move it. A `spring` control
 * goes back by itself (buttons, keys): `onChange` is called at the bottom of the stroke.
 * A bolt only turns with a tool (`tool` = the prop's `kind`); a pad is written on with a pen.
 */
export interface ControlDef {
  id: string;
  kind: ControlKind;
  label: string;
  /** turn: about `axis` through `pivot` (rad). slide: along `axis` (m). */
  motion: "turn" | "slide";
  pivot: V3;
  axis: V3;
  range: readonly [number, number];
  detents?: readonly number[];
  /** Where it starts. Default: the first detent, or range[0]. */
  value?: number;
  /** Returns here when let go. */
  spring?: number;
  grip: GripDef;
  /** Moved by the hands' code with the value. Any parent; its pose when added is "value 0". */
  node?: Object3D;
  /** The value (rad or m) a second of Q / E moves it. Defaults by kind. */
  rate?: number;
  /** bolt: the kind of prop that turns it. */
  tool?: string;
  /** pad: its size (m) along `axis` (writing direction) and across, centred on grip.at. */
  size?: readonly [number, number];
  /** The prompt's text. Default: the label. */
  prompt?: string | ((c: Control) => string);
  /** A reason it can't move now ("Clear the hatchway first"), or null. */
  locked?: (c: Control) => string | null;
  /** Not there for now: no prompt, and F passes it by. */
  hidden?: (c: Control) => boolean;
  /** The value settled on another detent, reached the bottom of its stroke, or (no detents) changed. */
  onChange?: (value: number, c: Control) => void;
  /** pad: the pen's point at (u, v) in 0..1 across the pad; `down` while it marks. */
  onStroke?: (u: number, v: number, down: boolean, c: Control) => void;
}

// ------------------------------------------------------------------ props

/** What a prop is made of, for fingers (they stop on it) and for bumping about: a few primitives in its own frame. */
export type Solid =
  | { type: "sphere"; c: V3; r: number }
  | { type: "capsule"; a: V3; b: V3; r: number }
  | { type: "box"; c: V3; half: V3 };

/** light: a click that stays (torch). shutter: raised to the eye, one press (camera). write: a pen on a pad. drink: to the mouth while held. turn: a tool on a bolt. */
/** "read": held up before the eyes, face to you, while the button is down (a tablet, cue cards, a photo, a meter). */
export type UseKind = "light" | "shutter" | "write" | "drink" | "turn" | "read";

export interface PropDef {
  id: string;
  /** What it is: "torch", "camera"… Bolts ask for a tool by this. */
  kind: string;
  label: string;
  /** Its mesh; origin and axes are the prop's frame. The hands' code moves it (it is re-parented to the interactions' root). */
  node: Object3D;
  /** kg. */
  mass: number;
  solid: readonly Solid[];
  /** First: how it is carried (one for each `hand`, if they differ). Others by name; "use" is taken while it is used, if there is one. */
  grips: readonly GripDef[];
  /** Where it lives: the prop frame's pose in the station, and what holds it there. Without: it starts loose at the node's pose. */
  home?: { at: V3; quat?: readonly [number, number, number, number]; kind: "velcro" | "clip" | "bag" | "strap" };
  use?: UseKind;
  /** Where the other hand steadies it while it is raised (under a long lens). It comes when free and goes when the prop is lowered. */
  support?: GripDef;
  /** The word in the prompt for using it, instead of the use's own ("play", "eat", "read"). */
  verb?: string;
  /** Unit, prop frame: what points where you look while it is used (a torch's beam, a lens). */
  aim?: V3;
  /** Prop frame: its working end (pen point, bit of the tool, straw, switch under the thumb). */
  tip?: V3;
  /** Called when it is used: `on` for light (toggles) and drink / write / turn (while held); a shutter calls once with true. */
  onUse?: (on: boolean, p: Prop) => void;
}

// ------------------------------------------------------------------ what the station holds

export class Control {
  readonly def: ControlDef;
  value: number;
  /** A hand is on it. */
  held: Side | null = null;
  readonly pivot = new Vector3();
  readonly axis = new Vector3();
  private rest: { p: Vector3; q: Quaternion; parent: Object3D | null } | null = null;

  constructor(def: ControlDef) {
    this.def = def;
    this.value = def.value ?? def.detents?.[0] ?? def.range[0];
    this.pivot.fromArray(def.pivot);
    this.axis.fromArray(def.axis).normalize();
  }

  get prompt() {
    const p = this.def.prompt;
    return typeof p === "function" ? p(this) : p ?? this.def.label;
  }

  /** A point given for value 0 → where it is now. */
  carry(p: Vector3, value = this.value) {
    if (this.def.motion === "slide") return p.addScaledVector(this.axis, value);
    return p.sub(this.pivot).applyAxisAngle(this.axis, value).add(this.pivot);
  }
  /** A direction given for value 0 → now. */
  turn(d: Vector3, value = this.value) {
    return this.def.motion === "slide" ? d : d.applyAxisAngle(this.axis, value);
  }

  /** The next detent after the one it is on (back down from the last). */
  nextDetent() {
    const d = this.def.detents;
    if (!d?.length) return this.value;
    let at = 0;
    for (let i = 1; i < d.length; i++) if (Math.abs(d[i] - this.value) < Math.abs(d[at] - this.value)) at = i;
    return d[(at + 1) % d.length];
  }

  /** Set the value (clamped), move the node, tell the owner if `notify`. Root: the frame the numbers are in. */
  set(v: number, root: Object3D | null, notify: boolean) {
    const [lo, hi] = this.def.range;
    v = Math.max(lo, Math.min(hi, v));
    const changed = v !== this.value;
    this.value = v;
    const n = this.def.node;
    if (n && changed) {
      // The node's pose when it was first moved is "value 0", in the root's frame.
      if (!this.rest) {
        n.updateWorldMatrix(true, false);
        M1.copy(n.matrixWorld);
        if (root) root.updateWorldMatrix(true, false), M1.premultiply(M2.copy(root.matrixWorld).invert());
        this.rest = { p: new Vector3(), q: new Quaternion(), parent: n.parent };
        M1.decompose(this.rest.p, this.rest.q, S1);
      }
      const p = this.carry(P1.copy(this.rest.p)), q = Q1.copy(this.rest.q);
      if (this.def.motion === "turn") q.premultiply(Q2.setFromAxisAngle(this.axis, this.value));
      // Root frame → the node's parent's.
      const par = n.parent;
      if (par && par !== root) {
        par.updateWorldMatrix(true, false);
        M1.compose(p, q, S1.set(1, 1, 1));
        if (root) M1.premultiply(root.matrixWorld);
        M1.premultiply(M2.copy(par.matrixWorld).invert()).decompose(n.position, n.quaternion, S1);
      } else n.position.copy(p), n.quaternion.copy(q);
    }
    if (notify && changed) this.def.onChange?.(v, this);
    return changed;
  }
}

export class Prop {
  readonly def: PropDef;
  /** stowed: at home. held: in a hand. loose: adrift (the physics has it). */
  state: "stowed" | "held" | "loose";
  hand: Side | null = null;
  /** Light on, shutter down, being drunk from… */
  on = false;
  /** Pose in the station (the node is kept there). */
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  /** rad/s, station frame. */
  readonly spin = new Vector3();
  asleep = false;
  /** Radius of a ball round all of it, from its origin (m). */
  readonly reach: number;
  /** Free for whoever owns the prop (how much is left in the pouch…). */
  data: Record<string, unknown> = {};

  constructor(def: PropDef) {
    this.def = def;
    this.state = def.home ? "stowed" : "loose";
    if (def.home) {
      this.position.fromArray(def.home.at);
      if (def.home.quat) this.quaternion.fromArray(def.home.quat).normalize();
    } else this.position.copy(def.node.position), this.quaternion.copy(def.node.quaternion);
    let r = 0;
    for (const s of def.solid) {
      if (s.type === "sphere") r = Math.max(r, Math.hypot(...s.c) + s.r);
      else if (s.type === "capsule") r = Math.max(r, Math.hypot(...s.a) + s.r, Math.hypot(...s.b) + s.r);
      else r = Math.max(r, Math.hypot(Math.abs(s.c[0]) + s.half[0], Math.abs(s.c[1]) + s.half[1], Math.abs(s.c[2]) + s.half[2]));
    }
    this.reach = r || 0.05;
  }

  /** How it is carried: by the grip meant for that hand (the one it is in), if there is one. */
  grip(hand: Side | null = this.hand) {
    return this.def.grips.find((g) => g.hand && g.hand === hand) ?? this.def.grips[0];
  }
  /** Put the mesh where the prop is. */
  sync() {
    this.def.node.position.copy(this.position);
    this.def.node.quaternion.copy(this.quaternion);
  }
}

export type InteractEvent =
  | { type: "grab" | "release"; hand: Side; hold: Handhold }
  | { type: "control"; control: Control; value: number }
  | { type: "touch"; hand: Side; control: Control }
  | { type: "take" | "stow" | "drop" | "throw" | "pass"; prop: Prop }
  | { type: "use"; prop: Prop; on: boolean; control?: Control }
  | { type: "bump"; prop: Prop; speed: number };

/** Everything a hand can touch in the station. One per interior; modules add to it as they are built and remove what they unload. */
export class Interactions {
  /** Props' meshes live here; all numbers are in this object's frame (the interior's root). */
  readonly root: Object3D;
  readonly holds: Handhold[] = [];
  readonly controls: Control[] = [];
  readonly props: Prop[] = [];
  private listeners: ((e: InteractEvent) => void)[] = [];

  constructor(root: Object3D) {
    this.root = root;
  }

  addHold(...h: Handhold[]) {
    this.holds.push(...h);
  }
  addControl(def: ControlDef) {
    const c = new Control(def);
    this.controls.push(c);
    if (c.value !== 0) c.value = 0, c.set(def.value ?? def.detents?.[0] ?? def.range[0], this.root, false);
    return c;
  }
  addProp(def: PropDef) {
    const p = new Prop(def);
    this.root.add(def.node);
    p.sync();
    this.props.push(p);
    return p;
  }
  /** Take things out again (a module unloading): by id prefix, e.g. "lab:". */
  remove(prefix: string) {
    const out = <T>(list: T[], id: (x: T) => string | undefined) => {
      for (let i = list.length - 1; i >= 0; i--) if (id(list[i])?.startsWith(prefix)) list.splice(i, 1);
    };
    out(this.holds, (h) => h.id);
    out(this.controls, (c) => c.def.id);
    for (const p of this.props) if (p.def.id.startsWith(prefix)) p.def.node.removeFromParent();
    out(this.props, (p) => p.def.id);
  }
  control(id: string) {
    return this.controls.find((c) => c.def.id === id) ?? null;
  }
  prop(id: string) {
    return this.props.find((p) => p.def.id === id) ?? null;
  }

  on(fn: (e: InteractEvent) => void) {
    this.listeners.push(fn);
  }
  emit(e: InteractEvent) {
    for (const f of this.listeners) f(e);
  }
}

// ------------------------------------------------------------------ solids: distance to them (fingers, bumps)

/** Signed distance from p (the solid's own frame) to it; negative inside. */
export function solidDistance(s: Solid, x: number, y: number, z: number): number {
  if (s.type === "sphere") return Math.hypot(x - s.c[0], y - s.c[1], z - s.c[2]) - s.r;
  if (s.type === "capsule") {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], dz = s.b[2] - s.a[2], px = x - s.a[0], py = y - s.a[1], pz = z - s.a[2];
    const t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1)));
    return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - s.r;
  }
  const qx = Math.abs(x - s.c[0]) - s.half[0], qy = Math.abs(y - s.c[1]) - s.half[1], qz = Math.abs(z - s.c[2]) - s.half[2];
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
}
export function solidsDistance(list: readonly Solid[], x: number, y: number, z: number): number {
  let d = Infinity;
  for (const s of list) d = Math.min(d, solidDistance(s, x, y, z));
  return d;
}

const M1 = new Matrix4(), M2 = new Matrix4(), P1 = new Vector3(), S1 = new Vector3(), Q1 = new Quaternion(), Q2 = new Quaternion();
