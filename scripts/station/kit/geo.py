"""Geometry in numpy: every primitive has real bevels, face-weighted normals and its own lightmap charts.

A Geo is a bag of vertices (position, normal, uv in metres, chart, material slot) and triangles. The uv does two jobs: it
lays the tiling detail (so a weave is the same size everywhere) and, chart by chart, it is the unwrapping for the lightmap.
Local frame of every part: x right, y up, z out of the wall towards you. Metres.
"""
import math
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.geometry import tessellate_polygon

SMOOTH = math.cos(math.radians(38))


class Geo:
    def __init__(self):
        self.v, self.n, self.uv, self.c, self.m, self.t = [], [], [], [], [], []
        self.nv = 0
        self.nc = 0
        self.slots = []

    # ------------------------------------------------------------ building
    def slot(self, mat):
        if mat not in self.slots:
            self.slots.append(mat)
        return self.slots.index(mat)

    def chart(self):
        self.nc += 1
        return self.nc - 1

    def verts(self, v, n, uv, chart, mat):
        v = np.asarray(v, float).reshape(-1, 3)
        k = len(v)
        n = np.asarray(n, float).reshape(-1, 3)
        if len(n) == 1:
            n = np.repeat(n, k, 0)
        self.v.append(v), self.n.append(n), self.uv.append(np.asarray(uv, float).reshape(-1, 2))
        self.c.append(np.full(k, chart, np.int32)), self.m.append(np.full(k, self.slot(mat), np.int32))
        self.nv += k
        return self.nv - k

    def tris(self, t):
        self.t.append(np.asarray(t, np.int64).reshape(-1, 3))

    def grid(self, P, N, UV, mat, chart=None, flip=False):
        """A patch of quads from [i][j] arrays (i along u, j along v), facing dP/di x dP/dj."""
        P = np.asarray(P, float)
        a, b = P.shape[:2]
        at = self.verts(P.reshape(-1, 3), np.asarray(N, float).reshape(-1, 3), np.asarray(UV, float).reshape(-1, 2), self.chart() if chart is None else chart, mat)
        i, j = np.meshgrid(np.arange(a - 1), np.arange(b - 1), indexing="ij")
        q = (at + i * b + j).ravel()
        A, B, C, D = q, q + b, q + b + 1, q + 1
        t = np.stack([np.stack([A, B, C], 1), np.stack([A, C, D], 1)], 1).reshape(-1, 3)
        self.tris(t[:, ::-1] if flip else t)

    def add(self, o, M=None):
        """Merge another Geo in (optionally moved)."""
        o = o.packed()
        if M is not None:
            o = o.moved(M)
        remap = np.array([self.slot(s) for s in o.slots] or [0], np.int32)
        self.v.append(o.v[0]), self.n.append(o.n[0]), self.uv.append(o.uv[0]), self.c.append(o.c[0] + self.nc), self.m.append(remap[o.m[0]])
        self.t.append(o.t[0] + self.nv)
        self.nv += o.nv
        self.nc += o.nc
        return self

    # ------------------------------------------------------------ finishing
    def packed(self):
        if len(self.v) != 1:
            cat = lambda a, w, d: np.concatenate(a) if a else np.zeros((0, w) if w > 1 else 0, d)
            self.v, self.n, self.uv = [cat(self.v, 3, float)], [cat(self.n, 3, float)], [cat(self.uv, 2, float)]
            self.c, self.m, self.t = [cat(self.c, 1, np.int32)], [cat(self.m, 1, np.int32)], [cat(self.t, 3, np.int64)]
        return self

    def moved(self, M):
        self.packed()
        o = Geo()
        R = np.array(M.to_3x3())
        o.v = [self.v[0] @ R.T + np.array(M.translation)]
        k = np.linalg.inv(R).T
        n = self.n[0] @ k.T
        o.n = [n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)]
        t = self.t[0]
        o.t = [t[:, ::-1] if np.linalg.det(R) < 0 else t]
        o.uv, o.c, o.m, o.nv, o.nc, o.slots = [self.uv[0]], [self.c[0]], [self.m[0]], self.nv, self.nc, list(self.slots)
        return o

    def bounds(self):
        self.packed()
        return self.v[0].min(0), self.v[0].max(0)


# ---------------------------------------------------------------- outlines
def circle(r, seg=20, cx=0.0, cy=0.0, a0=0.0):
    a = a0 + np.arange(seg) / seg * 2 * math.pi
    return np.stack([cx + r * np.cos(a), cy + r * np.sin(a)], 1)


def rect(w, h, r=0.0, seg=4, cx=0.0, cy=0.0):
    """Counter-clockwise rectangle about (cx, cy); corners rounded by r."""
    w, h = w / 2, h / 2
    r = min(r, w * 0.999, h * 0.999)
    out = []
    for sx, sy, a in ((1, -1, -90), (1, 1, 0), (-1, 1, 90), (-1, -1, 180)):
        if r <= 0:
            out.append((cx + sx * w, cy + sy * h))
        else:
            for k in range(seg + 1):
                t = math.radians(a + 90 * k / seg)
                out.append((cx + sx * (w - r) + r * math.cos(t), cy + sy * (h - r) + r * math.sin(t)))
    return np.array(out)


def rects(w, h, corners, seg=5, cx=0, cy=0):
    """A rectangle whose four corners (se, ne, nw, sw) have their own radius."""
    out = []
    for (sx, sy, a), r in zip(((1, -1, -90), (1, 1, 0), (-1, 1, 90), (-1, -1, 180)), corners):
        X, Y = cx + sx * w / 2, cy + sy * h / 2
        if r <= 0:
            out.append((X, Y))
            continue
        for k in range(seg + 1):
            t = math.radians(a + 90 * k / seg)
            out.append((X - sx * r + r * math.cos(t), Y - sy * r + r * math.sin(t)))
    return np.array(out)


def _edges(P):
    d = np.roll(P, -1, 0) - P
    L = np.linalg.norm(d, axis=1)
    d = d / np.maximum(L, 1e-9)[:, None]
    return np.stack([d[:, 1], -d[:, 0]], 1), L


def _loop(P):
    """Per corner: outward normals before and after it, whether it is smooth, and the mitre offset."""
    en, L = _edges(P)
    a, b = np.roll(en, 1, 0), en
    dot = (a * b).sum(1)
    mid = a + b
    mid /= np.maximum(np.linalg.norm(mid, axis=1, keepdims=True), 1e-9)
    mitre = mid / np.maximum(np.sqrt((1 + np.clip(dot, -0.9, 1)) / 2), 0.35)[:, None]
    smooth = dot > SMOOTH
    na = np.where(smooth[:, None], mid, a)
    nb = np.where(smooth[:, None], mid, b)
    return en, L, na, nb, smooth, mitre


def _band(g, rings, mat, chart=None, planar=None):
    """Quads between consecutive rings of one outline. Each ring: (points Nx3, normal-before Nx3, normal-after Nx3). A corner that is smooth in
    every ring is one vertex, a sharp one two."""
    n = len(rings[0][0])
    P0 = rings[0][0]
    step = np.linalg.norm(np.roll(P0, -1, 0) - P0, axis=1)
    s = np.concatenate([[0], np.cumsum(step)])
    ch = g.chart() if chart is None else chart
    one = np.ones(n, bool)
    for _, na, nb in rings:
        one &= np.abs(na - nb).max(1) < 1e-6
    # vertices round the ring: (corner, which normal, distance along)
    items, first, last = [], np.empty(n, int), np.empty(n, int)
    for i in range(n):
        if i == 0:
            first[0] = len(items)
            items.append((0, 1, 0.0))
        elif one[i]:
            first[i] = last[i - 1] = len(items)
            items.append((i, 1, s[i]))
        else:
            last[i - 1] = len(items)
            items.append((i, 0, s[i]))
            first[i] = len(items)
            items.append((i, 1, s[i]))
    if planar is not None and one[0]:
        last[n - 1] = 0
    else:
        last[n - 1] = len(items)
        items.append((0, 0, s[n]))
    k = np.array([q[0] for q in items])
    after = np.array([q[1] for q in items], bool)
    u = np.array([q[2] for q in items])
    base, h, prev = [], 0.0, None
    for P, na, nb in rings:
        if prev is not None and planar is None:
            h += float(np.abs(P - prev).max())
        prev = P
        v = P[k]
        nn = np.where(after[:, None], nb[k], na[k])
        uv = np.stack([u, np.full(len(k), h)], 1) if planar is None else v[:, planar]
        base.append(g.verts(v, nn, uv, ch, mat))
    for a, b in zip(base[:-1], base[1:]):
        g.tris(np.concatenate([np.stack([a + first, a + last, b + last], 1), np.stack([a + first, b + last, b + first], 1)]))


def _fill(g, loops, z, mat, chart, down=False):
    pts = np.concatenate(loops)
    k = [[Vector((p[0], p[1], 0)) for p in L] for L in loops]
    t = np.array(tessellate_polygon(k), np.int64).reshape(-1, 3)
    a, b, c = pts[t[:, 0]], pts[t[:, 1]], pts[t[:, 2]]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    t = t[np.abs(area) > 1e-12]
    area = area[np.abs(area) > 1e-12]
    t[area < 0] = t[area < 0][:, ::-1]
    v = np.concatenate([pts, np.full((len(pts), 1), z)], 1)
    at = g.verts(v, [0, 0, -1 if down else 1], pts, chart, mat)
    g.tris((t[:, ::-1] if down else t) + at)


def prism(outline, t, mat, c=0.0015, holes=(), z=0.0, back=False, side=True, side_mat=None, hole_depth=None, round_=False):
    """An outline pushed out from z to z + t, front edge chamfered by c (face-weighted normals: it catches the light like a
    rolled edge). holes: outlines cut through. back: close it behind. hole_depth: how far the walls of the holes go."""
    g = Geo()
    P = np.asarray(outline, float)
    side_mat = side_mat or mat
    front = g.chart()
    top = z + t
    c = min(c, t * 0.49) if side else c
    loops = []

    def ring3(p, zz):
        return np.concatenate([p, np.full((len(p), 1), zz)], 1)

    def n3(n, nz=0.0):
        return np.concatenate([n, np.full((len(n), 1), nz)], 1)

    def contour(Q, sign, depth):
        # sign +1 the outer edge, −1 a hole (walls face into the hole)
        Q = np.asarray(Q, float)
        _, _, na, nb, _, mit = _loop(Q)
        up = np.tile([0.0, 0.0, 1.0], (len(Q), 1))
        inner = Q - sign * mit * c if sign > 0 else Q + mit * c
        nA, nB = n3(sign * na), n3(sign * nb)
        lo, hi = ring3(Q, top - c), ring3(inner, top)
        if c > 0:
            r = [(lo, nA, nB), (hi, up, up)]
            _band(g, r if sign > 0 else r[::-1], mat, front, planar=[0, 1])
        if depth > 0:
            bot = ring3(Q, top - depth)
            r = [(bot, nA, nB), (lo, nA, nB)]
            _band(g, r if sign > 0 else r[::-1], side_mat)
        return inner

    loops.append(contour(P, 1, t if side else 0))
    for h in holes:
        loops.append(contour(h, -1, t if hole_depth is None else hole_depth))
    _fill(g, loops, top, mat, front)
    if back:
        ch = g.chart()
        _fill(g, [P], z, side_mat, ch, down=True)
    return g


def box(w, h, d, mat, c=0.002, back=False, r=0.0, seg=3):
    """A block w x h, standing d out of the wall. r rounds its four upright edges."""
    return prism(rect(w, h, r, seg), d, mat, c=c, back=back)


def bar(outline, length, mat, c=0.0015):
    """An extrusion along +x, centred, closed at both ends."""
    g = prism(outline, length, mat, c=c, back=True)
    return g.moved(Matrix(((0, 0, 1, -length / 2), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))


def lathe(profile, mat, seg=24, a0=0.0, a1=2 * math.pi):
    """Turned about z. profile: (radius, z) from the bottom/outside to the top/inside."""
    g = Geo()
    P = np.asarray(profile, float)
    d = np.diff(P, axis=0)
    L = np.linalg.norm(d, axis=1)
    keep = L > 1e-9
    n2 = np.stack([d[:, 1], -d[:, 0]], 1) / np.maximum(L, 1e-9)[:, None]
    a = np.linspace(a0, a1, seg + 1)
    ca, sa = np.cos(a), np.sin(a)
    # runs of smooth segments
    runs, cur = [], []
    for i in range(len(d)):
        if not keep[i]:
            continue
        if cur and (n2[cur[-1]] @ n2[i]) < SMOOTH:
            runs.append(cur)
            cur = []
        cur.append(i)
    if cur:
        runs.append(cur)
    for r in runs:
        idx = [r[0]] + [i + 1 for i in r]
        pts = P[idx]
        nn = np.empty((len(idx), 2))
        nn[0], nn[-1] = n2[r[0]], n2[r[-1]]
        for k in range(1, len(idx) - 1):
            q = n2[r[k - 1]] * L[r[k - 1]] + n2[r[k]] * L[r[k]]
            nn[k] = q / np.linalg.norm(q)
        level = [abs(n2[i][1]) > 0.72 for i in r]
        # Unrolled like a tube's side, a face that closes at the axis has a point as wide as its rim there: half of every facet's
        # light would be missing, dark spokes round the middle. So such a face is a chart of its own, laid out as seen from above.
        lo, hi = 0, len(r)
        if not (level[0] and level[-1]):
            if pts[-1, 0] < 1e-9:
                while level[hi - 1]:
                    hi -= 1
            if pts[0, 0] < 1e-9:
                while level[lo]:
                    lo += 1
        for i, j, top in ((0, lo, True), (lo, hi, level[0] and level[-1]), (hi, len(r), True)):
            if i == j:
                continue
            p, q = pts[i:j + 1], nn[i:j + 1]
            V = np.stack([np.outer(ca, p[:, 0]), np.outer(sa, p[:, 0]), np.tile(p[:, 1], (seg + 1, 1))], 2)
            N = np.stack([np.outer(ca, q[:, 0]), np.outer(sa, q[:, 0]), np.tile(q[:, 1], (seg + 1, 1))], 2)
            if top:
                UV = V[:, :, :2]
            else:
                h = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
                R = p[:, 0].max()
                UV = np.stack([np.repeat(((a - a0) * R)[:, None], len(p), 1), np.tile(h, (seg + 1, 1))], 2)
            g.grid(V, N, UV, mat)
    return g


# ---------------------------------------------------------------- curves
def catmull(pts, per=0.02, turn=14.0, closed=False, stiff=0.02):
    """A smooth curve through points, sampled finely only where it bends (turn: degrees per step). stiff: bends shorter than this
    (m) are eased, as a cable's own stiffness does; the ends stay where they are."""
    P = np.asarray(pts, float)
    if len(P) == 2:
        return P
    Q = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]])
    fine = []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = Q[i], Q[i + 1], Q[i + 2], Q[i + 3]
        # centripetal: no loops or overshoot where points crowd
        t0 = 0.0
        t1 = t0 + max(np.linalg.norm(p1 - p0) ** 0.5, 1e-4)
        t2 = t1 + max(np.linalg.norm(p2 - p1) ** 0.5, 1e-4)
        t3 = t2 + max(np.linalg.norm(p3 - p2) ** 0.5, 1e-4)
        t = np.linspace(t1, t2, 25)[:, None][: 24 if i < len(P) - 2 else 25]
        A1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
        A2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
        A3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
        B1 = (t2 - t) / (t2 - t0) * A1 + (t - t0) / (t2 - t0) * A2
        B2 = (t3 - t) / (t3 - t1) * A2 + (t - t1) / (t3 - t1) * A3
        fine.append((t2 - t) / (t2 - t1) * B1 + (t - t1) / (t2 - t1) * B2)
    F = np.concatenate(fine)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(F, axis=0), axis=1))])
    h = 0.004
    n, sig = int(s[-1] / h), min(stiff, s[-1] / 14)
    if n > 12 and sig > h:
        q = np.linspace(0, s[-1], n + 1)
        F = np.stack([np.interp(q, s, F[:, k]) for k in range(3)], 1)
        w = max(2, int(3 * sig / h))
        if w < n:
            k = np.exp(-0.5 * (np.arange(-w, w + 1) * h / sig) ** 2)
            G = np.concatenate([2 * F[0] - F[w:0:-1], F, 2 * F[-1] - F[-2:-w - 2:-1]])
            F = np.stack([np.convolve(G[:, j], k / k.sum(), "valid") for j in range(3)], 1)
    d = np.diff(F, axis=0)
    L = np.linalg.norm(d, axis=1)
    d /= np.maximum(L, 1e-9)[:, None]
    out, last, run = [0], d[0], 0.0
    lim = math.cos(math.radians(turn))
    for i in range(1, len(d)):
        run += L[i - 1]
        if (d[i] @ last) < lim or run > per * 12:
            out.append(i)
            last, run = d[i], 0.0
    out.append(len(F) - 1)
    return F[out]


def frames(P):
    """Tangents and a normal carried along without twisting."""
    d = np.gradient(P, axis=0)
    T = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    ref = np.array([0, 1.0, 0]) if abs(T[0][1]) < 0.8 else np.array([1.0, 0, 0])
    u = np.cross(T[0], ref)
    u /= np.linalg.norm(u)
    U = [u]
    for i in range(1, len(P)):
        u = U[-1] - T[i] * (U[-1] @ T[i])
        k = np.linalg.norm(u)
        U.append(u / k if k > 1e-6 else U[-1])
    U = np.array(U)
    return T, U, np.cross(T, U)


def tube(pts, r, mat, seg=8, per=0.02, turn=14.0, cap=True, smooth=True, ripple=None):
    """A cable or hose through points. ripple: (pitch, depth) gives real rings, as on an air duct."""
    P = catmull(pts, per, turn) if smooth else np.asarray(pts, float)
    if ripple:
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        n = max(4, int(s[-1] / ripple[0]) * 4)
        q = np.linspace(0, s[-1], n + 1)
        P = np.stack([np.interp(q, s, P[:, k]) for k in range(3)], 1)
    T, U, W = frames(P)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    a = np.linspace(0, 2 * math.pi, seg + 1)
    dirs = np.cos(a)[None, :, None] * U[:, None] + np.sin(a)[None, :, None] * W[:, None]
    R = np.full(len(P), r)
    if ripple:
        k = np.arange(len(P))
        R -= ripple[1] * (0.5 - 0.5 * np.cos(k * math.pi / 2))
        lean = np.sin(k * math.pi / 2)[:, None, None] * (ripple[1] * math.pi / ripple[0])
    V = P[:, None] + dirs * R[:, None, None]
    UV = np.stack([np.repeat(s[:, None], seg + 1, 1), np.repeat((a * r)[None], len(P), 0)], 2)
    g = Geo()
    N = dirs
    if ripple:
        N = dirs + T[:, None] * lean
        N = N / np.linalg.norm(N, axis=2, keepdims=True)
    g.grid(V, N, UV, mat)
    if cap:
        for k, sg in ((0, -1), (-1, 1)):
            ch = g.chart()
            ring = V[k][:-1]
            uv = np.stack([np.cos(a[:-1]) * r, np.sin(a[:-1]) * r], 1)
            at = g.verts(ring, T[k] * sg, uv, ch, mat)
            f = np.array([[0, i, i + 1] for i in range(1, seg - 1)])
            g.tris((f if sg > 0 else f[:, ::-1]) + at)
    return g


def strap(pts, width, normal, mat, th=0.0016, per=0.03, turn=10, smooth=True, edge_mat=None):
    """Flat webbing or tape lying along points; normal: which way its face looks (one vector or one per point)."""
    P = catmull(pts, per, turn) if smooth else np.asarray(pts, float)
    d = np.gradient(P, axis=0)
    T = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    N = np.asarray(normal, float)
    if N.ndim == 1:
        N = np.repeat(N[None], len(P), 0)
    elif len(N) != len(P):
        q = np.linspace(0, len(N) - 1, len(P))
        N = np.stack([np.interp(q, np.arange(len(N)), N[:, k]) for k in range(3)], 1)
    N = N - T * (N * T).sum(1)[:, None]
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    S = np.cross(N, T)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    g = Geo()
    w, e = width / 2, min(th, width * 0.2)
    # across: bottom edge, rolled shoulder, flat, shoulder, bottom edge
    ac = [(-w, 0, -1.0, 0.1), (-w, th * 0.6, -0.8, 0.6), (-w + e, th, 0, 1), (w - e, th, 0, 1), (w, th * 0.6, 0.8, 0.6), (w, 0, 1.0, 0.1)]
    V = np.stack([P + S * a + N * b for a, b, _, _ in ac], 1)
    NN = np.stack([S * a + N * b for _, _, a, b in ac], 1)
    NN /= np.linalg.norm(NN, axis=2, keepdims=True)
    UV = np.stack([np.stack([s, np.full(len(P), a)], 1) for a, *_ in ac], 1)
    g.grid(V, NN, UV, mat)
    return g


# ---------------------------------------------------------------- cloth
def noise3(p, seed=0):
    """Smooth value noise at points (N x 3), −1..1."""
    p = np.asarray(p, float)
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * (3 - 2 * f)
    def h(x, y, z):
        n = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144665) & 0xFFFFFFFF
        n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
        return ((n ^ (n >> 16)) & 0xFFFF) / 32767.5 - 1
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * h(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz)
    return out


def smooth_normals(v, t):
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    f = np.cross(b - a, c - a)
    n = np.zeros_like(v)
    for k in range(3):
        np.add.at(n, t[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def euler(rx=0, ry=0, rz=0):
    return Matrix.Rotation(math.radians(rz), 4, "Z") @ Matrix.Rotation(math.radians(ry), 4, "Y") @ Matrix.Rotation(math.radians(rx), 4, "X")


def place(x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1.0):
    M = Matrix.Translation((x, y, z)) @ euler(rx, ry, rz)
    return M @ Matrix.Scale(s, 4) if s != 1.0 else M


def basis(at, right, up):
    """A frame from where it stands, its right and its up."""
    r, u = Vector(right).normalized(), Vector(up)
    n = r.cross(u).normalized()
    u = n.cross(r)
    M = Matrix((r, u, n)).transposed().to_4x4()
    M.translation = Vector(at)
    return M
