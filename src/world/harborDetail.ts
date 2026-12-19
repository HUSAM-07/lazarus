import {
  BoxGeometry,
  BufferAttribute,
  Float32BufferAttribute,
  CircleGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import { mulberry32 } from "../engine/noise";
import { Kit, lathe } from "../ship/parts";

/**
 * Harbor's fine structure: the modules, visiting vehicles, truss hardware and
 * docking mechanisms that make the station read as the ISS up close. Every
 * builder here only adds parts to Kits (one baked mesh per material per
 * group), so all of this costs a handful of draw calls.
 *
 * Three groups, three Kit sets:
 *  - hull: pressurised shells (hidden while you're inside the station),
 *  - main: everything else that is big enough to see from a few km,
 *  - det:  near-field detail (handrails, bolts, cameras, lights, seams) that
 *          the station drops beyond ~900 m.
 */

export type V3 = [number, number, number];
export const MATS = ["white", "foil", "steel", "dark", "radiator", "solar", "glow", "olive"] as const;
export type MatName = (typeof MATS)[number];
export type KitSet = Record<MatName, Kit>;
export const kitSet = (): KitSet => Object.fromEntries(MATS.map((m) => [m, new Kit()])) as KitSet;

export interface Build {
  hull: KitSet;
  main: KitSet;
  det: KitSet;
  cap: (a: V3, b: V3, r: number) => void;
}

/** The interior lives in this station-local box: nothing but pressurised hull may enter it. */
export const KEEP_OUT = { min: [-11, -6, -34] as V3, max: [16, 3.5, 26] as V3 };
export const inKeepOut = (p: V3, m = 0.4) =>
  p[0] > KEEP_OUT.min[0] - m && p[0] < KEEP_OUT.max[0] + m &&
  p[1] > KEEP_OUT.min[1] - m && p[1] < KEEP_OUT.max[1] + m &&
  p[2] > KEEP_OUT.min[2] - m && p[2] < KEEP_OUT.max[2] + m;

const PI = Math.PI;
/** Euler that turns a cylinder's +Y onto ±X / ±Y / ±Z. */
const ROT = {
  px: [0, 0, -PI / 2] as V3, nx: [0, 0, PI / 2] as V3,
  py: [0, 0, 0] as V3, ny: [PI, 0, 0] as V3,
  pz: [PI / 2, 0, 0] as V3, nz: [-PI / 2, 0, 0] as V3,
};
/** Euler that turns a lathe's +Z onto ±X / ±Y / ±Z. */
const LROT = {
  px: [0, PI / 2, 0] as V3, nx: [0, -PI / 2, 0] as V3,
  py: [-PI / 2, 0, 0] as V3, ny: [PI / 2, 0, 0] as V3,
  pz: [0, 0, 0] as V3, nz: [PI, 0, 0] as V3,
};

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _one = new Vector3(1, 1, 1);
const _a = new Vector3();
const _b = new Vector3();

/** Place `geo` at pos/rot, then (optionally) through `frame`, a port's local → station matrix. */
function put(kit: Kit, geo: BufferGeometry, pos: V3, rot: V3 = [0, 0, 0], frame?: Matrix4) {
  geo.applyMatrix4(_m.compose(_p.set(...pos), _q.setFromEuler(_e.set(...rot)), _one));
  if (frame) geo.applyMatrix4(frame);
  kit.add(geo, [0, 0, 0]);
}
function rodF(kit: Kit, a: V3, b: V3, r: number, sides: number, frame: Matrix4) {
  _a.set(...a).applyMatrix4(frame);
  _b.set(...b).applyMatrix4(frame);
  kit.rod(_a.toArray() as V3, _b.toArray() as V3, r, sides);
}
/** Geometry oriented by a basis matrix and moved to `at`. */
function orient(kit: Kit, geo: BufferGeometry, basis: Matrix4, at: Vector3) {
  geo.applyMatrix4(_m.copy(basis).setPosition(at));
  kit.add(geo, [0, 0, 0]);
}
const v3 = (v: Vector3): V3 => [v.x, v.y, v.z];

/** Detail glow is one vertex-coloured mesh: warm floodlights, green lamps at the occupied port. */
export const WARM: V3 = [2.2, 1.8, 1.2];
export const GREEN: V3 = [0.3, 3.2, 0.9];
export function tint<T extends BufferGeometry>(g: T, c: V3): T {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(c, i * 3);
  g.setAttribute("color", new Float32BufferAttribute(a, 3));
  return g;
}

/**
 * Reorder a baked (non-indexed) mesh's triangles front-to-back as seen from
 * +Z, the side every docking approach comes from: nearer surfaces are drawn
 * first and the depth test rejects what they hide before it is shaded.
 */
export function sortFromFore(g: BufferGeometry) {
  const pos = g.attributes.position;
  const n = pos.count / 3;
  const key = new Float32Array(n);
  for (let i = 0; i < n; i++) key[i] = -(pos.getZ(3 * i) + pos.getZ(3 * i + 1) + pos.getZ(3 * i + 2));
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => key[a] - key[b]);
  for (const name of Object.keys(g.attributes)) {
    const attr = g.attributes[name] as BufferAttribute;
    const w = attr.itemSize * 3;
    const src = attr.array as Float32Array;
    const dst = new Float32Array(src.length);
    for (let i = 0; i < n; i++) dst.set(src.subarray(order[i] * w, order[i] * w + w), i * w);
    g.setAttribute(name, new BufferAttribute(dst, attr.itemSize, attr.normalized));
  }
  return g;
}

/** Solar blanket: a quad with UVs tiled so the cell texture repeats `u` × `v` times. */
export function panelGeo(w: number, h: number, u: number, v: number): BufferGeometry {
  return tileUV(new PlaneGeometry(w, h), u, v);
}
function tileUV<T extends BufferGeometry>(g: T, u: number, v: number): T {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return g;
}

/** A dish antenna (both faces) along the lathe axis, i.e. +Z before `rot`. */
function dish(kit: Kit, pos: V3, rot: V3, r: number, d: number) {
  put(kit, lathe([[0.06, 0], [r * 0.5, d * 0.25], [r, d], [r * 0.96, d + 0.1], [r * 0.5, d * 0.25 + 0.12], [0.06, 0.12]], 14), pos, rot);
}

// ---------------------------------------------------------------- modules

type Axis = "x" | "y" | "z";
/** cyl: a cylinder along the axis; out: +Y onto the [−, +] ends; face: +Z (a disc's normal) onto them. */
const AXES: Record<Axis, { a: V3; u: V3; v: V3; cyl: V3; out: [V3, V3]; face: [V3, V3] }> = {
  x: { a: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1], cyl: ROT.nx, out: [ROT.nx, ROT.px], face: [LROT.nx, LROT.px] },
  y: { a: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0], cyl: ROT.py, out: [ROT.ny, ROT.py], face: [LROT.ny, LROT.py] },
  z: { a: [0, 0, 1], u: [0, 1, 0], v: [1, 0, 0], cyl: ROT.pz, out: [ROT.nz, ROT.pz], face: [LROT.nz, LROT.pz] },
};

export interface ModOpts {
  /** End cones at the [−, +] ends. */
  cones?: [boolean, boolean];
  bands?: number;
  mat?: MatName;
  /** Handrail rows, as angles around the axis (0 = the module's "up" side). */
  rails?: number[];
  /** Axial ranges (module-local) kept clear of handrails: ports, arms, windows. */
  skip?: [number, number][];
  /** Grapple fixtures, as [axial t, angle]. */
  pdgf?: [number, number][];
}

/**
 * A pressurised module: shell, end cones and berthing/MMOD bands go in the
 * hull; handrails, foot restraints, bolt rings and MLI seams in the detail.
 */
export function pmod(b: Build, at: V3, len: number, r: number, axis: Axis, o: ModOpts = {}) {
  const A = AXES[axis];
  const mat = o.mat ?? "white";
  const P = (t: number, th = 0, rho = 0): V3 => {
    const c = Math.cos(th) * rho, s = Math.sin(th) * rho;
    return [0, 1, 2].map((i) => at[i] + A.a[i] * t + A.u[i] * c + A.v[i] * s) as V3;
  };
  b.hull[mat].add(new CylinderGeometry(r, r, len, 28, 1, true), at, A.cyl);
  const nb = o.bands ?? 4;
  for (let k = 0; k <= nb; k++) {
    const t = -len / 2 + (len * k) / nb;
    b.hull.steel.add(new CylinderGeometry(r + 0.18, r + 0.18, k === 0 || k === nb ? 1.1 : 0.35, 28, 1, true), P(t), A.cyl);
  }
  const [c0, c1] = o.cones ?? [true, true];
  for (const e of [-1, 1]) {
    if (!(e < 0 ? c0 : c1)) continue;
    b.hull[mat].add(new CylinderGeometry(r * 0.55, r, 2.4, 28, 1, true), P(e * (len / 2 + 1.2)), A.out[e < 0 ? 0 : 1]);
    // End bulkhead with its berthing ring and hatch.
    b.hull[mat].add(new CircleGeometry(r * 0.55, 28), P(e * (len / 2 + 2.4)), A.face[e < 0 ? 0 : 1]);
    b.hull.steel.add(new CylinderGeometry(r * 0.45, r * 0.45, 0.5, 24, 1, true), P(e * (len / 2 + 2.55)), A.cyl);
    b.hull.dark.add(new CircleGeometry(r * 0.22, 16), P(e * (len / 2 + 2.42)), A.face[e < 0 ? 0 : 1]);
  }

  // Handrails: short gold rails on two standoffs, in rows along the module.
  const skip = (t0: number, t1: number) => o.skip?.some(([s0, s1]) => t1 > s0 && t0 < s1);
  for (const th of o.rails ?? [0.6, -0.6, PI]) {
    for (let t = -len / 2 + 1.4; t + 2.4 < len / 2 - 0.6; t += 4.4) {
      if (skip(t, t + 2.4)) continue;
      const a = P(t, th, r + 0.5), c = P(t + 2.4, th, r + 0.5);
      if (inKeepOut(a) || inKeepOut(c)) continue;
      b.det.foil.rod(a, c, 0.075, 6);
      b.det.foil.rod(P(t + 0.15, th, r + 0.02), P(t + 0.15, th, r + 0.5), 0.055, 4);
      b.det.foil.rod(P(t + 2.25, th, r + 0.02), P(t + 2.25, th, r + 0.5), 0.055, 4);
      // Every other rail carries a foot-restraint socket: a stalk and a plate.
      if (((t * 7) | 0) % 2 === 0 && len > 14) {
        const s = P(t + 1.2, th + 0.22, r + 0.05), f = P(t + 1.2, th + 0.22, r + 1.0);
        if (!inKeepOut(f)) {
          b.det.steel.rod(s, f, 0.09, 5);
          b.det.dark.add(new BoxGeometry(0.7, 0.7, 0.7).scale(1, 0.25, 1.3), f);
        }
      }
    }
  }
  // Bolt rings on the end bands.
  for (const e of [-1, 1])
    for (let i = 0; i < 20; i++) {
      const p = P(e * (len / 2 - 0.15), (i / 20) * PI * 2, r + 0.3);
      if (!inKeepOut(p)) b.det.dark.add(new BoxGeometry(0.24, 0.24, 0.24), p);
    }
  // MLI blanket seams between the bands.
  for (let i = 0; i < 4; i++) {
    const th = PI / 4 + (i * PI) / 2;
    for (let k = 0; k < nb; k++) {
      const a = P(-len / 2 + (len * k) / nb + 0.5, th, r + 0.03), c = P(-len / 2 + (len * (k + 1)) / nb - 0.5, th, r + 0.03);
      if (!inKeepOut(a) && !inKeepOut(c)) b.det.dark.rod(a, c, 0.1, 3);
    }
  }
  for (const [t, th] of o.pdgf ?? []) pdgf(b.det, P(t, th, r), P(t, th, r + 1));
}

/** Power-data grapple fixture: the arm's handhold (base plate, grapple pin, target). */
function pdgf(kit: KitSet, base: V3, up: V3) {
  const n = new Vector3(up[0] - base[0], up[1] - base[1], up[2] - base[2]).normalize();
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n);
  const m = new Matrix4().makeRotationFromQuaternion(q);
  const at = (d: number, side = 0) => new Vector3(...base).addScaledVector(n, d).add(new Vector3(side, 0, 0).applyQuaternion(q));
  orient(kit.steel, new BoxGeometry(2.4, 0.5, 2.4), m, at(0.25));
  orient(kit.steel, new CylinderGeometry(0.32, 0.42, 1.3, 10), m, at(1.1));
  orient(kit.dark, new BoxGeometry(0.9, 0.08, 0.9), m, at(0.55, 1.6));
  orient(kit.steel, new CylinderGeometry(0.08, 0.08, 1.0, 5), m, at(0.9, 1.6));
}

/** A node: a short module with four berthing rings on its sides. */
export function node(b: Build, z: number, skip: [number, number][] = [[-4.6, 4.6]]) {
  pmod(b, [0, 0, z], 20, 6.8, "z", { skip });
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) b.hull.steel.add(new CylinderGeometry(3.4, 3.4, 1.4, 24), [x * 7.1, y * 7.1, z], x ? ROT.px : ROT.py);
}

// ---------------------------------------------------------------- IDSS docking ports

/** Hook pairs around a hard-capture ring. */
export const HOOKS = 12;
const HOOK_R = 3.68;
const HOOK_Z = -1.65;
/** Swung open (rad about the ring tangent); 0 is closed. */
export const HOOK_OPEN = 1.3;

/**
 * One hook pair (an active and a passive hook) in its hinge frame: x radial
 * out, y along the ring, z along the port axis. Closed, the shafts stand up
 * along +z and the claws reach inward over the mating ring.
 */
export function hookPairGeo(): BufferGeometry {
  const k = new Kit();
  for (const t of [-0.24, 0.24]) {
    k.add(new BoxGeometry(0.2, 0.18, 1.5), [0, t, 0.75]);
    k.add(new BoxGeometry(0.55, 0.18, 0.22), [-0.2, t, 1.45]);
    k.add(new BoxGeometry(0.16, 0.18, 0.32), [-0.42, t, 1.24]);
    k.add(new BoxGeometry(0.26, 0.18, 0.3), [0.1, t, 0.1]); // crank lug
  }
  k.add(new CylinderGeometry(0.11, 0.11, 0.8, 8), [0, 0, 0]);
  return k.bake();
}
/** Hinge frame of hook pair `i` in port-local space (port face at z = 0, axis +z). */
export function hookBase(i: number, out: Matrix4) {
  const a = ((i + 0.5) / HOOKS) * PI * 2;
  const c = Math.cos(a), s = Math.sin(a);
  return out.set(c, -s, 0, c * HOOK_R, s, c, 0, s * HOOK_R, 0, 0, 1, HOOK_Z, 0, 0, 0, 1);
}

/**
 * The IDA's IDSS face in port-local space (face at z = 0, axis +z, 12 o'clock
 * +y), placed by `frame`: adapter body, hard-capture ring with hook brackets,
 * three guide pins and three sockets, umbilical connectors, the hatch tunnel,
 * avionics boxes, the centreline target and two reflector targets.
 */
export function idssPort(b: Build, frame: Matrix4, o: { lamps?: Kit; lampTint?: V3; closedHooks?: boolean } = {}) {
  const M = b.main, D = b.det;
  put(M.steel, new CylinderGeometry(3.5, 3.5, 2.2, 32), [0, 0, -3.3], ROT.pz, frame);
  put(M.dark, new CylinderGeometry(1.95, 1.95, 0.3, 24), [0, 0, -0.6], ROT.pz, frame); // hatch
  put(M.dark, new CylinderGeometry(1.8, 1.8, 1.1, 20, 1, true), [0, 0, -1.15], ROT.pz, frame); // tunnel to the hatch
  put(M.steel, lathe([[3.0, 0], [3.78, 0], [3.78, 0.5], [3.0, 0.5], [3.0, 0]], 36), [0, 0, -2.2], [0, 0, 0], frame);
  for (let i = 0; i < HOOKS; i++) {
    const a = ((i + 0.5) / HOOKS) * PI * 2;
    put(M.steel, new BoxGeometry(0.42, 0.9, 0.5), [Math.cos(a) * 3.72, Math.sin(a) * 3.72, -1.55], [0, 0, a], frame);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * PI) / 3, s = a + PI / 3;
    put(M.steel, new CylinderGeometry(0.14, 0.2, 0.9, 8), [Math.cos(a) * 3.38, Math.sin(a) * 3.38, -1.25], ROT.pz, frame);
    put(M.dark, new CylinderGeometry(0.3, 0.3, 0.12, 10), [Math.cos(s) * 3.38, Math.sin(s) * 3.38, -1.66], ROT.pz, frame);
  }
  for (const a of [PI / 2, -PI / 2]) {
    put(M.dark, new BoxGeometry(0.4, 0.75, 0.3), [Math.cos(a) * 3.3, Math.sin(a) * 3.3, -1.55], [0, 0, a], frame);
    for (const t of [-0.2, 0.2]) put(D.steel, new CylinderGeometry(0.05, 0.05, 0.2, 5), [Math.cos(a) * 3.3 - Math.sin(a) * t, Math.sin(a) * 3.3 + Math.cos(a) * t, -1.32], ROT.pz, frame);
  }
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2;
    put(M.dark, new BoxGeometry(0.6, 1.0, 1.4), [Math.cos(a) * 3.8, Math.sin(a) * 3.8, -3.3], [0, 0, a], frame);
  }
  // Centreline target on a standoff at 12 o'clock, read through the docking camera.
  put(M.dark, new BoxGeometry(2.6, 2.6, 0.1), [0, 5.6, -2.6], [0, 0, 0], frame);
  put(M.radiator, new BoxGeometry(2.1, 0.26, 0.12), [0, 5.6, -2.5], [0, 0, 0], frame);
  put(M.radiator, new BoxGeometry(0.26, 2.1, 0.12), [0, 5.6, -2.5], [0, 0, 0], frame);
  put(M.radiator, new CylinderGeometry(0.16, 0.16, 1.6, 8), [0, 5.6, -1.7], ROT.pz, frame);
  put(M.steel, new BoxGeometry(0.4, 1.6, 0.4), [0, 4.5, -2.6], [0, 0, 0], frame);
  // Reflector targets for the visitor's lidar, low left and low right.
  for (const a of [-PI / 4, (-3 * PI) / 4]) {
    const c = Math.cos(a), s = Math.sin(a);
    put(M.radiator, new BoxGeometry(0.9, 0.9, 0.12), [c * 5.2, s * 5.2, -2.9], [0, 0, a], frame);
    put(M.dark, new BoxGeometry(0.5, 0.5, 0.14), [c * 5.2, s * 5.2, -2.9], [0, 0, a], frame);
    rodF(M.steel, [c * 3.5, s * 3.5, -3.3], [c * 5.0, s * 5.0, -2.95], 0.1, 5, frame);
  }
  // Guide lamps on stalks.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2, c = Math.cos(a), s = Math.sin(a);
    rodF(D.steel, [c * 3.5, s * 3.5, -3.2], [c * 4.05, s * 4.05, -3.2], 0.07, 4, frame);
    if (o.lamps) {
      const g = new SphereGeometry(0.32, 8, 6);
      put(o.lamps, o.lampTint ? tint(g, o.lampTint) : g, [c * 4.3, s * 4.3, -3.2], [0, 0, 0], frame);
    }
  }
  if (o.closedHooks)
    for (let i = 0; i < HOOKS; i++) {
      const g = hookPairGeo();
      g.applyMatrix4(hookBase(i, _m)).applyMatrix4(frame);
      D.steel.add(g, [0, 0, 0]);
    }
}

// ---------------------------------------------------------------- Russian segment

export function russianSegment(b: Build) {
  const { hull: H, main: M, det: D } = b;
  // Zvezda: transfer compartment (a ball with ports fore, zenith and nadir),
  // the narrow working compartment under MMOD quilting, the wide aft section,
  // the aft transfer chamber, then Progress.
  H.white.add(new SphereGeometry(4.6, 22, 14), [0, 0, -56]);
  pmod(b, [0, 0, -68], 14, 6.0, "z", { cones: [false, true], bands: 3 });
  for (let k = 0; k < 3; k++)
    for (let j = 0; j < 6; j++)
      H.white.add(new CylinderGeometry(6.28, 6.28, 4.2, 6, 1, true, (j * PI) / 3 + 0.04, PI / 3 - 0.08), [0, 0, -72.6 + k * 4.6], ROT.pz);
  H.white.add(lathe([[8.4, 0], [6.0, 3]], 28), [0, 0, -78]);
  pmod(b, [0, 0, -86], 16, 8.4, "z", { cones: [true, false] });
  H.white.add(new CylinderGeometry(3.0, 3.0, 2.2, 20, 1, true), [0, 0, -97.4], ROT.pz);
  H.steel.add(new CylinderGeometry(3.3, 3.3, 0.6, 20), [0, 0, -98.4], ROT.pz);
  b.cap([0, 0, -96], [0, 0, -77], 8.7);
  // Zvezda's Kurs antennas and the Lira dish.
  for (const [x, y] of [[5, 5], [-5, 5], [5, -5]]) {
    M.steel.rod([x * 0.75, y * 0.75, -94.5], [x * 1.3, y * 1.3, -97.5], 0.12, 5);
    dish(M.steel, [x * 1.3, y * 1.3, -97.5], [0, PI, 0], 0.6, 0.25);
  }
  M.steel.rod([0, 8.4, -82], [0, 13, -82], 0.2, 6);
  dish(M.white, [0, 13, -82], [-PI / 2 + 0.4, 0, 0], 1.4, 0.5);
  cameraBoom(D, [0, 8.4, -92], [0, 10.6, -94.2]);

  // Progress MS, docked aft: cargo module (pressurised), refuelling module,
  // instrument/propulsion module with its two arrays.
  H.steel.add(new CylinderGeometry(1.9, 1.9, 0.6, 16), [0, 0, -98.9], ROT.pz); // probe and docking ring
  H.olive.add(lathe([[1.9, 0], [2.6, 0.5], [3.6, 1.8], [4.0, 3.5], [3.9, 5.5], [3.2, 7.0], [3.0, 7.1]], 24), [0, 0, -99.2], LROT.nz);
  M.white.add(new CylinderGeometry(3.1, 3.1, 2.6, 20), [0, 0, -107.6], ROT.pz);
  for (let i = 0; i < 4; i++) M.foil.add(new SphereGeometry(1.0, 10, 8), [Math.cos(i * PI / 2 + 0.6) * 2.9, Math.sin(i * PI / 2 + 0.6) * 2.9, -107.6]);
  M.white.add(new CylinderGeometry(4.2, 4.2, 3.0, 24, 1, true), [0, 0, -110.4], ROT.pz);
  M.dark.add(new CylinderGeometry(4.25, 4.25, 0.5, 24, 1, true), [0, 0, -109.2], ROT.pz);
  M.dark.add(new CircleGeometry(4.2, 24), [0, 0, -111.9], [0, PI, 0]);
  for (const s of [-1, 1]) {
    M.steel.rod([s * 4.2, 0, -110.4], [s * 5.6, 0, -110.4], 0.25, 6);
    M.solar.add(panelGeo(12.5, 3.4, 5, 1), [s * 11.85, 0, -110.4]);
    M.steel.rod([s * 5.6, 0, -110.4], [s * 18.1, 0, -110.4], 0.08, 4);
  }
  for (const [x, y, z] of [[2.6, 2.6, -101], [-2.8, 2.4, -103.5]]) {
    D.steel.rod([x, y, z], [x * 1.6, y * 1.6, z - 1], 0.08, 4);
    dish(D.steel, [x * 1.6, y * 1.6, z - 1], [-PI / 2, 0, 0], 0.45, 0.18);
  }
  D.steel.rod([0, 4.2, -110], [0, 8.6, -107], 0.08, 4); // long Kurs boom
  b.cap([-18, 0, -110.4], [18, 0, -110.4], 2.4);

  // Poisk (MRM-2) on the transfer compartment's zenith port, its own port open.
  H.steel.add(new CylinderGeometry(2.4, 2.4, 1.6, 20), [0, 5.0, -56]);
  pmod(b, [0, 11.8, -56], 10, 3.6, "y", { bands: 2, rails: [0, PI] });
  H.steel.add(new CylinderGeometry(1.9, 1.9, 0.8, 18), [0, 19.6, -56]);
  M.dark.add(new BoxGeometry(1.4, 0.08, 1.4), [0, 18.8, -52.2]);
  M.radiator.add(new BoxGeometry(1.1, 0.1, 0.16), [0, 18.85, -52.2]);
  M.radiator.add(new BoxGeometry(0.16, 0.1, 1.1), [0, 18.85, -52.2]);
  M.steel.rod([0, 17, -53], [0, 18.8, -52.2], 0.12, 5);
  for (const s of [-1, 1]) {
    D.steel.rod([s * 3.6, 15.5, -56], [s * 5.4, 17.5, -56], 0.08, 4);
    dish(D.steel, [s * 5.4, 17.5, -56], [-PI / 2, 0, 0], 0.4, 0.16);
  }
  b.cap([0, 4, -56], [0, 20.5, -56], 4);

  // Nauka (MLM) on the nadir port, Prichal under it, the ERA arm folded along it.
  H.steel.add(new CylinderGeometry(2.4, 2.4, 2.0, 20), [0, -5.4, -56]);
  pmod(b, [0, -22.5, -56], 28, 6.4, "y", { rails: [0, PI], skip: [[2, 7.5]] });
  H.white.add(new SphereGeometry(4.2, 18, 12), [0, -42.6, -56]);
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]])
    H.steel.add(new CylinderGeometry(1.7, 1.7, 0.9, 16), [x * 4.3, -42.6 + y * 4.3, -56 + z * 4.3], x ? ROT.px : z ? ROT.pz : ROT.py);
  for (const s of [-1, 1]) {
    M.steel.rod([s * 6.4, -30, -56], [s * 8.4, -30, -56], 0.3, 6);
    M.solar.add(panelGeo(18, 6, 8, 3), [s * 17.4, -30, -56]);
    M.dark.add(new BoxGeometry(18, 0.4, 0.5), [s * 17.4, -27, -56]);
  }
  M.steel.rod([0, -18, -62.4], [0, -18, -64.2], 0.3, 6);
  M.radiator.add(new BoxGeometry(6, 12, 0.4), [0, -18, -64.4]);
  // ERA: base, two booms side by side, elbow, end effectors at both ends.
  M.dark.add(new BoxGeometry(1.6, 1.4, 1.6), [6.9, -10.5, -54.2]);
  M.white.rod([7.6, -11, -53.6], [7.6, -27.5, -53.6], 0.45, 10);
  M.white.rod([9.0, -27.5, -55], [9.0, -11, -55], 0.45, 10);
  M.steel.add(new BoxGeometry(1.1, 1.6, 2.4), [8.3, -28.2, -54.3]);
  M.steel.add(new CylinderGeometry(0.6, 0.6, 1.8, 10), [9.0, -10.2, -55]);
  D.dark.add(new BoxGeometry(0.5, 0.6, 0.5), [9.6, -14, -55.4]);
  b.cap([0, -4, -56], [0, -47, -56], 6.8);
  b.cap([-26.4, -30, -56], [26.4, -30, -56], 3.2);

  // Rassvet (MRM-1) on Zarya's nadir port with a Soyuz MS docked under it.
  pmod(b, [0, -13.6, -36], 11, 3.6, "y", { bands: 2, rails: [0, PI] });
  M.white.add(new BoxGeometry(1.6, 4.0, 1.6), [4.4, -14, -36]); // spare ERA elbow
  M.steel.rod([3.6, -14, -36], [3.8, -14, -36], 0.4, 6);
  H.steel.add(new CylinderGeometry(1.9, 1.9, 0.8, 18), [0, -21.8, -36]);
  soyuz(b, -22.2, -36);
  b.cap([0, -6, -36], [0, -43, -36], 4.4);
  b.cap([-18.8, -39.5, -36], [18.8, -39.5, -36], 2.2);
}

/** Soyuz MS hanging nadir from a port whose face is at y = y0. */
function soyuz(b: Build, y0: number, z: number) {
  const { hull: H, main: M, det: D } = b;
  // Orbital module, hatch ring, descent module (the pressurised crew sections).
  H.olive.add(lathe([[1.5, 0], [2.5, 0.4], [3.2, 1.5], [3.4, 3.3], [3.0, 5.3], [1.9, 6.4], [1.5, 6.6]], 20), [0, y0, z], LROT.ny);
  H.steel.add(new CylinderGeometry(1.75, 1.75, 0.5, 16), [0, y0 - 6.85, z]);
  H.olive.add(lathe([[1.6, 0], [2.3, 0.5], [3.2, 4.6], [3.45, 5.5], [3.3, 6.1], [2.0, 6.4]], 20), [0, y0 - 7.1, z], LROT.ny);
  for (const a of [0.4, 2.6]) D.dark.add(new CylinderGeometry(0.35, 0.35, 0.2, 8), [Math.cos(a) * 2.75, y0 - 9.6, z + Math.sin(a) * 2.75], [0, -a, PI / 2]);
  // Instrument and propulsion module with the two wings.
  const ys = y0 - 13.5;
  M.dark.add(new CylinderGeometry(3.0, 3.0, 1.4, 18), [0, ys - 0.7, z]);
  M.white.add(new CylinderGeometry(3.8, 4.1, 5.4, 20), [0, ys - 4.1, z]);
  M.dark.add(new CylinderGeometry(3.95, 3.95, 0.4, 20, 1, true), [0, ys - 3.0, z]);
  M.dark.add(new CircleGeometry(4.1, 20), [0, ys - 6.8, z], [PI / 2, 0, 0]);
  for (const s of [-1, 1]) {
    M.steel.rod([s * 3.9, ys - 4.3, z], [s * 5.2, ys - 4.3, z], 0.2, 6);
    M.solar.add(panelGeo(13.5, 3.6, 5, 2), [s * 11.95, ys - 4.3, z]);
    M.dark.add(new BoxGeometry(0.2, 3.8, 0.2), [s * 8.6, ys - 4.3, z]);
  }
  // Kurs antennas on the orbital module.
  for (const s of [-1, 1]) {
    D.steel.rod([s * 2.2, y0 - 1.2, z], [s * 4.2, y0 + 0.6, z], 0.07, 4);
    dish(D.steel, [s * 4.2, y0 + 0.6, z], [-PI / 2, 0, 0], 0.4, 0.15);
  }
}

// ---------------------------------------------------------------- US segment

export function usSegment(b: Build) {
  const { hull: H, main: M, det: D } = b;
  // Quest airlock on Unity's starboard berth: equipment lock, crew lock, EV hatch,
  // and the four high-pressure O2/N2 tanks around the crew lock.
  pmod(b, [13.2, 0, 2], 9, 6.0, "x", { cones: [true, true], bands: 2, rails: [0.6, -0.6] });
  pmod(b, [22.6, 0, 2], 8, 3.6, "x", { cones: [false, true], bands: 2, rails: [0, PI] });
  M.dark.add(new CylinderGeometry(1.9, 1.9, 0.3, 16), [29.0, 0, 2], ROT.px);
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2, y = Math.cos(a) * 6.1, z = 2 + Math.sin(a) * 6.1;
    M.white.add(new SphereGeometry(1.8, 14, 10), [20.6, y, z]);
    M.steel.rod([20.6, y * 0.6, 2 + (z - 2) * 0.6], [20.6, y * 0.75, 2 + (z - 2) * 0.75], 0.25, 5);
  }
  b.cap([7, 0, 2], [29, 0, 2], 6.3);
  b.cap([20.6, 4.3, -2.5], [20.6, 4.3, 6.5], 1.9);
  b.cap([20.6, -4.3, -2.5], [20.6, -4.3, 6.5], 1.9);

  // Leonardo (PMM) berthed on Unity's nadir.
  pmod(b, [0, -18, 2], 18, 6.6, "y", { rails: [0, PI], pdgf: [[0, PI / 2]] });
  b.cap([0, -7, 2], [0, -30, 2], 7);

  // Z1 truss on Unity's zenith: frame, four CMGs, the Ku-band dish on its boom, S-band.
  M.steel.add(new BoxGeometry(7.4, 0.6, 7.4), [0, 8.2, 2]);
  for (const x of [-3.3, 3.3]) for (const z of [-1.3, 5.3]) M.steel.rod([x, 8.4, z], [x * 0.9, 14.6, 2 + (z - 2) * 0.9], 0.28, 6);
  M.steel.add(new BoxGeometry(6.6, 0.5, 6.6), [0, 14.6, 2]);
  M.white.add(new BoxGeometry(5.4, 4.6, 5.0), [0, 11.4, 2]);
  for (const [x, z, ax] of [[3.1, 2, "x"], [-3.1, 2, "x"], [0, 4.9, "z"], [0, -0.9, "z"]] as [number, number, string][])
    M.foil.add(new CylinderGeometry(1.55, 1.55, 1.1, 16), [x, 11.4, z], ax === "x" ? ROT.px : ROT.pz);
  M.steel.rod([2.6, 14.8, 0], [6.5, 22, -3.5], 0.3, 6);
  dish(M.white, [6.5, 22.2, -3.5], [-PI / 2 - 0.5, 0, 0], 2.7, 0.9);
  M.steel.rod([6.5, 22.2, -3.5], [6.5, 23.4, -2.9], 0.12, 4);
  M.dark.add(new BoxGeometry(1.2, 1.0, 1.0), [-2.4, 15.4, 4.2]);
  dish(M.white, [-2.4, 16.2, 4.2], [-PI / 2 + 0.3, 0, 0], 0.9, 0.3);
  b.cap([0, 7.5, 2], [0, 15, 2], 5.2);
  b.cap([2.6, 14.8, 0], [6.5, 22.2, -3.5], 3.0);

  // BEAM, the inflatable, on Tranquility's aft port: soft-goods lobes and straps.
  H.steel.add(new CylinderGeometry(3.0, 3.0, 1.2, 20), [-22, 0, -5.2], ROT.pz);
  H.white.add(
    lathe([[2.6, 0], [3.6, 0.5], [4.6, 1.6], [4.9, 3], [4.72, 4.4], [4.95, 5.8], [4.72, 7.2], [4.95, 8.6], [4.6, 10], [3.6, 11.2], [2.2, 11.8], [0, 12.1]], 28),
    [-22, 0, -5.8], LROT.nz);
  for (const l of [3, 5.8, 8.6]) D.dark.add(new TorusGeometry(4.97, 0.1, 4, 32), [-22, 0, -5.8 - l]);
  b.cap([-22, 0, -5], [-22, 0, -17.5], 5.2);

  // Destiny's nadir science window and its shutter.
  H.dark.add(new CylinderGeometry(1.7, 1.7, 0.3, 16), [0, -6.85, 25]);
  H.steel.add(new TorusGeometry(1.8, 0.16, 6, 20), [0, -6.95, 25], [PI / 2, 0, 0]);

  // Kibo: the ELM-PS on top, the JEM airlock on the end cone, the JEMRMS
  // folded along the module, and a crowded Exposed Facility.
  H.white.add(lathe([[5, 0], [4.3, 1.1], [2.6, 1.9], [0, 2.2]], 24), [20, 14, 48], LROT.py);
  H.steel.add(new CylinderGeometry(5.15, 5.15, 0.8, 24, 1, true), [20, 7.2, 48]);
  H.steel.add(new CylinderGeometry(5.15, 5.15, 0.35, 24, 1, true), [20, 10.8, 48]);
  b.cap([20, 5, 48], [20, 16, 48], 5.3);
  H.white.add(new CylinderGeometry(2.0, 2.0, 3.6, 16), [43.8, 2.6, 48], ROT.px);
  M.steel.add(new BoxGeometry(3.2, 0.3, 3.0), [46.6, 1.0, 48]); // slide table
  M.dark.add(new BoxGeometry(1.5, 1.4, 1.6), [38, 7.2, 46.5]);
  M.white.rod([38, 7.9, 46.5], [24.6, 8.8, 55.4], 0.45, 10);
  M.white.rod([24.6, 8.8, 56.6], [37.6, 8.8, 57.4], 0.42, 10);
  M.steel.add(new BoxGeometry(1.4, 1.4, 2.4), [24.2, 8.8, 56]);
  M.steel.add(new CylinderGeometry(0.6, 0.6, 1.6, 10), [38.6, 8.8, 57.4], ROT.px);
  b.cap([38, 7.9, 46.5], [24.6, 8.8, 55.4], 1.2);
  b.cap([24.6, 8.8, 56.6], [38.6, 8.8, 57.4], 1.2);
  const rnd = mulberry32(31);
  const efMats: MatName[] = ["white", "foil", "dark", "white", "steel"];
  // The four existing payloads sit at z 44 / 51 alternately; fill the opposite sites.
  for (let k = 0; k < 4; k++) {
    const z = k % 2 ? 44.6 : 51.4;
    const w = 2.2 + rnd() * 1.0, h = 1.4 + rnd() * 1.8, d = 2.0 + rnd() * 0.8;
    M[efMats[k % efMats.length]].add(new BoxGeometry(w, h, d), [44 + k * 3.4, -0.4 + h / 2, z]);
  }
  M.white.add(new BoxGeometry(2.2, 2.8, 5), [55.2, 1.0, 48]);
  M.steel.rod([50.8, 0.6, 51.4], [50.8, 3.4, 51.4], 0.12, 5);
  dish(M.white, [50.8, 3.4, 51.4], [-PI / 2 + 0.5, 0, 0], 0.9, 0.3);
  M.white.rod([49, -0.1, 53.7], [55.4, -0.1, 53.7], 0.25, 8); // JEM small fine arm, stowed
  pdgf(D, [49, -1.6, 48], [49, -2.6, 48]);
  b.cap([42, -1, 48], [56, -1, 48], 6.6);

  // Columbus: external payloads on the end cone, Bartolomeo on the ram face.
  for (const [y, z] of [[1, 46.2], [1, 50.2], [-1, 48]]) {
    M.steel.add(new BoxGeometry(2.6, 0.3, 2.6), [-21, y * 6.75, z]);
    M[y > 0 && z < 48 ? "white" : "foil"].add(new BoxGeometry(2.3, 2.2, 2.3), [-21, y * 8.0, z]);
  }
  M.steel.add(new BoxGeometry(12, 5, 0.4), [-17, 0, 55.4]);
  for (const [x, w, h, m] of [[-21.5, 2.6, 2.4, "white"], [-17.5, 3, 3.2, "dark"], [-13.4, 2.4, 2.0, "foil"]] as [number, number, number, MatName][])
    M[m].add(new BoxGeometry(w, h, 1.8), [x, 0, 56.5]);
  for (const s of [-1, 1]) M.steel.rod([-17 + s * 5, 0, 54.6], [-17 + s * 5, 0, 55.2], 0.2, 5);
  b.cap([-23, 0, 56.2], [-11, 0, 56.2], 2.6);
  cameraBoom(D, [-26.2, 4.2, 48], [-28.4, 5.6, 48]);
}

// ---------------------------------------------------------------- visiting vehicles at Harmony

export function harmonyVisitors(b: Build) {
  const { hull: H, main: M, det: D } = b;
  // PMA-3 + IDA-3 on Harmony's zenith, Crew Dragon docked.
  H.foil.add(lathe([[5.5, 0], [4.4, 2.6], [3.9, 6], [3.9, 8.2], [3.3, 9.2]], 28), [0, 7.6, 48], LROT.py);
  const frame = new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)).setPosition(0, 21.2, 48);
  // Steady green lamps: the port is occupied.
  idssPort(b, frame, { lamps: b.det.glow, lampTint: GREEN, closedHooks: true });
  // Dragon: passive docking ring, nose interface, pressure vessel, shield, trunk.
  H.steel.add(lathe([[2.4, 0], [3.15, 0], [3.15, 0.5], [2.4, 0.5], [2.4, 0]], 28), [0, 19.5, 48], LROT.py);
  H.steel.add(new CylinderGeometry(2.3, 2.3, 0.7, 20, 1, true), [0, 20.3, 48]);
  const y0 = 20.6;
  H.white.add(lathe([[2.3, 0], [2.7, 0.5], [3.0, 1.1], [5.75, 10.3], [6.0, 10.9], [6.0, 11.5]], 32), [0, y0, 48], LROT.py);
  H.dark.add(new CylinderGeometry(6.05, 6.05, 0.5, 32, 1, true), [0, y0 + 11.75, 48]);
  /** A flat feature lying on the conical sidewall at angle `a`, height `l` above the nose. */
  const onWall = (geo: BufferGeometry, a: number, l: number) => {
    const r = 3.0 + ((5.75 - 3.0) * (l - 1.1)) / 9.2 + 0.1;
    geo.rotateX(0.29).rotateY(PI / 2 - a).translate(Math.cos(a) * r, y0 + l, 48 + Math.sin(a) * r);
    H.dark.add(geo, [0, 0, 0]);
  };
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2;
    onWall(new BoxGeometry(1.4, 2.4, 0.3), a, 5.2); // SuperDraco pods
    onWall(new BoxGeometry(0.7, 0.5, 0.25), a + PI / 4, 2.4); // Dracos
  }
  for (const a of [0.3, -0.3]) onWall(new BoxGeometry(1.0, 0.9, 0.2), a, 3.4); // windows
  // The nose cone, hinged open forward.
  M.white.add(lathe([[0, 0.9], [1.3, 0.8], [2.2, 0.45], [2.6, 0], [2.5, 0.05], [2.1, 0.4], [1.25, 0.7], [0, 0.8]], 20), [0, y0 + 1.6, 43.0], [-PI + 0.2425, 0, 0]);
  M.steel.rod([0, y0 + 0.4, 45.2], [0, y0 + 0.4, 43.6], 0.15, 5);
  // Trunk: body-mounted solar on one half, radiator on the other, four fins.
  const yt = y0 + 12.0, ht = 7.4;
  M.solar.add(tileUV(new CylinderGeometry(5.6, 5.6, ht, 18, 1, true, 0, PI), 8, 3), [0, yt + ht / 2, 48]);
  M.radiator.add(new CylinderGeometry(5.6, 5.6, ht, 18, 1, true, PI, PI), [0, yt + ht / 2, 48]);
  M.dark.add(new CircleGeometry(5.6, 24), [0, yt + ht, 48], [-PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i * PI) / 2;
    M.white.add(new BoxGeometry(2.2, 3.0, 0.25), [Math.cos(a) * 6.65, yt + ht - 1.5, 48 + Math.sin(a) * 6.65], [0, -a, 0]);
  }
  b.cap([0, 7, 48], [0, 40.5, 48], 6.3);

  // Cygnus berthed on Harmony's nadir: pressurised cargo module, service
  // module with its main engine, and the two round UltraFlex arrays.
  H.steel.add(new CylinderGeometry(3.4, 3.4, 0.8, 20), [0, -8.2, 48]);
  H.white.add(lathe([[3.2, 0], [4.6, 1.4], [4.6, 18], [4.3, 18.6]], 28), [0, -8.6, 48], LROT.ny);
  for (const y of [-13, -18, -23]) H.steel.add(new CylinderGeometry(4.72, 4.72, 0.3, 28, 1, true), [0, y, 48]);
  pdgf(D, [4.6, -15.5, 48], [5.6, -15.5, 48]);
  M.foil.add(new CylinderGeometry(4.2, 4.2, 4.6, 24), [0, -29.5, 48]);
  M.dark.add(new CylinderGeometry(4.25, 4.25, 0.5, 24, 1, true), [0, -27.6, 48]);
  M.dark.add(new CylinderGeometry(0.5, 1.3, 1.6, 12, 1, true), [0, -32.6, 48]);
  for (const s of [-1, 1]) {
    M.steel.rod([s * 4.2, -29.5, 48], [s * 6.6, -29.5, 48], 0.3, 6);
    M.steel.add(new CylinderGeometry(0.5, 0.5, 0.6, 10), [s * 11.8, -29.5, 48.05], ROT.pz);
    M.solar.add(tileUV(new CircleGeometry(5.6, 10), 3, 3), [s * 11.8, -29.5, 48]);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * PI * 2;
      M.steel.rod([s * 11.8, -29.5, 48.08], [s * 11.8 + Math.cos(a) * 5.6, -29.5 + Math.sin(a) * 5.6, 48.08], 0.07, 4);
    }
  }
  b.cap([0, -7, 48], [0, -33.5, 48], 4.9);
  b.cap([-11.8, -29.5, 48], [11.8, -29.5, 48], 5.7);
}

// ---------------------------------------------------------------- truss hardware

export function trussHardware(b: Build, ty: number, tz: number, half: number) {
  const { main: M, det: D } = b;
  const rnd = mulberry32(17);
  const oruMats: MatName[] = ["white", "dark", "foil", "white", "steel"];
  /** An ExPRESS Logistics Carrier on PAS standoffs, crowded with ORUs. */
  const elc = (x: number, side: number) => {
    const y0 = ty + side * (half + 1.3);
    for (const dx of [-4.5, 4.5]) for (const dz of [-2.4, 2.4]) M.steel.rod([x + dx, ty + side * half, tz + dz], [x + dx, y0, tz + dz], 0.18, 5);
    M.steel.add(new BoxGeometry(12.6, 0.6, 7.4), [x, y0, tz]);
    for (let i = 0; i < 6; i++) {
      const w = 2.4 + rnd() * 1.4, h = 1.2 + rnd() * 2.4, d = 2.2 + rnd() * 1.0;
      const ox = -4.4 + (i % 3) * 4.4, oz = i < 3 ? -1.8 : 1.8;
      M[oruMats[(i + Math.abs(Math.round(x)) + (side > 0 ? 0 : 2)) % oruMats.length]].add(new BoxGeometry(w, h, d), [x + ox, y0 + side * (0.3 + h / 2), tz + oz]);
      D.foil.rod([x + ox - w / 2 + 0.3, y0 + side * (0.3 + h + 0.25), tz + oz], [x + ox + w / 2 - 0.3, y0 + side * (0.3 + h + 0.25), tz + oz], 0.06, 4);
    }
    b.cap([x - 6, y0 + side * 1.8, tz], [x + 6, y0 + side * 1.8, tz], 4.3);
  };
  elc(-73, -1); // ELC-1, P3 nadir
  elc(73, 1); // ELC-2, S3 zenith
  elc(-73, 1); // ELC-3, P3 zenith
  elc(73, -1); // ELC-4, S3 nadir
  // ESP-3 on P3's ram face.
  const ze = tz + half + 1.4;
  for (const dx of [-3.5, 3.5]) M.steel.rod([-73 + dx, ty, tz + half], [-73 + dx, ty, ze], 0.2, 5);
  M.steel.add(new BoxGeometry(10, 5, 0.5), [-73, ty, ze]);
  for (let i = 0; i < 3; i++) M[oruMats[i + 1]].add(new BoxGeometry(2.6, 3.4, 1.6 + i * 0.4), [-76.4 + i * 3.4, ty, ze + 1.05 + i * 0.2]);
  b.cap([-78, ty, ze + 1], [-68, ty, ze + 1], 3);

  // S1/P1 wake face: ammonia tank assemblies, pump modules, nitrogen tanks.
  const zw = tz - half;
  for (const s of [-1, 1]) {
    const x = s * 30;
    M.white.add(new BoxGeometry(6.5, 4.0, 2.2), [x, ty, zw - 1.4]);
    for (const dx of [-1.6, 1.6]) M.white.add(new SphereGeometry(1.7, 14, 10), [x + dx, ty, zw - 2.6]);
    M.dark.add(new BoxGeometry(4.5, 3.2, 2.6), [s * 40, ty + 0.2, zw - 1.6]);
    M.radiator.add(new BoxGeometry(4.0, 0.2, 2.2), [s * 40, ty + 1.9, zw - 1.6]);
    M.foil.add(new BoxGeometry(3, 3, 2), [s * 47.5, ty - 0.4, zw - 1.2]);
    M.white.add(new SphereGeometry(1.2, 12, 8), [s * 47.5, ty - 0.4, zw - 2.6]);
    b.cap([s * 26, ty, zw - 2], [s * 49, ty, zw - 2], 2.6);
    // S-band antenna on its mast (SASA).
    M.steel.rod([s * 18, ty + half, 19.5], [s * 18, ty + half + 5.3, 19.5], 0.25, 6);
    M.dark.add(new BoxGeometry(1, 1, 1), [s * 18, ty + half + 5.6, 19.5]);
    dish(M.white, [s * 18, ty + half + 6.1, 19.7], [-0.93, 0, 0], 1.3, 0.5);
    // Radiator fluid lines along the truss belly, flex hoses down to each radiator.
    for (const dz of [-1.6, 1.6]) D.steel.rod([s * 19, ty - half - 0.3, tz + dz], [s * 50, ty - half - 0.3, tz + dz], 0.18, 5);
    for (let k = 0; k < 3; k++) {
      const xr = s * (24 + k * 10);
      for (const dx of [-1.2, 1.2]) D.steel.rod([xr + dx, ty - half - 0.3, tz - 1.6], [xr + dx, ty - half - 2.6, tz + 0.9], 0.13, 4);
    }
    // Floodlights under the truss, cameras on booms, the CETA cart on its rails.
    for (const xl of [14, 52]) {
      D.dark.add(new BoxGeometry(1.2, 0.5, 0.9), [s * xl, ty - half - 0.35, tz + 2.3]);
      D.glow.add(tint(new BoxGeometry(0.9, 0.12, 0.6), WARM), [s * xl, ty - half - 0.62, tz + 2.3]);
    }
    cameraBoom(D, [s * 10, ty + half, tz + 2.6], [s * 10, ty + half + 2.6, tz + 4.2]);
    cameraBoom(D, [s * 56, ty + half, tz - 2.6], [s * 56, ty + half + 2.8, tz - 4]);
    D.dark.add(new BoxGeometry(3.2, 0.8, 3.4), [s * 30, ty + half + 0.6, tz + 1.7]);
  }
  for (const dz of [0.8, 2.6]) D.steel.rod([-56, ty + half + 0.15, tz + dz], [56, ty + half + 0.15, tz + dz], 0.1, 4);
}

/** A camera (housing, lens, light bar) on the end of a short boom. */
function cameraBoom(k: KitSet, base: V3, tip: V3) {
  k.steel.rod(base, tip, 0.12, 5);
  k.dark.add(new BoxGeometry(0.9, 0.7, 1.2), tip);
  k.steel.add(new CylinderGeometry(0.22, 0.26, 0.5, 8), [tip[0], tip[1], tip[2] + 0.75], ROT.pz);
  k.glow.add(tint(new BoxGeometry(0.7, 0.18, 0.1), WARM), [tip[0], tip[1] + 0.5, tip[2] + 0.6]);
}

// ---------------------------------------------------------------- arms

/** Canadarm2 parked across the stack from the Mobile Base, Dextre riding the base. */
export function robotics(b: Build, ty: number, tz: number, half: number) {
  const { main: M, det: D } = b;
  const top = ty + half; // truss top face
  // Mobile Base System on the rails, with its own PDGF and payload site.
  M.dark.add(new BoxGeometry(8, 2, 6), [0, top + 1.2, tz + 2]);
  D.steel.add(new BoxGeometry(3, 0.3, 2.4), [-1.4, top + 2.35, tz + 4.2]);
  for (const x of [-3.6, 3.6]) D.steel.add(new BoxGeometry(0.6, 0.6, 6.4), [x, top + 0.4, tz + 2]);

  // Canadarm2: base LEE, shoulder joints, two booms, elbow, wrist, the latching end effector.
  const base: V3 = [-2, top + 2.4, tz + 2], sh: V3 = [-2, top + 5.8, tz + 6], el: V3 = [-18, top + 11.8, tz - 10], wr: V3 = [-16, top + 6.8, tz - 30];
  M.steel.rod(base, sh, 0.95, 12);
  M.steel.add(new CylinderGeometry(1.25, 1.25, 2.4, 14), sh, ROT.px);
  const s = new Vector3(...sh), e = new Vector3(...el), w = new Vector3(...wr);
  const u1 = e.clone().sub(s).normalize(), u2 = w.clone().sub(e).normalize();
  const boomA = s.clone().addScaledVector(u1, 1.4), boomB = e.clone().addScaledVector(u1, -1.3);
  const boomC = e.clone().addScaledVector(u2, 1.3), boomD = w.clone().addScaledVector(u2, -1.2);
  M.white.rod(v3(boomA), v3(boomB), 0.82, 14);
  M.white.rod(v3(boomC), v3(boomD), 0.82, 14);
  // Elbow joint: a drum across the plane of the two booms.
  const axis = new Vector3().crossVectors(u1, u2).normalize();
  M.steel.rod(v3(e.clone().addScaledVector(axis, -1.3)), v3(e.clone().addScaledVector(axis, 1.3)), 1.2, 14);
  // Wrist: pitch, yaw, roll drums, then the LEE pointing down.
  M.steel.rod(v3(w.clone().addScaledVector(axis, -1.1)), v3(w.clone().addScaledVector(axis, 1.1)), 1.05, 12);
  M.steel.rod(wr, [wr[0], wr[1] - 1.6, wr[2]], 1.0, 12);
  M.white.rod([wr[0], wr[1] - 1.6, wr[2]], [wr[0], wr[1] - 4.4, wr[2]], 1.15, 14);
  M.dark.add(new CylinderGeometry(1.2, 1.2, 0.4, 14, 1, true), [wr[0], wr[1] - 4.3, wr[2]]);
  D.dark.add(new BoxGeometry(0.7, 0.9, 0.7), [wr[0] + 1.35, wr[1] - 3.2, wr[2]]);
  // Boom detail: MLI seams and the CLPA cameras near the elbow and wrist.
  for (const [p, q] of [[boomA, boomB], [boomC, boomD]] as [Vector3, Vector3][]) {
    const len = p.distanceTo(q), dir = q.clone().sub(p).normalize();
    for (let t = 2.5; t < len - 1; t += 4) {
      const c = p.clone().addScaledVector(dir, t);
      D.dark.rod(v3(c.clone().addScaledVector(dir, -0.15)), v3(c.clone().addScaledVector(dir, 0.15)), 0.86, 14);
    }
  }
  for (const [c, u] of [[boomB, u1], [boomD, u2]] as [Vector3, Vector3][]) {
    const side = new Vector3().crossVectors(u, axis).normalize();
    const cam = c.clone().addScaledVector(u, -2.2).addScaledVector(side, 1.3);
    D.steel.rod(v3(c.clone().addScaledVector(u, -2.2)), v3(cam), 0.12, 4);
    D.dark.add(new BoxGeometry(0.8, 0.8, 0.8), v3(cam));
  }
  b.cap(base, sh, 1.4);
  b.cap(sh, el, 1.4);
  b.cap(el, wr, 1.4);
  b.cap(wr, [wr[0], wr[1] - 4.4, wr[2]], 1.4);

  // Dextre (SPDM): stand, torso, shoulder bar, head cameras, two arms with OTCM tool heads.
  const dx = 3.2, dz = tz + 2.5;
  M.steel.add(new CylinderGeometry(0.8, 0.9, 0.8, 10), [dx, top + 2.6, dz]);
  M.white.add(new BoxGeometry(1.8, 6.5, 1.8), [dx, top + 6.25, dz]);
  M.dark.add(new BoxGeometry(2.2, 1.6, 2.2), [dx, top + 4.0, dz]);
  M.steel.add(new BoxGeometry(6.6, 1.1, 1.4), [dx, top + 8.4, dz]);
  M.foil.add(new BoxGeometry(1.2, 1.2, 1.6), [dx, top + 10.0, dz]);
  for (const sx of [-0.5, 0.5]) D.dark.add(new CylinderGeometry(0.22, 0.22, 0.6, 8), [dx + sx, top + 10.0, dz + 1.0], ROT.pz);
  const arms: [V3, V3, V3][] = [
    [[dx + 3.1, top + 8.4, dz], [dx + 4.0, top + 4.7, dz + 2.5], [dx + 3.2, top + 3.3, dz + 5.1]],
    [[dx - 3.1, top + 8.4, dz], [dx - 2.9, top + 4.8, dz - 2.7], [dx - 1.8, top + 3.4, dz - 4.9]],
  ];
  for (const [a, el2, wr2] of arms) {
    M.white.rod(a, el2, 0.42, 10);
    M.white.rod(el2, wr2, 0.38, 10);
    M.steel.add(new SphereGeometry(0.6, 10, 8), el2);
    M.dark.add(new BoxGeometry(0.9, 0.9, 1.4), wr2);
    D.steel.add(new CylinderGeometry(0.25, 0.25, 0.6, 8), [wr2[0], wr2[1] - 0.7, wr2[2]]);
  }
  b.cap([dx, top + 2.5, dz], [dx, top + 10.5, dz], 3.4);
}

// ---------------------------------------------------------------- iROSA

/**
 * An iROSA roll-out array laid over an old wing: narrower, half as long,
 * canted ~10° toward the Sun off a bracket on the mast canister.
 */
export function iRosa(b: Build, root: Vector3, along: Vector3, n: Vector3) {
  const L = 55, W = 18, cant = 0.17;
  const dir = along.clone().multiplyScalar(Math.cos(cant)).addScaledVector(n, Math.sin(cant)).normalize();
  const base = root.clone().addScaledVector(along, 3).addScaledVector(n, 2.2);
  const X = new Vector3(1, 0, 0);
  const Z = new Vector3().crossVectors(X, dir);
  const basis = new Matrix4().makeBasis(X, dir, Z);
  orient(b.main.solar, panelGeo(W, L, 8, 19), basis, base.clone().addScaledVector(dir, L / 2));
  const tip = base.clone().addScaledVector(dir, L);
  for (const s of [-1, 1]) {
    b.main.steel.rod(v3(base.clone().addScaledVector(X, (s * W) / 2)), v3(tip.clone().addScaledVector(X, (s * W) / 2)), 0.2, 6);
    b.main.steel.rod(v3(root.clone().addScaledVector(X, s * 2)), v3(base.clone().addScaledVector(X, (s * W) / 2)), 0.25, 5);
  }
  orient(b.main.dark, new BoxGeometry(W + 1, 1.0, 1.3), basis, base);
  orient(b.main.dark, new BoxGeometry(W + 0.6, 0.5, 0.7), basis, tip);
  b.cap(v3(base), v3(tip), W / 2 + 0.5);
}
