// The head and neck, in millimetres: x to the side, y up from the pupils' level, z forward from the ear canals.
// Proportions: a man's averages after Farkas (head 197 × 153, face 139 wide, nasion–chin 122, mouth 53, nose 35 wide, pupils 63 apart), a little off them so he is somebody.
import { abs, clamp, cone, curve, dab, ell, exp, hypot3, max, min, mix, noise, smooth, sqrt, sub, tube, uni, both } from "./sdf.mjs";

export const EYE = { x: 31.5, y: 0, z: 72.6, r: 12.6 };
/** Lid edges across the eye, t = 0 at the inner corner, 1 at the outer. */
export const FISSURE = { x0: 17.2, x1: 45.6 };
const lidU = curve([[0, -2.4], [0.1, -0.2], [0.28, 2.9], [0.48, 3.9], [0.7, 3.3], [0.9, 1.4], [1, 0.4]]);
const lidL = curve([[0, -2.4], [0.1, -3.2], [0.35, -4.7], [0.62, -5.2], [0.85, -3.3], [1, 0.4]]);
/** Height of the open eye's edges at x (already |x|): [upper, lower]; crossed over outside the corners. */
export function lids(X) {
  const t = (X - FISSURE.x0) / (FISSURE.x1 - FISSURE.x0);
  return t < 0 ? [-2.4 + t * 14, -2.4 - t * 14] : t > 1 ? [0.4 - (t - 1) * 14, 0.4 + (t - 1) * 14] : [lidU(t), lidL(t)];
}
/** Where the lips meet: a shallow M, the corners a touch low. */
export const mouthY = (X) => -72.2 + 0.9 * exp(-((X / 4.2) ** 2)) * -1 + 0.55 * exp(-(((X - 8) / 6) ** 2)) - 0.7 * smooth(14, 27, X);

// ---- the ear, in its own plane: u back, v up, w out from the head
const RIM = tube([[7, -1, 1.5, 1.6], [4, 5, 2.4, 2.0], [3.5, 15, 3.2, 2.3], [8, 25, 4, 2.5], [17, 30, 5, 2.7], [26, 25.5, 6.4, 2.7], [30.5, 14, 7.4, 2.5], [30, 2, 7, 2.2], [26, -10, 5.4, 2.0], [20.5, -19, 3.4, 2.0]]);
const ANTI = tube([[13.5, 21, 2.6, 1.6], [18.5, 14, 4.4, 2.3], [21.5, 5, 5.6, 2.7], [20.5, -5, 5, 2.6], [15.5, -12.5, 3.6, 2.5], [11.5, -13.5, 3.4, 2.2]]);
const CRUS = tube([[9.5, 13.5, 1.6, 1.3], [14, 14.5, 2.8, 1.6], [18.5, 13.5, 4.2, 1.9]]);
function ear(X, y, z) {
  // Where it sits: tilted back 14°, standing 24° off the skull.
  let u = -(z + 4), v = y + 19, w = X - 70.5;
  if (u < -14 || u > 52 || abs(v) > 46 || w < -22 || w > 30) return 30;
  const c = 0.971, s = 0.238;
  const u1 = u * c - v * s, v1 = v * c + u * s;
  const cf = 0.958, sf = 0.287;
  u = u1 * cf + w * sf; w = -u1 * sf + w * cf; v = v1;
  if (u < -12 || u > 42 || abs(v) > 40 || abs(w) > 20) return 14;
  // The plate the folds stand on, dished: the concha drops towards the canal.
  const plate = both(ell(u, v, w, 15.5, 5, 3.4, 16.5, 27, 60), abs(w - (1.2 + u * 0.16)) - 1.5, 2);
  let d = uni(plate, ell(u, v, w, 12.5, -3, -1.5, 11.5, 13, 7.5), 3);
  d = uni(d, RIM(u, v, w), 1.6);
  d = uni(d, ANTI(u, v, w), 3.0);
  d = uni(d, CRUS(u, v, w), 2.4);
  d = uni(d, ell(u, v, w, 13, -21, 2.4, 6.8, 8.2, 2.9), 6); // lobe
  d = sub(d, ell(u, v, w, 12.8, -2.6, 4.6, 7.4, 9.4, 7.4), 2.6); // concha
  d = uni(d, ell(u, v, w, 2.6, -3.5, 3.6, 3.0, 5.2, 2.6), 3); // tragus
  d = uni(d, cone(u, v, w, 3, 3.4, 1.8, 14, 1.4, -1.6, 1.8, 1.4), 3); // root of the helix
  d = sub(d, ell(u, v, w, 6.5, -5, -1, 3, 3.4, 7), 1.6); // canal
  return d;
}

const DORSUM = tube([[0, 9, 84.5, 9.4], [0, -2, 86.6, 7.6], [0, -14, 93.2, 7.6], [0, -25, 101, 7.4], [0, -33, 107.4, 7.2]]);
const ZYGO = tube([[38, -30, 67, 12], [47.5, -28.5, 57, 12], [54, -25.5, 40, 9.5], [59, -21, 20, 9], [61, -18, 0, 9]]);
const JAW = tube([[52, -34, 4, 12], [45, -58, 6, 12.5], [39.5, -75, 14, 12.8], [31, -89.5, 38, 12.8], [19.5, -100, 65, 13], [8, -104.4, 80.5, 14.2], [0, -104.8, 82.2, 14.5]]);
const BROW = tube([[0, 14, 90.5, 8.4], [12, 16, 90.4, 8.6], [27, 18, 84.5, 8.4], [40, 16.5, 74, 8], [48.5, 9.5, 62, 8]]);
const LIPU = tube([[0, -68.9, 98.9, 4.6], [5, -68.4, 99.0, 4.8], [13, -69.5, 95.9, 4.3], [21, -71.6, 89.8, 3.2], [27, -73.6, 82.6, 1.6]]);
const LIPL = tube([[0, -77.4, 97.3, 5.5], [8, -77.3, 96.7, 5.5], [16, -76.6, 92.8, 4.7], [23, -74.9, 86.7, 2.8], [27, -73.9, 82.3, 1.5]]);
const SCM = tube([[57, -40, -14, 8], [49, -80, -12, 9.5], [37, -126, 3, 9.5], [21, -168, 18, 8], [9, -196, 25, 6]]);

/** The bare head: every form in the order a sculptor would lay it down. */
export function head(x, y, z) {
  // Nobody is symmetrical: the nose a hair to one side, one brow and one mouth corner higher.
  const near = smooth(20, 80, z), lean = clamp(x / 60, -1, 1);
  y -= near * (0.7 * lean * exp(-(((y - 14) / 18) ** 2)) - 0.6 * lean * exp(-(((y + 74) / 14) ** 2)));
  x -= near * 0.8 * exp(-(((y + 36) / 24) ** 2));
  const X = sqrt(x * x + 2) ;

  // Skull: brain case, forehead, back of the head, filled sides.
  let d = ell(X, y, z, 0, 31, -16, 76.5, 82, 80);
  d = uni(d, ell(X, y, z, 0, 27, 25, 60, 80, 69), 26);
  d = uni(d, ell(X, y, z, 0, 10, -45, 60, 62, 51.5), 26);
  // Face: upper jaw, cheekbones and arch, lower jaw, chin.
  let f = ell(X, y, z, 0, -42, 44, 45, 50, 46);
  f = uni(f, ell(X, y, z, 0, -71, 61, 33.5, 28, 38), 14); // over the teeth
  f = uni(f, JAW(X, y, z), 26);
  f = uni(f, ell(X, y, z, 0, -80, 34, 36, 27, 42), 20); // floor of the mouth
  f = uni(f, ell(X, y, z, 37, -51, 43, 20.5, 31, 29), 25); // cheek
  f = uni(f, ell(X, y, z, 45, -50, 19, 14, 31, 20), 20); // masseter
  f = uni(f, ZYGO(X, y, z), 27);
  d = uni(d, f, 23);
  d = uni(d, BROW(X, y, z), 12);

  // Sockets: the eye sits deep under the brow, shallower at the outer rim.
  d = sub(d, ell(X, y, z, 32, 0.5, 90, 17.5, 10.6, 12), 10);
  d = sub(d, ell(X, y, z, 15.5, 0, 99.5, 6, 8.5, 9.5), 14); // beside the root of the nose
  // Temples, hollow of the cheek.
  d += 2.6 * dab(X, y, z, 66, 22, 42, 15, 20, 20);
  d += 0.7 * dab(X, y, z, 50, -58, 52, 15, 15, 20);
  // Frontal eminences and the flat above the brows.
  d -= 1.0 * dab(X, y, z, 27, 46, 88, 17, 15, 20);
  d += 0.9 * dab(X, y, z, 0, 29, 96, 26, 7, 16);

  // Neck: column, windpipe, sternomastoids, nape.
  if (y < -20) {
    let n = cone(X, y, z, 0, -60, -16, 0, -215, -24, 49, 56);
        n = uni(n, cone(X, y, z, 0, -118, 24, 0, -200, 14, 17, 17), 22);
    n = uni(n, ell(X, y, z, 0, -147, 33, 9.5, 12, 11.5), 9); // Adam's apple
    n = uni(n, SCM(X, y, z), 9);
    n = uni(n, cone(X, y, z, 20, -40, -60, 30, -190, -54, 18, 24), 26); // splenius, trapezius
    n = uni(n, cone(X, y, z, 0, -45, -61, 0, -190, -53, 15, 22), 20); // the ligament between them: a shallow furrow, not a cleft
    n = uni(n, cone(X, y, z, 34, -160, -46, 120, -222, -30, 18, 26), 34);
    d = uni(d, n, 19);
    d += 2.2 * dab(X, y, z, 14, -196, 34, 10, 14, 14); // pit of the neck
  }

  // Nose: bridge, ball, wings, partition, nostrils.
  let n = DORSUM(X, y, z);
  n = uni(n, cone(X, y, z, 5, -8, 84, 8.5, -36, 92, 8, 9.5), 10); // side walls
  n = uni(n, ell(X, y, z, 0, -37.6, 110.6, 8.4, 7.8, 10.2), 6);
  n = uni(n, ell(X, y, z, 4.6, -38.2, 111.8, 5.2, 5.6, 7.2), 4);
  n = uni(n, ell(X, y, z, 12.2, -42.2, 100.4, 4.9, 6.4, 9.6), 6.5);
  n = uni(n, cone(X, y, z, 0, -43.4, 112.4, 0, -48.6, 98, 3.0, 4.4), 3.6);
  d = uni(d, n, 11);
  d += 1.45 * dab(X, y, z, 18, -40.5, 95.5, 3.6, 8, 8); // groove behind the wing
  d = sub(d, ell(X, y + (z - 104) * 0.25, z, 6.6 + (z - 104) * -0.12, -47.2, 104.4, 3.2, 5.2, 6.6), 1.6);

  // Fold from nose to mouth corner, hollow under the eye, groove above the chin.
  const nf = cone(X, y, z, 19, -45, 95, 31, -68, 84, 1, 1);
  d += 0.95 * exp(-((nf / 5.0) ** 2) * (nf > 0 ? 1 : 1)) * smooth(-80, -62, y);
  d -= 1.1 * dab(X, y, z, 34, -50, 82, 12, 13, 16);
  const tt = cone(X, y, z, 17, -8, 88, 34, -18.5, 82, 1, 1);
  d += 0.55 * exp(-((tt / 5) ** 2));

  // Mouth.
  if (abs(y + 74) < 34 && z > 50 && X < 44) {
    d += 1.6 * dab(X, y, z, 0, -58, 103, 3.3, 8, 9); // philtrum, and the two ridges down to the cupid's bow
    d -= 0.95 * dab(X, y, z, 5.8, -59, 102, 2.5, 8, 9);
    const line = mouthY(X), l = uni(max(LIPU(X, y, z), line - 1 - y), max(LIPL(X, y, z), y - line - 1), 2.6);
    d = uni(d, l, 7);
    // The red's edge: a fine rim, then the lip falls away.
    d += 1.0 * dab(X, y, z, 0, -90.5, 96, 15, 5, 10); // under the lower lip
    d += 0.55 * dab(X, y, z, 29, -74.4, 84, 4.2, 4.4, 7); // corners
    d -= 0.9 * dab(X, y, z, 32.5, -76, 80, 5, 9, 9);
    const g = y - line, open = 1 - smooth(23.5, 28.5, X);
    d += 1.7 * open * exp(-((g / (g > 0 ? 1.7 : 1.2)) ** 2)); // lips roll in to where they touch: a valley, not a slit
  }

  // Eyes: lids wrapped round the ball, cut open between their edges.
  const ex = X - EYE.x, ey = y - EYE.y, ez = z - EYE.z, er = hypot3(ex, ey, ez);
  if (er < 34) {
    const [u, l] = lids(X), lid = er - (EYE.r + 1.75 + 0.35 * smooth(-1, 6, ey));
    // A lid is skin over the ball down to the crease; past that the socket takes over.
    d = uni(d, both(lid, ell(X, y, z, 31.8, -0.6, 78, 18, 12.6, 14), 3), mix(8.5, 4.6, smooth(-4, 3, ey)));
    // Crease of the upper lid, a finger's width over the edge; a fainter one below.
    const cu = y - (u + 6.3 - 1.3 * smooth(38, 48, X)), across = smooth(15, 21, X) * (1 - smooth(46, 52, X)) * smooth(74, 80, z);
    d += 0.9 * across * exp(-((cu / 1.35) ** 2));
    d -= 1.1 * across * exp(-(((cu - 4.0) / 2.9) ** 2)); // the fold hanging over it
    const cl = y - (l - 5.4 - 1.2 * smooth(24, 40, X));
    d += 0.3 * across * exp(-((cl / 2) ** 2));
    d -= 0.5 * across * exp(-(((y - (l - 2.4)) / 1.5) ** 2)); // the muscle just under the lashes
    // The opening: only in front of the ball's middle, so the corners keep their flesh.
    const gap = max(l - y, y - u) * 0.8, deep = 79.4 - 5.6 * smooth(24, 30, X) - 4.0 * smooth(36, 45, X);
    d = sub(d, max(gap, deep - z), 0.35); // a square edge: the lid's own thickness, 1.8 mm, shows
    d = max(d, -max(er - (EYE.r + 0.12), gap - 3.5));
  }
  const e = ear(X, y, z);
  if (e < 25) d = uni(d, e, 3.2);
  return d;
}

/** Colour and hair masks at a surface point: each 0..1. */
export function masks(x, y, z) {
  const X = abs(x), line = mouthY(X);
  // Vermilion border: the cupid's bow above, a full curve below.
  const top = line + 7.2 - 1.2 * exp(-((X / 2.6) ** 2)) + 0.6 * exp(-(((X - 5.4) / 3) ** 2)) - 7.8 * (X / 28) ** 1.7;
  const bot = line - 9.6 * sqrt(max(0, 1 - (X / 28) ** 2));
  const lip = z > 70 && X < 28.5 && y > -96 && y < -56 ? smooth(-1.9, 2.4, min(top - y, y - bot)) : 0;
  // Beard: jaw, chin, upper lip, down to the throat; not on the cheeks' tops, thin at the front of the lip and under it.
  const cheekLine = mix(-56, -30, smooth(24, 68, X)), jawIn = 1 - smooth(-17, 9, y - cheekLine - 6 * noise(x * 0.1, y * 0.1, z * 0.1));
  const throat = smooth(-152, -122, y), back = smooth(-6, 12, z);
  let beard = jawIn * throat * back * (1 - lip);
  beard *= 1 - 0.75 * dab(X, y, 0, 0, -58, 0, 4, 7, 1) - 0.5 * dab(X, y, 0, 13, -86, 0, 6, 7, 1);
  beard *= 1 - smooth(-60, -47, y + 0.12 * X) * (1 - smooth(34, 50, X));
  beard = clamp(beard * (0.85 + 0.35 * noise(x * 0.09, y * 0.09, z * 0.09)), 0, 1);
  const scalpEdge = hairline(x, y, z);
  const scalp = smooth(-5, 9, scalpEdge + 3 * noise(x * 0.25, y * 0.25, z * 0.25));
  const red = clamp(
    0.8 * dab(X, y, z, 40, -34, 78, 17, 14, 30) + 0.6 * dab(X, y, z, 0, -40, 114, 13, 9, 16) + 0.7 * dab(X, y, z, 13, -43, 102, 6, 7, 10) + 0.8 * smooth(66, 80, X) * dab(0, y, z, 0, -16, -14, 1, 34, 26) +
    0.35 * dab(X, y, z, 0, -106, 90, 14, 10, 20) + 0.25 * dab(X, y, z, 0, 40, 94, 40, 24, 30), 0, 1);
  const er = hypot3(X - EYE.x, y, z - EYE.z), lidDark = z > 70 ? smooth(25, 15, er) * (0.55 + 0.45 * smooth(6, -10, y)) + 0.5 * dab(X, y, z, 18, -3, 86, 7, 8, 12) : 0;
  // Under the brows the skin is shaded by the hair's roots.
  const bu = clamp((X - 11.5) / 41, 0, 1), bm = 14.6 + 5.0 * Math.sin(min(1, bu * 1.18) * Math.PI * 0.62) - 6.6 * smooth(0.62, 1, bu), brow = z > 55 ? 0.34 * smooth(mix(5.6, 2.4, bu), mix(2.2, 0.6, bu), abs(y - bm)) * smooth(9, 17, X) * smooth(54, 46, X) : 0;
  // The lids' own edges: bare, pink and wet.
  const [hu, hl] = lids(X), rim = z > 70 && er < EYE.r + 2.6 && X > 18 && X < 46 ? 0.6 * smooth(1.3, 0.4, min(abs(y - hu), abs(y - hl))) : 0;
  return { lip, beard, scalp, red, brow, lid: clamp(lidDark, 0, 1), caruncle: max(rim, X < 21.5 && abs(y + 2) < 4 && z > 72 && er < 15.5 ? smooth(20.6, 18.6, X) : 0) };
}
/** The hairline, unrolled round the head: [angle from straight ahead (rad), height]. Receding a little at the temples, sideburns to mid-ear, over and behind the ear, a straight nape. */
const EDGE = [[-0.3, 69], [0, 65], [0.29, 69], [0.52, 76], [0.66, 72], [0.8, 52], [0.9, 38], [1.02, 18], [1.12, 0], [1.17, -28], [1.37, -31], [1.4, -6], [1.44, 10], [1.58, 20], [1.76, 18], [1.9, 4], [1.98, -16], [2.06, -40], [2.3, -60], [2.6, -68], [3.45, -70], [3.45, 220], [-0.3, 220]].map(([a, y]) => [a * 80, y]);
/** Millimetres inside the hairline (negative: bare skin). */
export function hairline(x, y, z) {
  const px = Math.atan2(abs(x), z + 5) * 80;
  let d = 1e18, inside = false;
  for (let i = 0, j = EDGE.length - 1; i < EDGE.length; j = i++) {
    const [ax, ay] = EDGE[j], [bx, by] = EDGE[i], ex = bx - ax, ey = by - ay, wx = px - ax, wy = y - ay, t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    d = min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
    if (ay > y !== by > y && px < (ex * (y - ay)) / ey + ax) inside = !inside;
  }
  // The crown is a cap, not a chart: well inside there.
  return max(inside ? sqrt(d) : -sqrt(d), min(y - 84, 60));
}
