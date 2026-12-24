"""Food and drink: pouches blown up and creased by the cloth simulation, stickers laid on them, a can, a spoon, a drop of water."""
import math
import numpy as np
from props_lib import *
from props_tools import print_sheet


def rim(P):
    """The border of a grid, once round and closed."""
    R = np.concatenate([P[0, :], P[1:, -1], P[-1, :-1][::-1], P[1:-1, 0][::-1]])
    return np.concatenate([R, R[:1]])


def film(o, F, B, one, front, back, crimp=True):
    """Both sides of a pouch. The seal gets a pressed pattern of ridges."""
    if crimp:
        j, i = np.indices(one.shape)
        ridge = ((i + j) % 2) * 0.35 * one
        F, B = F + np.stack([0 * ridge, 0 * ridge, ridge], 2), B + np.stack([0 * ridge, 0 * ridge, ridge], 2)
    F, B = F + (0, 0, 0.12), B - (0, 0, 0.12)
    sheet(o, F, front), sheet(o, B, back, flip=True)
    sheet(o, np.stack([rim(B), rim(F)]), back)
    return F, B


def sticker(o, F, name, cx, cy, mat="paper", scale=1.0, turn=0.0, n=(14, 8), back=False):
    """A label that follows the creases, stiffer than the film: it bridges the small ones."""
    w, h = ART[name]["mm"][0] * scale, ART[name]["mm"][1] * scale
    x, y = np.meshgrid(np.linspace(-w / 2, w / 2, n[0]), np.linspace(-h / 2, h / 2, n[1]))
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    X, Y = cx + x * c - y * s, cy + x * s + y * c
    d = 1 if not back else -1
    return print_sheet(o, np.stack([X, Y, cover(_film_tree(F), X, Y, d) + 0.3 * d], 2), name, mat, back=back)


def cover(bvh, X, Y, d=1, unit=1.0):
    """Heights (mm) for a grid of points laid over a shape: never through it, otherwise as flat as it can be. unit: mm in the shape's own."""
    dx, dy = np.gradient(X), np.gradient(Y)
    up = np.full(X.shape, -1e9)
    for i in (-0.5, 0, 0.5):
        for j in (-0.5, 0, 0.5):
            x, y = X + dx[0] * i + dx[1] * j, Y + dy[0] * i + dy[1] * j
            up = np.maximum(up, d * np.array([_z(bvh, a, b, d) for a, b in zip((x * unit).ravel(), (y * unit).ravel())]).reshape(X.shape) / unit)
    for _ in range(3):
        p = np.pad(up, 1, mode="edge")
        up = np.maximum(up, 0.25 * (p[1:-1, :-2] + p[1:-1, 2:] + p[:-2, 1:-1] + p[2:, 1:-1]))
    return up * d


def ribbon(o, bvh, pts, width, mat, lift, thick, across=4, d=1, unit=MM, bare=False):
    """Webbing sewn flat on a shape along a path (x, y in mm): it follows the cloth across as well as along."""
    P = np.asarray(pts, float)[:, :2]
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    s = np.linspace(-width / 2, width / 2, across + 1)
    X, Y = P[:, :1] - T[:, 1:] * s, P[:, 1:] + T[:, :1] * s
    S = np.stack([X, Y, cover(bvh, X, Y, d, unit) + lift * d], 2)
    along_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]) * MM
    uv = np.stack([np.repeat(along_, across + 1), np.tile(s * MM, len(P))], 1)
    sheet(o, S, mat, flip=d < 0, uv=uv)
    if not bare:
        sheet(o, np.stack([rim(S - (0, 0, thick * d)), rim(S)]), mat)
    return S


def _film_tree(F):
    ny, nx = F.shape[:2]
    return BVHTree.FromPolygons(F.reshape(-1, 3).tolist(), [(j * nx + i, j * nx + i + 1, j * nx + nx + i + 1, j * nx + nx + i) for j in range(ny - 1) for i in range(nx - 1)])


def _z(bvh, x, y, d=1):
    h = bvh.ray_cast(Vector((x, y, 200 * d)), Vector((0, 0, -d)))
    return h[0].z if h[0] is not None else 0.0


def velcro_on(o, B, cx, cy, w):
    """A square of velcro stuck to the back of a pouch: it bends with the film and has an edge."""
    x, y = np.meshgrid(cx + np.linspace(-w / 2, w / 2, 7), cy + np.linspace(-w / 2, w / 2, 7))
    P = np.stack([x, y, cover(_film_tree(B), x, y, -1) - 1.5], 2)
    sheet(o, P, "velcro", flip=True), sheet(o, np.stack([rim(P), rim(P + (0, 0, 2.2))]), "velcro")


def septum(o, x, y, z=0.0):
    """The white port in the top seal that water goes in and a straw goes through."""
    o.box(15, 13, 4.6, "plastic-milk", (x, y + 3, z), b=1.2), o.box(20, 3.2, 6.4, "plastic-milk", (x, y - 1.5, z), b=1), o.box(17.6, 3.6, 5.6, "plastic-milk", (x, y + 9.2, z), b=1.2)
    o.turn([(3.1, 0), (2.6, 0.5), (1.4, 0.1), (0, 0)], "plastic-milk", (x, y + 11.0, z), (-90, 0, 0), 18)


def straw(o, x, y, z, clip, dot):
    """A soft straw standing in the port, a clamp on it."""
    path = [(x, y + 6, z), (x, y + 26, z), (x + 1.5, y + 52, z + 2.5), (x + 6, y + 78, z + 9), (x + 9, y + 96, z + 15)]
    s = along(path, lambda u: max(0.0, u - 0.12) ** 1.6)
    o.tube(path, 2.35, "plastic-milk", 12, soft=s, cap=False, turn=6), o.tube(path, 1.75, "plastic-milk", 10, soft=s, cap=False, turn=8)
    o.turn([(3.5, 0), (3.7, 1), (3.7, 8), (2.6, 11)], "plastic-milk", (x, y + 11, z), (-90, 0, 0), 20, r=[0, 0.4, 1, 0])
    m = s(np.array([(x + 1.5, y + 52, z + 2.5)]) * MM)[0]
    k = lambda v: np.full(len(v), m)
    M = facing((x + 1.5, y + 52, z + 2.5), (0, 0, 1), (0.06, 1, 0.07))
    o.mesh(solid_of(fillet([(-5, -12), (5, -12), (7.5, 8), (5, 13), (-5, 13), (-7.5, 8)], 2.4, 4, True), 9), clip, M=M @ M4((0, 0, -4.5)), b=1.4, soft=k)
    o.mesh(solid_of(rrect(5, 17, 1.6), 3), clip, M=M @ M4((8.6, 0, -1.5), (0, 0, -9)), b=0.8, soft=k)
    o.turn([(2.2, 4.4), (2.2, 5.0), (0, 5.1)], dot, M=M @ M4((0, 3, 0)), seg=20, soft=k)
    return path[-1]


def drink(name, label, dot, seed, fill, tint):
    """Port and straw at the top (+y), label towards +z."""
    o = Obj(name)
    F, B, one = pillow(96, 188, 30, 56, seal=(5, 5, 7, 10), pressure=fill, seed=seed, rough=1.1, stiff=26, bend=0.05, frames=46)
    F, B = film(o, F, B, one, tint, tint)
    sticker(o, F, label, -24, 8, turn=1.5 - seed % 3, n=(8, 22)), sticker(o, F, "lab_lot", 15, -68, turn=-2, n=(10, 5))
    septum(o, -4, 92), straw(o, -4, 92, 0, "plastic-milk", dot)
    velcro_on(o, B, 12, 30, 22)
    return o


def curry():
    """A heat-treated meal in its foil pouch."""
    o = Obj("curry")
    F, B, one = pillow(136, 192, 40, 54, seal=(9, 9, 10, 10), pressure=0.93, seed=11, rough=1.6, stiff=22, bend=0.06, frames=46)
    F, B = film(o, F, B, one, "food-green", "food-green")
    sticker(o, F, "lab_curry", 4, 18, turn=-1.5)
    for x, y in ((-34, 56), (34, -56)):
        velcro_on(o, B, x, y, 24)
    # where to cut
    for i in range(16):
        x = -60 + i * 8
        o.put(np.array([(x - 2.4, 76, 0), (x + 2.4, 76, 0), (x + 2.4, 76.7, 0), (x - 2.4, 76.7, 0)]) * MM + [(0, 0, (_z(_film_tree(F), x, 76.3) + 0.35) * MM)], [(0, 0, 1)] * 4, [(0, 0)] * 4, "paint-white", [(0, 1, 2), (0, 2, 3)])
    return o


def ball(n=2):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=n, radius=1)
    V = np.array([v.co[:] for v in bm.verts])
    T = np.array([[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    return V, T


def lump(o, mat, at, size, rot=(0, 0, 0), bump=0.0, seed=0, n=2, fold=None):
    V, T = ball(n)
    P = V * size
    if fold:
        P = fold(V, P)
    if bump:
        P = P * (1 + bump * G.noise3(V * 2.3 + seed * 7.1, seed)[:, None])
    N = G.smooth_normals(P, T)
    o.put(P * MM, N, V[:, :2] * 0.01, mat, T, M=M4(at, rot))


def drape(o, w, h, nx, ny, top, z0=1.0, ease=2):
    """Film sucked down over what lies there: heights (nx+1, ny+1 grid) found by looking down on the object, then eased as film would."""
    X, Y = np.meshgrid(np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-h / 2, h / 2, ny + 1))
    t = o.surface()
    Z = np.empty(X.shape)
    for i in np.ndindex(X.shape):
        q = t.ray_cast(Vector((X[i] * MM, Y[i] * MM, 0.2)), Vector((0, 0, -1)))
        Z[i] = q[0].z / MM if q[0] is not None else 0
    H = np.maximum(Z, z0)
    for _ in range(ease * 14):
        p = np.pad(H, 1, mode="edge")
        H = np.maximum(Z + 0.3, 0.25 * (p[1:-1, :-2] + p[1:-1, 2:] + p[:-2, 1:-1] + p[2:, 1:-1]) - 0.05 * top)
        H = np.maximum(H, z0)
    return np.stack([X, Y, H + 0.35], 2)


def shrimp():
    """Freeze-dried prawns in red sauce, vacuum packed: clear in front, foil behind, a port for the water."""
    o = Obj("shrimp")
    rng = np.random.default_rng(12)
    w, h = 122, 158
    x, y = np.meshgrid(np.linspace(-w / 2, w / 2, 21), np.linspace(-h / 2, h / 2, 27))
    z = -0.6 + 0.9 * G.noise3(np.stack([x.ravel() / 30, y.ravel() / 30, 0 * x.ravel()], 1), 5).reshape(x.shape)
    P = np.stack([x, y, z], 2)
    sheet(o, P, "foil-white"), sheet(o, P - (0, 0, 0.5), "foil-white", flip=True), sheet(o, np.stack([rim(P - (0, 0, 0.5)), rim(P)]), "foil-white")
    # sauce powder caked underneath, prawns, bits of celery and herbs
    q = np.stack([x.ravel(), y.ravel()], 1)
    bed = np.clip(1.25 - ((x / 45) ** 4 + ((y + 14) / 52) ** 4), -0.2, 1) * 6 + 2.4 * G.noise3(np.stack([x.ravel() / 9, y.ravel() / 9, 0 * x.ravel()], 1), 8).reshape(x.shape)
    # Rings out to a ragged rim that lies on the foil.
    t = np.linspace(0, 2 * math.pi, 57)
    R = 1.02 * (np.abs(np.cos(t)) ** 3.4 + np.abs(np.sin(t)) ** 3.4) ** (-1 / 3.4) * (1 + 0.07 * G.noise3(np.stack([np.cos(t) * 2.2, np.sin(t) * 2.2, 0 * t], 1), 2))
    R[-1] = R[0]
    q = np.array([0, 0.18, 0.34, 0.5, 0.64, 0.76, 0.87, 0.95, 1.0])[:, None]
    X2, Y2 = 45 * q * R * np.cos(t), -14 + 52 * q * R * np.sin(t)
    bed = 0.35 + (1 - q ** 5) * (5.4 + 1.6 * G.noise3(np.stack([X2.ravel() / 6, Y2.ravel() / 6, 0 * X2.ravel()], 1), 8).reshape(X2.shape))
    bed[:, -1] = bed[:, 0]
    sheet(o, np.stack([X2, Y2, bed], 2), "food-sauce", flip=True)

    def curl(V, P):
        a = V[:, 0] * 1.9
        r = 9.5 + P[:, 1]
        k = 1 - 0.45 * (V[:, 0] * 0.5 + 0.5)
        return np.stack([np.sin(a) * (9.5 + P[:, 1] * k), np.cos(a) * (9.5 + P[:, 1] * k) - 9.5, P[:, 2] * k * (1 + 0.10 * np.sin(V[:, 0] * 17))], 1)
    spots = []
    for k in range(400):
        c = np.array([rng.uniform(-36, 36), rng.uniform(-54, 26)])
        if all(np.linalg.norm(c - s) > 17.5 for s in spots) and len(spots) < 13:
            spots.append(c)
            lump(o, "food-prawn", (c[0], c[1], 8.6 + rng.uniform(-1, 1.5)), (12, 5.6, 5.0), (rng.uniform(-14, 14), rng.uniform(-14, 14), rng.uniform(0, 360)), 0.05, k, 3, curl)
    for k in range(26):
        c = (rng.uniform(-42, 42), rng.uniform(-62, 34))
        lump(o, "food-herb" if k % 3 else "food-celery", (*c, 7 + rng.uniform(0, 4)), (rng.uniform(1.4, 3.6), rng.uniform(1.2, 2.4), 1.2), tuple(rng.uniform(0, 90, 3)), 0.2, k, 1)
    F = drape(o, w - 1, h - 1, 34, 42, 1.0)
    septum(o, 0, 77)
    sheet(o, F, "film")
    sticker(o, F, "lab_shrimp", 0, 56, scale=0.92, n=(16, 9), turn=1)
    # rows of dots pressed into the seal
    o.box(24, 24, 1.8, "velcro", (0, 0, -1.8), b=0.3)
    return o


def nuts():
    """Almonds and candy in a clear bag. The kind of thing that gets away."""
    o = Obj("nuts")
    rng = np.random.default_rng(21)
    w, h = 104, 126
    F, B, one = pillow(w, h, 30, 36, seal=(6, 6, 7, 9), pressure=1.05, seed=31, rough=1.3, stiff=18, bend=0.05, frames=40)
    tf, tb = _film_tree(F), _film_tree(B)
    cols = ["candy-red", "candy-yellow", "candy-blue", "candy-green", "candy-orange", "candy-brown"]
    got = []
    for k in range(9000):
        x, y = rng.uniform(-42, 42), rng.uniform(-54, 20)
        hi, lo = _z(tf, x, y), _z(tb, x, y, -1)
        nut = rng.random() < 0.55
        r = 6.4 if nut else 6.0
        # Room for it all round, not only in the middle.
        if min(_z(tf, x + a, y + b) - _z(tb, x + a, y + b, -1) for a, b in ((8, 0), (-8, 0), (0, 8), (0, -8))) < 5 or hi - lo < 10.5:
            continue
        z = rng.uniform(lo + 4.9, hi - 4.9)
        c = np.array([x, y, z])
        if any(np.linalg.norm((c - g) * (1, 1, 1.35)) < 11.2 for g in got):
            continue
        got.append(c)
        rot = (rng.uniform(-13, 13), rng.uniform(-13, 13), rng.uniform(0, 360))
        if nut:
            lump(o, "almond", c, (10.6, 6.1, 3.9), rot, 0.03, k, 2, lambda V, P: P * np.stack([1 - 0.09 * V[:, 0] ** 4, 1.06 - 0.30 * V[:, 0], 1 - 0.18 * V[:, 0]], 1))
        else:
            lump(o, cols[int(rng.integers(6))], c, (6.6, 6.6, 3.5), rot, 0.0, k, 2)
        if len(got) > 46:
            break
    print("[props] nuts and candy:", len(got))
    G_, H_ = F + (0, 0, 0.12), B - (0, 0, 0.12)
    sheet(o, G_, "film"), sheet(o, H_, "film", flip=True)
    sticker(o, F, "lab_nuts", 0, 34, scale=0.94), velcro_on(o, B, 0, -10, 20)
    return o


def tortillas():
    """Six in a printed bag; the printed side towards +z."""
    o = Obj("tortillas")
    rng = np.random.default_rng(3)
    t = np.linspace(0, 2 * math.pi, 49)
    for k in range(6):
        r = 88 + rng.uniform(-2, 2) + 1.6 * G.noise3(np.stack([np.cos(t) * 2, np.sin(t) * 2, 0 * t + k], 1), k)
        r[-1] = r[0]
        cx, cy, z = rng.uniform(-3, 3), -6 + rng.uniform(-3, 3), -6.4 + k * 2.3
        rows = []
        for q in (0.0, 0.3, 0.55, 0.75, 0.9, 0.985, 1.0):
            X, Y = cx + r * q * np.cos(t), cy + r * q * np.sin(t)
            rows.append(np.stack([X, Y, z + 0.5 * G.noise3(np.stack([X / 22, Y / 22, 0 * X + k], 1), 40) + (2.0 if q < 0.98 else 1.2 if q < 1 else 0.3)], 1))
        top = np.stack(rows)
        if k == 5:
            # browned where it met the pan
            sheet(o, top, "tortilla", flip=True, seed=1)
            for _ in range(28):
                a, d, s = rng.uniform(0, 6.28), 76 * math.sqrt(rng.random()), rng.uniform(1.6, 6.5)
                c = (cx + d * math.cos(a), cy + d * math.sin(a))
                e = np.linspace(0, 2 * math.pi, 16)
                rad = s * 1.25 * (1 + 0.3 * G.noise3(np.stack([np.cos(e) * 1.2, np.sin(e) * 1.2, 0 * e + s], 1), 7) + 0.12 * G.noise3(np.stack([np.cos(e) * 4, np.sin(e) * 4, 0 * e + s], 1), 8))
                rad[-1] = rad[0]
                tr = o.surface() if _ == 0 else tr
                V = []
                for q in (0, 0.3, 0.6, 1):
                    for x, y in zip(c[0] + rad * q * np.cos(e), c[1] + rad * q * np.sin(e)):
                        h = tr.ray_cast(Vector((x * MM, y * MM, 0.1)), Vector((0, 0, -1)))[0]
                        V.append((x, y, (h.z / MM if h else z + 2) + 0.12))
                V = np.array(V).reshape(4, 16, 3)
                # Browner towards the middle without an edge: each colour starts as dark as the last one ended.
                for rows, m_, ao in ((V[2:], "tortilla", (0.80, 1.0)), (V[:3], "tortilla-tan", (0.42, 0.62, 1.0))):
                    sheet(o, rows, m_, flip=True, seed=1)
                    o.chunks[-1]["ao"] = np.repeat(ao, 16).astype(float)
        else:
            sheet(o, top[4:], "tortilla-edge", flip=True)
        if k == 0:
            bottom = top.copy()
            bottom[:, :, 2] = z
            sheet(o, bottom, "tortilla")
    F = drape(o, 214, 244, 38, 42, 0.4, z0=0.2, ease=3)
    F[:, :, 2] += 0.6 * G.noise3(np.stack([F[:, :, 0].ravel() / 16, F[:, :, 1].ravel() / 16, 0 * F[:, :, 0].ravel()], 1), 77).reshape(F.shape[:2]) + 0.5
    B = F.copy()
    d = np.sqrt((F[:, :, 0]) ** 2 + (F[:, :, 1] + 6) ** 2)
    B[:, :, 2] = -7.2 * np.clip((112 - d) / 22, 0, 1) - 0.15 + 0.5 * G.noise3(np.stack([F[:, :, 0].ravel() / 14, F[:, :, 1].ravel() / 14, 0 * F[:, :, 0].ravel()], 1), 78).reshape(F.shape[:2])
    sheet(o, F, "film"), sheet(o, B, "film", flip=True)
    k = len(o.chunks)
    sticker(o, F, "tortilla_print", 0, 2, "film-print", n=(34, 18))
    # a zip across the top
    for y in (104, 107.5):
        o.strap([(-106, y, 1.6), (0, y, 1.9), (106, y, 1.6)], 1.7, (0, 0, 1), "plastic-milk", 0.9)
    o.box(26, 26, 1.8, "velcro", (0, 0, -8.4), b=0.3)
    return o


def can():
    """Axis along y, lid up."""
    o = Obj("can")
    K = dict(rot=(-90, 0, 0), seg=64)
    o.turn([(0, -15.6), (30, -15.6), (31.4, -16.2), (33, -17.4), (34.8, -18.2), (36.6, -18), (37.4, -17), (37.2, -15.8), (36.5, -15.2), (36.4, 15.2), (37.2, 15.8), (37.4, 17), (36.6, 18), (34.8, 18.2), (33.6, 17.4), (33, 14.4), (31.6, 13.8), (30, 14.6), (26, 14.9), (24, 14.3), (22, 14.9), (0, 14.9)], "tin", r=[0, 1, 0.6, 1, 0.7, 0.7, 0.6, 0.4, 0.3, 0.3, 0.4, 0.6, 0.7, 0.7, 0.8, 1, 1, 1, 1, 1.4, 1, 0], **K)
    o.wrap("can_label", 36.55, -14.6, 14.6, 0, 360, "print-gloss", M4(rot=(-90, 0, 0)), 72)
    # ring and rivet on the lid
    M = M4((0, 15.2, 0), (-90, 0, 0))
    ring = [(9.6 * math.cos(t) * (1 if math.cos(t) > 0 else 1.12), 8.6 * math.sin(t), 1.4) for t in np.linspace(0, 2 * math.pi, 41)]
    o.geo(G.tube(np.array(ring) * MM + (10 * MM, 0, 0), 1.25 * MM, "x", 9, smooth=False, cap=False), "alu-bright", M=M)
    o.mesh(solid_of(fillet([(-1, -5), (6, -6.4), (6, 6.4), (-1, 5), (-9, 2.6), (-9, -2.6)], [2, 2, 2, 2, 2, 2], 4, True), 1.4), "alu-bright", M=M @ M4((-11, 0, 0.8)), b=0.5)
    o.turn([(3, 0), (3, 1.8), (2.2, 2.8), (0, 3)], "alu-bright", M=M @ M4((-11, 0, 0.8)), seg=22, r=[0, 0.4, 0.4, 0])
    o.turn([(20, -18.8), (0, -18.8)][::-1], "velcro", rot=(-90, 0, 0), seg=36), o.turn([(20, -15.8), (20, -18.8)][::-1], "velcro", rot=(-90, 0, 0), seg=36)
    return o


def spoon():
    """Bowl at +x, hollow side towards +z. Long: it has to reach the bottom of a pouch."""
    o = Obj("spoon")
    xs = [-108, -106.5, -103, -90, -60, -20, 14, 40, 54, 62, 70, 80, 90, 98, 104, 107, 108.4]
    ws = [2.2, 4.6, 6.2, 6.4, 5.0, 3.6, 3.0, 3.3, 5.6, 9.4, 13.4, 16.2, 16.0, 13.2, 8.8, 5.0, 1.6]
    zs = [3.4, 3.3, 3.1, 2.2, 0.8, 0.6, 1.4, 1.2, 0.2, -0.4, -0.6, -0.4, 0.2, 1.1, 2.0, 2.5, 2.8]
    ds = [0, 0, 0, 0.2, 0.3, 0.2, 0, 0.6, 2.2, 4.2, 6.0, 6.8, 6.0, 4.0, 1.8, 0.7, 0.1]
    X = np.linspace(-108, 108.4, 90)
    W, Z, D = (np.interp(X, xs, q) for q in (ws, zs, ds))
    k = np.array([1, 2, 3, 2, 1]) / 9
    W, Z, D = (np.convolve(np.pad(q, 2, mode="edge"), k, "valid") for q in (W, Z, D))
    u = np.linspace(-1, 1, 15)
    th = np.interp(X, [-108, -60, 0, 40, 70, 108], [1.5, 1.7, 2.6, 2.4, 1.1, 1.0])
    top = np.stack([np.stack([0 * u + x, u * w, z - d * (1 - u ** 2)], 1) for x, w, z, d in zip(X, W, Z, D)], 1)
    bot = top - np.stack([0 * top[:, :, 0], 0 * top[:, :, 0], (th[None] * np.sqrt(np.clip(1 - u ** 2, 0, 1))[:, None] * 0.72 + 0.35)], 2)
    sheet(o, top, "spoon"), sheet(o, bot, "spoon", flip=True)
    sheet(o, np.stack([rim(bot), rim(top)]), "spoon")
    o.label("spoon_ink", (-88, 0, 6), y=(0, 1, 0), mat="spoon", grid=(6, 2))
    o.box(20, 9, 1.6, "velcro", (-78, 0, 0.0), b=0.3)
    return o


def bubble():
    """A ball of water: the shader makes it wobble and bend the light."""
    o = Obj("bubble")
    V, T = ball(4)
    o.put(V * 24 * MM, V, V[:, :2] * 0.02, "water", T, soft=1.0)
    return o


PROPS = {"curry": curry, "shrimp": shrimp, "nuts": nuts, "drink": lambda: drink("drink", "lab_drink", "plastic-orange", 3, 0.95, "foil"), "coffee": lambda: drink("coffee", "lab_coffee", "plastic-red", 8, 0.95, "foil-dull"),
         "tortillas": tortillas, "can": can, "spoon": spoon, "bubble": bubble}
