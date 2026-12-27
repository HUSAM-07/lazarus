import {
  BufferAttribute, BufferGeometry, CustomBlending, Data3DTexture, DepthTexture, DoubleSide, FrontSide, Group, LessEqualCompare, LinearFilter, Matrix4, Mesh, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, RedFormat, RepeatWrapping,
  Quaternion, Scene, ShaderMaterial, Sphere, Texture, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, type IUniform, type WebGLRenderer,
} from "three";
import { indoorUniforms, INDOOR_GLSL } from "../airport/indoor";
import { EARTH, HANGAR } from "../layout";
import { EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import { compiled, offscreen } from "../light/gpu";
import type { EarthCtx, SolidBox, Solids } from "../types";
import type { CarMesh } from "./build";
import type { Part } from "./bag";
import { BODY_FRAGMENT, BOXES, CARS, GLASS_FRAGMENT, GROUND_FRAGMENT, MIRROR_GLSL, OUTDOORS_GLSL, VERTEX } from "./paint.glsl";
import type { Mover } from "./physics";
import { coatOf } from "../street/vehicles";
import { parkedShape } from "./parkedShape";
import { SEAT, SPEC } from "./spec";

/** Where the driver's door turns: on the front edge of its opening. */
const HINGE = { x: -0.885, z: -0.64 } as const;
const DOOR_OPEN = 1.05;
const SHADOW = 1024, REACH = 2.62;

/** Everything about the car that can be seen to move. */
export interface CarPose {
  /** Front wheels' angle (rad, + right), and the turn of the steering wheel (rad, + right). */
  dents: Float32Array;
  steer: number;
  helm: number;
  /** Per wheel (FL, FR, RL, RR): how far the hub hangs below its place at rest (m), and the angle it has rolled (rad). */
  drop: number[];
  roll: number[];
  /** 0 shut .. 1 open. */
  door: number;
  /** Wheels turning too fast to see spokes. */
  blurred: boolean;
  /** Height of the road from the car's origin, and its slope along the nose and across (m per m). */
  road: number;
  pitch: number;
  bank: number;
  /** 0..1 each. */
  head: number;
  day: number;
  stop: number;
  reverse: number;
  left: number;
  right: number;
  tail: number;
  dash: number;
  /** 0 on a road .. 1 on grass: what the flanks mirror. */
  grass: number;
}
export const restPose = (): CarPose => ({ dents: new Float32Array(4), steer: 0, helm: 0, drop: [0, 0, 0, 0], roll: [0, 0, 0, 0], door: 0, blurred: false, road: 0, pitch: 0, bank: 0, head: 0, day: 0, stop: 0, reverse: 0, left: 0, right: 0, tail: 0, dash: 0, grass: 0 });

/** Beyond this from its nearest panel (m) the coarser car is 1 pixel wrong at 3024 x 1890; and how much nearer before it changes back. */
const FAR = 2.3, BACK = 0.15;
/** Light of the hangar reaches 2 m past its walls (hInside); the car reaches 2.6 m from its middle. */
const HALL = 4.7;
const NOTHING = new BufferGeometry();
NOTHING.boundingSphere = new Sphere(new Vector3(), 0);
type Dress = "near" | "far" | "seat";
/** A part of the car, in every form it is drawn in: by eye, then by light. */
interface Cloth { mesh: Mesh; shape: Record<Dress, BufferGeometry | null>; paint: Record<"near" | "far", [open: ShaderMaterial, hall: ShaderMaterial]>; shadow: Mesh | null }

/** The car as drawn. Origin and axes as in spec.ts. */
export class CarModel {
  readonly object = new Group();
  /** What throws its shadow on the ground: the same car in a tenth of the triangles, where the light module draws it into 7 mm pixels. In no scene. */
  readonly caster = new Group();
  readonly pose = restPose();
  /** For tests: one form whatever the distance. */
  form: Dress | null = null;
  /** On its way from the start: the land takes longer. */
  private mesh = meshInWorker();
  private meshes: Partial<Record<string, Mesh>> = {};
  private parts: Cloth[] = [];
  private far = false;
  private worn = "";
  private shadows = new Scene();
  private target = new WebGLRenderTarget(SHADOW, SHADOW, { minFilter: NearestFilter, magFilter: NearestFilter });
  private sunCam = new OrthographicCamera(-REACH, REACH, REACH, -REACH, 0.1, 9);
  private shared: Record<string, IUniform>;
  private boxes: SolidBox[] = [];
  private score = new Float32Array(BOXES);
  private tick = 0;
  private q = new Quaternion();
  private v = new Vector3();
  private m = new Matrix4();
  private bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

  constructor(private renderer: WebGLRenderer, private solids: Solids | null, screen: Texture) {
    const d = (this.target.depthTexture = new DepthTexture(SHADOW, SHADOW, UnsignedIntType));
    d.compareFunction = LessEqualCompare;
    d.minFilter = d.magFilter = LinearFilter;
    this.object.name = "car";
    this.mesh.catch(() => {}); // init() is told
    this.shadows.matrixWorldAutoUpdate = false;
    this.shared = {
      ...earthUniforms, ...indoorUniforms,
      uBoxA: { value: Array.from({ length: BOXES }, () => new Vector4()) }, uBoxB: { value: Array.from({ length: BOXES }, () => new Vector4(1, 0, 0, 0)) }, uBoxes: { value: 0 },
      uCarA: { value: Array.from({ length: CARS }, () => new Vector4()) }, uCarB: { value: Array.from({ length: CARS }, () => new Vector4()) }, uCarC: { value: Array.from({ length: CARS }, () => new Vector4()) }, uCars: { value: 0 },
      uDents: { value: this.pose.dents }, uPaint: { value: new Vector3(.027, .08, .106) },
      uOrigin: { value: new Vector3() }, uNose: { value: new Vector2(0, -1) }, uRoad: { value: new Vector3(0.07, 0.07, 0.068) }, uRoadY: { value: 0 }, uSpin: { value: 0 }, uAjar: { value: 0 },
      uSelf: { value: d }, uSelfAt: { value: new Matrix4() }, uLamps: { value: new Vector4() }, uTurn: { value: new Vector4() }, uScreen: { value: screen }, uNoise: { value: grain() }, uFade: { value: 1 },
    };
  }

  setPaint(rgb: readonly [number, number, number]) { this.shared.uPaint.value.set(...rgb); }

  makeParkedShape(breathe: () => Promise<void>, coarse = false) {
    return parkedShape(this.parts.map(c => ({ geometry: c.shape.far!, matrix: c.mesh.matrix })), breathe, coarse);
  }

  /** Its shadow on itself, and on whoever sits in it: the map (`uSelf`), and the way from the car's frame into it. */
  get sunlight() {
    return { uSelf: this.shared.uSelf, uSelfAt: this.shared.uSelfAt };
  }

  /** Mesh it (in a worker), upload it, compile its shaders: all before anyone can see it. */
  async init(ctx: Pick<EarthCtx, "breathe" | "quality"> & {scene?: Scene}) {
    const mesh = await this.mesh;
    await ctx.breathe();
    const taps = ctx.quality === "low" ? 4 : 8;
    const make = (part: Matrix4, fragmentShader: string, glass = false, hall = false, far = false, panel = false) => {
      const light = `${EARTH_LIGHT_GLSL}\n${hall ? INDOOR_GLSL : OUTDOORS_GLSL}\n`;
      return new ShaderMaterial({
        uniforms: { ...this.shared, uPart: { value: part } }, vertexShader: EARTH_LIGHT_GLSL + VERTEX, fragmentShader: light + MIRROR_GLSL + fragmentShader, defines: { SELF_TAPS: taps, ...(panel ? { PANEL: 1 } : {}), ...(far ? { FAR: 1 } : {}) }, side: glass ? DoubleSide : FrontSide,
        ...(glass ? { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor } : {}),
      });
    };
    const dark = new ShaderMaterial({ vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "void main() { gl_FragColor = vec4(1.0); }", side: DoubleSide, colorWrite: false });
    const sent: Partial<Record<keyof CarMesh, BufferGeometry>> = {}, geometry = (name: keyof CarMesh) => (sent[name] ??= upload(mesh[name]));
    /** `seat`: what the driver sees of it from his place; null: nothing. */
    const add = (id: string, near: keyof CarMesh, far: keyof CarMesh, seat: keyof CarMesh | null, order: number, glass = false) => {
      const o = new Mesh(geometry(near), undefined), kind = glass ? GLASS_FRAGMENT : BODY_FRAGMENT;
      o.matrixAutoUpdate = false;
      o.name = `car ${id}`;
      // Before the street behind it, nearest parts first: what it hides needn't be shaded.
      o.renderOrder = order;
      const panel = ["shell", "glass", "door", "doorGlass"].includes(id);
      const fine: [ShaderMaterial, ShaderMaterial] = [make(o.matrix, kind, glass, false, false, panel), make(o.matrix, kind, glass, true, false, panel)];
      let shadow: Mesh | null = null;
      if (!glass) {
        shadow = new Mesh(geometry(far), dark);
        shadow.frustumCulled = false;
        // The shadow is taken in the car's own frame: its parts' places there are all it needs.
        shadow.matrixWorld = o.matrix;
        this.shadows.add(shadow);
      }
      o.material = fine[0];
      this.parts.push({ mesh: o, shape: { near: geometry(near), far: geometry(far), seat: seat && geometry(seat) }, paint: { near: fine, far: [make(o.matrix, kind, glass, false, true, panel), make(o.matrix, kind, glass, true, true, panel)] }, shadow });
      this.meshes[id] = o;
      this.object.add(o);
    };
    const outline = new BufferGeometry();
    outline.setAttribute("position", new BufferAttribute(mesh.outline.p, 3));
    outline.setIndex(new BufferAttribute(mesh.outline.i, 1));
    this.caster.add(new Mesh(outline, dark));
    this.caster.userData.rigidShadow = true;
    add("helm", "helm", "farHelm", "helm", -13.3);
    add("door", "door", "farDoor", "seatDoor", -13.2);
    add("shell", "shell", "farShell", "seatShell", -13.1);
    for (const [i, at] of ["FL", "FR", "RL", "RR"].entries()) {
      const e = i < 2 ? "F" : "R";
      add(`wheel${at}`, `wheel${e}`, `farWheel${e}`, null, -13);
      add(`brake${at}`, `brake${e}`, `farBrake${e}`, null, -13);
    }
    add("glass", "glass", "farGlass", "glass", 4, true);
    add("doorGlass", "doorGlass", "farDoorGlass", "doorGlass", 4, true);
    const under = new Mesh(new PlaneGeometry(3.2, 6).rotateX(-Math.PI / 2), undefined);
    under.geometry.setAttribute("look", new BufferAttribute(new Uint8Array(16), 4, true));
    under.geometry.setAttribute("par", new BufferAttribute(new Uint8Array(16), 4, true));
    under.matrixAutoUpdate = false;
    under.name = "car ground shadow";
    const soft = make(under.matrix, GROUND_FRAGMENT, true, true);
    soft.polygonOffset = true;
    soft.polygonOffsetFactor = -2;
    soft.polygonOffsetUnits = -4;
    under.material = soft;
    under.renderOrder = 1;
    this.meshes.under = under;
    this.object.add(under);
    this.place();
    const all = this.parts.flatMap((c) => [...c.paint.near, ...c.paint.far]);
    // The showroom and a street have different program keys. Prepare the
    // paint under the actual street lights, and the depth pass without them.
    const sample=(m:ShaderMaterial)=>[new Mesh(sent.helm,m)];
    await Promise.all([
      compiled(this.renderer, ctx.breathe, [...all, soft], sample,ctx.scene),
      compiled(this.renderer, ctx.breathe, [dark], sample),
    ]);
    // Send the big buffers to the GPU now: the first draw would otherwise carry 12 MB in one frame.
    for (const g of Object.values(sent)) {
      const one = new Scene();
      one.matrixWorldAutoUpdate = false;
      const s = new Mesh(g, dark);
      s.frustumCulled = false;
      one.add(s);
      offscreen(this.renderer, () => (this.renderer.setRenderTarget(this.target), this.renderer.render(one, this.sunCam)));
      await ctx.breathe();
    }
  }

  /** The form each part takes: for the eye it is seen by, and the light it stands in. */
  private dress(near: number, seated: boolean) {
    const o = this.object.position;
    this.far = near > (this.far ? FAR - BACK : FAR);
    const shut = this.pose.door < 0.002, form = this.form ?? (shut && seated ? "seat" : shut && this.far ? "far" : "near"), hall = Math.abs(o.x - HANGAR.x) < HANGAR.hx + HALL && Math.abs(o.z - HANGAR.z) < HANGAR.hz + HALL ? 1 : 0, worn = `${form}${hall}${shut}`;
    if (worn === this.worn) return;
    this.worn = worn;
    for (const c of this.parts) {
      const g = c.shape[form];
      c.mesh.geometry = g ?? NOTHING;
      c.mesh.material = c.paint[form === "far" ? "far" : "near"][hall];
      // Its shadow on itself is drawn in 5 mm pixels.
      if (c.shadow) c.shadow.geometry = (shut ? c.shape.far : c.shape.near)!;
    }
    this.last.door = -1;
  }

  /** Move the parts to match `pose`. */
  private place() {
    const p = this.pose, { meshes, m } = this;
    for (const id of ["door", "doorGlass"]) {
      const o = meshes[id];
      if (o) o.matrix.makeTranslation(HINGE.x, 0, HINGE.z).multiply(m.makeRotationY(-DOOR_OPEN * p.door)).multiply(m.makeTranslation(-HINGE.x, 0, -HINGE.z));
    }
    for (let i = 0; i < 4; i++) {
      const front = i < 2, side = i % 2 ? 1 : -1, at = ["FL", "FR", "RL", "RR"][i], wheel = meshes[`wheel${at}`], brake = meshes[`brake${at}`];
      if (!wheel || !brake) continue;
      const x = side * (front ? SPEC.trackF : SPEC.trackR), y = (front ? SPEC.radiusF : SPEC.radiusR) - p.drop[i], z = front ? SPEC.front : SPEC.rear;
      // A little camber as the wheel rises, as wishbones give it.
      wheel.matrix.makeTranslation(x, y, z);
      if (front) wheel.matrix.multiply(m.makeRotationY(-p.steer));
      wheel.matrix.multiply(m.makeRotationZ(side * (0.012 - p.drop[i] * 0.35)));
      brake.matrix.copy(wheel.matrix);
      // Mirrored parts would need their triangles turned over: on the left the calliper is turned about, like the wheel.
      if (side < 0) (wheel.matrix.multiply(m.makeRotationY(Math.PI)), brake.matrix.multiply(m.makeScale(-1, 1, 1)));
      wheel.matrix.multiply(m.makeRotationX(side < 0 ? p.roll[i] : -p.roll[i]));
    }
    const w = SEAT.wheel;
    meshes.helm?.matrix.makeTranslation(w.x, w.y, w.z).multiply(m.makeRotationX(-w.tilt)).multiply(m.makeRotationZ(-p.helm));
    // The dark under it lies on the road, whichever way the body leans.
    const u = meshes.under;
    if (u) u.matrix.set(1, 0, 0, 0, p.bank, 1, -p.pitch, p.road + 0.014, 0, 0, 1, 0, 0, 0, 0, 1);
    for (const o of this.object.children) o.matrixWorldNeedsUpdate = true;
  }

  /** Once a frame, after `object` has its place. `cam`: where the camera is; `seated`: it is the driver's eyes. */
  update(cam: Vector3, seated: boolean, suspended = false) {
    if (this.meshes.under) this.meshes.under.visible = !suspended;
    const p = this.pose, u = this.shared, o = this.object, c = this.v.copy(cam).sub(o.position), near = c.length();
    c.applyQuaternion(this.q.copy(o.quaternion).invert());
    this.dress(Math.hypot(Math.max(Math.abs(c.x) - SPEC.width / 2, 0), Math.max(Math.abs(c.y - 0.6) - 0.6, 0), Math.max(Math.abs(c.z) - SPEC.length / 2, 0)), seated && Math.hypot(c.x - SEAT.eye.x, c.y - SEAT.eye.y, c.z - SEAT.eye.z) < 0.33);
    o.visible = near < 900;
    if (!o.visible) return;
    this.place();
    o.updateMatrixWorld(true);
    (u.uOrigin.value as Vector3).copy(o.position);
    this.caster.position.copy(o.position);
    this.caster.quaternion.copy(o.quaternion);
    this.v.set(0, 0, -1).applyQuaternion(o.quaternion);
    const l = Math.hypot(this.v.x, this.v.z) || 1;
    (u.uNose.value as Vector2).set(this.v.x / l, this.v.z / l);
    (u.uRoad.value as Vector3).set(0.07 - 0.032 * p.grass, 0.07 - 0.018 * p.grass, 0.068 - 0.05 * p.grass);
    u.uRoadY.value = p.road;
    u.uSpin.value = p.blurred ? 1 : 0;
    u.uAjar.value = p.door;
    (u.uLamps.value as Vector4).set(p.head, p.day, p.stop, p.reverse);
    (u.uTurn.value as Vector4).set(p.left, p.right, p.tail, p.dash);
    if (near < 250) this.surroundings();
    else u.uBoxes.value = 0;
    // The mirrors are a hand wide: from further off nobody can tell.
    if (near < 12) this.followers();
    else u.uCars.value = 0;
    if (near < 120) this.sunMap(near);
  }

  /** The boxes that fill most of the view from here: what the paint mirrors. */
  private surroundings() {
    const u = this.shared, o = this.object.position, A = u.uBoxA.value as Vector4[], B = u.uBoxB.value as Vector4[], score = this.score;
    if (!this.solids) return;
    if (this.tick++ % 6 === 0) {
      const n = this.solids.query(o.x, o.z, 75, this.boxes);
      let kept = 0;
      score.fill(0);
      this.standing = 0;
      for (let i = 0; i < n; i++) {
        const b = this.boxes[i], h = b.y1 - o.y;
        if (isParked(b) && Math.hypot(b.x - o.x, b.z - o.z) < 45) this.parked[this.standing] = Object.assign(this.parked[this.standing++] ?? {}, b);
        if (h < 1.4 || b.y0 > o.y + 30) continue;
        const d = Math.max(1, Math.hypot(b.x - o.x, b.z - o.z) - Math.max(b.hx, b.hz)), s = (Math.min(h, 60) * Math.min(b.hx + b.hz, 40)) / (d * d);
        let k = kept < BOXES ? kept++ : BOXES;
        // Insertion into a short sorted list.
        while (k > 0 && score[k - 1] < s) {
          if (k < BOXES) (score[k] = score[k - 1]), swap(this.near, k, k - 1);
          k--;
        }
        if (k < BOXES) (score[k] = s), (this.near[k] = b);
      }
      this.count = kept;
    }
    for (let i = 0; i < this.count; i++) {
      const b = this.near[i]!;
      A[i].set(b.x - o.x, b.z - o.z, b.hx, b.hz);
      B[i].set(Math.cos(b.angle), Math.sin(b.angle), b.y0 - o.y, b.y1 - o.y);
    }
    u.uBoxes.value = this.count;
  }

  /** Moving vehicles, for the mirrors. Set by whoever has a street. */
  traffic: { near(x: number, z: number, r: number, out: Mover[]): number } | null = null;
  private movers: Mover[] = [];
  /** Parked ones nearby: found with the buildings, every sixth frame, and copied, as the street reuses the boxes it hands out. */
  private parked: SolidBox[] = [];
  private standing = 0;
  private gaps = new Float32Array(CARS);
  /** The nearest vehicles behind: what the mirrors show besides the street. */
  private followers() {
    const u = this.shared, o = this.object.position, nose = u.uNose.value as Vector2, A = u.uCarA.value as Vector4[], B = u.uCarB.value as Vector4[], C = u.uCarC.value as Vector4[], gaps = this.gaps;
    let n = 0;
    const show = (x: number, y: number, z: number, angle: number, hx: number, hz: number, tall: number, paint: readonly [number, number, number], lit: number) => {
      const dx = x - o.x, dz = z - o.z, d = dx * dx + dz * dz;
      if (dx * nose.x + dz * nose.y > hx) return;
      let k = n < CARS ? n++ : CARS;
      while (k > 0 && gaps[k - 1] > d) {
        if (k < CARS) (gaps[k] = gaps[k - 1]), A[k].copy(A[k - 1]), B[k].copy(B[k - 1]), C[k].copy(C[k - 1]);
        k--;
      }
      if (k === CARS) return;
      gaps[k] = d;
      A[k].set(dx, dz, Math.cos(angle), Math.sin(angle));
      B[k].set(y - o.y, hx, hz, tall);
      C[k].set(paint[0], paint[1], paint[2], lit);
    };
    const m = this.traffic?.near(o.x, o.z, 90, this.movers) ?? 0;
    for (let i = 0; i < m; i++) {
      const c = this.movers[i], model = c.model ?? 0;
      // Bicycles are too thin to show.
      if (model < 5) show(c.x, c.y, c.z, c.angle, c.hx, c.hz, model > 1 ? -c.height : c.height, coatOf(model, c.seed ?? 0, c.cab ?? false), 1);
    }
    // The solids don't know a parked car's colour or which way it faces: any will do.
    for (let i = 0; i < this.standing; i++) {
      const b = this.parked[i];
      show(b.x, b.y0 + 0.3, b.z, b.angle, b.hx, b.hz, b.y1 - b.y0 - 0.3, coatOf(0, Math.abs(b.x * 0.137 + b.z * 0.311) % 1, false), 0);
    }
    u.uCars.value = n;
  }
  private near: (SolidBox | null)[] = new Array(BOXES).fill(null);
  private count = 0;

  /** What the shadow map was last drawn for: the sun in the car's frame, the door, the front wheels, how far each wheel has turned and hangs. */
  private last = { sun: new Vector3(), door: -1, steer: 0, roll: 0, drop: 0, blurred: false };
  /** The car's shadow on itself: a depth map from the sun, in its own frame, so it is as sharp at Montauk as at the origin. Kept while nothing in it has moved: straight on, that is most frames. */
  private sunMap(near: number) {
    const cam = this.sunCam, p = this.pose, l = this.last, drop = p.drop[0] + p.drop[1] * 3 + p.drop[2] * 7 + p.drop[3] * 13;
    this.v.copy(EARTH.sun).applyQuaternion(this.q.copy(this.object.quaternion).invert());
    // A quarter of a degree moves an edge 4 mm a metre away. Spokes too fast to see, or too far off, may turn unshadowed.
    if (this.v.dot(l.sun) > 0.99999 && Math.abs(p.door - l.door) < 0.002 && Math.abs(p.steer - l.steer) < 0.008 && Math.abs(drop - l.drop) < 0.04 && p.blurred === l.blurred && (p.blurred || near > 25 || Math.abs(p.roll[0] - l.roll) < 0.02)) return;
    l.sun.copy(this.v);
    (l.door = p.door), (l.steer = p.steer), (l.roll = p.roll[0]), (l.drop = drop), (l.blurred = p.blurred);
    cam.position.set(0, 0.6, 0.05).addScaledVector(this.v, 4.5);
    cam.up.set(0, Math.abs(this.v.y) > 0.98 ? 0 : 1, Math.abs(this.v.y) > 0.98 ? 1 : 0);
    cam.lookAt(0, 0.6, 0.05);
    cam.updateMatrixWorld();
    (this.shared.uSelfAt.value as Matrix4).copy(this.bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    offscreen(this.renderer, () => {
      this.renderer.setRenderTarget(this.target);
      this.renderer.clear(false, true, false);
      this.renderer.render(this.shadows, cam);
    });
  }

  dispose() {
    for (const c of this.parts) {
      for (const g of Object.values(c.shape)) g?.dispose();
      for (const m of [...c.paint.near, ...c.paint.far]) m.dispose();
    }
    for (const o of [this.meshes.under, ...this.caster.children] as (Mesh | undefined)[]) o?.geometry.dispose(), (o?.material as ShaderMaterial | undefined)?.dispose();
    (this.shared.uNoise.value as Texture).dispose();
    this.target.depthTexture?.dispose();
    this.target.dispose();
  }
}

/** The box furniture.ts gives a parked car. */
const isParked = (b: SolidBox) => Math.abs(b.hx - 2.4) < 0.01 && Math.abs(b.hz - 0.93) < 0.01;
const swap = <T>(a: T[], i: number, j: number) => {
  const t = a[i];
  a[i] = a[j];
  a[j] = t;
};

/** 32 cubed random bytes: what `noise` in the shader joins up. */
function grain() {
  const N = 32, d = new Uint8Array(N ** 3);
  for (let i = 0, a = 1; i < d.length; i++) (a = (a * 16807) % 2147483647), (d[i] = a >> 11);
  const t = new Data3DTexture(d, N, N, N);
  t.format = RedFormat;
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

function upload(m: Part): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(m.p, 3));
  g.setAttribute("normal", new BufferAttribute(m.n, 4, true));
  g.setAttribute("uv", new BufferAttribute(m.uv, 2));
  g.setAttribute("look", new BufferAttribute(m.look, 4, true));
  g.setAttribute("par", new BufferAttribute(m.par, 4, true));
  g.setIndex(new BufferAttribute(m.i, 1));
  g.computeBoundingSphere();
  return g;
}

function meshInWorker(): Promise<CarMesh> {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  return new Promise<CarMesh>((done, fail) => {
    w.onmessage = (e: MessageEvent<CarMesh>) => (done(e.data), w.terminate());
    w.onerror = (e) => (fail(new Error(`car mesh: ${e.message}`)), w.terminate());
    w.postMessage(new URL(`${import.meta.env.BASE_URL}earth/car.bin`, location.href).href);
  });
}
