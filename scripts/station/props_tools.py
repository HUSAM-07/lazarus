"""Instruments and tools: camera, torch, tablet, cue cards, pens, scissors, screwdriver, ratchet, tape, meters. Millimetres; the
prop's frame is the one src/station/props/defs.ts gives its grips in."""
import math
import numpy as np
from props_lib import *

X90 = (0, 90, 0)  # turns what was made about z to lie along x


def camera():
    """Lens along +z, grip at -x (a right hand's side from behind), screen on the back."""
    o = Obj("camera")
    body = [(-75, -52), (-68, -60), (68, -60), (75, -52), (75, 30), (66, 40), (34, 42), (27, 62), (-11, 62), (-18, 42), (-66, 40), (-75, 30)]
    P = fillet(body, [6, 6, 6, 6, 8, 8, 5, 7, 7, 5, 8, 8], 3, True)
    o.slab(P, 54, "body", (0, 0, -27), b=3.2, seg=2)
    grip = [(ellipse(17.5 + a, 19.5 + b, 22, 2.6) + (-57.5, 26 + z)) for a, b, z in ((-2, -3, -1), (0, 0, 0), (-0.8, -1.5, 0), (-0.8, -1, 0), (0.6, 0, 0), (0.5, 0, -1), (-1.5, -2, -2))]
    ys = (-59, -56, -38, -14, 12, 30, 35)
    o.loft([np.stack([r[:, 0], np.full(22, y), r[:, 1]], 1)[::-1] for r, y in zip(grip, ys)], "leather", b=0, smooth=60)
    for z, d in ((27.0, 1), (-27.0, -1)):  # leather panels front and back
        pan = fillet([(-34, -52), (69, -52), (69, 24), (-34, 24)], 6, 4, True) if d > 0 else fillet([(-71, -54), (-40, -54), (-40, -8), (-71, -8)], 6, 4, True)
        o.slab(pan if d > 0 else pan * (-1, 1), 1.4, "leather", (0, 0, z), (0, 0 if d > 0 else 180, 0), b=0.6)
    # shutter button, wheel, dials and keys
    o.turn([(9.5, 0), (9.5, 3.4), (8.2, 4.2), (0, 4.2)], "metal-black", (-60, 33.5, 36), (-78, 0, 0), 32)
    o.turn([(6, 0), (6, 6.0), (5, 6.8), (0, 6.3)], "chrome", (-60, 33.5, 36), (-78, 0, 0), 28, r=[0, 1, 1, 0])
    o.slab(gear(8.5, 0.8, 16), 10, "rubber", (-52, 27, 46.5), (0, 90, 0), b=0)
    o.slab(gear(12.5, 0.6, 20), 8.5, "metal-black", (52, 40, 0), (-90, 0, 0), b=0), o.turn([(12, 0), (12, 1.0), (11, 1.6), (0, 1.6)], "metal-black", (52, 48.5, 0), (-90, 0, 0), 36)
    o.label("cam_dial", (52, 50.1, 0), (0, 1, 0), (0, 0, -1), "metal-black", scale=1.12)
    o.slab(gear(9, 0.6, 18), 5, "metal-black", (-40, 40.5, -12), (-90, 0, 0), b=0), o.turn([(8.6, 0), (8.6, 0.8), (0, 1.2)], "metal-black", (-40, 45.5, -12), (-90, 0, 0), 32)
    o.box(22, 14, 2.4, "glass-dark", (-46, 41, 10), (-90, 0, 0), b=0.8)
    o.box(21, 18, 1.6, "steel", (8, 62.6, -4), (-90, 0, 0), b=0.4)  # shoe
    for x in (-1, 17):
        o.box(3.2, 17, 3.4, "steel", (x, 64.8, -4), (-90, 0, 0), b=0.5)
    o.box(12, 14, 0.8, "void", (8, 63.8, -4), (-90, 0, 0), b=0.2)
    # back: screen on its hinge, eyepiece, keys and thumb wheel
    o.box(86, 60, 6.5, "plastic-black", (15, -20, -29.6), b=1.6), o.box(79, 54, 1.0, "glass-dark", (15, -20, -33.0), b=0.4)
    o.label("cam_lcd", (15, -20, -33.5), (0, 0, -1), mat="screen", on=False, lift=0.12)
    eye = fillet([(-20, -13), (20, -13), (20, 9), (-20, 9)], 8, 2, True)
    o.slab(eye, 13, "rubber", (8, 49, -27), (0, 180, 0), b=2.6, seg=2, holes=[fillet([(-12, -7), (12, -7), (12, 5), (-12, 5)], 3, 4, True)[::-1]])
    o.box(25, 13, 1, "glass-dark", (8, 48, -31), b=0.2)
    for k, (x, y) in enumerate(((-52, 26), (-64, 26), (-52, 4), (-64, 4), (52, 26), (40, 26))):
        o.turn([(4.4, 0), (4.4, 1.0), (3.4, 1.8), (0, 2.0)], "plastic-black", (x, y, -26.8), (0, 180, 0), 24)
        o.label("cam_marks", (x, y - 6.5, -27), (0, 0, -1), mat="body", crop=(k / 6, 0, (k + 1) / 6, 1), scale=0.9)
    o.slab(gear(12, 0.6, 20), 2.6, "metal-black", (-56, -26, -28), (0, 180, 0), b=0), o.turn([(8, 0), (8, 3.4), (7, 4), (5.5, 3.6), (0, 3.6)], "plastic-black", (-56, -26, -28), (0, 180, 0), 32)
    o.box(18, 11, 6, "rubber", (-60, 17, -29), b=2.6, seg=3)
    # card door, lugs, base plate with the strap's shoe, velcro
    o.box(1.4, 44, 26, "rubber", (75, -20, -4), b=0.5)
    o.box(60, 46, 7, "metal-black", (20, -63.4, 0), (90, 0, 0), b=1.4), o.turn([(5, 0), (5, 0.6), (0, 0.8)], "steel", (20, -66.9, 0), (90, 0, 0))
    o.turn([(3.6, 0), (3.6, 4), (0, 4)], "steel", (74, 27, 0), (0, 90, 0), 20, r=[0, 0.8, 0])
    ring = [(80, 27 + 5.5 * math.sin(a), 5.5 * math.cos(a)) for a in np.linspace(0, 2 * math.pi, 17)]
    o.tube(ring, 0.8, "steel", 5, smooth=False, cap=False)
    # front: mount, marks, lens
    lx = 8
    o.turn([(37, 26), (37, 31), (35, 33.4), (33, 33.4)], "steel", (lx, 0, 0), seg=32, r=[0, 0.9, 0.6, 0])
    o.label("cam_brand", (8, 50.5, 27.2), mat="body", scale=1.0), o.label("cam_model", (57, 30, 27.2), mat="body")
    o.turn([(5, 0), (5, 3), (4, 4.2), (0, 4.6)], "metal-black", (50, -14, 27), seg=24)
    L = dict(at=(lx, 0, 0), seg=32)
    o.turn([(33, 32), (39, 33), (41, 36), (41, 66), (43.5, 70), (43.5, 74)], "lens-black", r=[0, 1, 2, 3, 2, 0], **L)
    o.turn([(43.6, 73), (44.8, 73.6), (44.8, 76.2), (43.6, 76.8)], "ring-red", **L)
    o.turn([(43, 76), (43, 80)], "lens-black", **L), o.slab(gear(45.2, 1.5, 28, 0.55), 30, "rubber", (lx, 0, 80), b=0)
    o.turn([(43, 110), (44.6, 110.6), (44.6, 126), (43, 126.6)], "lens-black", r=[0, 0.8, 0.8, 0], **L)
    o.slab(gear(46.6, 1.9, 26, 0.62), 46, "rubber", (lx, 0, 126.6), b=0)
    o.turn([(43.4, 172), (45.6, 173), (45.6, 208), (47.4, 212), (47.4, 226), (45, 227.6), (42.5, 227.6), (40, 222)], "lens-black", r=[0, 0.8, 3, 3, 1.4, 0.8, 0.8, 0], **L)
    # hood: a tube with a cut-away rim, matt inside
    a = np.linspace(0, 2 * math.pi, 53)
    top = 268 - 13 * np.clip(np.cos(2 * a), -0.6, 0.75)
    rows = [np.stack([lx + r * np.cos(a), r * np.sin(a), z + 0 * a], 1) for r, z in ((49.2, 214), (50.2, 216), (52.2, top - 1), (51.7, top), (50.6, top), (50.1, top - 1), (47.4, 229))]
    H = np.stack(rows)
    sheet(o, H[:3], "lens-black"), sheet(o, H[2:5], "lens-black"), sheet(o, H[4:], "matt-black")
    o.turn([(47.4, 229), (39, 229), (38, 224), (37, 216)], "matt-black", **L)
    o.turn([(37.4, 217), (34, 220.6), (26, 223.4), (14, 225.1), (0, 225.6)], "lens-glass", **L)
    M = M4((lx, 0, 0))
    o.wrap("lens_name", 45.6, 187, 195, 25, 143, "lens-black", M, flip=True)
    o.wrap("lens_scale", 44.6, 113.4, 122.6, 12, 170, "lens-black", M, 32, flip=True)
    o.wrap("lens_focus", 45.6, 176.4, 184.6, 10, 172, "lens-black", M, 32, flip=True)
    o.box(20, 27, 3, "lens-black", (lx + 40.6, 0, 52), (0, 90, 0), b=1)
    for k, z in enumerate((44, 52, 60)):
        o.box(1.8, 8, 3.4, "plastic-black", (lx + 42.6, 2, z), b=0.6)
    o.label("lens_switch", (lx + 42.2, 0, 52), (1, 0, 0), (0, 0, 1), "lens-black", scale=0.72)
    # velcro, tag, strap: a sling, both ends on the left so that it trails clear of the hand
    o.box(24, 16, 1.6, "velcro", (62, 8, -27.6), b=0.3), o.label("cam_tag", (75.7, -20, -4), (1, 0, 0), (0, 0, 1), mat="paper", scale=0.68, on=False, lift=0.15)
    path = [(80, 24, 0), (100, 14, -6), (150, -22, -22), (186, -92, -40), (178, -170, -46), (122, -214, -38), (66, -186, -20), (40, -128, -4), (28, -86, 0), (24, -68, 0)]
    n = len(path)
    nor = [(0.35, 0.93, 0.1), (0.4, 0.9, 0.1), (0.7, 0.68, 0.2), (0.93, 0.1, 0.3), (0.8, -0.45, 0.4), (0.15, -0.9, 0.4), (-0.6, -0.7, 0.35), (-0.9, -0.3, 0.3), (-0.95, -0.2, 0.2), (-0.95, -0.2, 0.1)]
    soft = along(path, HOOP)
    o.strap(path, 13, nor, "webbing", 1.4, soft=soft)
    wide = G.catmull(np.array(path[2:7], float) * MM, 0.01, 6) / MM
    q = np.linspace(0, 4, len(wide))
    wn = np.stack([np.interp(q, np.arange(5), np.array(nor[2:7])[:, k]) for k in range(3)], 1)
    wn /= np.linalg.norm(wn, axis=1, keepdims=True)
    o.strap(wide, 34, wn, "neoprene", 4.4, soft=soft, smooth=False)
    # the maker's name along the outside of the pad
    a = ART["strap_print"]
    i0, i1 = int(len(wide) * 0.3), int(len(wide) * 0.72)
    W, N = wide[i0:i1 + 1], wn[i0:i1 + 1]
    T_ = np.gradient(W, axis=0)
    B = np.cross(N, T_ / np.linalg.norm(T_, axis=1, keepdims=True))
    s = np.linalg.norm(np.diff(W, axis=0), axis=1).cumsum()
    s = np.concatenate([[0], s]) / s[-1]
    V = np.concatenate([W + B * 13 + N * 2.35, W - B * 13 + N * 2.35]) * MM
    k = len(W)
    uv = np.concatenate([np.stack([a["x"] + a["w"] * s, np.full(k, a["y"])], 1), np.stack([a["x"] + a["w"] * s, np.full(k, a["y"] + a["h"])], 1)]) / (ART["sheet"]["w"], ART["sheet"]["h"])
    T = [t for i in range(k - 1) for t in ((i, i + 1, k + i + 1), (i, k + i + 1, k + i))]
    fn = G.smooth_normals(V, np.array(T))
    if (fn * np.concatenate([N, N])).sum() < 0:
        T = [t[::-1] for t in T]
    o.put(V, np.concatenate([N, N]), uv, "neoprene", T, soft, art=1)
    for i, at in ((1, path[1]), (n - 2, path[n - 2])):  # sliders
        d = np.array(path[i + 1], float) - path[i - 1]
        o.mesh(solid_of(rrect(19, 14, 3), 4.4), "plastic-black", M=facing(np.array(at) - np.array(nor[i]) * 2.2, nor[i], d), b=0.9, soft=soft)
    o.mesh(solid_of(rrect(20, 12, 2), 6), "steel", (24, -70, 0), (90, 0, 0), b=1)
    return o


def torch():
    """Beam along +x, switch up at +y."""
    o = Obj("torch")
    K = dict(rot=X90)
    o.turn([(0, -76), (12.4, -76), (14.4, -73), (14.4, -62), (13.4, -61), (13.4, -58)], "anod", r=[0, 1.6, 1.2, 0.4, 0.4, 0], **K)
    for a, b in ((-58, -36), (-33.5, -11.5), (-9, 13)):
        o.slab(gear(14.6, 1.1, 26, 0.55), b - a, "anod", (a, 0, 0), X90, b=0)
    o.turn([(13.0, -58.5), (13.0, 13.5)], "anod", **K)
    o.turn([(14.4, 13), (14.4, 31), (17.6, 38), (17.6, 41), (16.6, 41.6), (16.6, 43.4), (17.6, 44), (17.6, 47), (16.6, 47.6), (16.6, 49.4), (17.6, 50), (17.6, 53), (16.6, 53.6), (16.6, 55.4), (18.8, 57), (18.8, 73), (17.6, 74.6), (16.2, 74.6), (15.6, 72.6)], "anod", r=[0, 2, 3] + [0.3] * 11 + [1, 1.4, 0.8, 0.5, 0], seg=48, **K)
    # reflector, chip, front glass
    t = np.linspace(0, 1, 9)
    o.turn([(15.6 - 12.4 * u ** 1.5, 72.4 - 19 * u) for u in t], "reflector", seg=48, **K)
    o.turn([(3.4, 53.4), (0, 53.4)], "lamp", seg=20, **K)
    o.box(3.4, 3.4, 0.6, "lamp", (53.9, 0, 0), X90, b=0.1)
    # switch
    o.turn([(8, 0), (8, 1.6), (7, 2.4), (6.2, 2.4)], "metal-black", (22, 13.2, 0), (-90, 0, 0), 32, r=[0, 0.6, 0.4, 0])
    o.turn([(6.2, 1.6), (5.6, 3.2), (3, 4.0), (0, 4.2)], "rubber-red", (22, 13.2, 0), (-90, 0, 0), 28)
    M = M4(rot=X90)
    o.label("torch_tag", (-22, 0, 15), (0, 0, 1), mat="paper", grid=(1, 10), scale=0.72, lift=0.12, bvh=round_x(15))
    o.label("torch_ink", (64.9, 0, -19), (0, 0, -1), mat="anod", grid=(1, 6), scale=0.27)
    # clip and lanyard
    o.strap([(-60, 0, -13.6), (-58, 0, -17.6), (-46, 0, -18.2), (-14, 0, -16.2), (-8, 0, -18.4)], 7, (0, 0, -1), "steel", 1.0)
    path = [(-75, 0, 0), (-90, 4, 4), (-126, 26, 16), (-156, 20, 34), (-166, -14, 38), (-146, -34, 24), (-112, -18, 6), (-88, -4, -2), (-75, 0, -1)]
    s = along(path, HOOP)
    o.tube(path, 1.5, "cord", 8, soft=s), o.rod(4.4, 13, "plastic-black", (-98, 0, 1.5), X90, 1.4, 20, soft=lambda v: s(v) * 0 + 0.13)
    o.turn([(5, -80), (5, -76)], "steel", r=0, **K)
    return o


def round_x(r):
    """What a label along a round body lies on when the body itself is ribbed."""
    t = np.linspace(0, 2 * math.pi, 65)
    V = np.array([(x * MM, r * MM * math.sin(a), r * MM * math.cos(a)) for x in (-400, 400) for a in t])
    return BVHTree.FromPolygons(V.tolist(), [q for i in range(64) for q in ((i, i + 1, 66 + i), (i, 66 + i, 65 + i))], all_triangles=True)


def tablet():
    """Screen towards +z, top at +y, in a rubber bumper."""
    o = Obj("tablet")
    o.slab(rrect(250, 180, 12, 8), 8.4, "alu-dark", (0, 0, -4.2), b=1.5, seg=3)
    hole = rrect(231, 163, 7, 6)[::-1]
    o.slab(rrect(258, 188, 17, 10), 12.6, "bumper", (0, 0, -6.6), b=2.4, seg=3, holes=[hole])
    for sx in (-1, 1):
        for sy in (-1, 1):
            c = fillet([(0, 0), (34, 0), (34, 34), (0, 34)], [3, 6, 17, 6], 5, True) * (sx, sy)
            o.slab(c if sx * sy > 0 else c[::-1], 3.4, "bumper", (sx * 95.5, sy * 60.5, -9), b=1.2)
    o.slab(rrect(232, 164, 7, 6), 0.8, "glass-dark", (0, 0, 3.9), b=0.3)
    o.label("tablet_screen", (0, 0, 4.8), mat="screen", on=False, lift=0.1)
    o.turn([(1.7, 0), (0, 0.05)], "lens-glass", (0, 79, 4.75), seg=16)
    o.label("tablet_label", (-52, -40, -4.4), (0, 0, -1), mat="paper")
    for x, y in ((-70, 50), (70, 50), (-20, 4), (70, -46)):
        o.box(38, 25, 2.4, "velcro", (x, y, -5.2), b=0.4)
    o.turn([(6.4, 0), (6.4, 1.2), (5, 1.6), (4.6, 0.6), (0, 0.6)], "lens-glass", (104, 71, -4.1), (0, 180, 0), 28)
    for x in (60, 76):
        o.box(11, 2.4, 2, "plastic-black", (x, 94, -0.5), (90, 0, 0), b=0.6)
    o.box(9, 1.2, 3, "void", (0, -94.1, 0), b=0.3)
    # elastic hand strap across the back
    o.strap([(-122, -18, -7), (-108, -18, -12), (-80, -19, -19), (-40, -19, -19), (-10, -18, -12), (2, -18, -7)], 30, (0, 0, -1), "webbing", 1.8)
    for x in (-122, 2):
        o.box(8, 38, 3, "plastic-black", (x, -18, -7), b=1)
    return o


def cuebook():
    """Cards on three rings along the top; face towards +z."""
    o = Obj("cuebook")
    rng = np.random.default_rng(4)
    w, h, n = 132, 204, 9
    gx, gy = np.linspace(-w / 2, w / 2, 9), np.linspace(-h / 2, h / 2, 13)
    x, y = np.meshgrid(gx, gy)

    def card(k, amount, dx, dy):
        z = 4.4 - k * 0.98
        d = (h / 2 - y) / h
        return np.stack([x + dx, y + dy, z + amount * d ** 2 * 9 + 0.6 * amount * np.sin(x / w * 2.6)], 2)
    rr = rrect(w, h, 3, 3)
    for k in range(n):
        am = 1.0 - k * 0.19 if k < 6 else -0.1 * (k - 5)
        P = card(k, am, 0 if k == 0 else rng.uniform(-0.9, 0.9), 0 if k == 0 else rng.uniform(-0.7, 0.7))
        if k == 0:
            print_sheet(o, P, "cue_page", "card"), sheet(o, P + (0, 0, -0.45), "card", flip=True)
        elif k == n - 1:
            sheet(o, P, "card"), print_sheet(o, P + (0, 0, -0.7), "cue_cover", "card-gloss", back=True)
        else:
            sheet(o, P, "card"), sheet(o, P + (0, 0, -0.45), "card", flip=True)
        rim = np.concatenate([P[0, :], P[1:, -1], P[-1, :-1][::-1], P[1:-1, 0][::-1]])
        rim = np.concatenate([rim, rim[:1]])
        sheet(o, np.stack([rim + (0, 0, -0.45), rim]), "card")
    # tabs down the right-hand edge, a colour a chapter
    for k, m in enumerate(("tab-red", "tab-yellow", "tab-blue", "tab-green", "tab-white")):
        z = 3.6 - k * 1.4
        o.box(9, 24, 0.7, m, (w / 2 + 3.6, 58 - k * 31, z + (1 - k * 0.19) * 9 * ((h / 2 - 58 + k * 31) / h) ** 2), b=0.2)
    for x0 in (-33, 0, 33):
        r = 11.5
        ring = [(x0 + 0.6 * math.sin(a), 95.5 + r * math.sin(a) + 3, 0.4 + r * math.cos(a)) for a in np.linspace(0, 2 * math.pi, 33)]
        o.tube(ring, 1.25, "steel", 9, smooth=False, cap=False)
        o.rod(1.8, 5, "steel", (x0, 98.5 + r, 0.4), (0, 0, 0), 0.5, 14)
    path = [(-33, 110, 0), (-42, 126, 4), (-70, 150, 16), (-104, 150, 22), (-122, 128, 14), (-108, 108, 2), (-74, 106, -2), (-46, 108, 0), (-34, 110, 0)]
    o.tube(path, 1.3, "cord", 7, soft=along(path, HOOP))
    o.box(34, 20, 2.2, "velcro", (0, -70, -5.4), (0, 0, 0), b=0.4)
    return o


def print_sheet(o, P, name, mat, back=False, soft=0.0, crop=(0, 0, 1, 1), lift=0.0):
    """A whole grid (rows from the bottom) carrying a print; back: seen from behind."""
    a = ART[name]
    ny, nx = P.shape[0], P.shape[1]
    u = np.linspace(crop[0], crop[2], nx)
    if back:
        u = u[::-1]
    v = np.linspace(crop[3], crop[1], ny)
    uv = np.stack([np.tile(a["x"] + 0.5 + (a["w"] - 1) * u, ny), np.repeat(a["y"] + 0.5 + (a["h"] - 1) * v, nx)], 1) / (ART["sheet"]["w"], ART["sheet"]["h"])
    k = len(o.chunks)
    sheet(o, P, mat, flip=back, uv=uv, soft=soft, lift=lift)
    o.chunks[k]["p"][:] = 1
    return o


def pen():
    """Point at +x."""
    o = Obj("pen")
    K = dict(rot=X90, seg=30)
    o.turn([(0, -64), (3.0, -64), (4.6, -62), (4.9, -20), (4.9, 1)], "chrome", r=[0, 0.8, 1, 2, 0], **K)
    o.turn([(4.9, 1), (5.2, 1.4), (5.2, 3.2), (4.9, 3.6)], "chrome", **K)
    o.turn([(4.9, 3.6), (4.9, 14)], "satin", **K)
    for i in range(9):
        x = 14 + i * 3.2
        o.turn([(4.5, x), (5.0, x + 0.4), (5.0, x + 2.3), (4.5, x + 2.8), (4.5, x + 3.2)], "rubber", **K)
    o.turn([(4.9, 42.8), (4.7, 48), (3.2, 60), (1.5, 66), (1.0, 66.4)], "chrome", r=[0, 2, 6, 0.6, 0], **K)
    o.turn([(0.75, 66), (0.75, 68.6), (0.4, 69.3), (0, 69.5)], "brass", rot=X90, seg=14)
    o.turn([(2.3, -72), (2.6, -71), (2.6, -63)], "chrome", **K), o.turn([(0, -72.6), (1.6, -72.6), (2.3, -72)], "chrome", **K)
    o.strap([(-60, 0, 4.4), (-60.5, 0, 7.6), (-56, 0, 8.6), (-30, 0, 7.4), (-19, 0, 5.6), (-15, 0, 6.6)], 4.2, (0, 0, 1), "chrome", 1.0)
    o.label("pen_ink", (-28, 0, -5), (0, 0, -1), mat="chrome", grid=(1, 6), scale=0.88)
    o.box(16, 7, 1.5, "velcro", (-8, 5.5, 0), (90, 0, 0), b=0.3)
    return o


def marker():
    """Point at +x, its cap pushed on behind."""
    o = Obj("marker")
    K = dict(rot=X90, seg=36)
    o.turn([(0, -58), (8.4, -58), (8.9, -57), (8.9, 32), (8.4, 33), (6.6, 34), (6.6, 44), (5.4, 45.4), (4.2, 52), (3.8, 52.6), (0, 52.6)], "plastic-white", r=[0, 0.6, 0.6, 0.6, 0.4, 0.6, 1, 0.6, 1.2, 0.4, 0], **K)
    o.wrap("marker_label", 8.95, -30, 32, 0, 360, "print-gloss", M4(rot=X90), 40)
    tip = [(52, 2.6, 2.2), (57, 2.6, 2.2), (61.5, 2.5, 0.8)]
    o.loft([np.stack([np.full(20, x), *(ellipse(a, b, 20, 4) + (0, (1.4 if x > 60 else 0))).T], 1) for x, a, b in tip], "felt", b=0.3)
    o.turn([(0, -92), (6.6, -92), (8.6, -90), (10.0, -60), (10.0, -47), (9.0, -47), (8.9, -48)], "plastic-black", r=[0, 1.4, 1.6, 4, 0.4, 0.3, 0], **K)
    o.box(34, 4, 2.2, "plastic-black", (-70, 0, 11.6), b=0.8), o.box(5, 4, 3, "plastic-black", (-86, 0, 9.6), b=0.6)
    o.box(20, 10, 1.6, "velcro", (18, 9.6, 0), (90, 0, 0), b=0.3)
    return o


def scissors():
    """Blades along +x, a little open."""
    o = Obj("scissors")
    blade = [(-14, -7), (6, -8.4), (30, -7.6), (86, -1.6), (96, 2.4), (97, 3.6), (30, 5.4), (6, 7.0), (-14, 6)]
    for s, z, m in ((1, 0.2, "grip-orange"), (-1, -2.2, "grip-orange")):
        a = 7.5 * s
        P = np.array(blade, float) * (1, s)
        P = P[::s]
        o.slab(fillet(P, [2, 6, 40, 20, 2, 0.6, 30, 6, 2][::s], 3, True), 2.0, "blade", (0, 0, z), (0, 0, a), b=0.35)
        edge = [(28, 5.35 * s), (95, 3.7 * s), (95, 1.7 * s), (28, 2.6 * s)]
        o.slab(np.array(edge)[::-s], 0.25, "blade-edge", (0, 0, z + (1.95 if s > 0 else -0.2)), (0, 0, a), b=0)
        # tang into a moulded bow
        big = s < 0
        cx, cy, ax_, by = (-62, -9.5 * s, 25 if big else 19, 13.5 if big else 11.5)
        ring = []
        for t in np.linspace(0, 2 * math.pi, 41):
            ring.append((cx + ax_ * math.cos(t) - (2.5 * math.cos(2 * t)), cy + by * math.sin(t) + (1.6 if big else 1) * math.sin(t) * math.cos(t), 0))
        T_, U, W = G.frames(np.array(ring))
        q = ellipse(1, 1, 14, 2.6)
        ring = np.array(ring)
        nn = np.stack([-(ring[:, 1] * 0), 0 * ring[:, 0], 0 * ring[:, 0] + 1], 1)
        tt = np.gradient(ring, axis=0)
        tt[0] = tt[-1] = ring[1] - ring[-2]
        tt /= np.linalg.norm(tt, axis=1, keepdims=True)
        side = np.cross(nn, tt)
        S = np.stack([ring + side * c[0] * 3.6 + nn * c[1] * 5.4 for c in np.concatenate([q, q[:1]])], 1)
        M = M4((0, 0, 0.0), (0, 0, a))
        sheet(o, S[:, ::-1], m, M=M, flip=True)
        o.loft([np.stack([np.full(18, x), *(ellipse(w_, 4.9, 18, 3) + (y, 0)).T], 1) for x, y, w_ in ((-41 if big else -47, -5.5 * s, 7.0), (-30, -2.6 * s, 6.8), (-18, -0.4 * s, 7.4), (-8, -0.6 * s, 7.4))], m, b=1.2, M=M, smooth=60)
    o.turn([(5.4, 0), (5.4, 1), (4.4, 2), (0, 2.4)], "steel", (0, 0, 2.0), seg=28), o.turn([(5.4, 0), (5.4, 1), (4.4, 2), (0, 2.4)], "steel", (0, 0, -2.0), (0, 180, 0), 28)
    o.box(6.6, 1.1, 0.5, "void", (0, 0, 4.4), (0, 0, 30), b=0)
    o.label("scissor_ink", (24, 1.8, 3), mat="blade", y=(-0.13, 1, 0), scale=0.9)
    path = [(-87, -21, 0), (-104, -30, 4), (-128, -52, 14), (-150, -56, 26), (-170, -38, 30), (-176, -14, 22)]
    s = along(path, TAIL)
    o.tube(path, 1.3, "cord-blue", 7, soft=s), o.tube([(-88 + 3.4 * math.cos(t), -19 + 7 * math.sin(t), 7 * math.cos(t) * 0.8) for t in np.linspace(0, 6.283, 21)], 1.3, "cord-blue", 7, smooth=False, cap=False)
    o.mesh(solid_of(rrect(15, 8, 3), 4), "steel", (-180, -10, 19), (20, 0, 60), b=1, soft=lambda v: np.ones(len(v)))
    return o


def driver():
    """A stubby power screwdriver: bit along +x, trigger up at +y."""
    o = Obj("driver")
    def ring(x, w, h, y=0.0, p=2.4, n=32):
        return np.stack([np.full(n, x), *(ellipse(h, w, n, p) + (y, 0)).T], 1)
    o.loft([ring(x, w, h, y) for x, w, h, y in ((-92, 13, 14, 0), (-89, 16, 17, 0), (-60, 17, 18.2, 0), (-36, 16.0, 17, 0), (-8, 16.6, 18, 0.4), (14, 18.6, 20.6, 0.8), (34, 19.4, 21.4, 1), (43, 17.6, 19.4, 1))], "yellow-case", b=1.4, smooth=60, angle=60)
    # rubber over the hand's part, with ribs
    o.loft([ring(x, w, h, y) for x, w, h, y in ((-84, 16.4, 17.4, 0), (-82, 17.4, 18.6, 0), (-60, 17.9, 19.1, 0), (-36, 16.9, 17.9, 0), (-14, 17.3, 18.6, 0.3), (-11, 16.6, 18, 0.3))], "rubber", b=0.5, smooth=60)
    for i in range(9):
        x = -76 + i * 6.4
        o.strap([(x, 6 * math.cos(t) * 0 + 18.9 * math.cos(t), 17.7 * math.sin(t)) for t in np.linspace(0.75, 5.53, 26)], 2.6, [(0, math.cos(t), math.sin(t)) for t in np.linspace(0.75, 5.53, 26)], "rubber", 1.0, smooth=False, both=False)
    o.turn([(18, 42), (18.6, 43), (18.6, 47), (17.4, 48.4)], "metal-black", rot=X90, seg=44, r=[0, 0.6, 0.8, 0])
    o.slab(gear(18.2, 0.8, 34, 0.55), 11, "plastic-black", (48, 0, 0), X90, b=0)
    M = M4(rot=X90)
    o.turn([(17.2, 58.8), (17.2, 61), (14, 66), (11, 72)], "metal-black", rot=X90, seg=40, r=[0, 1, 2, 0]), o.turn([(18.0, 48.2), (18.0, 48.6)], "metal-black", rot=X90)
    o.turn([(11, 71.6), (9.2, 74), (8.6, 74.4), (8.6, 88), (7.6, 89.4), (4.6, 89.4), (4.2, 86)], "steel", rot=X90, seg=36, r=[0, 0.6, 0.6, 1, 0.4, 0, 0])
    o.wrap("driver_scale", 18.75, 43.2, 46.9, 10, 170, "metal-black", M, 30, flip=True)
    hexa = [(3.6 * math.cos(math.radians(60 * i)), 3.6 * math.sin(math.radians(60 * i))) for i in range(6)]
    o.slab(hexa, 24, "steel", (84, 0, 0), X90, b=0.4), o.turn([(3.4, 107.6), (2.6, 109), (2.6, 116), (2.2, 118)], "steel", rot=X90, seg=20)
    star = [(r * math.cos(math.radians(30 * i)), r * math.sin(math.radians(30 * i))) for i in range(12) for r in ((2.2 if i % 2 == 0 else 1.6),)]
    o.slab(star, 5, "steel", (117.6, 0, 0), X90, b=0.25)
    # trigger, direction slide, lamp, vents, charge port
    o.box(24, 13, 8, "plastic-red", (6, 19.4, 0), (90, 0, 0), b=3, seg=3), o.box(13, 8, 5, "plastic-black", (28, 21.6, 0), (90, 0, 0), b=1.6)
    o.turn([(2.6, 0), (2.6, 1), (1.8, 1.8), (0, 2)], "led-white", (43, -14, 0), (0, 70, 0), 18)
    for i in range(5):
        for s in (-1, 1):
            o.box(1.5, 13, 1.4, "void", (20 + i * 3.6, -4, s * 19.2), b=0.3)
    o.label("driver_label", (15, 2, -24), (0, 0, -1), mat="print-gloss", grid=(2, 8), scale=0.6, lift=0.1), o.label("tool_tag", (17, 9.6, 24), (0, 0, 1), mat="paper", grid=(3, 6), scale=0.62, lift=0.15)
    # spare bits in a clip at the tail
    o.turn([(12.6, -96), (13, -95), (13, -91)], "plastic-black", rot=X90, seg=32), o.turn([(0, -96.4), (12, -96.4), (12.6, -96)], "plastic-black", rot=X90, seg=32)
    path = [(-95, 0, 0), (-108, -8, 2), (-128, -30, 10), (-134, -58, 22), (-118, -78, 26), (-98, -70, 18), (-92, -40, 6), (-94, -12, 0), (-95, 0, 0)]
    o.tube(path, 1.5, "cord", 7, soft=along(path, HOOP))
    o.box(30, 15, 2, "velcro", (-48, -18.6, 0), (90, 0, 0), b=0.4)
    return o


def ratchet():
    """Handle along -x, socket down -z."""
    o = Obj("ratchet")
    head = fillet([(-20, -8), (-10, -13), (4, -16.5), (17, -8), (17, 8), (4, 16.5), (-10, 13), (-20, 8)], [6, 8, 12, 12, 12, 12, 8, 6], 4, True)
    o.slab(head, 13.5, "chrome", (0, 0, -6.7), b=2.0, seg=3)
    o.turn([(12.6, 0), (12.6, 1.2), (11.6, 1.8), (0, 1.8)], "chrome", (2, 0, 6.6), seg=36, r=[0, 0.6, 0.3, 0]), o.slab(rrect(18, 5, 2.4, 5), 3.2, "steel-dark", (2, 0, 8.2), (0, 0, 28), b=1)
    for a in (40, 160, 280):
        o.turn([(0, 0.4), (1.2, 0.4), (1.5, 0)], "void", (2 + 9.6 * math.cos(math.radians(a)), 9.6 * math.sin(math.radians(a)), 8.3), seg=12)
    n = 24
    o.loft([np.stack([np.full(n, x), *ellipse(w, t, n, 2.3).T], 1)[::-1] for x, w, t in ((-17, 7.6, 5.2), (-26, 6.2, 4.8), (-70, 5.6, 4.6), (-84, 6.4, 5.0))], "chrome", b=0, smooth=60)
    prof = [(6.4, -84), (8.0, -86), (9.6, -92), (9.0, -104), (10.0, -124), (9.8, -146), (10.8, -158), (9.6, -164), (5, -166), (0, -166)]
    o.turn(prof[::-1], "grip-red", rot=X90, seg=36, r=2)
    for a in range(0, 360, 60):
        q = math.radians(a)
        o.strap([(x, r_ * math.cos(q), r_ * math.sin(q)) for x, r_ in ((-96, 9.4), (-104, 9.0), (-124, 9.9), (-146, 9.75), (-152, 10.2))], 4.0, (0, math.cos(q), math.sin(q)), "rubber", 0.7, both=False)
    o.turn([(5.2, -166.6), (5.2, -165.4)], "void", rot=X90), o.turn([(3.4, -166.8), (5.2, -166.8), (5.2, -165)], "steel", rot=X90)
    # socket: hexagon inside
    hexa = np.array([(6.6 * math.cos(math.radians(60 * i)), 6.6 * math.sin(math.radians(60 * i))) for i in range(6)])
    o.mesh(solid_of(G.circle(9.4, 32), 27, [hexa[::-1]]), "chrome", (2, 0, -34), b=0.6, angle=50)
    o.turn([(6.4, 0), (0, 0)], "void", (2, 0, -20), (180, 0, 0), 12), o.turn([(9.6, -9), (9.6, -14)], "chrome", (2, 0, 0)), o.turn([(9.4, -14.2), (9.4, -14.0)], "void", (2, 0, 0))
    o.label("ratchet_ink", (-50, 0, 6), mat="chrome", grid=(1, 4), scale=0.9)
    o.box(26, 10, 1.8, "velcro", (-52, 0, -5.4), b=0.3), o.label("tool_tag", (-126, 0, 12), mat="paper", grid=(1, 6), scale=0.75, lift=0.75)
    return o


def _tape(name, mat, side):
    """Axis along z, the loose end at the top right."""
    o = Obj(name)
    w, R0, R1 = 50, 38, 55 if name == "tape" else 49
    a = np.linspace(0, 2 * math.pi, 73)
    rng = np.random.default_rng(len(name))
    lay = G.noise3(np.stack([np.cos(a) * 3, np.sin(a) * 3, 0 * a + 5], 1), 3) * 0.25
    out = R1 + lay
    out[-1] = out[0]
    z = np.array([-w / 2, -w / 2 + 0.5, 0, w / 2 - 0.5, w / 2])
    P = np.stack([np.stack([(out - (0.5 if k in (0, 4) else 0)) * np.cos(a), (out - (0.5 if k in (0, 4) else 0)) * np.sin(a), 0 * a + q], 1) for k, q in enumerate(z)])
    uv = np.stack([np.tile(a * R1 * MM, 5), np.repeat(z * MM, 73)], 1)
    sheet(o, P, mat, uv=uv)
    # the sides: hundreds of edges, slightly uneven, some fluff
    for s in (-1, 1):
        rr = np.linspace(R0 + 2.4, R1 - 0.5, 9)
        Q = np.stack([np.stack([r * np.cos(a), r * np.sin(a), 0 * a + s * (w / 2 + 0.35 * math.sin(i * 2.4 + s) * (0 if i in (0, 8) else 1))], 1) for i, r in enumerate(rr)])
        uv = np.stack([np.tile(a * 0.004, 9), np.repeat(rr * MM, 73)], 1)
        sheet(o, Q, side, uv=uv, flip=s > 0)
    c = np.stack([np.stack([R0 * np.cos(a), R0 * np.sin(a), 0 * a + q], 1) for q in (-w / 2 - 0.3, w / 2 + 0.3)])
    sheet(o, c, "cardboard", flip=True)
    M = M4()
    for k in (0, 1):
        q = np.radians(np.linspace(8 + 180 * k, 172 + 180 * k, 25))
        S = np.stack([np.stack([(R0 - 0.08) * np.cos(q), (R0 - 0.08) * np.sin(q), 0 * q + h], 1) for h in (-20, 20)])
        print_sheet(o, S, "tape_core", "cardboard", back=True)
    for s in (-1, 1):
        o.turn([(R0, 0), (R0 + 2.5, 0)] if s < 0 else [(R0 + 2.5, 0), (R0, 0)], "cardboard", (0, 0, s * (w / 2 + 0.35)), seg=72)
    # the end: lifted, torn straight across the threads
    n, m = 17, 13
    t, y = np.linspace(0, 1, n), np.linspace(-w / 2, w / 2, m)
    tear = 1.6 * G.noise3(np.stack([y * 1.1, 0 * y, 0 * y], 1), 9) + 0.8 * G.noise3(np.stack([y * 3.1, 0 * y, 0 * y], 1), 4)
    E = np.empty((m, n, 3))
    for j in range(m):
        L = 34 + tear[j]
        ang = math.radians(62) + t * L / R1 * -1
        lift = 0.4 + 11 * t ** 2.4
        E[j] = np.stack([(R1 + lift) * np.cos(ang), (R1 + lift) * np.sin(ang), 0 * t + y[j]], 1)
    soft = lambda v: np.clip((np.linalg.norm(v[:, :2], axis=1) - (R1 + 0.6) * MM) / (11 * MM), 0, 1) * 0.6
    sheet(o, E, mat, flip=True, soft=soft), sheet(o, E, side, soft=soft, lift=-0.25)
    return o


def multimeter():
    """Face towards +z, top at +y; its two leads trail from the bottom."""
    o = Obj("multimeter")
    P = fillet([(-41, -92), (41, -92), (44, -84), (41, -10), (47, 34), (47, 86), (41, 92), (-41, 92), (-47, 86), (-47, 34), (-41, -10), (-44, -84)], [8, 8, 8, 40, 30, 8, 8, 8, 8, 30, 40, 8], 5, True)
    o.slab(P, 36, "yellow-case", (0, 0, -20), b=5, seg=3)
    o.slab(P * 0.985 * (0.93, 0.955), 4, "case-dark", (0, 0, 13.6), b=1.6, seg=2)
    top = 17.6
    o.slab(rrect(72, 40, 4, 4, 0, 62), 1.6, "plastic-black", (0, 0, top - 0.4), b=0.7), o.slab(rrect(64, 31, 2, 3, 0, 62.5), 0.4, "lcd-back", (0, 0, top + 1.2), b=0)
    # figures: the shader draws them; metres on the plate, from its lower left
    o.put(np.array([(-30, 51, top + 1.72), (30, 51, top + 1.72), (30, 70, top + 1.72), (-30, 70, top + 1.72)]) * MM, [(0, 0, 1)] * 4, np.array([(0, 0), (60, 0), (60, 19), (0, 19)]) * MM, "lcd", [(0, 1, 2), (0, 2, 3)])
    o.label("dmm_icons", (0, 74, top + 1.6), mat="lcd-back", on=False, lift=0.12)
    o.label("dmm_brand", (0, 85.0, top), mat="case-dark", scale=0.84, on=False, lift=0.08), o.label("dmm_keys", (0, 38, top), mat="case-dark", on=False, lift=0.08)
    for k in range(4):
        x = -26 + k * 17.3
        o.slab(rrect(13, 7.4, 2.6, 4), 3, "rubber-yellow" if k == 3 else "plastic-grey", (x, 31, top - 0.6), b=1.0)
    o.label("dmm_dial", (0, -13, top), mat="case-dark", on=False, lift=0.08, scale=1.0)
    o.turn([(21, 0), (21, 1.8), (20, 2.6), (0, 2.6)], "plastic-black", (0, -13, top - 0.2), seg=48, r=[0, 0.8, 0.6, 0]), o.slab(gear(17, 0.8, 34), 6, "plastic-black", (0, -13, top + 2), b=0)
    o.slab(fillet([(-6, -17), (6, -17), (5, 14), (0, 19), (-5, 14)], [4, 4, 3, 1.5, 3], 4, True), 12, "plastic-black", (0, -13, top + 2), (0, 0, 78), b=2.4, seg=3), o.box(1.3, 9, 0.5, "paint-white", (-9.4, -11.0, top + 14), (0, 0, 78), b=0)
    o.label("dmm_jacks", (0, -58, top), mat="case-dark", on=False, lift=0.08)
    for k in range(4):
        x = -26 + k * 17.3
        o.turn([(6, 0), (6, 1.8), (4.8, 2.4), (4.4, 1.4), (4.2, -3)], "plastic-red" if k in (0, 3) else "plastic-black", (x, -73, top - 0.4), seg=22, r=[0, 0.6, 0.5, 0.3, 0]), o.turn([(2.1, 0), (0, 0)], "brass", (x, -73, top - 2.4), seg=16), o.turn([(4.4, 0), (2, 0)], "void", (x, -73, top - 2.6), seg=16)
    # holster ribs, stand, back label, velcro
    for s in (-1, 1):
        for i in range(7):
            o.box(2.6, 3.4, 24, "yellow-case", (s * 42.4, -28 - i * 7, -2), b=1.1, seg=1)
    o.box(50, 74, 3, "case-dark", (0, 24, -20.6), b=1), o.label("dmm_back", (0, 28, -22.1), (0, 0, -1), mat="paper", scale=0.74), o.box(46, 30, 2.4, "velcro", (0, -50, -20.8), b=0.4)
    for x, y in ((-34, -82), (34, -82), (-36, 80), (36, 80)):
        o.screw(3, (x, y, -20), (0, 180, 0), "steel")
    # leads: black in COM, red in VΩ
    A = [(8.6, -73, 24), (8.6, -80, 40), (4, -112, 50), (-14, -160, 40), (-48, -196, 22), (-84, -196, 10), (-110, -170, 8), (-116, -140, 10)]
    B = [(25.9, -73, 24), (26, -80, 41), (34, -116, 52), (54, -160, 48), (84, -186, 34), (112, -168, 24), (124, -132, 20), (126, -104, 20)]
    for path, m, hand in ((A, "cable-black", "plastic-black"), (B, "cable-red", "plastic-red")):
        s = along(path, TAIL)
        o.tube(path, 1.75, m, 9, soft=s, turn=9)
        p = Vector(path[0])
        o.turn([(4.1, -9), (4.1, 4), (5.4, 5), (5.4, 17), (3, 22), (1.8, 22)], hand, (p.x, p.y, 15), seg=16, r=[0, 0.5, 0.8, 1.6, 1, 0])
        d = Vector(path[-1]) - Vector(path[-2])
        M = facing(path[-1], d, (0, 0, 1))
        one = lambda v: np.ones(len(v))
        o.turn([(1.8, -8), (3.2, -4), (4.4, 2), (4.6, 34), (4.2, 60), (8.0, 63), (8.0, 65), (4.0, 67), (3.0, 82), (1.1, 83)], hand, M=M, seg=14, r=[0, 1, 3, 3, 1, 0.8, 0.8, 1, 0.6, 0], soft=one)
        o.turn([(1.0, 82), (1.0, 98), (0.3, 101), (0, 101.2)], "steel", M=M, seg=12, soft=one)
    return o


def co2meter():
    """Face towards +z, top at +y, clip behind."""
    o = Obj("co2meter")
    P = fillet([(-33, -60), (33, -60), (35, 40), (27, 62), (-27, 62), (-35, 40)], [9, 9, 14, 10, 10, 14], 6, True)
    o.slab(P, 27, "case-blue", (0, 0, -14), b=4, seg=4)
    o.slab(P * (0.86, 0.9), 2.4, "case-dark", (0, 0, 12), b=1.2)
    t = 14.4
    o.slab(rrect(48, 30, 3, 4, 0, 24), 1.4, "plastic-black", (0, 0, t - 0.4), b=0.6), o.slab(rrect(42, 24, 1.6, 3, 0, 24), 0.4, "lcd-back", (0, 0, t + 0.9), b=0)
    o.put(np.array([(-18, 13.5, t + 1.42), (18, 13.5, t + 1.42), (18, 34.5, t + 1.42), (-18, 34.5, t + 1.42)]) * MM, [(0, 0, 1)] * 4, np.array([(0, 0), (36, 0), (36, 21), (0, 21)]) * MM, "lcd", [(0, 1, 2), (0, 2, 3)])
    o.label("co2_face", (0, -6, t), mat="case-dark", scale=0.86, on=False, lift=0.08)
    for x, m in ((-16, "plastic-grey"), (0, "plastic-grey"), (16, "plastic-red")):
        o.slab(rrect(12, 9, 3.6, 5), 3, m, (x, -29, t - 0.6), b=1.1, seg=3)
    for i in range(6):
        for j in range(3):
            o.turn([(0, 0.1), (1.25, 0.1)][::-1], "void", (-12.5 + i * 5, -41 - j * 4.4, t), seg=12)
    # inlet on the top, status lamp, strap of webbing with a clip
    o.turn([(9, 0), (9, 7), (8, 8), (6, 8), (5.4, 6)], "metal-black", (-12, 60, 0), (-90, 0, 0), 32, r=[0, 0.8, 0.5, 0.4, 0]), o.turn([(5.6, 0), (0, 0)], "mesh", (-12, 66.4, 0), (-90, 0, 0), 20)
    o.turn([(3.4, 0), (3.4, 1.6), (2.4, 2.8), (0, 3.2)], "led-green", (15, 61.4, 0), (-90, 0, 0), 20)
    o.label("co2_label", (0, 16, -14), (0, 0, -1), mat="paper", scale=0.94), o.box(40, 26, 2.2, "velcro", (0, -36, -14.8), b=0.4)
    path = [(24, 58, 0), (30, 74, 2), (48, 104, 10), (44, 132, 18), (20, 136, 18), (6, 112, 10), (14, 80, 2), (23, 59, 0)]
    o.strap(path, 9, [(0.9, -0.3, 0.2), (0.9, -0.3, 0.2), (0.9, 0.2, 0.2), (0.6, 0.8, 0.2), (-0.4, 0.9, 0.2), (-0.95, 0.1, 0.1), (-0.95, -0.2, 0.1), (-0.9, -0.3, 0.1)], "webbing", 1.2, soft=along(path, HOOP))
    o.box(12, 5, 6, "metal-black", (24, 60.5, 0), b=1)
    return o


PROPS = {"camera": camera, "torch": torch, "tablet": tablet, "cuebook": cuebook, "pen": pen, "marker": marker, "scissors": scissors, "driver": driver, "ratchet": ratchet,
         "tape": lambda: _tape("tape", "tape-grey", "tape-side-grey"), "tape2": lambda: _tape("tape2", "tape-orange", "tape-side-orange"), "multimeter": multimeter, "co2meter": co2meter}
