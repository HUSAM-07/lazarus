/** Plane geometry for the city plan. Points are {x, z} in metres; "left" is (dz, −dx): what lies to port when you walk along d with y up. */
export interface P2 {
  x: number;
  z: number;
}

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Positive when the polygon keeps its inside on the left. */
export function area(p: readonly P2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += b.x * a.z - a.x * b.z;
  }
  return s / 2;
}

export function centroid(p: readonly P2[]): P2 {
  let x = 0, z = 0, w = 0;
  const o = p[0];
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1];
    const t = (a.x - o.x) * (b.z - o.z) - (b.x - o.x) * (a.z - o.z);
    x += (t * (o.x + a.x + b.x)) / 3;
    z += (t * (o.z + a.z + b.z)) / 3;
    w += t;
  }
  return Math.abs(w) < 1e-6 ? { x: o.x, z: o.z } : { x: x / w, z: z / w };
}

export function inside(p: readonly P2[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

export function segDist(px: number, pz: number, a: P2, b: P2): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = clamp(((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(px - a.x - dx * t, pz - a.z - dz * t);
}

export function polylineDist(px: number, pz: number, line: readonly P2[]): number {
  let d = Infinity;
  for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, segDist(px, pz, line[i], line[i + 1]));
  return d;
}

const cross = (a: P2, b: P2, c: P2) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
const segsCross = (a: P2, b: P2, c: P2, d: P2) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;

export function isSimple(p: readonly P2[]): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if ((i || j < n - 1) && segsCross(p[i], p[i + 1], p[j], p[(j + 1) % n])) return false;
  return true;
}

/**
 * Move every edge inwards by its own width. Returns one point per input vertex, so ring i = (p[i], p[i+1],
 * q[i+1], q[i]) tiles the strip between the two polygons exactly; edges too short to survive collapse to a
 * point. Null when nothing is left. `open`: the polygon goes round the outside, so any result will do.
 */
export function inset(p: readonly P2[], w: (i: number) => number, open = false): P2[] | null {
  const n = p.length;
  const alive = new Array<boolean>(n).fill(true);
  const dir = p.map((a, i) => {
    const b = p[(i + 1) % n], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
  });
  const meet = (i: number, j: number): P2 => {
    // Offset lines of edges i and j (j follows i): a point on each, moved left by its width.
    const di = dir[i], dj = dir[j], wi = w(i), wj = w(j), at = p[j];
    const ax = p[i].x + di.z * wi, az = p[i].z - di.x * wi;
    const bx = at.x + dj.z * wj, bz = at.z - dj.x * wj;
    const c = di.x * dj.z - di.z * dj.x;
    if (Math.abs(c) < 0.06) {
      const m = (wi + wj) / 2;
      return { x: at.x + di.z * m, z: at.z - di.x * m };
    }
    const t = ((bx - ax) * dj.z - (bz - az) * dj.x) / c;
    return { x: ax + di.x * t, z: az + di.z * t };
  };
  for (let round = 0; round < n; round++) {
    const live: number[] = [];
    for (let i = 0; i < n; i++) if (alive[i]) live.push(i);
    if (live.length < 3) return null;
    const start: P2[] = new Array(n), m = live.length;
    for (let k = 0; k < m; k++) start[live[k]] = meet(live[(k + m - 1) % m], live[k]);
    let worst = -1, flip = 0;
    for (let k = 0; k < m; k++) {
      const i = live[k], a = start[i], b = start[live[(k + 1) % m]];
      const f = (b.x - a.x) * dir[i].x + (b.z - a.z) * dir[i].z;
      if (f < flip) (flip = f), (worst = i);
    }
    if (worst < 0) {
      // Dead edges take the point where their living neighbours meet.
      const q: P2[] = new Array(n);
      for (let i = 0; i < n; i++) {
        let j = i;
        while (!alive[j]) j = (j + 1) % n;
        q[i] = start[j];
      }
      return open || (area(q) > 40 && isSimple(q)) ? q : null;
    }
    alive[worst] = false;
  }
  return null;
}

/** Drop repeated points. */
export function dedupe(p: readonly P2[], eps = 0.2): P2[] {
  const o: P2[] = [];
  for (const a of p) if (!o.length || Math.hypot(a.x - o[o.length - 1].x, a.z - o[o.length - 1].z) > eps) o.push(a);
  while (o.length > 1 && Math.hypot(o[0].x - o[o.length - 1].x, o[0].z - o[o.length - 1].z) <= eps) o.pop();
  return o;
}

/** Keep the part of a polygon on the left of the line through (x, z) along d. */
export function clip(p: readonly P2[], x: number, z: number, dx: number, dz: number): P2[] {
  const o: P2[] = [];
  const side = (a: P2) => (a.x - x) * dz - (a.z - z) * dx;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], sa = side(a), sb = side(b);
    if (sa >= 0) o.push(a);
    if (sa > 0 !== sb > 0 && sa !== sb) {
      const t = sa / (sa - sb);
      o.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return dedupe(o, 0.05);
}

export interface Rect {
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** Turn about +y (three.js sense): the box's own x axis points along (cos, −sin). */
  angle: number;
}

/** Smallest upright box round a polygon, lined up with one of its edges. */
export function minRect(p: readonly P2[]): Rect {
  let best: Rect | null = null, bestA = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 2) continue;
    const c = (b.x - a.x) / l, s = -(b.z - a.z) / l;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of p) {
      const u = q.x * c - q.z * s, v = q.x * s + q.z * c;
      (u0 = Math.min(u0, u)), (u1 = Math.max(u1, u)), (v0 = Math.min(v0, v)), (v1 = Math.max(v1, v));
    }
    const A = (u1 - u0) * (v1 - v0);
    if (A < bestA) {
      bestA = A;
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
      best = { x: u * c + v * s, z: -u * s + v * c, hx: (u1 - u0) / 2, hz: (v1 - v0) / 2, angle: Math.atan2(s, c) };
    }
  }
  return best ?? { ...centroid(p), hx: 1, hz: 1, angle: 0 };
}

/** Grow a box inside a polygon from a start point, each side until it meets the edge or its limit. Null if the start is outside. */
export function fitRect(p: readonly P2[], x: number, z: number, angle: number, maxX: number, maxZ: number, step = 1): Rect | null {
  const c = Math.cos(angle), s = Math.sin(angle);
  const l = p.map((q) => ({ x: q.x * c - q.z * s, z: q.x * s + q.z * c }));
  const cu = x * c - z * s, cv = x * s + z * c;
  if (!inside(l, cu, cv)) return null;
  let u0 = cu - 0.5, u1 = cu + 0.5, v0 = cv - 0.5, v1 = cv + 0.5;
  const ok = (a0: number, a1: number, b0: number, b1: number) => {
    if (!inside(l, a0, b0) || !inside(l, a1, b0) || !inside(l, a1, b1) || !inside(l, a0, b1)) return false;
    for (const q of l) if (q.x > a0 && q.x < a1 && q.z > b0 && q.z < b1) return false;
    return true;
  };
  if (!ok(u0, u1, v0, v1)) return null;
  for (let go = true; go; ) {
    go = false;
    if (u1 - u0 + step <= maxX && ok(u0 - step, u1, v0, v1)) (u0 -= step), (go = true);
    if (u1 - u0 + step <= maxX && ok(u0, u1 + step, v0, v1)) (u1 += step), (go = true);
    if (v1 - v0 + step <= maxZ && ok(u0, u1, v0 - step, v1)) (v0 -= step), (go = true);
    if (v1 - v0 + step <= maxZ && ok(u0, u1, v0, v1 + step)) (v1 += step), (go = true);
  }
  const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
  return { x: u * c + v * s, z: -u * s + v * c, hx: (u1 - u0) / 2, hz: (v1 - v0) / 2, angle };
}

/** Do two turned boxes overlap (grown by `gap` in all)? Separating axes. */
export function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const [p, q] of [[a, b], [b, a]]) {
    const c = Math.cos(p.angle), s = Math.sin(p.angle), cd = Math.abs(Math.cos(p.angle - q.angle)), sd = Math.abs(Math.sin(p.angle - q.angle));
    if (Math.abs(dx * c - dz * s) > p.hx + q.hx * cd + q.hz * sd + gap) return false;
    if (Math.abs(dx * s + dz * c) > p.hz + q.hx * sd + q.hz * cd + gap) return false;
  }
  return true;
}

/** Catmull-Rom through the points, resampled about every `step` metres. */
export function curve(pts: readonly P2[], step = 12): P2[] {
  const o: P2[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(1, Math.round(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      o.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  o.push(pts[pts.length - 1]);
  return o;
}
