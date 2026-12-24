import { chamfered, Layer, lerp, ngon, notched, rect, type P, type V3 } from "./forge";
import { mast, type Builder } from "./kit";
import { S } from "./skins";

/** The Battery to City Hall. Local frame: x east, z downtown, metres. */

export const worldTrade: Builder = (k) => {
  const { f } = k, l = k.lot("world-trade");
  const from = (x: number, z: number) => k.grid(l.s - z, l.e + x);

  // One World Trade Center: a square whose corners are planed away until, 360 m up, it is a square turned by 45 degrees.
  from(-64, -92);
  const h = 30.5, y0 = 57, y1 = 417, base = rect(h, h), top: P[] = [[0, -h], [h, 0], [0, h], [-h, 0]];
  f.tier(base, 0, y0, S.wtc1Base, { roof: null, parapet: 0 });
  for (let i = 0; i < 4; i++) {
    const a = base[i], b = base[(i + 1) % 4], t = top[i], u = top[(i + 1) % 4], A: V3 = [a[0], y0, a[1]], B: V3 = [b[0], y0, b[1]], T: V3 = [t[0], y1, t[1]], U: V3 = [u[0], y1, u[1]];
    f.facet([A, B, T], S.wtc1, [t[0], 0, t[1]], { width: 2 * h, mid: T });
    f.facet([T, U, B], S.wtc1, [b[0], 0, b[1]], { width: 43, mid: B });
  }
  f.flat(top, y1 - 6, S.metRoof);
  for (let i = 0; i < 9; i++) {
    const t = (i + 0.5) / 9, half = h * Math.max(1 - t * 0.32, 0.7);
    f.solid(0, 0, half, half, i ? y0 + ((y1 - y0) * i) / 9 : 0, y0 + ((y1 - y0) * (i + 1)) / 9);
  }
  // The ring that carries the antennas, and the spire on its stays.
  for (const y of [419, 424.5, 430]) f.lathe(0, 0, [[17.6, y], [18, y + 0.15], [18, y + 0.9], [17.6, y + 1]], 40, S.steel, { crease: true });
  f.on(Layer.Mid, () => {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2, c = Math.cos(a) * 17.6, s = Math.sin(a) * 17.6;
      f.beam([c, 412, s], [c, 431, s], 0.35, 0.35, S.steel);
    }
  });
  mast(k, 0, 0, 411, 541, 2.3, 0.35, S.mast, 7);
  f.solid(0, 0, 2, 2, 411, 541);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    k.wires.line([Math.cos(a) * 17.6, 430, Math.sin(a) * 17.6], [0, 487, 0], 0.09, S.steel);
  }
  f.ball(0, 541.6, 0, 1.3, S.crownGlow, 10);
  k.beacon(0, 480, 0);

  // The two pools, on the towers' footprints.
  for (const [x, z] of [[-50, -14], [-34, 66]]) {
    from(x, z);
    const r = 26.8, had = f.canyon;
    f.canyon = 0;
    f.flat(rect(r, r), 0.45, S.pool);
    // The names stand on a bronze lip leaning towards you.
    const o = rect(r + 2.2, r + 2.2), m = rect(r + 1.5, r + 1.5), i0 = rect(r, r);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, out: V3 = [o[j][1] - o[i][1], 0, o[i][0] - o[j][0]];
      f.facet([[o[i][0], 0, o[i][1]], [o[j][0], 0, o[j][1]], [m[j][0], 0.95, m[j][1]], [m[i][0], 0.95, m[i][1]]], S.bronze, out);
      f.facet([[m[i][0], 0.95, m[i][1]], [m[j][0], 0.95, m[j][1]], [i0[j][0], 1.15, i0[j][1]], [i0[i][0], 1.15, i0[i][1]]], S.bronze, [0, 1, 0]);
      f.facet([[i0[i][0], 0.45, i0[i][1]], [i0[j][0], 0.45, i0[j][1]], [i0[j][0], 1.15, i0[j][1]], [i0[i][0], 1.15, i0[i][1]]], S.dark, [-out[0], 0, -out[2]]);
      f.solid((o[i][0] + o[j][0]) / 2 - (out[0] / (2 * o[1][0])) * 1.1, (o[i][1] + o[j][1]) / 2 - (out[2] / (2 * o[1][0])) * 1.1, i % 2 ? 1.1 : r + 2.2, i % 2 ? r + 2.2 : 1.1, 0, 1.15);
    }
    f.canyon = had;
  }

  // 3 WTC: notched glass with crossed steel on its flanks; 4 WTC: a quiet mirror whose top third turns to another street.
  from(76, 26);
  f.tier(rect(28, 28), 0, 78, S.wtc3, { roof: S.terrace });
  f.tier(notched(24, 27, 5, 0, 0, 8), 78, 288, S.wtc3);
  f.tier(rect(20, 18), 288, 329, S.wtc3);
  for (const q of [-1, 1])
    for (let y = 78; y < 280; y += 35) {
      const t = Math.min(288, y + 35);
      f.on(Layer.Open, () => {
        f.beam([q * 24.3, y, -18.6], [q * 24.3, t, 0], 0.5, 1.3, S.steel);
        f.beam([q * 24.3, y, 18.6], [q * 24.3, t, 0], 0.5, 1.3, S.steel);
      });
    }
  k.beacon(19, 329.5, 17), k.beacon(-19, 329.5, -17);
  from(74, 88.5);
  f.tier(rect(27, 28), 0, 48, S.wtc4, { roof: S.terrace });
  f.tier(rect(25, 26), 48, 212, S.wtc4);
  f.tier([[-25, -26], [25, -26], [25, 14], [13, 26], [-25, 26]], 212, 297, S.wtc4, { parapet: 4 });
  k.beacon(24, 297.5, -25);

  // The Oculus: white steel ribs along a spine, and their ends spread as wings.
  from(52, -58);
  const a = 50, b = 17.5, n = 44, side = (x: number) => b * Math.pow(Math.max(0.02, 1 - (x / a) ** 2), 0.55), ridge = (x: number) => 27.5 - 9.5 * (x / a) ** 2;
  const rib = (x: number, q: number, v: number): V3 => {
    // Up from the pavement, over towards the spine.
    const s = side(x), y = ridge(x), t = v * Math.PI * 0.5;
    return [x, y * Math.sin(t), q * (1.3 + (s - 1.3) * Math.pow(Math.cos(t), 0.8))];
  };
  for (const q of [1, -1]) {
    f.sheet(n, 8, (u, v) => rib((u * 2 - 1) * a * 0.985 * q, q, v), S.oculusGlass, (u, v) => [u * n, v * 13]);
    for (let i = 0; i <= n; i++) {
      const x = (i / n * 2 - 1) * a * 0.985, reach = Math.pow(Math.max(0, 1 - ((x + q * 5) / (a * 1.03)) ** 2), 0.7);
      const pts = Array.from({ length: 7 }, (_, j) => rib(x, q, j / 6));
      const r = ridge(x), tip: V3[] = [[x, r + 5.5 * reach, q * (2.2 + 4 * reach)], [x, r + 14 * reach, q * (3 + 13 * reach)], [x, r + 23 * reach, q * (4 + 25 * reach)]];
      const all = [...pts, ...tip], thick = (j: number) => (j < 7 ? 0.55 + 0.5 * (j / 6) : 1.05 - 0.28 * (j - 6));
      f.on(Layer.Open, () => {
        for (let j = 0; j + 1 < all.length; j++) {
          const p0 = all[j], p1 = all[j + 1], d0 = thick(j), d1 = thick(j + 1), len = Math.hypot(p1[1] - p0[1], p1[2] - p0[2]) || 1, ny = -(p1[2] - p0[2]) / len, nz = (p1[1] - p0[1]) / len;
          const w = 0.17, c = (p: V3, d: number, e: number): V3 => [p[0] + e * w, p[1] + ny * d * q, p[2] + nz * d * q];
          f.hexa([c(p0, 0, -1), c(p0, 0, 1), c(p0, d0, 1), c(p0, d0, -1)], [c(p1, 0, -1), c(p1, 0, 1), c(p1, d1, 1), c(p1, d1, -1)], S.oculusRib, j + 2 === all.length);
        }
      });
    }
  }
  for (const q of [-1, 1]) f.tube(Array.from({ length: 17 }, (_, i): V3 => { const x = (i / 8 - 1) * a * 0.985; return [x, ridge(x) + 0.3, q * 1.5]; }), 0.6, 7, S.oculusRib);
  for (let i = -2; i <= 2; i++) f.solid(i * 19.5, 0, 9.8, side(Math.abs(i) * 19.5 + 4) * 0.92, 0, ridge(i * 19.5) * 0.85);
};

export const woolworth: Builder = (k) => {
  const { f } = k, F = 3.9;
  k.lot("woolworth");
  // A U of 29 storeys round a light court open to the east; the tower stands in the middle of the Broadway front.
  const B = 29 * F, U: P[] = [[-23, -23], [23, -23], [23, -8], [2, -8], [2, 8], [23, 8], [23, 23], [-23, 23]];
  f.tier(U, 0, B, S.woolworth, { solid: false });
  f.solid(-10.5, 0, 12.5, 23, 0, B), f.solid(12.5, -15.5, 10.5, 7.5, 0, B), f.solid(12.5, 15.5, 10.5, 7.5, 0, B);
  // Steep copper roofs with dormers on the two arms.
  for (const q of [-1, 1]) f.tier(rect(10, 7, 12.5, q * 15.5), B, B + 9, S.greenRoof, { to: rect(7.5, 1.4, 12.5, q * 15.5), parapet: 0, roof: S.greenRoof, solid: false });
  const cx = -9.5, w = 13, T = 42 * F;
  f.tier(notched(w, w, 1.3, cx, 0), 0, T, S.woolworth);
  f.tier(rect(w + 0.4, w + 0.4, cx, 0), T - 7.8, T, S.woolworthTop, { from: T - 7.8, solid: false });
  f.tier(chamfered(11, 11, 3.2, cx, 0), T, T + 5 * F, S.woolworth);
  f.tier(chamfered(11.4, 11.4, 3.2, cx, 0), T + 5 * F, T + 7 * F, S.woolworthTop, { from: T + 5 * F });
  const turret = (x: number, z: number, y0: number, y1: number, r: number) => {
    f.tier(ngon(8, r, r, x, z), y0, y1, S.cream, { parapet: 0, solid: false });
    f.lathe(x, z, [[r * 1.15, y1], [r * 0.6, y1 + r * 2.2], [r * 0.14, y1 + r * 4], [0.02, y1 + r * 4.8]], 8, S.greenRoof);
  };
  for (const a of [-1, 1]) for (const b of [-1, 1]) turret(cx + a * 12.2, b * 12.2, T - 4, T + 9, 1.7), turret(cx + a * 9.6, b * 9.6, T + 6 * F, T + 9.4 * F, 1.25);
  // The pyramid, in two pitches, its lantern and needle.
  const R = T + 7 * F, oct = (r: number) => chamfered(r, r, r * 0.32, cx, 0);
  f.tier(oct(10.6), R, R + 20, S.greenRoof, { to: oct(4.6), parapet: 0, roof: S.greenRoof });
  f.on(Layer.Mid, () => {
    for (let s = 0; s < 4; s++) for (const y of [3, 9.5]) {
      const c = Math.round(Math.cos((s * Math.PI) / 2)), d = Math.round(Math.sin((s * Math.PI) / 2)), r = lerp(10.6, 4.6, y / 20);
      f.box(cx + c * (r - 0.5), d * (r - 0.5), 1.1, 1.1, R + y - 2, R + y + 1.6, S.cream);
      f.tier(rect(1.3, 1.3, cx + c * (r - 0.5), d * (r - 0.5)), R + y + 1.6, R + y + 4, S.greenRoof, { to: rect(0.05, 0.05, cx + c * (r - 0.5), d * (r - 0.5)), roof: null, parapet: 0, solid: false });
    }
  });
  f.tier(oct(3.6), R + 20, R + 28, S.woolworthTop, { from: R + 20, solid: true });
  f.lathe(cx, 0, [[4.2, R + 28], [2.8, R + 33], [1.1, R + 40], [0.35, R + 45], [0.05, 241]], 8, S.greenRoof);
  k.beacon(cx, 241.4, 0);
};

export const spruce: Builder = (k) => {
  const { f } = k, F = 3.25;
  k.lot("spruce-8");
  f.tier(rect(25, 25), 0, 27.6, S.spruceBase, { roof: S.terrace });
  // Bay windows wander from floor to floor, so the steel ripples like cloth. The south side is flat.
  const ripple = (x: number, y: number, e: number) => {
    const fold = Math.sin(x * 0.62 + 2.6 * Math.sin(y * 0.021 + e) + 1.7 * Math.sin(y * 0.047 + e * 3.1)), swell = 0.55 + 0.45 * Math.sin(y * 0.03 + x * 0.11 + e * 2.3);
    return 0.85 * (0.5 + 0.5 * fold) ** 1.4 * swell;
  };
  const wall = (a: P, b: P, y0: number, y1: number, e: number, flat: boolean) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], nu = Math.max(2, Math.round(len / 0.95)), nv = Math.max(2, Math.round((y1 - y0) / (2 * F))), bays = Math.max(1, Math.round(len / 2.6));
    if (flat) return f.facet([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], S.spruce, [d[1], 0, -d[0]]);
    f.sheet(nu, nv, (u, v) => {
      const s = (1 - u) * len, y = lerp(y0, y1, v), out = ripple(s + e * 9, y, e) * Math.min(1, Math.min(s, len - s) / 1.2);
      return [a[0] + d[0] * s + d[1] * out, y, a[1] + d[1] * s - d[0] * out];
    }, S.spruce, (u, v) => [u * bays, lerp(y0, y1, v) / F]);
  };
  const mass = (p: P[], y0: number, y1: number) => {
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; wall(a, b, y0, y1, i + 1, a[1] > 10 && b[1] > 10 && Math.abs(a[1] - b[1]) < 0.1); });
    f.flat(p, y1, S.metRoof);
  };
  // A T on plan, stepping in twice.
  const plan = (hx: number, hz: number, n: number, m: number): P[] => [[-n, -hz], [n, -hz], [n, -m], [hx, -m], [hx, hz - 4], [-hx, hz - 4], [-hx, -m], [-n, -m]];
  mass(plan(22, 20, 11, 4), 27.6, 88);
  mass(plan(20, 18.5, 10, 3), 88, 184);
  mass(plan(17, 17, 9, 2), 184, 265);
  for (const [hx, hz, n, m, y0, y1] of [[22, 20, 11, 4, 27.6, 88], [20, 18.5, 10, 3, 88, 184], [17, 17, 9, 2, 184, 265]]) f.solid(0, (hz - 4 - m) / 2, hx, (hz - 4 + m) / 2, y0, y1), f.solid(0, (-hz - m) / 2, n, (hz - m) / 2, y0, y1);
  k.beacon(16, 265.6, 10), k.beacon(-16, 265.6, 10);
};

export const wall40: Builder = (k) => {
  const { f } = k, F = 3.6;
  k.lot("wall-40");
  f.tier(rect(23, 21), 0, 18, S.wall40Base);
  f.tier(notched(23, 21, 4, 0, 0, 3), 18, 19 * F, S.wall40);
  f.tier(notched(19, 18, 3), 19 * F, 26 * F, S.wall40);
  f.tier(notched(16, 15.5, 2.5), 26 * F, 35 * F, S.wall40);
  f.tier(notched(13, 13, 2), 35 * F, 58 * F, S.wall40);
  f.tier(rect(11.4, 11.4), 58 * F, 61.5 * F, S.wall40);
  // Corner pinnacles, then the steep green pyramid with its lantern.
  const R = 61.5 * F;
  for (const a of [-1, 1]) for (const b of [-1, 1]) f.tier(rect(1.1, 1.1, a * 10.4, b * 10.4), R - 2, R + 4.5, S.limestone, { parapet: 0, solid: false }), f.lathe(a * 10.4, b * 10.4, [[1.2, R + 4.5], [0.05, R + 9]], 8, S.greenRoof);
  f.tier(rect(10.2, 10.2), R, R + 27, S.greenRoof, { to: rect(3.4, 3.4), parapet: 0, roof: S.greenRoof });
  f.on(Layer.Mid, () => {
    for (let s = 0; s < 4; s++) {
      const c = Math.round(Math.cos((s * Math.PI) / 2)), d = Math.round(Math.sin((s * Math.PI) / 2));
      f.box(c * 9.3, d * 9.3, 1.6, 1.6, R, R + 5.5, S.limestone);
      f.tier(rect(1.9, 1.9, c * 9.3, d * 9.3), R + 5.5, R + 9, S.greenRoof, { to: rect(0.1, 0.1, c * 8, d * 8), roof: null, parapet: 0, solid: false });
    }
  });
  f.tier(ngon(8, 3.2), R + 27, R + 34, S.woolworthTop, { from: R + 27, parapet: 0 });
  f.lathe(0, 0, [[3.7, R + 34], [2.2, R + 38], [0.9, R + 42], [0.4, R + 48], [0.1, 283]], 8, S.greenRoof);
  k.beacon(0, 283.5, 0);
};

export const pine70: Builder = (k) => {
  const { f } = k, F = 3.6;
  k.lot("pine-70");
  f.tier(rect(21, 21), 0, 14, S.wall40Base);
  f.tier(notched(21, 21, 4), 14, 24 * F, S.pine70);
  f.tier(notched(17.5, 17.5, 3), 24 * F, 32 * F, S.pine70);
  f.tier(notched(14.5, 14.5, 3), 32 * F, 50 * F, S.pine70);
  // It narrows like a mountain: every few storeys a step, each edged in white stone.
  const steps: [number, number, number][] = [[13.6, 2.6, 54], [12.6, 2.6, 58], [11.4, 2.4, 61.5], [10, 2.2, 65], [8.4, 2, 68], [6.8, 1.6, 71]];
  let y = 50 * F;
  for (const [h, c, fl] of steps) {
    f.tier(notched(h, h, c), y, fl * F, S.pine70);
    f.tier(notched(h + 0.12, h + 0.12, c), fl * F - 1.6, fl * F + 0.05, S.cream, { parapet: 0, roof: null, solid: false });
    y = fl * F;
  }
  // Glass lantern and stainless spire.
  f.tier(ngon(8, 5.2), y, y + 8, S.esbMast, { parapet: 0, roof: S.steel });
  f.lathe(0, 0, [[5.6, y + 8], [4.2, y + 10], [2, y + 12.5], [1, y + 17], [0.55, y + 24], [0.12, 290]], 8, S.steel);
  k.beacon(0, 290.4, 0);
};
