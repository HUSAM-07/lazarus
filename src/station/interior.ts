import { Color, DoubleSide, Group, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { interiorKit, tileUV } from "./atlas";
import { type BuiltCell, type Interactable, buildCell } from "./build";
import { type AirBox, type CellId, type HatchDef, CELLS, HATCHES, airBoxes } from "./layout";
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
 */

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

interface Door {
  def: HatchDef;
  pivot: Group;
  /** 0 closed … 1 open; the target follows `open`. */
  t: number;
  open: boolean;
}

const BUDGET_MS = 4;

export class Interior {
  readonly root = new Group();
  readonly labels = interiorKit().labels;
  readonly atlas = interiorKit().atlas;
  readonly air: AirBox[] = airBoxes();
  readonly items: Interactable[] = [];
  readonly doors = new Map<string, Door>();
  readonly cells = new Map<CellId, CellRuntime>();
  /** 0..1 build progress (geometry, then the atlas). */
  progress = 0;
  ready = false;
  private job: Generator<void> | null = null;
  private baseMat: MeshBasicMaterial;
  private doorMat: MeshBasicMaterial;
  private tmp = new Vector3();

  constructor() {
    this.root.visible = false;
    this.root.name = "harbor-interior";
    this.baseMat = new MeshBasicMaterial({ map: this.atlas.texture, vertexColors: true, side: DoubleSide });
    this.doorMat = this.baseMat.clone();
  }

  /** Start building (idempotent). */
  prepare() {
    if (this.job || this.ready) return;
    this.job = this.build();
  }

  /** Run the build for up to a few milliseconds. Call once a frame. */
  pump() {
    if (!this.job) return;
    const t0 = performance.now();
    while (performance.now() - t0 < BUDGET_MS) {
      if (this.job.next().done) {
        this.job = null;
        this.ready = true;
        this.progress = 1;
        return;
      }
    }
  }

  private *build(): Generator<void> {
    const total = CELLS.length + 1;
    let n = 0;
    // Geometry first: it allocates the location labels the atlas then draws.
    for (const def of CELLS) {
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
    const door: Door = { def: h, pivot, t: 1, open: true };
    this.doors.set(h.id, door);
    this.items.push({ id: `hatch:${h.id}`, kind: "hatch", cell: h.a, label: h.label, at: new Vector3(x, y, z) });
    this.poseDoor(door);
  }

  private poseDoor(d: Door) {
    // Open: swung ~100° about the hinge, flat against the bulkhead on the swing side.
    const mesh = d.pivot.children[0];
    const ease = d.t * d.t * (3 - 2 * d.t);
    mesh.rotation.y = -d.def.swing * ease * 1.75;
  }

  isOpen(id: string) {
    return this.doors.get(id)?.open ?? true;
  }

  setHatch(id: string, open: boolean) {
    const d = this.doors.get(id);
    if (d) d.open = open;
  }

  // ------------------------------------------------------------------ runtime

  /** Which cell holds station-local point p (null: in a passage or outside). */
  cellAt(p: Vector3): CellId | null {
    for (const b of this.air) if (!b.hatch && inside(p, b, 0)) return b.cell;
    for (const b of this.air) if (b.hatch && inside(p, b, 0)) return b.cell;
    return null;
  }

  /**
   * Is a sphere of radius r at p in free air? Passages count only while their
   * hatch is open (and only across their long axis do they shrink).
   */
  free(p: Vector3, r: number) {
    for (const b of this.air) {
      if (b.hatch && !this.isOpen(b.hatch)) continue;
      if (inside(p, b, r)) return true;
    }
    return false;
  }

  /** Per frame while inside: door animation, light levels, cell LOD around the viewer's cell. */
  update(dt: number, viewerCell: CellId | null) {
    for (const d of this.doors.values()) {
      const target = d.open ? 1 : 0;
      if (d.t !== target) {
        d.t += Math.sign(target - d.t) * Math.min(Math.abs(target - d.t), dt / 1.4);
        this.poseDoor(d);
      }
    }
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

  setLight(cell: CellId, level: number, emergency = 0) {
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
      if (!this.free(this.tmp, 0.12)) break;
      out.copy(this.tmp);
    }
    return out;
  }
}

function inside(p: Vector3, b: AirBox, r: number) {
  return p.x >= b.min.x + r && p.x <= b.max.x - r && p.y >= b.min.y + r && p.y <= b.max.y - r && p.z >= b.min.z + r && p.z <= b.max.z - r;
}
