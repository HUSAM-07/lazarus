/**
 * Liberty herself, as a distance field: x to her left, y up from her feet, z the way she faces, metres.
 * Bartholdi's sizes: heel to top of head 33.9, head 5.3 from chin to crown, right arm 12.8, torch tip at 46.
 * Cloth is what makes her, so most of this is folds: ridges added to a plain body, running where gravity and her pose pull them.
 */
const { min, max, abs, sqrt, sin, cos, exp, atan2, PI } = Math;
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const step = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Smooth union and subtraction. */
const join = (a: number, b: number, k: number) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
};
const carve = (a: number, b: number, k: number) => -join(-a, b, k);

/** Value noise, for cloth that no two folds of are alike. */
const hash = (i: number, j: number, k: number) => {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), c = w * w * (3 - 2 * w);
  const f = (q: number) => lerp(lerp(hash(i, j, q), hash(i + 1, j, q), a), lerp(hash(i, j + 1, q), hash(i + 1, j + 1, q), a), b);
  return lerp(f(k), f(k + 1), c);
}
/** One family of folds: round backs, narrow gullies. −0.6 … 0.4, a fold per unit of t. */
const fold = (t: number) => {
  const s = sin(t * PI);
  return Math.pow(s * s + 0.012, 0.31) - 0.6;
};

/** A tapering bar. */
function cone(x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1: number) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz));
  const px = x - ax - dx * t, py = y - ay - dy * t, pz = z - az - dz * t;
  return sqrt(px * px + py * py + pz * pz) - lerp(r0, r1, t);
}
function egg(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const a = x / rx, b = y / ry, c = z / rz, k = sqrt(a * a + b * b + c * c), g = sqrt((a / rx) ** 2 + (b / ry) ** 2 + (c / rz) ** 2) || 1e-6;
  return (k * (k - 1)) / g;
}
function box(x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number) {
  const a = abs(x) - hx + r, b = abs(y) - hy + r, c = abs(z) - hz + r;
  return sqrt(max(a, 0) ** 2 + max(b, 0) ** 2 + max(c, 0) ** 2) + min(max(a, b, c), 0) - r;
}

/** Half-widths of the robed body: y, x, z, and how far its middle is forward. */
const BODY = [
  [-1, 5.7, 5.1, 0.1], [0, 5.6, 5.0, 0.1], [3, 5.15, 4.65, 0.15], [8, 4.95, 4.5, 0.25], [13, 5.0, 4.5, 0.2], [17, 5.05, 4.35, 0.05], [20, 4.75, 3.95, 0], [22.5, 4.75, 3.75, 0.1], [24.5, 4.7, 3.35, 0.05], [26, 4.2, 2.7, -0.1], [27.1, 2.7, 1.9, -0.15], [27.9, 1.35, 1.3, -0.1],
];
const at = [0, 0, 0];
function body(y: number) {
  let i = 1;
  while (i < BODY.length - 1 && BODY[i][0] < y) i++;
  const a = BODY[i - 1], b = BODY[i], t = clamp((y - a[0]) / (b[0] - a[0])), s = t * t * (3 - 2 * t) * 0.5 + t * 0.5;
  for (let j = 0; j < 3; j++) at[j] = lerp(a[j + 1], b[j + 1], s);
}

/** Her hand on the torch, elbow, shoulder; the tablet's middle and its frame. */
export const HAND = [-5.2, 38.4, 0.7] as const;
const SHOULDER = [-3.9, 25.6, 0], ELBOW = [-5.75, 31.6, -0.5];
const T_TILT = 0.2, T_TURN = 0.62, T_LEAN = -0.2;
export const TABLET = { x: 6.0, y: 21.9, z: 2.9, w: 2.07, h: 3.6, d: 0.31 } as const;
const ct = cos(T_TURN), st = sin(T_TURN), cl = cos(T_LEAN), sl = sin(T_LEAN), cr = cos(T_TILT), sr = sin(T_TILT);
/** Tablet coordinates (across, up, out of its face) to hers. */
export function fromTablet(a: number, b: number, c: number): [number, number, number] {
  const a1 = a * cr + b * sr, b1 = -a * sr + b * cr; // leaning outwards at the top
  const b2 = b1 * cl - c * sl, c2 = b1 * sl + c * cl;
  return [TABLET.x + a1 * ct + c2 * st, TABLET.y + b2, TABLET.z - a1 * st + c2 * ct];
}
function toTablet(x: number, y: number, z: number) {
  const px = x - TABLET.x, py = y - TABLET.y, pz = z - TABLET.z, a1 = px * ct - pz * st, c2 = px * st + pz * ct, b1 = py * cl + c2 * sl;
  at[0] = a1 * cr - b1 * sr;
  at[1] = a1 * sr + b1 * cr;
  at[2] = -py * sl + c2 * cl;
}

/** The diadem: its radius at a height above the middle of the skull (31.1), and its top edge at a direction whose cosine is c. */
export const DIADEM = (h: number) => 2.02 + 0.1 * (h - 0.7);
export const EDGE = (c: number) => 1.35 + 1.25 * c ** 1.4;

function head(x: number, y: number, z: number): number {
  // Middle of the skull at 31.1; she looks straight ahead.
  const hy = y - 31.1, ax = abs(x);
  let d = egg(x, hy - 0.45, z + 0.05, 1.62, 1.95, 1.95);
  // Face: long oval, strong straight nose running from the brow, heavy chin.
  d = join(d, egg(x, hy + 0.75, z - 0.42, 1.22, 1.75, 1.42), 0.5);
  d = join(d, egg(x, hy + 2.05, z - 1.18, 0.5, 0.42, 0.5), 0.45);
  d = join(d, cone(ax, hy, z, 1.0, -1.2, 0.35, 0.4, -2.0, 1.15, 0.36, 0.36), 0.4);
  if (z > 0.2 && hy < 1.6) {
    d = join(d, cone(ax, hy, z, 0.12, 0.4, 1.66, 0.95, 0.3, 1.24, 0.17, 0.12), 0.28); // brow
    d = carve(d, egg(ax - 0.58, hy - 0.02, z - 1.78, 0.42, 0.25, 0.42), 0.26); // sockets
    d = join(d, egg(ax - 0.58, hy + 0.01, z - 1.27, 0.32, 0.17, 0.24), 0.07); // eyes
    d = join(d, cone(ax, hy, z, 0.3, 0.12, 1.47, 0.62, 0.2, 1.46, 0.045, 0.06), 0.05); // upper lids
    d = join(d, cone(ax, hy, z, 0.62, 0.2, 1.46, 0.93, 0.06, 1.3, 0.06, 0.04), 0.05);
    d = join(d, cone(ax, hy, z, 0.34, -0.14, 1.46, 0.88, -0.12, 1.34, 0.03, 0.03), 0.14);
    d = join(d, cone(x, hy, z, 0, 0.4, 1.66, 0, -0.72, 2.12, 0.13, 0.18), 0.17); // nose
    d = join(d, egg(ax - 0.17, hy + 0.76, z - 1.9, 0.15, 0.12, 0.19), 0.1);
    d = join(d, egg(ax - 0.15, hy + 1.33, z - 1.7, 0.3, 0.085, 0.16), 0.09); // lips
    d = join(d, egg(x, hy + 1.53, z - 1.66, 0.32, 0.105, 0.17), 0.09);
    d = carve(d, cone(ax, hy, z, 0, -1.43, 1.9, 0.42, -1.46, 1.68, 0.03, 0.015), 0.04);
    d = join(d, egg(ax - 0.8, hy + 0.7, z - 1.0, 0.4, 0.45, 0.4), 0.4); // cheeks
  }
  // Hair: parted in the middle, combed back over the ears in waves into a knot behind.
  const back = sqrt(ax * ax + hy * hy * 0.3), wave = 0.075 * sin(back * 9 - z * 3.2 + 1.5 * sin(z * 2.3)) + 0.05 * sin(hy * 7 + z * 5);
  let hair = egg(x, hy - 0.5, z + 0.35, 1.95, 2.2, 2.02);
  hair = max(hair, -(egg(x, hy + 1.35, z - 1.75, 1.28, 2.45, 1.75))) - wave;
  hair = join(hair, egg(ax - 1.45, hy + 0.35, z + 0.25, 0.55, 0.85, 1.05) - wave, 0.35);
  hair = join(hair, egg(x, hy + 0.35, z + 2.25, 0.85, 0.95, 0.8) - wave, 0.4);
  // Two locks down onto the shoulders behind.
  hair = join(hair, cone(ax, hy, z, 1.1, -0.9, -1.1, 1.35, -3.6, -0.7, 0.42, 0.25) - wave * 0.8, 0.3);
  d = join(d, hair, 0.08);
  // Diadem: an upright band, arched from ear to ear, highest over the brow. `EDGE` is its top.
  const phi = atan2(x, z + 0.25), cf = max(cos(phi), 0), r = sqrt(x * x + (z + 0.25) ** 2);
  const band = max(abs(r - DIADEM(hy)) - 0.13, 0.62 + 0.16 * cf - hy, hy - EDGE(cf));
  return join(d, max(band, -z - 0.75), 0.05);
}

/** Distance to her surface (a little less than true where cloth folds). */
export function liberty(x: number, y: number, z: number): number {
  // Far from everything: a cheap bound.
  const rough = cone(x, y, z, 0, 0, 0, 0, 27, 0, 7.4, 6);
  if (rough > 3 && y < 27 && !(x < -2 && y > 22) && !(x > 3 && y > 13)) return rough;
  let d = 1e3;

  if (y < 29.5) {
    // --- Robe and cloak.
    body(y);
    const rx = at[0], rz = at[1], cz = at[2], px = x, pz = z - cz, ang = atan2(px, pz); // 0 in front, + to her left
    const k = sqrt((px / rx) ** 2 + (pz / rz) ** 2), g = sqrt((px / rx / rx) ** 2 + (pz / rz / rz) ** 2) || 1e-6;
    let robe = (k * (k - 1)) / g;
    if (robe < 3) {
      const R = (rx + rz) / 2, n1 = noise(ang * 2.2 + 7, y * 0.09, 1.5) - 0.5, n2 = noise(ang * 5 + 3, y * 0.16, 8.5) - 0.5;
      // Her right knee comes forward under the skirt and smooths it.
      const knee = exp(-((ang + 0.42) ** 2) / 0.09 - ((y - 9.3) / 5.2) ** 2);
      robe -= 0.85 * knee * step(18, 11, y);
      // Skirt: deep upright pleats, broad at the hem, running together under the belt.
      const skirt = step(19, 11, y), pleat = fold(ang * 4.1 + n1 * 1.5 + 0.2) * 0.62 + fold(ang * 9.7 + n2 * 1.3 + y * 0.02) * 0.24;
      robe -= skirt * pleat * (1 - 0.8 * knee) * (0.75 + 0.35 * step(9, 0, y));
      // Breast: softer folds falling from the shoulders to the belt.
      const chest = step(17.5, 20.5, y) * step(28, 25.5, y);
      robe -= chest * (0.36 * fold(ang * 4.3 + n1 * 3.2 + (y - 22) * 0.1 * Math.sign(ang)) + 0.14 * fold(ang * 9 + n2 * 4) + 0.55 * exp(-((abs(ang) - 0.47) ** 2) / 0.05 - ((y - 23.1) / 1.6) ** 2));
      // Cloak: from her left shoulder round behind, under her right arm, and across the front up to the left arm again.
      // Its lower edge climbs from the left ankle to the right hip; its folds sweep the same way.
      const s = ang * R; // metres round the body, + to her left
      const edge = 7.6 - 2.3 * sin(ang + 0.5) - 2.1 * cos(ang * 1.0 - 1.5) + 0.35 * sin(ang * 9 + 1) + (abs(ang) > 2 ? -1.6 : 0) * step(2, 2.8, abs(ang));
      const brim = 17.4 + 0.82 * max(s + 2.5, 0) * step(3.1, 1.6, abs(ang)) + (ang < 0 ? 0.25 : 0.45) * (abs(ang) > 1.5 ? (abs(ang) - 1.5) * 9 : 0);
      const lies = min(y - edge, (brim - y) * 0.8);
      if (lies > -1.2) {
        const slope = 0.62 * step(2.6, 0.5, abs(ang + 0.15)), t = (y - s * slope) / 1.55, q = (y - s * (slope + 0.18)) / 0.78;
        const front = step(2.5, 1.5, abs(ang)), sweep = fold(t + n1 * 0.9 + 0.1 * sin(s)) * 0.5 + fold(q + n2 * 1.1) * 0.17;
        const fall = fold(ang * 4.6 + n1 * 1.8 + 0.5) * 0.5 + fold(ang * 10 + n2 * 1.4) * 0.16;
        const low = step(13.5, 9, y); // lower down it hangs instead
        const cloth = robe * 0.25 + 0.75 * ((k * (k - 1)) / g - 0.62 * knee) - 0.5 - lerp(fall, lerp(sweep, fall * 0.8, low * 0.75), front) * step(-0.2, 1.4, lies);
        // The rolled upper edge.
        const roll = sqrt(((k * (k - 1)) / g - 0.45) ** 2 + ((y - brim) * 0.8) ** 2) - 0.62 - 0.12 * sin(s * 2.4 + y * 2);
        robe = join(robe, max(cloth, -lies * 0.9), 0.12);
        if (y > 14) robe = join(robe, max(roll, 15.5 - y), 0.35);
      }
      // Belt.
      robe = join(robe, max(abs(y - 18.4 + 0.25 * cos(ang)) - 0.35, (k * (k - 1)) / g - 0.12), 0.2);
    }
    robe = max(robe, -y - 0.6, y - 27.8);
    d = min(d, robe);
    // Feet in sandals from under the hem.
    if (y < 2.5) d = join(d, min(egg(x + 1.9, y - 0.35, z - 5.35, 0.95, 0.62, 1.5), egg(x - 2.2, y - 0.35, z - 5.0, 0.95, 0.62, 1.4)), 0.25);
    // The cloak's free end hangs from her left forearm.
    if (x > 2) {
      const u = z - 1.5, f = 0.22 * fold(u * 1.05 + (y - 14) * 0.05) + 0.1 * sin(y * 0.9 + u);
      const hang = box(x - 5.65 + 0.03 * (y - 14), y - 13.4, z - 1.6, 0.62, 5.4 + 0.5 * sin(u * 1.4), 2.3 - 0.06 * (y - 12), 0.5) - f;
      d = join(d, hang, 0.6);
    }
  }

  // --- Neck and head.
  if (y > 26) d = join(d, cone(x, y, z, 0, 26.4, -0.35, 0, 29.8, 0, 1.4, 1.02), 0.9);
  if (y > 25.5 && abs(x) < 4.5) d = join(d, head(x, y, z), y < 28.6 ? 0.4 : 0.12);

  // --- Right arm, straight up with the torch, and the sleeve fallen back to the shoulder.
  if (x < 0 && y > 21) {
    let arm = cone(x, y, z, SHOULDER[0], SHOULDER[1], SHOULDER[2], ELBOW[0], ELBOW[1], ELBOW[2], 1.5, 1.12);
    arm = join(arm, cone(x, y, z, ELBOW[0], ELBOW[1], ELBOW[2], HAND[0], HAND[1] - 1.1, HAND[2] - 0.1, 1.12, 0.66), 0.5);
    arm = join(arm, egg(x - ELBOW[0] - 0.05, y - 33.4, z - ELBOW[2] - 0.15, 1.12, 2.3, 1.1), 0.4);
    // Sleeve: wide, gathered in rings that sag outwards.
    const t = clamp((y - 24.5) / 7.2), cx = lerp(-3.7, -5.75, t), cz = lerp(0, -0.55, t), a = atan2(x - cx, z - cz), r = sqrt((x - cx) ** 2 + (z - cz) ** 2);
    const wide = lerp(2.35, 1.5, t) + 0.35 * exp(-(((y - 30.4) / 0.8) ** 2));
    const rings = 0.3 * fold((y + (x - cx) * 0.75) / 1.05 + 0.5 * noise(a * 1.5, y * 0.4, 3)) + 0.12 * fold(a * 2.5 + y * 0.35);
    const sleeve = max(r - wide - rings, y - 31.2 - 0.3 * sin(a * 3) - 0.4 * (cx - x), 23.6 - y);
    arm = join(arm, sleeve, 0.12);
    // Cloth hanging from the arm to the side.
    const sheet = box(x + 4.5 - 0.1 * (y - 24), y - 23.6, z + 0.35, 1.0, 3.4, 1.7, 0.8) - 0.28 * fold(z * 0.9 + x * 0.35 + y * 0.08);
    arm = join(arm, sheet, 0.8);
    // Fist: four fingers round the handle, thumb across.
    const hx = x - HAND[0], hy = y - HAND[1], hz = z - HAND[2];
    if (hx * hx + hy * hy + hz * hz < 9) {
      let fist = egg(hx, hy + 0.1, hz + 0.25, 0.72, 0.95, 0.62);
      for (let i = 0; i < 4; i++) fist = join(fist, cone(hx, hy, hz, -0.62, 0.62 - i * 0.42, 0.1, 0.42, 0.55 - i * 0.42, 0.62, 0.25, 0.2), 0.07);
      fist = join(fist, cone(hx, hy, hz, 0.62, -0.35, 0.1, 0.35, 0.72, 0.72, 0.27, 0.2), 0.08);
      arm = join(arm, fist, 0.3);
    }
    d = join(d, arm, 0.7);
  }

  // --- Left arm, bent round the tablet.
  if (x > 1 && y > 13) {
    // Sleeve to the elbow, then the forearm forward under the tablet.
    const t = clamp((26 - y) / 7.5);
    let arm = cone(x, y, z, 3.7, 25.5, -0.1, 5.5, 19.4, -0.7, 1.75, 1.6) - 0.26 * fold((y - x * 0.5) / 1.15 + noise(z, y * 0.4, 5) * 0.7) * step(0, 0.25, t);
    arm = join(arm, cone(x, y, z, 5.5, 18.9, -0.6, 6.0, 18.0, 3.1, 1.35, 0.75), 0.5);
    toTablet(x, y, z);
    const a = at[0], b = at[1], c = at[2];
    // Hand under and round the lower outer edge.
    if (abs(a) < 4 && abs(b) < 5.5 && abs(c) < 3) {
      let hand = egg(a - 0.2, b + 3.35, c + 0.15, 0.95, 0.6, 0.85);
      for (let i = 0; i < 4; i++) hand = join(hand, cone(a, b, c, -0.45 + i * 0.43, -3.7, 0.15, -0.4 + i * 0.42, -2.75 + 0.12 * (i % 3), 0.5, 0.21, 0.15), 0.05);
      arm = join(arm, hand, 0.25);
    }
    d = join(d, arm, 0.55);
    d = min(d, box(a, b, c, TABLET.w, TABLET.h, TABLET.d, 0.06));
  }
  return d;
}
