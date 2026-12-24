// The flight suit: a loose shell round the body, cut open at neck, wrists and ankles, then really dropped on the body (XPBD, small steps: Macklin et al. 2019) so that its folds are cloth's own.
// The cloth is cut larger than the body by region; the surplus is what folds.
import { extract, faceNormals, project } from "./mesh.mjs";
import { posed, PRIMS } from "./body.mjs";
import { BIND_INV, BIND_WORLD, B, blended, blendPose, skinMatrices, solve, weights } from "./skin.mjs";
import { BIND } from "../../src/person/rig.ts";
import { Vector3 } from "three";
import { noise } from "./sdf.mjs";
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bell = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));

/** Cut a mesh along f = 0, keeping f < 0: new vertices exactly on the cut. */
export function clip(m, f) {
  const n = m.pos.length / 3, v = new Float32Array(n), pos = Array.from(m.pos), out = [], made = new Map();
  for (let i = 0; i < n; i++) v[i] = f(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]) || 1e-9;
  const cut = (a, b) => {
    const key = a < b ? a * 1e7 + b : b * 1e7 + a;
    if (!made.has(key)) { const t = v[a] / (v[a] - v[b]); made.set(key, pos.length / 3); for (let k = 0; k < 3; k++) pos.push(m.pos[a * 3 + k] + (m.pos[b * 3 + k] - m.pos[a * 3 + k]) * t); }
    return made.get(key);
  };
  for (let t = 0; t < m.idx.length; t += 3) {
    let [a, b, c] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]];
    const k = (v[a] < 0) + (v[b] < 0) + (v[c] < 0);
    if (k === 3) out.push(a, b, c);
    if (k === 0 || k === 3) continue;
    const odd = k === 1; // the single vertex on its own side goes first
    while (v[a] < 0 !== odd) [a, b, c] = [b, c, a];
    if (v[b] < 0 === odd) [a, b, c] = [b, c, a];
    if (odd) out.push(a, cut(a, b), cut(a, c));
    else { const p = cut(a, b), q = cut(a, c); out.push(p, b, c, p, c, q); }
  }
  // Drop the leftovers.
  const map = new Map(), np = [], idx = out.map((i) => { if (!map.has(i)) { map.set(i, np.length / 3); np.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); } return map.get(i); });
  return { pos: Float32Array.from(np), idx: Uint32Array.from(idx) };
}
const inBone = (n) => { const e = BIND_INV[B[n]].elements; return (x, y, z) => [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
const elL = inBone("elbowL"), elR = inBone("elbowR"), hpL = inBone("hipL"), hpR = inBone("hipR"), shL = inBone("shoulderL"), shR = inBone("shoulderR");
/** The neck hole: a tilted cylinder through the shell. */
export const NECK = { y: 1.44, r: 0.072, z: 0.012 };
/** The V the zip is left open to. */
export const VEE = { y: 1.405, k: 0.4 };

export function pattern(h) {
  const body = posed(BIND_WORLD), f = body.suit;
  let m = extract(f, [-0.55, 0.04, -0.22, 0.55, 1.6, 0.24], h, { lip: 1.3 });
  project(m, f, 0.002, 4);
  const arm = (x, y, z) => { const e = x < 0 ? elL(x, y, z) : elR(x, y, z); return Math.abs(x) > 0.3 ? -e[1] : -1; };
  m = clip(m, (x, y, z) => arm(x, y, z) - 0.247); // wrist
  m = clip(m, (x, y, z) => 0.093 + 0.12 * Math.max(0, z) - y); // hem: a little lower at the heel
  m = clip(m, (x, y, z) => Math.min(NECK.r - Math.hypot(x * 0.96, z - NECK.z), y - NECK.y)); // neck
  m = clip(m, (x, y, z) => (z < 0 && y > VEE.y - 0.03 ? (y - VEE.y) * VEE.k - Math.abs(x) : -1)); // the V
  // The surface nets' uneven triangles would show as a grain in the cloth: even them out along the surface.
  const n = m.pos.length / 3, nb = Array.from({ length: n }, () => new Set()), rim = new Uint8Array(n), seen = new Map();
  for (let t = 0; t < m.idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.idx[t + k], b = m.idx[t + ((k + 1) % 3)]; nb[a].add(b); nb[b].add(a); const key = Math.min(a, b) * 1e7 + Math.max(a, b); seen.set(key, (seen.get(key) ?? 0) + 1); }
  for (const [k, c] of seen) if (c === 1) { rim[Math.floor(k / 1e7)] = 1; rim[k % 1e7] = 1; }
  for (let it = 0; it < 12; it++) {
    const q = Float32Array.from(m.pos);
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, z = 0, c = 0;
      for (const j of nb[i]) if (!rim[i] || rim[j]) (x += q[j * 3]), (y += q[j * 3 + 1]), (z += q[j * 3 + 2]), c++;
      const k = rim[i] ? 0.25 : 0.5;
      if (c) (m.pos[i * 3] += (x / c - q[i * 3]) * k), (m.pos[i * 3 + 1] += (y / c - q[i * 3 + 1]) * k), (m.pos[i * 3 + 2] += (z / c - q[i * 3 + 2]) * k);
    }
    project(m, f, 0.002, 1);
  }
  m.nor = faceNormals(m.pos, m.idx);
  m.rim = rim;
  return m;
}
/** How much longer than the body the cloth is at a point: [along the limb, round it]. */
function surplus(x, y, z) {
  const s = x < 0 ? shL(x, y, z) : shR(x, y, z), out = -s[1];
  if (Math.abs(x) > 0.2 && y > 0.7 && out > 0.03) {
    const e = x < 0 ? elL(x, y, z) : elR(x, y, z), t = -e[1];
    return [1.035 + 0.06 * bell(t, 0.0, 0.07) + 0.045 * smooth(0.06, 0.17, t), 1.035];
  }
  const h = x < 0 ? hpL(x, y, z) : hpR(x, y, z), d = -h[1];
  if (y < 0.93) return [1.025 + 0.05 * bell(d, 0.45, 0.09) + 0.05 * smooth(0.62, 0.78, d) + 0.025 * bell(d, 0.05, 0.07), 1.035];
  if (z < 0 && Math.abs(x) < 0.012) return [1.0, 1.0]; // the zip
  // Trunk: bloused over the waist tabs, easy across the back.
  return [1.03 + 0.05 * bell(y, 1.13, 0.07) + 0.03 * bell(y, 1.0, 0.05), 1.035 - 0.1 * bell(y, 1.075, 0.018)];
}
export const POSES = {
  /** Standing at ease. */
  stand: { shoulderL: [0.05, 0, -0.17], armTopL: [0.05, 0, -0.17], shoulderR: [0.05, 0, 0.17], armTopR: [0.05, 0, 0.17], elbowL: [0.3, 0, 0], elbowHalfL: [0.15, 0, 0], elbowR: [0.3, 0, 0], elbowHalfR: [0.15, 0, 0], kneeL: [-0.05, 0, 0], kneeHalfL: [-0.025, 0, 0], kneeR: [-0.05, 0, 0], kneeHalfR: [-0.025, 0, 0], hipL: [0.03, 0, -0.03], hipR: [0.03, 0, 0.03], ankleL: [0.02, 0, 0.03], ankleR: [0.02, 0, -0.03] },
  /** Sitting, arms forward: every joint near its working bend. */
  bent: { shoulderL: [0.75, 0, -0.2], armTopL: [0.75, 0, -0.2], shoulderR: [0.75, 0, 0.2], armTopR: [0.75, 0, 0.2], elbowL: [1.25, 0, 0], elbowHalfL: [0.625, 0, 0], elbowR: [1.25, 0, 0], elbowHalfR: [0.625, 0, 0], kneeL: [-1.35, 0, 0], kneeHalfL: [-0.675, 0, 0], kneeR: [-1.35, 0, 0], kneeHalfR: [-0.675, 0, 0], hipL: [1.3, 0, -0.1], hipR: [1.3, 0, 0.1], spine: [0.05, 0, 0] },
};
export const FLEX = { elbow: [0.3, 1.25], knee: [0.05, 1.35], hip: [0.03, 1.3], shoulder: [0.05, 0.75] };

/** Drop the pattern on the body while it moves from the bind pose to `target`; returns positions in that pose, then taken back to the bind pose. */
export function drape(m, w, target, { move = 1.0, settle = 1.6, sub = 14, log = "" } = {}) {
  const n = m.pos.length / 3, x = Float64Array.from(m.pos), px = Float64Array.from(m.pos), v = new Float64Array(n * 3);
  // Edges, and across each edge the opposite corners (bending).
  const E = new Map(), opp = new Map();
  for (let t = 0; t < m.idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = m.idx[t + k], b = m.idx[t + ((k + 1) % 3)], c = m.idx[t + ((k + 2) % 3)], key = Math.min(a, b) * 1e7 + Math.max(a, b);
    E.set(key, 1);
    if (opp.has(key)) opp.get(key).push(c); else opp.set(key, [c]);
  }
  const con = [];
  const rest = (a, b) => {
    const ax = m.pos[a * 3], ay = m.pos[a * 3 + 1], az = m.pos[a * 3 + 2], dx = m.pos[b * 3] - ax, dy = m.pos[b * 3 + 1] - ay, dz = m.pos[b * 3 + 2] - az, l = Math.hypot(dx, dy, dz) || 1e-9;
    const mx = ax + dx / 2, my = ay + dy / 2, mz = az + dz / 2, wob = 1 + 0.035 * noise(mx * 9 + 3, my * 9, mz * 9), [al, ar] = surplus(mx, my, mz).map((q) => 1 + (q - 1) * 1 + (wob - 1));
    // The limb's direction there.
    let u = [0, 1, 0];
    if (Math.abs(mx) > 0.2 && my > 0.7) { const e = BIND_WORLD[B[mx < 0 ? "shoulderL" : "shoulderR"]].elements; u = [e[4], e[5], e[6]]; }
    const c = (dx * u[0] + dy * u[1] + dz * u[2]) / l;
    return l * (al * c * c + ar * (1 - c * c));
  };
  for (const key of E.keys()) { const a = Math.floor(key / 1e7), b = key % 1e7; con.push([a, b, rest(a, b), 0]); }
  for (const l of opp.values()) if (l.length === 2) con.push([l[0], l[1], rest(l[0], l[1]), 1]);
  // Shuffle: a Gauss–Seidel sweep in mesh order would drift.
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = con.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [con[i], con[j]] = [con[j], con[i]]; }
  const N = con.length, ia = new Int32Array(N), ib = new Int32Array(N), L = new Float64Array(N), cp = new Float64Array(N), dt = 1 / 60 / sub;
  con.forEach(([a, b, l, k], i) => { ia[i] = a; ib[i] = b; L[i] = l; cp[i] = (k ? 0.35 : 0.002) / (dt * dt) * 1e-5; });
  // Sewn down: the ring at the neck to the shoulders' line, cuffs and hems kept round their limb by collision only.
  // Every opening is tailored to stay put (collar, cuffs, zipped ankles), and the waist tabs hold the middle up: the surplus stacks between them.
  const pin = new Uint8Array(n), waist = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const X = m.pos[i * 3], Y = m.pos[i * 3 + 1], Z = m.pos[i * 3 + 2], cuff = Math.abs(X) > 0.3 && -(X < 0 ? elL(X, Y, Z) : elR(X, Y, Z))[1] > 0.215;
    if (m.rim[i] || cuff || Y < 0.118 + 0.12 * Math.max(0, Z)) pin[i] = 1;
    else if (Math.abs(m.pos[i * 3 + 1] - 1.075) < 0.007 && Math.abs(m.pos[i * 3]) < 0.2) waist[i] = 1;
  }
  // Which volumes can ever touch a vertex: its own limb, and for sleeves also the trunk.
  const cand = Array.from({ length: n }, (_, i) => {
    const bones = [0, 1, 2, 3].filter((k) => w.wgt[i * 4 + k] > 0.02).map((k) => w.idx[i * 4 + k]), X = m.pos[i * 3];
    const isArm = bones.some((b) => [B.elbowL, B.elbowR, B.shoulderL, B.shoulderR, B.foreTwistL, B.foreTwistR, B.wristL, B.wristR, B.elbowHalfL, B.elbowHalfR].includes(b)), isLeg = bones.some((b) => [B.hipL, B.hipR, B.kneeL, B.kneeR, B.kneeHalfL, B.kneeHalfR].includes(b));
    return PRIMS.map((p, k) => k).filter((k) => {
      const b = PRIMS[k].bone, arm = /shoulder|elbow/.test(b), leg = /hip|knee|ankle/.test(b), own = b.endsWith("L") === X < 0;
      if (arm) return own && (isArm || Math.abs(X) > 0.12);
      if (leg) return isLeg && (own || Math.abs(X) < 0.05);
      return true;
    });
  });
  const steps = Math.round((move + settle) * 60), r12 = new Float64Array(12);
  const cell = 0.011, grid = new Map();
  for (let s = 0; s < steps; s++) {
    const pose0 = blendPose(BIND, target, smooth(0, move, s / 60));
    const body = posed(solve(pose0)), skin = skinMatrices(solve(pose0)), g = body.g;
    const damp = s / 60 > move ? 0.992 : 0.985;
    // Neighbours that could interpenetrate: once a step, by grid.
    const near = [];
    if (s % 2 === 0) {
      grid.clear();
      for (let i = 0; i < n; i++) { const k = (Math.floor(x[i * 3] / cell) + 200) * 1048576 + (Math.floor(x[i * 3 + 1] / cell) + 200) * 1024 + Math.floor(x[i * 3 + 2] / cell) + 200; const l = grid.get(k); l ? l.push(i) : grid.set(k, [i]); }
      for (const [k, l] of grid) for (let ox = 0; ox <= 1; ox++) for (let oy = ox ? -1 : 0; oy <= 1; oy++) for (let oz = ox || oy ? -1 : 0; oz <= 1; oz++) {
        const o = grid.get(k + ox * 1048576 + oy * 1024 + oz);
        if (o) for (const a of l) for (const b of o) { if (o === l && b <= a) continue; const dx = m.pos[a * 3] - m.pos[b * 3], dy = m.pos[a * 3 + 1] - m.pos[b * 3 + 1], dz = m.pos[a * 3 + 2] - m.pos[b * 3 + 2]; if (dx * dx + dy * dy + dz * dz > 0.0006) near.push(a, b); }
      }
    }
    for (let q = 0; q < sub; q++) {
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        px[j] = x[j]; px[j + 1] = x[j + 1]; px[j + 2] = x[j + 2];
        if (pin[i]) { // rides with the body
          blended(skin, w.idx, w.wgt, i, r12);
          const a = m.pos[j], b = m.pos[j + 1], c = m.pos[j + 2];
          for (let k = 0; k < 3; k++) x[j + k] += (r12[k * 4] * a + r12[k * 4 + 1] * b + r12[k * 4 + 2] * c + r12[k * 4 + 3] - x[j + k]) / (sub - q);
          v[j] = v[j + 1] = v[j + 2] = 0;
          continue;
        }
        v[j + 1] -= 2.6 * dt; // light: Nomex twill is stiffer than one sweep a step can make it, and would hang like silk
        if (waist[i]) {
          blended(skin, w.idx, w.wgt, i, r12);
          for (let k = 0; k < 3; k++) { const e = r12[k * 4] * m.pos[j] + r12[k * 4 + 1] * m.pos[j + 1] + r12[k * 4 + 2] * m.pos[j + 2] + r12[k * 4 + 3] - x[j + k]; x[j + k] += e * 0.03; }
        }
        x[j] += v[j] * dt; x[j + 1] += v[j + 1] * dt; x[j + 2] += v[j + 2] * dt;
      }
      for (let c = 0; c < N; c++) {
        const a = ia[c] * 3, b = ib[c] * 3, dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9, wa = pin[ia[c]] ? 0 : 1, wb = pin[ib[c]] ? 0 : 1;
        if (wa + wb === 0) continue;
        const k = (l - L[c]) / l / (wa + wb + cp[c]);
        x[a] -= dx * k * wa; x[a + 1] -= dy * k * wa; x[a + 2] -= dz * k * wa;
        x[b] += dx * k * wb; x[b + 1] += dy * k * wb; x[b + 2] += dz * k * wb;
      }
      for (let k = 0; k < near.length; k += 2) {
        const a = near[k] * 3, b = near[k + 1] * 3, dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 0.000049 || d2 < 1e-14) continue;
        const l = Math.sqrt(d2), t = ((0.007 - l) / l) * 0.35;
        if (!pin[near[k]]) (x[a] += dx * t), (x[a + 1] += dy * t), (x[a + 2] += dz * t);
        if (!pin[near[k + 1]]) (x[b] -= dx * t), (x[b + 1] -= dy * t), (x[b + 2] -= dz * t);
      }
      if (q % 2 === 1 || q === sub - 1) for (let i = 0; i < n; i++) {
        const j = i * 3, l = cand[i];
        for (let it = 0; it < 2; it++) {
          let bd = 0.0035, bk = -1;
          for (let k = 0; k < l.length; k++) { const d = body.one(l[k], x[j], x[j + 1], x[j + 2], false); if (d < bd) (bd = d), (bk = l[k]); }
          if (bk < 0) break;
          body.one(bk, x[j], x[j + 1], x[j + 2], true);
          const push = Math.min(0.0035 - bd, 0.02);
          x[j] += g[0] * push; x[j + 1] += g[1] * push; x[j + 2] += g[2] * push;
          // Rub against the skin.
          const mx = x[j] - px[j], my = x[j + 1] - px[j + 1], mz = x[j + 2] - px[j + 2], mn = mx * g[0] + my * g[1] + mz * g[2], f = s / 60 > move ? 0.35 : 0.12;
          x[j] -= (mx - g[0] * mn) * f; x[j + 1] -= (my - g[1] * mn) * f; x[j + 2] -= (mz - g[2] * mn) * f;
        }
      }
      for (let i = 0; i < n * 3; i++) v[i] = Math.max(-3, Math.min(3, (x[i] - px[i]) / dt)) * (1 - (1 - damp) );
    }
    if (log && s % 30 === 0) console.log(log, s, "/", steps);
  }
  // Back to the bind pose through the blended bones.
  const skin = skinMatrices(solve(target)), back = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    blended(skin, w.idx, w.wgt, i, r12);
    const [a, b, c, tx, d, e, f, ty, g, h, k, tz] = r12, X = x[i * 3] - tx, Y = x[i * 3 + 1] - ty, Z = x[i * 3 + 2] - tz;
    const A = e * k - f * h, D = f * g - d * k, G = d * h - e * g, det = a * A + b * D + c * G;
    back[i * 3] = (A * X + (c * h - b * k) * Y + (b * f - c * e) * Z) / det;
    back[i * 3 + 1] = (D * X + (a * k - c * g) * Y + (c * d - a * f) * Z) / det;
    back[i * 3 + 2] = (G * X + (b * g - a * h) * Y + (a * e - b * d) * Z) / det;
  }
  return { posed: Float32Array.from(x), bind: back };
}
export { weights };
