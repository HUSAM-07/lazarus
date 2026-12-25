import { DoubleSide, ShaderMaterial, Vector4, type DataTexture, type Texture } from "three";
import { CITY_FRAGMENT, CITY_VERTEX } from "../city/glsl";
import { earthUniforms } from "../light";
import { AIR_FRAGMENT, AIR_VERTEX, PAINT_GLSL, Shape, type RGB, type V3 } from "./mesh";
import type { Print } from "./print";
import { CELLS } from "./screens";
import type { Kind } from "./scatter";
import { SIGNAL_GLSL } from "./signals";

/** Surfaces the shader knows. */
const enum S {
  Plain = 0,
  /** Colour by the item's own number. */
  Tint = 1,
  Lamp = 2,
  /** One lens of a signal: uv.x 0 green, 1 amber, 2 red. */
  Lens = 3,
  /** The walking man: paint.r 0 across its own road, 1 across the other. */
  Walk = 4,
  /** Street name: paint.r which of the two. */
  Name = 5,
  /** Lettering: paint.r · 255 = which, paint.g ink light (1) or dark (0), paint.b ground. */
  Print = 6,
  Glass = 7,
  Mesh = 8,
  /** Cloth that waves with uv.x. */
  Flag = 9,
  Slats = 10,
  /** Magazines, sweets, pictures of food. */
  Wares = 11,
  Stone = 12,
  /** Stairs going down, seen through a hole that isn't there. */
  Stairs = 13,
  /** A lit poster. */
  Poster = 14,
  Metal = 15,
}
/** Everything that stands on a pavement, in the order of `kinds()`. */
export const enum F {
  Signal = 0,
  Post = 1,
  Sign = 2,
  Cobra = 3,
  Crook = 4,
  Hydrant = 5,
  Bin = 6,
  Mailbox = 7,
  Newsboxes = 8,
  Newsstand = 9,
  Cart = 10,
  Subway = 11,
  Shelter = 12,
  Stack = 13,
  Bench = 14,
  Kiosk = 15,
  Shed = 16,
  Flag = 17,
  Tables = 18,
  Planter = 19,
  Rack = 20,
  Parked = 21,
  Yield = 22,
}

const YELLOW: RGB = [0.72, 0.4, 0.01], GALV: RGB = [0.34, 0.35, 0.36], BLACK: RGB = [0.018, 0.019, 0.02], GREEN: RGB = [0.012, 0.07, 0.04], STEEL: RGB = [0.45, 0.46, 0.47];
const WORDS = ["NEWS", "SUBWAY", "HOT DOGS", "PRETZELS", "MAIL", "BUS", "THE LAZARUS", "TRANQUILITY BASE", "HARBOR STATION", "HALAL FOOD", "COFFEE", "DAILY ORBIT", "YIELD"];

/** A three-lamp head whose lenses face −x, its middle at (x, y, z). */
function head(s: Shape, x: number, y: number, z: number, fine: boolean) {
  s.as(S.Plain, YELLOW).box(x, y - 0.53, z - 0.17, x + 0.2, y + 0.53, z + 0.17, fine ? "" : "X");
  for (let i = 0; i < 3; i++) {
    const c = y - 0.34 + i * 0.34, r = 0.115, n = fine ? 10 : 4;
    s.as(S.Lens);
    const o = s.v([x - 0.015, c, z], [-1, 0, 0], i, 0);
    for (let k = 0; k <= n; k++) s.v([x - 0.015, c + Math.sin((k / n) * 6.2832) * r, z + Math.cos((k / n) * 6.2832) * r], [-1, 0, 0], i, 1);
    for (let k = 0; k < n; k++) s.idx.push(o, o + 1 + k, o + 2 + k);
    if (!fine) continue;
    // Visor: three quarters of a tube.
    s.as(S.Plain, [0.5, 0.28, 0.01]);
    for (let k = 0; k < 6; k++) {
      const p = (k / 6) * 3.9 - 0.38, q = ((k + 1) / 6) * 3.9 - 0.38, a = [Math.sin(p) * 0.135, Math.cos(p) * 0.135], b = [Math.sin(q) * 0.135, Math.cos(q) * 0.135];
      s.quad([x, c + a[0], z + a[1]], [x, c + b[0], z + b[1]], [x - 0.2, c + b[0], z + b[1]], [x - 0.2, c + a[0], z + a[1]]);
    }
  }
}
/** Pedestrian signals: one facing −z (over this road), one facing −x (over the other). */
function walkers(s: Shape) {
  s.as(S.Plain, YELLOW).box(-0.2, 2.35, -0.38, 0.2, 2.78, -0.16, "").box(-0.38, 2.35, -0.15, -0.16, 2.78, 0.25, "");
  s.as(S.Walk, [0, 0, 0]).quad([0.17, 2.38, -0.39], [-0.17, 2.38, -0.39], [-0.17, 2.75, -0.39], [0.17, 2.75, -0.39]);
  s.as(S.Walk, [1, 0, 0]).quad([-0.39, 2.38, -0.12], [-0.39, 2.38, 0.22], [-0.39, 2.75, 0.22], [-0.39, 2.75, -0.12]);
}
/** The two street names, each blade along its own street. */
function blades(s: Shape, y: number) {
  const L = 0.62, h = 0.24;
  s.as(S.Name, [0, 0, 0]);
  s.quad([-L, y, 0.075], [L, y, 0.075], [L, y + h, 0.075], [-L, y + h, 0.075]);
  s.quad([L, y, -0.075], [-L, y, -0.075], [-L, y + h, -0.075], [L, y + h, -0.075]);
  y -= h + 0.05;
  s.as(S.Name, [1, 0, 0]);
  s.quad([0.075, y, L], [0.075, y, -L], [0.075, y + h, -L], [0.075, y + h, L]);
  s.quad([-0.075, y, -L], [-0.075, y, L], [-0.075, y + h, L], [-0.075, y + h, -L]);
}
/** Octagonal pole with a 6.1 m arm out over the road (−z) for drivers going +x. */
function signal(fine: boolean): Shape {
  const s = new Shape(), n = fine ? 8 : 4;
  s.as(S.Metal, GALV);
  if (fine) s.bar([0, 0, 0], [0, 0.55, 0], 0.2, 0.17, 8);
  s.bar([0, 0, 0], [0, 6.0, 0], 0.115, 0.085, n);
  s.bar([0, 5.45, 0], [0, 5.95, -3.0], 0.06, 0.05, n).bar([0, 5.95, -3.0], [0, 6.1, -6.1], 0.05, 0.04, n);
  if (fine) s.bar([0, 6.0, 0], [0, 6.02, -3.4], 0.012, 0.012, 4);
  head(s, -0.1, 5.5, -5.9, fine);
  head(s, -0.36, 3.9, 0, fine);
  walkers(s);
  blades(s, 4.95);
  return s;
}
function post(): Shape {
  const s = new Shape();
  s.as(S.Metal, GALV).bar([0, 0, 0], [0, 3.9, 0], 0.07, 0.06, 6, true);
  walkers(s);
  blades(s, 3.55);
  return s;
}
function sign(): Shape {
  const s = new Shape();
  s.as(S.Metal, GALV).bar([0, 0, 0], [0, 3.4, 0], 0.035, 0.035, 5, true);
  blades(s, 3.05);
  return s;
}
/** Give way: a red triangle on its point with a white middle, for drivers going +x. */
function giveWay(): Shape {
  const s = new Shape(), y = 2.45, tri = (x: number, r: number) => {
    // About its own middle, a third of the way down from the top edge.
    const o = [[r / 2, -r * 0.866], [-r, 0], [r / 2, r * 0.866]].map(([v, z]) => s.v([x, y + v, z], [-1, 0, 0], 0, 0));
    s.idx.push(o[0], o[1], o[2]);
  };
  s.as(S.Metal, GALV).bar([0, 0, 0], [0, 2.8, 0], 0.035, 0.035, 5, true);
  s.as(S.Plain, [0.62, 0.02, 0.025]);
  tri(-0.045, 0.6);
  s.as(S.Plain, [0.72, 0.72, 0.7]);
  tri(-0.05, 0.33);
  s.as(S.Print, [12 / 255, 1, 0.35]).quad([-0.055, y + 0.185, -0.23], [-0.055, y + 0.185, 0.23], [-0.055, y + 0.277, 0.23], [-0.055, y + 0.277, -0.23]);
  s.as(S.Metal, GALV);
  tri(-0.04, 0.6);
  return s;
}
/** Cobra-head lamp: 9 m, arm over the road (−z). */
function cobra(fine: boolean): Shape {
  const s = new Shape(), n = fine ? 8 : 3;
  s.as(S.Metal, GALV);
  if (fine) s.bar([0, 0, 0], [0, 0.7, 0], 0.19, 0.15, 8);
  s.bar([0, 0, 0], [0, 8.6, 0], 0.11, 0.065, n);
  const arc: V3[] = fine ? [[0, 8.2, 0], [0, 8.75, -0.5], [0, 9.0, -1.2], [0, 9.05, -2.1]] : [[0, 8.4, 0], [0, 9.05, -2.1]];
  for (let i = 0; i + 1 < arc.length; i++) s.bar(arc[i], arc[i + 1], 0.045, 0.04, n);
  s.as(S.Plain, [0.3, 0.31, 0.32]).box(-0.17, 8.99, -2.75, 0.17, 9.12, -2.05, "y");
  s.as(S.Lamp, [1, 0.8, 0.55]).quad([-0.13, 8.985, -2.7], [0.13, 8.985, -2.7], [0.13, 8.985, -2.15], [-0.13, 8.985, -2.15]);
  return s;
}
/** Bishop's crook: cast iron, a curl, a hanging lantern (1890s, still on Fifth and Broadway). */
function crook(fine: boolean): Shape {
  const s = new Shape(), n = fine ? 8 : 4;
  s.as(S.Plain, BLACK);
  if (fine) s.lathe(0, 0, [[0.3, 0], [0.3, 0.12], [0.22, 0.2], [0.2, 0.75], [0.13, 0.95], [0.15, 1.02], [0.085, 1.15], [0.075, 3.4], [0.11, 3.45], [0.065, 3.55], [0.05, 5.6]], 10);
  else s.bar([0, 0, 0], [0, 5.6, 0], 0.12, 0.05, 4);
  const k = fine ? 10 : 4;
  let p: V3 = [0, 5.6, 0];
  for (let i = 1; i <= k; i++) {
    // Over the top and back in on itself.
    const a = (i / k) * 3.7, r = 0.62 - 0.12 * (i / k), q: V3 = [0, 5.6 + Math.sin(a) * r * 1.15, -0.62 + Math.cos(a) * r];
    s.bar(p, q, 0.045, 0.04, n > 4 ? 6 : 3);
    p = q;
  }
  if (fine) s.bar([0, 4.9, 0], [0, 5.55, -0.42], 0.018, 0.018, 4).bar([0, 5.55, -0.42], [0, 6.0, -0.2], 0.018, 0.018, 4);
  s.lathe(0, -1.12, [[0.03, 5.45], [0.06, 5.35], [0.26, 5.12], [0.27, 5.06]], fine ? 10 : 5);
  s.as(S.Lamp, [1, 0.78, 0.5]).lathe(0, -1.12, [[0.0, 4.7], [0.13, 4.76], [0.2, 4.92], [0.2, 5.06]], fine ? 10 : 5);
  return s;
}
/** Black with silver caps. */
function hydrant(): Shape {
  const s = new Shape();
  s.as(S.Plain, BLACK).lathe(0, 0, [[0.18, 0], [0.18, 0.05], [0.115, 0.07], [0.105, 0.42], [0.14, 0.45], [0.14, 0.5]], 10);
  s.as(S.Metal, STEEL).lathe(0, 0, [[0.135, 0.5], [0.12, 0.6], [0.06, 0.68], [0.03, 0.69], [0.03, 0.74], [0, 0.74]], 10);
  s.bar([0, 0.42, 0.08], [0, 0.42, 0.2], 0.06, 0.06, 8, true).bar([0, 0.42, -0.08], [0, 0.42, -0.2], 0.06, 0.06, 8, true).bar([-0.08, 0.38, 0], [-0.22, 0.38, 0], 0.075, 0.075, 8, true);
  return s;
}
function bin(): Shape {
  const s = new Shape();
  s.as(S.Mesh, GREEN).lathe(0, 0, [[0.23, 0.04], [0.31, 0.88]], 14);
  s.as(S.Plain, [0.02, 0.02, 0.022]).lathe(0, 0, [[0.2, 0.05], [0.26, 0.7], [0.12, 0.76], [0, 0.72]], 10);
  s.as(S.Plain, GREEN).lathe(0, 0, [[0.31, 0.86], [0.335, 0.88], [0.335, 0.92], [0.3, 0.92]], 14).lathe(0, 0, [[0.24, 0], [0.24, 0.06]], 14);
  // Whatever would not fit.
  s.as(S.Plain, [0.6, 0.58, 0.52]).box(-0.1, 0.72, -0.06, 0.12, 0.92, 0.1, "");
  return s;
}
function mailbox(): Shape {
  const s = new Shape(), blue: RGB = [0.01, 0.045, 0.22];
  s.as(S.Plain, blue);
  for (const [x, z] of [[-0.2, -0.24], [0.2, -0.24], [-0.2, 0.24], [0.2, 0.24]]) s.box(x - 0.03, 0, z - 0.03, x + 0.03, 0.16, z + 0.03);
  s.box(-0.27, 0.15, -0.3, 0.27, 0.98, 0.3, "Y");
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI, b = ((i + 1) / n) * Math.PI, p = [Math.cos(a) * 0.27, 0.98 + Math.sin(a) * 0.27], q = [Math.cos(b) * 0.27, 0.98 + Math.sin(b) * 0.27];
    s.quad([p[0], p[1], 0.3], [p[0], p[1], -0.3], [q[0], q[1], -0.3], [q[0], q[1], 0.3]);
    for (const z of [-0.3, 0.3]) {
      const o = s.v([0, 0.98, z], [0, 0, Math.sign(z)]);
      s.v([p[0], p[1], z], [0, 0, Math.sign(z)]);
      s.v([q[0], q[1], z], [0, 0, Math.sign(z)]);
      if (z > 0) s.tri(o, o + 1, o + 2);
      else s.tri(o, o + 2, o + 1);
    }
  }
  s.as(S.Print, [4 / 255, 1, 0.06]).quad([-0.2, 0.62, 0.305], [0.2, 0.62, 0.305], [0.2, 0.78, 0.305], [-0.2, 0.78, 0.305]);
  return s;
}
function newsboxes(): Shape {
  const s = new Shape(), colours: RGB[] = [[0.45, 0.02, 0.02], [0.02, 0.1, 0.35], [0.6, 0.42, 0.02], [0.03, 0.25, 0.1]];
  colours.forEach((c, i) => {
    const x = -0.75 + i * 0.5;
    s.as(S.Plain, c).box(x - 0.2, 0.42, -0.2, x + 0.2, 1.12, 0.2, "").box(x - 0.05, 0, -0.05, x + 0.05, 0.42, 0.05).box(x - 0.18, 0, -0.18, x + 0.18, 0.04, 0.18);
    s.as(S.Wares, [0.5, 0.5, 0.5]).quad([x - 0.15, 0.62, 0.205], [x + 0.15, 0.62, 0.205], [x + 0.15, 0.98, 0.205], [x - 0.15, 0.98, 0.205], [i, 0, i + 1, 1]);
  });
  return s;
}
/** Steel and glass kiosk, its counter towards the buildings (+z). */
function newsstand(): Shape {
  const s = new Shape();
  s.as(S.Metal, [0.3, 0.31, 0.33]).box(-1.9, 0, -0.85, 1.9, 0.16, 0.8).box(-1.9, 0.16, -0.85, -1.78, 2.6, 0.8, "yY").box(1.78, 0.16, -0.85, 1.9, 2.6, 0.8, "yY").box(-2.0, 2.6, -0.95, 2.0, 2.82, 1.25, "");
  s.as(S.Poster, [0.2, 0, 0]).quad([1.7, 0.4, -0.86], [-1.7, 0.4, -0.86], [-1.7, 2.4, -0.86], [1.7, 2.4, -0.86], [0, 0, 1, 1]);
  s.as(S.Plain, [0.05, 0.05, 0.055]).quad([-1.78, 0.16, 0.3], [1.78, 0.16, 0.3], [1.78, 2.6, 0.3], [-1.78, 2.6, 0.3]);
  s.as(S.Metal, STEEL).box(-1.78, 0.16, 0.3, 1.78, 0.95, 0.72, "yz");
  s.as(S.Wares, [1, 0.9, 0.7]).quad([-1.7, 0.97, 0.7], [1.7, 0.97, 0.7], [1.7, 1.2, 0.36], [-1.7, 1.2, 0.36], [0, 0, 12, 1]).quad([-1.7, 1.25, 0.34], [-0.5, 1.25, 0.34], [-0.5, 2.3, 0.34], [-1.7, 2.3, 0.34], [0, 0, 5, 4]).quad([0.5, 1.25, 0.34], [1.7, 1.25, 0.34], [1.7, 2.3, 0.34], [0.5, 2.3, 0.34], [7, 0, 12, 4]);
  s.as(S.Lamp, [0.9, 0.85, 0.7]).quad([-1.6, 2.595, 0.4], [-1.6, 2.595, 0.55], [1.6, 2.595, 0.55], [1.6, 2.595, 0.4], [0.5, 0, 0.5, 0]);
  s.as(S.Print, [0, 1, 0.02]).quad([-0.6, 2.62, 1.26], [0.6, 2.62, 1.26], [0.6, 2.8, 1.26], [-0.6, 2.8, 1.26]);
  return s;
}
/** Hot-dog cart under a striped umbrella; the seller's side is −z, customers at +z. */
function cart(): Shape {
  const s = new Shape();
  s.as(S.Metal, STEEL).box(-0.95, 0.32, -0.42, 0.95, 1.0, 0.42, "").box(-0.95, 1.0, -0.42, 0.95, 1.04, 0.62, "").box(-0.6, 1.04, -0.3, 0.2, 1.22, 0.3).box(0.35, 1.04, -0.25, 0.85, 1.14, 0.25);
  s.as(S.Plain, BLACK).bar([-0.6, 0.3, -0.46], [-0.6, 0.3, 0.46], 0.28, 0.28, 12, true).bar([-0.6, 0.3, 0.4], [-0.6, 0.3, -0.46], 0.28, 0.28, 12, true).bar([0.7, 0, 0], [0.7, 0.32, 0], 0.03, 0.03, 4);
  s.as(S.Print, [2 / 255, 1, 0.35]).quad([-0.9, 0.62, 0.43], [0.9, 0.62, 0.43], [0.9, 0.94, 0.43], [-0.9, 0.94, 0.43]);
  s.as(S.Wares, [1, 0.8, 0.5]).quad([-0.9, 0.36, 0.43], [0.9, 0.36, 0.43], [0.9, 0.6, 0.43], [-0.9, 0.6, 0.43], [0, 0, 7, 1]);
  s.as(S.Metal, STEEL).bar([0, 1.0, 0], [0, 2.75, 0], 0.02, 0.02, 5);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, r = 1.25, y = 2.25;
    s.as(i % 2 ? S.Tint : S.Plain, i % 2 ? [1, 1, 1] : [0.72, 0.68, 0.6]);
    const t = s.v([0, 2.78, 0], [0, 1, 0]), p: V3 = [Math.cos(a) * r, y, -Math.sin(a) * r], q: V3 = [Math.cos(b) * r, y, -Math.sin(b) * r], nn = (c: number): V3 => [Math.cos(c) * 0.39, 0.92, -Math.sin(c) * 0.39];
    s.v(p, nn(a));
    s.v(q, nn(b));
    s.tri(t, t + 1, t + 2);
    s.quad([p[0], y - 0.18, p[2]], [q[0], y - 0.18, q[2]], q, p);
  }
  return s;
}
/** Stairs going down along +x between green railings, globes at the way in. */
function subway(fine: boolean): Shape {
  const s = new Shape(), L = 3.0, w = 0.78;
  s.as(S.Stairs, [0.4, 0.4, 0.38]).quad([-L, 0.02, w], [L, 0.02, w], [L, 0.02, -w], [-L, 0.02, -w], [-L, w, L, -w]);
  s.as(S.Stone, [0.32, 0.32, 0.31]).box(-L, 0, -w - 0.16, L + 0.16, 0.16, -w).box(-L, 0, w, L + 0.16, 0.16, w + 0.16).box(L, 0, -w, L + 0.16, 0.16, w);
  s.as(S.Plain, GREEN);
  const rail = (a: V3, b: V3) => {
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.round(l / (fine ? 0.14 : 0.6)), at = (t: number, y: number): V3 => [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t];
    s.bar(at(0, 1.1), at(1, 1.1), 0.03, 0.03, 4).bar(at(0, 0.28), at(1, 0.28), 0.02, 0.02, 4);
    for (let i = 0; i <= n; i++) s.bar(at(i / n, 0.16), at(i / n, 1.1), 0.012, 0.012, 3);
  };
  rail([-L, 0, -w - 0.08], [L + 0.08, 0, -w - 0.08]);
  rail([-L, 0, w + 0.08], [L + 0.08, 0, w + 0.08]);
  rail([L + 0.08, 0, -w - 0.08], [L + 0.08, 0, w + 0.08]);
  for (const z of [-w - 0.08, w + 0.08]) {
    s.as(S.Plain, GREEN).lathe(-L, z, [[0.11, 0], [0.11, 0.2], [0.05, 0.3], [0.045, 2.25], [0.1, 2.3], [0.1, 2.36]], 8);
    // Green over milk glass: the way in is always open.
    s.as(S.Lamp, [0.12, 0.62, 0.22]).lathe(-L, z, [[0.17, 2.56], [0.13, 2.68], [0, 2.73]], 10);
    s.as(S.Lamp, [0.85, 0.82, 0.7]).lathe(-L, z, [[0.07, 2.36], [0.15, 2.45], [0.17, 2.56]], 10);
  }
  s.as(S.Plain, BLACK).box(L + 0.05, 1.1, -w - 0.1, L + 0.11, 1.55, w + 0.1, "");
  s.as(S.Print, [1 / 255, 1, 0.01]).quad([L + 0.115, 1.16, w], [L + 0.115, 1.16, -w], [L + 0.115, 1.5, -w], [L + 0.115, 1.5, w]).quad([L + 0.045, 1.16, -w], [L + 0.045, 1.16, w], [L + 0.045, 1.5, w], [L + 0.045, 1.5, -w]);
  return s;
}
/** Glass on three sides, open to the road (−z). */
function shelter(): Shape {
  const s = new Shape(), L = 2.2;
  s.as(S.Metal, [0.22, 0.23, 0.24]);
  for (const x of [-L, 0, L]) s.box(x - 0.05, 0, 0.55, x + 0.05, 2.45, 0.65, "yY");
  s.box(-L, 2.38, 0.55, L, 2.45, 0.65, "").box(-L - 0.1, 2.5, -0.75, L + 0.1, 2.62, 0.75, "").box(-L, 0.1, 0.57, L, 0.16, 0.63, "");
  s.as(S.Glass).quad([-L, 0.16, 0.6], [L, 0.16, 0.6], [L, 2.38, 0.6], [-L, 2.38, 0.6]);
  s.as(S.Metal, [0.22, 0.23, 0.24]).box(L - 0.02, 0.1, -0.62, L + 0.14, 2.4, 0.6, "");
  s.as(S.Poster, [0.6, 0, 0]).quad([L + 0.145, 0.35, 0.5], [L + 0.145, 0.35, -0.52], [L + 0.145, 2.2, -0.52], [L + 0.145, 2.2, 0.5], [0, 0, 1, 1]).quad([L - 0.025, 0.35, -0.52], [L - 0.025, 0.35, 0.5], [L - 0.025, 2.2, 0.5], [L - 0.025, 2.2, -0.52], [2, 0, 3, 1]);
  s.as(S.Slats, [0.3, 0.2, 0.12]).box(-L + 0.3, 0.44, 0.1, 0.6, 0.5, 0.5, "");
  s.as(S.Metal, GALV).box(-L + 0.5, 0, 0.25, -L + 0.56, 0.44, 0.35).box(0.35, 0, 0.25, 0.41, 0.44, 0.35);
  s.as(S.Print, [5 / 255, 1, 0.05]).quad([L * 0.4, 2.51, -0.755], [-L * 0.4, 2.51, -0.755], [-L * 0.4, 2.61, -0.755], [L * 0.4, 2.61, -0.755]);
  return s;
}
/** Orange and white, 3 m: it carries steam from a broken main over people's heads. */
function stack(): Shape {
  const s = new Shape();
  for (let i = 0; i < 6; i++) s.as(S.Plain, i % 2 ? [0.68, 0.66, 0.62] : [0.72, 0.16, 0.015]).lathe(0, 0, [[0.3, i * 0.5], [0.3, i * 0.5 + 0.5]], 14);
  s.as(S.Plain, BLACK).lathe(0, 0, [[0.3, 3.0], [0.27, 3.0], [0.25, 2.8], [0, 2.8]], 14).lathe(0, 0, [[0.55, 0], [0.52, 0.12], [0.3, 0.16]], 12);
  return s;
}
function bench(): Shape {
  const s = new Shape();
  s.as(S.Slats, [0.26, 0.15, 0.075]).box(-0.95, 0.42, -0.24, 0.95, 0.47, 0.22, "");
  s.quad([-0.95, 0.5, 0.26], [-0.95, 0.88, 0.38], [0.95, 0.88, 0.38], [0.95, 0.5, 0.26], [0, 0, 0, 0.45]).quad([0.95, 0.5, 0.29], [0.95, 0.88, 0.41], [-0.95, 0.88, 0.41], [-0.95, 0.5, 0.29], [0, 0, 0, 0.45]);
  s.as(S.Stone, [0.36, 0.35, 0.33]);
  for (const x of [-0.8, 0, 0.8]) s.box(x - 0.06, 0, -0.2, x + 0.06, 0.42, 0.3);
  return s;
}
/** The slim lit slab that took the phone boxes' place. */
function kiosk(): Shape {
  const s = new Shape();
  s.as(S.Metal, [0.12, 0.125, 0.13]).box(-0.45, 0, -0.14, 0.45, 2.9, 0.14, "");
  s.as(S.Poster, [0.35, 0, 0]).quad([-0.38, 1.0, 0.145], [0.38, 1.0, 0.145], [0.38, 2.6, 0.145], [-0.38, 2.6, 0.145], [0, 0, 1, 1]).quad([0.38, 1.0, -0.145], [-0.38, 1.0, -0.145], [-0.38, 2.6, -0.145], [0.38, 2.6, -0.145], [2, 0, 3, 1]);
  return s;
}
/** One 3 m length of a pavement shed: posts, deck, painted boards. z: 0 at the building, −1 at the kerb (stretched to fit). */
function shed(): Shape {
  const s = new Shape();
  s.as(S.Metal, [0.3, 0.3, 0.3]);
  for (const z of [-0.93, -0.08]) s.bar([-1.5, 0, z], [-1.5, 2.95, z], 0.045, 0.045, 5);
  s.bar([-1.5, 2.2, -0.93], [0, 2.9, -0.93], 0.03, 0.03, 4).bar([0, 2.9, -0.93], [1.5, 2.2, -0.93], 0.03, 0.03, 4);
  s.as(S.Slats, [0.2, 0.15, 0.1]).box(-1.5, 2.95, -1, 1.5, 3.12, 0, "xX");
  s.as(S.Plain, [0.012, 0.07, 0.05]).box(-1.5, 3.12, -1, 1.5, 4.15, -0.97, "xXy");
  s.as(S.Lamp, [0.9, 0.85, 0.7]).box(-0.2, 2.85, -0.55, 0.2, 2.93, -0.5, "");
  return s;
}
/** From a facade (at z = 0, facing −z), 6 m up. */
function flag(): Shape {
  const s = new Shape();
  s.as(S.Metal, STEEL).bar([0, 6, 0], [0, 7.6, -2.3], 0.035, 0.025, 5, true);
  s.as(S.Flag, [1, 1, 1]);
  const n = 8, o = s.size;
  for (let i = 0; i <= n; i++) {
    // Hanging from the pole by its short edge.
    const t = i / n;
    for (const w of [0, 1]) s.v([0, 7.55 - w * 0.86 - t * 1.75, -2.23 + w * 1.24], [1, 0, 0], t, w);
  }
  for (let i = 0; i < n; i++) s.idx.push(o + i * 2, o + i * 2 + 1, o + i * 2 + 2, o + i * 2 + 2, o + i * 2 + 1, o + i * 2 + 3);
  return s;
}
/** Red steel table and chairs, as on Broadway's plazas. */
function tables(): Shape {
  const s = new Shape(), red: RGB = [0.42, 0.02, 0.015];
  s.as(S.Plain, red).lathe(0, 0, [[0.36, 0.7], [0.37, 0.72], [0.36, 0.74], [0, 0.74]], 12).bar([0, 0, 0], [0, 0.72, 0], 0.03, 0.03, 5).lathe(0, 0, [[0.22, 0], [0.2, 0.03], [0, 0.04]], 8);
  for (const a of [0.4, 2.5, 4.5]) {
    const c = new Shape();
    c.as(S.Plain, red).box(-0.2, 0.44, -0.2, 0.2, 0.47, 0.2, "").box(-0.2, 0.62, 0.17, 0.2, 0.86, 0.2, "");
    for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18]]) c.bar([x, 0, z], [x, 0.45, z], 0.012, 0.012, 3);
    for (const x of [-0.18, 0.18]) c.bar([x, 0, 0.2], [x, 0.86, 0.19], 0.012, 0.012, 3);
    s.add(c, Math.sin(a) * 0.72, 0, Math.cos(a) * 0.72, a);
  }
  return s;
}
function planter(): Shape {
  const s = new Shape();
  s.as(S.Stone, [0.42, 0.4, 0.37]).lathe(0, 0, [[0.52, 0], [0.62, 0.6], [0.62, 0.66], [0.52, 0.66], [0.5, 0.58], [0, 0.58]], 12);
  s.as(S.Wares, [0, 0, 0]);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = 0.13 * Math.sqrt(i);
    s.lathe(Math.cos(a) * r, Math.sin(a) * r, [[0.13, 0.6], [0.18, 0.76], [0.1, 0.94], [0, 0.98]], 5);
  }
  return s;
}
/** A hoop with somebody's bicycle on it. */
function rack(): Shape {
  const s = new Shape(), r = 0.33;
  s.as(S.Metal, GALV).bar([-0.35, 0, 0], [-0.35, 0.8, 0], 0.025, 0.025, 5).bar([0.35, 0, 0], [0.35, 0.8, 0], 0.025, 0.025, 5).bar([-0.35, 0.8, 0], [0.35, 0.8, 0], 0.025, 0.025, 5);
  s.as(S.Plain, [0.015, 0.015, 0.017]);
  for (const x of [-0.52, 0.52]) for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.2832, b = ((i + 1) / 12) * 6.2832;
    s.bar([x + Math.cos(a) * r, r + Math.sin(a) * r, 0.12], [x + Math.cos(b) * r, r + Math.sin(b) * r, 0.12], 0.018, 0.018, 3);
  }
  s.as(S.Tint, [1, 1, 1]);
  const p: V3 = [-0.02, 0.3, 0.12], t: V3 = [-0.17, 0.85, 0.12], h: V3 = [0.36, 0.82, 0.12];
  for (const [a, b] of [[p, t], [p, h], [t, h], [[-0.52, r, 0.12], p], [[-0.52, r, 0.12], t], [h, [0.52, r, 0.12]]] as [V3, V3][]) s.bar(a, b, 0.016, 0.016, 4);
  s.as(S.Plain, BLACK).box(-0.3, 0.88, 0.05, -0.06, 0.94, 0.19, "").bar([0.38, 0.95, -0.12], [0.38, 0.95, 0.36], 0.013, 0.013, 4);
  return s;
}

/** In the order of `F`. `parked` draws the cars at the kerb. */
export function kinds(parked: Kind["draw"]): Kind[] {
  // Drawn together: poles close by, and small plain things. In a shared mesh each works through the vertices of all, so whatever
  // has more than 130 triangles, or is seen by the hundred, has its own.
  const fragile = new Set(["post", "sign", "hydrant", "bin", "mailbox", "newsboxes", "newsstand", "cart", "shelter", "bench", "kiosk", "tables", "planter", "rack", "yield"]);
  const one = (name: string, shape: Shape, to: number, most: number, solid?: Kind["solid"]): Kind => ({ name, fragile: fragile.has(name), levels: [{ shape, to, most, group: shape.idx.length > 390 ? name : "plain" }], solid });
  const two = (name: string, make: (fine: boolean) => Shape, a: number, na: number, b: number, nb: number, solid?: Kind["solid"]): Kind => {
    const pole = name !== "subway";
    return { name, levels: [{ shape: make(true), to: a, most: na, group: pole ? "poles-near" : name }, { shape: make(false), to: b, most: nb, group: `${name}-far` }], solid };
  };
  return [
    two("signal", signal, 70, 40, 380, 260, [0.15, 0.15, 6]), one("post", post(), 130, 60, [0.1, 0.1, 3.9]), one("sign", sign(), 130, 60, [0.05, 0.05, 3.4]),
    two("cobra", cobra, 60, 40, 460, 420, [0.13, 0.13, 8.6]), two("crook", crook, 60, 40, 380, 260, [0.2, 0.2, 5.6]),
    one("hydrant", hydrant(), 90, 50, [0.16, 0.16, 0.74]), one("bin", bin(), 110, 80, [0.3, 0.3, 0.9]), one("mailbox", mailbox(), 130, 30, [0.27, 0.3, 1.25]), one("newsboxes", newsboxes(), 130, 30, [0.95, 0.2, 1.1]),
    one("newsstand", newsstand(), 260, 16, [1.95, 0.9, 2.8]), one("cart", cart(), 220, 30, [0.95, 0.45, 1.2]), two("subway", subway, 60, 8, 220, 20, [3.1, 0.95, 1.1]),
    one("shelter", shelter(), 240, 24, [2.3, 0.65, 2.6]), one("stack", stack(), 420, 16, [0.4, 0.4, 3]), one("bench", bench(), 140, 160, [0.95, 0.3, 0.88]), one("kiosk", kiosk(), 260, 40, [0.45, 0.14, 2.9]),
    one("shed", shed(), 380, 120), one("flag", flag(), 320, 60), one("tables", tables(), 120, 120, [0.4, 0.4, 0.74]), one("planter", planter(), 160, 80, [0.6, 0.6, 0.66]), one("rack", rack(), 90, 50, [0.8, 0.2, 0.9]),
    { name: "parked", parked: true, levels: [], solid: [2.4, 0.93, 1.5], draw: parked, range: 760 },
    one("yield", giveWay(), 160, 40, [0.05, 0.05, 2.8]),
  ];
}

/** How the walking man, the hand and the words get onto the sheet; the names go first, 10 to a row. */
export function furnitureMaterial(print: Print, names: readonly string[], ads: Texture, low: boolean): ShaderMaterial & { sheet: DataTexture | null } {
  for (const n of names) print.text(n, 196, 32, "700 27px Arial, Helvetica, sans-serif");
  const man = print.cell("man", 96, 104, (g) => {
    // A lit figure mid-stride.
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.arc(52, 14, 9, 0, 7);
    g.fill();
    g.lineWidth = 15;
    g.beginPath();
    g.moveTo(50, 34), g.lineTo(47, 58);
    g.stroke();
    g.lineWidth = 9;
    for (const l of [[[47, 60], [60, 76], [62, 96]], [[45, 60], [38, 78], [24, 94]], [[52, 32], [66, 44], [76, 54]], [[47, 32], [34, 42], [30, 58]]]) {
      g.beginPath();
      l.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
  });
  const hand = print.cell("hand", 96, 104, (g) => {
    g.lineCap = "round";
    g.lineWidth = 11;
    for (const [x0, y0, x1, y1] of [[34, 56, 28, 24], [46, 52, 44, 12], [58, 52, 60, 14], [69, 56, 75, 26], [32, 74, 14, 56]]) {
      g.beginPath();
      g.moveTo(x0, y0), g.lineTo(x1, y1);
      g.stroke();
    }
    g.beginPath();
    g.roundRect(28, 48, 47, 48, 14);
    g.fill();
  });
  const words = WORDS.map((w) => print.text(w, 320, 64, "800 56px Arial, Helvetica, sans-serif"));
  const m = new ShaderMaterial({
    uniforms: { ...earthUniforms, uPrint: { value: null }, uSheet: { value: ads }, uWord: { value: [man, hand, ...words].map((c) => new Vector4(...c)) } },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, side: DoubleSide, defines: low ? { LOW: "" } : {},
  });
  return Object.defineProperty(m, "sheet", { set: (t: DataTexture) => (m.uniforms.uPrint.value = t) }) as ShaderMaterial & { sheet: DataTexture | null };
}

const VERTEX = /* glsl */ `
${CITY_VERTEX}
${AIR_VERTEX}
${PAINT_GLSL}
attribute vec4 aPos;
attribute vec4 aSet;
attribute float aOf;
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
varying vec2 vUv;
flat varying vec4 vHow; // surface, and the item's numbers 0–2
flat varying vec3 vPaint;
flat varying vec2 vTurn; // cos, sin of its angle
void main() {
  // The last number: which shape, times 16, and a stretch.
  float mine = floor(aSet.w / 16.0), last = aSet.w - mine * 16.0;
  if (aOf != mine) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 p = position, n = normal.xyz;
  float kind = aPaint.a;
  // Sheds come in the pavement's width: number 3 is a stretch in z.
  if (last > 0.5) p.z *= last;
  if (kind == 9.0) {
    float t = aUv.x, a = eTime * 2.6 + aSet.x * 40.0;
    p.x += (sin(a - t * 4.0 + aUv.y) * 0.22 + sin(a * 0.37) * 0.3) * t;
    n = normalize(vec3(1.0, 0.0, -cos(a - t * 4.0 + aUv.y) * 0.5 * t));
  }
  float c = cos(aPos.w), s = sin(aPos.w);
  vWp = aPos.xyz + vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vN = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
  vP = p;
  vUv = aUv;
  vHow = vec4(kind, aSet.xyz);
  vPaint = kind == 3.0 || kind == 4.0 || kind == 5.0 || kind == 6.0 ? aPaint.rgb / 255.0 : paintOf();
  vTurn = vec2(c, s);
  air(vWp);
  gl_Position = cityClip(vWp);
}
`;

const FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
${AIR_FRAGMENT}
${SIGNAL_GLSL}
uniform sampler2D uPrint;
${CELLS}
uniform vec4 uWord[${2 + WORDS.length}];
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
varying vec2 vUv;
flat varying vec4 vHow;
flat varying vec3 vPaint;
flat varying vec2 vTurn;
float stamp(vec4 c, vec2 q) {
  vec2 s = c.zw - c.xy, dx = dFdx(vUv) * s, dy = dFdy(vUv) * s;
  return q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 ? 0.0 : textureGrad(uPrint, c.xy + s * q, dx, dy).r;
}
vec3 tintOf(float s) { return max(vec3(0.02), 0.5 * pow(0.5 + 0.5 * cos(6.2832 * (s * 7.0 + vec3(0.0, 0.33, 0.67))), vec3(1.6))); }
void main() {
  vec3 n = normalize(vN), v = normalize(vWp - cameraPosition), a = vPaint, glow = vec3(0.0);
  if (dot(n, v) > 0.0) n = -n;
  float kind = vHow.x, seed = vHow.y, coat = 0.25, rough = 0.45, ao = mix(0.55, 0.85, smoothstep(0.0, 1.2, vP.y));
  if (kind == 1.0) a *= tintOf(seed);
  else if (kind == 2.0) glow = vPaint * (vUv.x == 0.5 ? 1.6 : 3.2);
  else if (kind == 3.0) {
    float lamp = signalAt(eTime + vHow.y, mod(vHow.z, 2.0)).x, me = vUv.x;
    vec3 c = me < 0.5 ? vec3(0.05, 1.0, 0.45) : me < 1.5 ? vec3(1.0, 0.5, 0.02) : vec3(1.0, 0.04, 0.02);
    a = c * 0.03;
    glow = abs(lamp - me) < 0.5 ? c * mix(5.5, 3.0, vUv.y) : vec3(0.0);
  } else if (kind == 4.0) {
    // Over this road, or over the other one; 2 and 4 on top of the phase: a crossing nobody may use, always the hand.
    bool first = vPaint.r < 0.5;
    float own = mod(vHow.z, 2.0), phase = first ? own : 1.0 - own, barred = first ? mod(floor(vHow.z * 0.5), 2.0) : floor(vHow.z * 0.25);
    float w = barred > 0.5 ? 0.0 : signalAt(eTime + vHow.y, phase).y;
    a = vec3(0.01);
    float on = w > 1.5 ? step(0.5, fract(eTime * 1.0)) : 1.0;
    glow = w > 0.5 && w < 1.5 ? vec3(2.6, 2.7, 2.8) * stamp(uWord[0], vUv) : vec3(3.4, 0.95, 0.04) * on * stamp(uWord[1], vUv);
  } else if (kind == 5.0) {
    float two = vHow.w, id = vPaint.r < 0.5 ? mod(two, 512.0) : floor(two / 512.0);
    if (id > 510.5) discard;
    vec2 o = vec2(4.0 + 204.0 * mod(id, 10.0), 4.0 + 40.0 * floor((id + 0.5) / 10.0));
    vec4 c = vec4(o.x, 2048.0 - o.y - 32.0, o.x + 196.0, 2048.0 - o.y) / 2048.0;
    vec2 e = min(vUv, 1.0 - vUv) * vec2(1.24, 0.24), w = fwidth(vUv) * vec2(1.24, 0.24);
    a = vec3(0.004, 0.11, 0.055);
    // White line round it.
    a = mix(a, vec3(0.6), clamp((0.018 - min(e.x, e.y)) / max(w.x, w.y) + 0.5, 0.0, 1.0));
    a = mix(a, vec3(0.75), stamp(c, (vUv - vec2(0.06, 0.12)) / vec2(0.88, 0.76)));
  } else if (kind == 6.0) {
    vec3 ground = vPaint.b > 0.3 && vPaint.b < 0.4 ? vec3(0.5, 0.03, 0.02) : vPaint.b > 0.05 && vPaint.b < 0.07 ? vec3(0.01, 0.045, 0.22) : vec3(0.012);
    a = mix(ground, vec3(0.75), stamp(uWord[2 + int(vPaint.r * 255.0 + 0.5)], vUv));
  } else if (kind == 7.0) {
    // Clean glass: mostly what is behind it. Screen-door it, so nothing needs sorting.
    if (mod(gl_FragCoord.x + 2.0 * gl_FragCoord.y, 5.0) >= 1.0) discard;
    a = vec3(0.02);
    coat = 1.0;
    rough = 0.08;
  } else if (kind == 8.0) {
    vec2 g = vUv * vec2(28.0, 13.0), w = fwidth(g);
    float bar = max(pulse(g.x, 0.0, 0.32, w.x), pulse(g.y, 0.0, 0.3, w.y));
    if (max(w.x, w.y) < 0.7 ? bar < 0.5 : h12(gl_FragCoord.xy) > 0.55) discard;
  } else if (kind == 9.0) {
    // Three flags: the city's (blue, white, orange), the harbour's, and stripes.
    float k = fract(seed * 5.7), y = vUv.y;
    if (k < 0.4) a = y < 0.333 ? vec3(0.01, 0.05, 0.3) : y < 0.667 ? vec3(0.62) : vec3(0.65, 0.18, 0.01);
    else if (k < 0.7) a = mix(vec3(0.45, 0.02, 0.03), vec3(0.6), step(0.5, fract(vUv.x * 3.5)));
    else a = mix(vec3(0.02, 0.14, 0.18), vec3(0.62), smoothstep(0.02, 0.0, abs(length((vUv - vec2(0.45, 0.5)) * vec2(1.4, 1.0)) - 0.24) - 0.05));
    coat = 0.0;
    ao = 1.0;
  } else if (kind == 10.0) {
    float q = abs(n.y) > 0.6 ? vP.z : vUv.y, w = max(fwidth(q), 1e-4);
    a *= (0.8 + 0.4 * h11(floor(q / 0.075) + floor(seed * 90.0))) * (1.0 - 0.8 * pulse(q / 0.075, 0.0, 0.14, w / 0.075));
    coat = 0.1;
  } else if (kind == 11.0) {
    vec2 g = vUv * (vPaint.g > 0.0 ? 2.0 : 1.0), id = floor(g), f = fract(g);
    vec3 r = h32(id + floor(seed * 60.0));
    if (vPaint.r + vPaint.g < 0.01) a = mix(vec3(0.03, 0.09, 0.02), tintOf(seed), step(0.55, h12(floor(vWp.xz * 14.0) + floor(vWp.y * 14.0)))); // flowers
    else {
      a = r * r * 0.7;
      a = mix(a, vec3(0.55), step(0.7, f.y) * step(0.1, f.x) * step(f.x, 0.9) * 0.7);
      a = mix(a, r.zxy * 0.5, smoothstep(0.3, 0.25, length((f - vec2(0.5, 0.35)) * vec2(1.0, 0.8))));
      a *= smoothstep(0.0, 0.06, f.x) * smoothstep(1.0, 0.94, f.x);
      glow = vPaint.r > 0.6 ? a * 0.5 : vec3(0.0);
    }
    coat = 0.1;
  } else if (kind == 12.0) {
    a *= 0.8 + 0.4 * vnoise(vWp.xz * 9.0 + vWp.y * 7.0);
    coat = 0.0;
  } else if (kind == 13.0) {
    // Follow the eye down the hole: 17 steps of 0.17 × 0.3, tiled walls.
    vec3 d = vec3(v.x * vTurn.x - v.z * vTurn.y, v.y, v.x * vTurn.y + v.z * vTurn.x);
    vec3 o = vec3(vUv.x, 0.0, vUv.y);
    float slope = 0.567, den = d.y + d.x * slope, ts = den < -1e-4 ? -((o.x + 3.0) * slope) / den : 1e3;
    float tz = (d.z > 0.0 ? 0.78 - o.z : -0.78 - o.z) / (abs(d.z) < 1e-4 ? 1e-4 : d.z), tx = d.x > 0.0 ? (3.0 - o.x) / max(d.x, 1e-4) : 1e3;
    float t = min(ts, min(tz, tx));
    vec3 h = o + d * t;
    float deep = exp(h.y * 0.55), wd = length(fwidth(vUv)) * 1.5;
    if (t == ts) {
      float q = (h.x + 3.0) / 0.3;
      a = mix(vec3(0.05), vec3(0.24), pulse(q, 0.0, 0.62, wd / 0.3)) * (1.0 - 0.7 * pulse(q, 0.9, 1.0, wd / 0.3));
      a = mix(a, vec3(0.5, 0.34, 0.02), pulse(q, 0.0, 0.12, wd / 0.3) * 0.7);
    } else a = vec3(0.42, 0.42, 0.38) * (1.0 - 0.35 * max(pulse(t == tz ? h.x / 0.15 : h.z / 0.15, 0.0, 0.1, wd / 0.15), pulse(h.y / 0.075, 0.0, 0.12, wd / 0.075)));
    glow = a * vec3(0.75, 0.72, 0.6) * (1.0 - deep) * 0.35;
    a *= deep * 0.8;
    coat = 0.0;
    ao = 0.6;
  } else if (kind == 14.0) {
    // Posters: what Times Square shows, tall ones in the shelters, wide ones on the news-stands.
    float id = floor(vUv.x * 0.5) + floor(seed * 40.0), type = vPaint.r < 0.3 ? 0.0 : 1.0;
    vec4 c = cellOf(type, mod(id, type < 0.5 ? WIDES : TALLS));
    vec2 q = vec2(fract(vUv.x * 0.5) * 2.0, vUv.y);
    a = textureGrad(uSheet, c.xy + clamp(q, 0.004, 0.996) * c.zw, dFdx(vUv) * c.zw, dFdy(vUv) * c.zw).rgb;
    glow = a * 1.1;
    a *= 0.15;
    coat = 0.8;
    rough = 0.1;
  } else if (kind == 15.0) (coat = 0.8), (rough = 0.38);
  float sun = sunAt(vWp), nv = max(-dot(n, v), 0.0);
  vec3 col = a * lit(n, vWp, ao, sun);
  if (coat > 0.01) {
    vec3 r = reflect(v, n), wall = eAmbient(vec3(r.x, 0.0, r.z)) * 0.09;
    float f = (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * coat + (kind == 15.0 ? 0.25 : 0.0);
    col += mix(wall, eAmbient(r) * 0.3, smoothstep(0.0, 0.5, r.y)) * f + sunSpec(n, v, rough, 0.05, sun) * coat;
  }
  gl_FragColor = vec4(hazed(max(col + glow, 0.0), vWp), 1.0);
}
`;
