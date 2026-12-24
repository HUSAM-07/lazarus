"""What the props are built with: shapes in millimetres and degrees, bevelled by Blender, with face-weighted normals and a uv in
metres; printed labels laid on whatever is under them; film and cloth from Blender's own cloth simulation; shade in the corners by
casting rays. `Obj` collects one prop; `props_build.py` writes them all to one file."""
import math
import numpy as np
import bpy
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from kit import geo as G

MM = 0.001
ART = {}  # name -> {"x", "y", "w", "h" in pixels, "mm": [w, h]}: filled by props_build from the art stage


def M4(at=(0, 0, 0), rot=(0, 0, 0)):
    """Place: millimetres, degrees (x, then y, then z)."""
    return Matrix.Translation([a * MM for a in at]) @ G.euler(*rot)


def facing(at, z, y):
    """A frame at a point (mm) whose z looks along z and whose y is as near to y as that allows."""
    z = Vector(z).normalized()
    x = Vector(y).cross(z).normalized()
    m = Matrix((x, z.cross(x), z)).transposed().to_4x4()
    m.translation = [a * MM for a in at]
    return m


def rrect(w, h, r=0.0, seg=6, cx=0, cy=0):
    return G.rect(w, h, r, seg, cx, cy)


def ellipse(a, b, seg=32, p=2.0):
    t = np.arange(seg) / seg * 2 * math.pi
    c, s = np.cos(t), np.sin(t)
    return np.stack([a * np.sign(c) * np.abs(c) ** (2 / p), b * np.sign(s) * np.abs(s) ** (2 / p)], 1)


def fillet(P, r, seg=4, closed=False):
    """Round the corners of a polyline. r: one radius or one a corner (0: leave sharp). seg None: as many steps as each is worth."""
    P = [np.asarray(p, float) for p in P]
    n = len(P)
    R = r if hasattr(r, "__len__") else [r] * n
    out = []
    for i, p in enumerate(P):
        if R[i] <= 0 or (not closed and i in (0, n - 1)):
            out.append(p)
            continue
        a, b = P[i - 1] - p, P[(i + 1) % n] - p
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        a, b = a / la, b / lb
        ang = math.acos(max(-1, min(1, a @ b)))
        if ang > 3.1 or ang < 0.02:
            out.append(p)
            continue
        d = min(R[i] / math.tan(ang / 2), la * 0.49, lb * 0.49)
        rr = d * math.tan(ang / 2)
        mid = (a + b) / np.linalg.norm(a + b)
        c = p + mid * (rr / math.sin(ang / 2))
        u, v = p + a * d - c, p + b * d - c
        tot = math.acos(max(-1, min(1, (u @ v) / (rr * rr))))
        m = seg or (1 if R[i] < 1.1 else 2 if R[i] < 3.1 else 3)
        for k in range(m + 1):
            t = k / m
            out.append(c + (math.sin((1 - t) * tot) * u + math.sin(t * tot) * v) / math.sin(tot))
    return np.array(out)


def temp(name="t", verts=(), faces=()):
    me = bpy.data.meshes.new(name)
    if len(verts):
        me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(int(i) for i in f) for f in faces])
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def gear(r, d, n, duty=0.5, slope=0.12):
    """A ribbed round outline: n ribs standing d proud of r - d."""
    out = []
    for i in range(n):
        for u, q in ((0, r - d), (slope, r), (duty, r), (duty + slope, r - d)):
            a = 2 * math.pi * (i + u) / n
            out.append((q * math.cos(a), q * math.sin(a)))
    return np.array(out)


def along(P, f):
    """Softness by how far along a path (mm) a point is: f(0..1)."""
    P = G.catmull(np.asarray(P, float) * MM, 0.004, 4)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    return lambda v: np.array([f(s[((P - q) ** 2).sum(1).argmin()] / s[-1]) for q in v])


HOOP = lambda u: math.sin(math.pi * u) ** 1.5     # held at both ends
TAIL = lambda u: u ** 1.7                         # held at the start


def solid_of(outline, t, holes=()):
    """An outline (mm) pushed out along z from 0 to t: a closed Blender object in metres."""
    bm = bmesh.new()
    loops = [np.asarray(outline, float)] + [np.asarray(h, float) for h in holes]
    if len(loops) == 1:
        lo = [bm.verts.new((p[0] * MM, p[1] * MM, 0)) for p in loops[0]]
        hi = [bm.verts.new((p[0] * MM, p[1] * MM, t * MM)) for p in loops[0]]
        bm.faces.new(lo[::-1]), bm.faces.new(hi)
        for i in range(len(lo)):
            j = (i + 1) % len(lo)
            bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    else:
        from mathutils.geometry import tessellate_polygon
        pts = np.concatenate(loops)
        tri = tessellate_polygon([[Vector((p[0], p[1], 0)) for p in L] for L in loops])
        lo = [bm.verts.new((p[0] * MM, p[1] * MM, 0)) for p in pts]
        hi = [bm.verts.new((p[0] * MM, p[1] * MM, t * MM)) for p in pts]
        for a, b, c in tri:
            if (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]) < 0:
                b, c = c, b
            bm.faces.new((hi[a], hi[b], hi[c])), bm.faces.new((lo[a], lo[c], lo[b]))
        k = 0
        for q, L in enumerate(loops):
            n = len(L)
            for i in range(n):
                a, b = k + i, k + (i + 1) % n
                try:
                    bm.faces.new((lo[a], lo[b], hi[b], hi[a]))
                except ValueError:
                    pass
            k += n
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.dissolve_limit(bm, angle_limit=0.001, verts=bm.verts, edges=bm.edges)
    o = temp()
    bm.to_mesh(o.data)
    bm.free()
    return o


def evaluated(o):
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    return bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)


def cut(o, *tools, op="DIFFERENCE"):
    """o minus the others (which go away)."""
    for t in tools:
        m = o.modifiers.new("c", "BOOLEAN")
        m.operation, m.object, m.solver = op, t, "EXACT"
    me = evaluated(o)
    o.modifiers.clear()
    o.data = me
    for t in tools:
        bpy.data.objects.remove(t)
    return o


def moved(o, at=(0, 0, 0), rot=(0, 0, 0)):
    o.data.transform(M4(at, rot))
    return o


class Obj:
    def __init__(self, name):
        self.name = name
        self.chunks = []  # dicts: v, n, uv (metres, or 0..1 on the sheet for print), m (names' index), s (softness), t
        self.mats = []
        self.k = 0

    def mat(self, name):
        if name not in self.mats:
            self.mats.append(name)
        return self.mats.index(name)

    def put(self, v, n, uv, mat, t, soft=0.0, M=None, seed=None, ao=1.0, art=0):
        v, n, uv, t = np.asarray(v, float).reshape(-1, 3), np.asarray(n, float).reshape(-1, 3), np.asarray(uv, float).reshape(-1, 2), np.asarray(t, np.int64).reshape(-1, 3)
        if M is not None:
            R = np.array(M.to_3x3())
            v = v @ R.T + np.array(M.translation)
            n = n @ np.linalg.inv(R)
            if np.linalg.det(R) < 0:
                t = t[:, ::-1]
        n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        # Every triangle faces the way its corners say (the kit's hoses come wound the other way).
        t = np.where((np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]) * n[t].sum(1)).sum(1)[:, None] < 0, t[:, ::-1], t)
        self.k += 1
        self.chunks.append({"v": v, "n": n, "uv": uv, "m": np.full(len(v), self.mat(mat)) if isinstance(mat, str) else np.asarray(mat), "t": t,
                            "s": soft(v) if callable(soft) else np.broadcast_to(np.asarray(soft, float), len(v)).copy(), "seed": self.k if seed is None else seed, "ao": np.full(len(v), float(ao)), "p": np.full(len(v), art)})
        return self

    # ---------------------------------------------------------------- hard things
    def mesh(self, o, mat, at=(0, 0, 0), rot=(0, 0, 0), b=0.6, seg=2, angle=32, M=None, uv="box", soft=0.0, seed=None, keep=False, smooth=None):
        """A Blender object (metres): bevelled b mm wide, smooth across the bevels, its faces flat."""
        me = o.data
        if b <= 0.9:
            seg = 1  # a bevel this small is a glint, not a shape
        if b:
            k = o.modifiers.new("b", "BEVEL")
            k.width, k.segments, k.limit_method, k.angle_limit = b * MM, seg, "ANGLE", math.radians(angle)
            k.use_clamp_overlap, k.miter_outer, k.harden_normals = True, "MITER_ARC", False
        w = evaluated(o)
        if smooth is None:
            smooth = 180 if b else 32
        w.polygons.foreach_set("use_smooth", np.ones(len(w.polygons), bool))
        if smooth < 180:
            w.set_sharp_from_angle(angle=math.radians(smooth))
        o.modifiers.clear()
        o.data = w
        if b:
            k = o.modifiers.new("n", "WEIGHTED_NORMAL")
            k.keep_sharp, k.weight = True, 90
        w = evaluated(o)
        w.calc_loop_triangles()
        nl, nt = len(w.loops), len(w.loop_triangles)
        co, vi, no, lt = np.empty(len(w.vertices) * 3), np.empty(nl, np.int64), np.empty(nl * 3), np.empty(nt * 3, np.int64)
        w.vertices.foreach_get("co", co), w.loops.foreach_get("vertex_index", vi), w.corner_normals.foreach_get("vector", no), w.loop_triangles.foreach_get("loops", lt)
        co, no = co.reshape(-1, 3), no.reshape(-1, 3)
        pn, ls, lc = np.empty(len(w.polygons) * 3), np.empty(len(w.polygons), np.int64), np.empty(len(w.polygons), np.int64)
        w.polygons.foreach_get("normal", pn), w.polygons.foreach_get("loop_start", ls), w.polygons.foreach_get("loop_total", lc)
        pn = pn.reshape(-1, 3)
        face = np.repeat(np.arange(len(ls)), lc)
        ax = np.abs(pn).argmax(1)[face]
        p = co[vi]
        if uv == "box":
            U = np.where(ax == 0, p[:, 2], p[:, 0])
            V = np.where(ax == 1, p[:, 2], p[:, 1])
            q = np.stack([U, V], 1) + 0.05 * ax[:, None]
        elif uv == "flat":
            q = p[:, :2]
        elif uv == "side":  # along x whatever the face: brushed bars, wood
            q = np.stack([p[:, 0], p[:, 1] + p[:, 2]], 1)
        else:
            q = uv(p)
        key = np.concatenate([vi[:, None], np.round(no * 400), np.round(q * 20000)], 1).astype(np.int64)
        _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
        T = back.reshape(-1)[lt].reshape(-1, 3)
        T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
        self.put(p[first], no[first], q[first] - q[first].min(0), mat, T, soft, (M or M4(at, rot)), seed)
        if not keep:
            bpy.data.objects.remove(o)
        return self

    def box(self, w, h, d, mat, at=(0, 0, 0), rot=(0, 0, 0), b=0.6, seg=2, **k):
        """Centred on its middle."""
        o = solid_of([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], d)
        moved(o, (0, 0, -d / 2))
        return self.mesh(o, mat, at, rot, b=min(b, min(w, h, d) * 0.48), seg=seg, **k)

    def slab(self, outline, t, mat, at=(0, 0, 0), rot=(0, 0, 0), b=0.5, seg=2, holes=(), angle=32, **k):
        """An outline standing t high on z = 0."""
        return self.mesh(solid_of(outline, t, holes), mat, at, rot, b=b, seg=seg, angle=angle, **k)

    def turn(self, profile, mat, at=(0, 0, 0), rot=(0, 0, 0), seg=32, r=0.0, a0=0, a1=360, M=None, **k):
        """Turned about its z. profile: (radius, z) in mm, going up the outside, in over the top; r rounds its corners."""
        P = np.asarray(fillet(profile, r, None) if r else profile, float) * MM
        seg = min(seg, int(8 + 5.5 * math.sqrt(P[:, 0].max() / MM)))  # small round things need fewer sides
        return self.geo(G.lathe(P, "x", seg, math.radians(a0), math.radians(a1)), mat, at, rot, M=M, **k)

    def rod(self, r, L, mat, at=(0, 0, 0), rot=(0, 0, 0), b=0.4, seg=28, **k):
        """A round bar along z, centred, with rounded ends."""
        b = min(b, r * 0.9, L * 0.45)
        return self.turn([(0, -L / 2), (r, -L / 2), (r, L / 2), (0, L / 2)], mat, at, rot, seg, r=[0, b, b, 0] if b else 0, **k)

    def geo(self, g, mat, at=(0, 0, 0), rot=(0, 0, 0), M=None, soft=0.0, **k):
        """One of the kit's shapes (metres), all in one material."""
        g = g.packed()
        return self.put(g.v[0], g.n[0], g.uv[0] - g.uv[0].min(0), mat, g.t[0], soft, M or M4(at, rot), **k)

    def tube(self, pts, r, mat, seg=10, turn=12, soft=0.0, M=None, smooth=True, cap=True, per=0.02, stiff=None, **k):
        P = np.asarray(pts, float) * MM
        if mat.startswith("cord"):
            seg, turn = min(seg, 6), min(turn, 6)  # thin: fewer sides, more bends
        if smooth and len(P) > 2:
            P = G.catmull(P, per, turn, stiff=0.02 if stiff is None else stiff * MM)
        return self.geo(G.tube(P, r * MM, "x", seg, smooth=False, cap=cap), mat, M=M or Matrix(), soft=soft, **k)

    def strap(self, pts, width, normal, mat, th=1.2, soft=0.0, M=None, turn=8, smooth=True, both=True, stiff=0.02, **k):
        P = np.asarray(pts, float) * MM
        if smooth:
            n0 = len(P)
            P = G.catmull(P, 0.01, turn, stiff=stiff)
            if np.ndim(normal) == 2:
                q = np.linspace(0, n0 - 1, len(P))
                normal = np.stack([np.interp(q, np.arange(n0), np.asarray(normal, float)[:, i]) for i in range(3)], 1)
        N = np.asarray(normal, float)
        self.geo(G.strap(P, width * MM, N, "x", th * MM / (2 if both else 1), smooth=False), mat, M=M or Matrix(), soft=soft, **k)
        if both:
            self.geo(G.strap(P, width * MM, -N, "x", th * MM / 2, smooth=False), mat, M=M or Matrix(), soft=soft, seed=self.k, **k)
        return self

    def loft(self, rings, mat, cap=(True, True), at=(0, 0, 0), rot=(0, 0, 0), M=None, b=0.0, seg=2, angle=40, smooth=38, uv="box", **k):
        """Skin over rings of points (mm, equal counts, counter-clockwise seen from the end they run to)."""
        R = [np.asarray(r, float) for r in rings]
        n = len(R[0])
        v = np.concatenate(R) * MM
        f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(R) - 1) for j in range(n)]
        if cap[0]:
            f.append(tuple(range(n))[::-1])
        if cap[1]:
            f.append(tuple((len(R) - 1) * n + j for j in range(n)))
        o = temp("loft", v, f)
        return self.mesh(o, mat, at, rot, b=b, seg=seg, angle=angle, M=M, uv=uv, smooth=smooth, **k)

    def screw(self, r, at, rot=(0, 0, 0), mat="steel", M=None):
        """A small cross-head screw; its face on z = 0 of its place, looking along z."""
        M = M or M4(at, rot)
        self.turn([(r, -0.2), (r, r * 0.12), (r * 0.8, r * 0.3), (0, r * 0.36)], mat, M=M, seg=18, r=[0, r * 0.12, r * 0.2, 0])
        for a in (0, 90):
            self.box(r * 1.15, r * 0.26, 0.12, "void", M=M @ M4((0, 0, r * 0.35), (0, 0, a + 20)), b=0)
        return self

    # ---------------------------------------------------------------- print
    def surface(self, skip=0):
        V, T, n = [], [], 0
        for c in self.chunks[: len(self.chunks) - skip or None]:
            V.append(c["v"]), T.append(c["t"] + n)
            n += len(c["v"])
        return BVHTree.FromPolygons(np.concatenate(V).tolist(), np.concatenate(T).tolist(), all_triangles=True)

    def label(self, name, at, z=(0, 0, 1), y=(0, 1, 0), mat="print", grid=(1, 1), scale=1.0, lift=0.05, on=True, bvh=None, size=None, crop=None, soft=0.0, far=30, M=None):
        """A printed rectangle from the sheet laid on what is under it (seen from along z). grid: how finely it follows a curve.
        on=False: flat where it is. crop: (x0, y0, x1, y1) of the rectangle, 0..1."""
        a = ART[name]
        c = crop or (0, 0, 1, 1)
        w, h = size or (a["mm"][0] * scale * (c[2] - c[0]), a["mm"][1] * scale * (c[3] - c[1]))
        M = M or facing(at, z, y)
        R = M.to_3x3()
        d = R @ Vector((0, 0, 1))
        nx, ny = grid
        bvh = bvh or (self.surface() if on else None)
        V, N, UV = [], [], []
        for j in range(ny + 1):
            for i in range(nx + 1):
                p = M @ Vector(((i / nx - 0.5) * w * MM, (j / ny - 0.5) * h * MM, 0))
                n = d
                if bvh:
                    hit, hn, _, _ = bvh.ray_cast(p + d * far * MM, -d, 2 * far * MM)
                    if hit is not None:
                        n = hn if hn @ d > 0 else -hn
                        p = hit
                V.append(p + n * lift * MM), N.append(n)
                UV.append((a["x"] + a["w"] * (c[0] + (c[2] - c[0]) * i / nx), a["y"] + a["h"] * (c[1] + (c[3] - c[1]) * (1 - j / ny))))
        T = []
        for j in range(ny):
            for i in range(nx):
                q = j * (nx + 1) + i
                T += [(q, q + 1, q + nx + 2), (q, q + nx + 2, q + nx + 1)]
        V, T = np.array(V), np.array(T)
        if grid != (1, 1):  # normals of the sheet itself: the ones under it are flat a face
            N = G.smooth_normals(V, T)
        return self.put(V, N, np.array(UV) / np.array([ART["sheet"]["w"], ART["sheet"]["h"]]), mat, T, soft, art=1)

    def wrap(self, name, r, z0, z1, a0, a1, mat="print", M=None, seg=24, lift=0.05, crop=None, flip=False):
        """Print round a cylinder about z (mm, degrees), reading left to right as the angle grows; flip: upside down."""
        a = ART[name]
        c = crop or (0, 0, 1, 1)
        t = np.radians(np.linspace(a0, a1, seg + 1))
        ro = np.asarray(r, float) if np.ndim(r) else np.array([r, r], float)
        V, N, UV = [], [], []
        tilt = (ro[0] - ro[1]) / max(z1 - z0, 1e-6)
        for k, z in enumerate((z0, z1)):
            for i, q in enumerate(t):
                rr = (ro[k] + lift) * MM
                V.append((math.cos(q) * rr, math.sin(q) * rr, z * MM)), N.append((math.cos(q), math.sin(q), tilt))
                u, v = i / seg, 1 - k
                if flip:
                    u, v = 1 - u, 1 - v
                UV.append((a["x"] + a["w"] * (c[0] + (c[2] - c[0]) * u), a["y"] + a["h"] * (c[1] + (c[3] - c[1]) * v)))
        n = seg + 1
        T = [q for i in range(seg) for q in ((i, i + 1, n + i + 1), (i, n + i + 1, n + i))]
        return self.put(V, N, np.array(UV) / np.array([ART["sheet"]["w"], ART["sheet"]["h"]]), mat, T, 0, M, art=1)

    # ---------------------------------------------------------------- finish
    def packed(self):
        off, V, N, U, Mt, S, T, K, A, P = 0, [], [], [], [], [], [], [], [], []
        for c in self.chunks:
            V.append(c["v"]), N.append(c["n"]), U.append(c["uv"]), Mt.append(c["m"]), S.append(c["s"]), T.append(c["t"] + off), K.append(np.full(len(c["v"]), c["seed"])), A.append(c["ao"]), P.append(c["p"])
            off += len(c["v"])
        return {k: np.concatenate(x) for k, x in zip("vnumstkap", (V, N, U, Mt, S, T, K, A, P))}


# -------------------------------------------------------------------- shade
def _dirs(n):
    i = np.arange(n) + 0.5
    ph = math.pi * (1 + 5 ** 0.5) * i
    z = np.sqrt(1 - i / n)  # cosine-weighted
    r = np.sqrt(1 - z * z)
    return np.stack([np.cos(ph) * r, np.sin(ph) * r, z], 1)


def shade(p, rays=56, reach=0.05, clear=()):
    """How much of the room each vertex sees past the object itself, 0..1; and the same before the buried
    corners are filled in. clear: materials that hide nothing."""
    v, n, t = p["v"], p["n"], p["t"]
    keep = ~np.isin(p["m"][t[:, 0]], list(clear))
    bvh = BVHTree.FromPolygons(v.tolist(), t[keep].tolist(), all_triangles=True)
    key = np.round(np.concatenate([v * 20000, n * 6], 1)).astype(np.int64)
    _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
    D = _dirs(rays)

    def seen(at, z):
        """None: inside something solid, or as good as."""
        x = np.cross(z, (0, 1, 0) if abs(z[1]) < 0.8 else (1, 0, 0))
        x /= np.linalg.norm(x)
        W = D[:, :1] * x + D[:, 1:2] * np.cross(z, x) + D[:, 2:] * z
        o = Vector(at + z * 0.0003)
        s, inner = 0.0, 0
        for w in W.tolist():
            w = Vector(w)
            h = bvh.ray_cast(o, w, reach)
            s += 1.0 if h[0] is None else 0.75 * (h[3] / reach) ** 1.5
            inner += h[0] is not None and h[1] @ w > 0
        return None if inner > rays * 0.5 or s < rays * 0.04 else s / rays
    out = [seen(v[i], n[i]) for i in first]
    raw = np.array([0.0 if x is None else x for x in out])[back.reshape(-1)] * p["a"]
    # A corner buried in another part says nothing of the face it belongs to: ask in the middle of the faces round it.
    back = back.reshape(-1)
    lost, sums = {k for k, x in enumerate(out) if x is None}, {}
    for a in t[keep]:
        mine = [k for k in back[a].tolist() if k in lost]
        if mine:
            m = n[a].sum(0)
            x = seen(v[a].mean(0), m / max(np.linalg.norm(m), 1e-9))
            for k in mine if x is not None else ():
                sums.setdefault(k, []).append(x)
    for k in sums:
        out[k] = float(np.mean(sums[k]))
    # Slivers along an edge have their middles buried too: they take after the rest of their face.
    for _ in range(4):
        more = {}
        for a in back[t[keep]].tolist():
            known = [out[k] for k in a if out[k] is not None]
            for k in a if known else ():
                if out[k] is None:
                    more.setdefault(k, []).extend(known)
        for k, x in more.items():
            out[k] = float(np.mean(x))
    out = [0.0 if x is None else x for x in out]
    return np.array(out)[back] * p["a"], raw


# -------------------------------------------------------------------- cloth
def cloth(o, frames=50, pressure=0.0, stiff=40.0, bend=0.4, shrink=0.0, mass=0.3, pin=None, wind=None, collide=False, damping=8, quality=8, air=1.0):
    """Run Blender's cloth on an object made ten times too big (it behaves better there) and freeze it."""
    m = o.modifiers.new("cloth", "CLOTH")
    s, c = m.settings, m.collision_settings
    s.quality, s.mass, s.air_damping = quality, mass, air
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness, s.bending_stiffness = stiff * 0.4, bend
    s.tension_damping = s.compression_damping = s.shear_damping = damping
    s.bending_damping = 0.5
    s.effector_weights.gravity = 0
    s.shrink_min = shrink
    if pressure:
        s.use_pressure, s.uniform_pressure_force, s.use_pressure_volume = True, pressure, False
    if pin is not None:
        g = o.vertex_groups.new(name="pin")
        for i, w in pin:
            g.add([int(i)], float(w), "REPLACE")
        s.vertex_group_mass = "pin"
    c.use_collision = False
    c.use_self_collision = collide
    if collide:
        c.self_distance_min = 0.004
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 1, frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    me = evaluated(o)
    o.modifiers.clear()
    o.data = me
    return o


def verts_of(o):
    a = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


def pillow(w, h, nx, ny, seal=(6, 6, 6, 6), pressure=1.0, seed=1, rough=0.6, lines=(), **k):
    """Two sheets of film joined round the edge (seal: how wide the joint is at left, right, bottom, top, mm) and blown up a little.
    lines: heights (mm from the middle) where they are joined all across. Returns front and back as (ny+1) x (nx+1) x 3 in mm."""
    X, Y = np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-h / 2, h / 2, ny + 1)
    x, y = np.meshgrid(X, Y)
    one = (x < -w / 2 + seal[0]) | (x > w / 2 - seal[1]) | (y < -h / 2 + seal[2]) | (y > h / 2 - seal[3])
    for q in lines:
        one |= np.abs(y - q) < h / ny * 0.6
    P = np.stack([x, y, 0 * x], 2).reshape(-1, 3)
    z = G.noise3(np.stack([x.ravel() / 23, y.ravel() / 23, 0 * x.ravel()], 1), seed) * rough
    one = one.ravel()
    n = len(P)
    back = np.where(one, np.arange(n), 0)
    back[~one] = n + np.arange((~one).sum())
    V = np.concatenate([P + np.stack([0 * z, 0 * z, z + np.where(one, 0, 0.5)], 1), (P + np.stack([0 * z, 0 * z, z - 0.5], 1))[~one]])
    F = []
    for j in range(ny):
        for i in range(nx):
            q = j * (nx + 1) + i
            a = (q, q + 1, q + nx + 2, q + nx + 1)
            F.append(a)
            b = tuple(int(back[i_]) for i_ in a)
            if b != a:
                F.append(b[::-1])
    o = cloth(temp("pillow", V * 0.01, F), pressure=pressure, **k)
    W = verts_of(o) * 100
    bpy.data.objects.remove(o)
    return W[:n].reshape(ny + 1, nx + 1, 3), W[back].reshape(ny + 1, nx + 1, 3), one.reshape(ny + 1, nx + 1)


def sheet(o, P, mat, flip=False, M=None, soft=0.0, uv=None, lift=0.0, seed=None, mats=None, ao=1.0):
    """A grid of points (rows x columns x 3, mm) as one smooth surface looking along +z (flip: the other way). mats: a material a face."""
    ny, nx = P.shape[0] - 1, P.shape[1] - 1
    V = P.reshape(-1, 3) * MM
    q = (np.arange(ny)[:, None] * (nx + 1) + np.arange(nx)[None]).ravel()
    T = np.stack([q, q + 1, q + nx + 2, q, q + nx + 2, q + nx + 1], 1).reshape(-1, 3)
    if flip:
        T = T[:, ::-1]
    N = G.smooth_normals(V, T)
    if uv is None:
        du = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P.mean(0), axis=0), axis=1))]) * MM
        dv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P.mean(1), axis=0), axis=1))]) * MM
        uv = np.stack([np.tile(du, ny + 1), np.repeat(dv, nx + 1)], 1)
    return o.put(V + N * lift * MM, N, uv, mat, T, soft, M, seed, ao)


def height(film, x, y):
    """The z of a pillow's side at (x, y): nearest corner is near enough for laying things on it."""
    d = (film[:, :, 0] - x) ** 2 + (film[:, :, 1] - y) ** 2
    return film.reshape(-1, 3)[d.argmin()]
