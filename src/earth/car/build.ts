import { Bag, coarse, flipped, KIND, lathe, resettle, shifted, wall, type Look, type Part } from "./bag";
import { SEAT, SPEC } from "./spec";
import {
  ARCH, arches, body, bonnet, bumperFront, bumperRear, cabin, diffuser, door, flap, gate, handle, headlamp, mouth, plateWell, rearGlass, seat, shell, sideGlass, sill, tailLamp, vent, windscreen, LAMP_CENTRES,
} from "./shape";
import { box, clamp, compact, cut, drape, net, normals, refine, round, smax, smin, smooth, weld, type Field, type Skin } from "./solid";
import { shade } from "./occlusion";
import { views, type Views } from "./far";

/** Every mesh of the car. Wheels are about their own hubs with the outside at +x; the helm about its own hub, axle along +z. */
export type Group = "shell" | "door" | "glass" | "doorGlass" | "wheelF" | "wheelR" | "brakeF" | "brakeR" | "helm" | "outline";
export type Parts = Record<Exclude<Group, "outline">, Part>;
/** And the car again, as seen from outside and from the driver's seat (far.ts). */
export type CarMesh = Record<Group, Part> & Views;

// ---------------------------------------------------------------- what it is made of (linear colours)
const PAINT: Look = { c: [0.027, 0.08, 0.106], rough: 0.36, metal: 1, kind: KIND.Paint };
const BLACK: Look = { c: [0.012, 0.012, 0.013], rough: 0.5 };
const GLOSS: Look = { c: [0.008, 0.008, 0.009], rough: 0.08 };
const CARBON: Look = { c: [0.022, 0.022, 0.024], rough: 0.32, kind: KIND.Carbon };
const RUBBER: Look = { c: [0.014, 0.014, 0.015], rough: 0.88 };
const LINER: Look = { c: [0.01, 0.01, 0.01], rough: 0.95 };
const METAL: Look = { c: [0.62, 0.62, 0.63], rough: 0.24, metal: 1 };
const DARK_METAL: Look = { c: [0.07, 0.072, 0.078], rough: 0.34, metal: 1 };
/** Saddle leather and charcoal cloth: warm inside against the cool paint. */
const TAN: Look = { c: [0.27, 0.105, 0.042], rough: 0.52, kind: KIND.Leather };
const HIDE: Look = { c: [0.074, 0.068, 0.063], rough: 0.55, kind: KIND.Leather };
/** All of the steering wheel. */
const DARK_HIDE: Look = { ...HIDE, c: [0.036, 0.034, 0.033] };
/** Pale: a dark roof over your head swallows a third of the view from the seat. */
const LINING: Look = { c: [0.13, 0.124, 0.115], rough: 0.95, kind: KIND.Carpet };
const CARPET: Look = { c: [0.048, 0.046, 0.045], rough: 1, kind: KIND.Carpet };
const COPPER: Look = { c: [0.72, 0.33, 0.15], rough: 0.3, metal: 1 };

const inward = (p: readonly (readonly [number, number])[]) => [...p].reverse();
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/**
 * Panel gaps, as signed distances to two sets of panels that don't touch within a set. A union (`min`) keeps each
 * continuous, so the only places it crosses zero are real edges; panels that share an edge are in different sets.
 */
const gaps = (x: number, y: number, z: number): [number, number] => [Math.min(Math.max(door(x, y, z), y - 0.935), bonnet(x, y, z), gate(x, y, z)), Math.min(bumperFront(x, y, z), bumperRear(x, y, z), handle(x, y, z), flap(x, y, z))];
const nearAny = (list: readonly Field[], w: number, fine: number): Field => (x, y, z) => {
  for (const f of list) if (Math.abs(f(x, y, z)) < w) return fine;
  return 1;
};

export function buildCar(): CarMesh {
  const shellBag = new Bag(), doorBag = new Bag(), glass = new Bag(), doorGlass = new Bag();
  outside(shellBag, doorBag, glass, doorGlass);
  lamps(shellBag);
  inside(shellBag, doorBag);
  const helm = steeringWheel();
  const out: Parts = {
    shell: shellBag.part(), door: doorBag.part(), glass: glass.part(), doorGlass: doorGlass.part(), helm: helm.part(),
    wheelF: wheel(SPEC.radiusF, SPEC.rimF, SPEC.widthF).part(), wheelR: wheel(SPEC.radiusR, SPEC.rimR, SPEC.widthR).part(), brakeF: brake(0.2, 1).part(), brakeR: brake(0.185, 0.8).part(),
  };
  shade(out);
  const wheels = ([-1, 1] as const).flatMap((s) => [[out.wheelF, s * SPEC.trackF, SPEC.radiusF, SPEC.front], [out.wheelR, s * SPEC.trackR, SPEC.radiusR, SPEC.rear]] as const);
  return { ...out, ...views(out), outline: coarse([[out.shell, 0, 0, 0], [out.door, 0, 0, 0], ...wheels], 0.05) };
}

// ---------------------------------------------------------------- bodywork and glass
function outside(fixed: Bag, moving: Bag, glass: Bag, pane: Bag) {
  const core = (g: [number, number, number]): [number, number, number] => [0, 0.5, clamp(g[2], -1.6, 1.8)], Z0 = -2.3, Z1 = 2.4;
  // Down the flank, then 20 cm in under the sill: the lower edge is seen, the belly isn't.
  const under = (a: number, z: number): [number, number, number] => [0.97, a < 0.74 ? mix(0.95, 0.12, a / 0.74) : mix(0.12, -0.3, (a - 0.74) / 0.26), z];
  let skin = weld([
    drape(body, 26, 116, (a, c) => [mix(0, 0.97, a), 0.95, mix(Z0, Z1, c)], core),
    drape(body, 26, 116, (a, c) => under(a, mix(Z0, Z1, c)), core),
    drape(body, 26, 26, (a, c) => { const [x, y] = under(c, 0); return [x * (1 - a), y, Z0]; }, core),
    drape(body, 26, 26, (a, c) => { const [x, y] = under(c, 0); return [x * a, y, Z1]; }, core),
  ]);
  skin = round(body, skin, 0.985, 0.012);
  const holes = [arches, headlamp, mouth, tailLamp, diffuser, plateWell, vent, sill];
  skin = refine(body, skin, nearAny(holes, 0.02, 0.012), 2);
  skin = refine(body, skin, nearAny([door, bonnet, bumperFront, bumperRear, gate, handle, flap], 0.022, 0.024), 2);
  skin = refine(body, skin, nearAny([cabin], 0.05, 0.02), 2);
  // Under the cabin there is no deck: that's where people sit.
  let r = cut(null, skin, (x, y, z) => Math.max(cabin(x, y, z) + 0.006, 0.8 - y));
  skin = r.outside;
  resettle(shell, skin, (x, y, z) => y > 0.78 && cabin(x, y, z) < seat(z));

  // Wheel arches: a rolled lip, and a liner behind it.
  r = cut(body, skin, arches);
  skin = r.outside;
  const lip = wall(r.outside, r.rim, () => [-0.022, 0, 0], arches), liner = wall(r.outside, r.rim, () => [-0.36, 0, 0], arches);
  fixed.add(lip.s, lip.n, PAINT, true);
  fixed.add(liner.s, liner.n, LINER, true);
  for (const [z, y, R] of [[SPEC.front, SPEC.radiusF, ARCH.front], [SPEC.rear, SPEC.radiusR, ARCH.rear]]) {
    const back: Skin = { p: [0.585, y, z], i: [] }, bn = [1, 0, 0];
    for (let k = 0; k <= 28; k++) {
      back.p.push(0.585, Math.max(0.2, y + (R + 0.03) * Math.sin((k / 28) * 2 * Math.PI)), z + (R + 0.03) * Math.cos((k / 28) * 2 * Math.PI)), bn.push(1, 0, 0);
      if (k) back.i.push(0, k, k + 1);
    }
    fixed.add(back, bn, LINER, true);
  }

  const sink = (d: Field, by: (x: number, y: number, z: number) => readonly [number, number, number], floor: Look | null, side: Look, uv?: (x: number, y: number, z: number) => readonly [number, number]) => {
    const q = cut(shell, skin, d);
    skin = q.outside;
    const hole = compact(q.inside), w = wall(q.inside, q.rim, by, d);
    fixed.add(w.s, w.n, side, true);
    if (floor) fixed.add(shifted(hole, by), normals(shell, hole), floor, true, uv);
    return hole;
  };
  const cover = sink(headlamp, (x) => [x > 0 ? -0.05 : 0.05, -0.022, 0.1], GLOSS, GLOSS);
  glass.add(cover, normals(shell, cover), { c: [0.9, 0.93, 0.95], rough: 0.02, kind: KIND.Lens }, true);
  sink(mouth, () => [0, 0, 0.075], { ...BLACK, kind: KIND.Grille }, GLOSS, (x, y) => [x, y]);
  sink(tailLamp, () => [0, 0, -0.012], { c: [0.16, 0.004, 0.004], rough: 0.07, kind: KIND.Tail }, GLOSS, (x, y) => [x, y - 0.838 - 0.01 * x * x]);
  sink(diffuser, () => [0, 0.012, -0.05], CARBON, CARBON);
  sink(plateWell, () => [0, 0, -0.022], BLACK, BLACK);
  sink(vent, () => [-0.045, 0, 0.02], BLACK, GLOSS);
  const blade = cut(shell, skin, sill);
  skin = blade.outside;
  fixed.add(compact(blade.inside), normals(shell, compact(blade.inside)), CARBON, true);

  // The driver's door comes away; the other side only has the line.
  const half = compact(skin);
  fixed.add(half, normals(shell, half), PAINT, false, gaps);
  const left: Skin = { p: half.p.map((v, k) => (k % 3 ? v : -v)), i: half.i }, d = cut(shell, left, door), leaf = compact(d.inside), rest = compact(d.outside);
  fixed.add(rest, normals(shell, rest), PAINT, false, gaps);
  moving.add(leaf, normals(shell, leaf), PAINT, false, gaps);
  const thick = (): [number, number, number] => [0.085, 0, 0], jamb = wall(d.inside, d.rim, thick, door);
  fixed.add(jamb.s, jamb.n, { ...PAINT, rough: 0.5 });
  moving.add(jamb.s, flipped(jamb.n), { c: [0.024, 0.024, 0.026], rough: 0.6 });

  // ---- cabin
  const cc = (g: [number, number, number]): [number, number, number] => [0, 0.7, clamp(g[2], -0.85, 2.15)];
  let cab = weld([
    drape(cabin, 24, 84, (a, c) => [mix(0, 0.8, a), 1.35, mix(-0.95, 2.25, c)], cc),
    drape(cabin, 18, 84, (a, c) => [0.8, mix(1.35, 0.8, a), mix(-0.95, 2.25, c)], cc),
  ]);
  cab = round(cabin, cab, 0.985, 0.014, 2);
  const panes = [windscreen, rearGlass, sideGlass];
  cab = refine(cabin, cab, nearAny([...panes, body], 0.022, 0.014), 3);
  cab = refine(cabin, cab, nearAny([door], 0.022, 0.02), 2);
  cab = cut(null, cab, (x, y, z) => body(x, y, z) + 0.006).outside;
  resettle(shell, cab, (x, y, z) => body(x, y, z) < seat(z));
  for (const w of panes) {
    const q = cut(shell, cab, w), g = compact(q.inside), n = normals(shell, g);
    cab = q.outside;
    // Flush glass, 3 mm down in a black channel; `uv` counts from the edge for the printed border.
    const s = shifted(g, (x, y, z) => [0, 0, 0].map((_, k) => -0.003 * nudge(x, y, z, k)) as [number, number, number]), edge = (x: number, y: number, z: number): [number, number] => [within(w, x, y, z), z];
    const look: Look = { c: [0.55, 0.62, 0.6], rough: 0.02, kind: KIND.Glass }, chan = wall(q.inside, q.rim, (x, y, z) => [0, 1, 2].map((k) => -0.02 * nudge(x, y, z, k)) as [number, number, number], w);
    fixed.add(chan.s, chan.n, GLOSS, true);
    if (w !== sideGlass) glass.add(s, n, look, true, edge);
    else {
      const front = cut(null, s, (_x, _y, z) => z - 0.652), quarter = compact(front.outside), drop = compact(front.inside), wind = (q: Skin): Skin => ({ p: q.p.map((v, k) => (k % 3 ? v : -v)), i: q.i });
      const post = (x: number, y: number, z: number): [number, number] => [Math.min(within(w, x, y, z), Math.abs(z - 0.652)), z];
      glass.add(quarter, normals(shell, quarter), look, true, post);
      glass.add(drop, normals(shell, drop), look, false, post);
      const own = wind(drop);
      pane.add(own, normals(shell, own), look, false, post);
    }
  }
  const roof = compact(cab);
  // Headlining and pillar trims: the same skin from within, so every window has its frame on both sides.
  fixed.add(shifted(roof, (x, y, z) => [0, 1, 2].map((k) => -0.02 * nudge(x, y, z, k)) as [number, number, number]), flipped(normals(shell, roof)), LINING, true);
  // The strip of paint below the driver's window goes with his door.
  const strip: Field = (x, y, z) => Math.max(x + 0.4, door(x, y, z), y - (0.913 + 0.02 * smooth(-0.6, 0.8, z)) - 0.002);
  fixed.add(roof, normals(shell, roof), PAINT, false, gaps);
  const lroof: Skin = { p: roof.p.map((v, k) => (k % 3 ? v : -v)), i: roof.i }, sr = cut(shell, lroof, strip), own = compact(sr.inside), stay = compact(sr.outside);
  fixed.add(stay, normals(shell, stay), PAINT, false, gaps);
  moving.add(own, normals(shell, own), PAINT, false, gaps);

  // Undertray, fins of the diffuser, plate, wipers, mirrors.
  fixed.add({ p: [-0.8, 0.14, -2.0, 0.8, 0.14, -2.0, 0.8, 0.14, 1.95, -0.8, 0.14, 1.95], i: [0, 1, 2, 0, 2, 3] }, [0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0], LINER);
  for (const x of [0.14, 0.4]) solid(fixed, (a, b, c) => Math.max(box(a - x, b - 0.26, c - 2.05, 0.006, 0.11, 0.2, 0.004), body(a, b, c) + 0.022), [x - 0.02, 0.1, 1.84], [x + 0.02, 0.38, 2.27], 0.011, CARBON, true);
  fixed.add({ p: [-0.153, 0.531, 2.236, 0.153, 0.531, 2.236, 0.153, 0.679, 2.262, -0.153, 0.679, 2.262], i: [0, 1, 2, 0, 2, 3] }, [0, -0.1, 1, 0, -0.1, 1, 0, -0.1, 1, 0, -0.1, 1], { c: [0.7, 0.7, 0.68], rough: 0.4, kind: KIND.Plate }, false, (x, y) => [(x + 0.153) / 0.306, (y - 0.531) / 0.148]);
  mirrors(fixed, moving);
  for (const [x0, x1, z0, z1] of [[-0.62, -0.02, -0.8, -0.86], [0.02, 0.6, -0.86, -0.83]]) {
    const up = (x: number, z: number) => { let lo = 0.7, hi = 1.1; for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (shell(x, m, z) < 0) lo = m; else hi = m; } return lo; };
    const s: Skin = { p: [], i: [] }, n: number[] = [];
    for (let k = 0; k <= 12; k++) {
      const x = mix(x0, x1, k / 12), z = mix(z0, z1, k / 12) + 0.12 * x * x - 0.02, y = up(x, z) + 0.012;
      s.p.push(x, y, z - 0.008, x, y + 0.012, z, x, y, z + 0.008);
      n.push(0, 0.5, -0.85, 0, 1, 0, 0, 0.5, 0.85);
      if (k) for (const a of [0, 1]) { const q = 3 * k + a; s.i.push(q - 3, q - 2, q + 1, q - 3, q + 1, q); }
    }
    fixed.add(s, n, BLACK);
  }
}
const nudge = (x: number, y: number, z: number, k: number) => {
  const e = 1e-3, g = [shell(x + e, y, z) - shell(x - e, y, z), shell(x, y + e, z) - shell(x, y - e, z), shell(x, y, z + e) - shell(x, y, z - e)];
  return g[k] / (Math.hypot(g[0], g[1], g[2]) || 1);
};
/** How far inside an outline drawn on the skin, in metres along the skin: outlines are only true to scale at their edge. */
const within = (d: Field, x: number, y: number, z: number) => {
  const e = 1e-3, g = [d(x + e, y, z) - d(x - e, y, z), d(x, y + e, z) - d(x, y - e, z), d(x, y, z + e) - d(x, y, z - e)].map((v) => v / (2 * e)), n = [0, 1, 2].map((k) => nudge(x, y, z, k)), out = g[0] * n[0] + g[1] * n[1] + g[2] * n[2];
  return -d(x, y, z) / clamp(Math.hypot(...g.map((v, k) => v - out * n[k])), 0.35, 1.6);
};
/** A body given by a field, meshed on the spot. */
function solid(bag: Bag, f: Field, lo: [number, number, number], hi: [number, number, number], cell: number, look: Look, both = false, uv?: (x: number, y: number, z: number) => readonly [number, number]) {
  const s = net(f, lo, hi, cell);
  bag.add(s, normals(f, s), look, both, uv);
}

/** Door mirrors: a slim pod on a blade, the glass inset at the back. The driver's goes with his door. */
type Vec = [number, number, number];
const unit = (v: Vec): Vec => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
/** The way a mirror at `p` must face for the driver to look along `back` in it. */
const aimed = (p: Vec, back: Vec): Vec => {
  const e = SEAT.eye, d = unit([p[0] - e.x, p[1] - e.y, p[2] - e.z]), b = unit(back);
  return unit([b[0] - d[0], b[1] - d[1], b[2] - d[2]]);
};
/** Round a rectangle of half sizes w, h with corners of radius r, `steps` to a corner: place, then the way out. */
const rounded = (w: number, h: number, r: number, steps: number) => {
  const out: [number, number, number, number][] = [];
  for (let k = 0; k < 4; k++) for (let j = 0; j <= steps; j++) {
    const t = (k + j / steps) * (Math.PI / 2), c = Math.cos(t), q = Math.sin(t);
    out.push([(k === 0 || k === 3 ? 1 : -1) * (w - r) + r * c, (k < 2 ? 1 : -1) * (h - r) + r * q, c, q]);
  }
  return out;
};
/** The frame of a display of half sizes w, h: rings round it, from its lip on the glass over a 2 mm edge to its back. A field's net has no straight edge narrower than its cells. */
function bezel(w: number, h: number, on: (a: number, b: number, d: number) => Vec): { s: Skin; n: number[] } {
  const s: Skin = { p: [], i: [] }, n: number[] = [], O = on(0, 0, 0), turn = (a: number, b: number, d: number) => { const v = on(a, b, d); return [v[0] - O[0], v[1] - O[1], v[2] - O[2]]; };
  // Outwards from the picture's edge, up from it, and how much the face there looks outwards and up.
  const rings = [[-0.0025, 0.0002, -0.6, 0.8], [-0.0012, 0.0013, 0, 1], [0.0042, 0.0013, 0, 1], [0.006, 0.0006, 0.7, 0.71], [0.0067, -0.0012, 1, 0], [0.0067, -0.017, 1, 0]], N = 20;
  rings.forEach(([o, d, out, up], r) => {
    for (const [a, b, c, q] of rounded(w + o, h + o, 0.0075 + o, N / 4 - 1)) s.p.push(...on(a, b, d)), n.push(...turn(c * out, q * out, up));
    if (r) for (let k = 0; k < N; k++) { const a = (r - 1) * N + k, b = (r - 1) * N + ((k + 1) % N); s.i.push(a, b, b + N, a, b + N, a + N); }
  });
  return { s, n };
}
function mirrors(fixed: Bag, moving: Bag) {
  const at = [0.985, 0.985, -0.5] as const;
  const pod: Field = (x, y, z) => {
    const u = (x - at[0]) / 0.115, v = (y - at[1] - 0.012 * u) / (0.062 - 0.012 * u), w = (z - at[2]) / 0.085;
    const egg = (Math.pow(u * u * u * u + v * v * v * v, 0.5) + w * w * (w > 0 ? 0.35 : 1) - 1) * 0.045;
    return smax(egg, z - at[2] - 0.045, 0.01);
  };
  const arm: Field = (x, y, z) => { const t = clamp((x - 0.8) / 0.15, 0, 1); return box(x - 0.875, y - mix(0.885, 0.945, t), z + 0.5 - 0.02 * t, 0.1, 0.011, 0.024, 0.01); };
  const upper: Field = (_x, y) => at[1] - 0.026 - y;
  for (const [bag, m] of [[fixed, 1], [moving, -1]] as const) {
    const s = net(pod, [0.84, 0.9, -0.62], [1.13, 1.08, -0.44], 0.011), turn = (q: Skin): Skin => (m > 0 ? q : { p: q.p.map((v, k) => (k % 3 ? v : -v)), i: q.i }), mine: Field = (x, y, z) => pod(x * m, y, z);
    const two = cut(pod, s, upper);
    for (const [q, look] of [[two.inside, PAINT], [two.outside, GLOSS]] as const) {
      const c = turn(compact(q));
      bag.add(c, normals(mine, c), look);
    }
    const a = turn(net(arm, [0.76, 0.84, -0.56], [0.99, 1, -0.44], 0.009));
    bag.add(a, normals((x, y, z) => arm(x * m, y, z), a), GLOSS);
    const g: Skin = { p: [], i: [] }, n: number[] = [], N = aimed([m * at[0], at[1], at[2] + 0.0465], [m * 0.2, -0.03, 1]);
    for (let k = 0; k <= 24; k++) {
      const t = (k / 24) * 2 * Math.PI, c = Math.cos(t), q = Math.sin(t), e = 0.5, x = at[0] + 0.094 * Math.sign(c) * Math.abs(c) ** e, u = (x - at[0]) / 0.115;
      g.p.push(m * x, at[1] + 0.012 * u + (0.05 - 0.01 * u) * Math.sign(q) * Math.abs(q) ** e, at[2] + 0.0465);
      // Aimed at the driver, whichever door it is on, and slightly bowed: the road behind him, with a strip of the car's own flank.
      n.push(...unit([N[0] + m * 0.075 * c, N[1] + 0.05 * q, N[2]]));
      if (k > 1) g.i.push(0, k - 1, k);
    }
    bag.add(g, n, { c: [0.75, 0.78, 0.8], rough: 0.02, metal: 1, kind: KIND.Mirror });
  }
}

/** What's behind the lamp glass: three lenses in turned cups, and the blade of light that is the car's face by day. */
function lamps(bag: Bag) {
  for (const [x, y, z] of LAMP_CENTRES) {
    const cup = lathe([[0.024, 0.01], [0.0248, 0.006], [0.021, 0.003], [0.018, -0.01]], 28), lens = lathe(inward([[0, 0.005], [0.0072, 0.0036], [0.0128, 0.0004], [0.0168, -0.0056], [0.018, -0.01]]), 28);
    for (const [q, look] of [[cup, METAL], [lens, { c: [0.8, 0.85, 0.9], rough: 0.05, kind: KIND.Beam }]] as const) {
      // From the lathe's x axis to pointing ahead.
      const put = (v: readonly number[], o: readonly [number, number, number]) => v.map((_, k) => (k % 3 === 0 ? v[k + 2] : k % 3 === 1 ? v[k] : -v[k - 2]) + o[k % 3]);
      bag.add({ p: put(q.s.p, [x, y, z]), i: q.s.i }, put(q.n, [0, 0, 0]), look as Look, true, (a, b) => [a - x, b - y]);
    }
  }
  const s: Skin = { p: [], i: [] }, n: number[] = [];
  for (let k = 0; k <= 32; k++) {
    // Along the upper edge of the lamp, 1.5 cm inside the glass.
    const along = mix(-0.17, 0.238, k / 32), y = 0.607 + 0.16 * along + 0.0135, x0 = 0.665 + along * 0.72, z0 = -2.0 + along * 0.72;
    let lo = 0, hi = 0.25;
    for (let q = 0; q < 24; q++) { const m = (lo + hi) / 2; if (body(x0 + m * 0.6, y, z0 - m * 0.8) < -0.014) lo = m; else hi = m; }
    const x = x0 + lo * 0.6, z = z0 - lo * 0.8;
    s.p.push(x, y - 0.0045, z, x, y + 0.0045, z + 0.002);
    n.push(0.55, 0.1, -0.83, 0.55, 0.1, -0.83);
    if (k) s.i.push(2 * k - 2, 2 * k - 1, 2 * k + 1, 2 * k - 2, 2 * k + 1, 2 * k);
  }
  bag.add(s, n, { c: [0.9, 0.92, 0.95], rough: 0.3, kind: KIND.Blade }, true, (x, _y, z) => [((x - 0.665) * 0.72 + (z + 2) * 0.72 + 0.17) / 0.408, 0]);
}

// ---------------------------------------------------------------- inside
/** The room inside the body: everything in the cabin is cut to it, so nothing can poke through the paint, or into the rear wheel wells. */
const room: Field = (x, y, z) => smax(shell(x, y, z) + 0.034, Math.min(Math.abs(x) - 0.6, ARCH.rear + 0.03 - Math.hypot(z - SPEC.rear, y - SPEC.radiusR)), 0.04);

function inside(fixed: Bag, moving: Bag) {
  // Below the belt: carpet up to the ankles, then the door cards. (Above it the roof brings its own lining.)
  // (The net starts well across the middle: its first points lie inside its first cells, and the halves must meet at x = 0.)
  const tub: Field = (x, y, z) => smax(smax(room(x, y, z), 0.2 - y, 0.05), smax(-0.7 - z, z - 1.62, 0.04), 0.05), lined = net(tub, [-0.06, 0.1, -0.8], [0.97, 0.98, 1.72], 0.033);
  const s = refine(tub, cut(null, lined, (x) => -x - 1e-4).inside, nearAny([door], 0.03, 0.016), 2), n = (q: Skin) => flipped(normals(tub, q));
  const lower = cut(tub, s, (_x, y) => y - 0.9);
  const panel = cut(tub, lower.inside, (_x, y) => y - 0.34), carpet = compact(panel.inside);
  fixed.add(carpet, n(carpet), CARPET, true);
  // Door cards: leather with a tan inlay, the armrest a separate piece; the driver's moves with his door.
  const inlay: Field = (_x, y, z) => box(0, y - 0.665 - 0.03 * z, z - 0.05, 1, 0.075, 0.5, 0.05), two = cut(tub, panel.outside, inlay);
  for (const [q, look] of [[two.inside, TAN], [two.outside, HIDE]] as const) {
    const c = compact(q), left: Skin = { p: c.p.map((v, k) => (k % 3 ? v : -v)), i: c.i }, d = cut(tub, left, (x, y, z) => door(x, y, z) + 0.004), own = compact(d.inside), stay = compact(d.outside);
    const seam = (x: number, y: number, z: number): [number, number] => [inlay(x, y, z), door(x, y, z) + 0.004];
    fixed.add(c, n(c), look, false, seam);
    fixed.add(stay, n(stay), look, false, seam);
    moving.add(own, n(own), look, false, seam);
  }
  const rest: Field = (x, y, z) => smax(smin(box(x - 0.8, y - 0.6 - 0.02 * z, z - 0.18, 0.075, 0.026, 0.3, 0.022), box(x - 0.79, y - 0.655, z + 0.02, 0.05, 0.014, 0.09, 0.012), 0.03), room(x, y, z), 0.01);
  const arm = net(rest, [0.7, 0.55, -0.16], [0.9, 0.7, 0.52], 0.014), mirrored: Skin = { p: arm.p.map((v, k) => (k % 3 ? v : -v)), i: arm.i };
  fixed.add(arm, normals(rest, arm), HIDE);
  moving.add(mirrored, normals((x, y, z) => rest(-x, y, z), mirrored), HIDE);

  // Dashboard: a wide low wing, a hood over the driver's display, a spine between the seats.
  const wing: Field = (x, y, z) => {
    const lid = y - (0.845 - 0.5 * (z + 0.5) ** 2 * (z > -0.5 ? 1.6 : 0.3) - 0.02 * Math.abs(x)), face = z + 0.355 - 0.45 * (y - 0.78) - 0.06 * Math.exp(-(((x + 0.37) / 0.3) ** 2)), under = 0.6 - 0.25 * (z + 0.36) - y;
    // Its ends run 2 cm into the door cards (that leaves 14 mm to the paint): where they meet is then one clean line, not two skins in the same place.
    return smax(smax(smax(lid, face, 0.06), under, 0.05), room(x, y, z) - 0.02 * smooth(0.5, 0.7, Math.abs(x)), 0.01);
  };
  const hood: Field = (x, y, z) => {
    const u = (x + 0.37) / 0.185, top = y - (0.942 - 0.028 * u * u - 0.12 * (z + 0.33)), low = 0.845 - y;
    return smax(smax(smax(top, Math.abs(x + 0.37) - 0.2, 0.04), smax(low - 0.05, Math.abs(z + 0.4) - 0.13, 0.02), 0.02), -box(x + 0.37, y - 0.845, z + 0.26, 0.168, 0.062, 0.12, 0.02), 0.012);
  };
  const line = (z0: number) => (_x: number, y: number, z: number): [number, number] => [y - 0.79 - 0.2 * (z + 0.36), z - z0];
  solid(fixed, wing, [-0.9, 0.5, -0.74], [0.9, 0.9, -0.26], 0.02, HIDE, false, line(-0.42));
  solid(fixed, hood, [-0.6, 0.78, -0.56], [-0.14, 0.985, -0.25], 0.008, HIDE);
  const spine: Field = (x, y, z) => {
    const rise = 0.47 + 0.24 * smooth(0.0, -0.42, z) + 0.05 * smooth(0.28, 0.4, z) * smooth(0.86, 0.76, z);
    return smax(smax(Math.abs(x) - 0.125 + 0.03 * smooth(0.3, 0.6, y), y - rise, 0.035), smax(z - 0.84, -0.6 - z, 0.03), 0.03);
  };
  const top: Field = (x, y, z) => Math.max(Math.abs(x) - 0.078, 0.42 - y, z - 0.3, -0.44 - z), spineSkin = net(spine, [-0.15, 0.18, -0.62], [0.15, 0.76, 0.86], 0.018), split = cut(spine, refine(spine, spineSkin, nearAny([top], 0.02, 0.012), 1), top);
  for (const [q, look] of [[split.inside, GLOSS], [split.outside, HIDE]] as const) { const c = compact(q); fixed.add(c, normals(spine, c), look, false, (x, _y, z) => [Math.abs(x) - 0.104, z - 0.3]); }
  // Gear roller, drive-mode ring, cup rings, and a bright line along the dash.
  solid(fixed, (x, y, z) => { const r = Math.hypot(y - 0.487, z - 0.02) - 0.03; return Math.max(r, Math.abs(x) - 0.022) + 0.0012 * Math.cos(Math.atan2(y - 0.487, z - 0.02) * 26); }, [-0.03, 0.45, -0.02], [0.03, 0.53, 0.06], 0.004, COPPER);
  for (const z of [0.14, 0.235]) solid(fixed, (x, y, z1) => Math.hypot(Math.hypot(x, z1 - z) - 0.037, y - 0.477) - 0.0035, [-0.046, 0.466, z - 0.046], [0.046, 0.488, z + 0.046], 0.0045, METAL);
  // Air vents: a frame like the displays', dark inside, with three blades.
  for (const x of [-0.7, 0, 0.7]) {
    // On the dash's face, turned with it: it swells out round the instruments.
    const u = (x + 0.37) / 0.3, swell = 0.06 * Math.exp(-u * u), A = unit([1, 0, (-2 * u * swell) / 0.3]), up = unit([0, 1, 0.45]), N = unit([A[1] * up[2] - A[2] * up[1], A[2] * up[0] - A[0] * up[2], A[0] * up[1] - A[1] * up[0]]), B: Vec = [N[1] * A[2] - N[2] * A[1], N[2] * A[0] - N[0] * A[2], N[0] * A[1] - N[1] * A[0]];
    const on = (a: number, b: number, d: number): Vec => [0, 1, 2].map((k) => [x, 0.748, swell - 0.3664][k] + A[k] * a + B[k] * b + N[k] * d) as Vec, rim = bezel(0.07, 0.0145, on), back: Skin = { p: on(0, 0, 0), i: [] }, out = N;
    fixed.add(rim.s, rim.n, GLOSS);
    rounded(0.07, 0.0145, 0.0075, 4).forEach(([a, b], k, all) => (back.p.push(...on(a, b, 0)), back.i.push(0, k + 1, ((k + 1) % all.length) + 1)));
    fixed.add(back, back.p.map((_, k) => out[k % 3]), LINER);
    for (const b of [-0.0075, 0, 0.0075]) fixed.add({ p: [...on(-0.067, b - 0.0012, 0.0008), ...on(0.067, b - 0.0012, 0.0008), ...on(0.067, b + 0.0012, 0.0008), ...on(-0.067, b + 0.0012, 0.0008)], i: [0, 1, 2, 0, 2, 3] }, [0, 1, 2, 3].flatMap(() => out), HIDE);
  }

  // Displays: the driver's behind the wheel, the map in the middle, tipped back a little.
  const screen = (x: number, y: number, z: number, w: number, h: number, tip: number, turn: number, u0: number, u1: number) => {
    const p: number[] = [], nn: number[] = [], c = Math.cos(turn), q = Math.sin(turn), cy = Math.cos(tip), sy = Math.sin(tip);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) p.push(x + (a * w * c) / 2, y + (b * h * cy) / 2, z - (a * w * q) / 2 - (b * h * sy) / 2), nn.push(q * cy, sy, c * cy);
    const at = [[u0, 0], [u1, 0], [u1, 1], [u0, 1]];
    let k = 0;
    fixed.add({ p, i: [0, 1, 2, 0, 2, 3] }, nn, { c: [0.01, 0.01, 0.012], rough: 0.12, kind: KIND.Screen }, false, () => at[k++] as [number, number]);
    const b = bezel(w / 2, h / 2, (a, b, d) => [x + a * c + d * q * cy, y + b * cy + d * sy, z - a * q - b * sy + d * c * cy]);
    fixed.add(b.s, b.n, GLOSS);
  };
  screen(-0.37, 0.845, -0.325, 0.3, 0.1125, 0.2, 0, 0, 0.625);
  screen(0.0, 0.735, -0.285, 0.21, 0.21, 0.3, -0.12, 0.625, 1);

  for (const x of [-0.37, 0.37]) seatAt(fixed, x);
  // Shelf behind the seats, with two straps over a leather roll-bag: he does travel.
  solid(fixed, (x, y, z) => smax(smax(y - (0.62 + 0.12 * smooth(0.95, 1.5, z)), 0.9 - z, 0.04), room(x, y, z), 0.01), [-0.94, 0.18, 0.86], [0.94, 0.8, 1.66], 0.035, CARPET);
  const bag: Field = (x, y, z) => smax(Math.hypot(y - 0.755, z - 1.13) - 0.125, Math.abs(x - 0.1) - 0.29, 0.06), strap: Field = (x, y, z) => box(Math.abs(x - 0.1) - 0.15, Math.hypot(y - 0.755, z - 1.13) - 0.127, 0, 0.018, 0.005, 1, 0.003);
  solid(fixed, bag, [-0.24, 0.6, 0.98], [0.44, 0.9, 1.28], 0.018, TAN, false, (x) => [Math.abs(Math.abs(x - 0.1) - 0.255), 1]);
  solid(fixed, strap, [-0.1, 0.6, 0.98], [0.3, 0.9, 1.28], 0.008, HIDE);
  // Pedals, and the cabin's own mirror.
  for (const [x, w, h] of [[-0.44, 0.045, 0.03], [-0.3, 0.024, 0.055]]) solid(fixed, (a, b, c) => { const dy = b - 0.36, dz = c + 0.5; return box(a - x, dy * 0.86 + dz * 0.5, -dy * 0.5 + dz * 0.86, w, h, 0.006, 0.005); }, [x - 0.06, 0.28, -0.56], [x + 0.06, 0.44, -0.44], 0.007, METAL);
  // Turned and tipped so that from the driver's place the rear window is in it; a trace of a bow lets its frame in too.
  const at: Vec = [0, 1.16, -0.062], N = aimed(at, [0, -0.012, 1]), rl = Math.hypot(N[0], N[2]), R: Vec = [N[2] / rl, 0, -N[0] / rl], U: Vec = [N[1] * R[2], N[2] * R[0] - N[0] * R[2], -N[1] * R[0]];
  const on = (a: number, b: number, d: number): Vec => [0, 1, 2].map((k) => at[k] + R[k] * a + U[k] * b + N[k] * d) as Vec, dot = (x: number, y: number, z: number, e: Vec) => (x - at[0]) * e[0] + (y - at[1]) * e[1] + (z - at[2]) * e[2];
  const stem: Field = (x, y, z) => { const t = clamp((at[2] - 0.018 - z) / 0.05, 0, 1); return Math.hypot(x, y - 1.165 - 0.004 * t, z - at[2] + 0.018 + 0.05 * t) - 0.007; };
  solid(fixed, (x, y, z) => smin(box(dot(x, y, z, R), dot(x, y, z, U), dot(x, y, z, N) + 0.0095, 0.121, 0.0335, 0.0095, 0.009), stem(x, y, z), 0.008), [-0.13, 1.11, -0.15], [0.13, 1.21, 0.0], 0.005, GLOSS);
  const g: Skin = { p: on(0, 0, 0.0006), i: [] }, gn: number[] = [...N];
  rounded(0.117, 0.0295, 0.011, 5).forEach(([a, b], k, all) => {
    g.p.push(...on(a, b, 0.0006));
    gn.push(...unit([0, 1, 2].map((e) => N[e] + R[e] * a * 0.62 + U[e] * b * 1.3) as Vec));
    g.i.push(0, k + 1, ((k + 1) % all.length) + 1);
  });
  fixed.add(g, gn, { c: [0.75, 0.78, 0.8], rough: 0.03, metal: 1, kind: KIND.Mirror });
}

/** A sports seat: cushion and back with bolsters, tan centres in dark hide, a slot through the head. */
function seatAt(bag: Bag, x0: number) {
  const lean = 0.36, c = Math.cos(lean), q = Math.sin(lean);
  const f: Field = (x, y, z) => {
    const u = Math.abs(x - x0), dy = y - 0.27, dz = z - 0.62;
    const pad = smax(box(u, y - 0.265 - 0.06 * smooth(0.55, 0.05, z), z - 0.32, 0.245, 0.075, 0.3, 0.05), room(x, y, z), 0.01), side = box(u - 0.215, y - 0.315 - 0.05 * smooth(0.5, 0.05, z), z - 0.3, 0.047, 0.075, 0.27, 0.042);
    // The back's own frame: up along it, and out of it towards the front.
    const v = dy * c + dz * q, w = -dy * q + dz * c, slim = 0.245 - 0.1 * smooth(0.36, 0.68, v), dish = 0.03 * smooth(0.2, 0.0, u) * smooth(0.75, 0.4, v);
    const back = box(u, v - 0.4, w + 0.0 - dish, slim, 0.42, 0.055, 0.045), wingF = box(u - 0.215 + 0.1 * smooth(0.36, 0.68, v), v - 0.31, w + 0.055, 0.045, 0.22, 0.075, 0.042);
    return smax(smin(smin(pad, side, 0.03), smin(back, wingF, 0.035), 0.04), -box(u, v - 0.665, w, 0.07, 0.016, 0.2, 0.014), 0.012);
  };
  const s = net(f, [x0 - 0.285, 0.18, 0.0], [x0 + 0.285, 1.09, 1.02], 0.0185), tan: Field = (x, y, z) => {
    const u = Math.abs(x - x0), v = (y - 0.27) * c + (z - 0.62) * q, w = -(y - 0.27) * q + (z - 0.62) * c;
    return Math.max(u - 0.15 + 0.05 * smooth(0.3, 0.68, v), v > 0.1 ? w : z - 0.62, v - 0.6, 0.27 - y);
  };
  const two = cut(f, refine(f, s, nearAny([tan], 0.02, 0.013), 1), tan);
  for (const [t, look] of [[two.inside, TAN], [two.outside, HIDE]] as const) {
    const k = compact(t);
    // Flutes across the centre panel (uv.y) and a stitched seam round it (uv.x).
    bag.add(k, normals(f, k), look, false, (x, y, z) => { const v = (y - 0.27) * c + (z - 0.62) * q; return [tan(x, y, z), look === TAN ? 10 + (v > 0.12 ? v : z) : 1]; });
  }
}

/** Flat-bottomed, three spokes, paddles behind. About its hub; the driver is at +z. */
/** The wheel's rim about its hub: a tube 31 mm thick, flat at the bottom, a little fatter where the thumbs lie. */
const helmRing = (x: number, y: number) => smax(Math.hypot(x, y), -y + (SEAT.wheel.radius - 0.143), 0.06) - SEAT.wheel.radius;
export const helmRim: Field = (x, y, z) => {
  const ring = helmRing(x, y), a = Math.atan2(y, Math.abs(x));
  return Math.hypot(ring * 0.95, z * 0.92) - 0.0155 - 0.0025 * Math.exp(-(((a - 0.35) / 0.25) ** 2));
};
function steeringWheel(): Bag {
  const bag = new Bag();
  // One seam, on the inside towards him: metres round the tube from it.
  solid(bag, helmRim, [-0.205, -0.17, -0.024], [0.205, 0.205, 0.024], 0.0078, DARK_HIDE, false, (x, y, z) => [(Math.atan2(z, -helmRing(x, y)) - 0.93) * 0.0165, 1]);
  const hub: Field = (x, y, z) => smax(box(x, y + 0.004, z + 0.012 + 1.2 * (x * x + y * y), 0.062, 0.05, 0.03, 0.03), Math.abs(z) - 0.05, 0.01);
  solid(bag, hub, [-0.08, -0.07, -0.06], [0.08, 0.07, 0.04], 0.008, HIDE);
  const spokes: Field = (x, y, z) => {
    const u = Math.abs(x), across = Math.max(box(u - 0.11, y + 0.002 - 0.05 * (u - 0.06), z + 0.006, 0.062, 0.017 + 0.01 * smooth(0.1, 0.05, u), 0.0072, 0.0068), 0.05 - u), down = box(x, y + 0.095, z + 0.008, 0.024 - 0.05 * (y + 0.095), 0.05, 0.0068, 0.0065);
    return smin(across, down, 0.012);
  };
  solid(bag, spokes, [-0.18, -0.15, -0.024], [0.18, 0.05, 0.016], 0.0045, DARK_HIDE);
  // Shift paddles: leaves with a round outline, thin, their outer edge bent a little towards the fingers.
  for (const m of [-1, 1]) solid(bag, (a, b, c) => { const u = a * m - 0.115; return smax(box(u, b - 0.05 + 0.25 * u, 0, 0.022, 0.042, 1, 0.017), Math.abs(c + 0.034 + 5 * Math.max(u, 0) ** 2) - 0.0032, 0.0028); }, [m * 0.115 - 0.03, -0.01, -0.047], [m * 0.115 + 0.03, 0.11, -0.024], 0.0042, DARK_HIDE);
  solid(bag, (x, y, z) => box(x, y - 0.0, z + 0.32, 0.03, 0.03, 0.29, 0.02), [-0.04, -0.04, -0.6], [0.04, 0.04, 0.0], 0.016, BLACK);
  const seal = lathe(inward([[0, 0.0205], [0.0135, 0.0205], [0.0145, 0.019], [0.0145, 0.012]]), 28);
  bag.add({ p: seal.s.p.map((_, k, p) => (k % 3 === 2 ? p[k - 2] : k % 3 === 0 ? p[k + 2] : p[k])), i: seal.s.i }, seal.n.map((_, k, p) => (k % 3 === 2 ? p[k - 2] : k % 3 === 0 ? p[k + 2] : p[k])), COPPER);
  return bag;
}

// ---------------------------------------------------------------- wheels
function wheel(R: number, rim: number, W: number): Bag {
  const bag = new Bag(), h = W / 2, tw = h - 0.012, SEG = 72;
  // Tyre: bead, sidewall with its bulge, shoulder, and a tread with four grooves.
  const groove = (x: number): [number, number][] => [[R - 0.0005, x - 0.0052], [R - 0.0005, x - 0.0052], [R - 0.0075, x - 0.004], [R - 0.0075, x - 0.004], [R - 0.0075, x + 0.004], [R - 0.0075, x + 0.004], [R - 0.0005, x + 0.0052], [R - 0.0005, x + 0.0052]];
  const flank = (s: number): [number, number][] => [[rim + 0.003, s * (tw - 0.004)], [rim + 0.012, s * (h - 0.004)], [rim + 0.012, s * (h - 0.004)], [rim + 0.016, s * (h - 0.001)], [mix(rim, R, 0.5), s * (h + 0.0035)], [mix(rim, R, 0.78), s * (h - 0.002)], [R - 0.011, s * (h - 0.013)], [R - 0.004, s * (h - 0.025)]];
  const tread = lathe([...flank(-1), ...[-0.5, -0.17, 0.17, 0.5].flatMap((k) => groove(k * W * 0.72)), ...flank(1).reverse()], SEG);
  bag.add(tread.s, tread.n, { ...RUBBER, kind: KIND.Tread }, false, (x, y, z) => [Math.atan2(z, y), x]);
  // Rim: a machined lip, then the barrel falling away dark behind the spokes.
  const lip = lathe([[rim + 0.0125, h - 0.0045], [rim + 0.012, h - 0.001], [rim + 0.007, h + 0.0005], [rim - 0.002, h - 0.003], [rim - 0.006, h - 0.012]], SEG), barrel = lathe([[rim - 0.006, h - 0.012], [rim - 0.012, h - 0.03], [rim - 0.03, h - 0.07], [rim - 0.036, -h + 0.05], [rim - 0.012, -h + 0.02], [rim + 0.012, -h + 0.004]], 48);
  bag.add(lip.s, lip.n, METAL);
  bag.add(barrel.s, barrel.n.map((v) => -v), DARK_METAL);
  // Five pairs of spokes: they leave the hub together and part towards the rim, dished in and out again.
  const face = (r: number) => h - 0.012 - 0.052 * (1 - smooth(0.02, rim - 0.01, r)) + 0.014 * smooth(0.09, 0.03, r), dark: Look = { ...DARK_METAL, kind: KIND.Spoke }, bright: Look = { ...METAL, rough: 0.2, kind: KIND.Spoke };
  const M = 12;
  for (let k = 0; k < 10; k++) {
    const mid = ((k >> 1) / 5) * 2 * Math.PI, sgn = k % 2 ? 1 : -1, tops: Skin = { p: [], i: [] }, tn: number[] = [], flanks: Skin = { p: [], i: [] }, fn: number[] = [];
    for (let j = 0; j <= M; j++) {
      const t = j / M, r = mix(0.036, rim - 0.004, t), off = sgn * (0.0105 + 0.047 * t ** 1.25), a = mid + off / Math.max(r, 0.05) * mix(0.75, 1.05, t), w = mix(0.0135, 0.0092, Math.sin(Math.PI * Math.min(1, t * 1.1)) ** 0.7) + 0.006 * smooth(0.86, 1, t), x = face(r), deep = mix(0.05, 0.026, t);
      const cy = Math.cos(a), cz = Math.sin(a), py = -Math.sin(a), pz = Math.cos(a), dx = (face(r + 0.004) - face(r - 0.004)) / 0.008, l = Math.hypot(1, dx);
      const at = (s: number, d: number): [number, number, number] => [x - d, r * cy + s * py, r * cz + s * pz];
      // Bright flat top between two small bevels; the sides fall back dark and widen.
      tops.p.push(...at(-w + 0.002, 0), ...at(w - 0.002, 0));
      for (let q = 0; q < 2; q++) tn.push(1 / l, (-dx * cy) / l, (-dx * cz) / l);
      for (const [s, d, ns, nx] of [[-w + 0.002, 0, -0.7, 0.7], [-w, 0.003, -0.95, 0.3], [-w - 0.0045, deep, -1, 0.12], [w - 0.002, 0, 0.7, 0.7], [w, 0.003, 0.95, 0.3], [w + 0.0045, deep, 1, 0.12]]) flanks.p.push(...at(s, d)), fn.push(nx, ns * py, ns * pz);
      if (!j) continue;
      const b = 2 * j - 2, c = 6 * j - 6;
      tops.i.push(b, b + 1, b + 3, b, b + 3, b + 2);
      for (const e of [0, 1, 3, 4]) flanks.i.push(c + e, c + e + 1, c + e + 7, c + e, c + e + 7, c + e + 6);
    }
    bag.add(tops, tn, bright);
    bag.add(flanks, fn, dark);
  }
  const X = face(0.03), hub = lathe(inward([[0.0, X + 0.008], [0.026, X + 0.007], [0.029, X + 0.004], [0.029, X + 0.004], [0.034, X + 0.002], [0.056, X - 0.004], [0.064, X - 0.012], [0.068, X - 0.04]]), 36);
  bag.add(hub.s, hub.n, DARK_METAL);
  const cap = lathe(inward([[0, X + 0.0095], [0.02, X + 0.0088], [0.0225, X + 0.0068]]), 32);
  bag.add(cap.s, cap.n, COPPER);
  for (let k = 0; k < 5; k++) {
    const a = ((k + 0.5) / 5) * 2 * Math.PI, nut = lathe(inward([[0, X + 0.006], [0.0065, X + 0.006], [0.0085, X + 0.004], [0.0085, X - 0.014]]), 12), oy = 0.046 * Math.cos(a), oz = 0.046 * Math.sin(a);
    bag.add({ p: nut.s.p.map((v, q) => v + (q % 3 === 1 ? oy : q % 3 === 2 ? oz : 0)), i: nut.s.i }, nut.n, METAL);
  }
  // At speed the spokes give way to this: what ten of them smear into.
  const ring: [number, number][] = Array.from({ length: 9 }, (_, k) => { const r = mix(0.05, rim - 0.004, k / 8); return [r, face(r) - 0.004]; }), blur = lathe(ring, 48);
  bag.add(blur.s, blur.n.map((_, k, q) => (q[k - (k % 3)] < 0 ? -q[k] : q[k])), { c: [0.16, 0.162, 0.168], rough: 0.4, metal: 1, kind: KIND.Blur }, false, (_x, y, z) => [Math.hypot(y, z) / rim, 0]);
  // The disc turns with it.
  const D = rim > 0.27 ? 0.2 : 0.205, disc = lathe(inward([[0.06, 0.05], [0.095, 0.05], [0.098, 0.031], [0.098, 0.031], [D, 0.031], [D, 0.031], [D, 0.001], [D, 0.001], [0.09, 0.001]]), 56);
  bag.add(disc.s, disc.n, { c: [0.34, 0.335, 0.33], rough: 0.3, metal: 1, kind: KIND.Disc }, false, (_x, y, z) => [Math.hypot(y, z), Math.atan2(z, y)]);
  return bag;
}
/** Calliper: doesn't turn. On the trailing side of the disc in front (`side` 1), six pistons' worth of it. */
function brake(D: number, size: number): Bag {
  const bag = new Bag(), half = 0.52 * size;
  const f: Field = (x, y, z) => {
    const r = Math.hypot(y, z), a = Math.atan2(y - 0.02, z), arc = (Math.abs(a - 0.2) - half) * r;
    const shell_ = smax(smax(Math.abs(r - D + 0.012) - 0.044, Math.abs(x - 0.016) - 0.046, 0.022), arc, 0.03);
    return smax(shell_, -Math.max(Math.abs(x - 0.016) - 0.018, r - D - 0.006), 0.004) + 0.0025 * smooth(0.006, 0, Math.abs(Math.abs(a - 0.2) * r - 0.045));
  };
  solid(bag, f, [-0.05, -0.18, 0.02], [0.08, 0.24, 0.26], 0.011, { c: [0.72, 0.21, 0.035], rough: 0.3 });
  return bag;
}
