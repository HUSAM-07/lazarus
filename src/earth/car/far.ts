import { KIND, type Part } from "./bag";
import type { Parts } from "./build";
import { SEAT } from "./spec";

/**
 * The same part in fewer triangles, for eyes a few metres off. A point is slid along an edge into a neighbour while its old
 * place, seen in the triangles that take over, is still where it was, faces where it did and reads the same distances to
 * seams, all within `eps` metres; errors add up along the way. Rims slide along themselves only, so holes keep their outline.
 * (`thin` in solid.ts, which works while the car is built, keeps every rim and seam as it is.)
 */
export function simplify(m: Part, eps: number): Part {
  const V = m.p.length / 3, T = m.i.length / 3, { p, uv } = m, tri = Int32Array.from(m.i), gone = new Uint8Array(T), around: number[][] = Array.from({ length: V }, () => []), err = new Float32Array(V), dead = new Uint8Array(V);
  const n = new Float32Array(V * 3), edges = new Map<number, number>(), rim: number[][] = Array.from({ length: V }, () => []);
  for (let k = 0; k < V; k++) for (let e = 0; e < 3; e++) n[k * 3 + e] = m.n[k * 4 + e] / 32767;
  for (let t = 0; t < T; t++)
    for (let e = 0; e < 3; e++) {
      const a = tri[t * 3 + e], b = tri[t * 3 + ((e + 1) % 3)], k = Math.min(a, b) * 1048576 + Math.max(a, b);
      around[a].push(t);
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  for (const [k, c] of edges) if (c !== 2) { const a = Math.floor(k / 1048576), b = k % 1048576; rim[a].push(b), rim[b].push(a); }
  const N = [0, 0, 0], O = [0, 0, 0], q = [0, 0, 0];
  const normal = (a: number, b: number, c: number, o: number[]) => {
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2], vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    (o[0] = uy * vz - uz * vy), (o[1] = uz * vx - ux * vz), (o[2] = ux * vy - uy * vx);
    return Math.hypot(o[0], o[1], o[2]);
  };
  // Trim behind tinted glass may be three times as far out; tyre blocks stand against the road, where a ragged edge shows.
  const slack = (v: number) => { const k = m.look[v * 4 + 3]; return k === KIND.Leather || k === KIND.Carpet ? 3 : k === KIND.Tread ? 0.4 : 1; };
  /** What u loses if triangle (a, b, c) takes its place. */
  const miss = (u: number, a: number, b: number, c: number) => {
    const l = normal(a, b, c, N);
    if (l < 1e-10) return Infinity;
    const wx = p[u * 3] - p[a * 3], wy = p[u * 3 + 1] - p[a * 3 + 1], wz = p[u * 3 + 2] - p[a * 3 + 2];
    const area = (d: number, x: number, y: number, z: number) => {
      const ex = p[d * 3] - p[a * 3], ey = p[d * 3 + 1] - p[a * 3 + 1], ez = p[d * 3 + 2] - p[a * 3 + 2];
      return ((ey * z - ez * y) * N[0] + (ez * x - ex * z) * N[1] + (ex * y - ey * x) * N[2]) / (l * l);
    };
    let gc = area(b, wx, wy, wz), gb = -area(c, wx, wy, wz), ga = 1 - gb - gc;
    (ga = Math.max(ga, 0)), (gb = Math.max(gb, 0)), (gc = Math.max(gc, 0));
    const s = ga + gb + gc;
    (ga /= s), (gb /= s), (gc /= s);
    let off = 0, turn = 0, line = 0;
    for (let e = 0; e < 3; e++) {
      off += (p[a * 3 + e] * ga + p[b * 3 + e] * gb + p[c * 3 + e] * gc - p[u * 3 + e]) ** 2;
      q[e] = n[a * 3 + e] * ga + n[b * 3 + e] * gb + n[c * 3 + e] * gc;
    }
    const lq = Math.hypot(q[0], q[1], q[2]) || 1;
    for (let e = 0; e < 3; e++) turn += (q[e] / lq - n[u * 3 + e]) ** 2;
    // Distances to a seam matter near it; further off only that no seam appears where there was none.
    for (let e = 0; e < 2; e++) {
      const was = uv[u * 2 + e], is = uv[a * 2 + e] * ga + uv[b * 2 + e] * gb + uv[c * 2 + e] * gc;
      if (Math.min(Math.abs(was), Math.abs(is)) < 0.012) line = Math.max(line, Math.abs(was - is));
    }
    const dark = Math.abs(m.par[a * 4 + 2] * ga + m.par[b * 4 + 2] * gb + m.par[c * 4 + 2] * gc - m.par[u * 4 + 2]) / 255;
    // Paint mirrors the sun: a normal 2 degrees out moves the highlight by 4 and bends it. Half a degree there, 2 elsewhere.
    const gloss = m.look[u * 4 + 3] === KIND.Paint ? 4 : 1;
    return Math.max(Math.sqrt(off), 0.04 * gloss * Math.sqrt(turn), 1.5 * line, 0.02 * dark) / slack(u);
  };
  for (const share of [0.15, 0.3, 0.5, 0.75, 1, 1])
    for (let u = 0; u < V; u++) {
      if (dead[u] || err[u] > eps * share) continue;
      const mine = (around[u] = around[u].filter((t) => !gone[t])), edge = rim[u].length > 0;
      if (!mine.length || (edge && rim[u].length !== 2)) continue;
      const ring = new Set<number>();
      for (const t of mine) for (let e = 0; e < 3; e++) if (tri[t * 3 + e] !== u) ring.add(tri[t * 3 + e]);
      if (ring.size !== mine.length + (edge ? 1 : 0)) continue;
      let best = -1, least = eps * share;
      for (const v of edge ? rim[u] : ring) {
        let loss = Infinity, bad = false;
        for (const t of mine) {
          const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
          if (a === v || b === v || c === v) continue;
          const la = normal(a, b, c, O), a1 = a === u ? v : a, b1 = b === u ? v : b, c1 = c === u ? v : c, lb = normal(a1, b1, c1, N);
          if (lb < 1e-9 || O[0] * N[0] + O[1] * N[1] + O[2] * N[2] < 0.7 * la * lb) { bad = true; break; }
          loss = Math.min(loss, miss(u, a1, b1, c1));
        }
        if (bad) continue;
        if (edge) {
          // Off the straight line between its two neighbours on the rim: that is how far the outline moves.
          const w = rim[u][0] === v ? rim[u][1] : rim[u][0], x = p[w * 3] - p[v * 3], y = p[w * 3 + 1] - p[v * 3 + 1], z = p[w * 3 + 2] - p[v * 3 + 2], g = Math.max(0, Math.min(1, ((p[u * 3] - p[v * 3]) * x + (p[u * 3 + 1] - p[v * 3 + 1]) * y + (p[u * 3 + 2] - p[v * 3 + 2]) * z) / (x * x + y * y + z * z || 1)));
          loss = Math.max(loss === Infinity ? 0 : loss, Math.hypot(p[v * 3] + x * g - p[u * 3], p[v * 3 + 1] + y * g - p[u * 3 + 1], p[v * 3 + 2] + z * g - p[u * 3 + 2]));
          if (w === v || rim[v].includes(w)) continue;
        }
        if (loss + err[u] < least) (least = loss + err[u]), (best = v);
      }
      if (best < 0) continue;
      // Two shared neighbours (one on a rim), no more: otherwise the skin would pinch.
      const other = new Set<number>();
      for (const t of around[best]) if (!gone[t]) for (let e = 0; e < 3; e++) other.add(tri[t * 3 + e]);
      let both = 0;
      for (const w of ring) if (w !== best && other.has(w)) both++;
      if (both !== (edge ? 1 : 2)) continue;
      for (const t of mine) {
        if (tri[t * 3] === best || tri[t * 3 + 1] === best || tri[t * 3 + 2] === best) gone[t] = 1;
        else {
          for (let e = 0; e < 3; e++) if (tri[t * 3 + e] === u) tri[t * 3 + e] = best;
          around[best].push(t);
        }
      }
      if (edge) {
        const w = rim[u][0] === best ? rim[u][1] : rim[u][0];
        rim[best] = rim[best].map((k) => (k === u ? w : k));
        rim[w] = rim[w].map((k) => (k === u ? best : k));
      }
      dead[u] = 1;
      err[best] = Math.max(err[best], least);
    }
  return pick(m, tri, (t) => !gone[t]);
}

/** Those triangles of a part that `keep` names, with only the points they use. `tri`: other corners for them, if they have moved. */
export function pick(m: Part, tri: ArrayLike<number>, keep: (t: number) => boolean): Part {
  const id = new Int32Array(m.p.length / 3).fill(-1), from: number[] = [], i: number[] = [];
  for (let t = 0; t < tri.length / 3; t++) if (keep(t)) for (let e = 0; e < 3; e++) { const v = tri[t * 3 + e]; if (id[v] < 0) id[v] = from.push(v) - 1; i.push(id[v]); }
  const take = <A extends Float32Array | Int16Array | Uint8Array>(a: A, w: number): A => { const o = new (a.constructor as new (n: number) => A)(from.length * w); from.forEach((v, k) => { for (let e = 0; e < w; e++) o[k * w + e] = a[v * w + e]; }); return o; };
  return { p: take(m.p, 3), n: take(m.n, 4), look: take(m.look, 4), par: take(m.par, 4), uv: take(m.uv, 2), i: Uint32Array.from(i) };
}

/** One z-buffer, looked through again and again. `w` grows towards the eye: minus the depth, or one over it in perspective. */
class Eye {
  private near: Float32Array;
  private seen: Uint8Array[];
  private at: Float32Array[];
  private c = new Float64Array(12);
  constructor(private size: number, private parts: readonly Part[]) {
    this.near = new Float32Array(size * size);
    this.seen = parts.map((m) => new Uint8Array(m.i.length / 3));
    this.at = parts.map((m) => new Float32Array(m.p.length));
  }
  /** Look along `f` with `r` to the right from `o`; `half`: half the width of the picture (m), or 0 for a square angle of view. */
  look(o: readonly number[], f: readonly number[], r: readonly number[], half: number) {
    const { size, near, c } = this, S = size / 2, u = cross(r, f), [ox, oy, oz] = o, [fx, fy, fz] = f, [rx, ry, rz] = r, [ux, uy, uz] = u;
    this.parts.forEach((m, at) => {
      const q = this.at[at], p = m.p;
      for (let k = 0; k < q.length; k += 3) {
        const x = p[k] - ox, y = p[k + 1] - oy, z = p[k + 2] - oz;
        (q[k] = x * rx + y * ry + z * rz), (q[k + 1] = x * ux + y * uy + z * uz), (q[k + 2] = x * fx + y * fy + z * fz);
      }
    });
    let n = 0;
    const put = (x: number, y: number, z: number) => {
      const g = half ? S / half : S / z;
      (c[n++] = S + x * g), (c[n++] = S + y * g), (c[n++] = half ? -z : 1 / z);
    };
    // Once to lay down the depths, once more to see who is in front: a hair behind counts as in front.
    near.fill(half ? -1e9 : 0);
    for (const second of [false, true])
      this.parts.forEach((m, at) => {
        const q = this.at[at], seen = this.seen[at], i = m.i;
        for (let t = 0; t < seen.length; t++) {
          if (second && seen[t]) continue;
          n = 0;
          let a = i[t * 3 + 2] * 3;
          for (let e = 0; e < 3; e++) {
            const b = i[t * 3 + e] * 3, za = q[a + 2] - NEAR, zb = q[b + 2] - NEAR;
            if (!half && za > 0 !== zb > 0) { const g = za / (za - zb); put(q[a] + (q[b] - q[a]) * g, q[a + 1] + (q[b + 1] - q[a + 1]) * g, NEAR); }
            if (half || zb > 0) put(q[b], q[b + 1], q[b + 2]);
            a = b;
          }
          for (let k = 6; k < n; k += 3) if (this.fill(k - 3, k, second, half > 0)) seen[t] = 1;
        }
      });
  }
  /** The triangle of corners 0, j, k. */
  private fill(j: number, k: number, second: boolean, flat: boolean): boolean {
    const { c, near, size } = this, ax = c[0], ay = c[1], aw = c[2], bx = c[j] - ax, by = c[j + 1] - ay, cx = c[k] - ax, cy = c[k + 1] - ay, area = bx * cy - by * cx;
    // Turned away: never drawn, hides nothing.
    if (area <= 1e-9) return false;
    const x0 = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx) - 0.5)), x1 = Math.min(size - 1, Math.floor(ax + Math.max(0, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(ay + Math.min(0, by, cy) - 0.5)), y1 = Math.min(size - 1, Math.floor(ay + Math.max(0, by, cy) - 0.5));
    const db = c[j + 2] - aw, dc = c[k + 2] - aw, gx = cy / area, hx = -by / area, wx = gx * db + hx * dc;
    for (let y = y0; y <= y1; y++) {
      // Along a row all three weights are straight lines: where they are all positive is one run of pixels.
      const px = x0 + 0.5 - ax, py = y + 0.5 - ay, g = (px * cy - py * cx) / area, h = (bx * py - by * px) / area, l = 1 - g - h, lx = -gx - hx;
      let from = 0, to = x1 - x0;
      if (gx > 0) from = Math.max(from, -g / gx); else if (gx < 0) to = Math.min(to, -g / gx); else if (g < 0) continue;
      if (hx > 0) from = Math.max(from, -h / hx); else if (hx < 0) to = Math.min(to, -h / hx); else if (h < 0) continue;
      if (lx > 0) from = Math.max(from, -l / lx); else if (lx < 0) to = Math.min(to, -l / lx); else if (l < 0) continue;
      from = Math.ceil(from);
      for (let x = from, w = aw + g * db + h * dc + from * wx, o = y * size + x0 + from; x <= to; x++, o++, w += wx)
        if (!second) { if (w > near[o]) near[o] = w; } else if (w >= (flat ? near[o] - 0.012 : near[o] / (1.012 + 0.004 * near[o]))) return true;
    }
    // Smaller than a pixel: its corners and middle decide.
    if (second) for (let e = 0; e < 4; e++) {
      const g = e === 1 ? 1 : e === 3 ? 1 / 3 : 0, h = e === 2 ? 1 : e === 3 ? 1 / 3 : 0, x = Math.floor(ax + g * bx + h * cx), y = Math.floor(ay + g * by + h * cy), o = y * size + x;
      if (x >= 0 && y >= 0 && x < size && y < size && aw + g * db + h * dc >= (flat ? near[o] - 0.012 : near[o] / (1.012 + 0.004 * near[o]))) return true;
    }
    return false;
  }
  /** What was seen, and whatever touches it, sorted by `order` (of a triangle's middle), least first. */
  kept(order: (x: number, y: number, z: number) => number): Part[] {
    return this.parts.map((m, at) => {
      const seen = this.seen[at], touched = new Uint8Array(m.p.length / 3), key = new Float32Array(seen.length), list: number[] = [], mid = (t: number, e: number) => (m.p[m.i[t * 3] * 3 + e] + m.p[m.i[t * 3 + 1] * 3 + e] + m.p[m.i[t * 3 + 2] * 3 + e]) / 3;
      for (let t = 0; t < seen.length; t++) if (seen[t]) for (let e = 0; e < 3; e++) touched[m.i[t * 3 + e]] = 1;
      for (let t = 0; t < seen.length; t++) if (touched[m.i[t * 3]] + touched[m.i[t * 3 + 1]] + touched[m.i[t * 3 + 2]] > 1) (key[t] = order(mid(t, 0), mid(t, 1), mid(t, 2))), list.push(t);
      list.sort((a, b) => key[a] - key[b]);
      const tri = new Uint32Array(list.length * 3);
      list.forEach((t, k) => tri.set(m.i.subarray(t * 3, t * 3 + 3), k * 3));
      return pick(m, tri, () => true);
    });
  }
}
const NEAR = 0.03;

export type Views = Record<"farShell" | "farDoor" | "farHelm" | "farWheelF" | "farWheelR" | "farBrakeF" | "farBrakeR" | "farGlass" | "farDoorGlass" | "seatShell" | "seatDoor", Part>;
/**
 * The car twice over, for the two places it is mostly seen from, door shut. From a few metres off: 1.5 mm coarser, and
 * nothing that no one out there can see (belly, engine bay, the cabin below the windows). From the driver's seat: as fine
 * as ever, but only what his eyes can reach. Glass hides nothing; what turns or moves on its own hides nothing either.
 */
export function views(m: Parts): Views {
  const far = (p: Part) => simplify(p, 0.0015), out = new Eye(560, [far(m.shell), far(m.door)]);
  // From 18 degrees below (eyes near the road, looking up under a sill or at the headlining) to straight above.
  for (const [e, n] of [[-18, 12], [-6, 16], [5, 20], [16, 16], [30, 12], [50, 8], [72, 6], [90, 1]])
    for (let k = 0; k < n; k++) {
      const a = ((k + (e % 4 ? 0.5 : 0)) / n) * 2 * Math.PI, y = (e * Math.PI) / 180, f = [Math.sin(a) * Math.cos(y), -Math.sin(y), Math.cos(a) * Math.cos(y)], r = [-Math.cos(a), 0, Math.sin(a)];
      out.look([0, 0.65, 0], f, r, 2.65);
    }
  // Outermost first: roughly, the skin before what is under it.
  const [farShell, farDoor] = out.kept((x, y, z) => -Math.max(Math.abs(x) / 0.95, Math.abs(y - 0.6) / 0.6, Math.abs(z) / 2.3));
  const seat = new Eye(512, [m.shell, m.door]), { x, y, z } = SEAT.eye;
  // The head leans, and goes round when he looks over a shoulder.
  for (const [dx, dy, dz] of [[0, 0, 0], [-0.21, 0, 0], [0.21, 0, 0], [-0.1, 0.04, -0.06], [0.1, -0.04, 0.06], [0, 0.05, 0.06], [0, -0.05, -0.06]])
    for (const [f, r] of [[[0, 0, -1], [1, 0, 0]], [[0, 0, 1], [-1, 0, 0]], [[1, 0, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, -1]], [[0, 1, 0], [1, 0, 0]], [[0, -1, 0], [1, 0, 0]]]) seat.look([x + dx, y + dy, z + dz], f, r, 0);
  const [seatShell, seatDoor] = seat.kept((a, b, c) => Math.hypot(a - x, b - y, c - z));
  return { farShell, farDoor, farHelm: far(m.helm), farWheelF: far(m.wheelF), farWheelR: far(m.wheelR), farBrakeF: far(m.brakeF), farBrakeR: far(m.brakeR), farGlass: far(m.glass), farDoorGlass: far(m.doorGlass), seatShell, seatDoor };
}
const cross = (a: readonly number[], b: readonly number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
