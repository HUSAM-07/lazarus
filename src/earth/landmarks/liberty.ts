import { EARTH, LIBERTY } from "../layout";
import { add, Layer, lerp, mul, norm, rect, type P, type V3 } from "./forge";
import { DIADEM, EDGE, fromTablet, HAND, liberty, TABLET } from "./figure";
import type { Builder } from "./kit";
import { sculpt, type Cast } from "./sculpt";
import { S } from "./skins";

/** She faces the ships that come in through the Narrows. Here that is a little west of south, not south-east: so the low sun rakes across her folds instead of leaving her front in shade. */
const TURN = -0.2;
/** Top of the pedestal above the island: 20 m of foundation, 27 m of pedestal. Torch tip at 93. */
const FEET = 47;

/** Letters for the tablet, as strokes on a 2 × 3 grid. */
const GLYPHS: Record<string, [number, number, number, number][]> = {
  J: [[1.6, 3, 1.6, 0.6], [1.6, 0.6, 1, 0], [1, 0, 0.3, 0.5]], U: [[0.2, 3, 0.2, 0.7], [0.2, 0.7, 1, 0], [1, 0, 1.8, 0.7], [1.8, 0.7, 1.8, 3]], L: [[0.3, 3, 0.3, 0], [0.3, 0, 1.7, 0]],
  Y: [[0.1, 3, 1, 1.5], [1.9, 3, 1, 1.5], [1, 1.5, 1, 0]], I: [[1, 3, 1, 0]], V: [[0.1, 3, 1, 0], [1.9, 3, 1, 0]], M: [[0.1, 0, 0.3, 3], [0.3, 3, 1, 0.8], [1, 0.8, 1.7, 3], [1.7, 3, 1.9, 0]],
  D: [[0.3, 0, 0.3, 3], [0.3, 3, 1.4, 2.6], [1.4, 2.6, 1.8, 1.5], [1.8, 1.5, 1.4, 0.4], [1.4, 0.4, 0.3, 0]], C: [[1.8, 2.6, 1, 3], [1, 3, 0.3, 2.2], [0.3, 2.2, 0.3, 0.8], [0.3, 0.8, 1, 0], [1, 0, 1.8, 0.4]], X: [[0.1, 3, 1.9, 0], [1.9, 3, 0.1, 0]],
};

let made: { far: Cast; body: Cast; head: Cast } | null = null;
/** Two seconds of work, done once and ahead of time: the head at 10 cm, the rest at 22, all of it at 42 for far away. */
export function statue() {
  if (made) return made;
  const c = Math.cos(TURN), s = Math.sin(TURN), q = EARTH.sun, sun = [q.x * c - q.z * s, q.y, q.x * s + q.z * c] as const, neck = 28.35;
  return (made = {
    far: sculpt(liberty, [-9.5, -0.7, -7.5], [9.5, 40.6, 7.9], 0.42, sun),
    // The neck is cut where the two casts meet; the arm goes on up.
    body: sculpt(liberty, [-9.5, -0.7, -7.5], [9.5, 40.6, 7.9], 0.22, sun, (d, y, x) => (x > -2.75 ? Math.max(d, y - neck) : d)),
    head: sculpt(liberty, [-2.7, neck - 0.15, -3.5], [2.7, 34.4, 2.9], 0.1, sun, (d, y) => Math.max(d, neck - 0.1 - y)),
  });
}

export const libertyStatue: Builder = (k) => {
  const { f } = k, ground = k.ground(LIBERTY.x, LIBERTY.z);
  k.at(LIBERTY.x, ground, LIBERTY.z, TURN);
  f.canyon = 0;

  // --- Fort Wood: a star of eleven points, low granite walls with a grassed top.
  const star = (r0: number, r1: number): P[] => Array.from({ length: 22 }, (_, i) => { const a = (i / 22) * Math.PI * 2 + 0.14, r = i % 2 ? r1 : r0 * (i % 4 ? 1 : 0.95); return [Math.cos(a) * r, Math.sin(a) * r]; });
  const W = 8.2, wall = star(49, 36.5), lip = star(49.6, 37), berm = star(45.6, 34.2);
  f.tier(wall, 0, W, S.fort, { to: star(48.2, 35.8), roof: null, parapet: 0, solid: false });
  f.tier(lip, W, W + 0.7, S.granite, { parapet: 0, roof: S.granite, solid: false }), f.flat(lip, W, S.granite, -1);
  f.tier(berm, W + 0.5, W + 1.5, S.fort, { roof: S.grass, parapet: 0, solid: false });
  for (let i = 0; i < 4; i++) f.solid(0, 0, 38, 15.5, 0, W + 1.2, (i * Math.PI) / 4);
  // Lawns round it, with paths between.
  for (let i = 0; i < 8; i++) {
    const a0 = ((i + 0.06) / 8) * Math.PI * 2 + 0.2, a1 = ((i + 0.94) / 8) * Math.PI * 2 + 0.2, arc = (r: number, from: number, to: number) => Array.from({ length: 7 }, (_, j): P => { const a = lerp(from, to, j / 6); return [Math.cos(a) * r, Math.sin(a) * r]; });
    f.tier([...arc(80, a0, a1), ...arc(55, a1, a0)], 0, 0.35, S.granite, { roof: S.grass, parapet: 0, solid: false });
  }
  // Foundation: a stepped block of concrete, then the square plinth the pedestal rises from.
  const G = W + 1.5;
  f.tier(rect(24, 24), G, G + 1.1, S.pedestal, { roof: S.terrace, parapet: 0 });
  f.tier(rect(17.5, 17.5), G + 1.1, 15.6, S.pedestal, { to: rect(14.4, 14.4), roof: S.pedestal, parapet: 0 });
  f.tier(rect(13.6, 13.6), 15.6, 20, S.pedestal, { to: rect(12.2, 12.2), roof: S.pedestal, parapet: 0 });
  for (let i = 0; i < 9; i++) f.box(0, 24 + (9 - i) * 0.5, 5.5, (9 - i) * 0.5, G + (i * 1.1) / 9, G + ((i + 1) * 1.1) / 9, S.granite);

  // --- Pedestal, after Hunt: battered walls, a loggia of four square piers on every side, shields, a balcony, a corniced head.
  const y = (h: number) => 20 + h;
  f.tier(rect(11.4, 11.4), y(0), y(1.4), S.pedestal, { parapet: 0, roof: S.pedestal });
  f.tier(rect(10.4, 10.4), y(1.4), y(7.2), S.fort, { to: rect(9.7, 9.7), parapet: 0, roof: S.pedestal });
  f.box(0, 0, 10.4, 10.4, y(7.2), y(8.3), S.pedestal);
  f.tier(rect(7.3, 7.3), y(8.3), y(19), S.dark, { parapet: 0, roof: null });
  for (let s = 0; s < 4; s++) {
    const c = Math.round(Math.cos((s * Math.PI) / 2)), d = Math.round(Math.sin((s * Math.PI) / 2)), to = (a: number, o: number): P => [a * c + o * d, -a * d + o * c], hx = (a: number, o: number): P => (d ? [o, a] : [a, o]);
    const put = (a: number, o: number, w: number, t: number, y0: number, y1: number, skin: S) => { const q = to(a, o), h = hx(w, t); f.box(q[0], q[1], h[0], h[1], y0, y1, skin); };
    // Corner piers, courses of rough stone between smooth bands.
    for (const e of [-1, 1]) for (let i = 0; i < 5; i++) put(e * 7.35, 7.35 + (e > 0 ? 0 : 0), 1.85 - (i % 2) * 0.12, 1.85 - (i % 2) * 0.12, y(8.3 + i * 2.14), y(8.3 + (i + 1) * 2.14), i % 2 ? S.pedestal : S.fort);
    for (const a of [-3.9, -1.3, 1.3, 3.9]) { const q = to(a, 8.1); f.tier(rect(0.62, 0.62, q[0], q[1]), y(8.3), y(17.4), S.pedestal, { to: rect(0.54, 0.54, q[0], q[1]), parapet: 0, solid: false }); put(a, 8.1, 0.85, 0.85, y(17.4), y(18.1), S.pedestal); }
    put(0, 8.2, 5.6, 1, y(18.1), y(19), S.pedestal);
    // Ten shields a side, in a band under the balcony.
    for (let i = 0; i < 10; i++) { const q = to((i - 4.5) * 1.72, 9.36), o = to(0, 1), m: V3 = [o[0], 0, o[1]]; f.tube([[q[0], y(6.3), q[1]], add([q[0], y(6.3), q[1]], mul(m, 0.45))], (t) => 0.62 - 0.3 * t, 14, S.pedestal); f.ball(q[0] + m[0] * 0.35, y(6.3), q[1] + m[2] * 0.35, 0.36, S.pedestal, 8); }
    // Door in the foot, in a heavy frame.
    put(0, 10.55, 2.1, 0.5, y(1.4), y(5.9), S.pedestal), put(0, 10.85, 1.1, 0.24, y(1.4), y(4.7), S.dark);
  }
  f.box(0, 0, 9.4, 9.4, y(19), y(20.3), S.pedestal), f.box(0, 0, 10.2, 10.2, y(20.3), y(21.1), S.pedestal);
  // Balcony with its parapet, then the last block.
  for (const [x, z, a, b] of [[0, 9.9, 10.2, 0.3], [0, -9.9, 10.2, 0.3], [9.9, 0, 0.3, 10.2], [-9.9, 0, 0.3, 10.2]]) f.box(x, z, a, b, y(21.1), y(22.3), S.pedestal);
  f.tier(rect(7.9, 7.9), y(21.1), y(25), S.pedestal, { to: rect(7.5, 7.5), parapet: 0, roof: S.pedestal });
  f.box(0, 0, 8.5, 8.5, y(25), y(26), S.pedestal), f.box(0, 0, 7.4, 7.4, y(26), y(27), S.pedestal);
  f.solid(0, 0, 10, 10, 20, FEET);

  // --- The statue: cast once from its distance field.
  const put = (m: Cast, layer: Layer) => {
    const id = Array.from(m.sky, (sky, i) => f.put([m.position[i * 3], FEET + m.position[i * 3 + 1], m.position[i * 3 + 2]], [m.normal[i * 3], m.normal[i * 3 + 1], m.normal[i * 3 + 2]], 0, 0, S.liberty, sky, m.sun[i]));
    f.on(layer, () => { for (let i = 0; i < m.index.length; i += 3) f.tri(id[m.index[i]], id[m.index[i + 1]], id[m.index[i + 2]]); });
  };
  const { far, body, head } = statue();
  put(far, Layer.Far), put(body, Layer.Mid), put(head, Layer.Mid);
  f.solid(0, 0, 5.6, 5, FEET, FEET + 27), f.solid(0, 0, 1.9, 2, FEET + 27, FEET + 33.9), f.solid(-5, 0, 1.4, 1.4, FEET + 25, FEET + 46), f.solid(6, 2.6, 1.6, 1.8, FEET + 18, FEET + 25.6);
  f.seed = 1;
  f.on(Layer.Open, () => {
    // Seven rays from the diadem, twenty-five windows in it.
    const cy = FEET + 31.1;
    for (let i = 0; i < 7; i++) {
      // They stand on the diadem's edge and fan out in a plane that leans a little forward.
      const a = (0.03 + (0.94 * i) / 6) * Math.PI, sn = Math.cos(a) * 0.985, cs = Math.sqrt(1 - sn * sn), r = DIADEM(1.8), h = EDGE(cs);
      const p0: V3 = [sn * r, cy + h - 0.3, -0.25 + cs * r], d = norm([Math.cos(a), Math.sin(a) * 0.98, 0.14]), p1 = add(p0, mul(d, 3.05)), side = norm([-d[1], d[0], 0]), out: V3 = [0, 0, 1];
      const q = (p: V3, w: number, t: number): V3[] => [add(p, mul(side, -w)), add(p, mul(out, t)), add(p, mul(side, w)), add(p, mul(out, -t))];
      f.hexa(q(p0, 0.34, 0.2), q(p1, 0.03, 0.03), S.liberty);
    }
    for (let i = 0; i < 25; i++) {
      const a = lerp(-1.25, 1.25, i / 24), h = 1.22 + 0.16 * Math.cos(a), r = DIADEM(h) + 0.145, p: V3 = [Math.sin(a) * r, cy + h, -0.25 + Math.cos(a) * r], t: V3 = [Math.cos(a), 0, -Math.sin(a)], w = 0.075, e = 0.22;
      f.facet([add(add(p, mul(t, -w)), [0, -e, 0]), add(add(p, mul(t, w)), [0, -e, 0]), add(add(p, mul(t, w)), [0, e, 0]), add(add(p, mul(t, -w)), [0, e, 0])], S.crownWindow, [Math.sin(a), -0.1, Math.cos(a)]);
    }
    // Torch: handle, a gallery with its rail, and the gilded flame.
    const tx = HAND[0], tz = HAND[2], T = FEET;
    f.lathe(tx, tz, [[0.05, T + 36.3], [0.3, T + 36.6], [0.26, T + 37.2], [0.34, T + 38.6], [0.42, T + 39.4], [0.75, T + 40.1], [1.25, T + 40.75], [1.75, T + 41.1], [1.8, T + 41.3], [1.62, T + 41.32], [1.6, T + 41.25], [0.7, T + 41.25]], 24, S.liberty);
    f.lathe(tx, tz, [[1.72, T + 42.18], [1.82, T + 42.18], [1.82, T + 42.32], [1.72, T + 42.32]], 24, S.liberty, { crease: true });
    f.lathe(tx, tz, [[0.7, T + 41.25], [0.8, T + 41.9], [1.0, T + 42.5], [1.12, T + 42.7], [0.9, T + 42.75]], 20, S.liberty);
    f.sheet(28, 18, (u, v) => {
      const a = -u * Math.PI * 2, twist = a + v * 1.5, lick = 1 + 0.17 * Math.sin(twist * 5) * Math.min(1, v * 3) + 0.08 * Math.sin(twist * 9 + 1), r = Math.max(0.01, (0.95 * Math.sin(Math.pow(v, 0.62) * Math.PI * 0.98 + 0.03) * (1 - 0.25 * v) + 0.12 * (1 - v)) * lick);
      return [tx + Math.cos(a) * r + 0.22 * v * v, T + 42.65 + v * 3.35, tz + Math.sin(a) * r];
    }, S.torchGold);
    // Rim and date on the tablet.
    const at = (a: number, b: number, c0: number): V3 => { const p = fromTablet(a, b, c0); return [p[0], FEET + p[1], p[2]]; }, { w, h, d } = TABLET, rim = 0.16;
    for (const [a0, b0, a1, b1] of [[-w, -h, w, -h], [-w, h, w, h], [-w, -h, -w, h], [w, -h, w, h]]) {
      const ax = Math.abs(a1 - a0) > 0.1;
      f.hexa([at(a0 - (ax ? 0 : rim), b0 - (ax ? rim : 0), d - 0.1), at(a1 + (ax ? 0 : rim), b0 - (ax ? rim : 0), d - 0.1), at(a1 + (ax ? 0 : rim), b1 + (ax ? rim : 0), d - 0.1), at(a0 - (ax ? 0 : rim), b1 + (ax ? rim : 0), d - 0.1)], [at(a0 - (ax ? 0 : rim), b0 - (ax ? rim : 0), d + 0.13), at(a1 + (ax ? 0 : rim), b0 - (ax ? rim : 0), d + 0.13), at(a1 + (ax ? 0 : rim), b1 + (ax ? rim : 0), d + 0.13), at(a0 - (ax ? 0 : rim), b1 + (ax ? rim : 0), d + 0.13)], S.liberty);
    }
    f.on(Layer.Near, () => {
      const size = 0.21;
      for (const [text, up] of [["JULY", 1.9], ["IV", 0.75], ["MDCC", -0.5], ["LXXVI", -1.65]] as const) [...text].forEach((ch, i) => {
        for (const [x0, y0, x1, y1] of GLYPHS[ch]) {
          const ox = (i - text.length / 2) * 0.68 + 0.12;
          f.beam(at(ox + x0 * size, up + y0 * size, d + 0.02), at(ox + x1 * size, up + y1 * size, d + 0.02), 0.09, 0.09, S.liberty);
        }
      });
    });
  });
  k.lamp(HAND[0], FEET + 44, HAND[2], 0.35, 2.4);
};
