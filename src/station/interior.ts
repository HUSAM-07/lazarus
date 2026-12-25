import { Box3, BufferAttribute, BufferGeometry, type Camera, Color, DoubleSide, Frustum, Group, Matrix4, Mesh, MeshBasicMaterial, Vector3, type WebGLRenderer } from "three";
import { interiorKit, tileUV } from "./atlas";
import { type BuiltCell, type Interactable, buildCell } from "./build";
import type { Interactions } from "./interact";
import type { Asset } from "./kit/asset";
import { stationUniforms } from "./kit/light";
import { type Hooks, hatchPose, stationFrame, StationModule } from "./kit/module";
import { type AirBox, type CellId, type HatchDef, CELLS, HATCHES, airBoxes, hatchById } from "./layout";
import { ALL, inSight, inView, type Sight } from "./kit/sight";
import { MeshBuilder } from "./mesh";

/**
 * The inside of Harbor. Nothing here exists until someone first heads for a
 * hatch: then `prepare()` starts a build that runs a few milliseconds a frame
 * (the hatch procedure takes long enough to hide it). Once built:
 *
 *  - the whole interior is one Group in station space, hidden while you're outside;
 *  - every module is a cell of ≤ 4 meshes (shell, glow, detail, doors); the
 *    detail of cells more than a hatch away is not drawn (cell LOD);
 *  - lighting is baked into vertex colours; a module's light level is one
 *    colour on its materials, driven by the power system (a tripped breaker
 *    darkens exactly the module it feeds);
 *  - free space is a list of boxes, so collision is a handful of comparisons.
 *
 * Modules named in BUILT come from scripts/station/ instead (docs/station/kit.md): their files are fetched when the hatch
 * procedure starts, their hatches and items replace the drawn ones, and if a file will not load the old module stands in.
 */
/** Modules with windows to space (the other glass is inside: cabinets, gloveboxes). */
const WINDOWS = new Set<CellId>(["cup", "jpm", "sm"]);
const FRUSTUM = new Frustum(), TO_CLIP = new Matrix4();
const BUILT = new Set<CellId>(["pma2", "nod2", "col", "jpm", "lab", "nod1", "nod3", "cup", "airlk", "pma1", "fgb", "sm"]);

interface CellRuntime {
  id: CellId;
  group: Group;
  detail: Mesh;
  shellMat: MeshBasicMaterial;
  detailMat: MeshBasicMaterial;
  glowMat: MeshBasicMaterial;
  /** 0 dark … 1 normal. */
  light: number;
  /** Emergency lighting tint mix (0 normal, 1 emergency). */
  emergency: number;
  near: CellId[];
}

/** What of a door moves: the old ones turn on a hinge, the new ones run up under the overhead. */
type Pose = (t: number) => void;

interface Door {
  def: HatchDef;
  pose: Pose;
  seconds: number;
  /** 0 closed … 1 open; the target follows `open`. */
  t: number;
  open: boolean;
  /** It has a window: what is behind it can be seen when it is shut. */
  glazed?: boolean;
}

/** A shut door keeps you this far from its middle plane (m). */
const DOOR = 0.06;
/** A cabin's door is no way in below this (radians). What is behind it then starts here (m from the module's middle): too small for a body, so that no long frame puts him through the door. */
const AJAR = 1.05, CABIN = 1;
/** Build time a frame (ms): polite while he flies, more once the hatch is opening and there is nothing to steer. */
export const BUDGET = { flying: 3, waiting: 14 };
/** "frame": nothing more until the next one. */
type Step = void | "frame";

export class Interior {
  readonly root = new Group();
  readonly labels = interiorKit().labels;
  readonly atlas = interiorKit().atlas;
  private readonly boxes = airBoxes();
  /** Cabins with a door shut. */
  private readonly shut = new Set<AirBox>();
  /** The free air as the hatches stand: a shut one parts its passage in two, up to the door from each side. */
  air: readonly AirBox[] = this.boxes;
  readonly items: Interactable[] = [];
  readonly doors = new Map<string, Door>();
  readonly cells = new Map<CellId, CellRuntime>();
  /** 0..1 build progress (geometry, then the atlas). */
  progress = 0;
  ready = false;
  private job: Generator<Step> | null = null;
  private baseMat: MeshBasicMaterial;
  private doorMat: MeshBasicMaterial;
  private tmp = new Vector3();
  /** The modules made by scripts/station/, by cell. */
  readonly modules = new Map<CellId, StationModule>();
  /** What stands out from the modules' walls, and the box round all of it. */
  private solids: { box: Box3; list: number[][] }[] = [];
  /** The windows to space, and the modules that can be seen now (null: all may be). */
  private panes: { cell: CellId; box: Box3 }[] = [];
  private seen: Map<CellId, Sight> | null = null;
  private assets = new Map<CellId, Asset | null>();
  private renderer: WebGLRenderer | null = null;
  private hook = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));

  constructor() {
    this.root.visible = false;
    this.root.name = "harbor-interior";
    this.baseMat = new MeshBasicMaterial({ map: this.atlas.texture, vertexColors: true, side: DoubleSide });
    this.doorMat = this.baseMat.clone();
    // Draws nothing; it is first in line each frame, and so hands us the renderer and where the camera ended up.
    this.hook.geometry.setAttribute("position", new BufferAttribute(new Float32Array(9), 3));
    this.hook.geometry.setDrawRange(0, 0);
    this.hook.frustumCulled = false;
    this.hook.renderOrder = -1e9;
    this.hook.onBeforeRender = (renderer: WebGLRenderer, _scene: unknown, camera: Camera) => {
      this.renderer = renderer;
      if (this.root.visible && this.modules.size && !this.taking) stationFrame(this.root, camera);
    };
  }
  private taking = false;

  /** Start building (idempotent). */
  prepare() {
    if (this.job || this.ready) return;
    // Beside the root, not in it: the root is hidden until you are aboard, and modules need the renderer before that.
    (this.root.parent ?? this.root).add(this.hook);
    for (const id of BUILT) StationModule.load(id).then((a) => this.assets.set(id, a), (e) => (console.warn(e), this.assets.set(id, null)));
    this.job = this.build();
  }

  /** Run the build for up to `budget` milliseconds. Call once a frame. */
  pump(budget: number) {
    if (!this.job) return;
    const t0 = performance.now();
    while (performance.now() - t0 < budget) {
      const r = this.job.next();
      if (r.value === "frame") return;
      if (r.done) {
        this.job = null;
        this.ready = true;
        this.progress = 1;
        return;
      }
    }
  }

  private *build(): Generator<Step> {
    const total = CELLS.length + 1;
    let n = 0;
    // Geometry first: it allocates the location labels the atlas then draws.
    for (const def of CELLS) {
      if (BUILT.has(def.id)) {
        while (!this.assets.has(def.id) || !this.renderer) yield "frame";
        const asset = this.assets.get(def.id);
        if (asset) {
          const m = yield* StationModule.build(asset, this.renderer);
          this.addModule(def.id, m);
          // Its mirrors: a face a frame, before anyone sees them.
          this.root.updateWorldMatrix(true, true);
          while (this.reflect(m)) yield "frame";
          this.progress = (++n / total) * 0.6;
          continue;
        }
      }
      const gen = buildCell(def, this.labels);
      let r = gen.next();
      while (!r.done) {
        yield;
        r = gen.next();
      }
      this.addCell(r.value);
      this.progress = (++n / total) * 0.6;
      yield;
    }
    for (const h of HATCHES) if (h.passage && h.closable) this.addDoor(h);
    yield;
    let k = 0;
    for (const _ of this.atlas.steps()) {
      this.progress = 0.6 + Math.min(0.39, (k++ / 60) * 0.39);
      yield;
    }
  }

  private addModule(id: CellId, m: StationModule) {
    this.modules.set(id, m);
    const list = m.asset.head.solids, box = new Box3();
    for (const [x0, y0, z0, x1, y1, z1] of list) box.expandByPoint(this.tmp.set(x0, y0, z0)).expandByPoint(this.tmp.set(x1, y1, z1));
    this.solids.push({ box, list });
    if (WINDOWS.has(id)) for (const g of m.asset.head.glass ?? []) this.panes.push({ cell: id, box: new Box3().setFromCenterAndSize(new Vector3(g.at[0], g.at[1], g.at[2]), new Vector3(1.1, 1.1, 1.1)) });
    this.root.add(m.root);
    for (const p of m.asset.head.points) this.items.push({ id: p.id, kind: p.kind, cell: id, label: p.label, at: new Vector3(...p.at) });
  }

  /** One step of a module's mirrors. False: none to take. */
  private reflect(m: StationModule) {
    if (!this.renderer) return false;
    this.taking = true;
    const shown = this.root.visible;
    this.root.visible = true;
    const more = m.mirror(this.renderer);
    this.root.visible = shown;
    this.taking = false;
    return more;
  }

  /** Gives the hands what the built modules have to hold and work (instead of the old rails there). */
  furnish(things: Interactions, hooks?: Hooks) {
    for (const [id, m] of this.modules) {
      things.remove(`old:${id}:rail`);
      things.remove(`${id}:`);
      m.register(things, hooks);
    }
  }

  private addCell(b: BuiltCell) {
    const def = CELLS.find((c) => c.id === b.id)!;
    const group = new Group();
    group.name = `cell-${b.id}`;
    const shellMat = this.baseMat.clone();
    const detailMat = this.baseMat.clone();
    const glowMat = new MeshBasicMaterial({ map: this.atlas.texture, vertexColors: true, toneMapped: false, color: new Color(2.1, 2.1, 2.05) });
    const shell = new Mesh(b.shell, shellMat);
    const detail = new Mesh(b.detail, detailMat);
    const glow = new Mesh(b.glow, glowMat);
    for (const m of [shell, detail, glow]) {
      m.matrixAutoUpdate = false;
      m.updateMatrix();
    }
    group.add(shell, glow, detail);
    this.root.add(group);
    const near = new Set<CellId>(def.see ?? []);
    for (const h of HATCHES) {
      if (!h.passage) continue;
      if (h.a === b.id && h.b && h.b !== "ship") near.add(h.b);
      if (h.b === b.id) near.add(h.a);
    }
    this.cells.set(b.id, { id: b.id, group, detail, shellMat, detailMat, glowMat, light: 1, emergency: 0, near: [...near] });
    this.items.push(...b.items);
  }

  /** A hinged hatch door (one mesh on a pivot at its hinge edge). */
  private addDoor(h: HatchDef) {
    const at = new Vector3(...h.at), item: Interactable = { id: `hatch:${h.id}`, kind: "hatch", cell: h.a, label: h.label, at };
    for (const m of this.modules.values()) {
      const o = m.node(`hatch:${h.id}`), meta = m.asset.head.nodes.find((n) => n.id === `hatch:${h.id}`);
      if (!o || !meta) continue;
      const door: Door = { def: h, pose: (t) => hatchPose(o, meta, t), seconds: 2.4, t: 1, open: true, glazed: m.asset.head.glass?.some((g) => m.asset.head.nodes[g.in - 1] === meta) };
      door.pose(1);
      this.doors.set(h.id, door);
      return void this.items.push(item);
    }
    const e = h.half;
    const mb = new MeshBuilder();
    const th = 0.035;
    // Door built in a local frame: plane across the hatch axis, hinge along local −X edge at the pivot.
    mb.color(0.95).box([0, -e, -th], [2 * e, e, th], tileUV(h.style === "rs" ? "hatch-rs" : "hatch-us"));
    const geo = mb.bake([], 0.85);
    const mesh = new Mesh(geo, this.doorMat);
    const pivot = new Group();
    const [x, y, z] = h.at;
    pivot.position.set(x, y, z);
    // Orient: local Z → hatch axis; hinge at −e across.
    if (h.axis === "z") pivot.position.x -= e;
    else if (h.axis === "x") {
      pivot.rotation.y = Math.PI / 2;
      pivot.position.z += e;
    } else {
      pivot.rotation.x = Math.PI / 2;
      pivot.position.x -= e;
    }
    pivot.add(mesh);
    this.root.add(pivot);
    // Open: swung ~100° about the hinge, flat against the bulkhead on the swing side.
    const door: Door = { def: h, pose: (t) => (mesh.rotation.y = -h.swing * t * t * (3 - 2 * t) * 1.75), seconds: 1.4, t: 1, open: true };
    this.doors.set(h.id, door);
    this.items.push(item);
    door.pose(1);
  }

  isOpen(id: string) {
    return this.doors.get(id)?.open ?? true;
  }

  setHatch(id: string, open: boolean) {
    const d = this.doors.get(id);
    if (!d || d.open === open) return;
    d.open = open;
    this.airing();
  }

  private airing() {
    this.air = this.boxes.flatMap((b) => (this.shut.has(b) ? [this.behind(b)] : !b.hatch || this.isOpen(b.hatch) ? [b] : this.parted(b)));
  }

  /** Per frame: a cabin with a door shut keeps out whoever is outside it (never in: `who`, of radius r, can always leave). */
  cabins(things: Interactions, who: Vector3, r: number) {
    for (const b of this.boxes) {
      if (!b.leaves) continue;
      const shut = b.leaves.some((id) => (things.control(id)?.value ?? Math.PI) < AJAR) && (this.shut.has(b) || this.air.some((a) => a !== b && inside(who, a, r)));
      if (shut === this.shut.has(b)) continue;
      shut ? this.shut.add(b) : this.shut.delete(b);
      this.airing();
    }
  }

  /** A cabin with a door shut: what is behind the door, where loose things stay. */
  private behind(b: AirBox): AirBox {
    const c: AirBox = { ...b, leaves: undefined, min: b.min.clone(), max: b.max.clone() };
    if (b.min.x > 0) c.min.x = CABIN;
    else c.max.x = -CABIN;
    return c;
  }

  /** A passage with its door shut: what is left on each side of it, as part of the module on that side. */
  private parted(b: AirBox): AirBox[] {
    const h = hatchById(b.hatch!), ax = h.axis, at = h.at[ax === "x" ? 0 : ax === "y" ? 1 : 2];
    let far = 0; // how far module `a` lies along the axis: which side is its
    for (const c of this.boxes) if (c.cell === h.a && !c.hatch) far += c.min[ax] + c.max[ax] - 2 * at;
    const [below, above] = far < 0 ? [h.a, h.b as CellId] : [h.b as CellId, h.a];
    const lo: AirBox = { ...b, max: b.max.clone(), cell: below }, hi: AirBox = { ...b, min: b.min.clone(), cell: above };
    lo.max[ax] = at - DOOR;
    hi.min[ax] = at + DOOR;
    return [lo, hi];
  }

  // ------------------------------------------------------------------ runtime

  /** Which cell holds station-local point p (null: outside). */
  cellAt(p: Vector3): CellId | null {
    for (const b of this.air) if (!b.hatch && inside(p, b, 0)) return b.cell;
    for (const b of this.air) if (b.hatch && inside(p, b, 0)) return b.cell;
    return null;
  }

  /** Is a sphere of radius r at p in free air? */
  free(p: Vector3, r: number) {
    for (const b of this.air) if (inside(p, b, r)) return true;
    return false;
  }

  /** How deep a sphere of radius r at p sits in the built modules' solid things: racks that stand out, bags, open doors (0: clear). */
  depth(p: Vector3, r: number) {
    let most = 0;
    for (const { box, list } of this.solids) {
      if (box.distanceToPoint(p) > r) continue;
      for (const [x0, y0, z0, x1, y1, z1] of list) {
        const d = Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(y0 - p.y, 0, p.y - y1), Math.max(z0 - p.z, 0, p.z - z1));
        // Inside it: by the way out, so that any move towards the outside counts as less deep.
        const k = d > 0 ? r - d : r + Math.min(p.x - x0, x1 - p.x, p.y - y0, y1 - p.y, p.z - z0, z1 - p.z);
        if (k > most) most = k;
      }
    }
    return most;
  }

  /** Per frame while inside: door animation, light levels, cell LOD around the viewer's cell. */
  update(dt: number, viewerCell: CellId | null) {
    for (const d of this.doors.values()) {
      const target = d.open ? 1 : 0;
      if (d.t !== target) {
        d.t += Math.sign(target - d.t) * Math.min(Math.abs(target - d.t), dt / d.seconds);
        d.pose(d.t);
      }
    }
    // Built modules: where you were a frame ago is near enough to choose what is worth drawing.
    const eye = stationUniforms.sEye.value;
    const seen = this.seen = viewerCell && inSight(eye, viewerCell, (id) => ((d) => !d || d.t > 0 || !!d.glazed)(this.doors.get(id)));
    for (const [id, m] of this.modules) {
      m.update(eye, seen ? seen.get(id) ?? null : ALL);
      if (id === viewerCell || !stationUniforms.sMirrorGain.value) m.reflectIn(eye);
    }
    for (const m of this.modules.values()) if (this.reflect(m)) break; // after the lights changed: a face a frame
    const near = viewerCell ? this.cells.get(viewerCell)?.near ?? [] : [];
    for (const c of this.cells.values()) {
      c.detail.visible = !viewerCell || c.id === viewerCell || near.includes(c.id);
      const l = c.light;
      const em = c.emergency;
      // Emergency: dim, cool. Normal: the baked light as is.
      c.shellMat.color.setRGB(l * (1 - em * 0.4), l * (1 - em * 0.25), l);
      c.detailMat.color.copy(c.shellMat.color);
      const g = 2.1 * Math.max(0, l - 0.25) / 0.75;
      c.glowMat.color.setRGB(g, g, g * 0.98);
    }
  }

  /** Can space be seen from here: is a window in the picture, with nothing but open hatches between? */
  seesOut(camera: Camera) {
    camera.updateMatrixWorld();
    // Everything here is chosen by where the eye is: set it now, not by the hook, which hangs outside and may be hidden.
    if (this.root.visible && this.modules.size) stationFrame(this.root, camera);
    if (!this.seen) return true;
    const eye = stationUniforms.sEye.value;
    FRUSTUM.setFromProjectionMatrix(TO_CLIP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.root.matrixWorld));
    return this.panes.some(({ cell, box }) => { const s = this.seen!.get(cell); return !!s && FRUSTUM.intersectsBox(box) && inView(s, box, eye); });
  }

  setLight(cell: CellId, level: number, emergency = 0) {
    // Its lamps are really off then: what is left comes in through the hatchways.
    this.modules.get(cell)?.setLight(level * (1 - emergency * 0.8), emergency);
    const c = this.cells.get(cell);
    if (!c) return;
    c.light = level;
    c.emergency = emergency;
  }

  /** Station-local → keep a camera point inside free air: march from `from` toward `to`, stop at the wall. */
  clampCamera(from: Vector3, to: Vector3, out: Vector3) {
    const steps = 24;
    out.copy(from);
    for (let i = 1; i <= steps; i++) {
      this.tmp.lerpVectors(from, to, i / steps);
      if (!this.free(this.tmp, 0.12) || this.depth(this.tmp, 0.12) > 0) break;
      out.copy(this.tmp);
    }
    return out;
  }
}

function inside(p: Vector3, b: AirBox, r: number) {
  return p.x >= b.min.x + r && p.x <= b.max.x - r && p.y >= b.min.y + r && p.y <= b.max.y - r && p.z >= b.min.z + r && p.z <= b.max.z - r;
}
