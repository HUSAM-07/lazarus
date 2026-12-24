import { Layer, ngon, rect, type P, type V3 } from "./forge";
import { column, figure, type Builder } from "./kit";
import { S } from "./skins";

/** The square, and the two museums on Fifth Avenue. */

export const washingtonArch: Builder = (k) => {
  const { f } = k;
  const l = k.lot("washington-arch");
  f.canyon = 0;
  // Astride Fifth Avenue's axis, at the north side of the square. x across, front to the north.
  k.grid(l.s + 50, 0);
  const W = 9.1, D = 2.75, w = 4.55, sp = 9.75, top = 15.6;
  f.pierced([-W, 0], [W, 0], 2 * D, 0, top, S.archStone, [{ c: W, w, sill: 0, spring: sp, rise: 4.55 }], { cuts: 24 });
  for (const q of [-1, 1]) {
    f.solid(q * (W + w) / 2, 0, (W - w) / 2, D, 0, top);
    f.box(q * (W + w) / 2, 0, (W - w) / 2 + 0.35, D + 0.35, 0, 1.3, S.archStone);
    // Impost band round each pier.
    f.box(q * (W + w) / 2, 0, (W - w) / 2 + 0.14, D + 0.14, sp - 0.65, sp, S.archStone);
    // Washington twice on the north side, at war and at peace, each before a carved panel.
    f.box(q * (W + w) / 2, -D - 0.55, 1.05, 0.6, 1.3, 3.2, S.archStone);
    figure(f, (q * (W + w)) / 2, 3.2, -D - 0.6, 3.9, S.archStone, { turn: Math.PI });
    f.box(q * (W + w) / 2, -D - 0.12, 1.3, 0.13, 3.2, 8.4, S.archStone);
    // Wreaths high on the piers.
    for (const z of [-1, 1]) f.tube(Array.from({ length: 17 }, (_, i): V3 => [(q * (W + w)) / 2 + Math.cos((i / 16) * Math.PI * 2) * 1.05, 12.6 + Math.sin((i / 16) * Math.PI * 2) * 1.05, z * (D + 0.08)]), 0.24, 6, S.archStone);
    f.solid(0, 0, w, D, sp + 4.6, 23.2);
  }
  // The moulded ring of the arch, and an eagle on each keystone.
  for (const z of [-1, 1]) {
    for (const [r, t] of [[4.75, 0.2], [5.35, 0.13]]) f.tube(Array.from({ length: 25 }, (_, i): V3 => [Math.cos((i / 24) * Math.PI) * r, sp + Math.sin((i / 24) * Math.PI) * r, z * (D + 0.05)]), t, 6, S.archStone);
    f.hexa([[-0.55, 13.9, z * D], [0.55, 13.9, z * D], [0.55, 13.9, z * (D + 0.5)], [-0.55, 13.9, z * (D + 0.5)]], [[-0.8, top, z * D], [0.8, top, z * D], [0.8, top, z * (D + 0.9)], [-0.8, top, z * (D + 0.9)]], S.archStone);
    f.tube([[0, 14.3, z * (D + 0.8)], [0, 15.3, z * (D + 1.05)], [0, 16, z * (D + 1.1)], [0, 16.2, z * (D + 1.35)]], (t) => 0.42 - 0.3 * t, 7, S.archStone);
    for (const q of [-1, 1]) f.hexa([[q * 0.2, 14.8, z * (D + 0.4)], [q * 0.2, 14.8, z * (D + 0.75)], [q * 1.5, 15, z * (D + 0.5)], [q * 1.5, 15, z * (D + 0.3)]], [[q * 0.2, 15.9, z * (D + 0.4)], [q * 0.2, 15.9, z * (D + 0.75)], [q * 1.9, 16.5, z * (D + 0.5)], [q * 1.9, 16.5, z * (D + 0.3)]], S.archStone);
  }
  // Frieze with stars, cornice, attic, coping.
  f.box(0, 0, W + 0.12, D + 0.12, top, top + 1.5, S.archStone);
  f.on(Layer.Mid, () => {
    for (const z of [-1, 1]) for (let i = 0; i < 13; i++) {
      const x = (i - 6) * 1.42, n: V3 = [0, 0, z], c = f.put([x, top + 0.75, z * (D + 0.24)], n, 0, 0, S.archStone), ring = Array.from({ length: 10 }, (_, j) => { const a = (j / 10) * Math.PI * 2 + Math.PI / 2, r = j % 2 ? 0.17 : 0.42; return f.put([x + Math.cos(a) * r, top + 0.75 + Math.sin(a) * r, z * (D + 0.14)], [Math.cos(a) * 0.5, Math.sin(a) * 0.5, z * 0.8], 0, 0, S.archStone); });
      ring.forEach((r, j) => (z > 0 ? f.tri(c, r, ring[(j + 1) % 10]) : f.tri(c, ring[(j + 1) % 10], r)));
    }
    for (let i = -11; i <= 11; i++) for (const z of [-1, 1]) f.box(i * 0.8, z * (D + 0.42), 0.17, 0.24, top + 1.5, top + 1.95, S.archStone);
  });
  f.box(0, 0, W + 0.55, D + 0.55, top + 1.95, top + 2.3, S.archStone);
  f.box(0, 0, W + 0.95, D + 0.95, top + 2.3, top + 2.85, S.archStone);
  f.box(0, 0, W - 0.1, D - 0.1, top + 2.85, 22.6, S.archStone);
  f.box(0, 0, W + 0.4, D + 0.4, 22.6, 23.5, S.archStone);
  // The fountain: a wide shallow basin with steps, one tall jet and a ring of low ones.
  k.grid(l.s, 0);
  f.lathe(0, 0, [[11.6, 0.1], [11.6, 0.6], [10.7, 0.6], [10.7, 0.35]], 48, S.granite, { crease: true });
  f.flat(ngon(40, 10.8), 0.42, S.water);
  f.lathe(0, 0, [[1.5, 0.2], [1.1, 0.9], [0.7, 1.1], [0.5, 1.1]], 16, S.granite);
  const jet = (a: V3, dx: number, dz: number, h: number, r: number) => k.wires.path(Array.from({ length: 13 }, (_, i): V3 => { const t = i / 12; return [a[0] + dx * t, a[1] + 4 * h * t * (1 - t), a[2] + dz * t]; }), r, S.jet);
  for (let i = 0; i < 9; i++) { const a = i * 2.4; jet([0, 1.1, 0], Math.cos(a) * (0.7 + 0.12 * i), Math.sin(a) * (0.7 + 0.12 * i), 6.5 - 0.35 * i, 0.07); }
  for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; jet([Math.cos(a) * 9.6, 0.5, Math.sin(a) * 9.6], -Math.cos(a) * 5, -Math.sin(a) * 5, 1.9, 0.04); }
};

export const metMuseum: Builder = (k) => {
  const { f } = k, l = k.lot("metropolitan-museum");
  f.canyon = 0;
  // Turned so that +z is the front, on Fifth Avenue, and x runs uptown.
  k.grid(l.s, l.e, Math.PI / 2);
  const Z = 27, F = 5.2;
  // Centre: three arches between four pairs of columns, each pair on its own high plinth under its own broken cornice.
  f.pierced([31, Z - 1], [-31, Z - 1], 2, F, 22.4, S.met, [-16, 0, 16].map((x) => ({ c: 31 - x, w: 4.6, sill: F + 0.1, spring: 13.4, rise: 4.6 })));
  for (const x of [-16, 0, 16]) f.facet([[x - 4.6, F, Z - 1.9], [x + 4.6, F, Z - 1.9], [x + 4.6, 18.2, Z - 1.9], [x - 4.6, 18.2, Z - 1.9]], S.gardenGlass, [0, 0, 1]);
  f.tier(rect(31, 20, 0, Z - 22), 0, 22.4, S.met, { sides: (i) => (i === 2 ? null : S.met), roof: S.metRoof });
  f.box(0, Z - 0.4, 31, 1, 0, F, S.met);
  for (const x of [-24.4, -8, 8, 24.4]) {
    f.box(x, Z + 1.7, 3.5, 1.8, 0, F + 2.6, S.met, true);
    for (const d of [-1.75, 1.75]) column(f, x + d, Z + 1.9, 0.82, F + 2.6, 19.4, S.met, 16);
    f.box(x, Z + 1.6, 3.4, 1.7, 19.4, 21.6, S.met);
    f.box(x, Z + 1.6, 3.9, 2.2, 21.6, 22.5, S.met);
    // Rough blocks left for sculptures that were never carved.
    f.box(x, Z + 1.3, 2.7, 1.3, 22.5, 24, S.fort), f.box(x - 0.2, Z + 1.2, 2, 1.1, 24, 25.4, S.fort), f.box(x + 0.3, Z + 1.2, 1.2, 0.9, 25.4, 26.5, S.fort);
  }
  f.box(0, Z - 0.1, 31.5, 1.2, 19.4, 21.4, S.met);
  f.box(0, Z, 32, 1.7, 21.4, 22.4, S.met);
  f.box(0, Z - 1.2, 30.5, 0.8, 22.4, 24.2, S.met);
  for (const x of [-16, 0, 16]) f.tube(Array.from({ length: 17 }, (_, i): V3 => [x + Math.cos((i / 16) * Math.PI) * 5, 13.4 + Math.sin((i / 16) * Math.PI) * 5, Z + 0.1]), 0.32, 6, S.met);
  // Skylit roofs behind.
  f.tier(rect(20, 11, 0, 2), 22.4, 27, S.metRoof, { to: rect(13, 4, 0, 2), roof: S.oculusGlass, parapet: 0, solid: false });
  // Low wings with big windows between pilasters, ending in pavilions.
  for (const q of [-1, 1]) {
    f.tier(rect(36, 17, q * 67, 4), 0, 17.4, S.metWin);
    f.box(q * 67, 21.2, 36, 0.5, 14.4, 15.4, S.met);
    f.on(Layer.Mid, () => { for (let i = 0; i <= 10; i++) f.box(q * (31.4 + i * 7.15), 21.3, 0.75, 0.45, 0, 14.4, S.met); });
    f.tier(rect(11, 21, q * 113.5, 5), 0, 19.6, S.metWin);
    f.box(q * 113.5, 26.4, 11.3, 0.8, 16.6, 17.8, S.met);
    f.tier(rect(43, 22, q * 72, -26), 0, 15, S.met, { roof: S.metRoof });
    f.tier(rect(34, 14, q * 72, -26), 15, 19, S.oculusGlass, { to: rect(30, 3, q * 72, -26), roof: S.steel, parapet: 0, solid: false });
  }
  f.tier(rect(28, 22, 0, -26), 0, 17, S.met, { roof: S.metRoof });
  // The steps: three flights wide, folded round at both ends.
  const N = 26;
  for (let i = 0; i < N; i++) {
    const y1 = F - (i * F) / N, o = 4.5 + i * 0.44, hx = 22 + i * 0.44;
    f.tier(rect(hx, o / 2, 0, Z + o / 2), Math.max(0, y1 - F / N), y1, S.granite, { parapet: 0, roof: S.granite, solid: i % 3 === 0 });
  }
  for (const x of [-46, 46]) f.box(x, Z + 9, 12, 5.5, 0, 0.55, S.granite), f.flat(rect(11.4, 4.9, x, Z + 9), 0.6, S.water);
};

export const guggenheim: Builder = (k) => {
  const { f } = k, l = k.lot("guggenheim");
  f.canyon = 12;
  // Turned so that +z is the front on Fifth Avenue (west): x runs downtown.
  k.grid(l.s, l.e, -Math.PI / 2);
  const gx = 10, gz = 6, bands: [number, number, number, number][] = [[13.3, 13.9, 6.6, 9.4], [14, 14.6, 10.2, 13.2], [14.7, 15.4, 14, 17.1], [15.5, 16.3, 17.9, 21.4]];
  // The great spiral: four bands, each wider than the one below, parted by slots of glass.
  f.lathe(gx, gz, [[11.6, 0], [11.6, 5.4]], 48, S.gardenGlass);
  let had: P = [11.8, 5.2];
  for (const [r0, r1, y0, y1] of bands) {
    f.lathe(gx, gz, [had, [r0 - 0.7, y0]], 64, S.dark);
    f.lathe(gx, gz, [[r0 - 0.7, y0], [r0, y0 + 0.02], [r1, y1], [r1 - 0.7, y1 + 0.02]], 64, S.gugg, { crease: true });
    had = [r1 - 0.7, y1 + 0.02];
  }
  const top = bands[3][3];
  f.lathe(gx, gz, [[15.6, top], [15.4, top - 0.7], [9.6, top - 0.6]], 64, S.gugg, { crease: true });
  // Skylight: a twelve-sided glass dome with ribs.
  f.lathe(gx, gz, [[9.6, top - 0.6], [9.3, top + 0.9], [6.8, top + 2.7], [3.2, top + 3.7], [0.05, top + 3.9]], 12, S.oculusGlass, { bays: 24 });
  f.on(Layer.Mid, () => { for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, q = (r: number, y: number): V3 => [gx + Math.cos(a) * r, y, gz + Math.sin(a) * r]; f.tube([q(9.4, top + 0.8), q(6.9, top + 2.75), q(3.2, top + 3.8), q(0.2, top + 4)], 0.13, 5, S.gugg); } });
  f.solid(gx, gz, 11.4, 11.4, 0, top + 1), f.solid(gx, gz, 14.6, 6, 6.6, top), f.solid(gx, gz, 6, 14.6, 6.6, top);
  // The long bridge at first-floor level, with rounded ends, floating over the recessed ground floor.
  f.tier(rect(26, 11.5, 0, 3), 0, 5, S.gardenGlass, { parapet: 0 });
  f.tier(rect(27, 13.5, -0.5, 3.5), 5, 9.2, S.gugg, { parapet: 1, roof: S.terrace });
  f.flat(rect(27, 13.5, -0.5, 3.5), 5, S.gugg, -1);
  // The small rotunda: two drums and a low square one.
  const sx = -17, sz = 5;
  f.lathe(sx, sz, [[9.3, 9.2], [9.3, 10], [9.9, 10.02], [9.9, 13.4], [9.2, 13.42], [9.2, 14.2], [9.9, 14.22], [9.9, 17.4], [9.2, 17.42], [0.1, 17.5]], 40, S.gugg, { crease: true });
  f.on(Layer.Mid, () => { for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; f.box(sx + Math.cos(a) * 9.32, sz + Math.sin(a) * 9.32, 0.55, 0.55, 13.45, 14.18, S.dark); } });
  f.solid(sx, sz, 7.4, 7.4, 9, 17.4);
  // The slab of offices behind: a pale stone grid.
  f.tier(rect(22, 6, -4, -19), 0, 38, S.guggTower);
};
