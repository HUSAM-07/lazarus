// A right hand in its own frame, millimetres: wrist at the origin, fingers down −y, palm towards −x, thumb forward −z. Relaxed, a little open.
import { abs, clamp, cone, dab, ell, exp, max, min, smooth, sub, tube, uni, both } from "./sdf.mjs";
/** Joints: each finger's knuckle, middle joint, last joint, tip. Lengths for a 190 mm hand. */
export const FINGERS = {
  index: [[1.5, -89, -25.5], [0.5, -132, -28.5], [-1.5, -157, -29.6], [-3.5, -180, -30]],
  middle: [[3, -92, -3.5], [2.4, -138, -3.8], [0, -167, -3.8], [-2.5, -191, -3.6]],
  ring: [[2, -87, 16.5], [1.4, -129.5, 19], [-1, -156.5, 20.2], [-3.5, -180, 20.8]],
  little: [[-0.5, -78, 34], [-1.5, -110.5, 39.5], [-3.5, -130, 42.2], [-5.5, -150, 44.4]],
  thumb: [[-9, -22, -27], [-17, -62, -47.5], [-20.5, -93, -58], [-22, -119, -63.5]],
};
export const R = { index: [10.4, 9.0, 7.9, 6.4], middle: [10.6, 9.2, 8.1, 6.6], ring: [10.0, 8.6, 7.6, 6.2], little: [8.8, 7.4, 6.6, 5.4], thumb: [13.5, 11.2, 9.9, 7.4] };
export const T = Object.fromEntries(Object.keys(FINGERS).map((f) => {
  const j = FINGERS[f], r = R[f], m = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // Fingers are waisted between the joints and pad out again on the palm side.
  return [f, tube([[...j[0], r[0]], [...m(j[0], j[1], 0.5), (r[0] + r[1]) / 2 - 0.5], [...j[1], r[1]], [...m(j[1], j[2], 0.5), (r[1] + r[2]) / 2 - 0.55], [...j[2], r[2]], [...m(j[2], j[3], 0.55), r[2] - 0.15], [...m(j[2], j[3], 0.86), r[3]]], 4)];
}));
/** Out of the back of each finger, for nails and knuckles. */
const backOf = { index: [1, 0, 0], middle: [1, 0, 0], ring: [1, 0, 0], little: [1, 0, 0], thumb: [0.55, 0.12, -0.83] };
export const nails = [];
for (const f of Object.keys(FINGERS)) {
  const a = FINGERS[f][2], b = FINGERS[f][3], n = backOf[f], l = Math.hypot(...b.map((v, i) => v - a[i])), d = b.map((v, i) => (v - a[i]) / l);
  const k = n[0] * d[0] + n[1] * d[1] + n[2] * d[2], u = n.map((v, i) => v - k * d[i]), ul = Math.hypot(...u), up = u.map((v) => v / ul);
  const side = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]], r = R[f][3];
  nails.push({ c: a.map((v, i) => v + d[i] * l * 0.72 + up[i] * r * 0.86), d, up, side, w: r * 0.82, h: l * 0.27, r });
}
export function hand(x, y, z) {
  if (y > 40) return max(ell(x, 0, z, 0, 0, 2, 19, 1e6, 27), -1e9);
  // Forearm end and wrist, flat side to side.
  let d = both(ell(x, y, z, 0, 20, 2, 20, 90, 27.5), y - 60, 4);
  d = uni(d, ell(x, y, z, 1, -18, 2, 17.5, 40, 27), 16);
  // Palm: four metacarpals fanned out, the pads of thumb and little finger, a hollow between.
  d = uni(d, cone(x, y, z, 1, -20, -12, 2, -86, -24, 15, 11), 14);
  d = uni(d, cone(x, y, z, 2, -20, -2, 3, -88, -3, 15.5, 11.2), 12);
  d = uni(d, cone(x, y, z, 1.5, -20, 8, 2, -84, 15, 15, 10.6), 12);
  d = uni(d, cone(x, y, z, 0, -18, 14, -0.5, -76, 32, 14, 9.6), 12);
  d = uni(d, ell(x, y, z, -13, -42, -23, 12, 27, 16), 12);
  d = uni(d, ell(x, y, z, -10, -44, 24, 10, 30, 12), 12);
  d = uni(d, ell(x, y, z, -7, -82, 3, 8.5, 9, 31), 9);
  d += 2.4 * dab(x, y, z, -18, -58, 3, 9, 17, 11);
  d = uni(d, T.thumb(x, y, z), 8);
  // Web between thumb and index.
  d = uni(d, cone(x, y, z, -9, -50, -34, -3, -66, -30, 7, 7), 12);
  let f = 1e9;
  for (const k of ["index", "middle", "ring", "little"]) f = uni(f, T[k](x, y, z), 1.2);
  d = uni(d, f, 5);
  // Knuckles, joints and the skin folded over them, tendons, creases of the palm.
  for (const k in FINGERS) {
    const j = FINGERS[k], n = backOf[k], r = R[k];
    if (k !== "thumb") d -= 1.5 * dab(x, y, z, j[0][0] + n[0] * 9, j[0][1] + 3, j[0][2], 7, 7, 6);
    for (const i of [1, 2]) {
      const cx = j[i][0] + n[0] * r[i], cy = j[i][1], cz = j[i][2] + n[2] * r[i], q = dab(x, y, z, cx, cy, cz, 5, 7, 6);
      if (q > 0.01) d += q * (-0.8 + 0.16 * Math.cos((y - cy) * 1.9));
      // Flexion crease on the palm side.
      d += 0.5 * exp(-(((y - cy) / 1.0) ** 2)) * dab(x, 0, z, j[i][0] - n[0] * r[i], 0, j[i][2] - n[2] * r[i], 6, 1, 8) * (abs(y - cy) < 6 ? 1 : 0);
    }
  }
  for (const [z0, z1] of [[-6, -23], [0, -3], [7, 14], [12, 30]]) {
    const t = clamp((y + 24) / -58, 0, 1), zz = z0 + (z1 - z0) * t;
    d -= 0.45 * exp(-(((z - zz) / 2.6) ** 2)) * smooth(0, 6, x) * smooth(-90, -76, y) * smooth(-16, -34, y);
  }
  const crease = (a) => { const t = tubeAt(a, x, y, z); return 0.8 * exp(-((t / 1.3) ** 2)); };
  d += crease(LIFE) + crease(HEAD);
  // Nails: a plate let into the skin, its free edge just past the tip.
  for (const n of nails) {
    const px = x - n.c[0], py = y - n.c[1], pz = z - n.c[2], l = px * n.d[0] + py * n.d[1] + pz * n.d[2], w = px * n.side[0] + py * n.side[1] + pz * n.side[2], u = px * n.up[0] + py * n.up[1] + pz * n.up[2];
    if (abs(l) > 14 || abs(w) > 11 || abs(u) > 7) continue;
    const m = both(abs(w) - n.w, abs(l) - n.h * (l < 0 ? 1 - 0.18 * (w / n.w) ** 2 : 1.12 - 0.15 * (w / n.w) ** 2), 2.5);
    // The nail's bed is convex across its width. Sink it slightly into the
    // cuticle, leaving the free edge separated from the fingertip pad.
    d += 0.47 * exp(-((m / 0.72) ** 2)) * smooth(-5, 0, u);
    if (m < 0) {
      const plate = 0.68 - 0.78 * (w / n.w) ** 2 - 0.11 * (l / n.h) ** 2;
      d = max(d, u - plate);
    }
  }
  return d;
}
const LIFE = tube([[-19, -70, -26, 0], [-23, -62, -8, 0], [-22, -40, 0, 0], [-18, -20, -4, 0]]), HEAD = tube([[-17, -76, -28, 0], [-18, -74, -4, 0], [-18, -66, 26, 0]]);
const tubeAt = (t, x, y, z) => (x < -4 ? t(x, y, z) : 99);
export function handMasks(x, y, z) {
  let nail = 0, edge = 0, red = 0, creases = 0;
  for (const n of nails) {
    const px = x - n.c[0], py = y - n.c[1], pz = z - n.c[2], l = px * n.d[0] + py * n.d[1] + pz * n.d[2], w = px * n.side[0] + py * n.side[1] + pz * n.side[2], u = px * n.up[0] + py * n.up[1] + pz * n.up[2];
    if (u > -3 && abs(l) < 14 && abs(w) < 11) {
      const mask = smooth(0.6, -0.55, both(abs(w) - n.w, abs(l) - n.h * 1.05, 2.5));
      nail = max(nail, mask);
      edge = max(edge, mask * smooth(n.h * 0.73, n.h * 0.98, l + 0.12 * w * w / n.w));
    }
  }
  const palm = smooth(-5, -16, x) * smooth(0, -29, y);
  for (const k in FINGERS) {
    const joints = FINGERS[k], n = backOf[k];
    for (const i of [0, 1, 2]) {
      const j = joints[i], r = R[k][i];
      red = max(red, 0.7 * dab(x, y, z, ...j, 14, 9, 12));
      if (i > 0) {
        const mid = dab(x, y, z, j[0] + n[0] * r, j[1] + 1.2, j[2] + n[2] * r, 5.4, 1.3, 6.7);
        const second = dab(x, y, z, j[0] + n[0] * r, j[1] - 1.7, j[2] + n[2] * r, 5.4, 1.1, 5.6);
        creases = max(creases, mid * .8, second * .48);
      }
    }
  }
  creases = max(creases, palm * exp(-((tubeAt(LIFE, x, y, z) / 1.6) ** 2)), palm * exp(-((tubeAt(HEAD, x, y, z) / 1.7) ** 2)));
  red = max(red, 0.55 * palm, 0.57 * smooth(-145, -176, y));
  // Reuse the head-only channels on hand vertices for the edge, creases and palmar skin.
  return { nail, lip: edge, beard: creases, scalp: palm, red: clamp(red, 0, 1) };
}
