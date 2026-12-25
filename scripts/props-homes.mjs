// node scripts/props-homes.mjs
// Finds each thing aboard its place on a wall: looks at the modules' own files (public/station/<cell>.bin) straight on from the
// middle of the corridor, and takes the flat, free spot nearest to where it is wanted. Writes src/station/props/homes.json.
// Run it again when a module is remade: props keep their places where they still can.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { gunzipSync } from "node:zlib";

const root = new URL("../", import.meta.url), out = new URL("src/station/props/homes.json", root), STEP = 0.01;

export function loadModule(cell) {
  const raw = gunzipSync(readFileSync(new URL(`public/station/${cell}.bin`, root))), n = raw.readUInt32LE(0), head = JSON.parse(raw.subarray(4, 4 + n)), d = raw.subarray(4 + n);
  const get = (name) => {
    const t = head.toc[name];
    if (t.f) { const b = Buffer.alloc(t.n * t.stride * 4); for (let k = 0; k < 4; k++) for (let i = 0; i < b.length / 4; i++) b[i * 4 + k] = d[t.at + k * (b.length / 4) + i]; return new Float32Array(b.buffer, b.byteOffset, b.length / 4); }
    const o = new Uint16Array(t.n * t.stride);
    for (let s = 0; s < t.stride; s++) for (let i = 0, v = 0, lo = t.at + 2 * s * t.n; i < t.n; i++) { const c = d[lo + i] | (d[lo + t.n + i] << 8); o[i * t.stride + s] = v = t.delta ? (v + ((c >> 1) ^ -(c & 1))) & 65535 : c; }
    return o;
  };
  const pos = get("pos"), idx = get("idx"), parts = get("parts"), inst = get("inst"), place = get("place"), turn = get("turn"), W = head.toc.parts.stride, I = head.toc.inst.stride, at = [];
  for (let p = 0, v = 0, t = 0; p < head.toc.parts.n; p++) at.push([v, t]), (v += parts[p * W + 7]), (t += parts[p * W + 8]);
  return { head, pos, idx, parts, inst, place, turn, W, I, at };
}
/** Every triangle of a module, in the station's frame: f(a, b, c, node). */
export function triangles(m, f) {
  for (let i = 0; i < m.head.toc.inst.n; i++) {
    const p = m.inst[i * m.I], node = m.inst[i * m.I + 2], q = p * m.W, [v0, t0] = m.at[p], nv = m.parts[q + 7], nt = m.parts[q + 8], s = m.place[i * 4 + 3];
    const [x, y, z, w] = [0, 1, 2, 3].map((k) => ((m.turn[i * 4 + k] << 16) >> 16) / 32767), V = [];
    for (let k = 0; k < nv; k++) {
      const a = [0, 1, 2].map((j) => (m.parts[q + j] + m.pos[(v0 + k) * 3 + j] * m.parts[q + 3]) * s);
      const tx = 2 * (y * a[2] - z * a[1]), ty = 2 * (z * a[0] - x * a[2]), tz = 2 * (x * a[1] - y * a[0]);
      V.push([a[0] + w * tx + y * tz - z * ty + m.place[i * 4], a[1] + w * ty + z * tx - x * tz + m.place[i * 4 + 1], a[2] + w * tz + x * ty - y * tx + m.place[i * 4 + 2]]);
    }
    let top = -1;
    for (let k = 0; k < nt; k++) {
      const c = [0, 1, 2].map((j) => { const r = top + 1 - m.idx[(t0 + k) * 3 + j]; top = Math.max(top, r); return r; });
      f(V[c[0]], V[c[1]], V[c[2]], node);
    }
  }
}

const AXES = ["x", "y", "z"];
/**
 * Can somebody get to a place, and see it? His chest in free air (26 cm all round, and 18 cm off what stands out: crew.ts), his
 * eyes in the air too, his shoulders (20 cm under his eyes and 13 behind
 * them: body.ts) within the 46 cm at which hands/index.ts stops drifting closer. Not from one spot only,
 * nor over his head or down by his knees, where racks and hatchways turn him away as he drifts in. at, out: arrays.
 * (A first sieve: scripts/props-reach.mjs has the body itself try.)
 */
function reachable(m, boxes, cell, at, out) {
  if (Math.abs(at[1]) > 0.45) return false;
  const air = boxes.filter((b) => b.cell === cell || b.hatch), inAir = (p, r) => air.some((b) => AXES.every((k, i) => p[i] - r >= b.min[k] && p[i] + r <= b.max[k]));
  const near = m.head.solids.filter((s) => [0, 1, 2].every((i) => s[i] < at[i] + 0.9 && s[i + 3] > at[i] - 0.9)), hits = (p, r) => near.some((s) => Math.hypot(...[0, 1, 2].map((i) => Math.max(s[i] - p[i], 0, p[i] - s[i + 3]))) < r);
  let spots = 0;
  for (let x = -7; x < 8; x++) for (let y = -9; y < 7; y++) for (let z = -7; z < 8; z++) {
    const p = [at[0] + x * 0.08, at[1] + y * 0.08, at[2] + z * 0.08], eye = [p[0], p[1] + 0.42, p[2]], to = eye.map((v, i) => v - at[i]), k = 1 + 0.13 / (Math.hypot(to[0], to[2]) || 1);
    if (Math.hypot(to[0] * k, to[1] - 0.2, to[2] * k) > 0.45 || to[0] * out[0] + to[1] * out[1] + to[2] * out[2] < 0.35 * Math.hypot(...to)) continue;
    if (inAir(p, 0.26) && inAir(eye, 0.02) && !hits(p, 0.18) && !hits(eye, 0.001) && ++spots > 3) return true;
  }
  return false;
}

/** A wall seen from the middle: how far off it is (m), and whether what is there moves. `n`: the axis looked along and its sign. */
function wallMap(m, axis, sign, mid, lo, hi) {
  const u = axis === 0 ? 2 : 0, v = axis === 1 ? 2 : 1, nu = Math.ceil((hi[u] - lo[u]) / STEP), nv = Math.ceil((hi[v] - lo[v]) / STEP), D = new Float32Array(nu * nv).fill(9), moves = new Uint8Array(nu * nv);
  triangles(m, (a, b, c, node) => {
    const P = [a, b, c].map((p) => [(p[u] - lo[u]) / STEP - 0.5, (p[v] - lo[v]) / STEP - 0.5, (p[axis] - mid[axis]) * sign]);
    if (P.every((p) => p[2] < 0.3)) return;
    const x0 = Math.max(0, Math.ceil(Math.min(...P.map((p) => p[0])) - 0.5)), x1 = Math.min(nu - 1, Math.floor(Math.max(...P.map((p) => p[0])) + 0.5)), y0 = Math.max(0, Math.ceil(Math.min(...P.map((p) => p[1])) - 0.5)), y1 = Math.min(nv - 1, Math.floor(Math.max(...P.map((p) => p[1])) + 0.5));
    const det = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]);
    const put = (x, y, d) => { const k = y * nu + x; if (d < D[k]) (D[k] = d), (moves[k] = node > 0 ? 1 : 0); };
    // Small or edge-on: its corners will do.
    for (const p of P) { const x = Math.round(p[0]), y = Math.round(p[1]); if (x >= 0 && y >= 0 && x < nu && y < nv && p[2] >= 0.3) put(x, y, p[2]); }
    if (Math.abs(det) < 1e-9) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w1 = ((x - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (y - P[0][1])) / det, w2 = ((P[1][0] - P[0][0]) * (y - P[0][1]) - (x - P[0][0]) * (P[1][1] - P[0][1])) / det;
      if (w1 < -0.02 || w2 < -0.02 || w1 + w2 > 1.02) continue;
      const d = P[0][2] + w1 * (P[1][2] - P[0][2]) + w2 * (P[2][2] - P[0][2]);
      if (d >= 0.3) put(x, y, d);
    }
  });
  return { u, v, nu, nv, D, moves };
}

// Where each is wanted: module, wall (out of it), about here, which way its top points, what holds it, its size on the wall (m).
const X = [1, 0, 0], X_ = [-1, 0, 0], Y = [0, 1, 0], Y_ = [0, -1, 0], Z = [0, 0, 1], Z_ = [0, 0, -1];
const WANT = {
  // Harmony: where people sleep, and keep what is theirs
  torch: ["nod2", X_, [1.05, 0.25, 19.3], Y, "clip", 0.17, 0.05],
  headset: ["nod2", X_, [1.05, 0.1, 17.9], Y, "strap", 0.2, 0.22],
  photo: ["nod2", X, [-1.05, 0.25, 17.8], Y, "velcro", 0.16, 0.11],
  plush: ["nod2", X, [-1.05, 0.35, 18.2], Y, "velcro", 0.2, 0.09],
  cuebook: ["nod2", X_, [1.05, 0.1, 18.8], Y, "velcro", 0.16, 0.26],
  towel: ["nod3", Z_, [-4, 0, 1.05], Y, "clip", 0.24, 0.42],
  // Destiny: work
  tablet: ["lab", X_, [1.05, 0.1, 10.5], Y, "velcro", 0.27, 0.2],
  pen: ["lab", X, [-1.05, 0.05, 8.6], Y, "velcro", 0.15, 0.03],
  marker: ["lab", X, [-1.05, -0.05, 8.6], Y, "velcro", 0.17, 0.04],
  pad: ["lab", X, [-1.05, 0.1, 7.7], Y, "velcro", 0.16, 0.13], // not a thing to take: the paper the pens write on (notes.ts)
  sample: ["lab", X, [-1.05, 0.1, 9.3], Y, "velcro", 0.16, 0.19],
  multimeter: ["lab", X_, [1.05, 0.1, 8.4], Y, "velcro", 0.12, 0.2],
  driver: ["lab", X_, [1.05, 0.2, 7.9], Y, "velcro", 0.23, 0.06],
  // Unity: the table and what is on it
  curry: ["nod1", X_, [1.05, 0.1, -0.7], Y, "velcro", 0.15, 0.2],
  shrimp: ["nod1", X_, [1.05, 0.1, 0.8], Y, "velcro", 0.13, 0.18],
  nuts: ["nod1", X_, [1.05, 0.3, -1.3], Y, "velcro", 0.11, 0.13],
  drink: ["nod1", X, [-1.05, 0.1, -0.8], Y, "velcro", 0.1, 0.3],
  coffee: ["nod1", X, [-1.05, 0.1, -1.0], Y, "velcro", 0.1, 0.3],
  tortillas: ["nod1", X_, [1.05, -0.25, 0.8], Y, "velcro", 0.23, 0.26],
  spoon: ["nod1", X_, [1.05, 0.3, -1.0], Y, "velcro", 0.23, 0.04],
  scissors: ["nod1", X_, [1.05, -0.1, -0.9], Y, "velcro", 0.2, 0.08],
  bubble: ["nod1", X_, [1.05, -0.2, -1.2], Y, "loop", 0.05, 0.05],
  // Tranquility
  co2meter: ["nod3", Z, [-5, 0.1, -1.05], Y, "velcro", 0.09, 0.15],
  tape: ["nod3", Z_, [-5, 0.1, 1.05], Y, "strap", 0.12, 0.12],
  tape2: ["nod3", Z_, [-5.2, 0.1, 1.05], Y, "strap", 0.11, 0.11],
  // ... and beside the way down into the Cupola, whose own walls are out of arm's reach from where a body fits
  camera: ["nod3", Z_, [-6.6, 0, 1.05], Y, "velcro", 0.17, 0.32],
  glasses: ["nod3", Z_, [-6.5, 0.1, 1.05], Y, "velcro", 0.16, 0.06],
  // Quest, Zarya, Zvezda
  ratchet: ["airlk", Z, [4.5, 0.1, -1], Y, "clip", 0.2, 0.05],
  cargo: ["fgb", X, [-1, 0, -11], Y, "strap", 0.28, 0.26],
  can: ["sm", X_, [1, 0, -28], Y, "velcro", 0.09, 0.09],
  harmonica: ["sm", X, [-1, 0.1, -27.5], Y, "velcro", 0.12, 0.05],
};

/** What a label covers: its middle, half its size along x, y and z, and how bad it is to hide it (a warning: never). */
function printed({ t, h, w, hh, s, at }) {
  const lines = t.split("\n"), a = (w ?? Math.max(...lines.map((l) => l.length)) * h * 0.65) / 2, b = (hh ?? lines.length * h * 1.4) / 2, [x, y, z, k] = at.slice(3);
  const X = [1 - 2 * (y * y + z * z), 2 * (x * y + k * z), 2 * (x * z - k * y)], Y = [2 * (x * y - k * z), 1 - 2 * (x * x + z * z), 2 * (y * z + k * x)];
  return { at, half: X.map((q, i) => Math.abs(q) * a + Math.abs(Y[i]) * b), weight: /caution|warn|emer/i.test(s + t) ? 9 : 0.5 };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // The game's files import one another without ".ts" (the bundler's way); Node wants it said.
  registerHooks({ resolve(spec, ctx, next) { try { return next(spec, ctx); } catch (e) { if (spec.startsWith(".")) return next(spec + ".ts", ctx); throw e; } } });
  const { airBoxes } = await import("../src/station/layout.ts");
  const boxes = airBoxes(), homes = {}, maps = new Map(), used = new Map();
  for (const [id, [cell, dir, near, up, kind, w, h]] of Object.entries(WANT)) {
    const box = boxes.filter((b) => b.cell === cell && !b.hatch && !b.leaves), m = maps.get(cell) ?? loadModule(cell);
    maps.set(cell, m);
    const lo = box.reduce((a, b) => a.map((v, i) => Math.min(v, b.min.getComponent(i))), [9e9, 9e9, 9e9]), hi = box.reduce((a, b) => a.map((v, i) => Math.max(v, b.max.getComponent(i))), [-9e9, -9e9, -9e9]);
    if (process.argv.includes("--air")) { console.log(id, cell, lo.map((v) => v.toFixed(2)), hi.map((v) => v.toFixed(2)), box.length); continue; }
    const axis = dir.findIndex((v) => v), sign = -dir[axis], mid = lo.map((v, i) => (v + hi[i]) / 2), key = `${cell}${axis}${sign}`;
    if (!maps.has(key)) maps.set(key, wallMap(m, axis, sign, mid, lo, hi));
    const { u, v, nu, nv, D, moves } = maps.get(key), along = up.findIndex((q) => q), [wu, wv] = along === v ? [w, h] : [h, w], ru = Math.ceil(wu / 2 / STEP) + 1, rv = Math.ceil(wv / 2 / STEP) + 1;
    const taken = used.get(key) ?? used.set(key, []).get(key), labels = m.head.labels.map(printed);
    let best = null;
    for (let y = rv; y < nv - rv; y++) for (let x = ru; x < nu - ru; x++) {
      const d = D[y * nu + x], pu = lo[u] + (x + 0.5) * STEP, pv = lo[v] + (y + 0.5) * STEP;
      if (d > 5) continue;
      if (taken.some((t) => Math.abs(t[0] - pu) < t[2] + wu / 2 + 0.02 && Math.abs(t[1] - pv) < t[3] + wv / 2 + 0.02)) continue;
      const far = Math.hypot(pu - near[u], pv - near[v]);
      if (best && far > best.score) continue;
      // Flat where it is stuck on, nothing standing proud under the rest of it, a wall behind most of it.
      let ok = true, behind = 0, count = 0, steps = 0;
      for (let j = -rv; ok && j <= rv; j++) for (let i = -ru; i <= ru; i++) {
        const e = D[(y + j) * nu + x + i], pad = Math.abs(i) < 3 && Math.abs(j) < 3;
        if (e < d - 0.0015 || (pad && (e > d + 0.003 || moves[(y + j) * nu + x + i]))) { ok = false; break; }
        count++, (behind += e < d + 0.03), (steps += e > d + 0.0006 && e < d + 0.006);
      }
      if (!ok || behind < count * 0.6) continue;
      const p = [0, 0, 0];
      (p[u] = pu), (p[v] = pv), (p[axis] = mid[axis] + sign * d);
      // Not over anybody's writing, nor stuck on a badge (whose edge is a step of a millimetre or two under it).
      const covered = labels.reduce((n, l) => n + (Math.abs(l.at[u] - pu) < wu / 2 + l.half[u] + 0.01 && Math.abs(l.at[v] - pv) < wv / 2 + l.half[v] + 0.01 && Math.abs(l.at[axis] - p[axis]) < 0.06 ? l.weight : 0), 0), score = far + covered + (steps / count) * 8;
      if ((!best || score < best.score) && reachable(m, boxes, cell, p.map((q, i) => q + dir[i] * 0.03), dir)) best = { score, p };
    }
    if (!best) { console.log(`${id}: NO PLACE in ${cell}`); continue; }
    taken.push([best.p[u], best.p[v], wu / 2, wv / 2]);
    homes[id] = { cell, wall: best.p.map((q) => +q.toFixed(4)), out: dir, up, kind };
    console.log(`${id.padEnd(11)} ${cell.padEnd(6)} ${best.p.map((q) => q.toFixed(3)).join(" ")}  (${best.score.toFixed(2)} m from where it was wanted)`);
  }
  if (process.argv.includes("--write")) writeFileSync(out, "{\n" + Object.entries(homes).map(([k, h]) => `  "${k}": ${JSON.stringify(h)}`).join(",\n") + "\n}\n");
}
