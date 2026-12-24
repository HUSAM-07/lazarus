"""Zvezda. From the shut Progress hatch (z = -31.8) forward: the round aft chamber, the wide working compartment (cabins, table, toilet, water),
the step down to the narrow one (command post, Vozdukh, treadmill), the ball-shaped transfer compartment, and the tunnel to Zarya (z = -17.2).
On the port wall x runs aft, on the starboard wall and the deck it runs forward. The ids of what the systems use are the old ones."""
import functools
import math
import numpy as np
from mathutils import Matrix, Vector
from kit import gear, russian as ru, structure as st
from kit.geo import Geo, basis, circle, euler, lathe, place, prism, rect, smooth_normals, strap, tube
from kit.parts import cable, coil, connector, knob, led, toggle
from kit.scene import Group, part, rng, unique
from kit.soft import _tri, net, zipbag
from kit.structure import K, corner

TEXEL = 0.0055
SIZE = 1280
ROOM = ((-1.3, -1.25, -30.4), (1.3, 1.05, -18.0))
AIR = ((-1.28, -1.23, -31.7), (1.28, 1.03, -17.25))
CELL = 0.24

BIG = dict(c=(0, -0.1), w=1.35, h=1.2)
A, STEP, B, C, D, E = -30.4, -26.35, -26.0, -19.8, -18.0, -17.2
RB = 1.2  # radius of the transfer compartment
LIN, DARK, PEACH, WHITE, DECK = "ru-linen", "ru-linen-dark", "ru-peach", "ru-white", "ru-deck"


def wall(side, u, big=False):
    return st.wall(side, u, **(BIG if big else dict(w=1.0, h=1.0)))


def edge(k, u, big=False):
    return corner(k, u, **(BIG if big else dict(w=1.0, h=1.0)))


def build():
    g = Group("sm")
    working_wide(g)
    working_narrow(g)
    step(g)
    seams(g)
    lived_in(g)
    aft(g)
    transfer(g)
    runs(g)
    points(g)
    return g


# ---------------------------------------------------------------- shell
def octagon(w, h, cy, k=K):
    return [(w - k, cy - h), (w, cy - h + k), (w, cy + h - k), (w - k, cy + h), (k - w, cy + h), (-w, cy + h - k), (-w, cy - h + k), (k - w, cy - h)]


def skin(P, mat):
    """A flat four-cornered sheet, corners in order, looking at the module's axis."""
    P = np.array(P, float)
    n = np.cross(P[1] - P[0], P[3] - P[0])
    n /= np.linalg.norm(n)
    if n @ (np.array([0, 0, P[:, 2].mean()]) - P.mean(0)) < 0:
        n = -n
    g = Geo()
    a, b = np.linalg.norm(P[1] - P[0]), np.linalg.norm(P[3] - P[0])
    g.grid(np.array([[P[0], P[3]], [P[1], P[2]]]), np.tile(n, (2, 2, 1)), np.array([[(0, 0), (0, b)], [(a, 0), (a, b)]]), mat)
    return g


def hoop(g, w, h, cy, z, d=0.03, b=0.05, mat="ru-trim"):
    """A frame standing round the inside of the hull where two parts of it meet."""
    o, i = np.array(octagon(w + 0.02, h + 0.02, cy)), np.array(octagon(w - d, h - d, cy, K - d * 0.6))
    q = prism(o[::1], b, mat, c=0, holes=[i], hole_depth=b)
    g.add(unique(q, "hoop", 0.6), M=Matrix.Translation((0, 0, z - b / 2)))
    q = prism(o[::1], b, mat, c=0, side=False, holes=[i], hole_depth=0)  # and its other face
    g.add(unique(q, "hoop", 0.6), M=Matrix.Translation((0, 0, z + b / 2)) @ euler(0, 180, 0))


def sleeve(g, w, h, cy, z0, z1, d=0.05, b=0.09):
    """Dark sheets folded round the corners of the hull, d behind its panels: whoever looks into a joint there sees them and not space."""
    P = np.array(octagon(w + d, h + d, cy, K + d * (2 - math.sqrt(2))))
    for i in range(8):
        for j in (i - 1, (i + 1) % 8):
            e = P[i] + (P[j] - P[i]) / np.linalg.norm(P[j] - P[i]) * b
            g.add(unique(skin([(*P[i], z0), (*e, z0), (*e, z1), (*P[i], z1)], DARK), "sleeve", 0.15))


def chamfers(g, u, L, big, seed, base):
    """The four slanted strips: white with air slots above, olive with tie-downs below."""
    F = K * math.sqrt(2)
    n = max(1, round(L / 0.78))
    for k in ("OL", "OR", "DL", "DR"):
        for i in range(n):
            w = L / n
            M = edge(k, u - L / 2 + (i + 0.5) * w, big)
            top = k[0] == "O"
            if top and (i + len(k) + (k[1] == "L")) % 3 == 1:
                g.add(ru.radiator(w - 0.012, F - 0.02, "ru-trim"), M=M)
            else:
                g.add(ru.closeout(w - 0.008, F - 0.008, WHITE if top else DECK, base + i * 2 + (k[1] == "R"), seed + i, 0.4), M=M)
        g.add(ru.tile(round(L, 3), round(F, 3), "ru-linen-dark", 0.001, 0, 0), M=edge(k, u, big) @ place(0, 0, -0.03), res=0.2)


def opening(L, H, ow, oh, oy, mat, r=0.09):
    """A piece of wall with a doorway in it."""
    return prism(rect(L, H, 0.004, 1), 0.012, mat, c=0.002, holes=[rect(ow, oh, r, 5, 0, oy)], hole_depth=0.03)


# ---------------------------------------------------------------- the wide compartment
def working_wide(g):
    u, L = (A + STEP) / 2, STEP - A
    H = 1.92
    # port wall, from the step aft: closeouts (the cabin's door lies on them), the cabin, the toilet, closeouts
    M = lambda z0, z1: wall("L", (z0 + z1) / 2, True)
    ru.layout(g, M(-27.87, STEP), 1.52, H, [(0.62, [(0.5, LIN), (0.8, PEACH), (0.62, "vent:ru-peach")]), (0.9, [(0.42, "door:ru-peach:АПТЕЧКА"), (0.9, LIN), (0.6, "door:ru-peach:ОДЕЖДА")])], 201, 1)
    cabin(g, "L", -28.25, 0.76, H, 1)
    ru.layout(g, M(-29.12, -28.63), 0.49, H, [(1, [(0.55, PEACH), (0.85, LIN), (0.52, "door:ru-peach:САЛФЕТКИ")])], 214, 2)
    toilet(g, -29.55, 0.86, H)
    ru.layout(g, M(A, -29.98), 0.42, H, [(1, [(0.7, LIN), (0.7, PEACH), (0.52, LIN)])], 221, 3)
    # starboard wall, from the aft end forward: water, food, the cabin, the third post
    M = lambda z0, z1: wall("R", (z0 + z1) / 2, True)
    galley(g, M(A, -28.63), -28.63 - A, H)
    cabin(g, "R", -28.25, 0.76, H, 2)
    ru.layout(g, M(-27.87, STEP), 1.52, H, [(0.62, [(0.5, LIN), (0.9, LIN), (0.52, "door:ru-peach:ИНСТРУМЕНТ")]), (0.9, [(0.44, "radiator"), (0.9, PEACH), (0.58, "door:ru-peach:КАБЕЛИ")])], 241, 4)
    post3(g, wall("R", -26.82, True))
    # overhead: white, two rows of lamps
    ru.layout(g, wall("O", u, True), L, 2.22, [(1, [(0.7, WHITE), (0.82, WHITE), (0.7, WHITE)]) for _ in range(5)], 260, 5)
    for k, x in enumerate((-1.45, -0.1, 1.25)):
        for s in (-1, 1):
            g.add(ru.lamp(f"sm:lamp:w{k}{'LR'[s > 0]}", power=33), M=wall("O", u, True) @ place(x, s * 0.56, 0.012))
    # deck: olive, two portholes
    y0, W2 = 0, 2.22
    for a, b, base in ((A, -30.1, 280), (-29.3, -27.15, 283)):
        ru.layout(g, wall("D", (a + b) / 2, True), b - a, W2, [(1, [(0.74, DECK)] * 3)] * max(1, round((b - a) / 0.72)), base, 6)
    for k, z in enumerate((-29.7, -26.75)):
        window(g, wall("D", z, True), 0.8, W2, k)
    chamfers(g, u, L, True, 40, 300)
    table(g, wall("D", -28.4, True))
    laptop_arm(g)
    clutter_wide(g)


def window(g, M, L, W, k):
    g.add(unique(prism(rect(L - 0.008, W, 0.004, 1), 0.012, DECK, c=0.002, holes=[circle(0.232, 32)], hole_depth=0.02), "deck", 0.9), M=M)
    g.add(unique(prism(rect(L + 0.1, W, 0, 1), 0.001, DARK, c=0, side=False, holes=[circle(0.215, 32)], hole_depth=0), "deck", 0.2), M=M @ place(0, 0, -0.008))
    q = ru.porthole(f"sm:porthole:{k + 7}", 0.2, k + 7, side=1 if k else -1)
    g.add(q, M=M @ place(0, 0, 0.012, rz=90))
    g.lamp(0.42, 0.42, M=M @ place(0, 0, -0.26), power=3.0, color=(0.62, 0.79, 1.0), layer="day")
    for s in (-1, 1):
        g.add(ru.rail(0.42), M=M @ place(0, s * 0.42, 0.012))
        for x in (-0.34, 0.34):
            g.add(ru.lock(), M=M @ place(x, s * 1.04, 0.012, rz=90))
    ru.number(g_at(g, M), 311 + k, 0.24, -0.86, 0.012)
    g_at(g, M).label("НЕ НАСТУПАТЬ НА СТЕКЛО", 0, 0.62, 0.0125, style="caution", h=0.014, w=0.34, hh=0.045)


def g_at(g, M):
    k = Group()
    g.add(k, M=M)
    return k


@part(res=0.8)
def _sleeping(mat="ru-blue-cloth"):
    """A sleeping bag hung upright, 1.5 m: quilted, open at the top."""
    y = np.linspace(0, 1, 30)
    x = np.linspace(-1, 1, 11)
    X, Y = np.meshgrid(x, y, indexing="ij")
    w = 0.215 * (0.82 + 0.18 * np.sin(np.pi * np.clip(Y * 0.9 + 0.1, 0, 1)))
    q = 0.72 + 0.28 * abs(np.sin(Y * np.pi * 9)) ** 0.6
    Z = 0.115 * np.sqrt(np.clip(1 - np.abs(X) ** 2.6, 0, 1)) * q * np.where(Y > 0.97, 0.6, 1) + 0.004
    V = np.stack([X * w, (Y - 0.5) * 1.5, Z], 2)
    G = np.arange(X.size).reshape(X.shape)
    N = smooth_normals(V.reshape(-1, 3), _tri(np.stack([G[:-1, :-1], G[1:, :-1], G[1:, 1:], G[:-1, 1:]], -1).reshape(-1, 4)))
    N *= np.sign(N[:, 2].sum())
    g = Geo()
    g.grid(V, N.reshape(V.shape), np.stack([X * 0.25, Y * 1.5], 2), mat)
    return g


@part(res=0.6)
def _shell(w, h, d, wr):
    """A cabin's inside: five faces, a round window through the back one."""
    g = Geo()
    g.add(prism(rect(w, h, 0, 1), 0.001, "ru-tan", c=0, side=False, holes=[circle(wr, 24, 0, 0.42)], hole_depth=0), place(0, 0, -d))
    for s in (-1, 1):
        g.add(prism(rect(d, h, 0, 1), 0.001, "ru-tan", c=0, side=False), place(s * w / 2, 0, -d / 2, ry=-90 * s))
        g.add(prism(rect(w, d, 0, 1), 0.001, "ru-white" if s > 0 else "ru-deck", c=0, side=False), place(0, s * h / 2, -d / 2, rx=90 * s))
    return g


def cabin(g, side, z, L, H, k):
    M = wall(side, z, True)
    ow, oh, oy, d = 0.6, 1.66, -0.02, 0.62
    id = f"sm:cabin:{k}"
    g.add(unique(opening(L - 0.006, H, ow, oh, oy, LIN), "cabin", 0.9), M=M)
    g.add(ru.backing(L + 0.06, H, ((ow, oh, 0.09, 5, 0, oy),)), M=M @ place(0, 0, -0.006))
    g.add(ru.trim(ow - 0.01, oh - 0.01, 0.09), M=M @ place(0, oy, 0.008))
    q = g_at(g, M @ place(0, oy, 0))
    q.add(_shell(0.72, 1.76, d, 0.115))
    q.add(ru._port_ring(0.1), 0, 0.42, -d + 0.001)
    q.glass(circle(0.092, 24), 0, 0.42, -d - 0.06)
    q.lamp(0.2, 0.2, 0, 0.42, -d - 0.2, power=4.0, color=(0.62, 0.79, 1.0), layer="day")
    s = 1 if side == "L" else -1  # the way aft
    # the sleeping bag along the side wall, straps round it
    q.add(sleeper(), -s * 0.355, -0.06, -d / 2, ry=90 * s, mats={"ru-blue-cloth": ("ru-blue-cloth", "nomex-green")[k - 1]})
    # pillow, shelf with things, photos, reading lamp
    q.add(ru.padded(0.3, 0.2, "nomex", 3, 0.02), -s * 0.34, 0.72, -d / 2, ry=90 * s)
    q.add(ru.tile(0.34, 0.12, "ru-trim", 0.012, 0.006, 0.002), s * 0.1, 0.12, -d + 0.07, rx=-90)
    q.add(ru.books(5, 20 + k, ("ДНЕВНИК", "СТИХИ", "ФОТО")), s * 0.12, 0.235, -d + 0.02)
    q.add(ru.lamp(f"sm:cabin:{k}:lamp", 0.24, 0.07, power=22), 0, 0.83, -0.2, rx=90)
    q.add(ru.towel(0.24, 0.5, ("ru-blue-cloth", "ru-tan")[k - 1], 7 + k), 0.12 * s, 0.03, -d + 0.002)
    q.add(ru.towel(0.18, 0.3, "nomex", 11 + k), -0.10 * s, -0.02, -d + 0.002)
    q.add(ru.sack(3, ("nomex-green", "ru-orange")[k - 1], 0, "ЛИЧНЫЕ ВЕЩИ"), 0.1 * s, -0.72, -d + 0.01)
    side_ = place(s * 0.358, 0, -d / 2, ry=-90 * s)
    for i, (x, y, r) in enumerate(((-0.13, 0.42, 3), (0.02, 0.45, -2), (0.15, 0.4, 5), (-0.06, 0.22, -4), (0.1, 0.18, 2))):
        q.add(ru.photo(k * 5 + i), M=side_ @ place(x, y, 0.001, rz=r))
    q.add(ru.leaf("РАСПОРЯДОК ДНЯ", 0.13, 0.17, k, 9, k), M=side_ @ place(-0.08, -0.06, 0.001, rz=2))
    q.add(ru.net_pocket(0.36, 0.3, k), M=side_ @ place(0.02, -0.42, 0.001))
    q.add(gear.tablet("proc", "black", "ПЛАНШЕТ 4"), M=side_ @ place(0.17, -0.12, 0.012, rz=90))
    q.add(ru.cord((s * 0.35, 0.60, -d + 0.05), (s * 0.35, 0.60, -0.05), 0.02, (-s, 0, 0)))
    # the door, folded flat against the wall forward of it: one looks at its inside
    w = ow + 0.03
    dr = Group()
    dr.add(ru.padded(w, oh, LIN, k), w / 2, 0, 0)
    dr.add(ru.trim(w - 0.05, oh - 0.05, 0.08, 0.022), w / 2, 0, -0.002)
    back = place(w / 2, 0, -0.002, ry=180)
    dr.add(ru.padded(w, oh, LIN, k + 3), M=back)
    dr.add(ru.trim(w - 0.05, oh - 0.05, 0.08, 0.022), M=back)
    dr.add(ru.grip(), M=back @ place(-(w / 2 - 0.05) if s < 0 else -(w / 2 - 0.05), 0.0, 0.012))
    dr.add(ru.tile(0.16, 0.045, "alu-bead", 0.002, 0, 0.0004), w / 2, oh / 2 - 0.2, 0.0165)
    dr.label(f"КАЮТА {k}", w / 2, oh / 2 - 0.2, 0.0189, h=0.02, color=ru.INK)
    dr.add(ru.leaf(("СПИСОК ДЕЛ", "ТЕЛЕФОНЫ ЦУП")[k - 1], 0.13, 0.17, k + 4, 9, 3), M=back @ place(0.08, 0.35, 0.013, rz=-3))
    dr.add(ru.photo(30 + k), M=back @ place(-0.12, 0.4, 0.013, rz=5))
    dr.add(ru.net_pocket(0.4, 0.34, k + 4), M=back @ place(0.0, -0.3, 0.013))
    # hinge on the forward edge: on the port wall that is x = -w/2, on the starboard wall x = +w/2. For the bake it stands 0.2 m clear of the
    # wall it folds back to, or its shadow would stay there, black, when it is shut (see ru.hatch).
    if s > 0:
        g.control(id, "door", dr, M=M @ place(-ow / 2 - 0.02, oy, 0.035), axis=(0, -1, 0), range=(0, 172), detents=[0, 172], value=172, shape="wrap", at=(w - 0.05, 0, -0.016), out=(0, 0, -1), along=(0, 1, 0), radius=0.008, label=f"Cabin {k} door", baked=M @ place(-ow / 2 - 0.02, oy, 0.235, ry=-172))
    else:
        flip = Group()
        flip.add(dr, M=place(-w, 0, 0))
        g.control(id, "door", flip, M=M @ place(ow / 2 + 0.02, oy, 0.035), axis=(0, 1, 0), range=(0, 172), detents=[0, 172], value=172, shape="wrap", at=(-w + 0.05, 0, -0.016), out=(0, 0, -1), along=(0, 1, 0), radius=0.008, label=f"Cabin {k} door", baked=M @ place(ow / 2 + 0.02, oy, 0.235, ry=172))


@functools.lru_cache(None)
def sleeper():
    """That bag with its zip, two straps over it and the owner's name."""
    from mathutils.bvhtree import BVHTree
    b = _sleeping()
    geo = getattr(b, "geo", b)
    skin = BVHTree.FromPolygons(geo.v[0].tolist(), geo.t[0].tolist(), all_triangles=True)
    g = Group("sleeper")
    g.add(b)

    def on(x, y, off):
        hit, n, _, _ = skin.ray_cast(Vector((x, y, 1)), Vector((0, 0, -1)))
        return (hit + n * off, n) if hit else (Vector((x, y, 0.004)), Vector((0, 0, 1)))
    for y in (-0.42, 0.16):
        q = [on(x, y, 0.003) for x in np.linspace(-0.25, 0.25, 21)]
        g.add(ru.unique(ru.strap([tuple(p) for p, _ in q], 0.03, [tuple(n) for _, n in q], "webbing-black", 0.002, smooth=False), "strap", 0.6))
        p, n = on(0.07, y, 0.006)
        g.add(ru.tile(0.045, 0.04, "black", 0.006, 0.006, 0.0015), p.x, p.y, p.z - 0.004)
    q = [on(-0.075, y, 0.0015) for y in np.linspace(-0.62, 0.6, 44)]
    g.add(ru.unique(ru.strap([tuple(p) for p, _ in q], 0.014, [tuple(n) for _, n in q], "webbing", 0.0016, smooth=False), "strap", 0.6))
    p, n = on(-0.075, 0.42, 0.003)
    g.add(ru.tile(0.012, 0.03, "steel", 0.004, 0.003, 0.0008), p.x, p.y, p.z)
    p, n = on(0.05, 0.40, 0.003)
    T = basis(p, (1, 0, 0), Vector(n).cross(Vector((1, 0, 0))))
    g.add(ru.tile(0.085, 0.03, "nomex", 0.004, 0.003, 0.0005), M=T)
    g.label("СПАЛЬНЫЙ МЕШОК", 0, 0, h=0.0055, color=ru.INK, M=T @ place(0, 0.006, 0.0046))
    g.label("СП-2М", 0, 0, h=0.0055, color=ru.INK, M=T @ place(0, -0.006, 0.0046))
    return g


def toilet(g, z, L, H):
    """АСУ behind its narrow door."""
    M = wall("L", z, True)
    ow, oh, oy, d = 0.56, 1.66, -0.02, 0.5
    g.add(unique(opening(L - 0.006, H, ow, oh, oy, PEACH), "cabin", 0.9), M=M)
    g.add(ru.backing(L + 0.06, H, ((ow, oh, 0.09, 5, 0, oy),)), M=M @ place(0, 0, -0.006))
    g.add(ru.trim(ow - 0.01, oh - 0.01, 0.09), M=M @ place(0, oy, 0.008))
    q = Group()
    q.behind = "sm:asu"
    g.add(q, M=M @ place(0, oy, 0))
    q.add(ru.tile(0.7, 1.76, "ru-tan", 0.001, 0, 0), 0, 0, -d, res=0.3)
    for s in (-1, 1):
        q.add(ru.tile(d, 1.76, "ru-tan", 0.001, 0, 0), s * 0.35, 0, -d / 2, ry=-90 * s, res=0.3)
        q.add(ru.tile(0.7, d, "ru-white" if s > 0 else DECK, 0.001, 0, 0), 0, s * 0.88, -d / 2, rx=90 * s, res=0.3)
    q.add(ru.drum(0.42, 0.15, "alu", "КТО"), 0, -0.62, -d, res=None)
    q.add(ru.unit(0.3, 0.3, 0.12, "ru-white", "АСУ-8А", 3, 3), 0.1, 0.35, -d)
    q.add(ru.hose([(0.05, -0.3, -d + 0.06), (0.02, -0.1, -0.2), (-0.12, 0.1, -0.16), (-0.2, 0.25, -d + 0.05)], 0.02, "duct-ru", 0.013, 8))
    q.label("ПОСЛЕ РАБОТЫ\nЗАКРЫТЬ ЗАСЛОНКУ", 0.1, 0.1, -d + 0.0015, style="plate", h=0.009)
    k = Group()
    w = ow + 0.03
    k.add(ru.padded(w, oh, LIN, 5), w / 2, 0, 0)
    k.add(ru.trim(w - 0.05, oh - 0.05, 0.08, 0.022), w / 2, 0, -0.002)
    k.add(ru.tile(0.24, 0.13, "alu-bead", 0.002, 0.004, 0.0004), w / 2, 0.40, 0.0165)
    k.label("АСУ", w / 2, 0.42, 0.0189, h=0.05, color=ru.INK)
    k.label("САНИТАРНЫЙ УЗЕЛ", w / 2, 0.355, 0.0189, h=0.0125, color=ru.INK)
    k.add(ru.tile(0.27, 0.055, "paper", 0.0008, 0, 0), w / 2, 0.12, 0.0165)
    k.label("ВКЛЮЧИ ВЕНТИЛЯТОР!", w / 2, 0.12, 0.0177, style="caution", h=0.012, w=0.26, hh=0.05)
    k.add(ru.leaf("ПОРЯДОК ЗАМЕНЫ КТО", 0.14, 0.19, 1, 9, 4), w / 2 + 0.02, -0.1, 0.0135, rz=2)
    k.add(ru.rail(0.2), w - 0.07, 0.0, 0.012, rz=90)
    g.control("sm:asu", "door", k, M=M @ place(-w / 2, oy, 0.035), axis=(0, -1, 0), range=(0, 120), detents=[0, 120], value=0, shape="wrap", at=(w - 0.07, 0, 0.066), out=(0, 0, 1), along=(0, 1, 0), radius=0.012, label="Toilet door")


@part
def _tap():
    g = lathe([(0.026, 0), (0.026, 0.008), (0.014, 0.012), (0.012, 0.05), (0.018, 0.052), (0.018, 0.062), (0.007, 0.066), (0.006, 0.095), (0.0045, 0.095)], "steel", 14)
    return g


@part
def _boiler(r=0.115, L=0.48):
    """Purification column: a bright drum with bands."""
    p = [(0, 0), (0.78, 0), (0.94, 0.012), (1, 0.05), (1, 0.21), (1.05, 0.216), (1.05, 0.254), (1, 0.262), (1, 0.625), (1.05, 0.633), (1.05, 0.671), (1, 0.679), (1, 0.865), (0.955, 0.9), (0.826, 0.925), (0.435, 0.938), (0.435, 1), (0, 1)]
    return lathe([(a * r, b * L) for a, b in p], "alu", 36).moved(euler(-90))


@part
def _star():
    """Orange hand valve with six lobes."""
    a = np.linspace(0, 2 * math.pi, 37)[:-1]
    r = 0.033 + 0.0075 * np.cos(6 * a)
    g = prism(np.stack([np.cos(a) * r, np.sin(a) * r], 1), 0.014, "ru-orange", c=0.003, z=0.022)
    g.add(lathe([(0.011, 0), (0.011, 0.04), (0, 0.042)], "steel", 10))
    return g


def valve(g, id, x, y, z, label, range=(0, 90), value=0):
    g.control(id, "valve", _star(), x, y, z, axis=(0, 0, -1), range=range, detents=list(range), value=value, shape="wrap", at=(0, 0, 0.03), out=(0, 0, 1), along=(0, 0, 1), radius=0.036, label=label)


def galley(g, M, L, H):
    """The water taps and the food lockers, from the aft end forward."""
    def water(w, h, n, seed):
        q = Group("water")
        q.add(ru.tile(w, h, PEACH))
        z = 0.012
        q.add(ru.switches(0.3, 0.17, 5, "ru-blue", "СРВ-К2М", 6, 2, ["sm:srv:0", "sm:srv:1"], names=["НАСОС 1", "ОБОГР"]), -w / 2 + 0.19, h / 2 - 0.13, z)
        q.add(ru.keyfield(0.17, 0.2, 3, 5, 4, "ru-green", "РЕЖИМ", 0.5), w / 2 - 0.14, h / 2 - 0.14, z)
        q.add(ru.tile(0.4, 0.34, "alu", 0.03, 0.02, 0.004), -0.03, -0.1, z)
        for i, (t, c) in enumerate((("ГОРЯЧАЯ", "#a02418"), ("ТЁПЛАЯ", ru.INK))):
            x = -0.13 + i * 0.2
            q.add(_tap(), x, -0.07, z + 0.03)
            q.label(t, x, -0.005, z + 0.0305, h=0.013, color=c)
            valve(q, f"sm:srv:tap{i}", x, -0.19, z + 0.03, ru.en(t + " ВОДА"))
        q.label("ОСТОРОЖНО\nКИПЯТОК", 0.24, -0.02, z + 0.0004, style="danger", h=0.0105, w=0.125, hh=0.055)
        q.label("ПИТЬЕВАЯ ВОДА", -0.03, 0.045, z + 0.0305, h=0.016, color=ru.INK)
        q.add(ru.leaf("РАЦИОН № 3", 0.13, 0.17, 2, 8, 6), 0.24, -0.17, z, rz=-3)
        ru.number(q, n, -w / 2 + 0.08, -h / 2 + 0.03, z)
        for sx in (-1, 1):
            for sy in (-1, 1):
                q.add(ru.lock(), sx * (w / 2 - 0.03), sy * (h / 2 - 0.035), z)
        return q

    def columns(w, h, n, seed):
        q = Group("columns")
        q.add(ru.tile(w, h, LIN))
        for i in (-1, 1):
            q.add(_boiler(), i * 0.14, -0.21, 0.13)
            q.label(("БКО", "БРП-М")[i > 0], i * 0.14, 0, h=0.018, color=ru.INK, M=place(i * 0.14, 0.02, 0.2456))
            valve(q, f"sm:srv:v{i > 0:d}", i * 0.14, 0.13, 0.243, ("Purifier valve", "Regeneration valve")[i > 0])
            q.add(cable([(i * 0.14, -0.24, 0.1), (i * 0.14, -0.29, 0.10), (i * 0.02, -0.31, 0.06), (0, -0.32, 0.01)], 0.007, "steel", 8, ends=(False, False), res=0.4))
        return q
    ru.layout(g, M, L, H, [(0.62, [(0.72, columns), (0.42, "door:ru-peach:ПОСУДА"), (0.42, "door:ru-peach:ОТХОДЫ"), (0.36, LIN)]),
                           (0.76, [(0.40, "door:ru-peach:РАЦИОН 1"), (0.68, water), (0.42, "door:ru-peach:РАЦИОН 2"), (0.42, "door:ru-peach:ХЛЕБ · ЧАЙ")]),
                           (0.40, [(1.08, ru.rack), (0.84, "door:ru-lime:ХОЛОДИЛЬНИК")])], 225, 7)


@part
def _tin(k=0):
    """A food tin."""
    g = lathe([(0.037, 0), (0.038, 0.002), (0.037, 0.004), (0.037, 0.026), (0.038, 0.028), (0.037, 0.031), (0.034, 0.031), (0.034, 0.028), (0, 0.028)], "steel", 20)
    return g.add(lathe([(0.0374, 0.0045), (0.0374, 0.0255)], ("ru-red-cloth", "print-light", "ru-blue-cloth", "nomex-green")[k % 4], 20))


@part
def _tube():
    """Toothpaste-like tube of food."""
    y = np.linspace(0, 1, 7)
    a = np.linspace(0, 2 * math.pi, 15)
    Y, T = np.meshgrid(y, a, indexing="ij")
    rx, rz = 0.015 + 0.005 * Y, 0.015 * (1 - Y) + 0.001
    V = np.stack([rx * np.cos(T), Y * 0.11, rz * np.sin(T) + 0.015], 2)
    N = np.stack([np.cos(T) / rx, 0 * T, np.sin(T) / rz], 2)
    N /= np.linalg.norm(N, axis=2, keepdims=True)
    g = Geo()
    g.grid(V, N, np.stack([T * 0.015, Y * 0.11], 2), "print-light")
    return g.add(lathe([(0.009, 0), (0.0085, 0.016), (0, 0.016)], "plastic-white", 10), place(0, 0.001, 0.015, rx=90))


def table(g, M):
    """Folding table: heated wells for tins, elastic across, things of the last meal. M: the deck under it."""
    q = Group("table")
    L, W, top = 0.94, 0.62, 0.66
    wells = [(-0.33 + 0.105 * i, 0.19) for i in range(6)]
    t = prism(rect(L, W, 0.03, 4), 0.028, "ru-blue", c=0.004, back=True, holes=[circle(0.041, 18, x, y) for x, y in wells], hole_depth=0.024)
    q.add(unique(t, "table", 1.0), 0, 0, top)
    q.add(ru.tile(L - 0.2, 0.12, "black", 0.004, 0, 0), 0, 0.19, top + 0.0005)
    for i, (x, y) in enumerate(wells):
        if i not in (1, 4):
            q.add(_tin(i), x, y, top + 0.004)
            q.label(("ТВОРОГ", "СУДАК", "ГОВЯДИНА", "КАША", "ПЕРЛОВКА", "ЯЗЫК")[i], x, y, top + 0.0325, h=0.0075, color=ru.INK, rz=(i * 37) % 50 - 25)
        toggle(q, f"sm:table:t{i}", x, 0.268, top + 0.028, "Food warmer", on=i not in (1, 4))
    q.label("ПОДОГРЕВ БАНОК", -0.05, 0.128, top + 0.0284, h=0.0075, color=ru.INK)
    # one leg and a brace to the deck, bars to hold on to
    q.add(ru._post(top, 0.022, "alu"), 0.12, 0, top / 2, ry=90)
    q.add(ru.tile(0.24, 0.24, "alu", 0.012, 0.02, 0.003), 0.12, 0, 0.012)
    q.add(unique(tube([(-0.36, 0.0, top), (0.10, 0, 0.16)], 0.009, "alu", 8, smooth=False), "tube", 0.5))
    for s in (-1, 1):
        q.add(ru.rail(0.5, high=0.03), s * L / 2, 0, top + 0.014, M=place(s * L / 2, 0, top + 0.014) @ euler(0, 0, 90) @ euler(-90 * s))
    z = top + 0.028
    for y in (-0.05, -0.2):
        q.add(ru.cord((-L / 2 + 0.03, y, z + 0.006), (L / 2 - 0.03, y, z + 0.006), 0.012, (0, 0, 1), "webbing", 0.0022))
    q.add(ru.tile(0.3, 0.2, "ru-white", 0.004, 0.012, 0.0015), -0.22, -0.13, z)
    for k, (x, y, r) in enumerate(((-0.3, -0.16, 30), (-0.22, -0.13, 8))):
        q.add(_tube(), x, y, z + 0.004, rz=r)
        q.label(("БОРЩ", "МЁД")[k], 0, 0, h=0.008, color="#8e1d16", M=place(x, y, z + 0.004, rz=r) @ place(0, 0.05, 0.0275, rz=90, rx=0))
    q.add(zipbag(0.13, 0.17, 3, "ХЛЕБ БОРОДИНСКИЙ\n10 ШТ"), 0.1, -0.13, z + 0.004, rz=12)
    q.add(zipbag(0.12, 0.15, 5, "ЧАЙ С САХАРОМ"), 0.27, -0.09, z + 0.004, rz=-9)
    q.add(ru.leaf("МЕНЮ · ДЕНЬ 5", 0.12, 0.16, 0, 8, 2), 0.38, 0.1, z, rz=-12)
    for p, x, y in (("spoon", -0.05, -0.05), ("mug", 0.38, -0.2)):
        q.stow(p, x, y, z + 0.004, how="velcro")
        q.add(ru.velour(0.05, 0.03), x, y, z)
    q.solid(L, W, 0.06, 0, 0, top - 0.02)
    # a foot rail each side
    for s in (-1, 1):
        q.add(ru.rail(0.7), 0, s * 0.42, 0.012)
    g.add(q, M=M)


def post3(g, M):
    """The post opposite the step: a laptop shelf, a switch panel, the radio."""
    q = Group("post3")
    q.add(ru.switches(0.36, 0.24, 8, "ru-blue", "ПУЛЬТ СВЯЗИ", 8, 3, ["sm:p3:0", "sm:p3:1", "sm:p3:2"], names=["СВЯЗЬ", "ТВ-1", "ЗАПИСЬ"]), -0.1, 0.3, 0.012)
    q.add(ru.keyfield(0.16, 0.24, 3, 5, 12, "ru-green", "СТТС", 0.4), 0.22, 0.3, 0.012)
    ru.shelf(q, 0, -0.12, 0.46, 0.28)
    q.add(gear.laptop("sm:laptop:p3", "ru-sozh", "RSS 2", "Post 3 laptop"), M=place(0, -0.108, 0.17, rx=-90))
    q.add(ru.leaf("СЕАНСЫ СВЯЗИ", 0.13, 0.18, 1, 9, 5), 0.33, 0.02, 0.013, rz=-2)
    q.add(ru.rail(0.36), 0, -0.3, 0.012)
    g.add(q, M=M)


def laptop_arm(g):
    """The laptop on an arm by the third post, where the old one was: (0.55, 0.35, -27.4), looking inboard."""
    M = basis((0.62, 0.22, -27.4), (0, 0, 1), (1, 0.12, 0))
    g.add(gear.laptop("sm:laptop:8", "ru-sud", "RSS 1"), M=M)
    g.add(ru.tile(0.34, 0.24, "alu-bead", 0.01, 0.012, 0.002), M=M @ place(0, 0, -0.012))
    foot = wall("R", -27.4, True) @ place(0, 0.12, 0.012)
    inv = foot.inverted()
    end = M @ Vector((0, 0, -0.05))
    g.add(gear.arm([(0, 0, 0.02), inv @ Vector((1.05, -0.06, -27.3)), inv @ end]), M=foot)
    k = M @ Vector((-0.175, 0.06, 0.011))
    q = wall("R", -27.06, True) @ Vector((0, 0.04, 0.04))
    g.add(connector(0.011), M=wall("R", -27.06, True) @ place(0, 0.04, 0.012))
    g.add(cable([k, k + Vector((0, -0.02, -0.08)), Vector((0.97, -0.08, -27.35)), q + Vector((-0.08, 0, 0)), q], 0.0035, "cable-black", 6, ends=(True, True), tags=["РСЕ-1 ПИТАНИЕ"], res=0.4, turn=10, seed=4))


def clutter_wide(g):
    L_, R_ = lambda z: wall("L", z, True), lambda z: wall("R", z, True)
    O_ = lambda z: wall("O", z, True)
    # over the doors
    g.add(ru.sack(2, "nomex", 1, "БЕЛЬЁ\n№ 4014", "ru-blue-cloth", tied="cord"), M=edge("OL", -28.9, True) @ place(0, 0.02, 0.014))
    g.add(ru.sack(0, "ru-tan", 2, "ГИГИЕНА", tied="cord"), M=edge("OR", -27.05, True) @ place(0, 0, 0.014))
    g.add(ru.sack(1, "ru-orange", 1, "ФОТОАППАРАТУРА", tied="cord"), M=O_(-27.0) @ place(0.1, 0.02, 0.014, rz=8))
    g.add(ru.sack(2, "nomex-green", 0, "ОДЕЖДА\nКОМПЛЕКТ 7", tied="cord"), M=edge("DL", -27.0, True) @ place(0, 0.02, 0.014))
    g.add(ru.sack(0, "nomex", 3, "РАЦИОН № 11\n08.2026", "ru-red-cloth", tied="cord"), M=edge("DR", -29.1, True) @ place(0, 0.02, 0.014))
    g.add(ru.sack(3, "ru-blue-cloth", 0, "САЛФЕТКИ", tied="cord"), M=edge("DR", -29.75, True) @ place(0, 0.02, 0.014))
    # by the port wall forward: headset hook, notes, extinguisher, exp. units
    g.add(ru.extinguisher(), M=L_(-28.875) @ place(0.0, -0.1, 0.012))
    g.add(ru.leaf("ГРАФИК ДЕЖУРСТВ", 0.14, 0.19, 2, 10, 1), M=L_(-26.7) @ place(0.0, 0.12, 0.014, rz=-3))
    g.add(ru.leaf("АВАРИЙНЫЙ ТЕЛЕФОН", 0.12, 0.15, 0, 7, 8), M=L_(-26.55) @ place(0.0, 0.34, 0.014, rz=4))
    g.add(ru.unit(0.24, 0.17, 0.13, "ru-teal", "ПЛАЗМА · БЛОК 2", 4), M=L_(-26.72) @ place(0.02, -0.16, 0.012))
    for k, (side, z, y, n) in enumerate((("L", -26.62, 0.62, 0.7), ("R", -29.3, 0.55, 0.7), ("R", -29.35, -0.32, 0.9))):
        g.add(ru.rail(n), M=wall(side, z, True) @ place(0, y, 0.012))
    g.add(ru.rail(0.5), M=L_(-29.98) @ place(0, 0.1, 0.012, rz=90))
    # a towel and a cloth hanging on the rail, cooling fan
    g.add(ru.fan(), M=O_(-29.6) @ place(0, 0.05, 0.012))
    g.add(ru.wire([(0.06, 0.0, 0.06), (0.2, 0.1, 0.05), (0.4, 0.3, 0.02), (0.55, 0.38, 0.02), (0.62, 0.55, 0.03)], 0.003, "cable-white", (False, False)), M=O_(-29.6) @ place(0, 0.05, 0.012))


# ---------------------------------------------------------------- the narrow compartment
def working_narrow(g):
    u, L = (B + C) / 2, C - B
    H = 1.52
    P = lambda side, a, b: wall(side, (a + b) / 2)
    # port wall, from the front aft
    ru.layout(g, P("L", -22.92, C), 3.12, H, [(0.6, [(0.5, LIN), (0.62, "vent:ru-linen"), (0.4, LIN)]), (0.66, [(0.42, "door:ru-linen:ПРОБЫ"), (0.6, LIN), (0.5, "door:ru-linen:ЗИП 3")]),
                                              (0.8, [(0.7, LIN), (0.42, PEACH), (0.4, LIN)]), (0.5, [(0.42, LIN), (0.7, "door:ru-linen:ДОКУМЕНТЫ"), (0.4, "radiator")]), (0.56, [(0.55, PEACH), (0.55, LIN), (0.42, "door:ru-peach:ВИДЕО")])], 400, 11)
    command_post(g, wall("L", -23.675), 1.5, H)
    ru.layout(g, P("L", B, -24.43), 1.57, H, [(0.76, [(0.5, "radiator"), (0.6, LIN), (0.42, PEACH)]), (0.8, [(0.44, "door:ru-peach:ФИЛЬТРЫ"), (0.62, LIN), (0.46, "vent:ru-peach")])], 430, 12)
    # starboard wall, from the step forward
    ru.layout(g, P("R", B, -23.42), 2.58, H, [(0.7, [(0.44, "door:ru-peach:АККУМУЛЯТОР 5"), (0.6, LIN), (0.48, "vent:ru-linen")]), (0.6, [(0.66, LIN), (0.42, "door:ru-linen:АККУМУЛЯТОР 6"), (0.44, LIN)]),
                                              (0.72, [(0.44, "radiator"), (0.66, PEACH), (0.42, "door:ru-peach:ОПТИКА")]), (0.56, [(0.5, LIN), (0.6, LIN), (0.42, PEACH)])], 440, 13)
    vozdukh(g, wall("R", -23.03), 0.76, H)
    post2(g, wall("R", -22.1), 1.06, H)
    ru.layout(g, P("R", -21.55, C), 1.75, H, [(0.6, [(0.5, PEACH), (0.6, LIN), (0.42, "door:ru-linen:АРУ")]), (0.55, [(0.42, "door:ru-linen:КАБЕЛИ 2"), (0.66, LIN), (0.44, LIN)]), (0.6, [(0.6, LIN), (0.5, "vent:ru-linen"), (0.42, LIN)])], 460, 14)
    # overhead
    ru.layout(g, wall("O", u), L, 1.52, [(1, [(0.76, WHITE), (0.76, WHITE)]) for _ in range(8)], 480, 15)
    for k in range(5):
        for s in (-1, 1):
            g.add(ru.lamp(f"sm:lamp:n{k}{'LR'[s > 0]}", power=28), M=wall("O", B + 0.62 + k * 1.24) @ place(0, s * 0.36, 0.012))
    # deck: the treadmill, then panels
    treadmill(g, wall("D", -25.2), 1.56)
    ru.layout(g, P("D", -24.42, C), 4.62, 1.52, [(1, [(0.5, DECK), (0.52, DECK), (0.5, DECK)]) for _ in range(7)], 500, 16)
    chamfers(g, u, L, False, 60, 520)
    clutter_narrow(g)


@part
def _stick():
    """Hand controller: a boot, a grip with a waist, a button."""
    g = lathe([(0.034, 0), (0.032, 0.006), (0.026, 0.010), (0.027, 0.014), (0.021, 0.018), (0.022, 0.022), (0.013, 0.028), (0.0125, 0.045)], "rubber", 16)
    g.add(lathe([(0.0125, 0.044), (0.0175, 0.05), (0.0165, 0.075), (0.0185, 0.1), (0.0175, 0.12), (0.01, 0.13), (0, 0.131)], "black", 14))
    return g.add(lathe([(0.005, 0.129), (0.005, 0.135), (0, 0.136)], "red-paint", 10))


@part
def _throttle():
    """The other one: a bar across a stem."""
    g = lathe([(0.034, 0), (0.032, 0.006), (0.026, 0.010), (0.027, 0.014), (0.021, 0.018), (0.009, 0.024), (0.0085, 0.075)], "rubber", 16)
    return g.add(lathe([(0.0, -0.035), (0.013, -0.033), (0.0145, -0.01), (0.0135, 0.01), (0.0145, 0.03), (0.0, 0.035)], "black", 12), place(0, 0, 0.08, ry=90))


def command_post(g, M, L, H):
    """The main post: boards of keys and switches, two laptops, the docking television, both hand controllers."""
    q = Group("post")
    top = [(0.5, [(0.52, PEACH)]), (0.5, [(0.52, PEACH)]), (0.5, [(0.52, PEACH)])]
    ru.layout(q, Matrix.Identity(4), L, 0.62, top, 421, 21, y0=0.45)
    ru.layout(q, Matrix.Identity(4), L, 0.90, [(0.75, [(0.44, PEACH), (0.46, "door:ru-peach:БОРТДОКУМЕНТЫ")]), (0.75, [(0.44, PEACH), (0.46, "vent:ru-peach")])], 425, 22, y0=-0.31)
    z = 0.012
    q.add(ru.switches(0.40, 0.23, 1, "ru-blue", "ПУЛЬТ 1 · БОРТОВЫЕ СИСТЕМЫ", 9, 3, ["sm:p1:0", "sm:p1:1", "sm:p1:2", "sm:p1:3"], names=["БВС", "СКВ", "ВЕНТ 1", "ВЕНТ 2"]), -0.5, 0.57, z)
    q.add(ru.keyfield(0.30, 0.23, 6, 5, 2, "ru-green", "ИНПУ · СИГНАЛИЗАЦИЯ", 0.55), 0.0, 0.57, z)
    q.add(ru.switches(0.40, 0.23, 6, "ru-blue", "ПУЛЬТ 2 · ДВИЖЕНИЕ", 9, 3), 0.5, 0.57, z)
    q.add(ru.unit(0.22, 0.11, 0.045, "ru-blue", "ЧАСЫ БОРТОВЫЕ", 2, 0), -0.56, 0.34, z)
    q.screen("ru-clock", 0.17, 0.06, -0.56, 0.33, z + 0.0462)
    q.add(ru.monitor("ru-tv", 0.2, 0.15), 0.0, 0.29, z)
    q.label("КУРС-П · ТВ", 0.0, 0.29 + 0.087, z + 0.0504, h=0.0065, color=ru.INK)
    for i, (t, a, m) in enumerate((("В", -35, "30"), ("А", 40, "60"), ("мм", 10, "980"))):
        ru.gauge(q, 0.42 + i * 0.105, 0.33, z, 0.036, t, a, m)
    # signs that light up when things go wrong
    for i, t in enumerate(("ПОЖАР", "ДАВЛЕНИЕ", "СО₂", "АВАРИЯ")):
        x = -0.215 + i * 0.0
    # desk
    d = 0.32
    y = -0.06
    q.add(ru.tile(L - 0.06, d, "ru-trim", 0.016, 0.02, 0.004), M=place(0, y - 0.016, d / 2 + z, rx=-90))
    for s in (-1, 0, 1):
        P = np.array([(0, 0), (d * 0.9, 0), (0, -0.2)])
        q.add(unique(prism(P, 0.005, "alu", c=0, back=True), "bracket", 0.3), M=place(s * (L / 2 - 0.07), y - 0.016, z) @ basis((0, 0, 0), (0, 0, 1), (0, 1, 0)))
    q.add(ru.rail(L - 0.2, high=0.03), M=place(0, y - 0.008, z + d) )
    for x, page, tag, n in ((-0.4, "ru-sud", "РСЕ 1", 1), (0.36, "ru-sozh", "РСЕ 2", 2)):
        q.add(gear.laptop(f"sm:laptop:p{n}", page, tag, "Command post laptop"), M=place(x, y + 0.002, 0.18, rx=-90))
    for x, f, id, t, name in ((-0.08, _throttle, "rud", "РУД", "Translation controller"), (0.08, _stick, "ruo", "РУО", "Rotation controller")):
        q.add(ru.tile(0.09, 0.09, "ru-blue", 0.02, 0.01, 0.002), M=place(x, y, 0.25, rx=-90))
        q.control(f"sm:{id}", "lever", f(), M=place(x, y + 0.02, 0.25, rx=-90), axis=(1, 0, 0), range=(-20, 20), value=0, spring=0, shape="wrap", at=(0, 0, 0.08), out=(0, -1, 0), along=(1, 0, 0) if id == "rud" else (0, 0, 1), radius=0.015, label=name)
        q.label(t, 0, 0, h=0.01, color=ru.INK, M=place(x, y + 0.0205, 0.288, rx=-90))
    q.add(ru.leaf("БОРТОВАЯ ИНСТРУКЦИЯ", 0.13, 0.18, 1, 10, 0), -0.28, 0.2, z, rz=2)
    q.add(ru.leaf("ТОРУ · КОНТРОЛЬ", 0.12, 0.16, 0, 8, 3), 0.24, 0.24, z, rz=-3)
    # cables from the laptops back to the board
    for k, (x, x1, m) in enumerate(((-0.575, -0.68, "cable-grey"), (0.185, 0.14, "cable-grey"), (0.535, 0.66, "cable-black"))):
        q.add(connector(0.011), x1, 0.12, z)
        q.add(ru.wire([(x, y + 0.012, 0.22), (x + (x1 - x) * 0.5, y + 0.02, 0.27), (x1, y + 0.05, 0.2), (x1, 0.12, 0.12), (x1, 0.12, z + 0.028)], 0.0035, m, tag=f"Ш{k + 3}", seed=k))
    # what the crew stands with
    q.add(ru.rail(1.1), 0, -0.62, z)
    g.add(q, M=M)
    g.add(ru.rail(1.0), M=wall("D", -23.675) @ place(0, -0.36, 0.012))


def vozdukh(g, M, L, H):
    """The carbon dioxide scrubber: three beds in a frame, air hoses, a pump, its valves."""
    q = Group("vozdukh")
    q.add(ru.tile(L - 0.006, H, PEACH), 0, 0, 0)
    z = 0.012
    q.add(ru._case(0.66, 0.92, 0.13, "ru-white"), 0, 0.1, z)
    f = z + 0.13
    q.label("ВОЗДУХ", 0, 0.505, f + 0.0004, h=0.032, color=ru.INK)
    q.label("ОЧИСТКА АТМОСФЕРЫ ОТ СО₂", 0, 0.462, f + 0.0004, h=0.0075, color=ru.INK)
    for i in range(3):
        x = -0.2 + i * 0.2
        q.add(_boiler(0.083, 0.384), x, 0.03, f + 0.02)
        q.label(f"ПП-{i + 1}", 0, 0, h=0.016, color=ru.INK, M=place(x, 0.205, f + 0.1034))
        valve(q, f"sm:vozdukh:v{i}", x, -0.06, f, f"Valve {i + 1}", value=90 if i == 1 else 0)
        q.label(f"КЛАПАН {i + 1}\nОТКР    ЗАКР", x, -0.125, f + 0.0004, h=0.0065, color=ru.INK)
    q.add(ru.switches(0.34, 0.12, 9, "ru-blue", "РЕЖИМ РАБОТЫ", 8, 1, ["sm:vozdukh:s0", "sm:vozdukh:s1"], names=["НАСОС 1", "КЛАПАН 1"]), -0.13, -0.24, f)
    q.add(ru.unit(0.17, 0.12, 0.03, "ru-blue", "ГАЗОАНАЛИЗАТОР", 5, 0), 0.2, -0.24, f)
    q.screen("ru-gas", 0.1, 0.075, 0.2, -0.25, f + 0.0312)
    q.add(ru.radiator(0.6, 0.16, "ru-rust", 455), 0, -0.52, z)
    for s in (-1, 1):
        q.add(ru.hose([(s * 0.2, 0.42, f + 0.03), (s * 0.2, 0.50, f + 0.06), (s * 0.22, 0.6, f + 0.02), (s * 0.24, 0.66, 0.06), (s * 0.24, 0.69, 0.0)], 0.03, "ru-blue-cloth", 0.018, 10))
    g.add(q, M=M)


def post2(g, M, L, H):
    """The second post: experiments, a laptop, television and the radio's handset."""
    q = Group("post2")
    ru.layout(q, Matrix.Identity(4), L, H, [(1, [(0.6, PEACH), (0.42, PEACH), (0.5, "door:ru-peach:АППАРАТУРА")])], 471, 31)
    z = 0.012
    q.add(ru.switches(0.32, 0.28, 13, "ru-blue", "ПУЛЬТ 3 · ЭНЕРГОПИТАНИЕ", 7, 4, ["sm:p2:0", "sm:p2:1", "sm:p2:2"], names=["ПИТАН 1", "ПИТАН 2", "РЕЗЕРВ"]), -0.29, 0.5, z)
    q.add(ru.keyfield(0.2, 0.28, 4, 6, 17, "ru-green", "СИСТЕМА «СИГНАЛ»", 0.45), 0.0, 0.5, z)
    q.add(ru.monitor("ru-plot", 0.18, 0.115), 0.31, 0.53, z)
    for i, (t, a, m) in enumerate((("В", 20, "30"), ("°С", -30, "40"))):
        ru.gauge(q, 0.25 + i * 0.12, 0.39, z, 0.036, t, a, m)
    ru.shelf(q, -0.12, -0.06, 0.5, 0.29)
    q.add(gear.laptop("sm:laptop:p4", "ru-sozh", "РСЕ 3", "Second post laptop"), M=place(-0.12, -0.058, 0.17, rx=-90))
    q.add(handset(), 0.33, 0.12, z)
    q.add(ru.unit(0.2, 0.15, 0.1, "ru-teal", "СТТС · БЛОК А", 8, 3), 0.36, -0.12, z)
    q.add(ru.rail(0.7), 0, -0.24, z)
    q.add(connector(0.011), 0.18, 0.06, z)
    q.add(ru.wire([(0.055, -0.045, 0.2), (0.12, -0.03, 0.24), (0.18, 0.02, 0.16), (0.18, 0.06, z + 0.09), (0.18, 0.06, z + 0.028)], 0.0035, "cable-black", tag="Ш7", seed=9))
    g.add(q, M=M)


@part
def _handset():
    g = prism(rect(0.1, 0.15, 0.012, 2), 0.03, "black", c=0.004)
    g.add(prism(rect(0.056, 0.105, 0.018, 3), 0.034, "plastic-black", c=0.006, z=0.03))
    for i in range(5):
        g.add(prism(rect(0.034, 0.0022), 0.0004, "void", c=0, side=False), place(0, 0.034 - i * 0.006, 0.0642))
    return g


@part
def _curl(L=0.36, r=0.011):
    """Coiled lead hanging in a bow."""
    t = np.linspace(0, 1, 260)
    a = t * 2 * math.pi * 26
    x = L * (t - 0.5)
    y = -0.13 * (1 - (2 * t - 1) ** 2)
    return tube(np.stack([x, y + r * np.cos(a), 0.02 + r * np.sin(a)], 1).tolist(), 0.0022, "cable-black", 5, smooth=False)


def handset():
    """The radio's microphone on its hook, with a curled lead."""
    g = Group("handset")
    g.add(_handset())
    g.label("СВЯЗЬ", 0, -0.066, 0.0304, h=0.007, color=ru.PALE)
    q = place(0.02, -0.075, 0.02, rz=-62)
    g.add(_curl(0.2, 0.009), M=q @ place(0.1, 0, 0))
    g.add(connector(0.011), M=q @ place(0.2, 0, -0.02))
    return g


def treadmill(g, M, L):
    """БД-2 let into the deck: a belt of slats, rails, the harness, its control box."""
    q = Group("treadmill")
    W, bw, bl = 1.52, 0.44, 1.24
    q.add(unique(prism(rect(L - 0.006, W, 0.004, 1), 0.012, DECK, c=0.002, holes=[rect(bl + 0.02, bw + 0.02, 0.02, 3)], hole_depth=0.05), "deck", 0.9))
    q.add(_belt(bl, bw), 0, 0, -0.012)
    for s in (-1, 1):
        q.add(ru.tile(bl + 0.1, 0.06, "black", 0.022, 0.01, 0.004), 0, s * (bw / 2 + 0.04), 0.012)
        q.label("БД-2 · БЕГОВАЯ ДОРОЖКА", s * 0.3, s * (bw / 2 + 0.04), 0.0344, h=0.013, color=ru.PALE, rz=0)
        q.label("НЕ СТОЯТЬ НА ДВИЖУЩЕМСЯ ПОЛОТНЕ", -s * 0.25, s * (bw / 2 + 0.04), 0.0344, h=0.0065, color="#e0a020")
        q.add(ru.rail(0.9), 0, s * 0.52, 0.012)
        # tethers of the harness: from a pulley on the frame up to the bar on the wall
        q.add(_pulley(), 0.1, s * (bw / 2 + 0.04), 0.034)
    q.add(ru.unit(0.2, 0.14, 0.05, "ru-blue", "БД-2 ПУЛЬТ", 6, 2), 0.63, 0.55, 0.012)
    q.screen("ru-list", 0.1, 0.0417, 0.63, 0.55, 0.0632)
    g.add(q, M=M)
    # the harness, folded and strapped to the port wall above
    h = g_at(g, wall("L", -25.1) @ place(0, -0.1, 0.014))
    for x, a in ((-0.07, 8), (0.07, -8)):
        h.add(unique(strap([(x, 0.2, 0.02), (x * 1.5, 0.1, 0.045), (x * 1.6, -0.05, 0.05), (x * 1.2, -0.2, 0.03)], 0.05, (0, 0.2, 1), "webbing-blue", 0.004), "strap", 0.6))
    h.add(ru.padded(0.42, 0.11, "nomex-blue", 2, 0.02), 0, -0.2, 0.02)
    h.add(ru.tile(0.06, 0.05, "steel", 0.008, 0.008, 0.002), 0, -0.2, 0.05)
    h.add(ru.cord((-0.28, 0.02, 0.0), (0.28, -0.02, 0.0), 0.07))


@part(res=0.9)
def _belt(L, W):
    n = int(L / 0.031)
    g = prism(rect(L, W), 0.001, "void", c=0, side=False)
    for i in range(n):
        g.add(prism(rect(L / n - 0.003, W, 0.002, 1), 0.012, "alu-cast", c=0.002), place(-L / 2 + (i + 0.5) * L / n, 0, 0.001))
    return g


@part
def _pulley():
    g = prism(rect(0.05, 0.04, 0.008, 2), 0.012, "steel", c=0.002)
    return g.add(lathe([(0.018, -0.008), (0.013, -0.003), (0.013, 0.003), (0.018, 0.008)], "ru-orange", 14), place(0, 0, 0.026, rx=90))


def clutter_narrow(g):
    L_, R_, O_, D_ = (lambda z, s=s: wall(s, z) for s in "LROD")
    # posts across the walls that everything hangs on
    for side, z, y, L in (("L", -21.35, 0.5, 2.7), ("R", -24.7, 0.45, 2.3), ("R", -20.7, 0.46, 1.5), ("L", -25.2, 0.5, 1.3)):
        g.add(ru.post(L, "alu", 3 if L > 2 else 2), M=wall(side, z) @ place(0, y, 0.012))
    # port, from the front: experiment rack in blue boxes
    M = L_(-20.55)
    a = ru.unit(0.26, 0.2, 0.16, "ru-teal", "МАТРЁШКА-Р", 11, 4)
    b = ru.unit(0.2, 0.26, 0.14, "ru-teal", "ТИПОЛОГИЯ", 12, 3)
    c = ru.unit(0.28, 0.13, 0.12, "ru-teal", "РАСТЕНИЯ-2", 13, 4)
    g.add(a, M=M @ place(-0.18, 0.2, 0.014))
    g.add(b, M=M @ place(0.1, 0.17, 0.014))
    g.add(c, M=M @ place(-0.12, -0.03, 0.014))
    for k, (p, s, q, t, m) in enumerate(((a, (-0.18, 0.2, 0.014), c, (-0.12, -0.03, 0.014), "cable-white"), (b, (0.1, 0.17, 0.014), c, (-0.12, -0.03, 0.014), "cable-grey"))):
        for i in range(2):
            u, v = Vector(p.plugs[i + 1]) + Vector(s), Vector(q.plugs[i * 2 + (k == 1)]) + Vector(t)
            g.add(ru.wire([u, u + Vector((0, -0.01, 0.06)), (u + v) / 2 + Vector((0.12 - 0.2 * (k == 0), -0.04, 0.12)), v + Vector((0, 0, 0.06)), v], 0.0045 - 0.001 * i, m, seed=20 + k * 2 + i), M=M)
    g.add(ru.leaf("ЭКСПЕРИМЕНТ · ШАГИ", 0.14, 0.19, 1, 10, 2), M=L_(-21.05) @ place(0, 0.12, 0.014, rz=-2))
    g.add(ru.leaf("ОПИСЬ УКЛАДКИ", 0.13, 0.18, 2, 9, 6), M=L_(-21.24) @ place(0, 0.09, 0.014, rz=3))
    g.add(ru.books(7, 3), M=L_(-21.75) @ place(0.0, 0.08, 0.014))
    g.add(ru.camera(1.0), M=L_(-22.25) @ place(0, 0.18, 0.012, rz=4))
    g.add(ru.camera(1.5), M=L_(-22.5) @ place(0, 0.02, 0.012, rz=-6))
    g.add(ru.extinguisher(), M=L_(-20.02) @ place(0, 0.1, 0.012))
    g.add(ru.mask_box(), M=L_(-20.1) @ place(0, -0.42, 0.012))
    # starboard aft: the cameras' corner, bags
    for k, (z, y, l) in enumerate(((-25.55, 0.24, 1.6), (-25.3, 0.1, 1.0), (-25.02, 0.26, 1.3), (-24.75, 0.08, 1.9))):
        g.add(ru.camera(l), M=R_(z) @ place(0, y, 0.012, rz=(k * 31) % 14 - 7))
    g.add(ru.sack(0, "ru-orange", 0, "ЛИНЗЫ", tied="cord"), M=R_(-24.15) @ place(0, 0.1, 0.014, rz=-3))
    g.add(ru.sack(2, "nomex", 1, "МЕШОК № 22\nФИЛЬТРЫ ПФ", "ru-blue-cloth", tied="cord"), M=edge("DR", -25.3) @ place(0, 0.02, 0.014))
    g.add(ru.sack(1, "nomex-green", 1, "КИНО", tied="cord"), M=edge("DR", -24.55) @ place(0, 0.02, 0.014))
    g.add(ru.sack(3, "nomex", 0, "СМЕННЫЕ КАССЕТЫ", "ru-red-cloth", tied="cord"), M=edge("DL", -21.5) @ place(0, 0.02, 0.014))
    g.add(ru.sack(2, "ru-tan", 0, "ИНСТРУМЕНТ\nУКЛАДКА 7", "black-anod", tied="cord"), M=edge("DL", -20.5) @ place(0, 0.02, 0.014))
    g.add(ru.unit(0.16, 0.12, 0.08, "black", "АДАПТЕР 28 В", 15, 3), M=R_(-21.2) @ place(0, 0.12, 0.012))
    g.add(ru.leaf("ПЕРЕЧЕНЬ РАБОТ", 0.14, 0.19, 0, 10, 7), M=R_(-20.92) @ place(0, 0.14, 0.014, rz=2))
    g.add(ru.net_pocket(0.44, 0.3, 9), M=R_(-20.4) @ place(0, 0.05, 0.014))
    g.add(coil(0.1, 5, 0.004, "cable-black", 3), M=R_(-20.05) @ place(0, 0.3, 0.02))
    # the vacuum cleaner on the deck by the starboard wall, its hose in loops
    g.add(vacuum(), M=D_(-20.75) @ place(0, 0.44, 0.012))
    # portable lamp and fan over the post, dosimeter, notes
    g.add(ru.fan(), M=O_(-22.3) @ place(0, 0.0, 0.012))
    g.add(ru.leaf("КОНТРОЛЬНЫЙ ЛИСТ", 0.14, 0.2, 2, 10, 5), M=O_(-24.3) @ place(0, 0.0, 0.014, rz=92))
    g.add(ru.leaf("СХЕМА УКЛАДКИ", 0.14, 0.2, 1, 10, 0), M=O_(-24.12) @ place(0, 0.02, 0.014, rz=88))
    g.add(ru.patch("ВОСТОК", "61", 0.045), M=O_(-21.4) @ place(0, 0.02, 0.013, rz=90))
    for z in (-21.0, -22.4):
        g.add(ru.rail(0.7), M=D_(z) @ place(0, -0.28 if z > -22 else 0.4, 0.012))
    for z in (-20.7, -23.1, -25.4):
        g.add(ru.rail(0.6), M=O_(z) @ place(0, 0.0, 0.012))
    for prop, side, z, y, how in (("torch", "L", -21.0, 0.4, "velcro"), ("camera", "R", -24.4, 0.35, "clip"), ("pen", "L", -22.72, 0.3, "clip"), ("notebook", "L", -21.5, -0.1, "velcro"), ("driver", "R", -21.4, -0.1, "clip")):
        g.stow(prop, how=how, M=wall(side, z) @ place(0, y, 0.016))
        g.add(ru.velour(0.05, 0.04), M=wall(side, z) @ place(0, y, 0.012))


@part
def _vac():
    g = lathe([(0, -0.17), (0.06, -0.17), (0.075, -0.16), (0.075, 0.08), (0.079, 0.082), (0.079, 0.1), (0.075, 0.102), (0.07, 0.16), (0.035, 0.18), (0.03, 0.2)], "ru-lime", 20)
    g = g.moved(place(0, 0, 0.09, ry=90))
    g.add(prism(rect(0.12, 0.03, 0.01, 2), 0.02, "black", c=0.004), place(-0.02, 0, 0.16))
    for x in (-0.1, 0.04):
        g.add(lathe([(0.077, -0.013), (0.0785, 0), (0.077, 0.013)], "webbing-black", 18), place(x, 0, 0.09, ry=90))
    return g


def vacuum():
    g = Group("vacuum")
    g.add(_vac())
    g.label("ПЫЛЕСОС", -0.02, 0, 0.1804, h=0.013, color=ru.PALE)
    a = np.linspace(0, 1, 40)
    P = [(0.2, 0, 0.09)] + [(0.30 + 0.13 * math.sin(t * 4.4 * math.pi) + 0.05 * t, 0.02 - 0.12 + 0.12 * math.cos(t * 4.4 * math.pi), 0.09 - 0.05 * min(1, t * 6) + 0.045 * t) for t in np.linspace(0.02, 1, 30)]
    g.add(ru.hose(P, 0.017, "black", 0.011, 7, (True, True), 0.02))
    e = Vector(P[-1])
    g.solid(0.4, 0.17, 0.17)
    return g


# ---------------------------------------------------------------- the step, both ends
def step(g):
    big, small = octagon(1.35, 1.2, -0.1), octagon(1.0, 1.0, 0.0)
    for i in range(8):
        j = (i + 1) % 8
        g.add(unique(skin([(*big[i], STEP), (*big[j], STEP), (*small[j], B), (*small[i], B)], DECK if i in (7, 0, 6) else LIN if i % 2 else WHITE), "step", 0.8))
    hoop(g, 1.35, 1.2, -0.1, STEP, 0.02, 0.03)
    hoop(g, 1.0, 1.0, 0.0, B, 0.02, 0.03)
    # frames of the slanted panels on both sides and above: number, locks, sign
    for i, s in ((1, 1), (5, -1)):
        a, b = Vector((*big[i], STEP)), Vector((*big[(i + 1) % 8], STEP))
        c, d = Vector((*small[(i + 1) % 8], B)), Vector((*small[i], B))
        o = (a + b + c + d) / 4
        up = Vector((0, 1, 0))
        n = (b - a).cross(c - b).normalized()
        if n.dot(Vector((0, 0, o.z)) - o) < 0:
            n = -n
        M = basis(o, up.cross(n), up)
        q = g_at(g, M)
        for y in (0.6, 0.2, -0.25, -0.62):
            for x in (-0.17, 0.17):
                q.add(ru.lock(), x, y, 0.0)
        ru.number(q, 330 + i, 0.02, 0.5, 0.0)
        q.add(ru.rail(0.6), 0, -0.02, 0.0, rz=90)
        q.add(ru.leaf(("ПАМЯТКА ЭКИПАЖУ", "ЗОНА ОТДЫХА")[s > 0], 0.13, 0.18, 1, 9, 4), 0.12, 0.33, 0.001, rz=s * 3)
        q.label("ОСТОРОЖНО, СТУПЕНЬ", 0, 0.72, 0.001, style="caution", h=0.012, w=0.27, hh=0.04)


def seams(g):
    # behind the joints of panels that are not cut from one sheet
    for s in "LROD":
        g.add(ru.tile(C - B, 1.56, DARK, 0.001, 0, 0), M=wall(s, (B + C) / 2) @ place(0, 0, -0.075), res=0.15)
    for s, zs in (("L", (-27.87, -28.63, -29.12, -29.98)), ("R", (-27.87, -28.63)), ("D", (-30.1, -29.3, -27.15))):
        for z in zs:
            g.add(ru.tile(0.12, 2.22 if s == "D" else 1.92, DARK, 0.001, 0, 0), M=wall(s, z, True) @ place(0, 0, -0.004), res=0.3)
    for w, h, cy, a, b in ((1.35, 1.2, -0.1, A, STEP), (1.0, 1.0, 0.0, B, C)):
        for x, y in octagon(w + 0.004, h + 0.004, cy):
            ru.seam(g, x, y, a, b)
        sleeve(g, w, h, cy, a - 0.05, b + 0.05)


def aft(g):
    """The end wall with the way to the Progress: portraits and flags over it, bags in the chamber behind."""
    M = basis((0, 0, A), (1, 0, 0), (0, 1, 0))
    r = 0.6
    P = np.array(octagon(1.45, 1.30, -0.1))
    g.add(unique(prism(P, 0.004, LIN, c=0, side=False, z=-0.004, holes=[circle(r + 0.06, 48)], hole_depth=0), "end", 0.9), M=M)
    q = g_at(g, M)
    q.add(ru._collar(r, 0.05, "ru-white"))
    for i in range(8):
        a = math.radians(i * 45 + 22.5)
        q.add(ru._catch(), math.cos(a) * (r + 0.092), math.sin(a) * (r + 0.092), 0.012, rz=i * 45 - 67.5)
    for k in range(4):
        a = math.radians(k * 90 + 45)
        n = Vector((math.cos(a), math.sin(a), 0))
        s = Vector((-n.y, n.x, 0))
        q.handhold(n * (r + 0.03) - s * 0.16 + Vector((0, 0, 0.05)), n * (r + 0.03) + s * 0.16 + Vector((0, 0, 0.05)), 0.014, -n * 0.7 + Vector((0, 0, 0.7)), "edge")
    # over it: five portraits, flags
    for i in range(5):
        q.add(ru.framed(i), -0.34 + i * 0.17, 0.935, 0.0, rz=(-1, 0.5, 0, -0.5, 1)[i])
    q.add(ru.flag(0.15, 0.09), 0, 0.785, 0.0)
    for s in (-1, 1):
        q.add(ru.patch(("СЕЛИГЕР", "ВЕГА")[s > 0], ("71", "73")[s > 0], 0.042, ("ru-red-cloth", "nomex-green")[s > 0]), s * 0.15, 0.785, 0.0, rz=s * -3)
    for s in (-1, 1):
        q.add(ru.closeout(0.36, 0.52, PEACH, 340 + s, 3 + s), s * 0.98, 0.45, 0)
        q.add(ru.closeout(0.36, 0.42, LIN, 344 + s, 5 + s), s * 0.98, -0.08, 0)
        q.add(ru.vent(0.36, 0.38, PEACH, 348 + s), s * 0.98, -0.55, 0)
        q.add(ru.rail(0.46), s * 0.85, 0.62 if s < 0 else 0.6, 0.0, rz=s * -50)
    q.add(ru.switches(0.26, 0.2, 21, "ru-blue", "СТЫК · АО", 5, 2), 0.98, 0.5, 0.012)
    q.add(ru.leaf("РАЗГРУЗКА ТГК", 0.14, 0.19, 1, 10, 3), -0.98, 0.46, 0.0135, rz=-2)
    for i, (x, y, t) in enumerate(((-0.64, 0.86, "ВОСХОД"), (0.64, 0.86, "ЗАРЯ"), (0.78, 0.8, "КРУИЗ"))):
        q.add(ru.patch(t, str(60 + i * 7), 0.042, ("ru-blue-cloth", "ru-red-cloth", "nomex-green")[i]), x, y, 0.0)
    q.label("ВЫХОД В ТГК «ПРОГРЕСС»", 0, -0.735, 0.0005, style="sign", h=0.022)
    # the chamber
    L = 1.4
    g.add(ru.throat(0.65, L, LIN, rim=False), M=M, res=0.8)
    g.add(lathe([(r + ru.BORE, -ru.LIP - 0.002), (0.66, -ru.LIP - 0.002)], LIN, 48), M=M)  # the step from the hatchway out to the chamber's wall
    e = basis((0, 0, A - L), (1, 0, 0), (0, 1, 0))
    g.add(ru.round_plate(1.36, 1.36, 0.42, LIN), M=e)
    g.add(ru.port("port:sm-aft", "", 0.42, "ru-white"), M=e)
    around = lambda z, a, off=0.0: basis((math.sin(math.radians(a)) * (0.65 - off), -math.cos(math.radians(a)) * (0.65 - off), z), (0, 0, 1), (math.cos(math.radians(a)), math.sin(math.radians(a)), 0))
    for k, (z, a, s, m, t, p) in enumerate(((-30.78, 20, 0, "nomex", "ОТХОДЫ № 3", "ru-blue-cloth"), (-31.25, -15, 1, "ru-blue-cloth", "ТГК · УДАЛИТЬ", "webbing"), (-30.75, -55, 1, "ru-orange", "УКЛАДКА 9", "webbing-black"),
                                             (-31.2, 60, 0, "nomex", "ЭДВ ПУСТЫЕ", "ru-blue-cloth"), (-30.8, 100, 3, "nomex-green", "ФИЛЬТРЫ", "webbing-black"), (-30.85, -110, 3, "nomex", "БЕЛЬЁ", "ru-red-cloth"))):
        g.add(ru.sack(s, m, k, t, p, tied=True), M=around(z, a, 0.012))
    g.add(ru.lamp("sm:lamp:aft", 0.36, power=25), M=around(-31.05, 180, 0.03))
    g.add(ru.hose([(0.465, 0.363, -31.788), (0.46, 0.358, -31.4), (0.45, 0.35, -30.9), (0.432, 0.33, -30.42), (0.47, 0.335, -30.27), (0.60, 0.34, -30.235), (0.76, 0.33, -30.25), (0.94, 0.22, -30.31), (0.98, 0.16, -30.39)], 0.045))


@part(res=0.6)
def frame_plate():
    """The bulkhead between the working and the transfer compartment: a wide rounded opening, one face to each side."""
    o, h = rect(2.5, 2.5, 0.0, 1), rect(1.64, 1.64, 0.34, 6)
    g = prism(o, 0.001, "ru-moss", c=0, side=False, holes=[h], hole_depth=0.05)
    return g.add(prism(o, 0.001, "ru-linen", c=0, side=False, holes=[h], hole_depth=0), place(0, 0, -0.049, ry=180))


@part
def frame_trim():
    g = prism(rect(1.76, 1.76, 0.40, 7), 0.02, "ru-trim", c=0.006, holes=[rect(1.62, 1.62, 0.33, 7)], hole_depth=0.03)
    return g


@part(res=0.2)
def drum_shell(L):
    """What shows in the joints between the cloth panels, and the bright rib in the middle."""
    g = lathe([(RB + 0.004, L / 2), (RB + 0.004, -L / 2)], "ru-deck", 40)
    return g


def transfer(g):
    """The ball: Poisk overhead and Nauka under foot, both shut, and the hatch to Zarya."""
    z0, z1 = C + 0.05, D
    g.add(frame_plate(), M=Matrix.Translation((0, 0, C + 0.05)))
    g.add(frame_trim(), M=Matrix.Translation((0, 0, C + 0.05)))
    back = Matrix.Translation((0, 0, C)) @ euler(0, 180, 0)
    g.add(frame_trim(), M=back)
    q = g_at(g, back)  # looking forward from the working compartment
    q.label("ПЕРЕХОДНОЙ ОТСЕК", 0, 0.925, 0.0005, h=0.028, color=ru.INK)
    q.label("ВЫХОД", 0.62, 0.925, 0.0005, style="sign", h=0.028)
    q.add(ru.switches(0.2, 0.1, 25, "ru-blue", "СВЕТ ПхО", 4, 1), -0.62, 0.93, 0.0)
    L = z1 - z0
    m = (z0 + z1) / 2
    g.add(drum_shell(L), M=Matrix.Translation((0, 0, m)))
    # the drum: panels between the two necks
    for k, (a, b) in enumerate(((32, 62), (62, 92), (92, 121), (121, 149))):
        for s in (-1, 1):
            for j in (0, 1):
                a0, a1 = (a, b) if s > 0 else (-b, -a)
                g.add(ru.arc(RB, a0 + 0.3, a1 - 0.3, round(L / 2 - 0.008, 3), "ru-moss", 0.008, 0), M=Matrix.Translation((0, 0, z0 + (j + 0.5) * L / 2)))
    for s in (-1, 1):   # floor and ceiling round the necks
        P = prism(rect(L, 1.32, 0, 1), 0.001, "ru-moss", c=0, side=False, holes=[circle(0.5, 36)], hole_depth=0)
        N = st.wall("D" if s < 0 else "O", m, w=1.0, h=1.03)
        g.add(unique(P, "deck", 0.8), M=N)
        g.add(ru.port("port:sm-nauka" if s < 0 else "port:sm-poisk", "", 0.42, "ru-white", cloth=True), M=st.wall("D" if s < 0 else "O", m, w=1.0, h=1.025))
        q = g_at(g, N)
        for sx in (-1, 1):
            q.label("НАУКА" if s < 0 else "ПОИСК", sx * 0.72, 0, 0.0015, h=0.035, color=ru.PALE, rz=90 * sx)
            q.add(ru.rail(0.5), 0, sx * 0.61, 0.001)
    # forward: the hatch to Zarya, the tunnel
    M = basis((0, 0, D), (-1, 0, 0), (0, 1, 0))
    g.add(ru.round_plate(2.5, 2.5, 0.45, "ru-moss"), M=M)
    ru.hatch(g, "hatch:sm-fwd", M, 0.45, label="Zvezda forward", to="", cloth=True, back="ПхО — ФГБ")
    g_at(g, M).label("ФГБ «ЗАРЯ»", 0, 0.72, 0.0005, h=0.03, color=ru.PALE)
    g.add(ru.throat(0.45, E - D, "ru-white"), M=M, res=0.8)
    q = g_at(g, M)
    for s in (-1, 1):
        q.add(ru.closeout(0.34, 0.42, PEACH, 604 + s, 8 + s, 0), s * 0.86, 0.28, 0) if s > 0 else None
        q.add(ru.rail(0.5), s * 0.66, -0.36, 0.0, rz=s * 62)
    q.add(ru.switches(0.24, 0.2, 27, "ru-green", "ВЕНТИЛЯЦИЯ", 5, 2), 0.86, 0.3, 0.012)
    q.label("ДЕРЖАТЬ ПРОХОД СВОБОДНЫМ", 0, -0.735, 0.0005, style="caution", h=0.016, w=0.44, hh=0.05)
    # its light, and what is stowed round it
    for k, a in enumerate((135, -135)):
        r = math.radians(a)
        g.add(ru.lamp(f"sm:lamp:t{k}", 0.42, power=21), M=basis((math.sin(r) * 1.17, -math.cos(r) * 1.17, m + (0.1 if k else -0.1)), (0, 0, 1), Vector((-math.sin(r), math.cos(r), 0)).cross(Vector((0, 0, 1)))))
    hung = lambda a, z, off=0.02: basis((math.sin(math.radians(a)) * (RB - off), -math.cos(math.radians(a)) * (RB - off), z), (0, 0, -1 if a < 0 else 1), Vector((-math.sin(math.radians(a)), math.cos(math.radians(a)), 0)).cross(Vector((0, 0, -1 if a < 0 else 1))))
    for k, (a, z, s, mat, t, p) in enumerate(((-88, -19.35, 0, "nomex", "СКАФАНДР · ЗИП", "ru-blue-cloth"), (-52, -19.1, 2, "ru-tan", "УКЛАДКА ВКД", "webbing-black"), (80, -19.4, 1, "nomex-green", "АВАРИЙНЫЙ ЗАПАС", "webbing"), (50, -19.2, 0, "nomex", "ШЛАНГИ\n№ 118", "ru-red-cloth"))):
        g.add(ru.sack(s, mat, k, t, p, tied="cord"), M=hung(a, z, 0.03))
    g.add(ru.mask_box(), M=hung(114, -19.42, 0.05))
    g.add(ru.tank("ЭДВ № 0874\nТЕХНИЧЕСКАЯ ВОДА"), M=hung(-60, -18.42, 0.07))
    g.add(ru.extinguisher(), M=hung(-108, -18.72, 0.05))
    g.lamp(0.6, 0.6, M=basis((0, 0, E), (-1, 0, 0), (0, 1, 0)), power=1.6, color=(1, 0.97, 0.9))
    # pipes round the drum with their valves, gauges, a net, papers, elastic
    ring = lambda a0, a1, z, r=RB - 0.028: [(math.sin(math.radians(a)) * r, -math.cos(math.radians(a)) * r, z) for a in np.linspace(a0, a1, 14)]
    for k, (a0, a1, z, mt, rr) in enumerate(((36, 146, -19.68, "ru-tube", 0.011), (36, 146, -19.64, "steel", 0.007), (-146, -36, -19.68, "ru-tube", 0.011), (-146, -70, -18.06, "yellow-paint", 0.013), (40, 56, -18.06, "yellow-paint", 0.013))):
        g.add(unique(tube(ring(a0, a1, z), rr, mt, 8, smooth=False), "tube", 0.5))
        for a in (a0, (a0 + a1) / 2, a1):
            g.add(ru.tile(0.045, 0.034, "black", 0.044, 0.004, 0.002), M=hung(a, z, 0.004) @ place(0, 0, 0))
    for k, (a, z) in enumerate(((44, -19.6), (-40, -19.6), (-128, -19.55))):
        M_ = hung(a, z, 0.02)
        q = g_at(g, M_)
        q.add(ru.tile(0.12, 0.12, "ru-trim", 0.012, 0.01, 0.003))
        valve(q, f"sm:pho:v{k}", 0, 0.0, 0.012, ("Pressure valve", "Oxygen feed", "Vent valve")[k])
        q.label(("КЛАПАН КВД-1", "ПОДАЧА О₂", "КЛАПАН ДРЕНАЖА")[k], 0, -0.052, 0.0125, h=0.0065, color=ru.INK)
    q = g_at(g, hung(-100, -19.45, 0.02))
    q.add(ru.tile(0.26, 0.2, "ru-blue", 0.014, 0.012, 0.003))
    ru.gauge(q, -0.06, 0.02, 0.014, 0.046, "мм рт. ст.", 15, "960")
    ru.gauge(q, 0.065, 0.02, 0.014, 0.034, "кгс/см²", -40, "2")
    q.label("МАНОВАКУУММЕТР", 0, -0.07, 0.0145, h=0.0085, color=ru.INK)
    g.add(ru.leaf("ОТКРЫТИЕ ЛЮКА ПхО–ФГБ", 0.14, 0.19, 1, 10, 8), M=hung(-126, -19.2, 0.022))
    g.add(ru.leaf("ВЫХОД · ЦИКЛОГРАММА", 0.13, 0.18, 2, 9, 4), M=hung(-124, -18.98, 0.022))
    g.add(net(0.46, 0.3, 0.1, 0.07, 0.0016, "webbing-black", 2), M=hung(-70, -19.32, 0.02) @ place(0, 0.38, 0))
    for k, (x, y, w, h, m_) in enumerate(((-0.12, 0.0, 0.16, 0.2, "nomex-green"), (0.05, 0.02, 0.14, 0.17, "print-light"), (0.16, -0.03, 0.1, 0.2, "ru-orange"))):
        g.add(ru.tile(w, h, m_, 0.075, 0.012, 0.01), M=hung(-70, -19.32, 0.02) @ place(x, 0.38 + y, 0, rz=k * 7 - 6))
    g.add(coil(0.1, 6, 0.0055, "ru-ochre", 7), M=hung(118, -19.05, 0.02))
    g.add(ru.headset(), M=hung(-140, -18.75, 0.02))


# ---------------------------------------------------------------- what runs the length of it
def runs(g):
    # the air hose from Zarya: out of the wall beside the hatch (nothing may lie in a hatchway that shuts), along the port edge of the overhead,
    # into the wide compartment
    P = [(-0.74, 0.62, D - 0.03), (-0.74, 0.62, D - 0.10), (-0.72, 0.63, D - 0.4), (-0.67, 0.64, -18.9), (-0.66, 0.66, -19.6), (-0.66, 0.68, -20.2), (-0.74, 0.76, -20.8), (-0.76, 0.78, -22.0), (-0.75, 0.77, -23.4), (-0.76, 0.78, -24.8), (-0.74, 0.76, -25.7), (-0.84, 0.78, -26.3), (-1.02, 0.84, -26.8), (-1.1, 0.87, -27.0)]
    g.add(ru.hose(P, 0.055, pitch=0.05, ends=(False, True)))
    g.add(ru.wall_flange(0.055), M=basis((-0.74, 0.62, D), (-1, 0, 0), (0, 1, 0)))
    for z in (-20.8, -22.0, -23.4, -24.8):
        k = [p for p in P if p[2] == z][0]
        g.add(ru.hoop(0.055), M=Matrix.Translation(k))
    # bundles of cables along the starboard edge of the overhead, tied to the rails, and along the port deck edge
    R = rng(5)
    for k in range(4):
        x = 0.72 + 0.022 * (k % 2)
        y = 0.735 + 0.017 * k
        pts = [(1.02, 0.55 + 0.03 * k, -26.6 - 0.05 * k), (0.86, 0.72, -26.2)] + [(x + R.uniform(-0.012, 0.012), y + R.uniform(-0.012, 0.008), z) for z in np.arange(-25.7, -20.3, 0.6)] + [(0.70, 0.64, -19.95), (0.72, 0.70, -19.5), (0.80, 0.66 - 0.03 * k, -18.9), (0.93, 0.62 - 0.05 * k, -18.6), (0.985, 0.60 - 0.05 * k, -18.58)]
        g.add(cable(pts, (0.007, 0.0045, 0.006, 0.0035)[k], ("cable-grey", "cable-black", "cable-white", "cable-blue")[k], 6, ends=(True, True), tags=[f"Ш{R.randint(10, 99)}-{k}"], seed=k, res=0.35, turn=12))
    for k in range(3):
        pts = [(-0.93, -0.62 - 0.02 * k, -19.98)] + [(-0.90 + R.uniform(-0.012, 0.012), -0.68 + R.uniform(-0.01, 0.01) - 0.018 * k, z) for z in np.arange(-20.2, -23.0, -0.55)] + [(-0.955, -0.60 - 0.03 * k, -23.15)]
        g.add(cable(pts, (0.005, 0.0038, 0.0045)[k], ("cable-white", "cable-black", "cable-grey")[k], 6, ends=(True, True), seed=20 + k, res=0.35, turn=12))


def case(text, mat):
    """A hard case with ribs and two catches, a strap over it."""
    g = Group("case")
    g.add(_case(mat))
    for x in (-0.12, 0.12):
        g.add(ru.lock(), x, -0.128, 0.13, rx=90)
    g.add(ru.tile(0.2, 0.05, "paper", 0.0008, 0, 0), 0, 0.02, 0.2125)
    g.label(text, 0, 0.02, 0.2138, h=0.0095, color=ru.INK, w=0.19)
    g.add(ru.lashing([(0.15, -0.2, 0), (0.15, -0.138, 0.05), (0.15, -0.13, 0.205), (0.15, 0.13, 0.217), (0.15, 0.138, 0.05), (0.15, 0.2, 0)], "webbing"))
    g.solid(0.4, 0.26, 0.21)
    return g


@part
def _case(mat):
    g = prism(rect(0.4, 0.26, 0.03, 3), 0.21, mat, c=0.012)
    for x in (-0.165, -0.06, 0.06, 0.165):
        g.add(prism(rect(0.022, 0.268, 0.004, 1), 0.195, mat, c=0.003), place(x, 0, 0.0))
    g.add(prism(rect(0.404, 0.264, 0.03, 3), 0.008, "steel-dark", c=0.002, z=0.12))
    return g.add(tube([(-0.06, -0.128, 0.16), (-0.055, -0.165, 0.16), (0.055, -0.165, 0.16), (0.06, -0.128, 0.16)], 0.007, "black", 8, smooth=False))


def lived_in(g):
    """What three crews a year leave behind: towels on rails, lenses, packs, headsets, leads, papers, more bags."""
    W_, E_ = (lambda s, z, x=0, y=0, rz=0, big=False: wall(s, z, big) @ place(x, y, 0.0135, rz=rz)), (lambda k, z, x=0, y=0, rz=0, big=False: edge(k, z, big) @ place(x, y, 0.014, rz=rz))
    big = dict(big=True)
    put = lambda t, M: g.add(t, M=M)
    # --- wide compartment
    put(ru.towel(0.30, 0.42, "nomex", 1), W_("L", -29.12, 0.02, 0.62, **big))
    put(ru.towel(0.26, 0.36, "nomex-blue", 2), W_("R", -30.15, 0.0, -0.05, **big))
    put(ru.towel(0.34, 0.5, "ru-tan", 3), W_("L", -30.18, 0.0, 0.74, **big))
    put(ru.bottles(4, 0), W_("R", -29.62, 0.0, -0.72, **big))
    put(ru.bottles(3, 2), W_("R", -29.5, 0.0, -0.28, **big))
    put(ru.wipes(0), W_("L", -26.62, 0.0, -0.42, 4, **big))
    put(ru.wipes(1), W_("R", -30.17, -0.02, -0.52, -5, **big))
    put(ru.headset(), W_("R", -26.52, 0.0, 0.03, **big))
    put(ru.headset(), W_("L", -26.95, 0.0, 0.42, **big))
    put(ru.sack(4, "nomex", 1, "СКЛАД 208\nОДЕЖДА · БЕЛЬЁ", "ru-blue-cloth", tied="cord"), E_("DL", -29.45, 0, 0.03, 2, **big))
    put(ru.sack(1, "ru-tan", 0, "ТЕПЛОИЗОЛЯЦИЯ", tied="cord"), W_("D", -30.18, 0.0, -0.8, 5, **big))
    put(ru.sack(4, "ru-blue-cloth", 0, "ТМ 0042\nСНЯТОЕ ОБОРУДОВАНИЕ", "webbing", tied="cord"), E_("DR", -27.2, 0, 0.02, -3, **big))
    put(ru.sack(0, "nomex-green", 1, "НОСКИ · ПЕРЧАТКИ"), E_("OL", -30.05, 0, 0.0, 4, **big))
    put(ru.sack(1, "nomex", 0, "СОКИ", "ru-red-cloth"), E_("OR", -28.2, 0, 0.0, -4, **big))
    put(ru.sack(2, "ru-blue-cloth", 1, "ПОЛЁТНЫЕ КОСТЮМЫ", "webbing"), E_("OR", -29.6, 0, 0.0, 3, **big))
    put(ru.tank("ЭДВ № 0912\nКОНДЕНСАТ"), W_("D", -27.45, 0, -0.78, 20, **big))
    put(ru.tank("ЭДВ № 0933\nПИТЬЕВАЯ ВОДА"), W_("D", -27.82, 0, -0.80, -35, **big))
    put(ru.lashing([(-0.52, 0, 0.0), (-0.40, 0, 0.36), (-0.2, 0, 0.42), (0.05, 0, 0.42), (0.25, 0, 0.36), (0.36, 0, 0.0)], "ru-amber"), W_("D", -27.63, 0.03, -0.79, 0, **big))
    for k, (z, x, r) in enumerate(((-28.0, 0.05, 88), (-28.28, -0.08, 93), (-30.0, 0.12, 90))):
        put(ru.leaf(("МЕНЮ НА НЕДЕЛЮ", "ГРАФИК УБОРКИ", "ПЛАН СТЫКОВКИ")[k], 0.15, 0.21, k, 11, k * 4), W_("O", z, 0, x, r, **big))
    for k, (x, y, s) in enumerate(((-0.35, 0.88, 1.7), (0.0, 0.90, 1.7))):
        pass
    put(coil(0.11, 6, 0.005, "cable-white", 4), W_("L", -30.18, 0.0, -0.1, **big))
    # posters over the step, seen from the table
    for k, z in enumerate((-27.62, -27.85)):
        g.add(ru.photo(11 + k * 3), M=wall("O", z, True) @ place(0, 0.18, 0.012, rz=90) @ Matrix.Scale(2.0, 4))
    # yellow frames of the cabins and the store
    for z in (-28.64, -29.11):
        put(ru.post(1.7, "yellow-paint", 3), W_("L", z, 0, -0.02, 90, **big)) if z < -29 else None
    put(ru.post(1.75, "yellow-paint", 3), W_("R", -28.78, 0, -0.02, 90, **big))
    # --- narrow compartment
    for k, (z, y) in enumerate(((-25.72, 0.02), (-25.48, -0.12), (-25.2, 0.33), (-24.95, -0.06), (-24.62, 0.30), (-24.5, -0.14))):
        put(ru.lens(k), W_("R", z, 0, y))
    put(coil(0.13, 7, 0.0058, "cable-white", 5), W_("R", -25.05, 0, -0.42))
    put(ru.towel(0.28, 0.4, "nomex", 5), W_("L", -25.72, 0, 0.40))
    put(ru.towel(0.24, 0.34, "ru-blue-cloth", 6), W_("L", -24.62, 0, 0.42))
    put(ru.headset(), W_("L", -24.52, 0, 0.0))
    put(ru.headset(), W_("R", -21.72, 0, 0.34))
    put(ru.wipes(2), W_("L", -24.85, 0, -0.52, 3))
    put(ru.wipes(1), W_("R", -21.35, 0, -0.18, -4))
    put(ru.bottles(4, 1), W_("L", -25.35, 0, -0.42))
    put(ru.sack(5, "nomex", 0, "МЕШОК № 31\nСМЕННЫЕ ФИЛЬТРЫ", "ru-blue-cloth", tied="cord"), E_("DR", -20.35, 0, 0.03, 3))
    put(ru.sack(0, "ru-orange", 1, "АПТЕЧКА 1"), W_("L", -20.95, 0, -0.32, 2))
    put(ru.sack(3, "nomex", 1, "ПРОБЫ", "ru-blue-cloth"), W_("L", -21.45, 0, -0.42, -4))
    put(ru.sack(0, "ru-blue-cloth", 1, "СМЕНА · КОСТЮМЫ", "webbing"), E_("OR", -24.6, 0, 0.03, 0))
    put(ru.sack(3, "nomex-green", 0, "ОБТЮРАТОРЫ"), E_("OR", -25.2, 0, 0.03, 4))
    for k, (z, y, r) in enumerate(((-22.85, 0.05, 2), (-22.84, 0.29, -3), (-24.62, -0.12, 2))):
        put(ru.leaf(("ЦИКЛОГРАММА", "ЧАСТОТЫ · УКВ", "ФИЗО · НЕДЕЛЯ")[k], 0.13, 0.18, k, 9, k * 3 + 1), W_("L", z, 0, y, r))
    for k, (z, y, r) in enumerate(((-23.5, 0.36, 1), (-23.51, 0.12, -3), (-21.42, 0.36, 3))):
        put(ru.leaf(("КОНЦЕНТРАЦИЯ СО₂", "ЗАМЕНА ПП", "ВЫХОД · ШЛЮЗ")[k], 0.12, 0.17, k + 1, 8, k * 2), W_("R", z, 0, y, r))
    for k, (z, y) in enumerate(((-20.32, 0.33), (-20.45, 0.31), (-20.28, 0.22))):
        put(ru.photo(20 + k), W_("R", z - 0.05, 0, y, k * 6 - 5))
    for k, (z, y, t, n, m) in enumerate(((-22.91, 0.62, "УРАГАН", "50", "ru-red-cloth"), (-22.91, 0.51, "ДУНАЙ", "55", "ru-blue-cloth"))):
        put(ru.patch(t, n, 0.043, m), W_("L", z, 0, y, k * 5 - 8))
    for z in (-20.06, -21.55, -22.95, -24.1):
        put(ru.post(1.5, "alu", 3), W_("D", z, 0, 0, 90))
    put(case("ТЕРМОС-КОНТЕЙНЕР", "alu"), W_("D", -21.15, 0.0, -0.5, 3))
    put(case("ИНСТРУМЕНТ · УКЛАДКА 2", "ru-orange"), W_("D", -22.45, 0.0, -0.475, -4))
    put(case("АККУМУЛЯТОРЫ 28 В", "ru-trim"), W_("D", -23.6, 0.0, 0.5, 2))
    put(ru.drum(0.4, 0.14, "alu", "КТО № 187"), W_("D", -22.35, 0.0, 0.55, 2))
    put(ru.lashing([(0.0, -0.22, 0), (0.0, -0.15, 0.16), (0, 0, 0.292), (0, 0.15, 0.16), (0, 0.22, 0)], "ru-amber"), W_("D", -22.45, 0.0, 0.55, 2))
    put(ru.sack(0, "nomex", 0, "ПЕРЧАТКИ", "ru-blue-cloth", tied="cord"), E_("DR", -21.55, 0, 0.03, 3))
    put(ru.sack(2, "ru-blue-cloth", 0, "ТМ 0051\nБЕЛЬЁ ЧИСТОЕ", "webbing", tied="cord"), E_("DL", -22.35, 0, 0.03, -2))
    put(ru.sack(1, "nomex", 1, "ФИЛЬТРЫ", "ru-red-cloth", tied="cord"), E_("DL", -24.75, 0, 0.03, 4))
    put(ru.sack(4, "nomex", 0, "МЕШОК № 58\nУПАКОВКА", "ru-red-cloth"), E_("DL", -25.5, 0, 0.03, -2))
    put(ru.sack(3, "ru-orange", 0, "ФАЛЫ"), E_("DR", -23.75, 0, 0.03, 0))
    # loose leads: from board to board, each into a socket
    ends_ = [("L", -21.95, 0.36, -22.62, 0.40, 0.16, "cable-white"), ("L", -21.0, 0.42, -21.55, 0.30, 0.12, "cable-black"), ("L", -24.55, 0.22, -25.5, 0.14, 0.2, "cable-white"), ("R", -21.62, 0.22, -21.02, 0.32, 0.14, "cable-white"),
             ("R", -23.36, 0.52, -24.05, 0.36, 0.15, "cable-grey"), ("L", -22.0, -0.25, -22.9, -0.12, 0.18, "cable-grey"), ("R", -23.45, -0.1, -24.4, -0.2, 0.17, "cable-black")]
    for k, (s, z0, y0, z1, y1, d, m) in enumerate(ends_):
        a, b = wall(s, z0) @ Vector((0, y0, 0.012)), wall(s, z1) @ Vector((0, y1, 0.012))
        n = Vector((1 if s == "L" else -1, 0, 0))
        for z, y in ((z0, y0), (z1, y1)):
            g.add(connector(0.011), M=wall(s, z) @ place(0, y, 0.012))
        c = (a + b) / 2 + n * (0.04 + d * 0.3) + Vector((0, -d * 1.1, 0))
        g.add(ru.wire([a + n * 0.028, a + n * 0.075, a * 0.6 + c * 0.4 + n * 0.045, c, b * 0.6 + c * 0.4 + n * 0.045, b + n * 0.075, b + n * 0.028], (0.005, 0.0035, 0.0045)[k % 3], m, tag=f"Ш{31 + k}", seed=60 + k))


def points(g):
    """What F finds, with the ids the systems and the missions know."""
    g.point("port:sm-aft", "port", "Progress MS · docked", (0, 0, -31.3))
    g.point("sm:window:1", "window", "Window", (0, -0.78, -29.7))
    g.point("sm:window:2", "window", "Window", (0, -0.78, -26.75))
    g.point("sm:rs-control:3", "rs-control", "Zvezda control post", (0.8, 0, -26.75))
    g.point("sm:rs-control:4", "rs-control", "Zvezda control post", (-0.45, 0, -23.675))
    g.point("sm:rs-control:5", "rs-control", "Zvezda control post", (0.45, 0, -22.125))
    g.point("port:sm-poisk", "port", "Poisk MRM-2", (0, 0.5, -18.9))
    g.point("port:sm-nauka", "port", "Nauka MLM", (0, -0.5, -18.9))
    g.point("sm:laptop:8", "laptop", "PCS laptop", (0.1, 0.35, -27.4))
    g.point("sm:table:9", "table", "Zvezda table", (0, -0.4, -28.4))
    g.point("sm:vozdukh:10", "vozdukh", "Vozdukh · CO₂ scrubber", (0.5, 0, -23.0))
