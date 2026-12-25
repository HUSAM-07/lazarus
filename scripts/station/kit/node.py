"""What the nodes and the docking adapters have and the laboratory doesn't: olive hatchways with red seals, crew quarters, plain
corners, padded walls, the adapters' cones and docking gear, and what people stick on walls. See docs/station/nod2.md."""
import math
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from . import gear, soft
from .geo import Geo, bar, basis, box, circle, euler, lathe, noise3, place, prism, rect, strap, tube
from .parts import *
from .scene import Group, part, rng, unique
from .structure import E, FACE, W, opening


# ---------------------------------------------------------------- cloth without a solver
def _patch(f, w, h, nx, ny, mat):
    """A grid over w x h whose points are f(x, y) (arrays in, N x M x 3 out), normals from its own slopes."""
    x, y = np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-h / 2, h / 2, ny + 1)
    X, Y = np.meshgrid(x, y, indexing="ij")
    e = 1e-3
    N = np.cross(f(X + e, Y) - f(X - e, Y), f(X, Y + e) - f(X, Y - e))
    N /= np.linalg.norm(N, axis=2, keepdims=True)
    g = Geo()
    g.grid(f(X, Y), N, np.stack([X, Y], 2), mat)
    return g


def _puff(x, y, w, h, cx, cy, puff, seed):
    """Height of a quilt: cushions between stitched seams, no two filled alike."""
    u, v = np.clip(x / w + 0.5, 0, 1) * cx, np.clip(y / h + 0.5, 0, 1) * cy
    a = np.abs(np.sin(math.pi * u) * np.sin(math.pi * v)) ** 0.34
    k = noise3(np.stack([x.ravel() * 9, y.ravel() * 9, np.full(x.size, seed * 1.7)], 1), seed).reshape(x.shape)
    return puff * a * (1 + 0.35 * k) + 0.0015


@part(res=0.6)
def quilt(w, h, mat="quilt", seed=0, cell=0.17, puff=0.02, sub=5):
    """Padded lining: stitched squares."""
    cx, cy = max(1, round(w / cell)), max(1, round(h / cell))
    f = lambda x, y: np.stack([x, y, _puff(x, y, w, h, cx, cy, puff, seed)], 2)
    g = _patch(f, w, h, cx * sub, cy * sub, mat)
    # the stitching, lying in the seams
    if mat == "quilt":
        # the crease: a flat band that the cushions rise out of, too narrow for the lightmap to darken
        for i in range(1, cx):
            g.add(prism(rect(0.007, h - 0.01, 0, 1, (i / cx - 0.5) * w, 0), 0.0034, "seam", c=0, side=False))
        for j in range(1, cy):
            g.add(prism(rect(w - 0.01, 0.007, 0, 1, 0, (j / cy - 0.5) * h), 0.0035, "seam", c=0, side=False))
        for i in range(1, cx):
            g.add(prism(rect(0.0022, h - 0.01, 0, 1, (i / cx - 0.5) * w, 0), 0.0036, "stitch", c=0, side=False))
        for j in range(1, cy):
            g.add(prism(rect(w - 0.01, 0.0022, 0, 1, 0, (j / cy - 0.5) * h), 0.0037, "stitch", c=0, side=False))
    return g


@part
def _roll(path, r, mat="quilt"):
    """Padded edging along a closed or open run of points."""
    return tube([tuple(p) for p in path], r, mat, 8, smooth=False, cap=False)


# ---------------------------------------------------------------- hatchways
@part(res=0.7)
def _olive(e=E, deep=0.17):
    """The bare pressure frame of a hatchway, stepping down into the wall: olive primer, two red seals."""
    g = Geo()
    ring = lambda a, b, t, z, mat, d=None: g.add(prism(opening(e + a, 0.2 + a), t, mat, c=0.002, side=False, holes=[opening(e + b, 0.2 + b)], hole_depth=d or t), place(0, 0, z))
    ring(0.104, 0.062, 0.012, -0.044, "olive")
    ring(0.064, 0.050, 0.006, -0.050, "seal")
    ring(0.054, 0.026, 0.012, -0.066, "olive")
    ring(0.030, 0.016, 0.006, -0.071, "seal")
    ring(0.020, 0.000, 0.012, -0.086, "olive", deep)
    return g


@part(res=0.6)
def _wall_hole(w, h, e=E, mat="white"):
    return prism(rect(w, h), 0.004, mat, c=0.003, side=False, z=-0.004, holes=[opening(e + 0.1, 0.3)], hole_depth=0.05)


def port(w, h, to="", left="", right="", e=E, hold=True, arrow=""):
    """A wall w x h with a hatchway in it. z = 0 is its face; the frame lies sunk behind it."""
    g = Group("port")
    g.add(_wall_hole(w, h + 0.24 if h < 2 * W else h + 0.1, e))
    g.add(_olive(e))
    for i in range(4):
        for k in (-1, 0, 1):
            g.add(screw(0.0055), M=euler(0, 0, i * 90) @ place(k * 0.24, e + 0.083, -0.032))
        if hold:
            M = euler(0, 0, i * 90)
            n, t = M.to_3x3() @ Vector((0, 1, 0)), M.to_3x3() @ Vector((1, 0, 0))
            p = n * (e + 0.1) + Vector((0, 0, -0.012))
            g.handhold(p - t * 0.3, p + t * 0.3, 0.014, -n * 0.7 + Vector((0, 0, 0.7)), "edge")
    y = e + 0.18
    if to and h / 2 > y:
        g.label(f"{arrow}{to}", -0.18, -y - 0.012, 0.0005, h=0.036)
        g.label("HATCH", 0.2, y, 0.0005, h=0.03)
    for s, t in ((-1, left), (1, right)):
        if t:
            g.label(t, s * (e + 0.2) if w / 2 > e + 0.24 else s * (e - 0.08), 0 if w / 2 > e + 0.24 else y - 0.005, 0.0005, style="tag", h=0.026, rz=90 if w / 2 > e + 0.24 else 0)
    return g


@part(res=0.6)
def sleeve(L, e=E, r=0.2, mat="white"):
    """Inside of a short tunnel with rounded corners, from z = 0 away from you."""
    P = opening(e, r, 8)
    P = np.concatenate([P, P[:1]])
    d = np.gradient(P, axis=0)
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    z = np.linspace(0, -L, 3)
    k, m = len(P), len(z)
    g = Geo()
    g.grid(np.stack([np.repeat(P[:, :1], m, 1), np.repeat(P[:, 1:], m, 1), np.repeat(z[None], k, 0)], 2),
           np.stack([np.repeat(n[:, :1], m, 1), np.repeat(n[:, 1:], m, 1), np.zeros((k, m))], 2),
           np.stack([np.repeat(s[:, None], m, 1), np.repeat(-z[None], k, 0)], 2), mat)
    return g


@part(res=0.7)
def berth_ring(e=E, L=0.1):
    """Where two modules were bolted together: a machined ring standing a little proud, both edges broken."""
    g = Geo()
    for M in (Matrix.Identity(4), place(0, 0, -L) @ euler(0, 180, 0)):
        g.add(prism(opening(e + 0.02, 0.21), 0.05, "alu-cast", c=0.003, side=False, z=-0.05, holes=[opening(e - 0.014, 0.19)], hole_depth=L / 2), M)
    return g


@part
def _bolt():
    g = prism(rect(0.05, 0.085, 0.006), 0.012, "alu-bead", c=0.002)
    return g.add(prism(circle(0.011, 6), 0.01, "steel", c=0.0015), place(0, 0, 0.012))


def tunnel(L, seed=0, at=0.6, e=E, names=("DECK", "STBD", "OVHD", "PORT")):
    """From a hatchway's frame (z = 0) to the next module (z = −L): lined in white, the berthing ring part of the way along."""
    R = rng(seed + 71)
    g = Group("tunnel")
    g.add(sleeve(round(L, 4), e + 0.012, 0.21, "white"))
    g.add(berth_ring(e), 0, 0, -at + 0.05)
    for i in range(4):
        M = euler(0, 0, i * 90)
        for k in range(3):
            g.add(_bolt(), M=M @ place((k - 1) * 0.24, -e + 0.014, -at, rx=-90))
        for a, b in ((0.03, at - 0.06), (at + 0.06, L - 0.02)):
            if b - a < 0.12:
                continue
            n = 2 if b - a > 0.8 else 1
            for j in range(n):
                l = (b - a) / n - 0.008
                p = panel(2 * e - 0.34, round(l, 4), "white" if (i + j + seed) % 5 else "cream", 0.004, 0.012, step=0.45, inset=0.02)
                for q in range(R.randint(0, 2)):
                    stick(p, R, (-0.28, 0.28), (-0.3 * l, 0.3 * l), 0.004, mat=R.choice(("velcro", "velcro-blue")))
                if j == 0 and a < 0.1:
                    p.label(names[i], R.uniform(-0.2, 0.2), 0, 0.0044, style="tag", h=0.02, rz=180 if i == 2 else 0)
                elif R.random() < 0.6:
                    part_label(p, R.uniform(-0.25, 0.25), 0.0, 0.0044)
                g.add(p, M=M @ place(0, -e - 0.01, -(a + (j + 0.5) * (b - a) / n), rx=-90))
    return g


# ---------------------------------------------------------------- corners and closeouts
def corner_over(id, L, seed=0, power=9.0, on=True):
    """Overhead corner: the lamp between two plain panels, one seat track along its lower edge."""
    R = rng(seed + 13)
    g = Group("corner")
    g.add(plate(L, FACE, 0.003, 0.0, "white", 0), 0, 0, -0.03, res=0.5)
    s = -1
    g.add(track(L), 0, s * (FACE / 2 - 0.018), -0.001, rz=90)
    for q in (-1, 1):
        g.add(box(L, 0.036, 0.03, "alu", 0.0015), 0, q * (FACE / 2 - 0.018), -0.031)
    x0 = (0.12 if seed % 2 else -0.12) if L > 1 else 0
    lamp(g, f"{id}:lamp", x0, 0.0, -0.027, power=power)
    for q in (-1, 1):
        a, b = (x0 + 0.27, L / 2) if q > 0 else (-L / 2, x0 - 0.27)
        w = b - a - 0.008
        if w < 0.06:
            continue
        p = panel(round(w, 4), 0.25, "white", 0.004, 0.008, screw, 0.5, 0.014)
        if w > 0.3:
            p.add(grille(0.2, 0.12, "white", "mesh"), 0, -0.02, 0.004)
            p.label("SUPPLY AIR", 0, 0.07, 0.0044, h=0.007)
        elif seed % 3 == 0:
            p.add(velcro(0.05, 0.05, "velcro"), 0, 0.03, 0.004)
        else:
            p.label(R.choice(("TRAY A\nDATA", "TRAY B\nPOWER", "TRAY C\nVIDEO")), 0, 0.05, 0.0044, h=0.0065)
        g.add(p, (a + b) / 2, 0, -0.027)
    return g


def corner_deck(id, L, seed=0):
    """Deck corner: a cable channel under smooth covers, one of them a return-air screen."""
    R = rng(seed + 29)
    g = Group("corner")
    g.add(plate(L, FACE, 0.003, 0.0, "grey", 0), 0, 0, -0.03, res=0.4)
    g.add(track(L), 0, FACE / 2 - 0.018, -0.001, rz=90)
    for q in (-1, 1):
        g.add(box(L, 0.036, 0.03, "alu", 0.0015), 0, q * (FACE / 2 - 0.018), -0.031)
    n = 2
    for i in range(n):
        w = L / n - 0.008
        x = -L / 2 + (i + 0.5) * L / n
        if i == seed % 2:
            p = panel(round(w, 4), 0.255, "white", 0.004, 0.008, quarter, 0.5, 0.018)
            for k in range(R.randint(1, 3)):
                stick(p, R, (-0.38 * w, 0.38 * w), (-0.09, 0.09), 0.004, 0.05, 0.05, "velcro-blue", turns=(-6, 0, 4))
            if seed % 3 == 0:
                fire_hole(p, -0.1, 0.02, 0.004)
            else:
                p.label(R.choice(("CAUTION\nHOT SURFACE BEHIND", "DO NOT STOW\nIN FRONT OF VENT")), 0.05, -0.05, 0.0044, style="caution", h=0.0075, w=0.15, hh=0.045)
        else:
            p = Group()
            p.add(grille(round(w, 4), 0.255, "white", "mesh"))
            p.label("RETURN AIR · KEEP CLEAR", 0, 0.1185, 0.0054, h=0.0055)
        g.add(p, x, 0, -0.027)
    return g


def closeout(w, h, seed=0, rows=(0.36, 0.64), mat="white", vent=True):
    """A plain module wall: a few large panels, most of them bare, as in a node."""
    R = rng(seed + 83)
    g = Group("closeout")
    g.add(plate(w + 0.08, h + 0.3, 0.002, 0, "white", 0), 0, 0, -0.008, res=0.3)
    y = -h / 2
    for k, q in enumerate(rows):
        r = h * q
        cols = 1 if (k + seed) % 2 else 2
        for c in range(cols):
            cw = w / cols - 0.006
            p = panel(round(cw, 4), round(r - 0.006, 4), mat, 0.004, 0.01, quarter, 0.42, 0.02)
            if vent and k == 0 and c == 0:
                p.add(grille(0.24, 0.1, "white", "mesh"), 0, -r / 2 + 0.1, 0.004)
            part_label(p, cw * 0.34, r / 2 - 0.05, 0.0044, h=0.0026)
            for _ in range(R.randint(0, 2)):
                stick(p, R, (-0.4 * cw, 0.4 * cw), (-0.3 * r, 0.35 * r), 0.004, 0.05, 0.025, R.choice(("velcro", "velcro-blue")))
            g.add(p, -w / 2 + (c + 0.5) * w / cols, y + r / 2, -0.004)
        y += r
    return g


def strip(h, w):
    """Cover between a rack and the next wall."""
    g = Group("strip")
    g.add(plate(w + 0.02, h + 0.3, 0.002, 0, "grey", 0), 0, 0, -0.02, res=0.3)
    for s in (-1, 1):
        g.add(plate(w - 0.006, round(h / 2 - 0.004, 4), 0.004, 0.004, "white"), 0, s * h / 4, -0.012)
        for y in (-0.36, 0, 0.36):
            g.add(screw(), 0, s * h / 4 + y, -0.008)
    return g


def shroud(w, h, deep=0.33):
    """What shows past the ends of an open rack: white sheet from its face back to the hull."""
    g = Group("shroud")
    for s in (-1, 1):
        g.add(plate(w, deep, 0.002, 0, "white", 0), 0, s * (h / 2 + 0.012), -deep / 2 + 0.004, rx=s * 90, res=0.3)
    g.add(plate(w, h + 0.1, 0.002, 0, "grey", 0), 0, 0, -deep, res=0.2)
    return g


def hold_down(x, w, h, d, mat, seed, cord="webbing-blue", r=0.0045, lift=0.0, bend=0.0):
    """A bungee over a bag (the same arguments as soft.bag), lying on its cloth at x, hooked to an eye on the wall on both
    sides. lift: how far the bag stands off the wall. bend: the radius of a round wall."""
    body = soft.bag_body(w, h, d, mat, seed % 5, 1.0).geo
    skin = BVHTree.FromPolygons(body.v[0].tolist(), body.t[0].tolist(), all_triangles=True)
    q = []
    for a in range(20, 161, 14):
        o, k = Vector((x, 0, d * 0.3)), Vector((0, math.cos(math.radians(a)), math.sin(math.radians(a))))
        hit = skin.ray_cast(o + k * 2, -k)[0]
        if hit:
            q.append(hit + k * (r + 0.004))
    # taut: it spans the hollows of the cloth
    for _ in range(3):
        q = [q[0], *(max(((q[i - 1] + q[i + 1]) / 2, q[i]), key=lambda v: (v - Vector((x, 0, d * 0.3))).length) for i in range(1, len(q) - 1)), q[-1]]
    foot = lambda y: Vector((x, y, (y * y / 2 / bend if bend else 0) - lift))
    ends = [foot(q[0].y + 0.05), foot(q[-1].y - 0.05)]
    up = [Vector((0, -e.y / bend if bend else 0, 1)).normalized() for e in ends]
    q = [ends[0] + up[0] * 0.02, *q, ends[1] + up[1] * 0.02]
    g = Group("bungee")
    for e, n in zip(ends, up):
        M = basis(e, (1, 0, 0), n.cross(Vector((1, 0, 0))))
        g.add(plate(0.036, 0.036, 0.004, 0.005, "alu-bead"), M=M)
        g.add(_ring(0.012, 0.008, 0.004, "steel"), M=M @ place(0, 0, 0.013, ry=90))
    g.add(_cord([tuple(p) for p in q], r, cord))
    for k, n in ((0, 1), (-1, -2)):
        M = (q[k] - q[n]).to_track_quat("Z", "Y").to_matrix().to_4x4()
        M.translation = q[k]
        g.add(soft.hook(), M=M)
    return g


@part(res=0.6)
def _cord(q, r, mat):
    return tube(q, r, mat, 7, turn=8)


# ---------------------------------------------------------------- what people put on walls
def _star(r, n=5, k=0.42, a0=90):
    a = math.radians(a0) + np.arange(2 * n) * math.pi / n
    q = np.where(np.arange(2 * n) % 2, r * k, r)
    return np.stack([np.cos(a) * q, np.sin(a) * q], 1)


def _clip(P, shape, r):
    """Points pulled inside a circle of radius r."""
    d = np.linalg.norm(P, axis=1, keepdims=True)
    return P * np.minimum(1, r / np.maximum(d, 1e-9))


SHAPES = {
    "disc": lambda r: circle(r, 40),
    "shield": lambda r: np.array([(-0.86, 0.72), (-0.84, 0.0), (-0.62, -0.5), (0, -1.0), (0.62, -0.5), (0.84, 0.0), (0.86, 0.72), (0.45, 0.82), (0, 0.95), (-0.45, 0.82)]) * r,
    "hex": lambda r: circle(r, 6, a0=math.pi / 6),
    "tri": lambda r: np.concatenate([circle(r * 0.28, 8, *(r * 0.72 * np.array([math.cos(t), math.sin(t)])), a0=t - 1.05)[:4] for t in (math.pi / 2, math.pi * 7 / 6, math.pi * 11 / 6)]),
}


@part(res=0.7)
def emblem(k, r=0.045):
    """A crew's mission sticker, invented: a coloured field in a border, and a planet, peak, star or craft on it."""
    R = rng(k * 7 + 3)
    navy, sky, red, gold, white, green, orange, black = "webbing-blue", "cable-blue", "plastic-red", "yellow-paint", "tape-white", "cable-green", "cable-orange", "plastic-black"
    shape = SHAPES[("disc", "shield", "disc", "hex", "disc", "tri")[k % 6]]
    edge, field, land, mark = [(gold, navy, sky, white), (red, black, orange, white), (white, sky, green, gold), (navy, white, red, navy), (black, orange, navy, white),
                               (sky, navy, red, gold), (gold, red, navy, white), (green, white, green, orange), (red, navy, white, gold)][k % 9]
    g = Geo()
    lay = [0.0]

    def on(P, mat):
        lay[0] += 0.00035
        g.add(prism(np.asarray(P, float), 0.00035, mat, c=0, z=lay[0], side=False))

    g.add(prism(shape(r), 0.0005, edge, c=0.0002))
    on(shape(r * 0.86), field)
    q = r * 0.6
    m = k % 5
    if m == 0:  # a planet's limb and a craft's track over it
        a = np.linspace(math.radians(200), math.radians(340), 14)
        on(np.stack([np.cos(a) * r * 0.78, np.sin(a) * r * 0.78], 1), land)
        on([(-q, -q * 0.3), (q * 0.55, q * 0.62), (q * 0.75, q * 0.95), (q * 0.4, q * 0.72)], mark)
    elif m == 1:  # peaks
        on([(-q * 0.95, -q * 0.5), (q * 0.95, -q * 0.5), (q * 0.35, q * 0.35), (q * 0.1, q * 0.05), (-q * 0.3, q * 0.75)], land)
        on([(-q * 0.52, q * 0.38), (-q * 0.18, q * 0.42), (-q * 0.3, q * 0.75)], mark)
    elif m == 2:  # sun and rays
        on(_star(q * 0.95, 12, 0.6), land)
        on(circle(q * 0.42, 20), mark)
    elif m == 3:  # a ringed world
        on(circle(q * 0.55, 24), land)
        g.add(prism(circle(1, 32) * [q * 1.15, q * 0.3], 0.00035, mark, c=0, z=lay[0] + 0.00035, side=False, holes=[circle(1, 32) * [q * 0.98, q * 0.19]], hole_depth=0), euler(0, 0, 22))
        lay[0] += 0.00035
    else:  # a winged craft
        on([(0, q * 1.05), (-q * 0.18, q * 0.3), (-q * 0.85, -q * 0.5), (-q * 0.2, -q * 0.42), (0, -q * 0.75), (q * 0.2, -q * 0.42), (q * 0.85, -q * 0.5), (q * 0.18, q * 0.3)], land)
    for _ in range(3 if field in (navy, black) else 0):
        t, d = R.uniform(0.2, 2.9), r * R.uniform(0.45, 0.7)
        on(_star(r * 0.075) + [math.cos(t) * d, math.sin(t) * d], mark)
    return g


NAMES = ("LONG WATCH", "SURVEY 4", "KESTREL", "BLUE HOUR", "TIDEWATER", "HALDEN 2", "FIRST LIGHT", "NORTHING", "SIXFOLD", "QUIET SKY", "EMBER 7", "LANTERN", "HIGH ROAD", "ANVIL", "SOUTHWIND", "PALE DAWN", "OSPREY", "MERIDIAN")


def stickers(g, spots, seed=0):
    """Mission stickers with their names. spots: (x, y, radius)."""
    R = rng(seed + 5)
    for i, (x, y, r) in enumerate(spots):
        k = i + seed
        t = R.uniform(-7, 7)
        g.add(emblem(k % 18), x, y, 0.0004, rz=t, s=r / 0.045)
        g.label(NAMES[k % len(NAMES)], x, y - r - 0.011, 0.0006, h=0.0072)


@part
def photo(k, w=0.13, h=0.092):
    """A print with a white border: somebody's coast, hills, evening, family."""
    g = prism(rect(w, h, 0.001, 1), 0.0006, "paper", c=0.0002)
    W, H = w - 0.012, h - 0.012
    z = [0.0006]

    def on(P, mat):
        z[0] += 0.0003
        g.add(prism(np.asarray(P, float), 0.0003, mat, c=0, z=z[0] - 0.0003, side=False))
    b = lambda y0, y1: [(-W / 2, H * (y0 - 0.5)), (W / 2, H * (y0 - 0.5)), (W / 2, H * (y1 - 0.5)), (-W / 2, H * (y1 - 0.5))]
    hill = lambda y0, a, f, p: [(-W / 2, -H / 2), (W / 2, -H / 2)] + [(x * W, H * (y0 - 0.5 + a * math.sin(x * f + p) + a * 0.4 * math.sin(x * f * 2.7 + p * 3))) for x in np.linspace(0.5, -0.5, 13)]
    m = k % 5
    on(b(0, 1), ("cable-blue", "cable-blue", "cable-orange", "cream", "plastic-grey")[m])
    if m == 0:
        on(b(0, 0.5), "webbing-blue"), on(hill(0.22, 0.05, 4, 1), "quilt"), on(circle(H * 0.09, 14, W * 0.3, H * 0.3), "paper")
    elif m == 1:
        on(hill(0.6, 0.13, 9, 0.6), "plastic-grey"), on(hill(0.36, 0.06, 5, 2), "green"), on(hill(0.16, 0.03, 4, 0), "bag-green")
    elif m == 2:
        on(circle(H * 0.17, 18, -W * 0.12, H * 0.06), "yellow-paint"), on(hill(0.42, 0.04, 6, 1), "nomex-brown"), on(hill(0.25, 0.03, 5, 3), "plastic-black")
    else:
        for i, (x, q, c, s) in enumerate(((-0.24, 1.0, "nomex-blue", "nomex-brown"), (0.05, 0.92, "plastic-red", "quilt"), (0.28, 0.6, "yellow-paint", "nomex-brown"))[: 3 if m == 3 else 2]):
            X = x * W
            on([(X - H * 0.2 * q, -H / 2), (X + H * 0.2 * q, -H / 2), (X + H * 0.19 * q, H * (-0.5 + 0.4 * q)), (X + H * 0.08 * q, H * (-0.5 + 0.52 * q)), (X - H * 0.08 * q, H * (-0.5 + 0.52 * q)), (X - H * 0.19 * q, H * (-0.5 + 0.4 * q))], c)
            on(circle(H * 0.13 * q, 14, X, H * (-0.5 + 0.66 * q)), s)
    return g


def pin_photo(g, k, x, y, z=0.0, rz=0, s=1.0, **q):
    p = Group()
    p.add(photo(k % 5))
    p.add(tape(0.03, 0.012, "tape-grey"), 0, 0.045, 0.0016, rz=(k * 13) % 9 - 4)
    g.add(p, x, y, z, rz=rz, s=s, **q)


@part(res=0.8)
def _pocket(w, h, d, mat, seed=0):
    """An open pocket sewn on: its front bellies out, more at the top."""
    f = lambda x, y: np.stack([x, y, 0.002 + d * (1 - (2 * x / w) ** 4).clip(0) * (0.35 + 0.65 * (y / h + 0.5).clip(0, 1)) * (1 + 0.12 * np.sin(x * 40 + seed) * np.cos(y * 23 + seed))], 2)
    g = _patch(f, w, h, 10, 8, mat)
    # the wall behind it, darker, seen past the open edge
    return g


@part
def _pen(mat):
    g = lathe([(0.0042, 0), (0.0042, 0.094), (0.0034, 0.097), (0.0034, 0.108), (0.0026, 0.11), (0, 0.11)], mat, 8)
    return g.add(box(0.0026, 0.0016, 0.036, "steel", 0.0003), place(0, 0.0048, 0.066))


def _ring(r, inner, w, mat):
    """A ring with some thickness: a roll of tape, an eye."""
    return lathe([(inner, -w / 2), (r, -w / 2), (r, w / 2), (inner, w / 2), (inner, -w / 2)], mat, 28)


def pouches(w=0.5, h=0.62, mat="nomex-blue", seed=0):
    """A cloth organiser on Velcro: rows of pockets with tools, pens, notes and a torch in them."""
    R = rng(seed + 19)
    g = Group("pouches")
    g.add(quilt(w, h, mat, seed % 2, 0.5, 0.004, 5))
    b = lambda a, c: g.add(soft._web([(*a, 0.004), (*c, 0.004)], 0.02, (0, 0, 1), "webbing-blue"))
    for s in (-1, 1):
        b((-w / 2, s * h / 2), (w / 2, s * h / 2)), b((s * w / 2, -h / 2), (s * w / 2, h / 2))
    rows = 3
    for r in range(rows):
        cols = (3, 4, 2)[(r + seed) % 3]
        y = h / 2 - (r + 0.62) * h / rows
        for c in range(cols):
            cw, ch = w / cols - 0.016, h / rows * 0.6
            x = -w / 2 + (c + 0.5) * w / cols
            g.add(_pocket(round(cw, 4), round(ch, 4), 0.028, mat, c % 2), x, y, 0.004)
            g.add(soft._web([(-cw / 2, 0, 0), (-cw / 4, 0, 0.026), (cw / 4, 0, 0.026), (cw / 2, 0, 0)], 0.012, (0, 0, 1), "webbing-blue"), x, y + ch / 2 - 0.004, 0.006)
            k = R.random()
            top = y + ch / 2
            if k < 0.35:
                for q in range(R.randint(2, 4)):
                    g.add(_pen(R.choice(("plastic-black", "plastic-black", "steel", "plastic-blue", "plastic-red", "alu"))), x + (q - 1.2) * cw * 0.2, top - 0.05, 0.016, rx=-90 + R.uniform(-6, 6), ry=R.uniform(-7, 7))
            elif k < 0.6:
                g.add(plate(round(cw * 0.7, 4), 0.1, 0.004, 0.004, R.choice(("paper", "yellow-paint", "plastic-grey")), 0.001), x, top - 0.01, 0.012, rz=R.uniform(-6, 6))
            elif k < 0.8:
                g.add(_ring(0.034, 0.02, 0.018, R.choice(("tape-grey", "kapton", "tape-white"))), x, top + 0.012, 0.018)
            g.label(R.choice(("PENS", "TAPE", "WIPES", "FUSES", "BITS", "NOTES", "KNIFE", "TORCH", "CAPS")), x, y, 0.036, style="plate", h=0.006)
    return g


@part
def headset():
    g = tube([(math.cos(a) * 0.075, math.sin(a) * 0.085, 0.02) for a in np.linspace(-0.35, math.pi + 0.35, 22)], 0.004, "plastic-black", 7, smooth=False)
    for s in (-1, 1):
        g.add(lathe([(0, -0.012), (0.03, -0.012), (0.034, -0.004), (0.034, 0.008), (0.026, 0.014), (0, 0.012)], "plastic-black", 24), place(s * 0.072, -0.03, 0.02, ry=-s * 90))
        g.add(lathe([(0.032, 0.0), (0.036, 0.01), (0.026, 0.018), (0.012, 0.012), (0, 0.012)], "rubber", 24), place(s * 0.06, -0.03, 0.02, ry=-s * 90))
    return g


# ---------------------------------------------------------------- crew quarters
CW, CH, CD, OUT = 1.13, 1.58, 0.70, 0.15   # box: width, height, depth behind the wall's face, how far it stands into the aisle
DW, DH, DY = 0.56, 1.10, -0.10             # doorway: width, height, its middle


@part(res=0.8)
def _booth():
    """The booth's front: a flat face with the doorway in it, and four sloping shoulders back to the wall."""
    s = 0.12
    fw, fh = CW - 2 * s, CH - 2 * s
    g = prism(rect(fw, fh, 0.01, 2), 0.02, "quilt", c=0, side=False, z=OUT - 0.02, holes=[rect(DW, DH, 0.06, 5, 0, DY)], hole_depth=0.05)
    # the wall round it, on to the neighbours and the corners
    g.add(prism(rect(1.20, 1.86), 0.004, "white", c=0, side=False, z=-0.006, holes=[rect(CW - 0.03, CH - 0.03)], hole_depth=0))
    face = lambda w, h, x, y, n: g.add(quilt(w, h, "quilt", n, 0.15, 0.013, 5).geo, place(x, y, OUT - 0.001))
    side = (fw - DW) / 2 - 0.02
    for q in (-1, 1):
        face(side, fh - 0.02, q * (fw / 2 - side / 2 - 0.004), 0, 2 + q)
    hi, lo = fh / 2 - (DY + DH / 2) - 0.03, fh / 2 + (DY - DH / 2) - 0.03
    face(DW, lo, 0, -fh / 2 + lo / 2 + 0.01, 2)
    o, i = rect(CW, CH), rect(fw, fh)
    for k in range(4):
        a, b, c, d = (*o[k], 0.0), (*o[(k + 1) % 4], 0.0), (*i[(k + 1) % 4], OUT), (*i[k], OUT)
        P = np.array([[a, d], [b, c]])
        n = np.cross(P[1, 0] - P[0, 0], P[0, 1] - P[0, 0])
        n = n / np.linalg.norm(n)
        w = np.linalg.norm(P[1, 0] - P[0, 0])
        q = np.linalg.norm(P[0, 1] - P[0, 0])
        # a cushion: bulging a little between its seams
        U, V = np.meshgrid(np.linspace(0, 1, max(3, int(w / 0.03)) + 1), np.linspace(0, 1, 9), indexing="ij")
        p = (P[0, 0] * (1 - U)[..., None] + P[1, 0] * U[..., None]) * (1 - V)[..., None] + (P[0, 1] * (1 - U)[..., None] + P[1, 1] * U[..., None]) * V[..., None]
        m = max(2, round(w / 0.28))
        lift = lambda U, V: 0.016 * (np.sin(math.pi * np.clip(V, 0, 1))) ** 0.5 * (0.45 + 0.55 * np.abs(np.sin(math.pi * U * m)) ** 0.4)
        puff = lift(U, V)
        # what the cushions do to the light
        du, dv = (lift(U + 0.004, V) - lift(U - 0.004, V)) / (0.008 * w), (lift(U, V + 0.02) - lift(U, V - 0.02)) / (0.04 * q)
        eu, ev = (P[1, 0] - P[0, 0]) / w, (P[0, 1] - P[0, 0]) / q
        N = n - np.clip(du, -1, 1)[..., None] * eu - np.clip(dv, -1, 1)[..., None] * ev
        N /= np.linalg.norm(N, axis=2, keepdims=True)
        g.grid(p + n * puff[..., None], N, np.stack([U * w, V * q], 2), "quilt")
    return g


@part
def _door_leaf(w, h, seed=0):
    """Half of the folding door: a padded leaf, piped edge, both faces quilted."""
    g = quilt(w - 0.02, h - 0.02, "quilt", seed, 0.135, 0.012, 5).geo.moved(place(0, 0, 0.012))
    g.add(quilt(w - 0.02, h - 0.02, "quilt", seed, 0.27, 0.009, 4).geo.moved(place(0, 0, -0.012, ry=180)))
    P = rect(w - 0.014, h - 0.014, 0.025, 3)
    return g.add(tube([(x, y, 0) for x, y in np.concatenate([P, P[:1]])], 0.0125, "webbing", 8, smooth=False, cap=False))


@part(res=0.8)
def sleeping_bag(w=0.5, h=1.36, d=0.13, seed=0, mat="bag-green"):
    """Hung on the wall: quilted across, narrowing to the feet, open at the neck, creased where it was slept in."""
    def f(x, y):
        v = np.clip(y / h + 0.5, 0, 1)
        u = np.clip(2 * x / w, -1, 1)
        k = 0.66 + 0.34 * np.sin(np.clip(v * 1.25, 0, 1) * math.pi / 2)
        body = np.sqrt(np.clip(1 - np.abs(u) ** 2.6, 0, 1)) * np.clip(v * 9, 0, 1) ** 0.5
        ch = 0.010 * np.abs(np.sin(v * math.pi * 9)) ** 0.5
        n = noise3(np.stack([x.ravel() * 7 + seed, y.ravel() * 5, np.zeros(x.size)], 1), seed).reshape(x.shape)
        m = noise3(np.stack([x.ravel() * 21, y.ravel() * 13 + seed, np.zeros(x.size)], 1), seed + 3).reshape(x.shape)
        return np.stack([x * k + 0.012 * n, y, 0.004 + body * (d * (0.62 + 0.3 * np.sin(v * 5.2 + seed)) + ch + 0.014 * n + 0.006 * m)], 2)
    return _patch(f, w, h, 18, 44, mat)


def sleeper(seed=0, mat="bag-green"):
    """The sleeping bag with its liner, zip, straps to the wall and pillow."""
    g = Group("sleeper")
    g.add(sleeping_bag(0.5, 1.3, 0.13, seed, mat), 0, -0.08, 0)
    # white liner folded over the neck
    g.add(soft.bag_body(0.40, 0.16, 0.075, "nomex", 3, 0.7, 0.03), 0.01, 0.52, 0.05, rx=-8)
    g.add(soft.bag_body(0.34, 0.2, 0.07, "webbing" if seed % 2 else "nomex", 1, 1.0, 0.03), 0, 0.64, 0.004)
    g.add(strap([(0.02, 0.44, 0.128), (0.03, 0.2, 0.142), (0.02, -0.05, 0.145), (0.03, -0.3, 0.118)], 0.02, (0, 0, 1), "webbing-black", 0.003))
    for y, z in ((0.16, 0.148), (-0.36, 0.115)):
        g.add(strap([(-0.36, y, 0.022), (-0.31, y, 0.023), (-0.24, y, 0.048), (-0.16, y, z - 0.012), (0, y - 0.005, z), (0.16, y, z - 0.012), (0.24, y, 0.048), (0.31, y, 0.023), (0.36, y, 0.022)], 0.026, (0, 0, 1), "webbing", 0.0022, smooth=True))
        g.add(soft.buckle(), 0.06, y - 0.002, z + 0.002, rz=90)
        for s in (-1, 1):  # sewn to patches on the padding
            g.add(plate(0.05, 0.05, 0.02, 0.006, "velcro-black", 0.004), s * 0.355, y, 0.001)
    return g


def quarters(id, name, seed=0, doors=(140, 140), screen=None, code=""):
    """Crew quarters: a padded booth with folding doors. Frame of a wall: z into the aisle. doors: how far each leaf stands open (degrees)."""
    R = rng(seed + 91)
    g = Group("quarters")
    g.add(_booth())
    # lining
    k = Group()
    k.add(quilt(CW, CH, "quilt", seed % 2, 0.18, 0.018), 0, 0, -CD)
    for s in (-1, 1):
        k.add(quilt(CD + 0.01, CH, "quilt", 2, 0.18, 0.018), s * (CW / 2 - 0.02), 0, -CD / 2 - 0.004, ry=-s * 90)
        k.add(quilt(CW, CD + 0.01, "quilt", 3, 0.18, 0.018), 0, s * (CH / 2 - 0.01), -CD / 2 - 0.004, rx=s * 90)
        # the inner side of the shoulders, seen past the edge of the doorway
        k.add(plate(0.16, CH - 0.26, 0.002, 0, "quilt", 0), M=basis((s * (CW / 2 - 0.085), 0, 0.055), (-0.12, 0, 0.12 * s), (0, 1, 0)), res=0.4)
        k.add(plate(CW - 0.26, 0.16, 0.002, 0, "quilt", 0), M=basis((0, s * (CH / 2 - 0.075), 0.055), (1, 0, 0), (0, -0.12, 0.12 * s)), res=0.4)
    # a sleeper on the back wall, what is needed at hand beside it
    f = -1 if seed % 2 else 1
    k.add(sleeper(seed, ("bag-green", "nomex-blue", "bag-green", "nomex-brown")[seed % 4]), f * -0.24, 0.02, -CD + 0.012)
    x = f * 0.28
    M = basis((x, -0.10, -CD + 0.20), (1, 0, 0), (0, 0.10, -1))
    k.add(plate(0.36, 0.26, 0.01, 0.02, "alu-bead", 0.002), M=M @ place(0, 0, -0.012))
    if screen:
        k.add(gear.laptop(f"{id}:pc", screen, "CREW " + str(seed + 1), "Laptop"), M=M)
    else:
        k.add(gear.tablet("msg", "black", "CREW TABLET"), M=M @ place(0.0, 0.05, 0.06, rx=58))
    for s in (-1, 1):
        k.add(strap([(s * 0.15, -0.10, -CD + 0.09), (s * 0.15, -0.2, -CD + 0.02)], 0.022, (0, 0, 1), "webbing-black", 0.002, smooth=False), x, 0, 0)
    q = [(x - 0.09, 0.42), (x + 0.075, 0.50), (x + 0.07, 0.37), (x - 0.08, 0.54), (x - 0.02, 0.27)]
    for i, (px, py) in enumerate(q[: 3 + seed % 3]):
        pin_photo(k, i + seed * 2, px, py, -CD + 0.0235, R.uniform(-8, 8), 1.0)
    # below the shelf: a net pocket of clothes
    k.add(soft.bag_body(0.30, 0.2, 0.12, ("nomex-blue", "webbing", "nomex-black", "nomex-blue")[seed % 4], 2, 0.8, 0.03), x, -0.42, -CD + 0.012, rz=4)
    k.add(soft.bag_body(0.26, 0.16, 0.10, "nomex", 4, 0.8, 0.03), x + 0.01, -0.62, -CD + 0.012, rz=-5)
    for y in (-0.42, -0.62):
        k.add(soft.bungee((x - 0.2, y, -CD + 0.03), (x + 0.2, y + 0.02, -CD + 0.03), 0.115), 0, 0, 0)
    k.add(headset(), f * (CW / 2 - 0.045), 0.18, -0.36, ry=-f * 90, rz=0)
    sheet(g_in(k, basis((f * (CW / 2 - 0.044), 0.44, -0.33), (0, 0, f), (0, 1, 0))), 0, 0, 0, 0.13, 0.17, 3, ("SLEEP SHIFT", "WEEK PLAN", "CALL HOME 19:40", "CREW MENU")[seed % 4], seed)
    lamp(k, f"{id}:lamp", M=place(f * 0.2, CH / 2 - 0.035, -CD + 0.26, rx=90), L=0.34, w=0.11, power=6.5, color=(1.0, 0.86, 0.66))
    k.add(cable([(x + f * 0.17, -0.09, -CD + 0.17), (x + f * 0.22, 0.0, -CD + 0.06), (x + f * 0.23, 0.3, -CD + 0.03), (x + f * 0.16, 0.62, -CD + 0.03), (x, CH / 2 - 0.05, -CD + 0.05)], 0.0032, "cable-black", ends=(True, False)))
    g.add(k)
    # the face
    fz = OUT + 0.0006
    top = DY + DH / 2
    g.label(name, -0.2, top + 0.075, fz, style="plate", h=0.019)
    fire_hole(g, 0.12, top + 0.075, OUT)
    g.label(code, 0.37, top + 0.075, fz, style="code", h=0.011)
    P = rect(DW + 0.01, DH + 0.01, 0.06, 4, 0, DY)
    g.add(tube([(a, b, OUT) for a, b in np.concatenate([P, P[:1]])], 0.0125, "webbing", 8, smooth=False, cap=False))
    # The hinges stand off the face and the leaves stop short of it: folded back further, cushion lies in cushion, and what is inside another
    # solid gets no light in the bake (black blotches along the hinge).
    HZ, OPEN = OUT + 0.027, 125
    for s, v in zip((-1, 1), doors):
        v = min(v, OPEN)
        d = Group()
        w = DW / 2 - 0.004
        d.add(_door_leaf(round(w, 4), DH - 0.012, seed % 2), -s * w / 2, 0, 0)
        d.add(pull(0.12, 0.03, 0.0045, "blue-anod"), -s * (w - 0.035), 0.0, 0.02, rz=90)
        if s == -1 and seed % 2 == 0:
            d.add(emblem((seed * 5 + 2) % 18), -s * w / 2, 0.3, 0.021, s=1.1)
        g.control(f"{id}:door{'L' if s < 0 else 'R'}", "door", d, s * DW / 2, DY, HZ, axis=(0, s, 0), range=(0, OPEN), detents=[0, 90, OPEN], value=v, shape="wrap",
                  at=(-s * (w - 0.035), 0, 0.05), out=(0, 0, 1), along=(0, 1, 0), radius=0.0045, label=f"{name} door",
                  baked=place(s * DW / 2, DY, HZ, ry=s * v) if v else None)
    # blue rails along two shoulders: everybody passes here hand over hand
    for s in (-1, 1):
        g.add(handrail(0.546), s * (CW / 2 - 0.035), 0.1, 0.062, M=place(s * (CW / 2 - 0.058), 0.05, 0.078, ry=s * 51) @ euler(0, 0, 90))
    # Round the doorway, not across it: one can float in (src/station/layout.ts, cabins).
    w, h, top, low = CW - 0.1, CH - 0.1, DY + DH / 2, DY - DH / 2
    for s in (-1, 1):
        g.solid((w - DW) / 2, h, OUT, s * (w + DW) / 4, 0, 0)
    g.solid(w, h / 2 - top, OUT, 0, (h / 2 + top) / 2, 0)
    g.solid(w, h / 2 + low, OUT, 0, (low - h / 2) / 2, 0)
    return g


def g_in(g, M):
    k = Group()
    g.add(k, M=M)
    return k


# ---------------------------------------------------------------- the docking adapters
class Cone:
    """A tapered shell leaning to one side: z0 → z1, each end a circle (x, y, r). Angles in degrees, 0 = +x, 90 = +y."""

    def __init__(self, z0, a, z1, b):
        self.z0, self.z1, self.a, self.b = z0, z1, np.array(a, float), np.array(b, float)

    def circle(self, z):
        t = (z - self.z0) / (self.z1 - self.z0)
        return self.a * (1 - t) + self.b * t

    def p(self, a, z, lift=0.0):
        t = (np.asarray(z, float) - self.z0) / (self.z1 - self.z0)
        c = self.a[:, None] * (1 - np.ravel(t)) + self.b[:, None] * np.ravel(t)
        q = np.radians(np.ravel(a))
        r = c[2] - np.ravel(lift)
        out = np.stack([c[0] + np.cos(q) * r, c[1] + np.sin(q) * r, np.broadcast_to(np.ravel(np.asarray(z, float)), q.shape if q.size > 1 else np.ravel(z).shape)], 1)
        return out

    def at(self, a, z, lift=0.0, turn=0.0):
        """Frame of a place on the wall: z to the middle, x along the adapter, y round it."""
        o = Vector(self.p([a], [z], lift)[0])
        up = Vector(self.p([a + 1], [z])[0]) - Vector(self.p([a - 1], [z])[0])
        ax = Vector(self.p([a], [z + 0.01])[0]) - Vector(self.p([a], [z - 0.01])[0])
        n = ax.cross(up)
        c = self.circle(z)
        if n.dot(Vector((c[0], c[1], z)) - o) < 0:
            ax, n = -ax, -n
        return basis(o, ax, up) @ euler(0, 0, turn)

    def write(self, g, text, a, z, h, color="#20262b", lift=0.0012):
        """Stencilled round the shell, letter by letter so that none is lost in the curve; read with the adapter's +y half up."""
        r = float(self.circle(z)[2])
        wide = {"I": 0.36, " ": 0.36, "1": 0.55, "-": 0.45, "M": 0.92, "W": 1.0, "·": 0.35, ".": 0.35}
        adv = [wide.get(c, 0.74) * h for c in text]
        at = -sum(adv) / 2
        for c, w in zip(text, adv):
            t = a + math.degrees((at + w / 2) / r)
            if c != " ":
                M = self.at(t, z, lift)
                g.label(c, 0, 0, M=M @ euler(0, 0, 90 if (M.to_3x3() @ Vector((0, 1, 0))).dot((self.at(t + 1, z).translation - M.translation)) > 0 else -90), h=h, color=color)
            at += w

    def stencil(self, g, text, a, z, h, color="#20262b", lift=0.0014):
        """Lettering along the adapter on one of its sides, upright."""
        M = self.at(a, z, lift)
        if (M.to_3x3() @ Vector((0, 1, 0))).y < 0:
            M = M @ euler(0, 0, 180)
        g.label(text, 0, 0, M=M, h=h, color=color)

    def skin(self, a0, a1, z0, z1, na, nz, mat, lift=0.0, puff=0.0, cells=(1, 1), seed=0):
        """A piece of its wall, plain or quilted."""
        A, Z = np.meshgrid(np.linspace(a0, a1, na + 1), np.linspace(z0, z1, nz + 1), indexing="ij")
        def f(A, Z):
            h = np.full(A.shape, lift)
            if puff:  # its edges are drawn down to the wall
                h = np.where((A <= a0 + 0.2) | (A >= a1 - 0.2) | (Z <= min(z0, z1) + 0.002) | (Z >= max(z0, z1) - 0.002), -0.002, h)
                u, v = (A - a0) / (a1 - a0), (Z - z0) / (z1 - z0)
                h = h + puff * (h > 0) * np.abs(np.sin(math.pi * u * cells[0]) * np.sin(math.pi * v * cells[1])) ** 0.42 * (1 + 0.4 * noise3(np.stack([A.ravel() * 0.11, Z.ravel() * 8, np.full(A.size, seed)], 1), seed).reshape(A.shape))
            return self.p(A.ravel(), Z.ravel(), h.ravel()).reshape(*A.shape, 3)
        P = f(A, Z)
        N = np.cross(f(A + 0.1, Z) - f(A - 0.1, Z), f(A, Z + 1e-3) - f(A, Z - 1e-3))
        N /= np.linalg.norm(N, axis=2, keepdims=True)
        c = self.circle((z0 + z1) / 2)
        mid = P - np.array([c[0], c[1], 0])
        if (N[..., 0] * mid[..., 0] + N[..., 1] * mid[..., 1]).mean() > 0:
            N = -N
        g = Geo()
        r = max(self.a[2], self.b[2])
        g.grid(P, N, np.stack([np.radians(A - a0) * r, Z - min(z0, z1)], 2), mat)
        return g


@part(res=0.7)
def hoop(r, h=0.035, w=0.03, mat="pma"):
    """Ring frame standing h off a round wall of radius r, w wide."""
    return lathe([(r + 0.004, -w * 1.3), (r - 0.008, -w * 1.25), (r - 0.009, -w * 0.5), (r - h, -w * 0.5), (r - h - 0.003, -w * 0.3), (r - h - 0.003, w * 0.3), (r - h, w * 0.5), (r - 0.009, w * 0.5), (r - 0.008, w * 1.25), (r + 0.004, w * 1.3)][::-1], mat, 56)


@part
def bell():
    """A ship's bell for those who come and go."""
    g = lathe([(0.055, 0), (0.056, 0.003), (0.047, 0.018), (0.036, 0.036), (0.032, 0.058), (0.026, 0.07), (0.012, 0.076), (0.008, 0.08), (0.008, 0.094), (0, 0.095)], "brass", 28)
    g.add(lathe([(0.0, 0.066), (0.029, 0.055), (0.033, 0.034), (0.044, 0.016), (0.053, 0.001), (0.055, 0)], "brass", 28))
    g.add(lathe([(0.009, -0.004), (0.011, 0.004), (0.006, 0.014), (0.003, 0.06)], "steel-dark", 12))
    return g.add(tube([(0, 0, -0.004), (0.004, 0, -0.04), (0.0, 0.004, -0.09), (0.004, 0, -0.13)], 0.005, "webbing-blue", 7))


@part(res=0.8)
def dock_ring(r=0.43, R=0.76):
    """The docking port seen from inside: the flat flange, two seals, a stepped throat."""
    g = Geo()
    ring = lambda a, b, t, z, mat, d=None: g.add(prism(circle(a, 64), t, mat, c=0.003, side=False, z=z, holes=[circle(b, 64)], hole_depth=d or t))
    ring(R, r + 0.13, 0.02, -0.02, "pma", 0.05)
    ring(r + 0.132, r + 0.075, 0.02, -0.065, "flange")
    ring(r + 0.078, r + 0.062, 0.010, -0.066, "seal")
    ring(r + 0.066, r + 0.034, 0.02, -0.084, "flange")
    ring(r + 0.036, r + 0.022, 0.010, -0.084, "rubber")
    ring(r + 0.025, r, 0.02, -0.104, "alu-cast", 0.24)
    return g


@part
def petal():
    """A guide petal: it steered the two rings together. Root at the origin, standing along +y."""
    o = np.array([(-0.13, 0), (0.13, 0), (0.122, 0.05), (0.066, 0.2), (0.045, 0.215), (-0.045, 0.215), (-0.066, 0.2), (-0.122, 0.05)])
    g = prism(o, 0.02, "alu-bead", c=0.004, back=True, holes=[circle(0.026, 16, 0, 0.13)])
    g.add(prism(rect(0.012, 0.15, 0.004, 2, 0, 0.09), 0.018, "alu-bead", c=0.003), place(-0.07, 0, 0.018))
    g.add(prism(rect(0.012, 0.15, 0.004, 2, 0, 0.09), 0.018, "alu-bead", c=0.003), place(0.07, 0, 0.018))
    g.add(prism(rect(0.30, 0.035, 0.006, 3), 0.045, "blue-anod", c=0.004, back=True), place(0, -0.008, -0.012))
    return g


@part
def dock_hook():
    """One of the twelve powered hooks: a claw in its housing, a gear wheel beside it."""
    g = prism(rect(0.07, 0.055, 0.008, 3), 0.03, "alu-cast", c=0.003)
    g.add(prism(np.array([(-0.014, -0.03), (0.014, -0.03), (0.014, 0.012), (0.004, 0.03), (-0.02, 0.03), (-0.02, 0.018), (-0.01, 0.012)]), 0.018, "gold", c=0.002, back=True), place(-0.006, -0.004, 0.028))
    return g.add(lathe([(0.013, 0), (0.013, 0.012), (0.008, 0.014), (0, 0.014)], "steel", 12), place(0.022, 0.008, 0.03))


@part(res=1.2)
def round_hatch(r=0.41):
    """A docking hatch: a shallow dome with a stiff rim, eight ribs, a little round window."""
    g = lathe([(r, -0.03), (r, 0.018), (r - 0.006, 0.026), (r - 0.05, 0.026), (r - 0.058, 0.016), (r * 0.7, 0.03), (r * 0.4, 0.042), (0.10, 0.046), (0.0, 0.046)], "white", 56)
    for i in range(8):
        g.add(box(r - 0.2, 0.02, 0.022, "white", 0.004), euler(0, 0, i * 45 + 22.5) @ place(r / 2 + 0.05, 0, 0.022))
    return g


@part
def eyelet_window(r=0.075):
    g = lathe([(r + 0.022, 0), (r + 0.022, 0.014), (r + 0.016, 0.02), (r + 0.002, 0.02), (r, 0.006)], "alu-bead", 32)
    g.add(prism(circle(r, 28), 0.0004, "glass-dark", c=0, side=False), place(0, 0, 0.006))
    for i in range(8):
        a = i / 8 * 2 * math.pi
        g.add(screw(0.003).geo, place(math.cos(a) * (r + 0.011), math.sin(a) * (r + 0.011), 0.02))
    return g


@part
def dock_target(r=0.1):
    """The docking target a crew ship steers by: a white cross standing off a black disc."""
    g = lathe([(r, 0), (r, 0.006), (r - 0.004, 0.008), (0, 0.008)], "black", 36)
    for a in range(0, 360, 90):
        g.add(prism(rect(0.007, 0.05, 0), 0.0004, "tape-white", c=0, side=False), euler(0, 0, a) @ place(0, r - 0.03, 0.0082))
    g.add(lathe([(0.006, 0.008), (0.006, 0.085)], "black-anod", 10))
    for a in (0, 90):
        g.add(prism(rect(0.09, 0.011, 0.001, 1), 0.003, "tape-white", c=0.0006, back=True), place(0, 0, 0.083 + a * 1e-5, rz=a))
    return g


@part
def _swing(L=0.14):
    """Hatch hinge arm."""
    g = prism(rect(L, 0.05, 0.012, 3), 0.022, "alu-cast", c=0.003, back=True)
    for s in (-1, 1):
        g.add(lathe([(0.02, -0.006), (0.02, 0.03), (0.014, 0.034), (0, 0.034)], "steel", 16), place(s * (L / 2 - 0.02), 0, 0))
    return g
