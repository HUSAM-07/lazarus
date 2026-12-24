"""Cloth: bags, covers, straps, nets. The folds come from Blender's cloth solver (no gravity, a little pressure inside, the
cloth cut slightly too big), so they run the way real folds do. Results are cached by their arguments in the temp folder."""
import hashlib
import json
import math
import os
import tempfile
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from .geo import Geo, basis, catmull, noise3, place, prism, rect, smooth_normals, strap, tube
from .parts import handle, plate, screw, velcro
from .scene import Group, part, rng, unique

CACHE = os.path.join(tempfile.gettempdir(), "lazarus-station-cloth")


def _solve(name, V, F, pins, frames=36, pressure=2.0, shrink=-0.06, mass=0.25, bend=0.6, stiff=18.0, colliders=(), seed=0, selfcol=False):
    """Run cloth on a mesh (V: n x 3, F: quads). pins: weight 0..1 per vertex."""
    key = hashlib.sha1(json.dumps(["v2", name, frames, pressure, shrink, mass, bend, stiff, seed, selfcol]).encode() + V.astype(np.float32).tobytes() + np.asarray(F, np.int32).tobytes()
                       + np.asarray(pins, np.float32).tobytes() + b"".join(np.asarray(c, np.float32).tobytes() for c in colliders)).hexdigest()
    file = os.path.join(CACHE, key + ".npy")
    if os.path.exists(file):
        return np.load(file)
    me = bpy.data.meshes.new("cloth")
    # The solver likes metre-sized things: work at 10 x.
    K = 10.0
    me.from_pydata((V * K).tolist(), [], np.asarray(F).tolist())
    ob = bpy.data.objects.new("cloth", me)
    sc = bpy.context.scene
    sc.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name="pin")
    for w in np.unique(pins):
        if w > 0:
            vg.add(np.nonzero(pins == w)[0].tolist(), float(w), "REPLACE")
    solids = []
    for lo, hi in colliders:
        c = [(x * K, y * K, z * K) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]
        m2 = bpy.data.meshes.new("col")
        m2.from_pydata(c, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
        o2 = bpy.data.objects.new("col", m2)
        sc.collection.objects.link(o2)
        o2.modifiers.new("c", "COLLISION")
        o2.collision.thickness_outer = 0.02
        solids.append(o2)
    mod = ob.modifiers.new("cloth", "CLOTH")
    s = mod.settings
    s.quality = 6
    s.mass = mass
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness = stiff * 0.5
    s.bending_stiffness = bend
    s.air_damping = 4
    s.effector_weights.gravity = 0
    s.shrink_min = shrink
    if pins.any():
        s.vertex_group_mass = "pin"
        s.pin_stiffness = 1
    if pressure:
        s.use_pressure = True
        s.uniform_pressure_force = pressure
    mod.collision_settings.use_collision = bool(solids)
    mod.collision_settings.use_self_collision = selfcol
    mod.point_cache.frame_start, mod.point_cache.frame_end = 1, frames
    sc.frame_start, sc.frame_end = 1, frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    out = np.empty(len(V) * 3, np.float32)
    ev.data.vertices.foreach_get("co", out)
    out = out.reshape(-1, 3) / K
    for o in [ob] + solids:
        bpy.data.objects.remove(o)
    if not np.isfinite(out).all() or np.abs(out - V).max() > 1.0:
        raise RuntimeError(f"cloth '{name}' blew up")
    os.makedirs(CACHE, exist_ok=True)
    np.save(file, out)
    return out


def _box_grid(w, h, d, step):
    """Surface of a box as welded quads, plus per side its grid of vertex numbers."""
    nx, ny, nz = (max(3, int(round(q / step))) for q in (w, h, d))
    idx, V, sides, F = {}, [], [], []

    def vid(i, j, k):
        if (i, j, k) not in idx:
            idx[(i, j, k)] = len(V)
            V.append((w * (i / nx - 0.5), h * (j / ny - 0.5), d * k / nz))
        return idx[(i, j, k)]

    for name, na, nb, f in (("+z", nx, ny, lambda a, b: (a, b, nz)), ("-z", ny, nx, lambda a, b: (b, a, 0)),
                            ("+x", ny, nz, lambda a, b: (nx, a, b)), ("-x", nz, ny, lambda a, b: (0, b, a)),
                            ("+y", nz, nx, lambda a, b: (b, ny, a)), ("-y", nx, nz, lambda a, b: (a, 0, b))):
        G = np.array([[vid(*f(a, b)) for b in range(nb + 1)] for a in range(na + 1)])
        sides.append((name, G))
        for a in range(na):
            for b in range(nb):
                F.append((G[a, b], G[a + 1, b], G[a + 1, b + 1], G[a, b + 1]))
    return np.array(V, float), F, sides


def _tri(F):
    F = np.asarray(F)
    return np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])


@part(res=0.8)
def bag_body(w=0.42, h=0.25, d=0.2, mat="nomex", seed=0, full=1.0, step=0.022):
    """A soft box, stuffed: seams along its edges hold, the faces belly out and pucker at the seams."""
    V, F, sides = _box_grid(w, h, d, step)
    V0 = V.copy()
    # soft edges and corners
    c = np.array([0, 0, d / 2])
    half = np.array([w, h, d]) / 2
    r = min(0.02, d * 0.2)
    q = np.clip(V - c, -(half - r), half - r)
    e = V - c - q
    L = np.linalg.norm(e, axis=1, keepdims=True)
    V = c + q + np.where(L > 1e-9, e / np.maximum(L, 1e-9) * np.minimum(L, r), 0)
    n = noise3(V0 * 23 + seed * 9.7, seed)
    m = noise3(V0 * 9 + seed * 3.1, seed + 5)
    V = V + (V - c) * (0.02 * m + 0.012 * n)[:, None]
    edge = ((np.abs(np.abs(V0[:, 0]) - w / 2) < 1e-6).astype(int) + (np.abs(np.abs(V0[:, 1]) - h / 2) < 1e-6) + ((np.abs(V0[:, 2]) < 1e-6) | (np.abs(V0[:, 2] - d) < 1e-6))) >= 2
    pins = np.where(edge, 0.55, 0.0)
    pins[V0[:, 2] < 1e-6] = 0.8
    V = _solve("bag", V, F, pins, 30, 1.6 * full, -0.11, bend=0.25, seed=seed)
    N = smooth_normals(V, _tri(F))
    g = Geo()
    for name, G in sides:
        if name == "-z":
            continue
        a, b = np.meshgrid(np.arange(G.shape[0]), np.arange(G.shape[1]), indexing="ij")
        L1 = np.linalg.norm(V0[G[-1, 0]] - V0[G[0, 0]])
        L2 = np.linalg.norm(V0[G[0, -1]] - V0[G[0, 0]])
        g.grid(V[G], N[G], np.stack([a / (G.shape[0] - 1) * L1, b / (G.shape[1] - 1) * L2], 2), mat)
    return g


@part
def _web(path, width, normals, mat):
    return strap(path, width, normals, mat, 0.0018)


@part
def buckle(mat="plastic-black"):
    """Side-release buckle."""
    g = prism(rect(0.034, 0.03, 0.004), 0.007, mat, c=0.0018)
    g.add(prism(rect(0.030, 0.020, 0.004, 3, 0, 0.022), 0.0055, mat, c=0.0015))
    return g.add(prism(rect(0.026, 0.004, 0.001, 1, 0, -0.008), 0.0082, "void", c=0))


def bag(w=0.42, h=0.25, d=0.2, mat="nomex", seed=0, straps=True, tag="CTB 1.0  S/N 1147", contents="CREW PROVISIONS", hold=True, full=1.0, web="webbing"):
    """Cargo transfer bag: stuffed cloth box, webbing round it, a zip, a handle, its card in a window."""
    R = rng(seed + 100)
    g = Group("bag")
    body = g.add(bag_body(w, h, d, mat, seed % 5, full))
    skin = BVHTree.FromPolygons(body.geo.v[0].tolist(), body.geo.t[0].tolist(), all_triangles=True)

    def on(x, a, off=0.0012):
        """The point of the stuffed cloth in direction a (degrees, 0 = +y, 90 = up) round the bag's middle, and its normal."""
        o, k = Vector((x, 0, d * 0.45)), Vector((0, math.cos(math.radians(a)), math.sin(math.radians(a))))
        hit, n, _, _ = skin.ray_cast(o + k * 2, -k)
        return (hit + n * off, n) if hit else (o + k * d * 0.5, k)

    top = on(0, 90)[0].z
    if straps:
        for x in (-w * 0.27, w * 0.27):
            q = [on(x, a) for a in range(-18, 199, 9)]
            nn = [(q[max(0, i - 1)][1] + q[i][1] + q[min(len(q) - 1, i + 1)][1]).normalized() for i in range(len(q))]
            g.add(unique(strap([p for p, _ in q], 0.026, [tuple(n) for n in nn], web, 0.0018, smooth=False), "strap", 0.7))
            p, n = on(x, 90 + R.uniform(5, 22), 0.002)
            g.add(buckle(), M=basis(p, (1, 0, 0), Vector(n).cross(Vector((1, 0, 0)))))
        k = max(on(-w * 0.27, 90)[0].z, on(w * 0.27, 90)[0].z) + 0.002
        p = [(-w * 0.27, 0.004, k - 0.002), (-w * 0.2, 0.006, k + 0.014), (-w * 0.1, 0.006, max(k, top) + 0.026), (w * 0.1, 0.006, max(k, top) + 0.027), (w * 0.2, 0.006, k + 0.014), (w * 0.27, 0.004, k - 0.002)]
        g.add(_web(p, 0.026, (0, 0, 1), web))
        if hold:
            g.handhold((-w * 0.11, 0.006, max(k, top) + 0.026), (w * 0.11, 0.006, max(k, top) + 0.026), 0.008)
    # seams: piping along the lid's long edges
    for a in (38, 142):
        pts = [on(x, a, 0.0016)[0] for x in np.linspace(-w * 0.46, w * 0.46, max(20, int(w / 0.011)))]
        for _ in range(4):  # cord is stiffer than cloth: it bridges the small folds
            pts = [pts[0], *((pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, len(pts) - 1)), pts[-1]]
        g.add(unique(tube([tuple(p) for p in pts], 0.0028, mat, 6, smooth=False), "strap", 0.5))
    # the zip runs round the lid
    z = d * 0.8
    e = 0.0045
    g.add(_web([(-w / 2 - e, -h * 0.42, z), (-w / 2 - e - 0.004, 0, z), (-w / 2 - e, h * 0.42, z)], 0.014, (-1, 0, 0), "webbing-black"))
    g.add(_web([(w / 2 + e, -h * 0.42, z), (w / 2 + e + 0.004, 0, z), (w / 2 + e, h * 0.42, z)], 0.014, (1, 0, 0), "webbing-black"))
    # card in a clear pocket
    if tag:
        p, n = on(0, 90 + (28 if h > 0.2 else 16), 0.0016)
        C = basis(p, (1, 0, 0), Vector(n).cross(Vector((1, 0, 0))))
        g.add(plate(0.105, 0.07, 0.0012, 0.003, "tape-white", 0.0004), M=C)
        g.label(tag + "\n" + contents, 0, 0, style="card", h=0.0042, w=0.1, hh=0.065, seed=seed, M=C @ place(0, 0, 0.0016))
    return g


@part(res=0.8)
def cover_cloth(w, h, mat="nomex", seed=0, slack=0.05, puff=0.6, step=0.03, pin=0.22):
    """A sheet fastened at points along its edge, a little too big: it billows and puckers between the fasteners."""
    nx, ny = max(6, int(w / step)), max(6, int(h / step))
    X, Y = np.meshgrid(np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-h / 2, h / 2, ny + 1), indexing="ij")
    V = np.stack([X.ravel(), Y.ravel(), np.zeros(X.size)], 1)
    V[:, 2] = 0.004 + 0.003 * noise3(V * 14 + seed * 7.3, seed)
    G = np.arange(X.size).reshape(X.shape)
    F = np.stack([G[:-1, :-1], G[1:, :-1], G[1:, 1:], G[:-1, 1:]], -1).reshape(-1, 4)
    pins = np.zeros(X.shape)
    kx, ky = max(1, round(w / pin)), max(1, round(h / pin))
    for i in range(kx + 1):
        a = round(i * nx / kx)
        pins[a, 0] = pins[a, -1] = 1
    for j in range(ky + 1):
        b = round(j * ny / ky)
        pins[0, b] = pins[-1, b] = 1
    pins[0, :] = np.maximum(pins[0, :], 0.12); pins[-1, :] = np.maximum(pins[-1, :], 0.12)
    pins[:, 0] = np.maximum(pins[:, 0], 0.12); pins[:, -1] = np.maximum(pins[:, -1], 0.12)
    V = _solve("cover", V, F, pins.ravel(), 34, puff, -slack, bend=0.35, seed=seed)
    V[:, 2] = np.maximum(V[:, 2], 0.0015)
    N = smooth_normals(V, _tri(F))
    N[N[:, 2] < 0] *= -1
    g = Geo()
    g.grid(V[G], N[G], np.stack([X, Y], 2), mat)
    return g


def cover(w, h, mat="nomex", seed=0, slack=0.05, puff=0.6, edge="webbing", snaps=True, pin=0.22):
    """Soft closeout: cloth sheet with bound edges and snaps."""
    g = Group("cover")
    g.add(cover_cloth(round(w, 3), round(h, 3), mat, seed, slack, puff, 0.03, pin))
    b = 0.018
    for s in (-1, 1):
        g.add(_web([(-w / 2, s * h / 2, 0.003), (w / 2, s * h / 2, 0.003)], b, (0, 0, 1), edge))
        g.add(_web([(s * w / 2, -h / 2, 0.0034), (s * w / 2, h / 2, 0.0034)], b, (0, 0, 1), edge))
    if snaps:
        for i in range(max(1, round(w / pin)) + 1):
            for s in (-1, 1):
                g.add(snap(), -w / 2 + i * w / max(1, round(w / pin)), s * h / 2, 0.005)
        for j in range(1, max(1, round(h / pin))):
            for s in (-1, 1):
                g.add(snap(), s * w / 2, -h / 2 + j * h / max(1, round(h / pin)), 0.005)
    return g


@part
def snap(mat="steel"):
    from .geo import lathe
    return lathe([(0.0068, 0), (0.0066, 0.0012), (0.0052, 0.0026), (0.003, 0.0028), (0.0022, 0.0021), (0, 0.0021)], mat, 14)


def bungee(a, b, sag=0.0, r=0.0035, mat="webbing-blue", out=(0, 0, 1)):
    """Elastic cord with a hook at both ends."""
    a, b, n = np.array(a, float), np.array(b, float), np.array(out, float)
    g = Group("bungee")
    m = (a + b) / 2 + n * sag
    g.add(unique(tube([a, a * 0.75 + m * 0.25 + n * sag * 0.3, m, b * 0.75 + m * 0.25 + n * sag * 0.3, b], r, mat, 8, turn=2.5), "bungee", 0.6))
    for p, q in ((a, m), (b, m)):
        d = Vector(p - q).normalized()
        M = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        M.translation = Vector(p)
        g.add(hook(), M=M)
    return g


@part
def hook(mat="steel"):
    g = tube([(0, 0, -0.01), (0, 0, 0.004), (0.002, 0, 0.014), (0.009, 0, 0.019), (0.014, 0, 0.012), (0.013, 0, 0.004)], 0.0014, mat, 7)
    from .geo import lathe
    return g.add(lathe([(0.0042, -0.016), (0.0045, -0.012), (0.0045, -0.002), (0.003, 0.0)], "steel-dark", 10))


def net(w, h, z=0.03, cell=0.075, r=0.0016, mat="webbing", seed=0, bulge=0.04):
    """Cargo net: knotted cord in diamonds, bulging over what it holds."""
    R = rng(seed)
    g = Group("net")
    P = lambda x, y: (x, y, z + bulge * math.cos(math.pi * min(1, abs(x) / (w / 2)) / 2) * math.cos(math.pi * min(1, abs(y) / (h / 2)) / 2) + R.uniform(-1, 1) * 0.004)
    geo = Geo()
    n = int((w + h) / cell)
    for k in range(1, n):
        for s in (1, -1):
            t0, t1 = max(0, k * cell - h), min(w, k * cell)
            pts = []
            m = max(2, int((t1 - t0) / cell) + 1)
            for i in range(m):
                t = t0 + (t1 - t0) * i / (m - 1)
                x, y = t - w / 2, (k * cell - t) - h / 2
                pts.append(P(s * x, y))
            geo.add(tube(pts, r, mat, 5, turn=25, cap=False))
    g.add(unique(geo, "net", 0.3))
    e = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    for i in range(4):
        a, b = e[i], e[(i + 1) % 4]
        out = (0, 0, 1)
        g.add(_web([(*a, z), (*b, z)], 0.02, out, mat))
    return g


@part(res=0.8)
def zip_body(w=0.16, h=0.2, d=0.02, seed=0, mat="zip"):
    """A clear bag with a few things in it, puffed and creased."""
    V, F, sides = _box_grid(w, h, d, 0.016)
    V0 = V.copy()
    t = np.minimum(1, np.minimum((w / 2 - np.abs(V[:, 0])) / 0.04, (h / 2 - np.abs(V[:, 1])) / 0.04))
    V[:, 2] = d / 2 + (V[:, 2] - d / 2) * (0.08 + 0.92 * np.maximum(t, 0)) + 0.002 * noise3(V0 * 31 + seed * 5, seed)
    pins = np.where(np.abs(V0[:, 1] - h / 2) < 1e-6, 0.7, 0.0)
    V = _solve("zip", V, F, pins, 26, 1.0, -0.06, bend=0.08, seed=seed)
    N = smooth_normals(V, _tri(F))
    g = Geo()
    for name, G in sides[:1]:
        a, b = np.meshgrid(np.arange(G.shape[0]), np.arange(G.shape[1]), indexing="ij")
        g.grid(V[G], N[G], np.stack([a / (G.shape[0] - 1) * w, b / (G.shape[1] - 1) * h], 2), mat)
    g.add(prism(rect(w, 0.009, 0.001, 1, 0, h / 2 - 0.012), 0.0018, "plastic-blue", c=0.0005), place(0, 0, d / 2))
    return g


def zipbag(w=0.16, h=0.2, seed=0, text="HARDWARE KIT\nP/N 97M55830"):
    g = Group("zipbag")
    g.add(zip_body(w, h, 0.022, seed % 3))
    g.label(text, 0, h * 0.12, 0.032, style="plate", h=0.0034)
    return g
