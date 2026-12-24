"""Bags, cloth and what people bring from home."""
import math
import numpy as np
from props_lib import *
from props_food import drape, film, lump, rim, sticker, velcro_on, ribbon, _film_tree, _z, ball
from props_tools import print_sheet


def sample():
    """Three shards in a zipped bag; what they are is written on it by hand."""
    o = Obj("sample")
    rng = np.random.default_rng(6)
    for k, (x, y, s, r) in enumerate(((-24, -40, 27, 20), (26, -46, 22, 110), (4, -8, 18, 60))):
        bm = bmesh.new()
        for _ in range(26):
            p = rng.normal(size=3)
            p = p / np.linalg.norm(p) * (1, 0.72, 0.5) * rng.uniform(0.82, 1.0)
            bm.verts.new(tuple(p * s * MM))
        h = bmesh.ops.convex_hull(bm, input=bm.verts)
        bmesh.ops.delete(bm, geom=list({g for g in h["geom_interior"] + h["geom_unused"] if isinstance(g, bmesh.types.BMVert)}), context="VERTS")
        bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=3, use_grid_fill=True)
        for v in bm.verts:
            q = np.array(v.co) / MM
            n = float(G.noise3((q / 9 + k * 5)[None], 3)[0]) * 2.4 + float(G.noise3((q / 3.6 + k)[None], 4)[0]) * 1.3
            v.co *= 1 + n / s
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        t = temp()
        bm.to_mesh(t.data)
        bm.free()
        o.mesh(t, "basalt", (x, y, 0), (rng.uniform(-10, 10), rng.uniform(-10, 10), r), b=0.0, smooth=34)
    w, h = 150, 178
    F = drape(o, w, h, 38, 44, 0.4, z0=0.3, ease=3)
    n = G.noise3(np.stack([F[:, :, 0].ravel() / 15, F[:, :, 1].ravel() / 15, 0 * F[:, :, 0].ravel()], 1), 17).reshape(F.shape[:2])
    m = G.noise3(np.stack([F[:, :, 0].ravel() / 7, F[:, :, 1].ravel() / 12, 0 * F[:, :, 0].ravel()], 1), 19).reshape(F.shape[:2])
    B = F * (1, 1, -1)
    F[:, :, 2] += n * 1.5 + m * 0.7 + 1.2
    B[:, :, 2] += n * 1.4 - m * 0.7 - 1.0
    one = np.zeros(F.shape[:2], bool)
    one[0], one[:, 0], one[:, -1] = True, True, True
    F[one, 2], B[one, 2] = n[one] * 1.4 + 0.2, n[one] * 1.4 - 0.2
    sheet(o, F, "film"), sheet(o, B, "film", flip=True)
    sticker(o, F, "sample_label", 0, 44, scale=0.92, turn=-1.2)
    zf = lambda x: _z(_film_tree(F), x, 80)
    for dy, m_, dz in ((0, "zip-red", 0), (3.4, "zip-red", 0.3)):
        o.strap([(x, 80 + dy, zf(x) + 0.3 + dz) for x in np.linspace(-74, 74, 13)], 2.0, (0, 0, 1), m_, 1.0)
    velcro_on(o, B, 0, 20, 26)
    return o


def cargo():
    """A small soft cargo bag: quilted white cloth, a zip round three sides of the lid (+z), webbing handles."""
    o = Obj("cargo")
    w, h, d = 250, 180, 120
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=15, use_grid_fill=True)
    rng = np.random.default_rng(9)
    for v in bm.verts:
        v.co = Vector((v.co.x * w, v.co.y * h, v.co.z * d)) * 0.01
        v.co += Vector(rng.normal(size=3)) * 0.004
    t = temp()
    bm.to_mesh(t.data)
    bm.free()
    cloth(t, pressure=0.55, stiff=34, bend=3.0, frames=40, shrink=-0.012)
    V = verts_of(t) * 100
    me = t.data
    me.calc_loop_triangles()
    T = np.array([x.vertices[:] for x in me.loop_triangles])
    a = np.abs(V / (w / 2, h / 2, d / 2))
    N = G.smooth_normals(V, T)
    # creases near the seams, where the cloth is held short
    e = np.sort(a, 1)[:, 1]
    V += N * (np.clip(e - 0.72, 0, 0.2) * 9 * G.noise3(V / (13, 13, 13), 5))[:, None]
    # and the slack in between, over what is packed inside
    V += N * (1.5 * G.noise3(V / (46, 30, 40), 21) + 0.7 * G.noise3(V / (17, 24, 20), 22))[:, None]
    N = G.smooth_normals(V, T)
    ax = np.abs(N).argmax(1)
    uv = np.stack([np.where(ax == 0, V[:, 2], V[:, 0]), np.where(ax == 1, V[:, 2], V[:, 1])], 1) * MM
    o.put(V * MM, N, uv, "nomex", T)
    bpy.data.objects.remove(t)
    tree = o.surface()

    def on(p, d_, lift=0.0):
        q = tree.ray_cast((Vector(p) + Vector(d_) * 200) * MM, -Vector(d_))
        return np.array(q[0] if q[0] is not None else Vector(p) * MM) / MM + np.array(d_, float) * lift
    # the zip: tape, teeth, puller
    path = [on((x, y, 0), (0, 0, 1), 0.3) for x, y in fillet([(-112, -70), (-112, 74), (112, 74), (112, -70)], [0, 14, 14, 0], 6)]
    P = G.catmull(np.array(path) * MM, 0.012, 7) / MM
    ribbon(o, tree, P, 15, "zip-tape", 0.5, 0.8), ribbon(o, o.surface(), P, 4.6, "zip-teeth", 0.7, 0.8, 2)
    z = on((-112, -30, 0), (0, 0, 1), 1.8)
    o.box(10, 13, 3, "steel", tuple(z), b=1), o.box(5, 26, 1.4, "steel", (z[0], z[1] - 18, z[2] + 1.2), (6, 0, 4), b=0.6)
    o.strap([(z[0], z[1] - 29, z[2] + 1), (z[0] + 1, z[1] - 52, z[2] + 5), (z[0] - 3, z[1] - 74, z[2] + 11)], 9, (0, 0, 1), "webbing-blue", 1.2, soft=along([(z[0], z[1] - 29, z[2]), (z[0], z[1] - 52, z[2] + 5), (z[0], z[1] - 74, z[2] + 11)], TAIL))
    # piping along the edges of the sides, bands of webbing, handles
    for s in (-1, 1):
        L = [on((s * 118 * 1, y, zz), (s * 0.9, 0, 0), 0.2) for y, zz in fillet([(-80, -50), (80, -50), (80, 50), (-80, 50), (-80, -50)], [0, 12, 12, 12, 0], 5)]
        o.tube(L, 1.5, "seam", 7, turn=16)
        ribbon(o, tree, [(s * 62, y) for y in np.linspace(-84, 84, 22)], 25, "webbing", 0.5, 1.3)
    hp = [on((-62, 0, 0), (0, 1, 0), 0.5), None, None, None, on((62, 0, 0), (0, 1, 0), 0.5)]
    y1 = max(hp[0][1], hp[4][1])
    handle = [hp[0], (-52, y1 + 22, 3), (0, y1 + 36, 5), (52, y1 + 22, 3), hp[4]]
    s = along(handle, lambda u: 0.55 * math.sin(math.pi * u) ** 1.5)
    o.strap(handle, 26, [(-0.8, 0.6, 0), (-0.5, 0.86, 0), (0, 1, 0), (0.5, 0.86, 0), (0.8, 0.6, 0)], "webbing", 2.4, soft=s), o.tube([(-34, y1 + 30.4, 4), (0, y1 + 36, 5), (34, y1 + 30.4, 4)], 8.5, "webbing-blue", 16, soft=s, turn=6)
    for x in (-62, 62):
        q = on((x, 0, 0), (0, 1, 0), 0.4)
        o.box(26, 40, 2.6, "webbing", (q[0], q[1], q[2]), (90, 0, 0), b=1), o.label("tool_tag", (q[0], q[1] + 1.4, 12), (0, 1, 0), (0, 0, -1), mat="paper", scale=0.6, on=False) if x > 0 else None
    # the card in its clear pocket
    o.label("bag_card", (0, -6, 70), mat="print-gloss", grid=(10, 7), scale=1.0, lift=1.2), o.label("cloth_tag", (100, -66, 70), mat="cloth-white", grid=(3, 2), lift=0.8)
    c = [on((x, y, 0), (0, 0, 1), 1.6) for x, y in rrect(110, 68, 4, 3, 0, -6)]
    o.tube(np.array(c + c[:1]), 1.1, "zip-tape", 6, smooth=False, cap=False)
    for x, y in ((-80, -60), (80, 60), (-80, 60), (80, -60)):
        ribbon(o, tree, [(x, y + v) for v in np.linspace(-19, 19, 8)], 38, "velcro", 1.4, 1.6, 7, -1)
    return o


def towel():
    """Gathered in a loop at the top, drifting open below."""
    o = Obj("towel")
    nu, nv, full = 66, 42, 300
    u, v = np.linspace(-1, 1, nu + 1), np.linspace(0, 1, nv + 1)
    P = np.empty((nv + 1, nu + 1, 3))
    for j, t in enumerate(v):
        W = 34 + 176 * (1 - math.exp(-2.6 * t)) + 26 * t
        s = math.sqrt(2 * max((full / W) ** 2 - 1, 0.0))
        n = 3.4 - 1.2 * t
        k = 2 * math.pi * n / W
        x = u * W / 2
        ph = 0.9 * t + 1.1 * G.noise3(np.stack([u * 1.7, 0 * u + t * 1.3, 0 * u], 1), 3)
        z = np.sin(k * x + ph) * s / k * (0.86 + 0.14 * np.cos(3 * u + 2 * t))
        # smooth turns, not a pure sine: cloth folds are rounder at the turns
        P[j] = np.stack([x + 0.22 * s / k * np.sin(2 * (k * x + ph)) + 16 * t * t * math.sin(1.4 * t), 150 - 372 * t + 9 * u ** 2 * t - 6 * np.abs(z) / 20, z * (0.8 + 0.2 * t) + 38 * t ** 2 * np.sin(1.2 * u + 0.6)], 1)
    P = P[::-1]
    fine = 0.7 * G.noise3(P.reshape(-1, 3) / 9, 6).reshape(P.shape[:2])
    P[:, :, 2] += fine
    s = lambda q: np.clip((0.150 - q[:, 1]) / 0.372, 0, 1) ** 1.5
    # stripes near both ends
    rows = np.linspace(1, 0, nv + 1)
    def part(a, b, mat):
        sheet(o, P[a:b + 1], mat, soft=s, uv=grid_uv(a, b)), sheet(o, P[a:b + 1] - (0, 0, 0.2), mat, flip=True, soft=s, uv=grid_uv(a, b))
    def grid_uv(a, b):
        return np.stack([np.tile((u + 1) * full / 2 * MM, b - a + 1), np.repeat(np.arange(a, b + 1) / nv * 0.372, nu + 1)], 1)
    for a, b, m in ((0, 3, "terry"), (3, 5, "terry-blue"), (5, 6, "terry"), (6, 7, "terry-blue"), (7, nv, "terry")):
        part(a, b, m)
    # the loop and a band round the gathers
    band = [(21 * math.cos(t), 134 + 1.2 * math.sin(3 * t), 17 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 33)]
    o.strap(band, 11, [(math.cos(t), 0, math.sin(t)) for t in np.linspace(0, 2 * math.pi, 33)], "webbing-blue", 1.6, smooth=False)
    o.strap([(-5, 140, 0), (-9, 162, 2), (0, 180, 3), (9, 162, 2), (5, 140, 0)], 9, [(-1, 0.1, 0), (-0.9, 0.4, 0), (0, 1, 0), (0.9, 0.4, 0), (1, 0.1, 0)], "webbing", 1.4)
    o.label("towel_tag", (0, 134, 60), mat="cloth-white", grid=(6, 1), scale=0.8, lift=0.5)
    return o


def headset():
    """Band at the top (+y), left ear at +x, facing +z."""
    o = Obj("headset")
    arc = [(76 * math.sin(a), 6 + 92 * math.cos(a), 0) for a in np.linspace(-1.75, 1.75, 41)]
    nor = [(math.sin(a), math.cos(a), 0) for a in np.linspace(-1.75, 1.75, 41)]
    o.strap(arc, 22, nor, "plastic-black", 2.6, smooth=False)
    pad = [(np.array(p) - np.array(n) * 6.0) for p, n in list(zip(arc, nor))[9:32]]
    pn = nor[9:32]
    # the cushion under it: a soft roll
    T_, _, _ = G.frames(np.array(pad))
    q = ellipse(1, 1, 16, 2.6)
    B = np.array([(0, 0, 1.0)] * len(pad))
    taper = np.clip(np.sin(np.linspace(0, math.pi, len(pad))) * 3.2, 0.25, 1)
    S = np.stack([np.array(pad) + B * c[0] * 12.5 * taper[:, None] + np.array(pn) * c[1] * 5.6 * taper[:, None] for c in np.concatenate([q, q[:1]])], 1)
    sheet(o, S, "leather-soft", flip=True)
    for s in (-1, 1):
        M = M4((s * 74, -14, 0), (0, 90 * s, 0)) @ M4((0, 0, 0), (0, 0, 0))
        # yoke
        o.strap([(s * 75.5, 18, 0), (s * 79, 8, 0), (s * 83, -2, 0)], 15, (s, 0.3, 0), "alu-dark", 3)
        fork = [(s * 82, -14 + 33 * math.sin(a), 33 * math.cos(a)) for a in np.linspace(-0.1, math.pi + 0.1, 25)]
        o.strap(fork, 8, (s, 0, 0), "plastic-black", 3, smooth=False)
        cup = [(0, 15.5), (22, 15.5), (30, 13), (35.5, 7), (37, 0), (36, -3.4)]
        o.turn([(r, z) for r, z in cup[::-1]], "matt-black", M=M @ Matrix.Diagonal((0.88, 1.06, 1, 1)), seg=40, r=[0, 2, 6, 6, 8, 0])
        o.turn([(33, -3.2), (36.6, -4), (38, -9), (36, -15.5), (30, -18.4), (24, -16), (21, -9), (20.6, -5)][::-1], "leather-soft", M=M @ Matrix.Diagonal((0.88, 1.06, 1, 1)), seg=34, r=[0, 1, 5, 5, 5, 5, 3, 0])
        o.turn([(21, -5.4), (0, -5.0)], "mesh-cloth", M=M @ Matrix.Diagonal((0.88, 1.06, 1, 1)), seg=36)
        o.label("headset_ink", (s * 92, -14, 0), (s, 0, 0), mat="matt-black", grid=(2, 2), scale=1.15)
        o.turn([(2.6, 0), (2.6, 1), (1.6, 1.8), (0, 2)], "steel", (s * 84, 18.5, 0), (0, 90 * s, 0), 20)
    # microphone on its boom, left side
    boom = [(88, -22, 8), (91, -34, 26), (86, -58, 52), (66, -76, 78), (44, -80, 90)]
    s1 = along(boom, lambda u: 0.10 * u ** 1.6)
    o.turn([(9, 0), (9, 6), (7.6, 7.4), (0, 7.4)], "plastic-black", (86, -20, 8), (0, 90, 0), 30, r=[0, 1, 1, 0])
    o.tube(boom, 2.0, "cable-black", 10, soft=s1, turn=7)
    M = facing(boom[-1], Vector(boom[-1]) - Vector(boom[-2]), (0, 1, 0))
    o.turn([(0, -8), (4.4, -8), (7.4, -4), (7.8, 4), (6.4, 10), (3, 12.6), (0, 13)], "foam-black", M=M, seg=18, r=[0, 2, 3, 3, 3, 2, 0], soft=lambda v: np.full(len(v), 0.1))
    path = [(-80, -48, 0), (-82, -66, 2), (-92, -100, 12), (-120, -132, 26), (-152, -136, 34), (-172, -112, 36), (-168, -84, 30)]
    s2 = along(path, TAIL)
    o.turn([(3.4, 0), (3.0, 10), (2.2, 14)], "rubber", (-80, -46, 0), (90, 0, 0), 16), o.tube(path, 1.7, "cable-black", 9, soft=s2, turn=9)
    M = facing(path[-1], Vector(path[-1]) - Vector(path[-2]), (0, 0, 1))
    one = lambda v: np.ones(len(v))
    o.turn([(2.0, -4), (3.4, 0), (4.4, 4), (4.4, 22), (3.4, 23)], "plastic-black", M=M, seg=20, r=[0, 1, 1, 0.6, 0], soft=one), o.turn([(1.75, 22), (1.75, 31), (1.3, 32), (1.7, 33.4), (0.4, 36), (0, 36)], "gold", M=M, seg=16, soft=one)
    return o


def glasses():
    """Looking along +z as the wearer does; opened."""
    o = Obj("glasses")
    lens = fillet([(-26, -17), (18, -19), (27, 2), (25, 15), (-20, 17), (-29, 6)], [12, 14, 12, 9, 9, 9], 8, True)
    for s in (-1, 1):
        L = lens * (s, 1)
        L = L if s > 0 else L[::-1]
        M = M4((s * 34, 0, 0), (0, 8 * s, 0))
        c = 1.0
        hole = (L * 0.9)[::-1]
        o.mesh(solid_of(L * 1.02, 4.4, [hole]), "tortoise", M=M @ M4((0, 0, -2.2)), b=1.1, seg=2, angle=50)
        # lens: a shallow dome, dark at the top
        r = np.linspace(0, 1, 5)
        K = np.concatenate([L, L[:1]]) * 0.905
        F = np.stack([np.concatenate([K * q, np.full((len(K), 1), 1.0 + 2.2 * (1 - q * q))], 1) for q in r])
        flip = s > 0
        sheet(o, F, "lens-tint", flip=True, M=M, uv=np.stack([F[:, :, 0].ravel(), F[:, :, 1].ravel()], 1) * MM), sheet(o, F - (0, 0, 1.6), "lens-tint", M=M, uv=np.stack([F[:, :, 0].ravel(), F[:, :, 1].ravel()], 1) * MM)
        # temple
        t = [(s * 63.5, 8, -2), (s * 68, 8.4, -14), (s * 70, 8.4, -50), (s * 70, 6.5, -92), (s * 68.5, 0, -118), (s * 66.5, -14, -140)]
        T = G.catmull(np.array(t) * MM, 0.02, 7) / MM
        w = np.interp(np.linspace(0, 1, len(T)), [0, 0.12, 0.6, 1], [5.6, 4.6, 3.4, 4.2])
        tt = np.gradient(T, axis=0)
        tt /= np.linalg.norm(tt, axis=1, keepdims=True)
        side = np.array([(s, 0, 0)] * len(T))
        up = np.cross(tt, side)
        q = ellipse(1, 1, 14, 3)
        S = np.stack([T + side * c_[0] * 1.7 + up * c_[1] * w[:, None] for c_ in np.concatenate([q, q[:1]])], 1)
        sheet(o, S, "tortoise", flip=True)
        o.loft([np.stack([T[-1, 0] + q[:, 0] * 1.7 * k_, T[-1, 1] + q[:, 1] * 4.2 * k_ * 0.35 - (1 - k_) * 2, np.full(14, T[-1, 2]) - q[:, 1] * 4 * k_ - (1 - k_) * 1], 1) for k_ in (1, 0.4)], "tortoise", b=0, smooth=60)
        o.box(6.4, 8, 4, "steel", (s * 62, 8, -3.4), b=0.8), o.label("glasses_ink", (s * 73, 8, -36), (s, 0, 0), mat="tortoise", grid=(6, 1), scale=0.86)
        # nose pads
        o.geo(G.tube(np.array([(s * 7.4, -2, -1), (s * 7.8, -5, -5), (s * 7.4, -7, -7)]) * MM, 0.55 * MM, "x", 7), "steel")
        V, T3 = ball(2)
        o.put(V * (1.3 * MM, 4.4 * MM, 2.6 * MM), V, V[:, :2] * 0.01, "plastic-milk", T3, M=M4((s * 7.0, -7.4, -7.6), (0, 24 * s, 12 * s)))
    o.loft([np.stack([np.full(14, x), 6.5 + h * 1.0 * ellipse(1, 1, 14, 2.6)[:, 0] * 1.0 + a, 2.0 * ellipse(1, 1, 14, 2.6)[:, 1] + 0.6], 1) for x, h, a in ((-9.5, 5.6, -1), (-4, 3.0, 1.2), (4, 3.0, 1.2), (9.5, 5.6, -1))], "tortoise", b=0, smooth=70)
    # neck cord
    path = [(66.5, -14, -140), (80, -22, -168), (70, -30, -214), (20, -34, -240), (-30, -32, -238), (-72, -28, -210), (-80, -22, -168), (-66.5, -14, -140)]
    o.tube(path, 1.3, "cord-blue", 7, soft=along(path, HOOP))
    for s in (-1, 1):
        o.tube([(s * 67.4, -6, -128), (s * 66.5, -14, -140), (s * 68, -17, -149)], 3.0, "rubber", 12)
    return o


def plush():
    """A small whale, sewn from two cloths. Head at +x, back up (+y)."""
    o = Obj("plush")
    n, m = 45, 36
    x = np.linspace(0, 1, n)
    R = 38 * np.sin(np.pi * np.clip(x, 0.0, 1) ** 0.62) ** 0.62 * (1 - 0.30 * x) + 1.5
    R[0] = 0.4
    X = 56 - 132 * x
    cy = 10 * np.clip(x - 0.55, 0, 1) ** 1.5 * 6.0
    seam = math.radians(-24)
    a = np.linspace(seam, math.pi - seam, m + 1)       # over the back
    b = np.linspace(math.pi - seam, 2 * math.pi + seam, m // 2 + 1)  # under the belly

    def skin(ang, k):
        P = np.empty((n, len(ang), 3))
        for i in range(n):
            f = np.minimum(np.abs(ang - ang[0]), np.abs(ang - ang[-1]))
            pinch = 1 - 0.09 * np.exp(-(f / 0.07) ** 2)
            pu = 0.02 * np.sin(x[i] * 86) * np.exp(-(f / 0.16) ** 2)
            w = 1.02 * R[i] * (pinch + pu)
            P[i] = np.stack([np.full(len(ang), X[i]), cy[i] + np.sin(ang) * w * (0.9 if k else 0.94), np.cos(ang) * w], 1)
        P += 0.7 * G.noise3(P.reshape(-1, 3) / 14, 5 + k).reshape(P.shape[:2])[:, :, None] * (0, 1, 1)
        return P
    A, B = skin(a, 0), skin(b, 1)
    sheet(o, A, "plush-blue", flip=False), sheet(o, B, "plush-cream", flip=False)
    # flukes and fins: little pillows
    fl = fillet([(0, -9), (0, 9), (-18, 30), (-40, 44), (-34, 22), (-26, 0), (-34, -22), (-40, -44), (-18, -30)], [3, 3, 14, 5, 14, 5, 14, 5, 14], 5, True)
    pad_(o, fl[::-1], 7, "plush-blue", M4((-72, 24, 0), (90, 0, 0)) @ M4((0, 0, 0), (0, 18, 0)))
    skin_ = o.surface()
    side = lambda x, y, s: skin_.ray_cast(Vector((x, y, s * 200)) * MM, Vector((0, 0, -s)))[0].z / MM
    for s in (-1, 1):
        fin = fillet([(10, 0), (-10, 0), (-26, -30), (-10, -34), (6, -18)], [4, 4, 7, 7, 14], 5, True)
        pad_(o, fin, 6, "plush-blue", M4((16, -10, side(16, -10, s) - s * 3), (-s * 52, 0, 0)))
        # a bead of an eye with a stitched lid, cheeks of felt
        e = np.array((34, 4, side(34, 4, s) + s * 0.6))
        V, T = ball(3)
        o.put(V * 3.6 * MM, V, V[:, :2] * 0.01, "bead", T, M=M4(e))
        o.tube([(e[0] - 4.6, e[1] + 2.6, e[2] + s * 1.2), (e[0], e[1] + 5.6, e[2] + s * 1.4), (e[0] + 4.4, e[1] + 3.4, e[2] - s * 0.4)], 0.6, "thread", 7)
    t = o.surface()
    # a smile in backstitch, round the front
    for k, f in enumerate(np.linspace(-0.92, 0.92, 15)):
        ends = []
        for g in (f - 0.045, f + 0.045):
            d = Vector((math.cos(g * 1.25), 0, math.sin(g * 1.25)))
            y = -12 + 7 * g * g
            h = t.ray_cast((Vector((10, y, 0)) + d * 200) * MM, -d)
            ends.append(np.array(h[0]) / MM + np.array(d) * 0.35 if h[0] is not None else None)
        if ends[0] is not None and ends[1] is not None:
            o.tube([ends[0], (ends[0] + ends[1]) / 2 + 0.25 * np.array(d), ends[1]], 0.65, "thread", 7)
    # tag, and the string it hung from at launch
    h_ = o.surface().ray_cast(Vector((-34, 90, 6)) * MM, Vector((0, -1, 0)))[0]
    M = M4((-34, h_.y / MM + 6.5, 6), (0, 0, 14))
    a_ = np.linspace(-1, 1, 5)
    Tg = np.stack([np.stack([a_ * 8, 0 * a_ + y, 0.8 * np.sin(y / 5 + a_)], 1) for y in np.linspace(-8, 8, 5)])
    print_sheet_at(o, Tg, "plush_tag", M), sheet(o, Tg - (0, 0, 0.3), "cloth-white", flip=True, M=M)
    path = [(4, 34, 0), (6, 60, 6), (24, 92, 18), (52, 106, 22), (74, 92, 14)]
    o.tube(path, 0.9, "cord", 6, soft=along(path, TAIL), turn=5), o.turn([(0, 0), (3, 0), (3, 1), (0, 1.4)], "thread", (4, 34, 0), (-90, 0, 0), 14)
    return o


def print_sheet_at(o, P, name, M):
    k = len(o.chunks)
    a = ART[name]
    ny, nx = P.shape[:2]
    uv = np.stack([np.tile(a["x"] + a["w"] * np.linspace(0, 1, nx), ny), np.repeat(a["y"] + a["h"] * np.linspace(1, 0, ny), nx)], 1) / (ART["sheet"]["w"], ART["sheet"]["h"])
    sheet(o, P, "cloth-white", uv=uv, M=M)
    o.chunks[k]["p"][:] = 1


def pad_(o, outline, t, mat, M):
    """An outline stuffed like a cushion: thick in the middle, a seam all round."""
    P = np.asarray(outline, float)
    c = P.mean(0)
    P = np.concatenate([P, P[:1]])
    q = np.array([1.0, 0.985, 0.93, 0.82, 0.62, 0.36, 0.0])
    h = t * np.sqrt(1 - q ** 3.2) * 0.62
    A = np.stack([np.concatenate([c + (P - c) * k, np.full((len(P), 1), z)], 1) for k, z in zip(q, h)])
    sheet(o, A, mat, M=M), sheet(o, A * (1, 1, -1), mat, flip=True, M=M)


def harmonica():
    """Holes towards +y, the low end at -x, its name towards +z."""
    o = Obj("harmonica")
    w = 102
    n = 10
    for i in range(n + 1):
        o.box(1.6 if 0 < i < n else 9.0, 24.6, 6.4, "comb-red", (-40 + i * 8 + (0 if 0 < i < n else (-4.2 if i == 0 else 4.2)), 0, 0), b=0.25)
    o.box(96, 14, 6.0, "comb-red", (0, -5.4, 0), b=0.2), o.box(82, 3, 6.2, "void", (0, 1, 0), b=0)
    for s in (-1, 1):
        o.box(w - 3, 26, 1.0, "brass", (0, 0, s * 3.8), b=0.3)
        # cover plate: bellied, open at the back, turned over at the front
        prof = [(12.4, 4.4), (12.2, 5.4), (10.2, 6.0), (6, 8.4), (0, 9.9), (-6, 10.2), (-10.6, 9.6), (-12.6, 8.8)]
        prof = fillet([(y, z) for y, z in prof], [0, 0.6, 1.4, 4, 6, 6, 3, 0], 3)
        X = np.array([-1, -0.992, -0.975, -0.94, -0.88, 0.0, 0.88, 0.94, 0.975, 0.992, 1.0]) * (w / 2 - 1)
        k = np.array([0.02, 0.18, 0.5, 0.82, 0.97, 1.0, 0.97, 0.82, 0.5, 0.18, 0.02])
        S = np.stack([np.stack([0 * prof[:, 0] + x, prof[:, 0], s * (4.4 + (prof[:, 1] - 4.4) * q)], 1) for x, q in zip(X, k)])
        sheet(o, S, "chrome", flip=s < 0), sheet(o, S - (0, 0, s * 0.45), "steel-dark", flip=s > 0)
        for x in (-46.4, 46.4):
            o.screw(2.2, (x, -2, s * 5.0), (0 if s > 0 else 180, 0, 0), "brass")
    o.label("harp_ink", (0, -3.2, 14), mat="chrome", grid=(26, 14), scale=0.84, lift=0.12), o.label("harp_nums", (0, 9.0, 14), mat="chrome", grid=(26, 8), scale=1.0, lift=0.12), o.label("harp_key", (43.4, 6, 14), mat="chrome", grid=(5, 6), scale=0.55, lift=0.12)
    o.box(24, 12, 1.6, "velcro", (0, -3, -10.6), b=0.3)
    return o


def photo():
    """The print, a little curled; picture towards +z."""
    o = Obj("photo")
    x, y = np.meshgrid(np.linspace(-75, 75, 19), np.linspace(-50, 50, 13))
    z = 5.5 * (x / 75) ** 2 + 1.6 * (y / 50) * (x / 75) ** 3 - 2 + 1.2 * np.clip((x + y * 1.2 - 100) / 30, 0, 1) ** 2 * 4
    P = np.stack([x * (1 - 0.0024 * (x / 75) ** 2), y, z], 2)
    print_sheet(o, P, "photo", "photo"), print_sheet(o, P - (0, 0, 0.32), "photo_back", "paper", back=True), sheet(o, np.stack([rim(P - (0, 0, 0.32)), rim(P)]), "paper")
    o.box(18, 18, 1.6, "velcro", (0, 34, -2.9), b=0.3)
    return o


PROPS = {"sample": sample, "cargo": cargo, "towel": towel, "headset": headset, "glasses": glasses, "plush": plush, "harmonica": harmonica, "photo": photo}
