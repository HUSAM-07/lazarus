"""What Columbus and Kibo are made of beyond the kit: flush white racks with smooth fronts, drawers, round steel doors, connector rows,
glove ports with covers, cloth walls, wide deck panels, pipe rails. The kit's parts are finer than two whole laboratories can afford:
the fasteners, tracks and plugs here cost a quarter as much. Metres; z out of the wall, x right, y up. See docs/station/kit.md."""
import math
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from kit import gear, living as lv, soft
from kit.geo import Geo, bar, basis, box, circle, euler, lathe, noise3, place, prism, rect, strap, tube
from kit.parts import *
from kit.scene import Group, part, rng, unique
from kit.structure import E, FACE, W

RW, RH, IW = 1.054, 1.62, 0.97      # rack: width, height, between its posts


# ---------------------------------------------------------------- small hardware, light versions
@part
def pin(r=0.0055, mat="steel"):
    """Quarter-turn fastener seen from further off."""
    g = lathe([(r, 0), (r * 0.94, 0.0014), (0, 0.0016)], mat, 8)
    return g.add(prism(rect(r * 1.1, r * 0.24), 0.0004, "void", c=0, side=False), place(0, 0, 0.0017))


@part
def stud(r=0.0066, mat="steel"):
    """A snap fastener."""
    return lathe([(r, 0), (r * 0.8, 0.0024), (r * 0.4, 0.0026), (0, 0.0016)], mat, 8)


@part
def dot(r=0.0024, mat="led-green"):
    """A small indicator lamp in its bezel."""
    g = lathe([(r * 1.5, 0), (r * 1.4, 0.0012), (r, 0.0012)], "steel", 8)
    return g.add(lathe([(r, 0.0008), (r * 0.7, 0.0022), (0, 0.0026)], mat, 8))


@part(res=0.35)
def slim_track(L, mat="alu"):
    """Seat track along y: the slot and its holes are one dark figure on the rail."""
    g = prism(rect(0.030, L), 0.0045, mat, c=0)
    p, sl, R = 0.0254, 0.0050, 0.0066
    n = int((L - 0.01) / p)
    side = []
    for k in range(n):
        y = (k - (n - 1) / 2) * p
        for a in (-0.6, 0.6):
            side.append((R * math.cos(a), y + R * math.sin(a)))
    P = [(sl, -n * p / 2)] + side + [(sl, n * p / 2)] + [(-sl, n * p / 2)] + [(-x, y) for x, y in side[::-1]] + [(-sl, -n * p / 2)]
    return g.add(prism(np.array(P), 0.0003, "void", c=0, side=False), place(0, 0, 0.0045))


@part(res=0.7)
def plug(r=0.012, L=0.03, mat="alu-bead"):
    """A mated round connector."""
    g = prism(rect(r * 2.6, r * 2.6, r * 0.35, 2), 0.0025, mat, c=0)
    return g.add(lathe([(r * 0.86, 0.0025), (r * 0.86, 0.006), (r, 0.0066), (r, 0.0155), (r * 0.8, 0.0165), (r * 0.78, L * 0.8), (r * 0.5, L), (0, L)], mat, 12))


@part(res=0.7)
def jack(r=0.012, mat="alu-bead"):
    """An empty round receptacle."""
    g = prism(rect(r * 2.6, r * 2.6, r * 0.35, 2), 0.0025, mat, c=0)
    g.add(lathe([(r * 0.95, 0.0025), (r * 0.95, 0.010), (r * 0.8, 0.010), (r * 0.78, 0.004)], mat, 14))
    return g.add(prism(circle(r * 0.79, 10), 0.0002, "plastic-black", c=0, side=False), place(0, 0, 0.0042))


@part(res=0.7)
def lid(r=0.012, mat="alu"):
    """A capped port."""
    return lathe([(r * 1.2, 0), (r * 1.2, 0.0025), (r, 0.003), (r, 0.012), (r * 0.88, 0.0135), (0, 0.013)], mat, 14)


def strip(g, text, x, y, z, h=0.0062, **k):
    """The blue name strips over every section of a European rack."""
    g.label(text, x, y, z + 0.0004, style="tag", h=h, **k)


def dress(g, R, w, h, z, n=3):
    """What use leaves on a panel: Velcro, a sticker, a strip of tape."""
    for _ in range(n):
        q = R.random()
        if q < 0.55:
            stick(g, R, (-0.42 * w, 0.42 * w), (-0.36 * h, 0.36 * h), z, 0.05 if q < 0.35 else 0.03, 0.025, R.choice(("velcro", "velcro", "velcro-blue")), turns=(0, 0, 90, 3))
        elif q < 0.85:
            part_label(g, R.uniform(-0.36, 0.36) * w, R.uniform(-0.3, 0.3) * h, z + 0.0004, (f"P/N {R.randint(100, 999)}-{R.randint(10000, 99999)}", f"S/N {R.randint(100, 999)}"), 0.0022, rz=R.uniform(-1.5, 1.5))
        else:
            g.add(tape(0.06, 0.018, R.choice(("tape-grey", "kapton", "tape-white"))), R.uniform(-0.4, 0.4) * w, R.uniform(-0.4, 0.4) * h, z, rz=R.uniform(-8, 8))


def slab(w, h, mat="white-clean", t=0.005, r=0.007, step=0.42, holes=(), pins=True):
    """A smooth panel with few fasteners."""
    g = Group("slab")
    w, h = round(w, 4), round(h, 4)
    g.add(plate(w, h, t, r, mat, 0.0014, holes))
    if pins:
        nx, ny = max(1, round(w / step)), max(1, round(h / step))
        at = {(i / nx, j) for i in range(nx + 1) for j in (0, 1)} | {(i, j / ny) for j in range(ny + 1) for i in (0, 1)}
        for k, (a, b) in enumerate(sorted(at)):
            g.add(pin(), (a - 0.5) * (w - 0.03), (b - 0.5) * (h - 0.03), t, rz=(k * 47) % 90)
    return g


# ---------------------------------------------------------------- racks
def shell(code, back=-0.32, mat="steel-dark"):
    """Two posts of seat track, a sill at each end, a dark box behind."""
    g = Group("rack")
    for s in (-1, 1):
        g.add(post(RH, 0.04, 0.05), s * (RW / 2 - 0.021), 0, -0.05)
        g.add(slim_track(RH - 0.02), s * (RW / 2 - 0.021), 0, 0)
        g.add(plate(0.3, RH, 0.002, 0, mat, 0), s * (RW / 2 - 0.041), 0, back + 0.15, ry=-90 * s, res=0.12)
        g.add(box(IW, 0.026, 0.045, "alu", 0.0015), 0, s * (RH / 2 - 0.013), -0.046)
    g.add(plate(RW, RH, 0.002, 0, mat, 0), 0, 0, back, res=0.12)
    place_label(g, code, RW / 2 - 0.12, RH / 2 - 0.013, 0.0004, 0.0125)
    return g


@part(res=0.12)
def tray(w, h, d, mat="alu"):
    """The body of a drawer behind its front: floor, sides, back."""
    g = prism(rect(w, h), 0.001, mat, c=0, side=False).moved(place(0, 0, -d))
    for s in (-1, 1):
        g.add(prism(rect(d, h), 0.001, mat, c=0, side=False, back=True), place(s * w / 2, 0, -d / 2, ry=90))
    return g.add(prism(rect(w, d), 0.001, mat, c=0, side=False, back=True), place(0, -h / 2, -d / 2, rx=-90))


@part(res=0.3)
def _foam(w, d, n, mat="foam"):
    """A bed of foam with n pockets, from above (z)."""
    k = max(1, round(w / d * 0.8 * n ** 0.5)) if n > 2 else n
    r = max(1, math.ceil(n / k))
    cw, cd = w / k, d / r
    H = [rect(cw * 0.72, cd * 0.7, 0.01, 2, (i + 0.5) * cw - w / 2, (j + 0.5) * cd - d / 2) for i in range(k) for j in range(r)]
    g = prism(rect(w, d), 0.03, mat, c=0, side=False, holes=H, hole_depth=0.03)
    return g.add(prism(rect(w, d), 0.001, "nomex-black", c=0, side=False))


def pull_out(id, w, h, title, seed=0, mat="white-clean", depth=0.3, grip="wire", ink="#15171a", what=4):
    """A drawer that works. grip: 'wire' (two bent handles), 'bar' (a rail across), 'cup' (paddles)."""
    R = rng(seed + 900)
    g = Group("drawer")
    d = Group()
    w, h = round(w, 4), round(h, 4)
    d.add(plate(w, h, 0.006, 0.006, mat, 0.0014))
    d.add(tray(round(w - 0.03, 4), round(h - 0.02, 4), depth))
    d.add(_foam(round(w - 0.034, 4), round(depth - 0.01, 4), what), 0, -h / 2 + 0.014 + (h - 0.05) * 0.45, -depth / 2, rx=-90)
    z = 0.006
    gx = w / 2 - 0.045
    if grip == "wire":
        for s in (-1, 1):
            d.add(pull(min(0.09, round(h * 0.6, 3)), 0.034, 0.0045, "steel"), s * gx, 0, z, rz=90)
        at, along, rr = (gx, 0, z + 0.034), (0, 1, 0), 0.0045
    elif grip == "bar":
        d.add(pull(round(w * 0.5, 3), 0.036, 0.0055, "alu"), 0, -h * 0.22, z)
        at, along, rr = (0.0, -h * 0.22, z + 0.036), (1, 0, 0), 0.0055
    else:
        for s in (-1, 1):
            d.add(paddle(), s * (w / 2 - 0.06), 0, z)
        at, along, rr = (w / 2 - 0.06, 0, z), (1, 0, 0), 0.012
    d.label(title, 0 if grip != "bar" else -w * 0.12, h * 0.24, z + 0.0004, h=min(0.0085, h * 0.075), color=ink, w=w * 0.6)
    if h > 0.1:
        part_label(d, w * 0.16, -h * 0.2 if grip != "bar" else h * 0.24, z + 0.0004, (f"P/N {R.randint(100, 999)}-{R.randint(10000, 99999)}", f"S/N {R.randint(100, 999)}"), 0.0022)
        stick(d, R, (-w * 0.3, -w * 0.05), (-h * 0.32, -h * 0.1), z)
    for sx in (-1, 1):
        for sy in (-1, 1):
            d.add(pin(), sx * (w / 2 - 0.013), sy * (h / 2 - 0.013), z)
    if id:
        g.control(id, "drawer", d, axis=(0, 0, 1), range=(0, depth - 0.04), detents=[0, round(depth - 0.06, 3)], motion="slide", shape="wrap" if grip != "cup" else "pinch", at=at, out=(0, 0, 1), along=along, radius=rr, label=title.replace("\n", " ").capitalize())
    else:
        g.add(d)
    return g


def sockets(w, h, title, cols, rows, seed=0, mat="white-clean", names="J"):
    """A panel of round connectors, some in use. g.free: where a cable can end."""
    R = rng(seed + 300)
    g = slab(w, h, mat, step=0.5)
    strip(g, title, -w / 2 + 0.02 + len(title) * 0.0027, h / 2 - 0.018, 0.005)
    g.free = []
    for r in range(rows):
        for c in range(cols):
            x = -w / 2 + 0.05 + c * (w - 0.1) / max(1, cols - 1)
            y = (h / 2 - 0.055) - r * (h - 0.09) / max(1, rows - (0 if rows == 1 else 1))
            q = R.random()
            f = plug if q < 0.34 else jack if q < 0.7 else lid
            g.add(f(0.0115), x, y, 0.005, rz=0)
            g.label(f"{names}{r * cols + c + 1:02d}", x, y - 0.024, 0.0054, h=0.0036)
            if f is plug:
                g.free.append((x, y, 0.034))
    return g


@part
def pod(r=0.105, mat="steel", glass=False):
    """A round door: stepped rim, dished middle, a bar across it to turn."""
    P = [(r, 0), (r, 0.012), (r * 0.97, 0.016), (r * 0.9, 0.017), (r * 0.87, 0.012), (r * 0.78, 0.012), (r * 0.74, 0.02), (r * 0.7, 0.022)]
    g = lathe(P + ([(r * 0.66, 0.018)] if glass else [(r * 0.35, 0.025), (0, 0.026)]), mat, 56)
    if glass:
        g.add(prism(circle(r * 0.67, 28), 0.0004, "coated-glass", c=0, side=False), place(0, 0, 0.018))
        return g
    g.add(prism(rect(r * 1.1, 0.022, 0.009, 4), 0.012, mat, c=0.0025, back=True), place(0, 0, 0.040))
    for s in (-1, 1):
        g.add(lathe([(0.007, 0), (0.007, 0.018)], mat, 10), place(s * r * 0.42, 0, 0.024))
    return g


@part
def pod_ring(r=0.105, mat="alu-bead"):
    g = lathe([(r * 1.17, 0), (r * 1.17, 0.005), (r * 1.13, 0.008), (r * 1.03, 0.008), (r * 1.01, 0.001)], mat, 56)
    for k in range(8):
        a = (k + 0.5) / 8 * 2 * math.pi
        g.add(pin(0.0042).geo, place(math.cos(a) * r * 1.09, math.sin(a) * r * 1.09, 0.008))
    return g


def round_door(g, id, x, y, z, r, label, turn=35):
    """Adds a round steel door whose bar turns to unlock it."""
    g.add(pod_ring(r), x, y, z)
    g.control(id, "lever", pod(r), x, y, z + 0.002, axis=(0, 0, -1), range=(0, turn), detents=[0, turn], value=0, shape="wrap", at=(r * 0.3, 0, 0.046), out=(0, 0, 1), along=(1, 0, 0), radius=0.009, label=label)


def display(page, w=0.16, h=0.1, title="", frame=0.012):
    """A screen in a black bezel."""
    g = Group("display")
    g.add(plate(w + 2 * frame, h + 2 * frame, 0.008, 0.006, "black", 0.0018, holes=(("r", 0, 0, w, h, 0.003),)))
    g.add(plate(w, h, 0.0003, 0, "glass-dark", 0), 0, 0, 0.0016)
    g.screen(page, w - 0.002, h - 0.002, 0, 0, 0.0028)
    if title:
        g.label(title, 0, h / 2 + frame + 0.009, 0.0004, h=0.0042)
    return g


@part(res=1.1)
def _glove_box(w, h, d, ww, wh, wy, mat="white-clean"):
    """The front of a glovebox: a block standing d out, its window cut deep."""
    return prism(rect(w, h, 0.03, 5), d + 0.14, mat, c=0.008, z=-0.14, holes=[rect(ww, wh, 0.03, 5, 0, wy)], hole_depth=0.03)


@part
def cuff(r=0.082):
    g = lathe([(r * 1.3, 0), (r * 1.3, 0.010), (r * 1.24, 0.014), (r * 1.06, 0.014), (r * 1.03, 0.022), (r * 0.97, 0.022), (r * 0.95, 0.0)], "alu-bead", 56)
    return g.add(lathe([(r * 1.02, 0.021), (r * 1.0, 0.026), (r * 0.95, 0.024)], "seal", 32))


@part
def port_lid(r=0.082):
    """Cover of a glove port, its hinge at the origin and the disc to the right of it."""
    g = lathe([(r * 1.1, 0), (r * 1.1, 0.006), (r * 1.04, 0.010), (r * 0.8, 0.011), (r * 0.74, 0.007), (0, 0.007)], "white-clean", 56).moved(place(r * 1.3, 0, 0))
    g.add(prism(rect(0.04, 0.03, 0.006, 2), 0.006, "alu-bead", c=0.001, back=True), place(0.014, 0, 0))
    return g


def glove_port(g, id, x, y, z, r=0.082, label="Glove port"):
    """A cuff with the glove hanging in it, and a cover that swings aside."""
    from kit.racks import _glove
    g.add(cuff(r), x, y, z)
    g.add(_glove(), x, y, z + 0.004)
    d = Group()
    d.add(port_lid(r))
    d.add(pull(0.05, 0.022, 0.004, "blue-anod"), r * 1.3 + r * 0.45, 0, 0.008, rz=90)
    d.label("GLOVE", r * 1.15, 0, 0.0076, h=0.008)
    g.control(id, "door", d, x - r * 1.3, y, z + 0.024, axis=(0, -1, 0), range=(0, 150), detents=[0, 150], value=0, shape="wrap", at=(r * 1.75, 0, 0.03), out=(0, 0, 1), along=(0, 1, 0), radius=0.004, label=label)


# ---------------------------------------------------------------- cloth walls
def wrinkle(P, seed, deep=0.006):
    """Creases of a sheet that hangs loose from its fasteners: a few long folds, small ones across them."""
    q = P.reshape(-1, 3)
    a = noise3(q * [2.2, 3.1, 2.6] + seed * 3.7, seed)
    b = noise3(q * [5.5, 8.0, 6.0] + a[:, None] * 1.6 + seed, seed + 3)
    c = noise3(q * 19 + seed, seed + 7)
    fold = (1 - np.abs(b)) ** 6
    return (deep * (0.55 * a + 0.7 * b + 0.18 * c) + deep * 1.25 * fold).reshape(P.shape[:2])


def _cloth(g, P, N, UV, mat, seed, deep, edge=None):
    """Adds a sheet through the points P (n x m x 3), pushed out along N by its creases."""
    k = np.maximum(wrinkle(P, seed, deep), -0.003)      # never through the panel behind it
    if edge is not None:
        k = k * edge
    V = P + N * k[..., None]
    du, dv = np.gradient(V, axis=0), np.gradient(V, axis=1)
    M = np.cross(du, dv)
    M /= np.maximum(np.linalg.norm(M, axis=2, keepdims=True), 1e-9)
    if (M * N).sum() < 0:
        M = -M
    g.grid(V, M, UV, mat)
    return V


def _hem(n, m, k=2.0):
    """0 at the four edges of a sheet, 1 inside."""
    u, v = np.linspace(0, 1, n)[:, None], np.linspace(0, 1, m)[None]
    return np.clip(np.minimum(np.minimum(u, 1 - u) * n / k, np.minimum(v, 1 - v) * m / k), 0, 1)


@part(res=0.9)
def cloth_front(w, h, seed=0, mat="nomex", deep=0.008, lines=0.0, step=0.044):
    """A rack's place closed with a sheet of cloth, a printed grid on it if lines (its pitch) is given."""
    g = Geo()
    n, m = int(w / step) + 1, int(h / step) + 1
    X, Y = np.meshgrid(np.linspace(-w / 2, w / 2, n), np.linspace(-h / 2, h / 2, m), indexing="ij")
    P, N = np.stack([X, Y, np.full_like(X, 0.004)], 2), np.zeros((n, m, 3)) + [0, 0, 1.0]
    V = _cloth(g, P, N, np.stack([X, Y], 2), mat, seed, deep, _hem(n, m))
    if lines:
        at = lambda A, i0, j0: A[int(i0)] if j0 is None else A[:, int(j0)]
        for i in range(1, int(w / lines)):
            g.add(strap([tuple(p + [0, 0, 0.0008]) for p in V[round(i * lines / w * (n - 1)), ::2]], 0.0014, (0, 0, 1), "print-light", 0.0002, turn=30))
        for j in range(1, int(h / lines)):
            g.add(strap([tuple(p + [0, 0, 0.0008]) for p in V[::2, round(j * lines / h * (m - 1))]], 0.0014, (0, 0, 1), "print-light", 0.0002, turn=30))
    return g


def dummy(code, seed=0, mat="nomex", lines=0.0, swap=False):
    """An empty rack place behind white cloth: bound edges, straps, snaps along both posts."""
    R = rng(seed + 77)
    g = Group("dummy")
    for s in (-1, 1):
        g.add(slim_track(RH - 0.02), s * (RW / 2 - 0.021), 0, 0)
        g.add(box(0.04, RH, 0.05, "alu", 0.0015), s * (RW / 2 - 0.021), 0, -0.05)
        g.add(strap([(-IW / 2, s * (RH / 2 - 0.02), 0.005), (IW / 2, s * (RH / 2 - 0.02), 0.005)], 0.022, (0, 0, 1), "webbing", 0.0016))
        for k in range(7):
            g.add(stud(), s * (IW / 2 - 0.014), (k - 3) * 0.25, 0.006)
    g.add(cloth_front(IW, RH - 0.02, seed % 3, "nomex", 0.010, lines), rz=180 if swap else 0, mats={"nomex": mat} if mat != "nomex" else None)
    place_label(g, code, RW / 2 - 0.13, RH / 2 - 0.05, 0.012, 0.0125)
    return g


# ---------------------------------------------------------------- deck, corners
@part(res=0.7)
def _deck_plate(w, h):
    """A deck panel with its flush latches."""
    H = [rect(0.012, 0.034, 0.003, 2, sx * (w / 2 - 0.05), sy * h * 0.28) for sx in (-1, 1) for sy in (-1, 1)]
    g = prism(rect(w, h, 0.006, 3), 0.008, "white-clean", c=0.0016, holes=H, hole_depth=0.006)
    for q in H:
        c = q.mean(0)
        g.add(prism(rect(0.010, 0.030, 0.002, 1, *c), 0.0002, "steel-dark", c=0, side=False), place(0, 0, 0.003))
    return g


def deck(L, seed=0, rows=2, code="", h=RH):
    """Wide smooth panels between two seat tracks, their stowage labels, scuffs of Velcro. x along the module."""
    R = rng(seed + 41)
    g = Group("deck")
    g.add(plate(L, h + 0.1, 0.002, 0, "steel-dark", 0), 0, 0, -0.012, res=0.2)
    for s in (-1, 1):
        g.add(slim_track(round(h, 3)), s * (L / 2 - 0.016), 0, 0.0)
    w = round(L - 0.066, 4)
    for k in range(rows):
        q = Group()
        ph = round(h / rows - 0.008, 4)
        q.add(_deck_plate(w, ph))
        for i in range(R.randint(1, 3)):
            q.label(R.choice(("COL DECK STOWAGE\nCHECK LIST INSIDE", "DO NOT STOW\nBEHIND PANEL", "SPARES · FILTERS\nBOX 4 TO 7", "KEEP CLEAR\nFIRE PORT ACCESS")), R.uniform(-0.38, 0.38) * w, R.uniform(-0.3, 0.3) * ph, 0.0084, style="plate", h=0.0052, rz=R.choice((0, 0, 180)) + R.uniform(-2, 2))
        dress(q, R, w, ph, 0.008, 2)
        if (k + seed) % 3 == 0:
            fire_hole(q, w * 0.33, -ph * 0.3, 0.008)
        g.add(q, 0, (k + 0.5 - rows / 2) * h / rows, -0.004)
    if code:
        place_label(g, code, 0.0, h / 2 - 0.03, 0.0046, 0.0125)
    return g


@part(res=0.6)
def strands(L, n=5, seed=0, wide=0.05, r=0.0045):
    """Cables lying side by side along x, slack between their ties, as one piece."""
    R = rng(seed + 11)
    mats = ("cable-black", "cable-white", "cable-grey", "cable-white", "cable-blue", "cable-black")
    g = Geo()
    m = max(3, int(L / 0.24))
    for i in range(n):
        y = (i / max(1, n - 1) - 0.5) * wide
        rr = r * R.uniform(0.6, 1.25)
        pts = [(-L / 2 + L * k / m, y + (0 if k in (0, m) else R.uniform(-1, 1) * 0.007), rr + R.uniform(0, 0.007) * (k % 2)) for k in range(m + 1)]
        g.add(tube(pts, rr, mats[(i + seed) % 6], 6, turn=20, cap=False))
    for k in range(1, m):
        if k % 2:
            g.add(strap([(-L / 2 + L * k / m, -wide / 2 - 0.012, 0.001), (-L / 2 + L * k / m, -wide / 2 - 0.004, r * 2 + 0.006), (-L / 2 + L * k / m, wide / 2 + 0.004, r * 2 + 0.006), (-L / 2 + L * k / m, wide / 2 + 0.012, 0.001)], 0.014, [(0, -1, 0.4), (0, -0.5, 1), (0, 0.5, 1), (0, 1, 0.4)], "velcro-black", 0.0012))
    return g


@part
def pipe(L, r=0.0125, mat="alu"):
    return bar(circle(r, 14), L, mat, c=0.002)


@part
def pipe_post(h=0.07, mat="alu-bead"):
    """Post of a pipe rail on its shoe."""
    g = prism(rect(0.05, 0.036, 0.008, 3), 0.008, mat, c=0.0012)
    g.add(lathe([(0.0085, 0.008), (0.0085, h - 0.012)], "steel", 12))
    return g.add(prism(rect(0.036, 0.034, 0.008, 3), 0.032, mat, c=0.003, back=True), place(0, 0, h - 0.016))


def pipe_rail(L, posts=3, h=0.07, mat="alu"):
    """The silver rail along the deck's edges."""
    g = Group("piperail")
    g.add(pipe(round(L, 3), 0.0125, mat), 0, 0, h)
    for k in range(posts):
        g.add(pipe_post(h), (k / max(1, posts - 1) - 0.5) * (L - 0.08), 0, 0)
    g.handhold((-L / 2 + 0.03, 0, h), (L / 2 - 0.03, 0, h), 0.0125)
    return g


def corner_open(L, seed=0, mat="grey-dark"):
    """Deck corner left open: cables in their channel, clips, a cover over one end."""
    R = rng(seed + 61)
    g = Group("corner")
    g.add(plate(L, FACE, 0.003, 0, mat, 0), 0, 0, -0.06, res=0.4)
    for s in (-1, 1):
        g.add(slim_track(round(L, 3)), 0, s * (FACE / 2 - 0.018), -0.001, rz=90)
        g.add(box(L, 0.036, 0.06, "alu", 0.0015), 0, s * (FACE / 2 - 0.018), -0.061)
    g.add(strands(round(L, 3), 6, seed % 2, 0.085, 0.006), 0, 0.055, -0.057, rz=180 if seed % 3 == 0 else 0)
    g.add(strands(round(L, 3), 5, (seed + 1) % 2, 0.06, 0.0045), 0, -0.045, -0.057)
    x = (-1 if seed % 2 else 1) * L * 0.26
    p = slab(L * 0.46, 0.255, "white", 0.004, step=0.5)
    dress(p, R, L * 0.46, 0.2, 0.004, 3)
    p.label(R.choice(("TRAY A · DATA", "TRAY B · POWER", "TRAY C · VIDEO")), 0, 0.09, 0.0044, h=0.0065)
    g.add(p, x, 0, -0.008)
    return g


def fill(w, h=RH, seed=0, kind="panel"):
    """The strip between two racks. kind: 'panel', 'cloth' or 'wires'."""
    R = rng(seed + 19)
    g = Group("fill")
    w = round(w, 4)
    g.add(plate(w + 0.01, h + 0.3, 0.002, 0, "grey", 0), 0, 0, -0.07, res=0.25)
    if kind == "wires":
        n = max(1, int(w / 0.075))
        for k in range(n):
            g.add(strands(h + 0.2, 4, k % 2, 0.04, 0.0045), (k + 0.5 - n / 2) * w / n, 0, -0.066, rz=90)
        for y in (-0.5, 0.0, 0.5):
            g.add(plate(w, 0.03, 0.003, 0.002, "alu", 0.0006), 0, y + 0.06, -0.03)
    elif kind == "cloth":
        g.add(cloth_front(w - 0.006, h - 0.01, seed % 2, "nomex", 0.006), 0, 0, -0.012)
        for s in (-1, 1):
            for y in (-0.6, -0.2, 0.2, 0.6):
                g.add(stud(), s * (w / 2 - 0.014), y, -0.004)
    else:
        n = 2
        for i in range(n):
            p = slab(w - 0.008, h / n - 0.006, "white-clean", 0.004, step=0.6)
            if w > 0.12:
                dress(p, R, w * 0.7, h / n, 0.004, 2)
            g.add(p, 0, (i + 0.5 - n / 2) * h / n, -0.008)
    return g


def seat_laptop(g, id, page, tag, p, right, up, foot, mid, plug_at=None, name="PCS laptop", cord="PWR W0733", seed=3):
    """A laptop on its tray at the end of a jointed arm. p: where; right, up: along its front edge, and away from you; foot: the arm's
    foot (a frame); mid: its elbow; plug_at: where its power cord ends, and the way out of the wall there."""
    M = basis(Vector(p), right, up)
    g.add(gear.laptop(id, page, tag, name), M=M)
    t = M @ place(0, 0, -0.012)
    g.add(plate(0.34, 0.24, 0.01, 0.012, "alu-bead", 0.002), M=t)
    inv = foot.inverted()
    g.add(gear.arm([(0, 0, 0.02), inv @ Vector(mid), inv @ (t @ Vector((0, 0, -0.03)))]), M=foot)
    if plug_at:
        q, n = Vector(plug_at[0]), Vector(plug_at[1]).normalized()
        k, out, up_ = M @ Vector((-0.178, 0.06, 0.011)), M.to_3x3() @ Vector((-1, 0, 0)), M.to_3x3() @ Vector((0, 0, 1))
        g.add(cable([k, k + out * 0.08 + up_ * 0.01, k.lerp(q, 0.5) + n * 0.14 + up_ * -0.06, q + n * 0.07, q], 0.0034, "cable-black", tags=[cord], seed=seed))


def collar(half=1.055):
    """Round the edge where an end wall meets the four sides: shuts the hair-thin slits there. Frame: the end wall's."""
    g = Group("collar")
    for k in range(4):
        g.add(plate(2 * half + 0.02, 0.19, 0.0015, 0, "steel-dark", 0), M=euler(0, 0, k * 90) @ place(0, -half, -0.045, rx=-90), res=0.1)
    return g


@part(res=0.2)
def scuffs(w=0.4, h=0.2, seed=0, n=11, mat="print-light"):
    """Marks that shoes, bags and rails have rubbed onto a surface: thin smears, most of them one way."""
    R = rng(seed + 5)
    g = Geo()
    for _ in range(n):
        x, y, a, L = R.uniform(-0.5, 0.5) * w, R.uniform(-0.5, 0.5) * h, R.gauss(0.25, 0.5), R.uniform(0.02, 0.11)
        b, t = R.uniform(-0.25, 0.25) * L, R.uniform(0.0006, 0.0022)
        m = 5
        P = [(k / m - 0.5, 4 * b * (k / m) * (1 - k / m)) for k in range(m + 1)]
        up = [(p * L, q + t * (1 - (2 * p) ** 2) + 0.0001) for p, q in P]
        lo = [(p * L, q - t * (1 - (2 * p) ** 2) - 0.0001) for p, q in P]
        g.add(prism(np.array(lo + up[::-1]), 0.00015, mat, c=0, side=False), place(x, y, 0, rz=math.degrees(a)))
    return g


@part(res=0.3)
def lint(w=0.3, h=0.12, seed=0, n=26):
    """Grey fluff that the air has drawn onto a grille: short threads, thickest along one edge."""
    R = rng(seed + 9)
    g = Geo()
    for _ in range(n):
        x, y = R.uniform(-0.5, 0.5) * w, h * (0.5 - abs(R.gauss(0, 0.28))) if R.random() < 0.7 else R.uniform(-0.5, 0.5) * h
        q = [(x, y, 0.0004)]
        for _ in range(3):
            q.append((q[-1][0] + R.uniform(-0.007, 0.007), q[-1][1] + R.uniform(-0.005, 0.005), R.uniform(0.0003, 0.0022)))
        g.add(tube(q, R.uniform(0.0003, 0.0007), "grey-dark" if R.random() < 0.6 else "grey", 3, per=0.006, turn=60, cap=False))
    return g


def worn(g, M, spots):
    """scuffs at (x, y, width, height, turn, seed) on the surface M."""
    for x, y, w, h, rz, seed in spots:
        g.add(scuffs(w, h, seed % 3, mat="print-light") if seed % 4 else scuffs(w, h, seed % 3, mat="print-mid"), M=M @ place(x, y, 0, rz=rz))


# ---------------------------------------------------------------- soft bags, at under half the kit's triangles
@part
def clip(mat="plastic-black"):
    """A side-release buckle seen from further off."""
    g = prism(rect(0.034, 0.03, 0.004, 1), 0.007, mat, c=0.0014)
    return g.add(prism(rect(0.030, 0.020, 0.004, 1, 0, 0.022), 0.0055, mat, c=0))


_bags = {}


def _sewn(w, h, d, seed):
    """Body, webbing, piping, zip and handle of one size of bag, and where its card goes."""
    R = rng(seed + 100)
    g = Group("bag")
    body = g.add(soft.bag_body(w, h, d, "nomex", seed, 1.0, max(0.026, min(0.036, w * 0.07))))
    skin = BVHTree.FromPolygons(body.geo.v[0].tolist(), body.geo.t[0].tolist(), all_triangles=True)

    def on(x, a, off):
        o, k = Vector((x, 0, d * 0.45)), Vector((0, math.cos(math.radians(a)), math.sin(math.radians(a))))
        hit, n, _, _ = skin.ray_cast(o + k * 2, -k)
        return (hit + n * off, n) if hit else (o + k * d * 0.5, k)

    for x in (-w * 0.27, w * 0.27):
        q = [on(x, a, 0.0016) for a in range(-18, 199, 12)]
        nn = [tuple((q[max(0, i - 1)][1] + q[i][1] + q[min(len(q) - 1, i + 1)][1]).normalized()) for i in range(len(q))]
        g.add(unique(strap([p for p, _ in q], 0.026, nn, "webbing", 0.0018, smooth=False), "strap", 0.7))
        p, n = on(x, 90 + R.uniform(5, 22), 0.002)
        g.add(clip(), M=basis(p, (1, 0, 0), Vector(n).cross(Vector((1, 0, 0)))))
    k = max(on(s * w * 0.27, 90, 0.0012)[0].z for s in (-1, 1)) + 0.002
    t = max(k, on(0, 90, 0.0012)[0].z)
    g.add(unique(strap([(-w * 0.27, 0.004, k - 0.002), (-w * 0.2, 0.006, k + 0.014), (-w * 0.1, 0.006, t + 0.026), (w * 0.1, 0.006, t + 0.027), (w * 0.2, 0.006, k + 0.014), (w * 0.27, 0.004, k - 0.002)], 0.026, (0, 0, 1), "webbing", 0.0018, per=0.05), "strap", 0.7))
    g.handhold((-w * 0.11, 0.006, t + 0.026), (w * 0.11, 0.006, t + 0.026), 0.008)
    for a in (38, 142):
        P = np.array([on(x, a, 0.0016)[0] for x in np.linspace(-w * 0.46, w * 0.46, max(10, int(w / 0.03)))])
        P[1:-1] = (P[:-2] + P[1:-1] * 2 + P[2:]) / 4
        g.add(unique(tube([tuple(p) for p in P], 0.0028, "nomex", 4, smooth=False, cap=False), "strap", 0.5))
    for s in (-1, 1):
        e = s * (w / 2 + 0.0045)
        g.add(strap([(e, -h * 0.42, d * 0.8), (e + s * 0.004, 0, d * 0.8), (e, h * 0.42, d * 0.8)], 0.014, (s, 0, 0), "webbing-black", 0.0018, smooth=False))
    p, n = on(0, 90 + (28 if h > 0.2 else 16), 0.0016)
    return g, basis(p, (1, 0, 0), Vector(n).cross(Vector((1, 0, 0))))


def bag(w, h, d, mat="nomex", seed=0, tag="", contents="", web="webbing"):
    """A cargo bag. As living.bag: bags of one size share two sewn shapes; cloth, card and angle differ."""
    k = (w, h, d, seed % 2 if w < 0.6 else 0)
    if k not in _bags:
        _bags[k] = _sewn(*k)
    b, C = _bags[k]
    g = Group("bag")
    g.add(b, mats={"nomex": mat, "webbing": web})
    if tag:
        g.add(plate(0.105, 0.07, 0.0012, 0.003, "tape-white", 0.0004), M=C)
        g.label(tag + "\n" + contents, 0, 0, style="card", h=0.0042, w=0.1, hh=0.065, seed=seed, M=C @ place(0, 0, 0.0016))
    return g
