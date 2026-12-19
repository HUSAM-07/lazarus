import { Color, DoubleSide, Group, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { type RackName, type TileName, type UV, interiorKit, rackUV, tileUV } from "../station/atlas";
import { type Lamp, MeshBuilder, type V3 } from "../station/mesh";

/**
 * Inside Tranquility Base's habitat: one pressurised deck in the 15 m
 * module, walked at lunar gravity. Built with Harbor's interior kit (same
 * atlas, same baked lighting), and only when someone walks toward the base,
 * a few milliseconds a frame.
 *
 * Frame: the habitat group's own (y up, the module's long axis along x, the
 * airlock on −z). The deck is a box inside the cylinder (r 3.4 at y 4.6):
 * x ±7.3, z ±2.2, floor 2.3, ceiling 5.8. The cylinder's outer skin is drawn
 * front faces only, so from inside the portholes simply look out.
 */

export const HAB = { x: 7.3, z: 2.2, floor: 2.3, ceil: 5.8 } as const;

export interface HabItem {
  id: string;
  label: string;
  /** Hab-local point you look at to use it. */
  at: Vector3;
}

const U = (t: TileName) => tileUV(t);
const R = (n: RackName) => rackUV(n);

export class Habitat {
  readonly root = new Group();
  readonly items: HabItem[] = [];
  /** Furniture you walk around (hab-local x, z, radius). */
  readonly furniture: [number, number, number][] = [
    [-2.6, 0, 1.0], // table
    [3.6, 0.6, 0.6], // exercise bike
    [-6.4, -1.2, 0.55], // suit stand
    [-6.4, 1.2, 0.55], // suit stand
  ];
  /** Outside, in front of the airlock's outer door (hab-local, on the ground). */
  readonly outerDoor = new Vector3(0, 0.35, -7.2);
  /** Just inside the inner hatch, facing into the module. */
  readonly entry = new Vector3(0, HAB.floor, -1.3);
  ready = false;
  private job: Generator<void> | null = null;

  constructor(readonly group: Group) {
    this.root.visible = false;
    this.root.name = "hab-interior";
    group.add(this.root);
  }

  prepare() {
    if (!this.job && !this.ready) this.job = this.build();
  }

  /** Spend up to `budget` ms building. */
  pump(budget = 3) {
    if (!this.job) return;
    const t0 = performance.now();
    while (performance.now() - t0 < budget) {
      if (this.job.next().done) {
        this.job = null;
        this.ready = true;
        return;
      }
    }
  }

  toLocal(p: Vector3, out: Vector3) {
    return this.group.worldToLocal(out.copy(p));
  }

  toWorld(p: Vector3, out: Vector3) {
    return this.group.localToWorld(out.copy(p));
  }

  /** Keep a hab-local point `r` inside the walls (and off the furniture). Returns true if it moved. */
  clamp(p: Vector3, r: number) {
    const x = Math.max(-HAB.x + r, Math.min(HAB.x - r, p.x));
    const z = Math.max(-HAB.z + r, Math.min(HAB.z - r, p.z));
    let moved = x !== p.x || z !== p.z;
    p.x = x;
    p.z = z;
    for (const [fx, fz, fr] of this.furniture) {
      const dx = p.x - fx, dz = p.z - fz, d = Math.hypot(dx, dz), min = fr + r;
      if (d < min && d > 1e-4) {
        p.x = fx + (dx / d) * min;
        p.z = fz + (dz / d) * min;
        moved = true;
      }
    }
    return moved;
  }

  /** The item in front of an eye (hab-local), within reach, or null. */
  pick(eye: Vector3, dir: Vector3) {
    let best: HabItem | null = null, score = Infinity;
    const t = new Vector3();
    for (const it of this.items) {
      t.subVectors(it.at, eye);
      const d = t.length();
      if (d > 2.2) continue;
      const cos = t.dot(dir) / Math.max(d, 1e-3);
      if (cos < 0.6) continue;
      const s = d * (2 - cos);
      if (s < score) {
        score = s;
        best = it;
      }
    }
    return best;
  }

  private *build(): Generator<void> {
    const kit = interiorKit();
    const mb = new MeshBuilder();
    const glow = new MeshBuilder();
    const lamps: Lamp[] = [];
    const { x: X, z: Z, floor: F, ceil: C } = HAB;
    const item = (id: string, label: string, at: V3) => this.items.push({ id, label, at: new Vector3(...at) });
    /** An upright panel from its bottom-left corner, along `r` (right) and `u` (up); faces r × u. */
    const panel = (b: MeshBuilder, p: V3, r: V3, u: V3, w: number, h: number, uv: UV) => {
      const at = (a: number, c: number): V3 => [p[0] + r[0] * a + u[0] * c, p[1] + r[1] * a + u[1] * c, p[2] + r[2] * a + u[2] * c];
      b.quad(at(0, 0), at(w, 0), at(w, h), at(0, h), uv);
    };

    // Floor: grating tiles; ceiling: panels with light strips down the middle.
    mb.color(0.62);
    for (let x = -X; x < X - 0.01; x += 1.2) {
      for (let z = -Z; z < Z - 0.01; z += 1.1) {
        const x1 = Math.min(X, x + 1.2), z1 = Math.min(Z, z + 1.1);
        mb.quad([x, F, z], [x, F, z1], [x1, F, z1], [x1, F, z], U("metal"));
      }
    }
    mb.color(0.92);
    for (let x = -X; x < X - 0.01; x += 1.2) {
      const x1 = Math.min(X, x + 1.2);
      mb.quad([x, C, -Z], [x1, C, -Z], [x1, C, Z], [x, C, Z], U("panel"));
      glow.color(1).quad([x + 0.15, C - 0.01, -0.25], [x1 - 0.15, C - 0.01, -0.25], [x1 - 0.15, C - 0.01, 0.25], [x + 0.15, C - 0.01, 0.25], U("light"));
      lamps.push({ p: new Vector3((x + x1) / 2, C - 0.5, 0), i: 0.55, reach: 2.2 });
    }
    yield;

    // Long walls: a row of racks (2 m), an upper band with the portholes, ducts and cable trays.
    const RACK_H = 2.0, BAY = 1.2;
    const south: (RackName | "hatch" | "panel")[] = ["emu", "stow-a", "eps", "panel", "stow-b", "hatch", "express-a", "stow-c", "panel", "wrs", "cq", "cq"];
    const north: (RackName | "panel")[] = ["stow-d", "msg", "express-b", "galley", "galley", "biolab", "stow-a", "ogs", "fsl", "express-c", "cq", "cq"];
    const bays = south.length;
    const x0 = -X + (2 * X - bays * BAY) / 2;
    for (const [side, list] of [[-1, south], [1, north]] as const) {
      const zw = side * Z;
      // −z wall faces +z: right is +x. +z wall faces −z: right is −x.
      const r: V3 = side < 0 ? [1, 0, 0] : [-1, 0, 0];
      for (let i = 0; i < bays; i++) {
        const fill = list[i];
        const xa = x0 + i * BAY, xb = xa + BAY;
        const start: V3 = side < 0 ? [xa, F, zw] : [xb, F, zw];
        mb.color(1);
        if (fill === "hatch") {
          // The inner hatch to the airlock: a door in a frame.
          panel(mb, start, r, [0, 1, 0], BAY, RACK_H + 0.1, U("hatch-us"));
          item("hatch", "Airlock · back outside", [(xa + xb) / 2, F + 1.4, zw + 0.3]);
        } else if (fill === "panel") panel(mb, start, r, [0, 1, 0], BAY, RACK_H, U("panel"));
        else {
          panel(mb, start, r, [0, 1, 0], BAY, RACK_H, R(fill));
          const lab = kit.labels.uv(`HAB1${side < 0 ? "S" : "P"}${i + 1}`);
          const lp: V3 = side < 0 ? [xa + 0.08, F + RACK_H - 0.12, zw + 0.004] : [xb - 0.08, F + RACK_H - 0.12, zw - 0.004];
          panel(mb, lp, r, [0, 1, 0], 0.4, 0.07, lab);
        }
        // Upper band, with a porthole where the hull has one.
        const port = side < 0 && [-4.5, -1.5, 4.5].some((p) => p > xa && p < xb);
        const ub: V3 = side < 0 ? [xa, F + RACK_H, zw] : [xb, F + RACK_H, zw];
        const hu = C - F - RACK_H;
        if (port) {
          // Wall around the window hole (0.6 m square, centred in the band).
          const px = (xa + xb) / 2, py = F + RACK_H + hu / 2, hw = 0.3;
          mb.color(0.9);
          panel(mb, ub, r, [0, 1, 0], BAY, py - hw - (F + RACK_H), U("panel"));
          panel(mb, [xa, py + hw, zw], r, [0, 1, 0], BAY, C - py - hw, U("panel"));
          panel(mb, [xa, py - hw, zw], r, [0, 1, 0], px - hw - xa, 2 * hw, U("panel"));
          panel(mb, [px + hw, py - hw, zw], r, [0, 1, 0], xb - px - hw, 2 * hw, U("panel"));
          const fr: V3[] = [[px - hw, py - hw, zw + 0.02], [px + hw, py - hw, zw + 0.02], [px + hw, py + hw, zw + 0.02], [px - hw, py + hw, zw + 0.02]];
          for (let k = 0; k < 4; k++) mb.color(0.35).rod(fr[k], fr[(k + 1) % 4], 0.04, U("dark"), 4);
          // The tunnel through the hull to the porthole.
          mb.color(0.7).box([px - hw, py - hw, -3.35], [px + hw, py + hw, zw], U("metal"), true, "+z-z");
          item("window", "Porthole", [px, py, zw + 0.4]);
        } else panel(mb, ub, r, [0, 1, 0], BAY, hu, U("panel"));
      }
      // Ducts and a cable tray along the upper band.
      mb.color(0.8).rod([-X + 0.2, C - 0.35, side * (Z - 0.18)], [X - 0.2, C - 0.35, side * (Z - 0.18)], 0.11, U("metal"), 8);
      mb.color(0.5).rod([-X + 0.2, F + RACK_H + 0.12, side * (Z - 0.06)], [X - 0.2, F + RACK_H + 0.12, side * (Z - 0.06)], 0.025, U("cable"), 4);
      yield;
    }
    // Margins between the rack rows and the end walls.
    for (const [xa, xb] of [[-X, x0], [x0 + bays * BAY, X]]) {
      if (xb - xa < 0.01) continue;
      panel(mb, [xa, F, -Z], [1, 0, 0], [0, 1, 0], xb - xa, C - F, U("panel"));
      panel(mb, [xb, F, Z], [-1, 0, 0], [0, 1, 0], xb - xa, C - F, U("panel"));
    }

    // End walls: a big window to the dome at +x (the bunks' end), the suitports at −x.
    const W = 0.55, wy = F + 1.75;
    mb.color(0.9);
    panel(mb, [X, F, -Z], [0, 0, 1], [0, 1, 0], 2 * Z, wy - W - F, U("bulkhead"));
    panel(mb, [X, wy + W, -Z], [0, 0, 1], [0, 1, 0], 2 * Z, C - wy - W, U("bulkhead"));
    panel(mb, [X, wy - W, -Z], [0, 0, 1], [0, 1, 0], Z - W, 2 * W, U("bulkhead"));
    panel(mb, [X, wy - W, W], [0, 0, 1], [0, 1, 0], Z - W, 2 * W, U("bulkhead"));
    const wf: V3[] = [[X - 0.02, wy - W, -W], [X - 0.02, wy - W, W], [X - 0.02, wy + W, W], [X - 0.02, wy + W, -W]];
    for (let k = 0; k < 4; k++) mb.color(0.35).rod(wf[k], wf[(k + 1) % 4], 0.05, U("dark"), 4);
    item("window", "Dome window", [X - 0.5, wy, 0]);
    panel(mb, [-X, F, Z], [0, 0, -1], [0, 1, 0], 2 * Z, C - F, U("bulkhead"));
    for (const z of [-1.2, 1.2]) {
      mb.color(1).cbox([-X + 0.02, F + 1.3, z], [0.02, 0.55, 0.55], U("hatch-us"));
      // A suit on its stand in front of each suitport.
      const sx = -6.4;
      mb.color(1).cbox([sx, F + 1.25, z], [0.16, 0.3, 0.24], U("white"));
      mb.color(1).cbox([sx, F + 1.72, z], [0.15, 0.15, 0.14], U("white"));
      glow.color(0.6, 0.45, 0.15).cbox([sx + 0.155, F + 1.72, z], [0.002, 0.09, 0.1], U("kapton"));
      for (const s of [-1, 1]) {
        mb.color(0.95).cbox([sx, F + 1.2, z + s * 0.33], [0.08, 0.26, 0.08], U("white"));
        mb.color(0.95).cbox([sx, F + 0.5, z + s * 0.12], [0.09, 0.36, 0.09], U("white"));
      }
      mb.color(0.5).rod([sx - 0.2, F, z], [sx - 0.2, F + 1.0, z], 0.03, U("metal"), 6);
    }
    item("suits", "Surface suits · charged", [-6.0, F + 1.4, 0]);
    yield;

    // The table, its stools, and a laptop with the base's status.
    const tx = -2.6;
    mb.color(0.85).cbox([tx, F + 0.95, 0], [0.85, 0.03, 0.45], U("metal"));
    mb.color(0.5).rod([tx, F, 0], [tx, F + 0.93, 0], 0.06, U("metal"), 6);
    for (const [sx, sz] of [[-0.6, -0.75], [0.6, -0.75], [-0.6, 0.75], [0.6, 0.75]]) {
      mb.color(0.4).cbox([tx + sx, F + 0.55, sz], [0.18, 0.03, 0.18], U("fabric"));
      mb.color(0.5).rod([tx + sx, F, sz], [tx + sx, F + 0.53, sz], 0.03, U("metal"), 4);
    }
    mb.color(1).cbox([tx + 0.3, F + 1.0, 0.12], [0.05, 0.02, 0.08], U("bag-food"));
    mb.color(1).cbox([tx - 0.4, F + 1.0, -0.2], [0.04, 0.03, 0.04], U("white"));
    // Laptop: base, lid at an angle, screen.
    mb.color(0.3).cbox([tx - 0.15, F + 0.99, -0.05], [0.17, 0.012, 0.12], U("dark"));
    const lid: V3[] = [[tx - 0.32, F + 1.0, 0.07], [tx + 0.02, F + 1.0, 0.07], [tx + 0.02, F + 1.22, 0.17], [tx - 0.32, F + 1.22, 0.17]];
    glow.color(1.1).quad(lid[1], lid[0], lid[3], lid[2], U("laptop-sum"));
    item("laptop", "Base status", [tx - 0.15, F + 1.15, 0.12]);
    // Exercise bike.
    const bx = 3.6, bz = 0.6;
    mb.color(0.35).cbox([bx, F + 0.15, bz], [0.5, 0.15, 0.2], U("dark"));
    mb.color(0.6).rod([bx - 0.25, F + 0.3, bz], [bx - 0.3, F + 0.95, bz], 0.04, U("metal"), 6);
    mb.color(0.6).rod([bx + 0.3, F + 0.3, bz], [bx + 0.35, F + 1.1, bz], 0.04, U("metal"), 6);
    mb.color(0.3).cbox([bx - 0.3, F + 0.98, bz], [0.14, 0.04, 0.1], U("fabric"));
    mb.color(0.5).rod([bx + 0.35, F + 1.1, bz - 0.25], [bx + 0.35, F + 1.1, bz + 0.25], 0.025, U("metal"), 4);
    item("bike", "Exercise bike", [bx, F + 1.0, bz]);
    // The galley's table-top and the bunks' curtains.
    item("galley", "Galley", [-1.6 + 0.6, F + 1.3, Z - 0.4]);
    item("bunk", "Bunks · rest and recharge", [X - 1.4, F + 1.2, Z - 0.5]);
    // Hand lamps at the hatch, a fire extinguisher, a C&W panel.
    mb.color(1).cbox([1.0, F + 1.2, -Z + 0.09], [0.08, 0.17, 0.08], U("pfe"));
    glow.color(1).cbox([-1.0, F + 1.6, -Z + 0.01], [0.08, 0.06, 0.008], U("warn-panel"));
    lamps.push({ p: new Vector3(0, F + 1.6, -1.2), i: 0.25, reach: 1.4 });
    yield;

    // The atlas (shared with Harbor; drawn once, by whichever interior gets there first).
    for (const _ of kit.atlas.steps()) yield;
    const mat = new MeshBasicMaterial({ map: kit.atlas.texture, vertexColors: true, side: DoubleSide });
    const glowMat = new MeshBasicMaterial({ map: kit.atlas.texture, vertexColors: true, toneMapped: false, color: new Color(2.1, 2.1, 2.05) });
    const shell = new Mesh(mb.bake(lamps, 0.3), mat);
    yield;
    const lights = new Mesh(glow.bake([], 1), glowMat);
    for (const m of [shell, lights]) {
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.root.add(m);
    }
  }
}
