import { Box3, type BufferGeometry, DataTexture, FloatType, Group, type IUniform, Matrix4, Mesh, NearestFilter, Object3D, Quaternion, RGBAFormat, type ShaderMaterial, Vector3, PerspectiveCamera, type Camera, type Texture, type WebGLRenderer } from "three";
import type { ControlDef, ControlKind, HandShape, Interactions, V3 } from "../interact";
import { type Asset, type Cluster, COARSEST, FAR, levelAt, loadAsset, LOD, type NodeMeta, type Pose, Stock } from "./asset";
import { compiled, detailTexture, materialTable } from "./detail";
import { makeGlass } from "./glass";
import { makeLabels } from "./labels";
import { air, EXPOSURE, stationMatrix, stationUniforms } from "./light";
import { closeness, moduleMaterials, sharedUniforms, type Shared } from "./material";
import { type Mirror, newMirror, takeMirror } from "./mirror";
import { makeScreens } from "./screens";
import { ALL, inView, type Sight } from "./sight";

/**
 * A module made by scripts/station/: loads its files, unpacks them a slice a frame, and is then one Group in station space:
 * a few dozen meshes, its labels and its screens. Controls are in those meshes too; each has a plain Object3D (`node(id)`)
 * and whoever moves that moves the switch.
 *
 * Every mesh always has its coarsest level on the graphics card. Finer ones are made when the viewer comes near, a slice a
 * frame, and let go when he has been away for a while; until one is there the next best stands in.
 */
const deg = Math.PI / 180;
const DEFAULT_USE = () => {};

/** The controls' poses for the shaders: per control three rows of a matrix (from rest to now) and how open it is. */
class Nodes {
  readonly texture: DataTexture;
  readonly objects: Object3D[] = [];
  private rest: Matrix4[] = [];
  private last: Float32Array;
  private data: Float32Array;

  constructor(readonly metas: NodeMeta[], root: Object3D) {
    const n = metas.length + 1;
    this.data = new Float32Array(n * 16);
    this.last = new Float32Array(metas.length * 7);
    for (let i = 0; i < n; i++) this.data.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], i * 16);
    this.texture = new DataTexture(this.data, 4, n, RGBAFormat, FloatType);
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.texture.needsUpdate = true;
    metas.forEach((m, i) => {
      const o = new Object3D(), par = m.in ? this.objects[m.in - 1] : root, w = pose(m.at);
      this.rest.push(w.clone().invert());
      if (m.in) w.premultiply(this.rest[m.in - 1]); // in the frame of what it rides on
      w.decompose(o.position, o.quaternion, o.scale);
      o.name = m.id;
      o.updateMatrix(), (o.matrixAutoUpdate = false); // hundreds of them, and hardly one moves: update() below sees to it
      par.add(o);
      this.objects.push(o);
      this.keep(i);
    });
  }
  private keep(i: number) { const o = this.objects[i], p = o.position, q = o.quaternion; this.last.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], i * 7); }
  private moved(i: number) { const o = this.objects[i], p = o.position, q = o.quaternion, l = this.last, k = i * 7; return Math.abs(p.x - l[k]) + Math.abs(p.y - l[k + 1]) + Math.abs(p.z - l[k + 2]) + Math.abs(q.x - l[k + 3]) + Math.abs(q.y - l[k + 4]) + Math.abs(q.z - l[k + 5]) + Math.abs(q.w - l[k + 6]) > 1e-6; }

  /** Tell the graphics card what moved. True when something large did. */
  update() {
    let any = false;
    const now = this.now;
    for (let i = 0; i < this.objects.length; i++) {
      const m = this.metas[i], par = m.in - 1, dirty = this.moved(i) || (par >= 0 && this.turned[par]);
      this.turned[i] = dirty;
      if (!dirty) continue;
      any = true;
      this.keep(i);
      const o = this.objects[i];
      o.updateMatrix();
      const w = (now[i] ??= new Matrix4()).compose(o.position, o.quaternion, ONE);
      if (par >= 0) w.premultiply(this.pose(par));
      const d = M1.multiplyMatrices(w, this.rest[i]).elements, k = (i + 1) * 16, t = this.data;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) t[k + r * 4 + c] = d[c * 4 + r];
      // How far from rest: a door at 60 degrees or a drawer at 15 cm counts as open.
      // From where the light was baked, that is: a hatch that is baked open counts as "away" when it is shut.
      const f = m.baked ? M1.multiplyMatrices(w, (this.baked[i] ??= pose(m.baked).invert())).elements : d;
      const angle = Math.acos(Math.min(1, Math.max(-1, (f[0] + f[5] + f[10] - 1) / 2))), slide = m.motion === "slide" ? Math.hypot(f[12], f[13], f[14]) : 0;
      t[k + 12] = Math.min(1, m.motion === "slide" ? slide / 0.15 : angle / 1.05);
    }
    if (any) this.texture.needsUpdate = true;
    return any;
  }
  private now: Matrix4[] = [];
  private baked: Matrix4[] = [];
  private turned: boolean[] = [];
  /** Where control i is now, in the station. */
  pose(i: number): Matrix4 { return (this.now[i] ??= this.rest[i].clone().invert()); }
}
const ONE = new Vector3(1, 1, 1), M1 = new Matrix4(), E = new Vector3(), Q1 = new Quaternion();
const pose = (p: Pose) => new Matrix4().compose(new Vector3(p[0], p[1], p[2]), new Quaternion(p[3], p[4], p[5], p[6]).normalize(), ONE);

const boxOf = (g: BufferGeometry) => g.boundingSphere!.getBoundingBox(new Box3());

interface Tile {
  c: Cluster;
  mesh: Mesh<BufferGeometry, ShaderMaterial>;
  levels: (BufferGeometry | null)[];
  /** When each level was last wanted (frames). */
  used: number[];
  /** The level it is shown at, the one it should be, and how far it is. */
  now: number;
  want: number;
  d: number;
}
/** Made ahead of the viewer (m); let go after so many frames unwanted; at most so much of finer levels (bytes). */
const AHEAD = 0.35, STALE = 400, ROOM = 26e6;

export interface Hooks {
  /** What a control does in the station's systems. `use` is the id given in Python (`rpc:LA1A3A:1`…). */
  use?(use: string, value: number, detent: number): void;
}

export class StationModule {
  readonly root = new Group();
  readonly nodes: Nodes;
  readonly mirrors: Mirror[];
  readonly shared: Shared;
  private meshes: { mesh: Mesh; far: number; box: Box3 }[] = [];
  private tiles: Tile[] = [];
  /** By bay, then `closeness`. */
  private materials: ShaderMaterial[][] = [];
  private job: { tile: Tile; level: number; run: Generator<void, BufferGeometry> } | null = null;
  private frame = 0;
  private sight = ALL;
  private shot: Generator<void> | null = null;
  private queue: number[] = [];
  private level = { lamps: 1, emergency: 0, day: 1 };
  private sheet: ShaderMaterial | null = null;
  private panes: Mesh | null = null;
  /** bytes: of geometry on the graphics card now. */
  stats = { vertices: 0, triangles: 0, letters: 0, bytes: 0, drawn: 0 };

  private constructor(readonly asset: Asset, detail: Texture, private readonly stock: Stock) {
    const h = asset.head;
    this.root.name = `kit-${h.cell}`;
    this.nodes = new Nodes(h.nodes, this.root);
    const V = (a: readonly number[]) => new Vector3(a[0], a[1], a[2]);
    const box = air.add(asset);
    this.shared = sharedUniforms({ table: materialTable(), detail, light: asset.lightmap, size: h.size, scale: h.scale * EXPOSURE, box, look: air.look(h.cell), nodes: this.nodes.texture, lo: stock.lo, step: stock.step, room: [V(h.room[0]), V(h.room[1])] });
    this.mirrors = h.probes.map((p) => newMirror(V(p)));
  }

  /** Load and unpack a module; `yield`s are places to stop for this frame. */
  static async load(cell: string) { return loadAsset(cell); }

  static *build(asset: Asset, renderer: WebGLRenderer): Generator<void, StationModule> {
    const stock = yield* Stock.unpack(asset), m = new StationModule(asset, yield* detailTexture(renderer), stock);
    m.stats.vertices = stock.vertices, m.stats.triangles = stock.triangles;
    m.materials = m.mirrors.map((x) => moduleMaterials(m.shared as Record<string, IUniform>, { texture: x.target.texture, at: x.at }));
    yield;
    for (const c of stock.clusters) {
      const g = yield* stock.build(c, COARSEST), k = m.tiles.length;
      // All three programs are in use somewhere now, so that all three are compiled below.
      const mesh = new Mesh(g, m.materials[c.bay][k % 3]);
      mesh.matrixAutoUpdate = false;
      m.root.add(mesh);
      m.tiles.push({ c, mesh, levels: LOD.map((_, i) => (i === COARSEST ? g : null)), used: LOD.map(() => 0), now: COARSEST, want: COARSEST, d: 1e9 });
      m.stats.bytes += g.userData.bytes;
      yield;
    }
    const labels = yield* makeLabels(asset, m.shared as Record<string, IUniform>);
    m.stats.letters = labels.letters;
    for (const c of labels.chunks) { const o = m.put(new Mesh(c.geometry, labels.material), c.far, boxOf(c.geometry)); o.renderOrder = 1; }
    const screens = makeScreens(asset, m.shared as Record<string, IUniform>);
    if (screens) m.put(new Mesh(screens.geometry, screens.material), 1e9, boxOf(screens.geometry)), (m.sheet = screens.material);
    const glass = makeGlass(asset, m.shared as Record<string, IUniform>);
    if (glass) (m.panes = m.put(new Mesh(glass.geometry, glass.material), 1e9, boxOf(glass.geometry))).renderOrder = 2;
    m.queue = m.mirrors.map((_, i) => i);
    yield* compiled(renderer, m.root, new PerspectiveCamera(), m.mirrors[0].target);
    return m;
  }
  private put(mesh: Mesh, far: number, box: Box3) {
    mesh.matrixAutoUpdate = false;
    this.root.add(mesh);
    this.meshes.push({ mesh, far, box });
    return mesh;
  }

  /** The object that moves a control (or a hatch: "hatch:lab-fwd"). */
  node(id: string) { const i = this.asset.head.nodes.findIndex((n) => n.id === id); return i < 0 ? null : this.nodes.objects[i]; }

  /** Lamps 0..1. The mirrors dim with them at once and are taken again when the change is over. */
  setLight(lamps: number, emergency: number, day = this.level.day) {
    if (!air.level(this.asset.head.cell, lamps, emergency, day)) return;
    this.level = { lamps, emergency, day };
    this.shared.mLevels.value.set(lamps, emergency, day);
    this.stale = 12;
  }

  /** Moves whatever follows a control (`NodeMeta.follow`) to where it belongs at this value (degrees or metres, as in Python). */
  follow(id: string, value: number) {
    const nodes = this.asset.head.nodes;
    let shut = 0, shutters = 0;
    nodes.forEach((m, i) => {
      if (!m.follow) return;
      const [a, b] = m.range, o = this.nodes.objects[i];
      if (m.follow[0] === id) {
        const x = Math.max(Math.min(a, b), Math.min(Math.max(a, b), value * m.follow[1])), q = Q1.set(m.at[3], m.at[4], m.at[5], m.at[6]).normalize(), axis = E.set(...m.axis);
        this.followed[i] = (x - a) / (b - a || 1);
        o.position.set(m.at[0], m.at[1], m.at[2]);
        if (m.motion === "turn") o.quaternion.copy(q).multiply(Q2.setFromAxisAngle(axis, x * deg));
        else o.quaternion.copy(q), o.position.add(axis.multiplyScalar(x).applyQuaternion(q));
      }
      if (m.id.startsWith("shutter:")) shutters++, (shut += this.followed[i] ?? 0);
    });
    // Daylight comes in past the shutters that are open.
    if (shutters) this.setLight(this.level.lamps, this.level.emergency, 1 - (0.8 * shut) / shutters);
  }
  /** How far each follower has gone, 0..1. */
  private followed: number[] = [];
  private stale = 0;
  /** For measuring: one level of detail everywhere. */
  coarse: number | null = null;

  /** Once a frame, before drawing. eye: the viewer, in the station; seen: how much of it can be, if any (sight.ts). */
  update(eye: Vector3, seen: Sight | null = ALL) {
    this.frame++;
    if ((this.root.visible = !!seen)) (this.sight = seen!), this.nodes.update(), this.pick(eye), this.stream(); // what moved meanwhile is found then
    else {
      this.job = null;
      for (const t of this.tiles) (t.now = t.want = COARSEST), (t.mesh.geometry = t.levels[COARSEST]!);
      this.tidy();
    }
    if (this.stale && --this.stale === 0) this.queue = this.mirrors.map((_, i) => i).sort((a, b) => this.mirrors[a].at.distanceTo(eye) - this.mirrors[b].at.distanceTo(eye));
    // The mirrors were taken at some light level: until they are taken again they follow it.
    const now = this.total;
    for (let i = 0; i < this.mirrors.length; i++) this.materials[i][0].uniforms.mMirrorGain.value = this.mirrors[i].taken > 0 ? now / this.mirrors[i].taken : 0;
  }
  /** What is worth drawing from here, and how finely. */
  private pick(eye: Vector3, seen = this.sight) {
    for (const m of this.meshes) m.mesh.visible = m.box.distanceToPoint(eye) < m.far && inView(seen, m.box, eye);
    this.stats.drawn = 0;
    for (const t of this.tiles) {
      const d = (t.d = t.c.box.distanceToPoint(eye)), { size } = t.c;
      if (!(t.mesh.visible = d < FAR[size] && inView(seen, t.c.box, eye))) { (t.want = COARSEST), (t.d = 1e9); continue; }
      // A step to and fro on a border doesn't change anything.
      let k = this.coarse ?? levelAt(d);
      if (this.coarse === null && k !== t.now && (levelAt(d * 1.05) === t.now || levelAt(d * 0.95) === t.now)) k = t.now;
      t.want = k;
      t.used[k] = this.frame;
      let g = t.levels[k], at = k;
      for (let i = 1; !g; i++) (g = t.levels[(at = k - i)] ?? t.levels[(at = k + i)] ?? null);
      t.now = at;
      t.mesh.geometry = g;
      t.mesh.material = this.materials[t.c.bay][closeness(d)];
      // Near before far, so that what is hidden isn't shaded.
      t.mesh.renderOrder = -100 + Math.min(d, 50);
      if (!g.userData.triangles) t.mesh.visible = false; // too small to be anything at this level
      this.stats.drawn += g.userData.triangles;
    }
  }

  /** Make the finer levels that are missing, nearest first, for so long (ms); let go of what nobody looks at. True while there is more. */
  private stream(ms = 0) {
    // Something close that is still coarse, as on coming aboard, is worth a little more of the frame. The modules seen through a
    // hatchway take turns of a quarter millisecond: five of them in a row would otherwise cost as much as drawing them.
    const close = this.tiles.some((t) => t.d < 1.2), end = performance.now() + (ms || (!close ? 0.25 : this.tiles.some((t) => t.d < 1.2 && t.now > t.want + 1) ? 4 : 1.2));
    do {
      if (!this.job) {
        let best: Tile | null = null, level = 0, d = 1e9;
        for (const t of this.tiles) {
          if (t.d === 1e9) continue; // not in sight
          const ahead = this.coarse ?? levelAt(Math.max(0, t.d - AHEAD));
          t.used[ahead] = this.frame;
          // What is wanted now comes before what may be wanted soon.
          if (!t.levels[t.want] && t.d < d) (best = t), (level = t.want), (d = t.d);
          else if (!t.levels[ahead] && t.d + 100 < d) (best = t), (level = ahead), (d = t.d + 100);
        }
        if (!best) { this.tidy(); return false; }
        this.job = { tile: best, level, run: this.stock.build(best.c, level, 2500) };
      }
      const r = this.job.run.next();
      if (!r.done) continue;
      const { tile, level } = this.job;
      tile.levels[level] = r.value;
      tile.used[level] = this.frame;
      this.stats.bytes += r.value.userData.bytes;
      this.job = null;
      this.tidy();
    } while (performance.now() < end);
    return true;
  }
  private tidy() {
    let fine = 0, old: Tile | null = null, level = 0;
    for (const t of this.tiles) for (let k = 0; k < COARSEST; k++) {
      const g = t.levels[k];
      if (!g) continue;
      fine += g.userData.bytes;
      if (k !== t.now && t.used[k] < this.frame - 1 && (!old || t.used[k] < old.used[level])) (old = t), (level = k);
    }
    if (!old || (fine < ROOM && this.frame - old.used[level] < STALE)) return;
    const g = old.levels[level]!;
    this.stats.bytes -= g.userData.bytes;
    g.dispose();
    old.levels[level] = null;
  }
  /** All that is wanted from here, at once: for the first look at a module, and for pictures. */
  settle(eye: Vector3) { do this.pick(eye); while (this.stream(1e9)); this.pick(eye); }

  private get total() { return this.level.lamps + this.level.emergency * 0.06 + 0.01; }

  near(eye: Vector3) { let k = 0, d = 1e9; this.mirrors.forEach((m, i) => { const x = m.at.distanceToSquared(eye); if (x < d) (d = x), (k = i); }); return k; }
  /** Let what moves see this module in its shine (the module the viewer is in). */
  reflectIn(eye: Vector3) {
    const m = this.mirrors[this.near(eye)], u = stationUniforms, s = this.shared;
    u.sMirror.value = m.target.texture, u.sMirrorAt.value.copy(m.at), u.sRoomLo.value.copy(s.mRoomLo.value), u.sRoomHi.value.copy(s.mRoomHi.value);
    u.sMirrorGain.value = m.taken > 0 ? this.total / m.taken : 0;
  }

  /** Work on the mirrors: a face or two levels a call. True while there is more to do. */
  mirror(renderer: WebGLRenderer, scene: Object3D = this.root) {
    if (!this.shot) {
      const i = this.queue.shift();
      if (i === undefined) return false;
      const m = this.mirrors[i], t = this.total, me = this;
      this.shot = (function* () {
        yield* takeMirror(renderer, m, me.root, scene, (on, eye) => {
          me.shared.mCapture.value = on ? 1 : 0;
          if (on) E.copy(stationUniforms.sEye.value), stationUniforms.sEye.value.copy(eye);
          else stationUniforms.sEye.value.copy(E);
          if (on) { // it is a small picture
            for (const x of me.meshes) x.mesh.visible = x.box.distanceToPoint(eye) < (x.far < 100 ? x.far * 0.3 : x.far);
            for (const t of me.tiles) (t.mesh.visible = t.c.box.distanceToPoint(eye) < [1.5, 3, 1e9][t.c.size]), (t.mesh.geometry = t.levels[COARSEST]!), (t.mesh.material = me.materials[t.c.bay][0]);
            if (me.panes) me.panes.visible = false;
          } else me.pick(E);
        });
        m.taken = t;
      })();
    }
    if (this.shot.next().done) this.shot = null;
    return true;
  }

  /** Screens on or off (a tripped breaker). */
  power(on: number) { if (this.sheet) this.sheet.uniforms.mOn.value = on; }

  /** Hands' things: rails, controls. All ids begin with the cell's name, so `things.remove("lab:")` takes them out again. */
  register(things: Interactions, hooks: Hooks = {}) {
    const h = this.asset.head, R = (a: readonly number[], q: Quaternion): V3 => { const v = E.set(a[0], a[1], a[2]).applyQuaternion(q); return [v.x, v.y, v.z]; };
    h.holds.forEach((x, i) => { if (!x[11]) things.addHold({ id: `${h.cell}:hold${i}`, a: [x[0], x[1], x[2]], b: [x[3], x[4], x[5]], radius: x[6], out: [x[7], x[8], x[9]], kind: x[10] }); });
    h.nodes.forEach((m, i) => {
      if (!m.id.startsWith(`${h.cell}:`)) return; // hatches are the interior's
      const q = Q1.set(m.at[3], m.at[4], m.at[5], m.at[6]).clone().normalize(), at = E.set(...m.grip).applyQuaternion(q).add(new Vector3(m.at[0], m.at[1], m.at[2])).toArray() as unknown as V3;
      const k = m.motion === "turn" ? deg : 1, on = hooks.use ?? DEFAULT_USE;
      const def: ControlDef = {
        id: m.id, kind: m.kind as ControlKind, label: m.label ?? m.id, motion: m.motion, pivot: [m.at[0], m.at[1], m.at[2]], axis: R(m.axis, q), range: [m.range[0] * k, m.range[1] * k],
        detents: m.detents?.map((x) => x * k), value: m.value === undefined ? undefined : m.value * k, spring: m.spring === undefined ? undefined : m.spring * k, node: this.nodes.objects[i], tool: m.tool, size: m.size,
        grip: { shape: m.shape as HandShape, at, out: R(m.out, q), axis: m.along && R(m.along, q), radius: m.radius },
      };
      const led = h.nodes.some((n) => n.follow?.[0] === m.id);
      if (led) this.follow(m.id, m.value ?? m.detents?.[0] ?? m.range[0]);
      if (m.use || led) def.onChange = (v) => {
        if (led) this.follow(m.id, v / k);
        if (!m.use) return;
        const d = def.detents ?? def.range;
        let best = 0;
        d.forEach((x, j) => { if (Math.abs(x - v) < Math.abs(d[best] - v)) best = j; });
        on(m.use, v, best);
      };
      things.addControl(def);
    });
  }

  dispose() {
    for (const m of this.meshes) m.mesh.geometry.dispose();
    for (const t of this.tiles) for (const g of t.levels) g?.dispose();
    for (const m of this.materials.flat()) m.dispose();
    for (const m of this.mirrors) m.target.dispose();
    this.asset.lightmap.dispose();
    this.sheet?.uniforms.mPage.value.dispose();
    this.nodes.texture.dispose();
    this.root.removeFromParent();
  }
}

/**
 * A hatch on its way: t 0 shut in its frame, 1 open. One with motion "turn" swings on its hinge, from range[0] to range[1]. The
 * others end hanging flat under the overhead (hatch_open in structure.py): first straight off the seal, then the head runs
 * back along the rails while the foot swings up, like a garage door.
 */
export function hatchPose(o: Object3D, meta: Pick<NodeMeta, "at" | "motion" | "axis" | "range">, t: number, half = 0.55, y = 0.875) {
  const shut = meta.at;
  if (meta.motion === "turn") {
    const [a, b] = meta.range;
    o.position.set(shut[0], shut[1], shut[2]);
    o.quaternion.set(shut[3], shut[4], shut[5], shut[6]).normalize().multiply(Q2.setFromAxisAngle(E.set(...meta.axis), (a + (b - a) * t * t * (3 - 2 * t)) * deg));
    return;
  }
  const pull = Math.min(1, t / 0.18), s = Math.max(0, (t - 0.18) / 0.82), a = s * s * (3 - 2 * s) * (Math.PI / 2);
  const z0 = 0.17 * pull * pull * (3 - 2 * pull), z = z0 + half * Math.sin(a), up = y * Math.min(1, s * 2.4) ** 1.0 - half * Math.cos(a) * Math.min(1, s * 2.4);
  Q1.set(shut[3], shut[4], shut[5], shut[6]).normalize();
  o.position.set(0, s > 0 ? Math.min(y, Math.max(0, up)) : 0, z).applyQuaternion(Q1).add(E.set(shut[0], shut[1], shut[2]));
  o.quaternion.copy(Q1).multiply(Q2.setFromAxisAngle(XA, a));
}
const Q2 = new Quaternion(), XA = new Vector3(1, 0, 0);

/** Once a frame: where the viewer is, for all station materials. */
export function stationFrame(root: Object3D, camera: Camera) {
  root.updateWorldMatrix(true, false);
  stationMatrix.value.copy(root.matrixWorld).invert();
  stationUniforms.sEye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(stationMatrix.value);
  air.update();
}
