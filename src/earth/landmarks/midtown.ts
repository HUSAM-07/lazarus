import { LANDMARKS } from "../layout";
import { archHead, chamfered, inset, Layer, lerp, notched, rect, type P, type V3 } from "./forge";
import { column, figure, flag, mast, type Builder, type Kit } from "./kit";
import { S } from "./skins";

/** Everything between the Flatiron and Central Park. Local frame: x east, z downtown, metres. Heights and storeys: docs/earth/landmarks.md. */

export const empireState: Builder = (k) => {
  const F = 3.72, { f } = k;
  k.lot("empire-state");
  f.tier(rect(60, 28.5), 0, 24, S.esbBase);
  f.tier(notched(47, 27, 7, 0, 0, 3.5), 24, 21 * F, S.esb);
  f.tier(notched(39, 25, 5, 0, 0, 2.5), 21 * F, 25 * F, S.esb);
  f.tier(rect(33.5, 23), 25 * F, 30 * F, S.esb);
  // The shaft: a broad slab with a deeper middle, whose shoulders stop at the 72nd and 81st.
  f.tier(rect(28.5, 16.5), 30 * F, 72 * F, S.esb);
  f.tier(rect(28.9, 10.5), 30 * F, 72 * F, S.esb, { solid: false });
  f.tier(rect(19.6, 20.5), 30 * F, 81 * F, S.esb);
  f.tier(rect(25.2, 16.5), 72 * F, 81 * F, S.esb);
  f.tier(rect(22.4, 16.8), 81 * F, 85 * F, S.esb);
  f.tier(rect(16.8, 18.4), 81 * F, 85 * F, S.esb, { solid: false });
  // 86th-floor deck behind its fence, then the mast: a stepped foot, glass between four steel wings, a cone.
  const D = 85 * F + 2, deck = rect(17, 13.5);
  f.tier(deck, 85 * F, D + 2, S.limestone);
  for (let i = 0; i < 4; i++) for (const y of [2.6, 3.5, 4.4]) k.wires.line([deck[i][0], D + y, deck[i][1]], [deck[(i + 1) % 4][0], D + y, deck[(i + 1) % 4][1]], 0.05, S.steel);
  f.tier(chamfered(9.4, 9.4, 2), D, D + 9, S.esbMast, { roof: S.steel, parapet: 0 });
  f.tier(chamfered(7.6, 7.6, 2), D + 9, D + 14, S.steel, { parapet: 0, roof: S.steel });
  f.lathe(0, 0, [[5.4, D + 14], [5.0, 366]], 24, S.esbMast);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a), q = (r: number, w: number, y: number): V3 => [c * r - s * w, y, s * r + c * w];
    f.hexa([q(4, -1.1, D + 14), q(8.6, -1.1, D + 14), q(8.6, 1.1, D + 14), q(4, 1.1, D + 14)], [q(4, -0.7, 366), q(5.9, -0.7, 362), q(5.9, 0.7, 362), q(4, 0.7, 366)], S.steel);
  }
  f.lathe(0, 0, [[5.9, 366], [5.9, 367.4], [4.9, 367.5], [4.9, 372], [5.6, 372.1], [5.6, 373], [4.6, 374.5], [3.4, 377], [1.7, 381]], 24, S.esbMast, { crease: true });
  f.solid(0, 0, 5.6, 5.6, D + 14, 381);
  f.solid(0, 0, 1.2, 1.2, 381, 443);
  mast(k, 0, 0, 381, 443, 1.25, 0.18, S.mast, 5);
  for (const y of [388, 396, 404]) f.lathe(0, 0, [[1.3, y], [2, y + 0.3], [2, y + 3.4], [1.3, y + 3.7]], 8, S.mast, { crease: true });
  k.beacon(0, 412, 0);
  // Fifth Avenue door: three storeys of glass between fluted piers, under a stone panel.
  f.on(Layer.Near, () => {
    for (const z of [-7.4, -2.6, 2.6, 7.4]) f.box(60.4, z, 0.6, 0.75, 0, 15, S.limestone);
    f.box(60.4, 0, 0.6, 8.2, 15, 19, S.limestone);
    f.box(61.6, 0, 1.6, 5, 4.6, 5.1, S.steel);
  });
};

export const chrysler: Builder = (k) => {
  const F = 3.55, { f } = k;
  k.lot("chrysler");
  f.tier(rect(28.5, 29.5), 0, 15.6, S.chryslerBase);
  // Light courts bitten into the east and west sides up to the 23rd.
  const H = (hx: number, hz: number, d: number, w: number): P[] => [[-hx, -hz], [hx, -hz], [hx, -w], [hx - d, -w], [hx - d, w], [hx, w], [hx, hz], [-hx, hz], [-hx, w], [-hx + d, w], [-hx + d, -w], [-hx, -w]];
  f.tier(H(28.5, 29.5, 8, 7), 15.6, 16 * F, S.chrysler);
  f.tier(H(24.5, 25.5, 5, 6), 16 * F, 23 * F, S.chrysler);
  f.tier(rect(21, 21.5), 23 * F, 27 * F, S.chrysler);
  f.tier(rect(18.6, 18.6), 27 * F, 31 * F, S.chryslerDark);
  // The shaft: grey-banded corners, white middles with upright stripes.
  const T = 61 * F;
  f.tier(rect(16.4, 16.4), 31 * F, T, S.chryslerDark);
  f.tier(rect(16.85, 9.9), 31 * F, T, S.chrysler, { solid: false });
  f.tier(rect(9.9, 16.85), 31 * F, T, S.chrysler, { solid: false });
  const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
  // Winged radiator caps at the 31st.
  for (const [a, b] of corners) {
    const x = a * 18, z = b * 18, y = 31 * F;
    f.lathe(x, z, [[1.6, y - 1], [1.9, y + 0.6], [1.0, y + 1.4], [1.35, y + 2.6], [0.9, y + 3.6], [0.05, y + 4.4]], 10, S.crownSteel);
    for (const [dx, dz] of [[a, 0], [0, b]]) {
      const w = (o: number, h: number, t: number): V3 => [x + dx * o + Math.abs(dz) * t, y + h, z + dz * o + Math.abs(dx) * t];
      f.hexa([w(0.6, 1, -0.25), w(3.6, 2.6, -0.1), w(3.6, 2.6, 0.1), w(0.6, 1, 0.25)], [w(0.6, 3, -0.25), w(4.6, 4.4, -0.1), w(4.6, 4.4, 0.1), w(0.6, 3, 0.25)], S.crownSteel);
    }
  }
  // Eagles at the 61st: a neck out over the street, a bent head, a hooked beak.
  for (const [a, b] of corners)
    for (const way of [0, 1]) {
      const c: V3 = way ? [a, 0, 0] : [0, 0, b], p: V3 = way ? [a * 16.2, T - 1.2, b * 14.2] : [a * 14.2, T - 1.2, b * 16.2], at = (o: number, y: number): V3 => [p[0] + c[0] * o, p[1] + y, p[2] + c[2] * o];
      f.tube([at(-1, 0), at(1.4, 0.3), at(3, 1.2), at(4.1, 1.5), at(4.9, 1.1), at(5.3, 0.3)], (t) => 1.15 - 1.05 * t * t, 7, S.crownSteel, 1.25);
    }
  // The crown: seven crossed vaults, each narrower and higher, every gable a sunburst.
  const L: [number, number, number, number][] = [[15.3, 220, 246, 13], [13.4, 231, 256.5, 13], [11.5, 241, 265, 11], [9.5, 250, 271.5, 9], [7.4, 257.5, 277, 7], [5.3, 264, 281.5, 7], [3.3, 270, 285, 5]];
  let from = T;
  L.forEach(([w, spring, apex, rays], n) => {
    f.tier(rect(w, w), from, spring, n === 0 ? S.chrysler : S.crownSteel, { roof: null, parapet: 0, solid: false });
    const N = 22, head = (x: number) => archHead({ w, spring, rise: apex - spring }, x), edge = (i: number, q: number): [number, number] => {
      const x = -Math.cos((i / N) * Math.PI) * w;
      return [x * q, spring + (head(x) - spring) * q];
    };
    for (let side = 0; side < 4; side++) {
      const a = (side * Math.PI) / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), at = (x: number, y: number, z: number): V3 => [x * c + z * s, y, -x * s + z * c], nrm = at(0, 0, 1);
      // Gable: plain steel with a few windows inside, then the ring of triangles.
      const ring = [0.6, 1].map((q) => Array.from({ length: N + 1 }, (_, i) => edge(i, q)));
      f.facet(ring[0].map(([x, y]) => at(x, y, w)), n === 0 ? S.crownWin : S.crownSteel, nrm, { width: 2 * w });
      const id = ring.map((r, j) => r.map(([x, y], i) => f.put(at(x, y, w), nrm, (i / N) * rays, j, S.crown)));
      for (let i = 0; i < N; i++) f.tri(id[0][i], id[0][i + 1], id[1][i + 1]), f.tri(id[0][i], id[1][i + 1], id[1][i]);
      // Half the vault behind it.
      f.sheet(N, 1, (u, v) => {
        const x = -Math.cos(u * Math.PI) * w;
        return at(x, head(x), w * (1 - v));
      }, S.crownSteel, (u, v) => [u * N * 0.8, v * 4]);
    }
    f.solid(0, 0, w * 0.93, w * 0.93, from, spring + (apex - spring) * 0.55);
    f.solid(0, 0, w * 0.55, w * 0.55, spring, apex);
    from = spring;
  });
  f.lathe(0, 0, [[2.9, 278], [2.2, 286], [1.25, 296], [0.62, 306], [0.28, 314], [0.06, 319]], 8, S.crownSteel);
  f.solid(0, 0, 1, 1, 285, 319);
  k.beacon(0, 319.5, 0);
};

export const grandCentral: Builder = (k) => {
  const { f } = k;
  k.lot("grand-central");
  f.canyon = 60;
  const Z = 31;
  f.tier(rect(45, 29, 0, -2), 0, 25, S.gctWing, { sides: (i) => (i === 2 ? null : S.gctWing), roof: S.metRoof });
  // 42nd Street front: three great arches.
  f.pierced([33, Z - 1.6], [-33, Z - 1.6], 3.2, 0, 25, S.gct, [-17, 0, 17].map((x) => ({ c: 33 - x, w: 5.4, sill: 5.6, spring: 14.4, rise: 5.4 })), { ends: false });
  for (const x of [-17, 0, 17]) f.facet([[x - 5.4, 5.6, Z - 2.6], [x + 5.4, 5.6, Z - 2.6], [x + 5.4, 20, Z - 2.6], [x - 5.4, 20, Z - 2.6]], S.gardenGlass, [0, 0, 1]);
  for (const q of [-1, 1]) f.box(q * 39, Z - 3.5, 6, 3.5, 0, 25, S.gctWing), f.solid(q * 22, Z - 2, 11, 2, 0, 25);
  // Ground floor: doors under a string course.
  f.box(0, Z + 0.4, 32, 0.8, 4.6, 5.6, S.limestone);
  f.on(Layer.Mid, () => {
    for (let i = -3; i <= 3; i++) f.box(i * 8.5, Z + 0.3, 1.5, 0.4, 0, 4.6, S.limestone);
    for (let i = -3; i < 3; i++) f.box(i * 8.5 + 4.25, Z + 0.1, 2.75, 0.15, 0, 4.2, S.gardenGlass);
  });
  for (const x of [-25.5, -8.5, 8.5, 25.5]) {
    f.box(x, Z + 1.2, 3, 1.4, 5.6, 7.4, S.limestone);
    for (const d of [-1.55, 1.55]) column(f, x + d, Z + 1.3, 0.92, 7.4, 20.6, S.limestone);
  }
  f.box(0, Z + 1, 33.5, 1.7, 20.6, 23.2, S.limestone);
  f.box(0, Z + 0.7, 46.5, 2.4, 23.2, 24.6, S.limestone);
  f.on(Layer.Mid, () => {
    for (let i = -31; i <= 31; i++) f.box(i * 1.06, Z + 2.85, 0.25, 0.3, 22.6, 23.2, S.limestone);
  });
  f.box(0, Z - 1, 45.5, 1.2, 24.6, 27.2, S.limestone);
  // The clock, Mercury standing over it, two more gods reclining beside.
  f.box(0, Z + 0.4, 11, 1.9, 24.6, 26.4, S.limestone);
  f.hexa([[-9.5, 26.4, Z - 0.8], [9.5, 26.4, Z - 0.8], [9.5, 26.4, Z + 1.6], [-9.5, 26.4, Z + 1.6]], [[-3.4, 31.6, Z - 0.8], [3.4, 31.6, Z - 0.8], [3.2, 31.6, Z + 1], [-3.2, 31.6, Z + 1]], S.limestone);
  const c = f.put([0, 29, Z + 1.95], [0, 0, 1], 0, 0, S.clock), round = (i: number): P => [Math.cos((i / 24) * Math.PI * 2), Math.sin((i / 24) * Math.PI * 2)];
  const rim = Array.from({ length: 24 }, (_, i) => { const [a, b] = round(i); return f.put([a * 2.1, 29 + b * 2.1, Z + 1.95], [0, 0, 1], a, b, S.clock); });
  rim.forEach((r, i) => f.tri(c, r, rim[(i + 1) % 24]));
  f.tube(Array.from({ length: 25 }, (_, i) => [round(i)[0] * 2.35, 29 + round(i)[1] * 2.35, Z + 1.7] as V3), 0.42, 7, S.limestone);
  figure(f, 0, 31.4, Z + 0.4, 8.4, S.limestone, { arm: 1 });
  // His cloak and the eagle behind him fill out the group.
  f.tube([[-2.4, 32.2, Z - 0.4], [-1.2, 35, Z - 0.6], [-0.4, 37.4, Z - 0.3]], (t) => 1.3 - 0.6 * t, 8, S.limestone);
  f.tube([[2.6, 32, Z - 0.4], [1.6, 34, Z - 0.7], [0.6, 36, Z - 0.4]], (t) => 1.2 - 0.6 * t, 8, S.limestone);
  figure(f, -5.6, 26.6, Z + 0.7, 7, S.limestone, { seated: true, turn: -0.5 });
  figure(f, 5.6, 26.6, Z + 0.7, 7, S.limestone, { seated: true, turn: 0.5 });
  // The concourse: a hipped copper roof.
  f.tier(rect(40, 17, 0, -2), 25, 30, S.gctWing, { roof: null, parapet: 0 });
  f.tier(rect(41, 18, 0, -2), 30, 37, S.greenRoof, { to: rect(33, 5, 0, -2), parapet: 0, roof: S.greenRoof, solid: false });
  f.solid(0, -2, 38, 14, 30, 36);
  f.tier(rect(58, 14, 0, -18), 0, 17, S.gctWing);
};

export const metLife: Builder = (k) => {
  const F = 3.7, { f } = k;
  k.lot("metlife");
  f.tier(rect(56, 28.5), 0, 9 * F, S.metlife);
  const plan: P[] = [[-21, -19.5], [21, -19.5], [46, -8.5], [46, 8.5], [21, 19.5], [-21, 19.5], [-46, 8.5], [-46, -8.5]], back = inset(plan, 1.6), wall = { roof: S.concrete, parapet: 0 } as const;
  // Three breaks where the plant floors sit back behind their columns.
  for (const [a, b] of [[9, 11], [21, 23], [45, 47], [62, 63.4]]) f.tier(back, a * F, b * F, S.metlifePlant, wall), f.flat(plan, b * F, S.concrete, -1);
  for (const [a, b] of [[11, 21], [23, 45], [47, 62]]) f.tier(plan, a * F, b * F, S.metlife, wall);
  f.tier(plan, 63.4 * F, 246, S.concrete, { parapet: 2 });
  f.box(0, 0, 14, 7, 244, 249, S.concrete);
  k.beacon(40, 247, 0), k.beacon(-40, 247, 0);
};

export const oneVanderbilt: Builder = (k) => {
  const { f } = k, F = 4.6;
  k.lot("one-vanderbilt");
  // Four glass wedges round one core, each leaning in and stopping at its own height, dark seams between.
  const X = (y: number) => lerp(27.5, 12.2, y / 397), Z = (y: number) => lerp(28.5, 13, y / 397);
  f.tier(rect(X(0) - 1.2, Z(0) - 1.2), 0, 300, S.dark, { to: rect(X(300) - 1.2, Z(300) - 1.2), parapet: 0, roof: S.dark, solid: false });
  f.tier(rect(28.5, 29.5), 0, 5 * F, S.gardenGlass, { roof: S.terrace });
  for (const [a, b, top, cut] of [[-1, -1, 397, 15], [1, -1, 362, 13], [-1, 1, 336, 12], [1, 1, 308, 11]] as const) {
    const q = (y: number): V3[] => [[a * 0.5, y, b * Z(y)], [a * X(y), y, b * Z(y)], [a * X(y), y, b * 0.5], [a * 0.5, y, b * 0.5]];
    const slope = q(top).map(([x, y, z]): V3 => [x, y - cut * ((Math.abs(x) + Math.abs(z)) / (X(top) + Z(top))) + cut * 0.1, z]);
    f.hexa(q(5 * F), slope, S.onevb, false);
    f.facet(slope, S.screen, [0, 1, 0]);
    for (let i = 0; i < 7; i++) {
      const y0 = lerp(0, top - cut * 0.6, i / 7), y1 = lerp(0, top - cut * 0.6, (i + 1) / 7), m = (y0 + y1) / 2;
      f.solid((a * X(m)) / 2, (b * Z(m)) / 2, X(m) / 2, Z(m) / 2, y0, y1);
    }
  }
  f.lathe(-5, -5.5, [[1.5, 385], [1.2, 404], [0.6, 416], [0.12, 427]], 8, S.steel);
  k.beacon(-5, 427.4, -5.5);
};

export const rockefeller: Builder = (k) => {
  const F = 3.66, { f } = k;
  k.lot("rockefeller");
  const slab = (x0: number, x1: number, hz: number, top: number) => f.tier(rect((x1 - x0) / 2, hz, (x0 + x1) / 2, 0), 0, top * F, S.rock);
  // A slab end-on to the plaza, its flanks stepping back as the lifts end.
  slab(-54, 15, 14, 70);
  slab(-48, 20, 12.4, 66);
  slab(-40, 24.5, 9.6, 59);
  slab(-50, 9, 16, 53);
  slab(-46, 3, 18, 38);
  slab(-43, -4, 20, 28);
  slab(-57.5, -32, 28.5, 15);
  slab(-32, 12, 23.5, 9);
  f.box(-20, 0, 22, 9, 70 * F, 70 * F + 5, S.limestone);
  k.beacon(14, 70 * F + 0.6, 0), k.beacon(-53, 70 * F + 0.6, 0);
  f.box(24.7, 0, 0.5, 7.6, 0, 13.6, S.limestone);
  f.on(Layer.Mid, () => { for (const z of [-4.9, 0, 4.9]) f.box(25.2, z, 0.15, 1.7, 5.6, 11.6, S.gold), f.box(25.2, z, 0.12, 1.8, 0, 4.6, S.gardenGlass); });
  // The rink, the gilded figure before its red granite wall, a ring of flags.
  const cx = 42;
  f.flat(rect(9, 19, cx), 0.16, S.white);
  for (const [x, z, hx, hz] of [[cx - 10, 0, 1, 20], [cx + 10, 0, 1, 20], [cx, -20, 11, 1], [cx, 20, 11, 1]]) f.box(x, z, hx, hz, 0, 0.95, S.granite, true);
  f.box(cx - 13.4, 0, 1, 11, 0, 5.4, S.spruceBase, true);
  f.box(cx - 11.6, 0, 1.4, 3.2, 0, 1.5, S.granite);
  f.tube([[cx - 11.4, 1.6, -1.8], [cx - 11.1, 2.5, -0.9], [cx - 11, 3, 0.2], [cx - 11.1, 3.9, 0.9]], (t) => 0.42 - 0.1 * t, 8, S.gold);
  f.tube([[cx - 11.1, 3.7, 0.8], [cx - 11, 4.7, 1.9], [cx - 10.9, 5.6, 2.2]], (t) => 0.17 - 0.07 * t, 6, S.gold);
  f.tube([[cx - 11.1, 3.7, 0.6], [cx - 11, 3.9, -0.7], [cx - 10.8, 3.5, -1.7]], (t) => 0.17 - 0.07 * t, 6, S.gold);
  f.ball(cx - 11, 4.5, 0.9, 0.36, S.gold, 9);
  f.lathe(cx - 11.4, 0, [[2.1, 1.7], [2.5, 1.9], [2.1, 2.1]], 24, S.gold);
  for (let i = 0; i < 46; i++) {
    const long = i < 32, q = long ? (i % 16) / 15 : ((i - 32) % 7) / 6, side = long ? (i < 16 ? -1 : 1) : i < 39 ? -1 : 1;
    const x = long ? cx + side * 13.6 : cx + lerp(-9, 9, q), z = long ? lerp(-23, 23, q) : side * 25;
    if (long && side < 0 && Math.abs(z) < 12) continue;
    flag(k, x, z, 0, 8.5, 1.9, 0.6 + (i % 3) * 0.1, i * 7 + 3);
  }
};

export const park432: Builder = (k) => {
  const F = 4.72, h = 14.25, { f } = k;
  k.lot("park-432");
  let n = 0;
  const go = (count: number, skin: S) => {
    f.tier(rect(h, h), n * F, (n + count) * F, skin, { roof: null, parapet: 0 });
    n += count;
  };
  // Two storeys in every fourteen are left open to let the wind through.
  go(6, S.park432);
  while (n < 88) go(2, S.park432Void), go(12, S.park432);
  f.tier(rect(h, h), n * F, 425.8, S.park432, { parapet: 3 });
  f.tier(rect(20, 20), 0, 5, S.white, { roof: S.terrace });
  k.beacon(13, 426, 13), k.beacon(-13, 426, -13);
};

export const steinway: Builder = (k) => {
  const { f } = k, F = 4;
  k.lot("steinway");
  const side = (i: number) => (i % 2 ? S.steinSide : S.steinFace), N = -20;
  // The old hall at its foot, then a blade 18 m wide whose south side feathers away.
  f.tier(rect(15, 8.5, 0, 12), 0, 14 * F, S.rock);
  f.tier(rect(5, 4, 0, 12), 14 * F, 14 * F + 9, S.limestone, { roof: S.greenRoof });
  let y = 0;
  const steps: [number, number][] = [[176, 5], [205, 3.2], [231, 1.4], [255, -0.4], [277, -2.2], [297, -4], [315, -5.8], [332, -7.5], [348, -9.2], [363, -10.8], [377, -12.3], [390, -13.7], [402, -15], [413, -16.2], [423, -17.3], [430, -18.2], [435, -18.9]];
  for (const [top, south] of steps) {
    f.tier(rect(8.85, (south - N) / 2, 0, (south + N) / 2), y, top, S.steinFace, { sides: side, parapet: 0, roof: S.bronze });
    // Terracotta columns run on past each step.
    for (const q of [-1, 1]) f.box(q * 8.5, south - 0.7, 0.42, 0.7, y + 1, Math.min(top + 7, 435), S.cream);
    y = top;
  }
  k.beacon(0, 435.5, N + 1);
};

export const centralParkTower: Builder = (k) => {
  const { f } = k, F = 4.5;
  k.lot("central-park-tower");
  f.tier(rect(27, 25), 0, 6 * F, S.cpt, { roof: S.terrace });
  // Above the old school next door the tower leans out over it: 8.5 m to the east.
  f.tier(rect(20, 23, -5), 6 * F, 88, S.cpt);
  f.tier(rect(24, 23, -1), 88, 196, S.cpt);
  f.flat(rect(24, 23, -1), 88, S.steel, -1);
  f.tier(notched(21.5, 21.5, 3, -2.5), 196, 282, S.cpt);
  f.tier(notched(18.6, 19.5, 3, -3.5), 282, 360, S.cpt);
  f.tier(notched(15.8, 17.4, 3, -4.5), 360, 430, S.cpt);
  f.tier(notched(13.4, 15, 3, -5.5), 430, 472, S.cpt, { parapet: 6 });
  k.beacon(-5, 472.5, 14), k.beacon(-5, 472.5, -14);
};

export const bankTower: Builder = (k) => {
  const { f } = k;
  k.lot("bank-tower");
  // Two crystals side by side; corners are planed off more and more as they rise.
  const crystal = (x0: number, x1: number, z0: number, z1: number, top: number, lean: number) => {
    const oct = (c: number, d: number, i: number, y: number, rise: number): V3[] => ([[x0 + i + c, z0 + i], [x1 - i - d, z0 + i], [x1 - i, z0 + i + d], [x1 - i, z1 - i - c], [x1 - i - c, z1 - i], [x0 + i + d, z1 - i], [x0 + i, z1 - i - d], [x0 + i, z0 + i + c]] as P[]).map(([x, z]): V3 => [x, y + rise * ((z - z0) / (z1 - z0) - 0.5), z]);
    const hi = oct(9, 5, 2.2, top, lean), low = top - Math.abs(lean) / 2 - 26;
    f.hexa(oct(0.3, 0.3, 0, 26, 0), hi, S.bank, false);
    f.facet(hi.map(([x, y, z]) => [x, y - 3, z] as V3), S.metRoof, [0, 1, 0]);
    for (let i = 0; i < 6; i++) f.solid((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2 - i * 0.7, (z1 - z0) / 2 - i * 0.7, 26 + (low * i) / 6, 26 + (low * (i + 1)) / 6);
  };
  f.tier(rect(27.5, 29.5), 0, 26.4, S.bank, { roof: S.terrace });
  crystal(-26, 5, -28, 20, 262, -22);
  crystal(-5, 27, -20, 28.5, 284, 26);
  // The spire: a square lattice mast on the taller roof.
  const h = 2.1, y0 = 270, y1 = 358;
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) f.beam([13 + a * h, y0, 14 + b * h], [13 + a * 0.2, y1, 14 + b * 0.2], 0.5, 0.5, S.steel);
  for (let i = 0; i < 16; i++) {
    const w0 = lerp(h, 0.2, i / 16), w1 = lerp(h, 0.2, (i + 1) / 16), a = lerp(y0, y1, i / 16), b = lerp(y0, y1, (i + 1) / 16);
    for (const [p, q] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) k.wires.line([13 + p[0] * w0, a, 14 + p[1] * w0], [13 + q[0] * w1, b, 14 + q[1] * w1], 0.14, S.steel), k.wires.line([13 + p[0] * w1, b, 14 + p[1] * w1], [13 + q[0] * w1, b, 14 + q[1] * w1], 0.12, S.steel);
  }
  mast(k, 13, 14, 354, 366, 0.35, 0.12, S.mast, 1);
};

export const timesTower: Builder = (k) => {
  const { f } = k, F = 4.2;
  k.lot("times-tower");
  f.tier(rect(25.5, 27.5), 0, 4 * F, S.nytCore, { roof: S.terrace });
  f.tier(notched(20.5, 24.6, 5), 4 * F, 228, S.nytCore, { roof: S.metRoof });
  // Screens of ceramic rods stand off all four sides and run on 27 m past the roof.
  const top = 255;
  for (const q of [-1, 1]) {
    f.box(0, q * 25.3, 15.8, 0.25, 9, top, S.nyt);
    f.box(q * 21.2, 0, 0.25, 19.9, 9, top, S.nyt);
  }
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      for (let y = 4 * F; y < 224; y += 8 * F) {
        const t = Math.min(228, y + 8 * F);
        f.on(Layer.Mid, () => f.beam([a * 20.7, y, b * 19.8], [a * 20.7, t, b * 19.8], 0.7, 0.7, S.greySteel));
        k.wires.line([a * 20.8, y, b * 19.6], [a * 15.6, t, b * 24.8], 0.1, S.greySteel);
        k.wires.line([a * 15.6, y, b * 24.8], [a * 20.8, t, b * 19.6], 0.1, S.greySteel);
      }
  mast(k, 0, 0, 228, 319, 1.15, 0.14, S.white, 4);
  f.solid(0, 0, 1, 1, 228, 319);
};

export const citigroup: Builder = (k) => {
  const { f } = k, F = 3.9, h = 24, y0 = 9 * F;
  k.lot("citigroup");
  // Stands on the middles of its sides, so its corners hang over the street.
  for (const [x, z] of [[h - 3.7, 0], [3.7 - h, 0], [0, h - 3.7], [0, 3.7 - h]]) f.box(x, z, 3.65, 3.65, 0, y0, S.citiLeg, true);
  f.tier(chamfered(10, 10, 4), 0, y0, S.gardenGlass, { parapet: 0 });
  f.flat(rect(h, h), y0, S.steel, -1);
  f.tier(rect(h, h), y0, 239, S.citi, { roof: null, parapet: 0 });
  // The roof: 45 degrees, to the south.
  const ridge = h - 40;
  f.facet([[-h, 239, h], [h, 239, h], [h, 279, ridge], [-h, 279, ridge]], S.steel, [0, 1, 1]);
  f.flat([[-h, -h], [h, -h], [h, ridge], [-h, ridge]], 279, S.roof);
  f.facet([[-h, 239, -h], [h, 239, -h], [h, 279, -h], [-h, 279, -h]], S.citi, [0, 0, -1]);
  for (const x of [-h, h]) f.facet([[x, 239, -h], [x, 239, h], [x, 279, ridge], [x, 279, -h]], S.citi, [x, 0, 0], { width: 2 * h });
  for (let i = 0; i < 5; i++) f.solid(0, lerp(-h, h - i * 8 - 4, 0.5), h, (2 * h - i * 8 - 4) / 2, 239 + i * 8, 239 + (i + 1) * 8);
  k.beacon(20, 279.5, -20), k.beacon(-20, 279.5, -20);
  // A granite church under one corner.
  f.hexa([[-26, 0, -26], [-13, 0, -26], [-11, 0, -12], [-26, 0, -12]], [[-26, 8, -26], [-15, 15, -24], [-13, 19, -14], [-24, 9, -12]], S.granite);
  f.solid(-19, -19, 7, 7, 0, 10);
};

export const garden: Builder = (k) => {
  const { f } = k, l = k.lot("garden"), r = l.hs - 1, kx = (l.he - 2) / r;
  f.lathe(0, 0, [[r - 2, 0], [r - 2, 8]], 64, S.gardenGlass, { kx });
  f.lathe(0, 0, [[r - 2, 8], [r, 8.1], [r, 38], [r - 1, 38.2], [r - 1, 40]], 96, S.garden, { kx, crease: true });
  // A dish hung from cables, with its plant drum in the middle.
  f.lathe(0, 0, [[r - 1, 40], [r * 0.7, 38.4], [r * 0.4, 37.8], [r * 0.28, 37.8]], 64, S.roof, { kx });
  f.lathe(0, 0, [[r * 0.28, 37.6], [r * 0.28, 45], [0.01, 46]], 32, S.concrete, { kx, crease: true });
  for (let i = -3; i <= 3; i++) {
    const x = (i / 3.6) * (l.he - 2);
    f.solid(x, 0, (l.he - 2) / 7.1, Math.sqrt(Math.max(0, 1 - (x / (l.he - 2)) ** 2)) * r, 0, 40);
  }
};

export const hudsonYards: Builder = (k) => {
  const { f } = k, F = 4.15;
  k.lot("hudson-yards");
  // The tall tower leans in towards its slanted top.
  const cx = 34, cz = -42, up: V3[] = [[13, 372, -66], [57, 387, -66], [53, 387, -25], [19, 366, -25]];
  f.tier(rect(27, 27, cx, cz), 0, 10 * F, S.hy30, { roof: S.terrace });
  f.hexa(rect(25.5, 26, cx, cz).map(([x, z]) => [x, 10 * F, z] as V3), up, S.hy30, false);
  f.facet(up.map(([x, y, z]) => [x, y - 2, z] as V3), S.metRoof, [0, 1, 0]);
  for (let i = 0; i < 7; i++) f.solid(35, -44, 24 - i * 0.5, 24 - i * 0.6, 10 * F + i * 46.5, 10 * F + (i + 1) * 46.5);
  // The Edge: a glass-railed triangle 24 m out over the yards.
  const y = 343, tip: P[] = [[14, -26], [53, -26], [30, 0], [26, 0]];
  f.hexa(tip.map(([x, z]) => [lerp(x, 33, 0.25), y - 5, lerp(z, -26, 0.35)] as V3), tip.map(([x, z]) => [x, y, z] as V3), S.steel);
  f.on(Layer.Mid, () => {
    for (const [i, j] of [[1, 2], [2, 3], [3, 0]]) for (const out of [1, -1]) f.facet([[tip[i][0], y, tip[i][1]], [tip[j][0], y, tip[j][1]], [tip[j][0], y + 2.7, tip[j][1]], [tip[i][0], y + 2.7, tip[i][1]]], S.oculusGlass, [(tip[j][1] - tip[i][1]) * out, 0, (tip[i][0] - tip[j][0]) * out]);
  });
  f.solid(33, -14, 9, 12, y - 4, y);
  k.beacon(56, 387.5, -65), k.beacon(28, y + 3, 0);
  // Its lower neighbour leans the other way.
  const u2: V3[] = [[17, 262, 26], [52, 254, 26], [55, 268, 66], [14, 273, 66]];
  f.hexa(rect(23, 24, 36, 47).map(([x, z]) => [x, 0, z] as V3), u2, S.hy10, false);
  f.facet(u2.map(([x, y2, z]) => [x, y2 - 2, z] as V3), S.metRoof, [0, 1, 0]);
  for (let i = 0; i < 5; i++) f.solid(35.5, 46.5, 22.5 - i * 0.6, 23.5 - i * 0.7, i * 51, (i + 1) * 51);
  f.tier(rect(26, 19, 35, 4), 0, 31, S.hy10, { roof: S.terrace });
  // The honeycomb of stairs: eight rings of landings, each joined to the next by flights left and right.
  const vx = -28, vz = 4, N = 10, ring = (n: number) => ({ r: 7.8 + 15 * Math.pow(n / 8, 1.15), y: 0.6 + n * 5.65 });
  const node = (n: number, i: number, dr = 0, dy = 0, along = 0): V3 => {
    const { r, y: h } = ring(n), a = ((i + (n % 2) * 0.5) / N) * Math.PI * 2 + along / r;
    return [vx + Math.cos(a) * (r + dr), h + dy, vz + Math.sin(a) * (r + dr)];
  };
  const w = 1.8;
  for (let n = 0; n <= 8; n++)
    for (let i = 0; i < N; i++) {
      f.beam(node(n, i, 0, 0, -w), node(n, i, 0, 0, w), 3, 0.9, S.vesselSkin, true);
      f.on(Layer.Mid, () => { for (const d of [-1.45, 1.45]) f.beam(node(n, i, d, 1, -w), node(n, i, d, 1, w), 0.06, 1.05, S.oculusGlass); });
      if (n === 8) continue;
      for (const q of [0, 1]) {
        // Up and to the right (q = 1), up and to the left.
        const j = n % 2 ? i + q : i - 1 + q, e = q ? w : -w, a = node(n, i, 0, 0, e), b = node(n + 1, j, 0, 0, -e);
        f.beam(a, b, 2.3, 0.85, S.vesselSkin);
        f.on(Layer.Mid, () => { for (const d of [-1.12, 1.12]) f.beam(node(n, i, d, 1, e), node(n + 1, j, d, 1, -e), 0.06, 1.1, S.oculusGlass); });
      }
      if (n % 2 === 0) { const v = node(n, i); f.solid(v[0], v[2], 2, 2, v[1] - 0.5, v[1] + 0.45); }
    }
};

/**
 * A wedge of building on a kerb triangle: west side along an avenue at x = `west`, its back at s = `back`, prow to the north,
 * rounded. The triangles are the ones the street plan leaves (city/streets.ts: s, e of their corners).
 */
function wedge(k: Kit, id: string, west: number, back: number, wide: number, long: number, tip: number): { plan: P[]; prow: P } {
  const l = LANDMARKS.find((m) => m.id === id)!, q = tip / 2, x0 = west - l.e, z0 = l.s - back, cx = x0 + q, cz = z0 - long + q;
  k.lot(id);
  const arc = Array.from({ length: 9 }, (_, j): P => { const t = Math.PI + (j / 8) * Math.PI; return [cx + Math.cos(t) * q, cz + Math.sin(t) * q]; });
  return { plan: [...arc, [x0 + wide, z0], [x0, z0]], prow: [cx, cz - q] };
}

/** On the triangle (2593, 11) (2641, 11) (2593, 59): two thirds of its true length, full height. */
export const flatiron: Builder = (k) => {
  const { f } = k, { plan, prow } = wedge(k, "flatiron", 13.2, 2595.5, 24, 38.5, 2.4), F = 3.95;
  const A = 15, B = A + 12 * F, C = B + 9.4 * 1.75, band = { parapet: 0, roof: S.limestone, solid: false } as const;
  f.tier(plan, 0, A, S.flatironBase, { roof: S.limestone, parapet: 0 });
  f.tier(inset(plan, -0.5), A - 1, A, S.limestone, band);
  f.tier(inset(plan, 0.15), A, B, S.flatiron, { roof: S.limestone, parapet: 0 });
  f.tier(inset(plan, -0.45), B - 0.8, B, S.limestone, band);
  f.tier(inset(plan, 0.15), B, C, S.flatironTop, { from: B, roof: S.limestone, parapet: 0 });
  // The great cornice, on brackets, and a balustrade.
  f.flat(inset(plan, -0.9), C, S.limestone, -1);
  f.tier(inset(plan, -0.9), C, C + 0.9, S.limestone, band);
  f.flat(inset(plan, -1.9), C + 0.9, S.limestone, -1);
  f.tier(inset(plan, -1.9), C + 0.9, C + 2, S.limestone, band);
  f.tier(inset(plan, 0.3), C + 2, 87, S.limestone, { parapet: 1.2 });
  const walls: [P, P][] = [[plan[8], plan[9]], [plan[9], plan[10]], [plan[10], plan[0]]];
  for (const [i, [a, b]] of walls.entries()) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], m = Math.round(len / 1.18);
    const at = (s: number, out: number): P => [a[0] + d[0] * s + d[1] * out, a[1] + d[1] * s - d[0] * out];
    f.on(Layer.Mid, () => { for (let j = 1; j < m; j++) { const [x, z] = at((j / m) * len, 0.75); f.box(x, z, 0.22, 0.22, C - 1.1, C, S.limestone); } });
    // Three shallow bays ripple down each long side.
    if (i !== 1) for (const c of [0.24, 0.5, 0.76]) f.tier([at(c * len - 3.4, -0.3), at(c * len - 2.1, 0.7), at(c * len + 2.1, 0.7), at(c * len + 3.4, -0.3)], A + 2 * F, A + 10 * F, S.flatiron, { ...band, sides: (j) => (j === 3 ? null : S.flatiron) });
  }
  // The glass nose at the pavement.
  f.lathe(prow[0], prow[1] + 0.9, [[1.5, 0], [1.5, 4.2], [1.7, 4.3], [1.7, 4.7]], 16, S.gardenGlass, { crease: true });
};

/** The tower on the triangle (3539, -309) (3571, -309) (3539, -292), and the red steps on the island beyond the crossing. */
export const timesSquare: Builder = (k) => {
  const { f } = k, l = LANDMARKS.find((m) => m.id === "times-square")!, { plan } = wedge(k, "times-square", -307.6, 3540, 14, 23, 2.6);
  f.canyon = 90;
  // Nearly blind walls: the street's signs hang on them.
  f.tier(plan, 0, 100, S.tsq, { parapet: 2 });
  const x = (plan[9][0] + plan[10][0]) / 2 - 0.6, z = plan[9][1] - 6;
  f.tier(rect(4.2, 4.5, x, z), 98, 110, S.tsq);
  f.lathe(x, z, [[0.3, 110], [0.24, 134]], 8, S.white);
  f.ball(x, 130.5, z, 1.85, S.crownGlow, 14);
  k.beacon(x, 134.5, z);
  const s0 = 3848, s1 = 3861, x0 = -341 - l.e, x1 = -332.4 - l.e, n = 18, Z = (t: number) => l.s - lerp(s0, s1, t), rise = 0.29;
  for (let i = 0; i < n; i++) {
    const a = Z(i / n), b = Z((i + 1) / n), y = (i + 1) * rise;
    f.facet([[x0, y - rise, a], [x1, y - rise, a], [x1, y, a], [x0, y, a]], S.redGlow, [0, 0, 1]);
    f.flat([[x0, b], [x1, b], [x1, a], [x0, a]], y, S.redGlow);
    f.solid((x0 + x1) / 2, (a + b) / 2, (x1 - x0) / 2, (a - b) / 2, 0, y);
  }
  for (const q of [x0, x1]) f.facet([[q, 0, Z(0)], [q, 0, Z(1)], [q, n * rise, Z(1)], [q, rise, Z(0)]], S.gardenGlass, [q - (x0 + x1) / 2, 0, 0]);
  f.facet([[x0, 0, Z(1)], [x1, 0, Z(1)], [x1, n * rise, Z(1)], [x0, n * rise, Z(1)]], S.gardenGlass, [0, 0, -1]);
};

export const unitedNations: Builder = (k) => {
  const { f } = k, F = 3.66;
  k.lot("united-nations");
  f.canyon = 0;
  // The Secretariat: glass to east and west, blind marble at the ends.
  f.tier(rect(11, 43.7, 12, 41), 0, 42 * F, S.unGlass, { sides: (i) => (i % 2 ? S.unGlass : S.unMarble), parapet: 3 });
  // General Assembly: a saddle of a roof between two high ends, sides drawn in, a dome over the hall.
  const cx = -8, cz = -47, L = 40, W = (t: number) => 17.5 - 5.2 * (1 - t * t), H = (t: number) => 13 + 10.5 * t * t, p = (u: number) => u * 2 - 1;
  f.sheet(20, 8, (u, v) => { const t = p(u), w = p(v); return [cx + w * W(t), H(t) - 2.2 * (1 - w * w), cz - t * L]; }, S.metRoof, (u, v) => [u * 80, v * 34]);
  for (const q of [-1, 1]) {
    f.sheet(20, 1, (u, v) => { const t = -p(u) * q; return [cx + q * W(t), H(t) * v, cz + t * L]; }, S.unHall, (u, v) => [u * 26, (v * H(p(u))) / 12]);
    f.facet([[cx - W(1), 0, cz + q * L], [cx + W(1), 0, cz + q * L], [cx + W(1), H(1), cz + q * L], [cx - W(1), H(1), cz + q * L]], S.unHall, [0, 0, q]);
    f.solid(cx, cz + q * (L - 6), 15, 6, 0, 20);
  }
  f.solid(cx, cz, 12.5, L, 0, 12);
  f.lathe(cx, cz + 2, [[8.6, 10], [8.6, 12.6], [7.6, 15], [5.4, 16.9], [2.6, 17.9], [0.05, 18.2]], 32, S.greenRoof);
  // Conference building on the river, a pool and flags on the avenue.
  f.tier(rect(8.5, 40, 32, -2), 0, 4 * F, S.unHall);
  f.drum(-20, 40, 9, 9, 0, 0.7, S.granite, 32, S.water);
  for (let i = 0; i < 62; i++) flag(k, -38, -87 + i * 2.85, 0, 10.5, 2.4, 0.5 + 0.12 * Math.sin(i), i * 13 + 5);
};
