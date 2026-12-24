// Sculpts the pilot and writes public/person.bin (docs/earth/person.md says how he is made).
//   node scripts/build-person.mjs [--fast] [--only skin|outfit|hair]     ~1–2 minutes; --fast: coarse, for a look
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Vector3 } from "three";
import { HEAD_AT } from "../src/person/rig.ts";
import { boot, bootPart } from "./person/boot.mjs";
import { bvh, openness } from "./person/bvh.mjs";
import { drape, FLEX, pattern, POSES } from "./person/cloth.mjs";
import { FINGERS, hand, handMasks, R as FR, T as FT } from "./person/hand.mjs";
import { EYE, FISSURE, head, lids, masks } from "./person/head.mjs";
import { brows, comb } from "./person/hair.mjs";
import { compact, extract, faceNormals, grad, project, simplify } from "./person/mesh.mjs";
import { dress, MAT, ownNormals, Piece } from "./person/outfit.mjs";
import { octa, Pack } from "./person/pack.mjs";
import { smooth } from "./person/sdf.mjs";
import { B, BIND_INV, BIND_WORLD, blended, skinMatrices, solve, weigh, weights } from "./person/skin.mjs";
import { hairline } from "./person/head.mjs";

const fast = process.argv.includes("--fast"), here = new URL(".", import.meta.url).pathname, out = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? join(here, "../public/person.bin");
const cacheDir = join(tmpdir(), "person-build"); mkdirSync(cacheDir, { recursive: true });
let t0 = Date.now(); const lap = (s) => { console.log(String(Date.now() - t0).padStart(6), "ms", s); t0 = Date.now(); };
/** Slow steps are kept until the files they depend on change. */
const cached = (name, files, make) => {
  const h = createHash("sha1"); h.update(name + fast); for (const f of files) h.update(readFileSync(join(here, f)));
  const file = join(cacheDir, `${name}-${h.digest("hex").slice(0, 12)}.json`);
  if (existsSync(file)) { const o = JSON.parse(readFileSync(file, "utf8")); return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k.startsWith("idx") ? Uint32Array.from(v) : Float32Array.from(v)])); }
  const o = make(); writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.from(v)])))); return o;
};
const M = new Vector3();

// ------------------------------------------------------------------ skin: head and hands
const toRoot = (x, y, z) => [-x / 1000, HEAD_AT.y + y / 1000, HEAD_AT.z - z / 1000];
function headPart() {
  // Below the collar the neck ends in a stump: its shoulders would come through the suit.
  const bust = (x, y, z) => { const d = head(x, y, z); return y > -150 ? d : Math.max(d, Math.hypot(x, z + 10) - 72 + (y > -165 ? (y + 165) * -2 : 0)); };
  const m = extract(bust, [-96, -206, -112, 96, 122, 130], fast ? 1.3 : 0.72); project(m, bust, 0.3, 3);
  lap(`head ${m.pos.length / 3}`);
  const n = m.pos.length / 3, attr = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    const p = m.pos.subarray(i * 3, i * 3 + 3), k = masks(...p);
    // Detail is wanted round the eyes, mouth, nose and ears.
    const near = Math.max(smooth(26, 14, Math.hypot(Math.abs(p[0]) - EYE.x, p[1], p[2] - 82)), smooth(34, 20, Math.hypot(p[0], p[1] + 72, p[2] - 92)));
    attr.set([m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2], k.lip, k.beard, k.scalp, k.lid, near * 2 * m.nor[i * 3 + 1], near * 2 * m.nor[i * 3 + 2]], i * 9);
  }
  const W = [0.5, 0.5, 0.5, 0.5, 0.3, 0.7, 0.4, 0.5, 0.5]; // hair's shade counts for much: a long triangle from brow to temple would draw a line across bare skin
  const idx0 = simplify(m, 44000, { attr, weights: W, error: 0.02 }), idx1 = simplify(m, 2600, { attr, weights: W.map((w) => w * 0.25), error: 0.2 });
  return { pos: m.pos, nor: m.nor, idx0, idx1 };
}
function handPart() {
  const m = extract(hand, [-45, -205, -85, 40, 27, 65], fast ? 1.5 : 0.95); project(m, hand, 0.3, 3);
  const k = m.pos.length / 3, attr = new Float32Array(k * 4);
  for (let i = 0; i < k; i++) attr.set([m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2], handMasks(...m.pos.subarray(i * 3, i * 3 + 3)).nail], i * 4);
  return { pos: m.pos, nor: m.nor, idx0: simplify(m, 11000, { attr, weights: [0.4, 0.4, 0.4, 0.4], error: 0.02 }), idx1: simplify(m, 700, { attr, weights: [0.1, 0.1, 0.1, 0], error: 0.2 }) };
}
const NAMES = { index: "idx", middle: "mid", ring: "rng", little: "lit", thumb: "thb" };
function fingerWeights(x, y, z, c) {
  const l = [], w = {}; let sum = 0;
  const add = (b, k) => { if (k > 0.002) w[b] = (w[b] ?? 0) + k; };
  for (const f in FINGERS) {
    const d = Math.max(0, FT[f](x, y, z)), k = Math.exp(-d / (f === "thumb" ? 3.2 : 1.7)), J = FINGERS[f];
    const u = [0, 1, 2].map((i) => { const a = J[i], b = J[i + 1], e = b.map((v, q) => v - a[q]), L = Math.hypot(...e); return ((x - a[0]) * e[0] + (y - a[1]) * e[1] + (z - a[2]) * e[2]) / L; });
    const r = FR[f], s1 = f === "thumb" ? smooth(-14, 16, u[0]) : smooth(-13, 11, u[0]), s2 = smooth(-r[1] * 0.7, r[1] * 0.7, u[1]), s3 = smooth(-r[2] * 0.7, r[2] * 0.7, u[2]);
    l.push([f, k, s1, s2, s3]); sum += k;
  }
  for (const [f, k, a, b, d] of l) { const q = k / (sum || 1), n = NAMES[f]; add(`wrist${c}`, q * (1 - a)); add(`${n}1${c}`, q * a * (1 - b)); add(`${n}2${c}`, q * a * b * (1 - d)); add(`${n}3${c}`, q * a * b * d); }
  const e = Object.entries(w).map(([n, k]) => [B[n], k]).sort((p, q) => q[1] - p[1]).slice(0, 4), s = e.reduce((q, v) => q + v[1], 0);
  return e.map(([b, k]) => [b, k / s]);
}
/** How far the upper lid's edge must turn to meet the lower one at x (rad), and the most it ever has to. */
const turn = (X) => { const [u, l] = lids(X), rho = Math.sqrt(Math.max(4, (EYE.r + 1.5) ** 2 - (X - EYE.x) ** 2)); return Math.max(0, Math.asin(Math.min(0.95, u / rho)) - Math.asin(Math.max(-0.95, l / rho))); };
const TURN = Math.max(...Array.from({ length: 60 }, (_, i) => turn(FISSURE.x0 + (i / 59) * (FISSURE.x1 - FISSURE.x0))));
/** 0..1: how much of the lid's turn a point of the upper lid takes. */
function lidShare(x, y, z) {
  const X = Math.abs(x), er = Math.hypot(X - EYE.x, y, z - EYE.z), [u, l] = lids(X);
  if (z < 70 || er > 20 || X < FISSURE.x0 - 1 || X > FISSURE.x1 + 1.5) return 0;
  const mid = (u + l) / 2;
  if (y < mid) return 0;
  return (turn(X) / TURN) * smooth(6.6, 1.2, y - u) * smooth(18.5, 16, er);
}
function skinMesh() {
  const H = cached("head", ["person/head.mjs", "person/sdf.mjs", "person/mesh.mjs", "build-person.mjs"], headPart), Q = cached("hand", ["person/hand.mjs", "person/sdf.mjs", "person/mesh.mjs", "build-person.mjs"], handPart);
  lap("skin surfaces");
  const S = { pos: [], nor: [], w: [], mA: [], mB: [], idx0: [], idx1: [] }, g = [0, 0, 0], g2 = [0, 0, 0];
  const add = (src, field, place, turnN, weigher, masker, flip) => {
    const keep = compact(src.pos.length / 3, (src.idx0 = Uint32Array.from(src.idx0)), (src.idx1 = Uint32Array.from(src.idx1))), base = S.w.length;
    for (const v of keep) {
      const p = [src.pos[v * 3], src.pos[v * 3 + 1], src.pos[v * 3 + 2]], n = [src.nor[v * 3], src.nor[v * 3 + 1], src.nor[v * 3 + 2]];
      S.pos.push(...place(...p)); S.nor.push(...turnN(...n)); S.w.push(weigher(...p));
      // Thickness (light comes through ears and nostrils) and curvature (how far light bleeds round a form).
      let t = 1.2; for (let i = 0; i < 14 && t < 26; i++) { const d = field(p[0] - n[0] * t, p[1] - n[1] * t, p[2] - n[2] * t); if (d > -0.05) break; t += Math.max(0.6, -d); }
      const e = 2.6; grad(field, p[0] + n[1] * e, p[1] - n[0] * e, p[2], 0.8, g); grad(field, p[0], p[1] + n[2] * e, p[2] - n[1] * e, 0.8, g2);
      const cv = Math.max(Math.hypot(g[0] - n[0], g[1] - n[1], g[2] - n[2]), Math.hypot(g2[0] - n[0], g2[1] - n[1], g2[2] - n[2])) / e; // 1/mm
      const k = masker(...p);
      S.mA.push(k.lip ?? 0, k.beard ?? 0, Math.max(k.scalp ?? 0, k.brow ?? 0), k.red ?? 0);
      S.mB.push(k.lid ?? 0, Math.exp(-Math.max(0, t - 1.5) / 5) * (1 - Math.min(1, (k.lid ?? 0) * 2.5)), Math.min(1, cv * 6), k.nail ?? (k.caruncle ?? 0) * 0.5);
    }
    for (const q of ["idx0", "idx1"]) for (let i = 0; i < src[q].length; i += 3) { const [a, b, c] = [src[q][i] + base, src[q][i + 1] + base, src[q][i + 2] + base]; flip ? S[q].push(a, c, b) : S[q].push(a, b, c); }
  };
  add(H, head, toRoot, (x, y, z) => [-x, y, -z], (x, y, z) => {
    const s = lidShare(x, y, z), L = x > 0 ? "lidL" : "lidR", w = weigh(...toRoot(x, y, z), "head");
    return s > 0.004 ? [[B[L], s], [B.head, 1 - s]] : w;
  }, masks, false);
  for (const s of [1, -1]) {
    const c = s > 0 ? "R" : "L", W = BIND_WORLD[B[`wrist${c}`]];
    add({ ...Q }, hand, (x, y, z) => M.set((s * x) / 1000, y / 1000, z / 1000).applyMatrix4(W).toArray(), (x, y, z) => M.set(s * x, y, z).transformDirection(W).toArray(),
      (x, y, z) => (y > -8 ? [[B[`wrist${c}`], 1]] : fingerWeights(x, y, z, c)), handMasks, s < 0);
  }
  lap(`skin ${S.w.length} vertices, ${S.idx0.length / 3} + ${S.idx1.length / 3} triangles`);
  return S;
}

// ------------------------------------------------------------------ outfit: suit, everything sewn on it, boots, shirt, watch
function clothPart() {
  const m = pattern(fast ? 0.0125 : 0.0082), w = weights(m.pos, "body");
  lap(`pattern ${m.pos.length / 3}`);
  const s = drape(m, w, POSES.stand, { sub: fast ? 9 : 15 }).bind; lap("draped, standing");
  const b = drape(m, w, POSES.bent, { sub: fast ? 9 : 15 }).bind; lap("draped, sitting");
  return { pos: m.pos, idx: m.idx, s, b };
}
const flexOf = (x, y, z) => { // which joints crease the cloth here: elbow, knee, hip, shoulder
  const c = x < 0 ? "L" : "R", e = M.set(x, y, z).applyMatrix4(BIND_INV[B[`shoulder${c}`]]).clone(), arm = Math.abs(x) > 0.2 && y > 0.7 && -e.y > -0.02 ? 1 : 0;
  const e1 = arm ? smooth(0.05, 0.2, -e.y) : 0;
  if (arm) return [e1, 0, 0, 1 - e1];
  const k = smooth(0.75, 0.62, y), up = smooth(1.1, 1.22, y); return y > 1.1 ? [0, 0, 1 - up, up] : [0, k, 1 - k, 0];
};
function outfitMesh() {
  const C = cached("cloth", ["person/cloth.mjs", "person/body.mjs", "person/skin.mjs", "../src/person/rig.ts"], clothPart);
  lap("cloth");
  const pat = { pos: C.pos, idx: C.idx, nor: faceNormals(C.pos, C.idx) }, w = weights(C.pos, "body"), D = [C.s, C.b].map((pos) => ({ pos, nor: faceNormals(pos, C.idx) }));
  const { piece } = dress(pat, D, w);
  shirt(piece); watch(piece); boots(piece);
  lap(`details ${piece.count} vertices, ${piece.idx.length / 3} triangles`);
  // Suit cloth, thinned where it is flat in both drapes.
  const n = C.pos.length / 3, attr = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) attr.set([...D[0].nor.subarray(i * 3, i * 3 + 3), ...D[1].nor.subarray(i * 3, i * 3 + 3), ...[0, 1, 2].map((k) => (C.b[i * 3 + k] - C.s[i * 3 + k]) * 8)], i * 9);
  const m = { pos: C.s, idx: C.idx }, W = [0.4, 0.4, 0.4, 0.25, 0.25, 0.25, 0.3, 0.3, 0.3], i0 = simplify(m, 39000, { attr, weights: W, error: 0.02 }), i1 = simplify(m, 3600, { attr, weights: W.map((x) => x * 0.2), error: 0.3 });
  // The middle one, for 1.8 to 12 m: folds are still shapes, seams are lines.
  const iM = simplify(m, 13000, { attr, weights: W.map((x) => x * 0.6), error: 0.08 });
  const keep = compact(n, i0, i1, iM), S = new Piece();
  for (const v of keep) S.add([...C.s.subarray(v * 3, v * 3 + 3)], [...C.b.subarray(v * 3, v * 3 + 3)], [...D[0].nor.subarray(v * 3, v * 3 + 3)], [...D[1].nor.subarray(v * 3, v * 3 + 3)], [0, 1, 2, 3].filter((k) => w.wgt[v * 4 + k] > 0).map((k) => [w.idx[v * 4 + k], w.wgt[v * 4 + k]]), MAT.cloth);
  const base = S.count, dp = Float32Array.from(piece.p0), far = simplify({ pos: dp, idx: Uint32Array.from(piece.idx) }, 3400, { error: 0.5, attr: Float32Array.from(piece.n0), weights: [0.02, 0.02, 0.02] }), mid = simplify({ pos: Float32Array.from(piece.p0), idx: Uint32Array.from(piece.idx) }, 8000, { error: 0.1, attr: Float32Array.from(piece.n0), weights: [0.1, 0.1, 0.1] });
  for (const k of ["p0", "p1", "n0", "n1", "uv"]) S[k] = S[k].concat(piece[k]);
  S.w = S.w.concat(piece.w); S.mat = S.mat.concat(piece.mat);
  S.idx0 = [...i0, ...piece.idx.map((i) => i + base)]; S.idx1 = [...i1, ...Array.from(far, (i) => i + base)]; S.idxM = [...iM, ...Array.from(mid, (i) => i + base)];
  S.flex = []; for (let i = 0; i < S.count; i++) S.flex.push(...flexOf(S.p0[i * 3], S.p0[i * 3 + 1], S.p0[i * 3 + 2]));
  lap(`outfit ${S.count} vertices, ${S.idx0.length / 3} + ${S.idxM.length / 3} + ${S.idx1.length / 3} triangles`);
  return S;
}
function shirt(o) {
  // A crew-neck T-shirt, seen in the V: rings round the neck a few millimetres off the skin.
  const nu = 56, rows = [[1.487, 1.2, 0], [1.4895, 2.6, 0], [1.4885, 4.2, 1], [1.482, 4.8, 1], [1.474, 4.4, 1], [1.4725, 3.4, 0], [1.468, 3.4, 0], [1.455, 3.6, 0], [1.435, 4.2, 0], [1.41, 5, 0], [1.385, 6, 0]], id = [], f = [];
  const chest = (x, y, z) => Math.min(head(x, y, z), Math.hypot(x / 1.35, Math.max(0, y + 235), z + 8) - 74 - Math.max(0, -235 - y) * 0.1);
  rows.forEach(([y, off], j) => { for (let i = 0; i <= nu; i++) {
    const a = (i / nu) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a), drop = (1 + dz) * 0.5 * (j < 6 ? 14 : 14 - (j - 6) * 1.5), Y = (y - HEAD_AT.y) * 1000 - drop;
    let r = 150; for (let k = 0; k < 60; k++) { const d = Math.min(chest(dx * r, Y, dz * r - 14), 1e9) - off; if (d < 0.05) break; r -= d * 0.7; }
    r = Math.min(r, 60 + 45 * smooth(-0.1, 0.7, dz)); // no wider than the collar, but for the V in front
    const p = toRoot(dx * r, Y, dz * r - 14); id.push(o.add(p, p, [-dx, 0, -dz], [-dx, 0, -dz], weigh(...p, "head"), MAT.shirt));
  } });
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < nu; i++) { const a = id[j * (nu + 1) + i], b = a + 1, c = a + nu + 1, d = c + 1; f.push(a, b, c, b, d, c); }
  o.idx.push(...f); ownNormals(o, id, f);
}
function watch(o) {
  // On the left wrist, just below the cuff: strap, case, bezel, glass, crown.
  const W = BIND_WORLD[B.wristL], N = 48, put = (p, n, mat) => { const a = M.set(p[0] / 1000, p[1] / 1000, p[2] / 1000).applyMatrix4(W).toArray(), b = M.set(...n).transformDirection(W).toArray(); return o.add(a, a, b, b, [[B.wristL, 1]], mat); };
  const ring = (path, mat, closed = true) => { const id = [], f = []; for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2; for (const p of path) id.push(put(...p(a), mat)); } const m = path.length; for (let i = 0; i < N; i++) for (let j = 0; j + (closed ? 0 : 1) < m; j++) { const a = id[i * m + j], b = id[i * m + ((j + 1) % m)], c = id[(i + 1) * m + ((j + 1) % m)], d = id[(i + 1) * m + j]; f.push(a, c, b, a, d, c); } fix(o, f); o.idx.push(...f); ownNormals(o, id, f); };
  const y0 = 3, at = (r, y) => (a) => { const ex = 20.5, ez = 28, l = Math.hypot(Math.cos(a) / ex, Math.sin(a) / ez), rx = Math.cos(a) / l + Math.cos(a) * r, rz = Math.sin(a) / l + Math.sin(a) * r; return [[-rx * 1 - 0.5, y0 + y, rz + 2], [-Math.cos(a), 0, Math.sin(a)]]; };
  ring([at(0.4, -9), at(2.2, -10), at(3.0, -9), at(3.0, 9), at(2.2, 10), at(0.4, 9)], MAT.rubber);
  // The case sits on the back of the wrist (−x on the left hand is outwards).
  const X = -(20.5 + 0.5), disc = (r, h, mat) => ring(r.map((q, i) => (a) => [[X - h[i], y0 + q * Math.cos(a), 2 + q * Math.sin(a)], [-1, 0, 0]]), mat, false);
  disc([20.5, 21, 20.4, 18.6, 17.8], [1, 8, 10.4, 11.2, 10.6], MAT.steel);
  disc([17.8, 17, 0.01], [10.4, 10.9, 11.1], MAT.dial);
  const box = (c, h, mat, rot = 0) => { const id = [], f = [], cs = Math.cos(rot), sn = Math.sin(rot); for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) { const b = [], n = [0, 0, 0]; n[ax] = s; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = [0, 0, 0]; q[ax] = s * h[ax]; q[(ax + 1) % 3] = u * h[(ax + 1) % 3]; q[(ax + 2) % 3] = v * h[(ax + 2) % 3]; b.push(put([c[0] + q[0], c[1] + q[1] * cs - q[2] * sn, c[2] + q[1] * sn + q[2] * cs], n, mat)); } id.push(...b); f.push(b[0], b[1], b[2], b[0], b[2], b[3]); } fix(o, f); o.idx.push(...f); ownNormals(o, id, f); };
  box([X - 6.5, y0 - 0, 2 - 22.5], [1.8, 1.8, 2.2], MAT.steel);
  // Hands at ten past ten, and the hour marks.
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; box([X - 11.15, y0 + 14.4 * Math.cos(a), 2 + 14.4 * Math.sin(a)], [0.12, i % 3 ? 0.9 : 1.5, 0.45], MAT.stitch, a); }
  box([X - 11.3, y0 + 4 * Math.cos(1.0), 2 + 4 * Math.sin(1.0)], [0.1, 5, 0.5], MAT.stitch, 1.0); box([X - 11.4, y0 + 5.8 * Math.cos(-1.05), 2 + 5.8 * Math.sin(-1.05)], [0.1, 7, 0.38], MAT.stitch, -1.05);
}
/** Turn triangles to agree with the normals already on their corners. */
function fix(o, f) { for (let t = 0; t < f.length; t += 3) { const P = [0, 1, 2].map((k) => o.p0.slice(f[t + k] * 3, f[t + k] * 3 + 3)), U = P[1].map((x, k) => x - P[0][k]), V = P[2].map((x, k) => x - P[0][k]), N = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]], n = [0, 1, 2].map((k) => o.n0[f[t] * 3 + k] + o.n0[f[t + 1] * 3 + k] + o.n0[f[t + 2] * 3 + k]); if (N[0] * n[0] + N[1] * n[1] + N[2] * n[2] < 0) [f[t + 1], f[t + 2]] = [f[t + 2], f[t + 1]]; } }
function boots(o) {
  const Q = cached("boot", ["person/boot.mjs", "person/sdf.mjs", "person/mesh.mjs"], () => {
    const f = (x, y, z) => Math.max(boot(x, y, z), y - 168), m = extract(f, [-60, -6, -95, 60, 176, 215], fast ? 2.4 : 1.35); project(m, f, 0.4, 3); // the shaft ends inside the trouser leg
    return { pos: m.pos, nor: m.nor, idx: simplify(m, 13000, { attr: m.nor, weights: [0.5, 0.5, 0.5], error: 0.02 }) };
  });
  for (const s of [1, -1]) {
    const c = s > 0 ? "R" : "L", idx = Uint32Array.from(Q.idx), keep = compact(Q.pos.length / 3, idx), base = o.count, W = BIND_WORLD[B[`ankle${c}`]], bone = [s * 0.092, 0.095, 0];
    const place = (x, y, z) => M.set((s * (92 + x)) / 1000 - bone[0], y / 1000 - bone[1], -z / 1000 - bone[2]).applyMatrix4(W).toArray();
    for (const v of keep) { const p = [...Q.pos.subarray(v * 3, v * 3 + 3)], n = M.set(s * Q.nor[v * 3], Q.nor[v * 3 + 1], -Q.nor[v * 3 + 2]).transformDirection(W).toArray(), P = place(...p), toe = smooth(112, 168, p[2] + (p[1] - 40) * 0.25); o.add(P, P, n, n, [[B[`toe${c}`], toe], [B[`ankle${c}`], 1 - toe]].filter((e) => e[1] > 0.002), MAT[bootPart(...p)]); }
    for (let i = 0; i < idx.length; i += 3) s < 0 ? o.idx.push(idx[i] + base, idx[i + 1] + base, idx[i + 2] + base) : o.idx.push(idx[i] + base, idx[i + 2] + base, idx[i + 1] + base);
  }
}

// ------------------------------------------------------------------ hair
function hairPart() {
  const H = extract((x, y, z) => head(x, y, z), [-90, -90, -112, 90, 122, 110], 3.2); project(H, head, 0.5, 2);
  const keep = []; for (let t = 0; t < H.idx.length; t += 3) if ([0, 1, 2].some((k) => { const v = H.idx[t + k] * 3; return hairline(H.pos[v], H.pos[v + 1], H.pos[v + 2]) > -4; })) keep.push(H.idx[t], H.idx[t + 1], H.idx[t + 2]);
  const L = [...comb({ pos: H.pos, idx: Uint32Array.from(keep) }), ...brows()], o = { pts: [], n: [], info: [] };
  for (const l of L) { l.pts.forEach((p) => o.pts.push(...p)); o.n.push(...l.n); o.info.push(l.pts.length, Math.round(l.w * 20), Math.round(l.r * 255), l.kind, l.bone === "head" ? 0 : l.bone === "lidL" ? 1 : 2, Math.round((l.lid ? turn(l.lid) / TURN : 0) * 255)); }
  return o;
}

const S = skinMesh(), O = outfitMesh(), H = cached("hair", ["person/hair.mjs", "person/head.mjs", "person/sdf.mjs", "build-person.mjs"], hairPart);
lap(`hair ${H.info.length / 6} locks`);
// ------------------------------------------------------------------ occlusion: everything together, standing
{
  const sk = skinMatrices(solve(POSES.stand)), r = new Float64Array(12);
  const go = (pos, nor, w) => { const n = w.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), wi = new Uint8Array(4), ww = new Float32Array(4); for (let i = 0; i < n; i++) { ww.fill(0); w[i].forEach(([b, k], q) => ((wi[q] = b), (ww[q] = k))); blended(sk, wi, ww, 0, r); for (let k = 0; k < 3; k++) { P[i * 3 + k] = r[k * 4] * pos[i * 3] + r[k * 4 + 1] * pos[i * 3 + 1] + r[k * 4 + 2] * pos[i * 3 + 2] + r[k * 4 + 3]; N[i * 3 + k] = r[k * 4] * nor[i * 3] + r[k * 4 + 1] * nor[i * 3 + 1] + r[k * 4 + 2] * nor[i * 3 + 2]; } const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 3 + k] /= l; } return [P, N]; };
  const [sp, sn] = go(S.pos, S.nor, S.w), [op, on] = go(O.p0, O.n0, O.w), all = new Float32Array(sp.length + op.length); all.set(sp); all.set(op, sp.length);
  const off = sp.length / 3, idx = Uint32Array.from([...S.idx0, ...O.idx0.map((i) => i + off)]), ray = bvh(all, idx);
  // Cloth looks out from above whatever is sewn on it: else the cloth hidden under a pocket goes black and bleeds out round the rim.
  const soft = new Set([MAT.cloth, MAT.panel, MAT.tab]);
  S.ao = openness(sp, sn, ray, { rays: fast ? 20 : 72, far: 0.2, lift: 0.0007 }); O.ao = openness(op, on, ray, { rays: fast ? 16 : 48, far: 0.24, lift: (i) => (soft.has(O.mat[i]) ? 0.0044 : 0.0014) });
  lap("occlusion");
}
// ------------------------------------------------------------------ pack
const P = new Pack(), u8 = (a, k = 255) => Array.from(a, (v) => Math.max(0, Math.min(255, Math.round(v * k))));
const quant = (name, pos, bits = 16) => { const K = 2 ** bits - 1, box = null; const lo = box?.lo ?? [0, 1, 2].map((k) => { let m = 1e9; for (let i = k; i < pos.length; i += 3) m = Math.min(m, pos[i]); return m; }), size = box?.size ?? Math.max(...[0, 1, 2].map((k) => { let m = -1e9; for (let i = k; i < pos.length; i += 3) m = Math.max(m, pos[i]); return m - lo[k]; })); P.ints(name, Array.from(pos, (v, i) => Math.max(0, Math.min(K, Math.round(((v - lo[i % 3]) / size) * K)))), 3, { meta: { lo, size: (size * 65535) / K } }); return { lo, size }; };
const bones = (name, w) => { const bi = [], bw = []; for (const l of w) { const q = l.map((e) => Math.round(e[1] * 255)); q[0] += 255 - q.reduce((a, b) => a + b, 0); for (let k = 0; k < 4; k++) { bi.push(l[k]?.[0] ?? 0); bw.push(q[k] ?? 0); } } P.ints(name + ".bi", bi, 4, { bits: 8 }); P.ints(name + ".bw", bw, 4, { bits: 8 }); };
// Vertices in the order the triangles first use them: steps between neighbours stay small.
quant("skin.pos", S.pos, 15); P.ints("skin.nor", octa(S.nor, 12), 2); bones("skin", S.w);
P.ints("skin.mA", u8(S.mA), 4, { bits: 8 }); P.ints("skin.mB", u8(S.mB), 4, { bits: 8 }); P.ints("skin.ao", u8(S.ao), 1, { bits: 8 }); P.index("skin.idx0", S.idx0); P.index("skin.idx1", S.idx1);
const bx = quant("suit.pos", O.p0, 14), step = bx.size / 8; P.ints("suit.d", O.p1.map((v, i) => Math.round(((v - O.p0[i]) / step) * 8191)), 3, { meta: { size: (step * 65535) / 8191 } }); // the second drape as a step from the first
P.ints("suit.nor", octa(O.n0, 10), 2); P.ints("suit.nor1", octa(O.n1, 9), 2); bones("suit", O.w);
const mats = Object.values(MAT); P.ints("suit.mat", O.mat.map((m) => mats.indexOf(m)), 1, { bits: 8, meta: { mats, flex: FLEX } });
P.ints("suit.uv", u8(O.uv), 2, { bits: 8 }); P.ints("suit.flex", u8(O.flex), 4, { bits: 8 }); P.ints("suit.ao", u8(O.ao), 1, { bits: 8 }); P.index("suit.idx0", O.idx0); P.index("suit.idx1", O.idx1); P.index("suit.idxM", O.idxM);
quant("hair.pts", H.pts, 13); P.ints("hair.n", octa(H.n, 8), 2, { bits: 8 }); P.ints("hair.info", H.info, 6, { bits: 8, meta: { turn: TURN, eye: EYE, fissure: FISSURE, lids: Array.from({ length: 33 }, (_, i) => lids(FISSURE.x0 + (i / 32) * (FISSURE.x1 - FISSURE.x0)).map((v) => +v.toFixed(3))) } });
const file = P.end(); writeFileSync(out, file);
lap(`person.bin ${(file.length / 1024).toFixed(0)} KB (${(P.at / 1024).toFixed(0)} KB unpacked)`);
