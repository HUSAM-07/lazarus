import { Vector3 } from "three";
import { type Labels, type RackName, type TileName, type UV, rackUV, tileUV } from "./atlas";
import { type CellDef, type CellId, type Fill, type HatchDef, type Run, type WallKey, CUPOLA, HATCHES, runPoint, wallLetter } from "./layout";
import { type Lamp, MeshBuilder, type V3 } from "./mesh";
import type { BufferGeometry } from "three";

/**
 * Builds one module's geometry: shell (walls, racks, bulkheads), glow (light
 * fixtures, screens) and detail (handrails, cables, bags, laptops, props),
 * each one merged mesh with its lighting baked into vertex colours.
 * Detail is what the cell LOD drops when you're more than a module away.
 */

export interface Interactable {
  id: string;
  kind: string;
  cell: CellId;
  label: string;
  /** Where you aim / float to (station-local). */
  at: Vector3;
}

export interface BuiltCell {
  id: CellId;
  shell: BufferGeometry;
  glow: BufferGeometry;
  detail: BufferGeometry;
  items: Interactable[];
}

/** Rack fronts that do something when you float up to them (F). */
const ACTIVE: Partial<Record<RackName, string>> = {
  eps: "RPCM panel",
  cdra: "CDRA · CO₂ removal",
  ogs: "Oxygen generator",
  galley: "Galley",
  cq: "Crew quarters",
  whc: "Toilet (WHC)",
  ared: "ARED · exercise",
  worf: "Nadir window",
  msg: "Glovebox",
  "rs-control": "Zvezda control post",
  melfi: "MELFI freezer",
};

const U = (t: TileName) => tileUV(t);
const SUB = (r: UV, a: number, b: number, c: number, d: number): UV => [r[0] + (r[2] - r[0]) * a, r[1] + (r[3] - r[1]) * b, r[0] + (r[2] - r[0]) * c, r[1] + (r[3] - r[1]) * d];

class CellBuild {
  shell = new MeshBuilder();
  glow = new MeshBuilder();
  detail = new MeshBuilder();
  lamps: Lamp[] = [];
  items: Interactable[] = [];
  private seed: number;

  constructor(readonly def: CellDef, readonly labels: Labels) {
    this.seed = def.id.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  }
  rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }
  item(kind: string, label: string, at: V3, id = `${this.def.id}:${kind}:${this.items.length}`) {
    this.items.push({ id, kind, cell: this.def.id, label, at: new Vector3(...at) });
  }

  // ------------------------------------------------------------ straight runs
  run(r: Run) {
    const k = r.style === "tunnel" ? 0 : r.style === "rs" ? 0.3 : 0.24;
    if (r.style === "tunnel") return this.tunnel(r);
    const P = (u: number, s: number, t: number) => runPoint(r, u, s, t, [0, 0, 0]);
    const rs = r.style === "rs";
    const wallTile: TileName = rs ? "rs-wall" : "panel";
    let u = r.a0;
    r.segs.forEach((seg, i) => {
      const u0 = u, u1 = u + seg.len;
      u = u1;
      const bay = r.axis === "z" ? r.segs.length - i : i + 1; // bays count from the forward / outboard end
      for (const wk of ["D", "O", "L", "R"] as WallKey[]) this.wall(r, wk, u0, u1, k, seg.walls[wk], bay, wallTile);
      // Corner standoffs; the overhead ones carry the light fixtures.
      const corners: [number, number, number, number][] = [
        [-r.w + k, -r.h, -r.w, -r.h + k],
        [r.w, -r.h + k, r.w - k, -r.h],
        [r.w - k, r.h, r.w, r.h - k],
        [-r.w, r.h - k, -r.w + k, r.h],
      ];
      corners.forEach(([s0, t0, s1, t1], ci) => {
        const tile: TileName = rs ? (ci < 2 ? "rs-floor" : "rs-ceiling") : "standoff";
        this.shell.color(1).quad(P(u0, s0, t0), P(u1, s0, t0), P(u1, s1, t1), P(u0, s1, t1), U(tile));
        if (ci >= 2 && !rs) {
          // GLA: a light panel on each overhead standoff, every bay.
          const m = 0.18;
          const ms = (s0 + s1) / 2, mt = (t0 + t1) / 2;
          const ns = ci === 2 ? -1 : 1; // inward normal of this standoff, across
          const off = (a: number) => P(a, ms + (s0 - ms) * 0.55 + ns * 0.012, mt + (t0 - mt) * 0.55 - 0.012);
          const off2 = (a: number) => P(a, ms + (s1 - ms) * 0.55 + ns * 0.012, mt + (t1 - mt) * 0.55 - 0.012);
          this.glow.color(1).quad(off(u0 + m), off(u1 - m), off2(u1 - m), off2(u0 + m), U("light"));
          this.lamps.push({ p: new Vector3(...P((u0 + u1) / 2, ms * 0.8, mt * 0.8)), i: 0.62, reach: 1.7 });
        }
      });
      if (rs) {
        // Russian segment: ceiling light panels down the middle.
        const t = r.h - 0.015;
        this.glow.color(1).quad(P(u0 + 0.25, -0.22, t), P(u0 + 0.25, 0.22, t), P(u1 - 0.25, 0.22, t), P(u1 - 0.25, -0.22, t), U("light"));
        this.lamps.push({ p: new Vector3(...P((u0 + u1) / 2, 0, r.h * 0.75)), i: 0.95, reach: 1.9 });
      }
      this.handrails(r, u0, u1, k);
    });
    // Bulkheads.
    this.bulkhead(r, r.a0, +1, r.end0, k);
    this.bulkhead(r, r.a1, -1, r.end1, k);
  }

  /** One wall of one segment: rack, panel, window or a radial hatch. */
  private wall(r: Run, wk: WallKey, u0: number, u1: number, k: number, fill: Fill | undefined, bay: number, wallTile: TileName) {
    const P = (u: number, a: number) => {
      // a: position across the wall (from its −end to its +end).
      if (wk === "D") return runPoint(r, u, a, -r.h);
      if (wk === "O") return runPoint(r, u, -a, r.h);
      if (wk === "L") return runPoint(r, u, -r.w, -a);
      return runPoint(r, u, r.w, a);
    };
    const half = wk === "D" || wk === "O" ? r.w - k : r.h - k;
    const b = this.shell;
    const centre = runPoint(r, (u0 + u1) / 2, wk === "L" ? -r.w : wk === "R" ? r.w : 0, wk === "D" ? -r.h : wk === "O" ? r.h : 0);
    const inward = runPoint(r, 0, wk === "L" ? 1 : wk === "R" ? -1 : 0, wk === "D" ? 1 : wk === "O" ? -1 : 0);
    const n = new Vector3(inward[0] - runPoint(r, 0, 0, 0)[0], inward[1] - runPoint(r, 0, 0, 0)[1], inward[2] - runPoint(r, 0, 0, 0)[2]).normalize();
    const at = (d: number): V3 => [centre[0] + n.x * d, centre[1] + n.y * d, centre[2] + n.z * d];

    // Quad helper with the wall's orientation: a = across, u = along. Facing into the aisle.
    const q = (ua: number, ub: number, a0: number, a1: number, uv: UV, mb = b) => {
      if (wk === "L" || wk === "O") mb.quad(P(ua, a1), P(ub, a1), P(ub, a0), P(ua, a0), uv);
      else mb.quad(P(ua, a0), P(ub, a0), P(ub, a1), P(ua, a1), uv);
    };
    const holed = (uv: UV, hu: number, ha: number) => {
      // The wall with a centred hole, UVs cut to match.
      const um = (u0 + u1) / 2, L = u1 - u0;
      const fu = (x: number) => (x - u0) / L, fa = (x: number) => (x + half) / (2 * half);
      const parts: [number, number, number, number][] = [
        [u0, um - hu, -half, half],
        [um + hu, u1, -half, half],
        [um - hu, um + hu, -half, -ha],
        [um - hu, um + hu, ha, half],
      ];
      for (const [ua, ub, aa, ab] of parts) q(ua, ub, aa, ab, SUB(uv, fu(ua), fa(aa), fu(ub), fa(ab)));
    };

    if (fill && typeof fill === "object") {
      // Radial port: the wall around it, and the hatch itself is built from its definition.
      holed(U(wallTile), 0.62, 0.62);
      return;
    }
    if (fill === "window") {
      holed(U(wallTile), 0.24, 0.24);
      this.windowFrame(at(0.01), n, 0.24);
      return;
    }
    if (!fill || fill === "panel") {
      q(u0, u1, -half, half, U(wallTile));
      return;
    }
    // A rack: its front, a location label, and whatever hardware stands in front of it.
    const uv = rackUV(fill);
    // Rack art is drawn upright: "up" runs along the wall's across-axis on the sides, along u on deck/overhead.
    if (wk === "L" || wk === "R") q(u0, u1, -half, half, uv);
    else {
      // Deck / overhead: rotate the art so its top points along −u (toward the hatch you came in by).
      const p00 = P(u0, -half), p10 = P(u1, -half), p11 = P(u1, half), p01 = P(u0, half);
      const rot: UV = uv;
      if (wk === "D") b.quad(p00, p10, p11, p01, rot);
      else b.quad(p01, p11, p10, p00, rot);
    }
    if (fill === "worf") {
      // The science window: a hole through the rack's middle, framed, with a camera on a bracket.
      this.windowFrame(at(0.02), n, 0.25);
    }
    const label = `${this.def.code}1${wallLetter(r, wk)}${bay}`;
    const lu = this.labels.uv(label);
    const lu0 = u0 + 0.12, lu1 = Math.min(u1 - 0.12, lu0 + 0.42);
    const la = half - 0.06;
    const lift = 0.006;
    const Pl = (uu: number, a: number) => {
      const p = P(uu, a);
      return [p[0] + n.x * lift, p[1] + n.y * lift, p[2] + n.z * lift] as V3;
    };
    if (wk === "L" || wk === "O") b.quad(Pl(lu0, la), Pl(lu1, la), Pl(lu1, la - 0.07), Pl(lu0, la - 0.07), lu);
    else b.quad(Pl(lu0, la - 0.07), Pl(lu1, la - 0.07), Pl(lu1, la), Pl(lu0, la), lu);

    const name = ACTIVE[fill];
    if (name) this.item(fill, name, at(0.55));
    this.rackProps(fill, r, u0, u1, half, n, at);
  }

  /** 3D hardware in front of some racks, and the occasional bag strapped on. */
  private rackProps(fill: RackName, r: Run, u0: number, u1: number, half: number, n: Vector3, at: (d: number) => V3) {
    const d = this.detail;
    const c = at(0);
    const um = (u0 + u1) / 2;
    const along = runPoint(r, 1, 0, 0).map((v, i) => v - runPoint(r, 0, 0, 0)[i]) as V3;
    const off = (p: V3, a: number, b: number, nn: number): V3 => {
      // a along u, b across the wall (perpendicular to u and n), nn out of the wall.
      const ax = new Vector3(...along), nv = n.clone(), bx = new Vector3().crossVectors(nv, ax);
      return [p[0] + ax.x * a + bx.x * b + nv.x * nn, p[1] + ax.y * a + bx.y * b + nv.y * nn, p[2] + ax.z * a + bx.z * b + nv.z * nn];
    };
    const blk = (a: number, b: number, nn: number, ha: number, hb: number, hn: number, uv: UV, mb = d) => {
      const ax = new Vector3(...along), nv = n.clone(), bx = new Vector3().crossVectors(nv, ax);
      const ctr = off(c, a, b, nn);
      const hx = Math.abs(ax.x) * ha + Math.abs(bx.x) * hb + Math.abs(nv.x) * hn;
      const hy = Math.abs(ax.y) * ha + Math.abs(bx.y) * hb + Math.abs(nv.y) * hn;
      const hz = Math.abs(ax.z) * ha + Math.abs(bx.z) * hb + Math.abs(nv.z) * hn;
      mb.cbox(ctr, [hx, hy, hz], uv);
    };
    void um;
    switch (fill) {
      case "msg":
        d.color(0.95);
        blk(0, 0.15, 0.22, (u1 - u0) * 0.4, 0.3, 0.22, U("metal"));
        this.glow.color(0.5, 0.6, 0.7);
        blk(0, 0.25, 0.445, (u1 - u0) * 0.32, 0.12, 0.002, U("glass"), this.glow);
        break;
      case "galley":
        // The galley table, out in the aisle, with pouches velcroed to it.
        d.color(0.9);
        blk(0, 0, 0.5, 0.45, 0.35, 0.03, U("metal"));
        d.color(1);
        for (let i = 0; i < 5; i++) blk(-0.3 + i * 0.15, (this.rnd() - 0.5) * 0.4, 0.56, 0.05, 0.08, 0.025, U("bag-food"));
        d.color(0.5);
        blk(0, 0, 0.28, 0.04, 0.04, 0.22, U("metal"));
        break;
      case "ared":
        // ARED: a bar on cables over a platform, vacuum cylinders behind.
        d.color(0.85);
        blk(0, 0, 0.08, 0.6, 0.45, 0.06, U("metal"));
        d.color(0.35);
        for (const s of [-1, 1]) blk(s * 0.45, 0.3, 0.35, 0.09, 0.09, 0.28, U("dark"));
        d.color(0.75);
        d.rod(off(c, -0.55, 0, 0.72), off(c, 0.55, 0, 0.72), 0.025, U("metal"));
        break;
      case "emu": {
        // A spacesuit on its mount: the HUT, helmet, arms, legs, the PLSS behind.
        d.color(1);
        blk(0, 0.2, 0.3, 0.22, 0.25, 0.16, U("white"));
        blk(0, 0.55, 0.3, 0.13, 0.12, 0.13, U("white"));
        this.glow.color(0.6, 0.45, 0.15);
        blk(0, 0.55, 0.44, 0.09, 0.07, 0.002, U("kapton"), this.glow);
        d.color(0.95);
        for (const s of [-1, 1]) {
          blk(s * 0.3, 0.05, 0.3, 0.07, 0.22, 0.07, U("white"));
          blk(s * 0.1, -0.45, 0.3, 0.08, 0.3, 0.08, U("white"));
        }
        d.color(0.85);
        blk(0, 0.15, 0.1, 0.24, 0.3, 0.1, U("white"));
        break;
      }
      case "cq":
        d.color(0.9);
        blk(0, half * 0.6, 0.04, 0.1, 0.05, 0.03, U("fabric"));
        break;
      case "worf":
        d.color(0.4);
        blk(0.25, 0, 0.32, 0.08, 0.08, 0.14, U("dark"));
        d.rod(off(c, 0.25, 0, 0.18), off(c, 0.4, 0.3, 0.02), 0.015, U("metal"));
        break;
      case "rs-control":
        d.color(0.8);
        blk(0, -0.1, 0.12, (u1 - u0) * 0.42, 0.25, 0.1, U("metal"));
        this.glow.color(0.8);
        for (let i = -1; i <= 1; i++) blk(i * 0.28, -0.05, 0.225, 0.11, 0.08, 0.002, U("rs-screen"), this.glow);
        break;
      default:
        break;
    }
    // Bags strapped over the odd stowage rack, sticking out into the aisle.
    if (fill.startsWith("stow") && this.rnd() < 0.55) {
      d.color(1);
      const nb = 1 + Math.floor(this.rnd() * 3);
      for (let i = 0; i < nb; i++) blk((this.rnd() - 0.5) * 0.5, (this.rnd() - 0.5) * half, 0.12 + this.rnd() * 0.06, 0.18 + this.rnd() * 0.1, 0.14 + this.rnd() * 0.1, 0.1 + this.rnd() * 0.06, U(this.rnd() < 0.7 ? "bag-white" : "bag-blue"));
      d.color(0.6);
      d.rod(off(c, -0.5, 0, 0.18), off(c, 0.5, 0.05, 0.2), 0.012, U("cable"));
    }
    // Cables looping across racks: everyone's laptop and camera needs power and data.
    if (this.rnd() < 0.35) {
      d.color(0.5);
      const p0 = off(c, -0.5 + this.rnd() * 0.3, half * (this.rnd() - 0.5), 0.02);
      const p1 = off(c, 0, half * (this.rnd() - 0.5), 0.16 + this.rnd() * 0.12);
      const p2 = off(c, 0.5 - this.rnd() * 0.3, half * (this.rnd() - 0.5), 0.02);
      d.cable([p0, p1, p2], 0.011, U("cable"));
    }
  }

  private handrails(r: Run, u0: number, u1: number, k: number) {
    const d = this.detail.color(0.95);
    const rail = U("rail");
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const ps = s * (r.w - k * 0.5 - 0.09), pt = t * (r.h - k * 0.5 - 0.09);
      const a = runPoint(r, u0 + 0.15, ps, pt), b = runPoint(r, u1 - 0.15, ps, pt);
      d.rod(a, b, 0.018, rail, 5);
      for (const uu of [u0 + 0.15, u1 - 0.15]) d.rod(runPoint(r, uu, ps, pt), runPoint(r, uu, s * (r.w - k * 0.5 + 0.02), t * (r.h - k * 0.5 + 0.02)), 0.014, rail, 4);
    }
  }

  /** End wall, with its hatch opening (or a closed door, or nothing). */
  private bulkhead(r: Run, u: number, dir: 1 | -1, hatchId: string | undefined, k: number) {
    const hatch = hatchId ? HATCHES.find((h) => h.id === hatchId) : undefined;
    const P = (s: number, t: number) => runPoint(r, u, s, t);
    const b = this.shell.color(1);
    const tile = U(r.style === "rs" ? "rs-wall" : "bulkhead");
    const hh = hatch ? hatch.half : 0;
    const W = r.w, Hh = r.h;
    // Facing +u when dir = 1 (the bulkhead at a0 looks down the module).
    const qq = (s0: number, s1: number, t0: number, t1: number) => {
      const uv = SUB(tile, (s0 + W) / (2 * W), (t0 + Hh) / (2 * Hh), (s1 + W) / (2 * W), (t1 + Hh) / (2 * Hh));
      const sign = (r.axis === "z" ? 1 : -1) * dir;
      if (sign > 0) b.quad(P(s1, t0), P(s0, t0), P(s0, t1), P(s1, t1), uv);
      else b.quad(P(s0, t0), P(s1, t0), P(s1, t1), P(s0, t1), uv);
    };
    if (!hatch) qq(-W, W, -Hh, Hh);
    else {
      qq(-W, -hh, -Hh, Hh);
      qq(hh, W, -Hh, Hh);
      qq(-hh, hh, -Hh, -hh);
      qq(-hh, hh, hh, Hh);
    }
    // A vent, a fire extinguisher and a breathing apparatus at every hatchway (as on the ISS).
    const off = (s: number, t: number, du: number) => runPoint(r, u + dir * du, s, t);
    const d = this.detail;
    if (r.style !== "tunnel") {
      d.color(1);
      const pf = off(-W * 0.62, -Hh * 0.25, 0.09), pb = off(W * 0.62, -Hh * 0.25, 0.09);
      d.cbox(pf, [0.08, 0.17, 0.08], U("pfe"));
      d.cbox(pb, [0.08, 0.17, 0.08], U("pba"));
      d.color(0.9);
      const pv = off(W * 0.62, Hh * 0.5, 0.012);
      d.cbox(pv, r.axis === "z" ? [0.15, 0.1, 0.012] : [0.012, 0.1, 0.15], U("vent"));
      this.glow.color(1);
      const pw = off(-W * 0.62, Hh * 0.55, 0.012);
      this.glow.cbox(pw, r.axis === "z" ? [0.08, 0.06, 0.008] : [0.008, 0.06, 0.08], U("warn-panel"));
    }
    void k;
    if (hatch) {
      // Hatch frame: a raised ring around the opening.
      const fr = U("frame");
      this.detail.color(0.85);
      const e = hh + 0.05;
      const corners: V3[] = [off(-e, -e, 0.03), off(e, -e, 0.03), off(e, e, 0.03), off(-e, e, 0.03)];
      for (let i = 0; i < 4; i++) this.shell.color(0.8).rod(corners[i], corners[(i + 1) % 4], 0.04, fr, 4);
      void this.detail;
      if (!hatch.passage && hatch.b !== "ship") this.closedDoor(hatch, dir);
    }
  }

  /** A port this interior doesn't open: the door stays shut, with its label. */
  closedDoor(h: HatchDef, dirIntoCell: number) {
    const [x, y, z] = h.at;
    const e = h.half;
    const tile = U(h.style === "rs" ? "hatch-rs" : "hatch-us");
    const b = this.shell.color(0.95);
    const inset = dirIntoCell * 0.002;
    if (h.axis === "z") {
      const zz = z + inset;
      if (dirIntoCell > 0) b.quad([x - e, y - e, zz], [x + e, y - e, zz], [x + e, y + e, zz], [x - e, y + e, zz], tile);
      else b.quad([x + e, y - e, zz], [x - e, y - e, zz], [x - e, y + e, zz], [x + e, y + e, zz], tile);
    } else if (h.axis === "x") {
      const xx = x + inset;
      if (dirIntoCell > 0) b.quad([xx, y - e, z + e], [xx, y - e, z - e], [xx, y + e, z - e], [xx, y + e, z + e], tile);
      else b.quad([xx, y - e, z - e], [xx, y - e, z + e], [xx, y + e, z + e], [xx, y + e, z - e], tile);
    } else {
      const yy = y + inset;
      if (dirIntoCell > 0) b.quad([x - e, yy, z + e], [x + e, yy, z + e], [x + e, yy, z - e], [x - e, yy, z - e], tile);
      else b.quad([x - e, yy, z - e], [x + e, yy, z - e], [x + e, yy, z + e], [x - e, yy, z + e], tile);
    }
    this.item("port", h.label, [x - (h.axis === "x" ? dirIntoCell * -0.5 : 0), y - (h.axis === "y" ? dirIntoCell * -0.5 : 0), z - (h.axis === "z" ? dirIntoCell * -0.5 : 0)], `port:${h.id}`);
  }

  /** Radial ports in a node's wall: the hatch frame and, for closed ports, the door. */
  radial(h: HatchDef) {
    const [x, y, z] = h.at;
    const e = h.half + 0.06;
    // Which way is "into this cell" along the hatch axis: back toward the cell's axis line.
    const into = h.axis === "y" ? -Math.sign(y) : h.axis === "x" ? -Math.sign(x - (this.def.runs[0]?.axis === "x" ? 0 : this.def.runs[0]?.s0 ?? 0)) : -Math.sign(z);
    const corner = (a: number, b: number): V3 =>
      h.axis === "x" ? [x + into * 0.03, y + a, z + b] : h.axis === "y" ? [x + a, y + into * 0.03, z + b] : [x + a, y + b, z + into * 0.03];
    const cs = [corner(-e, -e), corner(e, -e), corner(e, e), corner(-e, e)];
    for (let i = 0; i < 4; i++) this.shell.color(0.8).rod(cs[i], cs[(i + 1) % 4], 0.045, U("frame"), 4);
    if (!h.passage) this.closedDoor(h, into);
  }

  /** A short square tunnel through a hatchway (between two modules' bulkheads), plus its lamps. */
  passage(h: HatchDef) {
    if (!h.passage) return;
    const [mn, mx] = h.passage;
    const ax = h.axis === "x" ? 0 : h.axis === "y" ? 1 : 2;
    const lo = [...mn] as V3, hi = [...mx] as V3;
    lo[ax] += 0.6;
    hi[ax] -= 0.6;
    if (hi[ax] - lo[ax] < 0.02) return;
    const tile = U(h.style === "rs" ? "rs-wall" : "panel");
    const faces = ax === 0 ? "+x-x" : ax === 1 ? "+y-y" : "+z-z";
    this.shell.color(0.92).box(lo, hi, tile, true, faces);
    const mid = lo.map((v, i) => (v + hi[i]) / 2) as V3;
    this.lamps.push({ p: new Vector3(...mid), i: 0.3, reach: 1.2 });
  }

  private windowFrame(c: V3, n: Vector3, r: number) {
    // A dark ring around the opening; the glass is a faint additive sheen so space shows through.
    const ref = Math.abs(n.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const a = new Vector3().crossVectors(n, ref).normalize(), b = new Vector3().crossVectors(n, a);
    const pts: V3[] = [];
    for (let i = 0; i < 8; i++) {
      const k = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const p = new Vector3(...c).addScaledVector(a, Math.cos(k) * r * 1.08).addScaledVector(b, Math.sin(k) * r * 1.08);
      pts.push([p.x, p.y, p.z]);
    }
    this.detail.color(0.35);
    for (let i = 0; i < 8; i++) this.detail.rod(pts[i], pts[(i + 1) % 8], 0.035, U("dark"), 4);
    this.item("window", "Window", [c[0] + n.x * 0.5, c[1] + n.y * 0.5, c[2] + n.z * 0.5]);
  }

  /** Round tube (PMA, crew lock, Zvezda's aft chamber): octagonal, white fabric over the shell. */
  private tunnel(r: Run) {
    const sides = 8;
    const R = r.w;
    const pt = (u: number, k: number) => runPoint(r, u, Math.cos(k) * R, Math.sin(k) * R);
    const tile = U(r.style === "tunnel" && this.def.id.startsWith("pma") ? "foam" : "panel");
    for (let i = 0; i < sides; i++) {
      const k0 = ((i + 0.5) / sides) * Math.PI * 2, k1 = ((i + 1.5) / sides) * Math.PI * 2;
      // Inward-facing.
      if (r.axis === "z") this.shell.color(0.95).quad(pt(r.a0, k1), pt(r.a1, k1), pt(r.a1, k0), pt(r.a0, k0), tile);
      else this.shell.color(0.95).quad(pt(r.a0, k0), pt(r.a1, k0), pt(r.a1, k1), pt(r.a0, k1), tile);
    }
    // Ring frames and a lamp.
    for (const u of [r.a0 + 0.05, (r.a0 + r.a1) / 2, r.a1 - 0.05]) {
      for (let i = 0; i < sides; i++) {
        const k0 = ((i + 0.5) / sides) * Math.PI * 2, k1 = ((i + 1.5) / sides) * Math.PI * 2;
        this.detail.color(0.7).rod(runPoint(r, u, Math.cos(k0) * R * 0.97, Math.sin(k0) * R * 0.97), runPoint(r, u, Math.cos(k1) * R * 0.97, Math.sin(k1) * R * 0.97), 0.025, U("frame"), 4);
      }
    }
    this.lamps.push({ p: new Vector3(...runPoint(r, (r.a0 + r.a1) / 2, 0, R * 0.6)), i: 0.55, reach: 1.4 });
    this.glow.color(1).cbox(runPoint(r, (r.a0 + r.a1) / 2, 0, R * 0.9), r.axis === "z" ? [0.15, 0.01, 0.3] : [0.3, 0.01, 0.15], U("light"));
    // Closed ends that aren't passages (the EV hatch, Progress): a plate with a door.
    for (const [u, id, dir] of [[r.a0, r.end0, 1], [r.a1, r.end1, -1]] as [number, string | undefined, number][]) {
      const h = id ? HATCHES.find((x) => x.id === id) : undefined;
      if (!h || h.passage) continue;
      const e = R;
      const P = (s: number, t: number) => runPoint(r, u, s, t);
      const t2 = U(h.style === "rs" ? "rs-wall" : "bulkhead");
      const sign = (r.axis === "z" ? 1 : -1) * dir;
      if (sign > 0) this.shell.color(0.9).quad(P(e, -e), P(-e, -e), P(-e, e), P(e, e), t2);
      else this.shell.color(0.9).quad(P(-e, -e), P(e, -e), P(e, e), P(-e, e), t2);
      if (h.b !== "ship") this.closedDoor(h, dir * (r.axis === "z" ? 1 : 1));
    }
  }

  // --------------------------------------------------------------- the Cupola
  cupola() {
    const c = CUPOLA;
    const b = this.shell;
    const sides = 6;
    const ring = (y: number, rr: number, k: number): V3 => [c.x + Math.cos(k) * rr, y, c.z + Math.sin(k) * rr];
    const frame = U("frame");
    const panel = U("panel");
    // The six trapezoid side windows: each face is a frame around a window hole.
    for (let i = 0; i < sides; i++) {
      const k0 = (i / sides) * Math.PI * 2, k1 = ((i + 1) / sides) * Math.PI * 2;
      const t0 = ring(c.top, c.rTop, k0), t1 = ring(c.top, c.rTop, k1), b0 = ring(c.bottom, c.rBottom, k0), b1 = ring(c.bottom, c.rBottom, k1);
      const lerp = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      const inset = (p: V3, s: number, t: number) => lerp(lerp(t0, t1, s), lerp(b0, b1, s), t) ?? p;
      // Window hole: s ∈ [0.14, 0.86], t ∈ [0.16, 0.84]. Four strips around it, facing in.
      const strips: [number, number, number, number][] = [[0, 1, 0, 0.16], [0, 1, 0.84, 1], [0, 0.14, 0.16, 0.84], [0.86, 1, 0.16, 0.84]];
      for (const [s0, s1, ta, tb] of strips) b.color(0.85).quad(inset(t0, s0, ta), inset(t0, s0, tb), inset(t0, s1, tb), inset(t0, s1, ta), panel);
      const wc = inset(t0, 0.5, 0.5);
      const wcorners = [inset(t0, 0.14, 0.16), inset(t0, 0.86, 0.16), inset(t0, 0.86, 0.84), inset(t0, 0.14, 0.84)];
      for (let j = 0; j < 4; j++) this.detail.color(0.5).rod(wcorners[j], wcorners[(j + 1) % 4], 0.03, frame, 4);
      // Window shutters, folded open against the outside (just dark ledges here).
      this.item("cupola", "Cupola window", [c.x + (wc[0] - c.x) * 0.45, (wc[1] + c.top) / 2, c.z + (wc[2] - c.z) * 0.45], `cupola:${i}`);
      // Struts between windows.
      this.shell.color(0.75).rod(t0, b0, 0.05, frame, 4);
    }
    // The bottom: a hexagon ring around the big round window.
    const w = c.window;
    for (let i = 0; i < sides; i++) {
      const k0 = (i / sides) * Math.PI * 2, k1 = ((i + 1) / sides) * Math.PI * 2;
      const o0 = ring(c.bottom, c.rBottom, k0), o1 = ring(c.bottom, c.rBottom, k1), i0 = ring(c.bottom, w, k0), i1 = ring(c.bottom, w, k1);
      b.color(0.85).quad(o0, o1, i1, i0, panel);
      this.detail.color(0.45).rod(ring(c.bottom + 0.02, w, k0), ring(c.bottom + 0.02, w, k1), 0.035, frame, 4);
    }
    this.item("cupola", "Cupola window", [c.x, c.bottom + 0.7, c.z], "cupola:nadir");
    // The ceiling ring up to Tranquility's port.
    for (let i = 0; i < sides; i++) {
      const k0 = (i / sides) * Math.PI * 2, k1 = ((i + 1) / sides) * Math.PI * 2;
      const o0 = ring(c.top, c.rTop, k0), o1 = ring(c.top, c.rTop, k1);
      const sq = (k: number): V3 => [c.x + Math.sign(Math.cos(k)) * Math.min(0.55, Math.abs(Math.cos(k)) * 0.78), c.top, c.z + Math.sign(Math.sin(k)) * Math.min(0.55, Math.abs(Math.sin(k)) * 0.78)];
      b.color(0.8).quad(o1, o0, sq(k0), sq(k1), panel);
    }
    // Robotics workstation: two laptops and the hand controllers, on the vestibule wall.
    this.laptop([c.x + 0.45, c.top + 0.35, c.z - 0.5], [-1, 0, 0], "laptop-sum", "RWS laptop");
    this.laptop([c.x - 0.45, c.top + 0.35, c.z - 0.5], [1, 0, 0], "laptop-eps", "RWS laptop");
    this.detail.color(0.4).cbox([c.x, c.top + 0.12, c.z + 0.48], [0.12, 0.06, 0.06], U("dark"));
    this.lamps.push({ p: new Vector3(c.x, c.top - 0.1, c.z), i: 0.45, reach: 1.5 });
    this.glow.color(0.9).cbox([c.x, c.top + 0.02, c.z + 0.6], [0.2, 0.01, 0.06], U("light"));
  }

  /** A PCS laptop on an arm, its screen glowing, its cable trailing. */
  laptop(at: V3, facing: V3, screen: TileName, label: string) {
    const f = new Vector3(...facing).normalize();
    const side = Math.abs(f.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3().crossVectors(new Vector3(0, 1, 0), f).normalize();
    const up = new Vector3().crossVectors(f, side);
    const p = new Vector3(...at);
    const corner = (a: number, b: number, d: number): V3 => {
      const v = p.clone().addScaledVector(side, a).addScaledVector(up, b).addScaledVector(f, d);
      return [v.x, v.y, v.z];
    };
    // Lid back and base: thin boxes (approximated by the lid quads and a slab).
    this.detail.color(0.3).quad(corner(0.18, -0.12, -0.012), corner(-0.18, -0.12, -0.012), corner(-0.18, 0.13, -0.012), corner(0.18, 0.13, -0.012), U("dark"));
    this.glow.color(1.1).quad(corner(-0.165, -0.105, 0.002), corner(0.165, -0.105, 0.002), corner(0.165, 0.115, 0.002), corner(-0.165, 0.115, 0.002), U(screen));
    this.detail.color(0.3).cbox(corner(0, -0.14, 0.12), [Math.abs(side.x) * 0.18 + Math.abs(f.x) * 0.12 + 0.012, Math.abs(side.y) * 0.18 + Math.abs(f.y) * 0.12 + 0.012, Math.abs(side.z) * 0.18 + Math.abs(f.z) * 0.12 + 0.012], U("dark"));
    this.detail.color(0.5).cable([corner(0, -0.15, -0.02), corner(0.1, -0.35, -0.1), corner(0.25, -0.5, -0.3)], 0.01, U("cable"));
    this.item("laptop", label, corner(0, 0, 0.45));
  }

  finish(): BuiltCell {
    const amb = this.def.runs[0]?.style === "rs" ? 0.3 : 0.27;
    return {
      id: this.def.id,
      shell: this.shell.bake(this.lamps, amb),
      glow: this.glow.bake([], 1),
      detail: this.detail.bake(this.lamps, amb),
      items: this.items,
    };
  }
}

/** Where each module's PCS laptops sit (on arms off a standoff), facing into the aisle. */
const LAPTOPS: Partial<Record<CellId, [V3, V3, TileName][]>> = {
  lab: [[[0.62, 0.45, 9.4], [-1, -0.25, 0], "laptop-eps"], [[-0.62, 0.45, 6.0], [1, -0.25, 0], "laptop-eclss"]],
  nod1: [[[0.62, 0.5, -1.4], [-1, -0.25, 0], "laptop-sum"]],
  nod2: [[[-0.62, 0.45, 14.1], [1, -0.25, 0], "laptop-sum"]],
  col: [[[-6.2, 0.45, 17.1], [0, -0.25, -1], "laptop-sum"]],
  jpm: [[[8.0, 0.45, 15.9], [0, -0.25, 1], "laptop-eclss"]],
  nod3: [[[-4.0, 0.45, 0.6], [0, -0.25, -1], "laptop-eclss"]],
  sm: [[[0.55, 0.35, -27.4], [-1, -0.2, 0], "laptop-sum"]],
};

/** Build one module (a generator: yields between runs so the caller can spread it over frames). */
export function* buildCell(def: CellDef, labels: Labels): Generator<void, BuiltCell> {
  const b = new CellBuild(def, labels);
  for (const r of def.runs) {
    b.run(r);
    yield;
  }
  if (def.id === "cup") b.cupola();
  // Radial ports in this cell's walls, and the passages it owns (hatch side "a").
  for (const h of HATCHES) {
    if (h.a !== def.id) continue;
    const isEnd = def.runs.some((r) => r.end0 === h.id || r.end1 === h.id);
    if (!isEnd && h.id !== "al-cl") b.radial(h);
    b.passage(h);
  }
  for (const [at, f, screen] of LAPTOPS[def.id] ?? []) b.laptop(at, f, screen, "PCS laptop");
  if (def.id === "sm") {
    // Zvezda's table, in the big compartment, with its straps and a pouch or two.
    b.detail.color(0.75).cbox([0, -0.85, -28.4], [0.5, 0.04, 0.35], tileUV("metal"));
    b.detail.color(0.6).cbox([0, -1.1, -28.4], [0.05, 0.22, 0.05], tileUV("metal"));
    b.detail.color(1).cbox([0.2, -0.79, -28.3], [0.06, 0.02, 0.09], tileUV("bag-food"));
    b.item("table", "Zvezda table", [0, -0.4, -28.4]);
    b.item("vozdukh", "Vozdukh · CO₂ scrubber", [0.5, 0, -23.0]);
  }
  if (def.id === "pma2") b.item("ida", "Hatch to the Lazarus", [0, 0, 22.5], "ida");
  yield;
  return b.finish();
}
