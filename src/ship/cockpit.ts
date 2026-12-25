import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { EYES_FROM_NECK, type Suit } from "../eva/suit";
import type { Person, PersonPose } from "../person";
import type { HudState } from "../ui/hud";
import type { Craft } from "./craft";

/**
 * The Lazarus flight deck, seen from the pilot's seat.
 *
 * Modelled on the Ranger in Interstellar (and the practical hardware it borrowed from: the
 * Shuttle and Dragon decks): off-white padded panels, a wraparound instrument panel of small
 * glass screens in dark bezels, banks of guarded toggles and annunciators, a throttle under the
 * left hand and a side-stick under the right, and a see-through HUD pane on the glare shield.
 *
 * Cheap by construction: it is only built the first time you go to first person and only drawn
 * while you are there; every part with the same material is baked into one mesh (≈ 8 draw
 * calls); the six live displays are cells of one canvas, redrawn at 8 Hz, and the HUD pane is a
 * second canvas at 20 Hz. No lights: the sun and the environment map light it, the screens glow.
 *
 * Authored in metres in the eye's frame (origin at the pilot's eye, −Z ahead, +Y up); the
 * group sits at the eye in the ship's root frame.
 */

/** Live data for the displays (most of it is the HUD's own state). */
export interface CockpitData {
  hud: HudState;
  craft: Craft;
  /** Local vertical (away from the Moon) when near it, else null (the ecliptic stands in). */
  up: Vector3 | null;
  /** 0 = gear up .. 1 = down. */
  gear: number;
  /** The pilot's head turn, radians, left positive: a look back twists the torso too. */
  head: number;
  /** Mouse stick (−1..1) and the craft's thrust inputs, to move the controls. */
  stick: { x: number; y: number };
}

// Display palette: phosphor cyan on near-black, with green / amber / red for status.
const INK = "#5fd4ff";
const DIM = "rgba(95,212,255,0.35)";
const GOOD = "#78ffa8";
const WARN = "#ffb347";
const BAD = "#ff5a4a";
const FONT = "ui-monospace, Menlo, monospace";

const CELL = 256;
/** The displays' cells in the atlas (4 × 2 of 256 px). */
const CELLS = { adi: 0, nav: 1, sys: 2, alt: 3, clock: 4, arms: 5, comm: 6, rcs: 7 } as const;

type V3 = [number, number, number];

/**
 * Bags of parts by material, each placed through a stack of frames (so a switch can be put
 * "on the left console's top" without working out its world position by hand).
 */
class Builder {
  private bags = new Map<string, BufferGeometry[]>();
  private stack: Matrix4[] = [new Matrix4()];
  private m = new Matrix4();
  private q = new Quaternion();
  private e = new Euler(0, 0, 0, "YXZ");
  private v = new Vector3();
  private s = new Vector3(1, 1, 1);

  /** Enter a child frame at `pos`, turned by `rot` (yaw first, then tilt: Euler YXZ). */
  push(pos: V3, rot: V3 = [0, 0, 0]) {
    this.stack.push(this.top.clone().multiply(this.frame(pos, rot)));
    return this;
  }
  pop() {
    this.stack.pop();
    return this;
  }
  private get top() {
    return this.stack[this.stack.length - 1];
  }
  private frame(pos: V3, rot: V3) {
    this.e.set(rot[0], rot[1], rot[2], "YXZ");
    return this.m.compose(this.v.set(...pos), this.q.setFromEuler(this.e), this.s);
  }
  /** Put `geo` at `pos` / `rot` in the current frame, into material bag `mat`. */
  put(mat: string, geo: BufferGeometry, pos: V3, rot: V3 = [0, 0, 0], color?: Color) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(this.top.clone().multiply(this.frame(pos, rot)));
    if (color) {
      const n = g.getAttribute("position").count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
      g.setAttribute("color", new BufferAttribute(c, 3));
    }
    let bag = this.bags.get(mat);
    if (!bag) this.bags.set(mat, (bag = []));
    bag.push(g);
    return this;
  }
  box(mat: string, w: number, h: number, d: number, pos: V3, rot?: V3, color?: Color) {
    return this.put(mat, new BoxGeometry(w, h, d), pos, rot, color);
  }
  /** A cylinder along the frame's Y. */
  cyl(mat: string, r: number, h: number, pos: V3, rot?: V3, seg = 10, r2 = r) {
    return this.put(mat, new CylinderGeometry(r, r2, h, seg), pos, rot);
  }
  /** A rod from a to b (current frame). */
  rod(mat: string, a: V3, b: V3, r: number, seg = 8) {
    const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const geo = new CylinderGeometry(r, r, len, seg).translate(0, len / 2, 0);
    geo.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()));
    return this.put(mat, geo, a);
  }
  /** A flat display (facing +Z) showing atlas cell `cell` (or a sub-rectangle of it, in 0..1). */
  screen(mat: string, w: number, h: number, pos: V3, cell: number, sub: [number, number, number, number] = [0, 0, 1, 1]) {
    const geo = new PlaneGeometry(w, h);
    const uv = geo.getAttribute("uv") as BufferAttribute;
    const cx = cell % 4, cy = Math.floor(cell / 4);
    for (let i = 0; i < uv.count; i++) {
      const u = sub[0] + uv.getX(i) * (sub[2] - sub[0]);
      const v = sub[1] + uv.getY(i) * (sub[3] - sub[1]);
      uv.setXY(i, (cx + u) / 4, 1 - (cy + 1 - v) / 2);
    }
    return this.put(mat, geo, pos);
  }
  bake(materials: Record<string, Material>, parent: Group) {
    for (const [key, parts] of this.bags) {
      const lit = key === "lamp";
      for (const p of parts) {
        if (!lit) p.deleteAttribute("color");
        if (!p.getAttribute("uv")) p.setAttribute("uv", new BufferAttribute(new Float32Array(p.getAttribute("position").count * 2), 2));
      }
      const geo = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      const mesh = new Mesh(geo, materials[key]);
      mesh.name = `cockpit-${key}`;
      mesh.frustumCulled = false; // always around the camera when shown
      parent.add(mesh);
    }
    this.bags.clear();
  }
}

const LAMP = {
  green: new Color(0.35, 2.4, 0.9),
  amber: new Color(2.6, 1.3, 0.15),
  red: new Color(2.8, 0.25, 0.15),
  blue: new Color(0.4, 1.4, 2.8),
  off: new Color(0.08, 0.09, 0.1),
  white: new Color(2, 2, 1.8),
};

export class Cockpit {
  /** In the ship's root frame, at the pilot's eye. */
  readonly group = new Group();
  private built = false;
  private mats!: Record<string, Material>;
  private atlas!: HTMLCanvasElement;
  private atlasTex!: CanvasTexture;
  private hudCanvas!: HTMLCanvasElement;
  private hudTex!: CanvasTexture;
  private stick = new Group();
  private throttle = new Group();
  private gearLever = new Group();
  private tAtlas = 1;
  private tHud = 1;
  private time = 0;
  private env: { tex: Texture; intensity: number } | null = null;
  // Scratch for the attitude maths.
  private fwd = new Vector3();
  private right = new Vector3();
  private sup = new Vector3();
  private north = new Vector3();
  private east = new Vector3();
  private vloc = new Vector3();
  private qi = new Quaternion();
  private worldUp = new Vector3();
  /** How far the pilot's body moves so their own eyes are at the camera (suit-root frame). */
  private seatShift = new Vector3();
  /** Torso twist for a look over the shoulder (radians, left positive). */
  private twist = 0;
  private pilot: Person | null = null;
  private controls = { left: new Vector3(), right: new Vector3() };
  private seat: PersonPose = { mode: "sit", speed: 0, phase: 0, turn: 0, steer: 0, look: { yaw: 0, pitch: 0 }, controls: this.controls };
  private throttleHeight = 0;
  private stickHeight = 0;

  /** Bind the visible body to the same moving grips as the controls. */
  seatPilot(person: Person | null, dt: number, yaw: number) {
    if (this.pilot !== person) {
      if (this.pilot?.root.parent === this.group) {
        this.pilot.root.removeFromParent();
        this.pilot.setHeadVisible(true);
        this.pilot.reset();
      }
      this.pilot = person;
      if (person) {
        this.group.add(person.root);
        person.root.rotation.set(0, 0, 0);
        person.root.scale.setScalar(1);
        person.root.position.set(0, -1.68, 0);
        person.root.visible = true;
        person.setHeadVisible(false);
        person.setArms(true);
        person.reset();
        person.pose(this.seat, 0);
        const left = this.group.worldToLocal(person.bones.eyeL.getWorldPosition(this.fwd));
        const right = this.group.worldToLocal(person.bones.eyeR.getWorldPosition(this.right));
        person.root.position.sub(left.add(right).multiplyScalar(0.5));
      }
    }
    if (!person) return;
    this.seat.look.yaw = yaw;
    this.controls.left.set(0.01, this.throttleHeight, 0).applyQuaternion(this.throttle.quaternion).add(this.throttle.position).sub(person.root.position);
    this.controls.right.set(0, this.stickHeight, 0.01).applyQuaternion(this.stick.quaternion).add(this.stick.position).sub(person.root.position);
    person.pose(this.seat, dt);
    this.suit.root.visible = false;
  }

  constructor(
    eye: Vector3,
    private suit: Suit,
  ) {
    this.group.position.copy(eye);
    this.group.visible = false;
    this.group.name = "cockpit";
  }

  setEnvMap(tex: Texture, intensity = 1) {
    this.env = { tex, intensity };
    if (!this.built) return;
    for (const m of Object.values(this.mats)) {
      if (m instanceof MeshStandardMaterial) {
        m.envMap = tex;
        m.envMapIntensity = intensity;
        m.needsUpdate = true;
      }
    }
  }

  /** Shown in first person only; the first time builds it. */
  setActive(on: boolean) {
    if (on && !this.built) this.build();
    if (on !== this.group.visible) {
      this.group.visible = on;
      this.tAtlas = this.tHud = 1; // fresh displays the moment you look
    }
    if (on) this.posePilot();
  }

  get active() {
    return this.group.visible;
  }

  /**
   * The pilot's hands on the controls: left on the throttle, right on the side-stick, forearms
   * along the console tops (the seated pose has them reaching for the old panel).
   */
  private posePilot() {
    const b = this.suit.bones;
    b.shoulderL.rotation.set(0.42, 0.1, -0.34);
    b.shoulderR.rotation.set(0.42, -0.1, 0.34);
    b.elbowL.rotation.set(1.2, 0, 0);
    b.elbowR.rotation.set(1.2, 0, 0);
    b.wristL.rotation.set(-0.35, 0, 0);
    b.wristR.rotation.set(-0.35, 0, 0);
    b.pelvis.position.set(0, this.suit.dims.pelvis, 0).add(this.seatShift);
    // Past about 50° the neck has done its share: the shoulders turn too, so a look back sees
    // past your shoulder, not into your own backpack. The hands come off the controls meanwhile.
    b.spine.rotation.y = this.twist;
  }

  /**
   * Moves the pilot so their eyes are where the camera is. Otherwise the view is from a hand's
   * width above and behind their head: look down and you see your chest from overhead, look
   * back and your own shoulders are in the way.
   */
  private fitPilot() {
    this.seatShift.set(0, 0, 0);
    this.posePilot();
    const root = this.suit.root;
    (root.parent ?? root).updateMatrixWorld(true);
    this.group.updateMatrixWorld(true);
    const eyes = root.worldToLocal(this.suit.bones.neck.localToWorld(EYES_FROM_NECK.clone()));
    const camera = root.worldToLocal(this.group.localToWorld(new Vector3()));
    this.seatShift.copy(camera).sub(eyes);
    this.posePilot();
    root.updateMatrixWorld(true);
  }

  /** Where a hand grips, in the cockpit frame (after posePilot). */
  private grip(wrist: Group, out: Vector3) {
    this.suit.root.updateMatrixWorld(true);
    this.group.updateMatrixWorld(true);
    wrist.getWorldPosition(out);
    // The palm is a hand's length past the wrist, along the forearm.
    const dir = new Vector3(0, -1, 0).transformDirection(wrist.matrixWorld);
    out.addScaledVector(dir, 0.08);
    return this.group.worldToLocal(out);
  }

  private build() {
    this.built = true;
    this.fitPilot(); // the seat and consoles are sized to where the body and hands fall
    this.atlas = document.createElement("canvas");
    this.atlas.width = CELL * 4;
    this.atlas.height = CELL * 2;
    this.atlasTex = new CanvasTexture(this.atlas);
    this.atlasTex.colorSpace = SRGBColorSpace;
    this.hudCanvas = document.createElement("canvas");
    this.hudCanvas.width = 512;
    this.hudCanvas.height = 384;
    this.hudTex = new CanvasTexture(this.hudCanvas);
    this.hudTex.colorSpace = SRGBColorSpace;

    const std = (color: number, roughness: number, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness });
    this.mats = {
      trim: std(0xd3d0c8, 0.85), // padded off-white panels
      dark: std(0x24282d, 0.5, 0.35), // bezels, console tops, glare shield
      steel: std(0x9aa0a8, 0.3, 0.9), // rails, toggles, the stick's shaft
      rubber: std(0x141619, 0.95), // grips, bumpers, seams
      seat: std(0x4a5058, 0.92), // charcoal padded fabric: dark, but it still shows its shape in shadow
      label: std(0x3b4148, 0.7, 0.1), // engraved switch plates
      lamp: new MeshBasicMaterial({ vertexColors: true }),
      screen: new MeshBasicMaterial({ map: this.atlasTex, color: new Color(1.35, 1.35, 1.35) }),
      hud: new MeshBasicMaterial({ map: this.hudTex, color: new Color(1.6, 1.6, 1.6), transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }),
    };
    if (this.env) this.setEnvMap(this.env.tex, this.env.intensity);

    const k = new Builder();
    const DECK = -1.16;

    // ---- Main instrument panel: a centre section and two wings angled in toward the pilot.
    const mfd = (x: number, y: number, size: number, cell: number) => {
      // Dark bezel, the glass, and the soft-keys down both sides and along the bottom.
      k.box("dark", size + 0.05, size + 0.05, 0.03, [x, y, 0.03]);
      k.screen("screen", size, size, [x, y, 0.047], cell);
      for (let i = 0; i < 5; i++) {
        const t = (i - 2) * (size / 5.2);
        for (const s of [-1, 1]) k.box("rubber", 0.016, 0.022, 0.012, [x + s * (size / 2 + 0.013), y + t, 0.05]);
      }
      for (let i = 0; i < 4; i++) k.box("rubber", 0.026, 0.012, 0.012, [x + (i - 1.5) * (size / 4.4), y - size / 2 - 0.012, 0.05]);
    };
    const toggles = (x0: number, y: number, n: number, dx: number, lampEvery = 1, seed = 0) => {
      for (let i = 0; i < n; i++) {
        const x = x0 + i * dx;
        k.box("label", 0.026, 0.034, 0.006, [x, y, 0.004]);
        k.cyl("steel", 0.005, 0.03, [x, y + 0.008, 0.018], [-0.5, 0, 0], 6, 0.004);
        // Guard on every fourth one: the switches you must not flip by accident.
        if ((i + seed) % 4 === 3) for (const s of [-1, 1]) k.box("dark", 0.004, 0.03, 0.03, [x + s * 0.014, y, 0.017]);
        if (i % lampEvery === 0) {
          const c = (i + seed) % 7 === 5 ? LAMP.amber : (i + seed) % 3 === 0 ? LAMP.off : LAMP.green;
          k.box("lamp", 0.01, 0.006, 0.004, [x, y - 0.024, 0.008], undefined, c);
        }
      }
    };
    const knob = (x: number, y: number, r = 0.014) => {
      k.cyl("rubber", r, 0.022, [x, y, 0.012], [Math.PI / 2, 0, 0], 12);
      k.box("steel", 0.003, r * 1.4, 0.004, [x, y + r * 0.2, 0.024]);
    };

    // Centre section, raked back.
    k.push([0, -0.5, -0.8], [-0.42, 0, 0]);
    k.box("trim", 0.94, 0.5, 0.06, [0, 0, -0.03]);
    k.box("rubber", 0.95, 0.008, 0.062, [0, -0.25, -0.03]); // seam to the knee panel
    mfd(-0.225, 0.05, 0.24, CELLS.adi);
    mfd(0.225, 0.05, 0.24, CELLS.nav);
    // Master caution / warning, and a block of annunciators between the two screens.
    k.box("lamp", 0.05, 0.03, 0.012, [0, 0.19, 0.01], undefined, LAMP.amber.clone().multiplyScalar(0.45));
    k.box("lamp", 0.05, 0.03, 0.012, [0, 0.15, 0.01], undefined, LAMP.red.clone().multiplyScalar(0.25));
    for (let r = 0; r < 6; r++) {
      for (const s of [-1, 1]) {
        const c = r === 2 && s > 0 ? LAMP.amber : r === 4 && s < 0 ? LAMP.blue : r % 2 ? LAMP.off : LAMP.green;
        k.box("lamp", 0.032, 0.016, 0.008, [s * 0.019, 0.1 - r * 0.026, 0.008], undefined, c.clone().multiplyScalar(0.6));
      }
    }
    toggles(-0.36, -0.15, 9, 0.034, 1, 1);
    toggles(0.07, -0.15, 9, 0.034, 2, 4);
    for (const x of [-0.4, -0.33, 0.33, 0.4]) knob(x, -0.205);
    k.pop();

    // The wings.
    for (const s of [-1, 1]) {
      k.push([s * 0.63, -0.52, -0.6], [-0.36, -s * 0.62, 0]);
      k.box("trim", 0.42, 0.46, 0.06, [0, 0, -0.03]);
      mfd(0, 0.06, 0.2, s < 0 ? CELLS.sys : CELLS.alt);
      toggles(-0.15, -0.14, 7, 0.05, 1, s < 0 ? 2 : 6);
      knob(-0.16, 0.19, 0.012);
      knob(0.16, 0.19, 0.012);
      k.pop();
    }
    // Gear handle: the wheel-shaped knob on the left wing's inboard edge (it moves with the gear).
    this.gearLever.position.set(-0.36, -0.42, -0.73);
    this.gearLever.rotation.y = 0.62;

    // Knee panel under the centre section, down to the deck (the pilot's legs go either side).
    k.box("trim", 0.5, 0.42, 0.06, [0, DECK + 0.21, -0.9], [-0.1, 0, 0]);
    k.push([0, DECK + 0.3, -0.865], [-0.1, 0, 0]);
    k.box("dark", 0.28, 0.15, 0.02, [0, 0, 0]);
    k.screen("screen", 0.25, 0.125, [0, 0, 0.011], CELLS.comm, [0, 0.25, 1, 0.75]);
    k.pop();
    for (const s of [-1, 1]) k.box("trim", 0.32, 0.6, 0.06, [s * 0.5, DECK + 0.3, -0.75], [-0.1, -s * 0.62, 0]); // under the wings

    // ---- Glare shield over the panel, a padded bumper on its edge, and the HUD pane on it.
    // (Its top edge is the bottom of the view ahead: ~17° down, as in a fighter.)
    k.box("dark", 1.0, 0.04, 0.2, [0, -0.25, -0.8], [0.05, 0, 0]);
    for (const s of [-1, 1]) k.box("dark", 0.36, 0.04, 0.16, [s * 0.62, -0.27, -0.66], [0.05, -s * 0.62, 0]);
    k.cyl("rubber", 0.018, 0.98, [0, -0.262, -0.7], [0, 0, Math.PI / 2], 10);
    for (const s of [-1, 1]) k.rod("steel", [s * 0.12, -0.235, -0.78], [s * 0.12, -0.075, -0.8], 0.006, 6);
    k.box("steel", 0.26, 0.01, 0.024, [0, -0.232, -0.78]);
    k.push([0, -0.15, -0.795], [-0.1, 0, 0]);
    k.put("hud", new PlaneGeometry(0.24, 0.16), [0, 0, 0]);
    k.box("dark", 0.25, 0.01, 0.01, [0, 0.084, 0]);
    k.pop();

    // ---- Side consoles beside the seat, sized so the hands rest on their controls.
    const gripL = this.grip(this.suit.bones.wristL, new Vector3());
    const gripR = this.grip(this.suit.bones.wristR, new Vector3());
    const top = Math.min(gripL.y, gripR.y) - 0.15;
    for (const s of [-1, 1]) {
      const gx = s < 0 ? gripL.x : gripR.x;
      const x = gx + s * 0.02;
      const h = top - DECK;
      k.box("trim", 0.32, h, 0.95, [x, DECK + h / 2, -0.05]);
      k.box("dark", 0.33, 0.025, 0.96, [x, top + 0.012, -0.05]);
      k.box("rubber", 0.012, 0.02, 0.96, [x - s * 0.17, top + 0.01, -0.05]); // inboard edge padding
      // Switch rows along the console top, ahead of and behind the hand.
      k.push([x, top + 0.026, 0], [-Math.PI / 2, 0, 0]);
      toggles(-0.12, 0.38, 6, 0.045, 1, s < 0 ? 3 : 5);
      toggles(-0.12, 0.3, 6, 0.045, 2, s < 0 ? 0 : 2);
      toggles(-0.12, -0.32, 6, 0.045, 1, 1);
      k.screen("screen", 0.2, 0.1, [0, 0.21, 0.012], s < 0 ? CELLS.clock : CELLS.arms, [0, 0.25, 1, 0.75]);
      k.box("dark", 0.22, 0.12, 0.008, [0, 0.21, 0.004]);
      k.pop();
    }
    // Throttle: a quadrant on the left console, its lever and grip under the left hand.
    k.box("dark", 0.09, 0.03, 0.26, [gripL.x, top + 0.035, gripL.z]);
    k.box("rubber", 0.012, 0.031, 0.22, [gripL.x, top + 0.036, gripL.z]);
    this.throttle.position.set(gripL.x, top + 0.04, gripL.z);
    // Side-stick: a boot on the right console, the stick pivoting in it.
    k.cyl("rubber", 0.045, 0.05, [gripR.x, top + 0.045, gripR.z], undefined, 12, 0.06);
    this.stick.position.set(gripR.x, top + 0.06, gripR.z);
    this.buildControls(gripL.y - (top + 0.04), gripR.y - (top + 0.06));

    // ---- The tub: sidewalls, rear wall and floor closed up to the canopy sill, so every way you
    // look below the glass there is cockpit, never the inside of the hull.
    const SILL = -0.5, FRONT = -1.1, REAR = 0.95;
    const len = REAR - FRONT, mid = (REAR + FRONT) / 2;
    k.box("rubber", 1.72, 0.02, len, [0, DECK - 0.01, mid]); // floor mat
    for (let i = 0; i < 9; i++) k.box("dark", 0.5, 0.004, 0.03, [0, DECK + 0.002, FRONT + 0.45 + i * 0.16]); // heel treads
    k.box("trim", 1.78, SILL - DECK, 0.06, [0, (DECK + SILL) / 2, REAR + 0.03]); // rear wall
    for (let i = 0; i < 6; i++) k.box("rubber", 1.7, 0.008, 0.062, [0, DECK + 0.1 + i * 0.09, REAR + 0.03]);
    k.box("dark", 1.78, 0.03, 0.1, [0, SILL + 0.015, REAR + 0.02]); // rear coaming
    for (let i = 0; i < 3; i++) k.box("dark", 0.36, 0.24, 0.12, [-0.45 + i * 0.45, DECK + 0.42, REAR - 0.06]); // avionics bays
    k.put("lamp", new CylinderGeometry(0.06, 0.06, 0.4, 10), [0.66, DECK + 0.3, REAR - 0.08], undefined, new Color(0.9, 0.06, 0.04)); // fire extinguisher
    k.box("lamp", 0.1, 0.02, 0.02, [0.66, DECK + 0.53, REAR - 0.08], undefined, LAMP.off);
    // ---- Sidewalls: padded sills outboard of the consoles, ribbed, with grab handles.
    for (const s of [-1, 1]) {
      const x = s * 0.86;
      k.box("trim", 0.06, SILL - DECK, len, [x, (DECK + SILL) / 2, mid]);
      for (let i = 0; i < 6; i++) k.box("rubber", 0.062, 0.008, len, [x, DECK + 0.1 + i * 0.09, mid]);
      k.box("dark", 0.1, 0.03, len, [x, SILL + 0.015, mid]); // coaming along the top
      k.rod("steel", [x - s * 0.04, -0.56, 0.2], [x - s * 0.04, -0.56, -0.5], 0.012); // grab handle
      for (const z of [0.2, -0.5]) k.box("steel", 0.04, 0.02, 0.02, [x - s * 0.02, -0.56, z]);
      // Canopy sill rail: runs from the rear wall forward and in to meet the glare shield.
      k.rod("steel", [x, -0.47, REAR], [x, -0.47, -0.75], 0.018);
      k.rod("steel", [x, -0.48, -0.75], [s * 0.68, -0.43, -1.02], 0.018);
      // Circuit-breaker panel on the sill, low and outboard.
      k.push([x - s * 0.031, -0.78, 0.15], [0, -s * Math.PI / 2, 0]);
      k.box("dark", 0.5, 0.18, 0.01, [0, 0, 0]);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 10; c++) k.cyl("rubber", 0.007, 0.012, [-0.21 + c * 0.047, 0.055 - r * 0.055, 0.01], [Math.PI / 2, 0, 0], 6);
      k.pop();
    }

    // ---- The seat, built under the pilot: cushion just below the hips, back and headrest behind.
    const hips = this.group.worldToLocal(this.suit.bones.pelvis.getWorldPosition(new Vector3()));
    const cy = hips.y - 0.1, cz = hips.z; // cushion top, under the hips
    k.box("seat", 0.58, 0.1, 0.56, [0, cy - 0.05, cz + 0.06]);
    k.box("dark", 0.4, cy - 0.1 - DECK, 0.4, [0, (cy - 0.1 + DECK) / 2, cz + 0.06]); // pedestal
    k.box("seat", 0.56, 0.9, 0.12, [0, cy + 0.44, cz + 0.44], [0.14, 0, 0]);
    for (const s of [-1, 1]) {
      k.box("seat", 0.1, 0.62, 0.16, [s * 0.3, cy + 0.36, cz + 0.42], [0.14, 0, 0]); // bolsters
      k.box("rubber", 0.012, 0.86, 0.124, [s * 0.12, cy + 0.44, cz + 0.44], [0.14, 0, 0]); // seams
      k.box("steel", 0.03, 0.03, 0.5, [s * 0.3, DECK + 0.015, cz + 0.08]); // seat rails
    }
    k.box("seat", 0.3, 0.24, 0.1, [0, cy + 1.08, cz + 0.52], [0.14, 0, 0]); // headrest

    k.bake(this.mats, this.group);
    this.group.add(this.stick, this.throttle, this.gearLever);
  }

  /** The moving controls: their own small meshes, so they can turn. */
  private buildControls(throttleLen: number, stickLen: number) {
    const m = this.mats;
    const add = (parent: Group, geo: BufferGeometry, mat: Material, pos: V3, rot: V3 = [0, 0, 0]) => {
      const mesh = new Mesh(geo, mat);
      mesh.position.set(...pos);
      mesh.rotation.set(...rot);
      mesh.frustumCulled = false;
      parent.add(mesh);
    };
    const sl = Math.max(0.06, stickLen);
    add(this.stick, new CylinderGeometry(0.012, 0.014, sl, 8), m.steel, [0, sl / 2, 0]);
    add(this.stick, new CylinderGeometry(0.024, 0.02, 0.12, 10), m.rubber, [0, sl + 0.03, 0.01], [0.25, 0, 0]);
    add(this.stick, new BoxGeometry(0.014, 0.014, 0.01), m.label, [0, sl + 0.09, -0.008]); // trim hat
    const tl = Math.max(0.05, throttleLen);
    this.throttleHeight = tl + 0.01;
    this.stickHeight = sl + 0.03;
    add(this.throttle, new BoxGeometry(0.016, tl, 0.016), m.steel, [0, tl / 2, 0]);
    add(this.throttle, new BoxGeometry(0.06, 0.05, 0.08), m.rubber, [0.01, tl + 0.01, 0]);
    add(this.gearLever, new CylinderGeometry(0.006, 0.006, 0.1, 6), m.steel, [0, 0, 0.05], [Math.PI / 2, 0, 0]);
    add(this.gearLever, new CylinderGeometry(0.022, 0.022, 0.018, 12), m.trim, [0, 0, 0.1], [Math.PI / 2, 0, 0]);
  }

  update(dt: number, d: CockpitData) {
    if (!this.group.visible) return;
    this.time += dt;
    this.twist = Math.sign(d.head) * Math.max(0, Math.abs(d.head) - 0.9) * 0.65;
    this.posePilot();
    // The controls follow the inputs (a few degrees: these are short-throw, force-sensing).
    this.stick.rotation.set(d.stick.y * 0.22, 0, -d.stick.x * 0.22);
    this.throttle.rotation.x = -0.35 + d.hud.throttle * 0.6;
    this.gearLever.position.y = -0.42 - d.gear * 0.05;
    this.tAtlas += dt;
    this.tHud += dt;
    if (this.tAtlas >= 0.125) {
      this.tAtlas = 0;
      this.drawAtlas(d);
      this.atlasTex.needsUpdate = true;
    }
    if (this.tHud >= 0.05) {
      this.tHud = 0;
      this.drawHud(d);
      this.hudTex.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------------ the displays

  /** Pitch, roll and heading (radians) of the craft against the local vertical. */
  private attitude(d: CockpitData) {
    const q = d.craft.quaternion;
    const up = d.up ?? this.worldUp.set(0, 1, 0);
    this.fwd.set(0, 0, -1).applyQuaternion(q);
    this.right.set(1, 0, 0).applyQuaternion(q);
    this.sup.set(0, 1, 0).applyQuaternion(q);
    const pitch = Math.asin(Math.max(-1, Math.min(1, this.fwd.dot(up))));
    const roll = Math.atan2(-this.right.dot(up), this.sup.dot(up));
    // North: the Moon's axis (world +Y) laid flat on the local horizon.
    this.north.set(0, 1, 0).projectOnPlane(up);
    if (this.north.lengthSq() < 1e-6) this.north.set(0, 0, -1).projectOnPlane(up);
    this.north.normalize();
    this.east.crossVectors(this.north, up);
    const heading = Math.atan2(this.fwd.dot(this.east), this.fwd.dot(this.north));
    return { pitch, roll, heading: (heading + Math.PI * 2) % (Math.PI * 2) };
  }

  private drawAtlas(d: CockpitData) {
    const g = this.atlas.getContext("2d")!;
    const att = this.attitude(d);
    const cell = (i: number, draw: (g: CanvasRenderingContext2D) => void) => {
      g.save();
      g.translate((i % 4) * CELL, Math.floor(i / 4) * CELL);
      g.beginPath();
      g.rect(0, 0, CELL, CELL);
      g.clip();
      g.fillStyle = "#03070b";
      g.fillRect(0, 0, CELL, CELL);
      draw(g);
      // Scan-line texture and a faint vignette: these are glass screens, not stickers.
      g.fillStyle = "rgba(0,0,0,0.18)";
      for (let y = 0; y < CELL; y += 3) g.fillRect(0, y, CELL, 1);
      g.restore();
    };
    const text = (g: CanvasRenderingContext2D, s: string, x: number, y: number, size = 14, color = INK, align: CanvasTextAlign = "left") => {
      g.font = `${size}px ${FONT}`;
      g.fillStyle = color;
      g.textAlign = align;
      g.fillText(s, x, y);
    };
    const h = d.hud;

    cell(CELLS.adi, (g) => {
      // Attitude ball: sky over ground, turned by roll and slid by pitch.
      const cx = 128, cy = 124, px = 3.2; // px per degree of pitch
      g.save();
      g.beginPath();
      g.arc(cx, cy, 96, 0, Math.PI * 2);
      g.clip();
      g.translate(cx, cy);
      g.rotate(-att.roll);
      const off = (att.pitch * 180) / Math.PI * px;
      g.fillStyle = "#0b2a44";
      g.fillRect(-200, -400 + off, 400, 400);
      g.fillStyle = "#2a1c10";
      g.fillRect(-200, off, 400, 400);
      g.strokeStyle = "#e8eef2";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-200, off);
      g.lineTo(200, off);
      g.stroke();
      g.lineWidth = 1.5;
      for (let p = -90; p <= 90; p += 10) {
        if (p === 0) continue;
        const y = off - p * px;
        if (Math.abs(y) > 110) continue;
        const w = p % 20 === 0 ? 34 : 18;
        g.beginPath();
        g.moveTo(-w, y);
        g.lineTo(w, y);
        g.stroke();
        if (p % 20 === 0) text(g, `${Math.abs(p)}`, w + 6, y + 5, 12, "#e8eef2");
      }
      g.restore();
      // Roll scale and its pointer.
      g.strokeStyle = INK;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(cx, cy, 100, -Math.PI * 0.83, -Math.PI * 0.17);
      g.stroke();
      for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
        const r = (a * Math.PI) / 180 - Math.PI / 2;
        const l = a % 30 === 0 ? 10 : 6;
        g.beginPath();
        g.moveTo(cx + Math.cos(r) * 100, cy + Math.sin(r) * 100);
        g.lineTo(cx + Math.cos(r) * (100 + l), cy + Math.sin(r) * (100 + l));
        g.stroke();
      }
      const rr = -att.roll - Math.PI / 2;
      g.fillStyle = WARN;
      g.beginPath();
      g.moveTo(cx + Math.cos(rr) * 96, cy + Math.sin(rr) * 96);
      g.lineTo(cx + Math.cos(rr + 0.06) * 84, cy + Math.sin(rr + 0.06) * 84);
      g.lineTo(cx + Math.cos(rr - 0.06) * 84, cy + Math.sin(rr - 0.06) * 84);
      g.fill();
      // The fixed aircraft symbol.
      g.strokeStyle = WARN;
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(cx - 52, cy);
      g.lineTo(cx - 18, cy);
      g.lineTo(cx - 10, cy + 10);
      g.moveTo(cx + 52, cy);
      g.lineTo(cx + 18, cy);
      g.lineTo(cx + 10, cy + 10);
      g.stroke();
      g.fillStyle = WARN;
      g.fillRect(cx - 3, cy - 3, 6, 6);
      text(g, "ADI", 8, 18, 13, DIM);
      text(g, `P${((att.pitch * 180) / Math.PI).toFixed(0).padStart(4)}`, 8, 246, 13);
      text(g, `R${((att.roll * 180) / Math.PI).toFixed(0).padStart(4)}`, 248, 246, 13, INK, "right");
      text(g, `${((att.heading * 180) / Math.PI).toFixed(0).padStart(3, "0")}°`, 128, 246, 15, "#fff", "center");
    });

    cell(CELLS.nav, (g) => {
      const cx = 128, cy = 132, R = 92;
      text(g, "NAV", 8, 18, 13, DIM);
      // Compass rose, turned so the nose is up.
      g.strokeStyle = DIM;
      g.lineWidth = 1;
      for (const r of [R, R * 0.66, R * 0.33]) {
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      g.strokeStyle = INK;
      for (let a = 0; a < 360; a += 10) {
        const r = ((a * Math.PI) / 180 - att.heading) - Math.PI / 2;
        const l = a % 30 === 0 ? 10 : 5;
        g.beginPath();
        g.moveTo(cx + Math.cos(r) * R, cy + Math.sin(r) * R);
        g.lineTo(cx + Math.cos(r) * (R - l), cy + Math.sin(r) * (R - l));
        g.stroke();
        if (a % 90 === 0) text(g, "NESW"[a / 90], cx + Math.cos(r) * (R - 20), cy + Math.sin(r) * (R - 20) + 5, 13, a === 0 ? WARN : INK, "center");
      }
      // The ship at the centre, and where the waypoint lies (the HUD's own marker angle).
      g.fillStyle = "#fff";
      g.beginPath();
      g.moveTo(cx, cy - 10);
      g.lineTo(cx - 7, cy + 8);
      g.lineTo(cx + 7, cy + 8);
      g.fill();
      const wp = h.waypoint;
      if (wp) {
        const a = wp.edge ? wp.angle : Math.atan2(wp.y - innerHeight / 2, wp.x - innerWidth / 2);
        const off = wp.edge ? 1 : Math.min(1, Math.hypot(wp.x - innerWidth / 2, wp.y - innerHeight / 2) / (innerHeight / 2));
        const r = R * (0.3 + 0.7 * off);
        g.fillStyle = GOOD;
        g.beginPath();
        g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 6, 0, Math.PI * 2);
        g.fill();
        text(g, wp.dist > 9999 ? `${(wp.dist / 1000).toFixed(1)} km` : `${wp.dist.toFixed(0)} m`, 248, 246, 15, GOOD, "right");
      } else text(g, "NO WPT", 248, 246, 13, DIM, "right");
      text(g, `${h.speed.toFixed(1)} m/s`, 8, 246, 15, "#fff");
    });

    cell(CELLS.sys, (g) => {
      text(g, "SYS", 8, 18, 13, DIM);
      const aids = h.aids;
      const bar = (y: number, label: string, v: number, warnBelow = 0.25) => {
        text(g, label, 10, y + 12, 13);
        g.strokeStyle = DIM;
        g.strokeRect(70, y, 172, 14);
        g.fillStyle = v < warnBelow ? BAD : v < warnBelow * 2 ? WARN : GOOD;
        g.fillRect(72, y + 2, Math.max(0, Math.min(1, v)) * 168, 10);
      };
      bar(34, "HULL", h.hull / 100);
      bar(60, "RCS", aids ? aids.rcsFuel : 1);
      bar(86, "MAIN", aids ? aids.mainFuel : 1);
      bar(112, "HEAT", 1 - h.heat, 0.2);
      bar(138, "THR", h.throttle, -1);
      const flag = (x: number, y: number, label: string, on: boolean, color = GOOD) => {
        g.strokeStyle = on ? color : DIM;
        g.strokeRect(x, y, 74, 22);
        text(g, label, x + 37, y + 16, 13, on ? color : DIM, "center");
      };
      flag(10, 168, d.gear > 0.98 ? "GEAR DN" : d.gear < 0.02 ? "GEAR UP" : "GEAR ··", d.gear > 0.98, d.gear > 0.02 && d.gear < 0.98 ? WARN : GOOD);
      flag(91, 168, aids?.sas === "free" ? "FREE" : "RATE", !!aids);
      flag(172, 168, "FINE", !!aids?.precision);
      flag(10, 196, "BRAKE", !!aids?.braking, WARN);
      flag(91, 196, "AUTO", !!aids?.autopilot, WARN);
      flag(172, 196, h.boosting ? "BOOST" : h.weapons === "armed" ? "ARMED" : "SAFE", h.boosting || h.weapons === "armed", h.weapons === "armed" ? BAD : WARN);
      text(g, `${h.vehicle === "lazarus" ? "LAZARUS" : "RANGER"}`, 128, 246, 13, DIM, "center");
    });

    cell(CELLS.alt, (g) => {
      const r = h.readout;
      if (r && r.kind === "land") {
        text(g, "LAND", 8, 18, 13, DIM);
        text(g, r.alt < 100 ? r.alt.toFixed(1) : r.alt.toFixed(0), 200, 74, 46, "#fff", "right");
        text(g, "m", 206, 74, 14, DIM);
        // Vertical speed: a bar from zero, down while descending, green while gentle.
        g.strokeStyle = DIM;
        g.strokeRect(20, 30, 18, 200);
        g.beginPath();
        g.moveTo(14, 130);
        g.lineTo(44, 130);
        g.stroke();
        const k = Math.max(-1, Math.min(1, r.vs / 5));
        g.fillStyle = r.checks.vs ? GOOD : Math.abs(r.vs) < 4 ? WARN : BAD;
        g.fillRect(22, 130, 14, k * 98);
        text(g, `VS ${(-r.vs).toFixed(1)}`, 60, 110, 15, r.checks.vs ? GOOD : WARN);
        text(g, `DRIFT ${r.hs.toFixed(1)}`, 60, 136, 15, r.checks.hs ? GOOD : WARN);
        text(g, `TILT ${r.tilt.toFixed(0)}°`, 60, 162, 15, r.checks.tilt ? GOOD : WARN);
        text(g, `GRND ${r.alt < 60 ? r.slope.toFixed(0) + "°" : "--"}`, 60, 188, 15, r.checks.slope ? GOOD : WARN);
        text(g, r.padRequired ? `PAD ${r.dist.toFixed(0)} m` : "ANY GROUND", 60, 214, 13, DIM);
      } else {
        text(g, h.altitudeBody === "Earth" ? "ALT · EARTH" : "ALT", 8, 18, 13, DIM);
        const alt = h.altitude;
        text(g, alt > 9999 ? (alt / 1000).toFixed(1) : alt.toFixed(0), 200, 80, 42, "#fff", "right");
        text(g, alt > 9999 ? "km" : "m", 206, 80, 14, DIM);
        text(g, h.altitudeBody === "Earth" ? "MOON" : "EARTH", 20, 140, 13, DIM);
        text(g, `${h.otherBodyKm.toFixed(0)} km`, 236, 140, 15, INK, "right");
        text(g, "SPEED", 20, 170, 13, DIM);
        text(g, `${h.speed.toFixed(1)} m/s`, 236, 170, 15, INK, "right");
        text(g, "KILLS", 20, 200, 13, DIM);
        text(g, `${h.kills}`, 236, 200, 15, INK, "right");
      }
    });

    // Small strip displays (drawn in the middle half of their cells).
    cell(CELLS.clock, (g) => {
      const t = h.time;
      text(g, `T+ ${Math.floor(t / 60)}:${(t % 60).toFixed(0).padStart(2, "0")}`, 12, 96, 24, "#fff");
      const o = h.objective;
      text(g, o ? `${o.code} ${o.step + 1}/${o.steps}` : "FREE FLIGHT", 12, 128, 16, o ? GOOD : DIM);
      text(g, o ? o.text.slice(0, 22).toUpperCase() : "", 12, 156, 14, INK);
    });
    cell(CELLS.arms, (g) => {
      text(g, h.weapons === "armed" ? "GUNS ARMED" : "GUNS SAFE", 12, 96, 20, h.weapons === "armed" ? BAD : DIM);
      text(g, `${h.group.toUpperCase()} · ${h.groupIndex}`, 12, 124, 15, INK);
      const ms = h.missiles;
      if (ms) ms.loaded.forEach((l, i) => {
        g.fillStyle = l ? WARN : "rgba(255,179,71,0.2)";
        g.fillRect(12 + i * 26, 138, 18, 22);
      });
    });
    cell(CELLS.comm, (g) => {
      text(g, "COMM · HARBOR", 12, 88, 15, INK);
      g.strokeStyle = GOOD;
      g.lineWidth = 2;
      g.beginPath();
      for (let x = 0; x < 232; x += 4) {
        const y = 140 + Math.sin(x * 0.11 + this.time * 7) * 10 * Math.sin(x * 0.023 + this.time * 1.3) * (0.5 + 0.5 * Math.sin(this.time * 0.7));
        if (x === 0) g.moveTo(12 + x, y);
        else g.lineTo(12 + x, y);
      }
      g.stroke();
    });
    cell(CELLS.rcs, (g) => {
      text(g, "RCS", 8, 18, 13, DIM);
      g.strokeStyle = DIM;
      g.strokeRect(78, 78, 100, 100);
      g.fillStyle = INK;
      g.fillRect(124 + d.stick.x * 48, 124 + d.stick.y * 48, 8, 8);
    });
  }

  /** The HUD pane: horizon, pitch ladder, flight-path marker, heading tape, speed and altitude. */
  private drawHud(d: CockpitData) {
    const g = this.hudCanvas.getContext("2d")!;
    const W = 512, H = 384, cx = W / 2, cy = H / 2;
    g.clearRect(0, 0, W, H);
    const att = this.attitude(d);
    const px = 9; // px per degree
    // Bold strokes: the pane is ~170 px wide on screen, so the 512 px canvas is drawn at a third.
    g.strokeStyle = GOOD;
    g.fillStyle = GOOD;
    g.lineWidth = 4;
    g.font = `bold 24px ${FONT}`;
    g.textAlign = "center";
    // Pitch ladder, rolled.
    g.save();
    g.beginPath();
    g.rect(60, 40, W - 120, H - 80);
    g.clip();
    g.translate(cx, cy);
    g.rotate(-att.roll);
    const p0 = (att.pitch * 180) / Math.PI;
    for (let p = -90; p <= 90; p += 5) {
      const y = (p0 - p) * px;
      if (Math.abs(y) > 220) continue;
      g.setLineDash(p < 0 ? [8, 6] : []);
      const w = p === 0 ? 170 : 60;
      g.beginPath();
      g.moveTo(-w, y);
      g.lineTo(-24, y);
      g.moveTo(24, y);
      g.lineTo(w, y);
      g.stroke();
      if (p !== 0) g.fillText(`${p}`, -w - 18, y + 5);
    }
    g.setLineDash([]);
    g.restore();
    // Boresight (where the nose points) and the flight-path marker (where you're going).
    g.beginPath();
    g.moveTo(cx - 16, cy);
    g.lineTo(cx - 6, cy);
    g.moveTo(cx + 6, cy);
    g.lineTo(cx + 16, cy);
    g.moveTo(cx, cy - 6);
    g.lineTo(cx, cy - 12);
    g.stroke();
    const v = this.vloc.copy(d.craft.velocity).applyQuaternion(this.qi.copy(d.craft.quaternion).invert());
    if (v.length() > 0.3 && v.z < -0.05) {
      const fx = cx + Math.max(-200, Math.min(200, Math.atan2(v.x, -v.z) * (180 / Math.PI) * px));
      const fy = cy - Math.max(-150, Math.min(150, Math.atan2(v.y, -v.z) * (180 / Math.PI) * px));
      g.beginPath();
      g.arc(fx, fy, 9, 0, Math.PI * 2);
      g.moveTo(fx - 22, fy);
      g.lineTo(fx - 9, fy);
      g.moveTo(fx + 9, fy);
      g.lineTo(fx + 22, fy);
      g.moveTo(fx, fy - 9);
      g.lineTo(fx, fy - 18);
      g.stroke();
    }
    // Heading tape along the top.
    const hd = (att.heading * 180) / Math.PI;
    g.save();
    g.beginPath();
    g.rect(130, 0, W - 260, 40);
    g.clip();
    for (let a = Math.floor((hd - 30) / 5) * 5; a <= hd + 30; a += 5) {
      const x = cx + (a - hd) * 8;
      g.beginPath();
      g.moveTo(x, 30);
      g.lineTo(x, a % 10 === 0 ? 20 : 25);
      g.stroke();
      if (a % 10 === 0) g.fillText(`${(((a % 360) + 360) % 360).toString().padStart(3, "0")}`, x, 16);
    }
    g.restore();
    g.beginPath();
    g.moveTo(cx, 32);
    g.lineTo(cx - 6, 40);
    g.lineTo(cx + 6, 40);
    g.fill();
    // Speed (left box) and altitude (right box).
    const r = d.hud.readout;
    const alt = r && r.kind === "land" ? r.alt : d.hud.altitude;
    g.strokeRect(10, cy - 20, 96, 40);
    g.strokeRect(W - 106, cy - 20, 96, 40);
    g.textAlign = "right";
    g.fillText(d.hud.speed.toFixed(1), 98, cy + 9);
    g.fillText(alt > 9999 ? `${(alt / 1000).toFixed(1)}k` : alt.toFixed(alt < 100 ? 1 : 0), W - 16, cy + 9);
    g.textAlign = "left";
    g.font = `bold 18px ${FONT}`;
    g.fillText("SPD", 16, cy - 22);
    g.fillText(r && r.kind === "land" ? "RALT" : "ALT", W - 98, cy - 22);
    if (r && r.kind === "land") g.fillText(`VS ${(-r.vs).toFixed(1)}`, W - 98, cy + 36);
  }
}
