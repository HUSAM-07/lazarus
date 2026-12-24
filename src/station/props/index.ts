import {
  BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, type PerspectiveCamera, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type WebGLRenderer,
} from "three";
import type { Interactions, Prop } from "../interact";
import type { Interior } from "../interior";
import { stationUniforms } from "../kit/light";
import { compiled, detailTexture } from "../kit/detail";
import type { CellId } from "../layout";
import { air, HOPS } from "./air";
import { propFiles, type PropFiles } from "./asset";
import { extent, type Home, homePose, homes, PROPS, wallQuat } from "./defs";
import { propMaterial, type PropUniforms } from "./material";
import { Notes } from "./notes";

/**
 * The things to pick up aboard. `stockProps` puts them all at home (some adrift), ready for the hands at once; their looks come
 * when the files are there. From then on this keeps what the hands and the physics don't: which are near enough to draw, straps
 * and cords that lag behind, what is on a display, the torch's beam, water that wobbles, what holds a thing to its wall, and a
 * breath of cabin air that keeps loose things moving and brings them back to their module.
 */
export interface PropHooks {
  toast?(title: string, sub?: string): void;
  /** The harmonica at somebody's lips, and away from them. */
  play?(on: boolean): void;
}
export interface Stock {
  /** The long-lens camera (photographs count by its "shutter"). */
  camera: Prop;
  props: Map<string, Prop>;
}

const FAR = 2; // modules away
type Item = {
  name: string;
  prop: Prop;
  mesh: Mesh<BufferGeometry, ReturnType<typeof propMaterial>> | null;
  cell: CellId;
  /** Where it was let go and came to rest: it stays about there. */
  tether: CellId;
  /** The loosest end of its strap, cord or straw: at rest (own frame), now and its speed (station). */
  end: Vector3 | null;
  at: Vector3;
  v: Vector3;
  settled: boolean;
  /** 1: at home. Follows what is so, softly: a strap falls flat. */
  home: number;
  left: number;
  phase: number;
};

const P = new Vector3(), D = new Vector3(), A = new Vector3(), Q = new Quaternion(), M = new Matrix4(), S = new Vector3();

export function stockProps(things: Interactions, interior: Interior, hooks: PropHooks = {}): Stock {
  things.remove("prop:");
  const outside = things.root.parent ?? things.root;
  for (const n of ["props", "props-hook"]) outside.getObjectByName(n)?.removeFromParent();
  const items: Item[] = [], props = new Map<string, Prop>(), notes = new Notes(things, homes.pad);
  let n = 0;
  for (const [name, info] of Object.entries(PROPS)) {
    const h = homes[name], { at, quat } = homePose(name), node = new Group(), { back: _b, hold: _h, adrift, ...def } = info;
    const it = { name, mesh: null, cell: h.cell, tether: h.cell, end: null, at: new Vector3(), v: new Vector3(), settled: true, home: 1, left: 1, phase: n++ * 2.4 } as unknown as Item;
    node.visible = false;
    it.prop = things.addProp({ ...def, id: `prop:${name}`, node, home: { at: at.toArray(), quat: quat.toArray(), kind: h.kind === "loop" ? "clip" : h.kind }, onUse: (on) => used(it, on, hooks, notes) });
    if (adrift) {
      const p = it.prop;
      p.state = "loose";
      p.position.fromArray(adrift);
      p.quaternion.setFromAxisAngle(A.set(Math.sin(it.phase), Math.cos(it.phase * 1.7), Math.sin(it.phase * 0.6)).normalize(), it.phase);
      p.velocity.set(Math.cos(it.phase), Math.sin(it.phase * 2.1), Math.sin(it.phase)).multiplyScalar(0.012);
      p.spin.set(Math.sin(it.phase * 1.3), Math.cos(it.phase), Math.cos(it.phase * 1.9)).multiplyScalar(0.16);
      p.sync();
      it.cell = it.tether = interior.cellAt(p.position) ?? h.cell;
      it.home = 0;
    }
    items.push(it), props.set(name, it.prop);
  }

  const all = new Group();
  all.name = "props";
  let files: PropFiles | null = null, dress: Generator<void> | null = null, walls: Walls | null = null, last = 0;
  propFiles().then((f) => (files = f), (e) => console.warn(e)); // not there: they can still be picked up, unseen
  const turn = (renderer: WebGLRenderer, _s: unknown, camera: unknown) => {
    const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05);
    if (dt < 0.002) return; // a mirror being taken, or the like: the same frame
    last = now;
    if (files && !walls) {
      dress ??= looks(renderer, camera as PerspectiveCamera, files, items, notes, all, (w) => ((walls = w), early.removeFromParent()));
      dress.next();
      return;
    }
    if (walls && things.root.visible) tick(dt, now / 1000, items, interior, walls);
  };
  // Matrices are brought up to date just before three.js lists what it will draw: the last moment to say what shows. In the hook
  // it would be a frame late, and things would pop into a module that has just come into sight.
  all.updateMatrixWorld = function (force) {
    if (walls && things.root.visible) show(items, notes, interior, walls.eye);
    Group.prototype.updateMatrixWorld.call(this, force);
  };
  // One beside the station, which is hidden until he is let in (they are to be ready by then); one in it, as what is outside may be
  // hidden later. (Not one that moves: three.js is walking the children when it would.)
  const early = everyFrame("props-hook", turn);
  outside.add(early), all.add(everyFrame("", turn));
  things.root.add(all);
  return { camera: props.get("camera")!, props };
}

/** Draws nothing; being in line each frame, it hands us the renderer, and our turn (the way the interior does it). */
function everyFrame(name: string, turn: Mesh["onBeforeRender"]) {
  const m = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  m.geometry.setAttribute("position", new BufferAttribute(new Float32Array(9), 3));
  m.geometry.setDrawRange(0, 0);
  (m.name = name), (m.frustumCulled = false), (m.renderOrder = -1e9), (m.onBeforeRender = turn);
  return m;
}

/** Meshes for all of them, a step a frame (at the hatch, while the station is built); none is shown before the driver has its shaders. */
function* looks(renderer: WebGLRenderer, camera: PerspectiveCamera, files: PropFiles, items: Item[], notes: Notes, all: Group, done: (w: Walls) => void): Generator<void> {
  const detail = yield* detailTexture(renderer), walls = new Walls(files, detail, items);
  for (const it of items) {
    const s = files.shapes.get(it.name);
    if (!s) continue;
    const m = (it.mesh = new Mesh(s.geometry, propMaterial(detail, files.sheet, s.lo, s.step, s.clear)));
    m.renderOrder = s.clear ? 2 : 0;
    it.end = loosest(s.geometry, s.lo, s.step);
    if (it.name === "multimeter") m.material.own.pLcd.value.set(0.06, 0.019, 4, 1);
    if (it.name === "co2meter") m.material.own.pLcd.value.set(0.036, 0.021, 2, 0);
  }
  yield;
  // One of each kind of shader stands for all.
  const some = new Group(), solid = items.find((i) => i.mesh && !i.mesh.material.transparent)!.mesh!, clear = items.find((i) => i.mesh?.material.transparent)?.mesh;
  some.add(solid.clone(), walls.root);
  if (clear) some.add(clear.clone());
  const target = renderer.getRenderTarget();
  if (target) yield* compiled(renderer, some, camera, target as Parameters<typeof compiled>[3]);
  for (const it of items) if (it.mesh) it.prop.def.node.add(it.mesh), yield;
  const pad = files.shapes.get("home-pad");
  if (pad) all.add(notes.dress(pad, detail));
  all.add(walls.root);
  walls.update(items, null);
  yield renderer.initTexture(files.sheet);
  done(walls);
}

/** The middle of what is softest in a shape. */
function loosest(g: BufferGeometry, lo: Vector3, step: number) {
  const a = g.getAttribute("aAt"), sum = new Vector3();
  let n = 0;
  for (let i = 0; i < a.count; i++) if (a.getW(i) >= 200 * 256) sum.add(P.set(a.getX(i), a.getY(i), a.getZ(i))), n++;
  return n ? sum.multiplyScalar(step / n).add(lo) : null;
}

const LEFT: Record<string, [string, string, number]> = {
  drink: ["Mango peach", "ml left", 240], coffee: ["Coffee, white", "ml left", 200], curry: ["Lentil curry", "g left", 227], nuts: ["Nuts and candy", "g left", 45], bubble: ["Water", "ml, held together by its own skin", 58],
};
function used(it: Item, on: boolean, hooks: PropHooks, notes: Notes) {
  if (it.prop.def.use === "write") return void (notes.pen = on ? it.name : null);
  if (it.name === "harmonica") return hooks.play?.(on);
  const l = LEFT[it.name];
  if (!on || !l) return;
  it.left = Math.max(it.name === "bubble" ? 0.3 : 0, it.left - (it.name === "bubble" ? 0.22 : 0.17));
  hooks.toast?.(l[0], it.left > 0.02 ? `${Math.round(it.left * l[2])} ${l[1]}` : "Empty · squeeze it flat and stow it");
}

function tick(dt: number, t: number, items: Item[], interior: Interior, walls: Walls) {
  // A head against a wall is in nobody's free air: still in the module it was in.
  const here = (walls.eye = interior.cellAt(stationUniforms.sEye.value) ?? walls.eye), from = here && HOPS.get(here), torch = stationUniforms.sTorchAt.value;
  let lit = false;
  for (const it of items) {
    const p = it.prop, node = p.def.node, m = it.mesh;
    if (p.state !== "stowed") it.cell = interior.cellAt(p.position) ?? it.cell;
    else it.cell = homes[it.name].cell;
    const far = from ? (from.get(it.cell) ?? 9) : 9;
    if (p.state === "loose" && far <= FAR) air(it, t, dt);
    if (p.on && p.def.use === "light" && far <= FAR) {
      // The beam: from the reflector, along the barrel.
      lit = true;
      P.fromArray(p.def.aim!).applyQuaternion(p.quaternion);
      D.copy(P).multiplyScalar(0.07).add(p.position);
      torch.set(D.x, D.y, D.z, 5), stationUniforms.sTorchDir.value.set(P.x, P.y, P.z, 0.95);
    }
    const home = p.state === "stowed" ? 1 : 0;
    if (it.home !== home) (it.home += Math.sign(home - it.home) * Math.min(Math.abs(home - it.home), dt * 9)), (walls.moved = true);
    if (!m || !node.visible) continue;
    const own = m.material.own;
    if (it.end) swing(it, own, dt, t);
    if (it.name === "bubble") {
      // It rings like a slow bell when it is knocked, and never quite stops.
      const k = Math.min(p.spin.length() * 0.03 + p.velocity.length() * 0.15 + 0.022, 0.09), a = Math.sin(t * 7.1) * k, b = Math.sin(t * 5.3 + 1) * k;
      own.pWave.value.set(a, b, -a - b);
      if (p.state === "stowed" && it.left < 1) it.left = Math.min(1, it.left + dt * 0.04);
      node.scale.setScalar(Math.cbrt(it.left));
    } else if (it.name === "co2meter") {
      const v = 2.3 + 0.35 * Math.sin(t * 0.05 + 1) + 0.12 * Math.sin(t * 0.31);
      own.pDigits.value.set(Math.floor(v), Math.floor((v % 1) * 10), 10, 10);
    } else if (it.name === "multimeter") {
      const v = Math.floor(2804 + 1.6 * Math.sin(t * 0.7) + Math.sin(t * 3.7));
      own.pDigits.value.set(Math.floor(v / 1000), Math.floor(v / 100) % 10, Math.floor(v / 10) % 10, v % 10);
    } else {
      // Lamps are lit, screens are awake while in somebody's hand.
      const want = p.def.use === "light" ? (p.on ? 1 : 0) : p.state === "held" ? 1 : 0;
      own.pOn.value += (want - own.pOn.value) * Math.min(1, dt * (p.def.use === "light" ? 30 : 5));
    }
  }
  if (!lit) torch.w = 0;
  walls.update(items, here);
}

/** What is drawn: things near enough, in modules that can be seen, and whatever is in a hand. */
function show(items: Item[], notes: Notes, interior: Interior, here: CellId | null) {
  const from = here && HOPS.get(here), seen = (cell: CellId) => (!from || (from.get(cell) ?? 9) <= FAR) && (interior.modules.get(cell)?.root.visible ?? true);
  for (const it of items) it.prop.def.node.visible = seen(it.cell) || it.prop.state === "held";
  if (notes.mesh) notes.mesh.visible = seen(homes.pad.cell);
}

/** How a loose end hangs on: its spring and the air's drag (1/s², 1/s), how far it goes (m), and how much it stirs by itself. */
const STRAP = { pull: 46, drag: 3.2, far: 0.05, stir: 0.004 }, CLOTH = { pull: 7, drag: 2.2, far: 0.24, stir: 0.022 };

/** A strap's end is a small weight on a soft spring: it lags when the thing is moved, swings past, and settles. Cloth trails. */
function swing(it: Item, own: PropUniforms, dt: number, t: number) {
  const p = it.prop, still = p.state === "stowed", cloth = it.name === "towel", { pull, drag, far, stir } = cloth ? CLOTH : STRAP, out = own.pSwing.value;
  if (still && it.settled) return;
  const rest = P.copy(it.end!).applyQuaternion(p.quaternion).add(p.position), lost = far + 0.25;
  if (it.at.distanceToSquared(rest) > lost * lost) it.at.copy(rest), it.v.set(0, 0, 0);
  // Weightless, nothing pulls it straight: the spring is the webbing's own.
  for (let i = 0, s = dt / 2; i < 2; i++) it.v.addScaledVector(D.subVectors(rest, it.at), pull * s).multiplyScalar(Math.exp(-drag * s)), it.at.addScaledVector(it.v, s);
  D.subVectors(it.at, rest);
  if (!still) D.add(S.set(Math.sin(t * 0.7 + it.phase), Math.sin(t * 0.53 + it.phase * 2), Math.sin(t * 0.61 + it.phase * 3)).multiplyScalar(stir));
  const l = D.length();
  if (l > far) D.multiplyScalar(far / l), it.at.copy(rest).add(D);
  it.settled = still && l < 0.0005 && it.v.lengthSq() < 1e-6;
  out.copy(D).applyQuaternion(Q.copy(p.quaternion).invert());
  if (!cloth) return;
  // It does not stretch: its hem goes round the hand that holds it. The middle comes after the hem's own movement: an S.
  const tail = S.copy(it.end!).sub(D.fromArray(p.def.grips[0].at)), long = tail.length();
  out.add(tail).setLength(long).sub(tail);
  own.pTail.value.copy(tail).divideScalar(long * long);
  own.pBend.value.lerp(D.copy(it.v).applyQuaternion(Q).multiplyScalar(-0.09).clampLength(0, 0.05), Math.min(1, dt * 5));
}

/** What holds things to the walls, and the soft shade under them: one instanced mesh a kind. */
class Walls {
  readonly root = new Group();
  moved = true;
  /** The module the eye is in. */
  eye: CellId | null = null;
  private here: CellId | null = null;
  private kinds = new Map<Home["kind"], { mesh: InstancedMesh; who: Item[] }>();
  private shade: InstancedMesh;

  constructor(files: PropFiles, detail: Parameters<typeof propMaterial>[0], items: Item[]) {
    for (const kind of ["velcro", "clip", "strap", "loop"] as const) {
      const s = files.shapes.get(`home-${kind}`), who = items.filter((i) => homes[i.name].kind === kind);
      if (!s || !who.length) continue;
      const mesh = new InstancedMesh(s.geometry, propMaterial(detail, files.sheet, s.lo, s.step, false), who.length);
      mesh.frustumCulled = false;
      this.kinds.set(kind, { mesh, who }), this.root.add(mesh);
    }
    const g = new PlaneGeometry(1, 1);
    this.shade = new InstancedMesh(g, SHADE, items.length);
    g.setAttribute("aBox", new InstancedBufferAttribute(new Float32Array(items.length * 4), 4));
    this.shade.frustumCulled = false;
    this.shade.renderOrder = -1;
    this.root.add(this.shade);
    this.root.traverse((o) => (o.matrixAutoUpdate = false));
  }

  update(items: Item[], here: CellId | null) {
    if (!this.moved && here === this.here) return;
    (this.moved = false), (this.here = here);
    const from = here && HOPS.get(here), off = (it: Item) => !!from && (from.get(homes[it.name].cell) ?? 9) > FAR;
    for (const { mesh, who } of this.kinds.values()) who.forEach((it, i) => mesh.setMatrixAt(i, off(it) ? M.makeScale(0, 0, 0) : piece(it, M))), (mesh.instanceMatrix.needsUpdate = true);
    const box = this.shade.geometry.getAttribute("aBox") as InstancedBufferAttribute;
    items.forEach((it, i) => {
      const h = homes[it.name], q = wallQuat(h), { lo, hi } = extent(it.name, q.clone().invert().multiply(homePose(it.name).quat)), w = hi.x - lo.x, t = hi.y - lo.y;
      P.set(0, 0, 0.0012).applyQuaternion(q).add(D.fromArray(h.wall));
      this.shade.setMatrixAt(i, off(it) || it.home < 0.05 ? M.makeScale(0, 0, 0) : M.compose(P, q, S.set(w + 0.07, t + 0.07, 1)));
      box.setXYZW(i, w + 0.07, t + 0.07, 0.035, 0.62 * it.home);
    });
    this.shade.instanceMatrix.needsUpdate = box.needsUpdate = true;
  }
}

/** Where a home's piece is and how far it is stretched. */
function piece(it: Item, out: Matrix4) {
  const h = homes[it.name], { back, hold } = PROPS[it.name], q = wallQuat(h), off = back[1];
  // Where on the wall: under the place it is held by.
  const { at, quat } = homePose(it.name);
  P.fromArray(hold?.at ?? [0, 0, 0]).applyQuaternion(quat).add(at);
  D.fromArray(h.out).normalize();
  P.addScaledVector(D, -D.dot(A.fromArray(h.wall).negate().add(P)));
  if (h.kind === "clip") { const s = hold!.size / 0.015; return out.compose(P, q, S.set(s, s, off / 0.0195)); }
  if (h.kind === "strap") {
    // Tight over the thing; flat on the wall when that is gone.
    const deep = 2 * off - 0.001 + 0.0015;
    return out.compose(P, q, S.set(hold!.size / 0.1, 1, (deep / 0.05) * (0.09 + 0.91 * it.home)));
  }
  if (h.kind === "loop") return out.compose(P, q, S.set(1, 1, 1));
  // Velcro: on a block, if there is a gap to fill.
  return out.compose(P, q, S.set(1, 1, hold ? hold.size / 0.0014 : 1));
}

const SHADE = new ShaderMaterial({
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -2,
  vertexShader: `attribute vec4 aBox; varying vec2 vP; varying vec4 vBox;
void main() { vP = position.xy * aBox.xy; vBox = aBox; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec2 vP; varying vec4 vBox;
void main() {
  vec2 q = abs(vP) - vBox.xy * 0.5 + vBox.z + 0.012; // a rounded box, a little smaller than the thing
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.006, a = 1.0 - smoothstep(-0.012, 0.032, d);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * vBox.w);
}`,
});
