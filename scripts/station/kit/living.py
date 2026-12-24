"""Shared parts of the port side and the airlock: the Cupola, Tranquility, Unity, Quest. Window frames, cranks, cameras, the robotics
workstation; exercise machines, the toilet; food and table things; spacesuits and their tools. Real sizes, metres, z out of the wall."""
import math
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from . import node, soft
from .geo import Geo, _loop, bar, basis, box, circle, euler, lathe, place, prism, rect, rects, strap, tube
from .parts import *
from .geo import noise3
from .scene import Group, part, rng, unique


# ---------------------------------------------------------------- fasteners, lighter
# A module has a thousand screws, and every copy costs its triangles again on the graphics card. These have the same size, slot
# and catch of light as the kit's, for a third to a half of the triangles.
@part
def _quarter(r, mat):
    g = lathe([(r, 0), (r * 0.88, 0.0015), (r * 0.72, 0.0005)], mat, 10)
    g.add(lathe([(r * 0.71, 0.0005), (0, 0.0021)], mat, 8))
    return g.add(prism(rect(r * 1.15, r * 0.2), 0.0024, "void", c=0, side=False))


@part
def _rivet(r, mat):
    return lathe([(r, 0), (r * 0.62, r * 0.55), (0, r * 0.68)], mat, 6)


@part
def _screw(r, mat):
    g = lathe([(r, 0), (r * 0.94, r * 0.42), (r * 0.42, r * 0.66)], mat, 8)
    return g.add(prism(circle(r * 0.44, 6), r * 0.67, "void", c=0, side=False))


@part
def _velcro(w, h, mat):
    return prism(rect(w, h, 0.002, 1), 0.0022, mat, c=0)


@part(res=0.7)
def _hinge(L, mat):
    g = prism(rect(L, 0.03), 0.002, mat, c=0.0006)
    g.add(bar(circle(0.0035, 8), L, mat, c=0), place(0, 0, 0.003))
    for x in (-L * 0.32, L * 0.32):
        for y in (-0.0095, 0.0095):
            g.add(_rivet(0.0022, "alu").geo, place(x, y, 0.002))
    return g


@part(res=0.35)
def _seat_track(pitches, mat):
    """The kit's, its holes from three points a side instead of four and without the walls of its outer edges."""
    w, sl, R, th = 0.030, 0.0052, 0.0066, 0.0045
    L, g, a = pitches * IN, Geo(), math.acos(0.0052 / 0.0066)
    inner = [(R * math.cos(t), -L / 2 + (k + 0.5) * IN + R * math.sin(t)) for k in range(pitches) for t in (-a, 0, a)]
    pts = np.array([(sl, -L / 2)] + inner + [(sl, L / 2), (w / 2, L / 2), (w / 2, -L / 2)])[::-1]
    for q in (pts, pts[::-1] * [-1, 1]):
        g.add(prism(q, th, mat, c=0))
    return g.add(prism(rect(0.0145, L), 0.0004, "steel-dark", c=0, side=False))


@part(res=0.7)
def _connector(r, L, mat):
    g = prism(rect(r * 2.6, r * 2.6, r * 0.35, 1), 0.0025, mat, c=0.0006)
    g.add(lathe([(r * 0.86, 0.0025), (r * 0.86, 0.0068), (r * 0.9, 0.0155), (r * 0.78, 0.0168), (r * 0.76, L * 0.8), (r * 0.55, L), (0, L)], mat, 12))
    a = np.arange(20) / 20 * 2 * math.pi
    q = r * 1.05 * (1 - 0.07 * (np.arange(20) % 2))
    g.add(prism(np.stack([np.cos(a) * q, np.sin(a) * q], 1), 0.0075, mat, c=0), place(0, 0, 0.0072))
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(_rivet(0.0018, "steel-dark").geo, place(sx * r * 1.05, sy * r * 1.05, 0.0025))
    return g


@part
def _led(r, mat):
    g = lathe([(r * 1.7, 0), (r * 1.1, 0.0016)], "black-anod", 8)
    return g.add(lathe([(r, 0.0008), (r * 0.8, 0.0028), (0, 0.0036)], mat, 7))


LIGHTER = {
    "quarter": lambda g, w, h, z: _quarter(w / 2, g.slots[0]), "rivet": lambda g, w, h, z: _rivet(w / 2, g.slots[0]), "screw": lambda g, w, h, z: _screw(w / 2, g.slots[0]),
    "velcro": lambda g, w, h, z: _velcro(w, h, g.slots[0]), "hinge": lambda g, w, h, z: _hinge(w, g.slots[0]), "led": lambda g, w, h, z: _led(w / 3.4, g.slots[1]),
    "seat_track": lambda g, w, h, z: _seat_track(round(h / IN), g.slots[0]), "connector": lambda g, w, h, z: _connector(w / 2.6, z, g.slots[0]),
}


def lighter(g, seen=None):
    """The kit's small fasteners in a finished module, changed for the ones above."""
    from .scene import _at_res
    seen = set() if seen is None else seen

    def swap(c):
        if isinstance(c, Group):
            return lighter(c, seen)
        make = LIGHTER.get(c.name)
        if not make:
            return c
        lo, hi = c.geo.bounds()
        return _at_res(make(c.geo, *(round(float(hi[k] - (lo[k] if k < 2 else 0)), 5) for k in range(3))), c.res)
    if id(g) not in seen:
        seen.add(id(g))
        g.items = [(swap(c), *rest) for c, *rest in g.items]
        g.nodes = [(i, swap(c), *rest) for i, c, *rest in g.nodes]
    return g


# ---------------------------------------------------------------- outlines
def skin(g, V, N, UV, mat):
    """A patch of cloth or shell: Geo.grid, wound so that it faces the way its normals say."""
    F = np.cross(np.gradient(V, axis=0), np.gradient(V, axis=1))
    return g.grid(V, N, UV, mat, flip=(F * N).sum() < 0)


def rounded(pts, r, seg=6):
    """A polygon with its corners rounded by r, counter-clockwise whichever way it was given."""
    P = [np.asarray(p, float) for p in pts]
    if sum(a[0] * b[1] - a[1] * b[0] for a, b in zip(P, P[1:] + P[:1])) < 0:
        P = P[::-1]
    out = []
    for i, p in enumerate(P):
        a, b = P[i - 1] - p, P[(i + 1) % len(P)] - p
        a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
        half = math.acos(np.clip(a @ b, -1, 1)) / 2
        m = (a + b) / np.linalg.norm(a + b)
        c = p + m * r / math.sin(half)
        t0, t1 = p + a * r / math.tan(half) - c, p + b * r / math.tan(half) - c
        w0, w1 = math.atan2(t0[1], t0[0]), math.atan2(t1[1], t1[0])
        d = (w1 - w0) % (2 * math.pi)
        out += [(c[0] + r * math.cos(w0 + d * k / seg), c[1] + r * math.sin(w0 + d * k / seg)) for k in range(seg + 1)]
    return np.array(out)


def grown(P, d):
    """An outline moved outwards by d (inwards: negative)."""
    P = np.asarray(P, float)
    return P + _loop(P)[5] * d


def along(P, step, start=0.0):
    """Evenly spaced places on an outline: (x, y, direction in degrees)."""
    P = np.asarray(P, float)
    Q = np.concatenate([P, P[:1]])
    d = np.diff(Q, axis=0)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(d, axis=1))])
    n = max(1, round(s[-1] / step))
    out = []
    for k in range(n):
        q = (start + (k + 0.5) / n) % 1 * s[-1]
        i = min(len(d) - 1, int(np.searchsorted(s, q, "right")) - 1)
        p = Q[i] + d[i] * (q - s[i]) / max(1e-9, s[i + 1] - s[i])
        out.append((p[0], p[1], math.degrees(math.atan2(d[i][1], d[i][0]))))
    return out


# ---------------------------------------------------------------- windows
@part(res=0.8)
def sash(outline, steps, top=0.02):
    """A deep window frame seen from inside: rings that step in towards the glass. steps: (depth of this ring, how much narrower the next, material)."""
    g = Geo()
    P, z = np.asarray(outline, float), top
    for d, inn, mat in steps:
        g.add(prism(P, 0.001, mat, c=0, side=False, z=z - 0.001, holes=[grown(P, -inn)], hole_depth=d))
        P, z = grown(P, -inn), z - d
    return g


@part(res=0.8)
def frame_ring(outline, w, t, mat="black-anod", c=0.003):
    """A flat ring round an opening, w wide, standing t out."""
    return prism(grown(outline, w), t, mat, c=c, holes=[np.asarray(outline, float)], hole_depth=t)


@part
def cap_bolt(r=0.0052, mat="steel"):
    """Socket-head bolt on its washer: the bright dots round every Cupola window."""
    g = lathe([(r * 1.5, 0), (r * 1.5, r * 0.22), (r, r * 0.25), (r, r * 0.95), (r * 0.86, r * 1.1), (r * 0.5, r * 1.1)], mat, 12)
    return g.add(lathe([(r * 0.5, r * 1.1), (r * 0.46, r * 0.4), (0, r * 0.4)], "void", 6))


@part
def _wheel():
    """Hand wheel of a window shutter, 96 mm: a rim, three spokes, a hub, a folding grip."""
    rim = [(0.046 + 0.0062 * math.cos(a), 0.018 + 0.0062 * math.sin(a)) for a in np.linspace(-math.pi, math.pi, 11)]
    g = lathe(rim, "black-anod", 30)
    for k in range(3):
        g.add(prism(rect(0.036, 0.011, 0.002, 2, 0.028, 0), 0.006, "alu-bead", c=0.0015, back=True), euler(0, 0, k * 120 + 30) @ place(0, 0, 0.012))
    g.add(lathe([(0.014, 0.0), (0.014, 0.024), (0.011, 0.028), (0.005, 0.028)], "alu-bead", 20))
    g.add(prism(circle(0.0065, 6), 0.0045, "steel", c=0.0008), place(0, 0, 0.028))
    g.add(lathe([(0.0055, 0.018), (0.0055, 0.026), (0.0092, 0.028), (0.0102, 0.046), (0.0088, 0.062), (0.006, 0.066), (0, 0.0665)], "plastic-black", 16), place(0.046, 0, 0))
    return g


@part
def _wheel_box():
    """The shutter's gearbox on the window frame."""
    g = prism(rects(0.105, 0.085, (0.02, 0.02, 0.006, 0.006), 4), 0.03, "black-anod", c=0.003)
    g.add(prism(circle(0.034, 28), 0.008, "alu-bead", c=0.002), place(0, 0, 0.03))
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(cap_bolt(0.0042).geo, place(sx * 0.043, sy * 0.032, 0.03))
    return g


def shutter_wheel(g, id, x, y, z=0, rz=0, label="Window shutter", n=1):
    """A window's shutter hand wheel: three turns from open to shut. Adds to group g."""
    k = Group("shutter")
    k.add(_wheel_box())
    k.control(id, "crank", _wheel(), 0, 0, 0.038, axis=(0, 0, -1), range=(0, 1080), value=0, shape="wrap", at=(0.046, 0, 0.046), out=(0, 0, 1), along=(0, 0, 1), radius=0.0098, label=label, use=id)
    k.label(f"WINDOW {n} SHUTTER", 0, 0.0365, 0.0304, h=0.0038, color="#e6e6e0")
    k.label("OPEN ↺    ↻ CLOSE", 0, -0.0372, 0.0304, h=0.0034, color="#e6e6e0")
    g.add(k, x, y, z, rz=rz)


@part(res=0.5)
def _shutter(outline, hinge, seed=0):
    """An outer window shutter, closed: a stiff rim, a quilted blanket on either side. Looks along +z into the room; origin on its hinge,
    a tube along x over its upper edge. hinge: how far that is above the outline's own origin."""
    P = np.asarray(outline, float) - (0, hinge)
    g = prism(P, 0.030, "alu-bead", c=0.004, back=True, z=-0.012, holes=[grown(P, -0.032)], hole_depth=0.006)
    lo, hi = P.min(0), P.max(0)
    Q = grown(P, -0.030)
    # the blanket: rows of pillows, each point pulled inside the rim
    y = np.linspace(Q[:, 1].min(), Q[:, 1].max(), 31)
    E = np.concatenate([Q, Q[:1]])
    def half(v):
        x = [a[0] + (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]) for a, b in zip(E, E[1:]) if (a[1] - v) * (b[1] - v) <= 0 and a[1] != b[1]]
        return max(x) if x else 0.0
    w = np.array([max(half(min(max(v, y[0] + 1e-4), y[-1] - 1e-4)), 0.02) for v in y])
    u = np.linspace(-1, 1, 41)
    X, Y = u[:, None] * w[None], np.repeat(y[None], 41, 0)
    puff = np.abs(np.cos(X / 0.105 * math.pi) * np.sin((Y - y[0]) / (y[-1] - y[0]) * 5 * math.pi)) ** 0.45
    for s in (1, -1):
        Z = (0.010 if s > 0 else -0.012) + s * (0.0115 * puff + 0.0010 * noise3(np.stack([X.ravel() * 40, Y.ravel() * 40, np.full(X.size, seed + s * 3.1)], 1), seed).reshape(X.shape))
        V = np.stack([X, Y, Z], 2)
        N = np.cross(np.gradient(V, axis=0), np.gradient(V, axis=1))
        N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
        skin(g, V, N if s > 0 else -N if (N[..., 2].mean() > 0) else N, np.stack([X, Y], 2), "shutter-quilt")
    # tape sewn along the valleys, on the side that is seen from inside
    for k in range(1, 5):
        v = y[0] + (y[-1] - y[0]) * k / 5
        e = half(v) - 0.004
        g.add(strap([(-e, v, 0.0112), (e, v, 0.0112)], 0.011, (0, 0, 1), "seam", 0.0010, smooth=False))
    for x, v, a in along(grown(P, -0.016), 0.085):
        g.add(_rivet(0.0035, "steel").geo, place(x, v, 0.018))
    # two arms up to the shaft that turns it
    top = hi[1]
    for s in (-1, 1):
        g.add(prism(rounded([(s * 0.12 - 0.016, top - 0.09), (s * 0.12 + 0.016, top - 0.09), (s * 0.12 + 0.016, 0.02), (s * 0.12 - 0.016, 0.02)], 0.006, 2), 0.008, "alu-cast", c=0.002, back=True, z=0.018))
    return g.add(tube([(-0.19, 0, 0.012), (0.19, 0, 0.012)], 0.013, "steel", 14, smooth=False))


def shutter(g, id, outline, crank, hinge, z, n=1, swing=112):
    """A window's outer shutter, standing open. The crank's node drives it (`follow`, src/station/kit/module.ts): three turns of the wheel shut
    it. Its light is baked shut, where the lamps shine on it through the glass; open, it takes the light of the air by the window."""
    k = Group("outer shutter")
    k.add(_shutter(outline, hinge, n))
    k.label(f"SHUTTER W{n}", 0, float(np.asarray(outline)[:, 1].max()) - hinge - 0.016, 0.0184, h=0.0075, color="#23262a")
    shut = place(0, hinge, z)
    g.control(id, "crank", k, M=shut @ euler(swing, 0, 0), axis=(-1, 0, 0), range=(0, swing), value=0, shape="wrap", baked=shut)
    g.nodes[-1][3]["follow"] = [crank, round(swing / 1080, 5)]


@part
def thumb_knob(r=0.009, mat="plastic-white"):
    """Small fluted knob that holds the scratch pane."""
    a = np.arange(20) / 20 * 2 * math.pi
    q = r * (1 - 0.1 * (np.arange(20) % 2))
    g = lathe([(r * 1.25, 0), (r * 1.25, 0.002), (r * 0.5, 0.003), (r * 0.5, 0.006)], "steel", 14)
    return g.add(prism(np.stack([np.cos(a) * q, np.sin(a) * q], 1), 0.009, mat, c=0.0015, back=True), place(0, 0, 0.005))


@part
def pull_tab(mat="orange"):
    """The orange cloth tab at each window's edge."""
    g = strap([(0, 0.02, 0.001), (0, 0.004, 0.0015), (0.001, -0.012, 0.006), (0.002, -0.032, 0.004)], 0.014, (0, 0.05, 1), mat, 0.001)
    return g.add(screw(0.003).geo, place(0, 0.013, 0.002))


# ---------------------------------------------------------------- cameras
@part(res=1.3)
def camera_body():
    """A big still camera, lens mount at the origin looking +z, top +y."""
    g = prism(rounded([(-0.078, -0.052), (0.074, -0.052), (0.074, 0.03), (0.034, 0.036), (0.026, 0.062), (-0.024, 0.062), (-0.032, 0.036), (-0.078, 0.032)], 0.006, 3), 0.05, "plastic-black", c=0.005, back=True).moved(place(0, 0, -0.052))
    # hand grip, screen, eyepiece, dials, shutter button, hot shoe
    g.add(prism(rect(0.032, 0.082, 0.012, 5), 0.05, "rubber", c=0.009, back=True), place(-0.066, -0.012, -0.03))
    g.add(prism(rect(0.074, 0.052, 0.003, 2), 0.003, "black", c=0.001), place(0.0, -0.014, -0.052, ry=180))
    g.add(prism(rect(0.066, 0.046, 0.001, 1), 0.0004, "glass-dark", c=0, side=False), place(0.0, -0.014, -0.0554, ry=180))
    g.add(prism(rect(0.034, 0.026, 0.006, 3), 0.014, "rubber", c=0.003, holes=[rect(0.02, 0.013, 0.003, 2)], hole_depth=0.01), place(0, 0.04, -0.052, ry=180))
    g.add(knurl(0.0125, 0.009, 22, "plastic-black"), place(0.054, 0.031, -0.026, rx=-90))
    g.add(knurl(0.0085, 0.007, 18, "plastic-black"), place(-0.05, 0.032, -0.012, rx=-90))
    g.add(lathe([(0.006, 0), (0.006, 0.004), (0.004, 0.0055), (0, 0.0056)], "steel", 14), place(-0.068, 0.028, 0.004, rx=-70))
    g.add(prism(rect(0.021, 0.019), 0.002, "steel", c=0.0005, holes=[rect(0.012, 0.012)]), place(0, 0.062, -0.026, rx=-90))
    for i in range(4):
        g.add(prism(circle(0.0036, 10), 0.002, "plastic-grey", c=0.0007), place(-0.055, 0.016 - i * 0.012, -0.052, ry=180))
    return g.add(lathe([(0.034, -0.002), (0.034, 0.003), (0.0305, 0.004)], "steel", 28))


@part(res=1.2)
def camera_lens(kind="zoom"):
    """kind: 'wide', 'zoom' (24-70), 'tele' (400 mm, white). Mount at z = 0."""
    if kind == "tele":
        P, m, front = [(0.031, 0), (0.033, 0.012), (0.033, 0.05), (0.037, 0.056), (0.037, 0.11), (0.041, 0.118), (0.041, 0.165), (0.06, 0.2), (0.06, 0.3), (0.063, 0.302), (0.063, 0.33), (0.0625, 0.4), (0.059, 0.4), (0.058, 0.33)], "cream", 0.056
        grips = [(0.0335, 0.016, 0.03), (0.0415, 0.122, 0.036), (0.0605, 0.215, 0.03)]
    elif kind == "zoom":
        P, m, front = [(0.031, 0), (0.035, 0.008), (0.038, 0.016), (0.038, 0.1), (0.041, 0.105), (0.041, 0.122), (0.045, 0.126), (0.049, 0.165), (0.0475, 0.165), (0.04, 0.124)], "plastic-black", 0.038
        grips = [(0.0385, 0.022, 0.026), (0.0385, 0.06, 0.03)]
    else:
        P, m, front = [(0.031, 0), (0.035, 0.008), (0.036, 0.04), (0.04, 0.05), (0.042, 0.075), (0.044, 0.09), (0.0425, 0.09), (0.036, 0.07)], "plastic-black", 0.035
        grips = [(0.0365, 0.014, 0.022)]
    g = lathe(P, m, 36)
    zf = P[-1][1] - 0.001
    g.add(lathe([(P[-1][0], zf), (front * 0.86, zf - 0.006), (front * 0.8, zf - 0.007)], "black", 32))
    # the front element: a dark dome that mirrors the room
    g.add(lathe([(front * 0.82, zf - 0.008), (front * 0.6, zf - 0.003), (front * 0.3, zf), (0, zf + 0.0008)], "coated-glass", 32))
    for r, z, L in grips:
        k = lathe([(r, 0)] + [(r + (0.0016 if q % 2 else 0.0002), L * (q + 0.5) / 14) for q in range(14)] + [(r, L)], "rubber", 30)
        g.add(k, place(0, 0, z))
    if kind == "tele":
        g.add(lathe([(0.0608, 0.29), (0.0608, 0.294)], "red-paint", 36))
        g.add(prism(rect(0.03, 0.07, 0.006, 3), 0.012, "cream", c=0.002, back=True), place(0, -0.072, 0.12, rx=90))
        g.add(prism(rect(0.022, 0.03, 0.003, 2), 0.036, "cream", c=0.003, back=True), place(0, -0.036, 0.135, rx=90))
    return g


def still_camera(lens="zoom", tag="CAM 3", strap_=True, seed=0):
    """Camera with its lens on. Origin at the lens mount, looks along +z, top +y."""
    g = Group("camera")
    g.add(camera_body())
    g.add(camera_lens(lens))
    g.label(tag, 0.053, 0.012, -0.0014, h=0.0042, style="plate")
    g.label(f"S/N {1003 + seed * 17}", 0, 0, h=0.0024, color="#d8dde2", M=place(0, -0.046, -0.0524, ry=180))
    if strap_:
        g.add(unique(strap([(-0.078, 0.022, -0.026), (-0.1, 0.03, -0.03), (-0.13, -0.03, -0.07), (-0.09, -0.11, -0.1), (0.0, -0.13, -0.09), (0.09, -0.1, -0.07), (0.115, -0.02, -0.05), (0.09, 0.028, -0.03), (0.074, 0.022, -0.026)], 0.02,
                           [(-1, 0, 0.1), (-1, 0.2, 0.3), (-1, 0, 0), (-0.4, -1, 0), (0, -1, 0), (0.6, -1, 0), (1, 0, 0), (1, 0.3, 0.2), (1, 0, 0.1)], "webbing-black", 0.0016), "strap", 0.5))
    return g


# ---------------------------------------------------------------- robotics workstation
@part
def _mon_shell(w, h, d):
    g = prism(rect(w, h, 0.008, 4), d, "black", c=0.004, back=True, holes=[rect(w - 0.05, h - 0.075, 0.004, 2, 0, 0.0135)], hole_depth=0.008)
    g.add(prism(rect(w - 0.05, h - 0.075, 0, 1, 0, 0.0135), 0.0003, "glass-dark", c=0, side=False), place(0, 0, d - 0.008))
    for s in (-1, 1):  # vent slots on both sides
        for k in range(5):
            g.add(prism(rect(d * 0.6, 0.004, 0.0018, 2), 0.0003, "void", c=0, side=False), place(s * (w / 2 + 0.0001), 0.03 - k * 0.012, d / 2, ry=90 * s))
    return g


def monitor(id, page, n=1, w=0.31, h=0.27, d=0.075):
    """Video monitor: bezel, picture, a row of soft keys and two knobs under it."""
    g = Group("monitor")
    g.add(_mon_shell(w, h, d))
    g.screen(page, w - 0.056, h - 0.081, 0, 0.0135, d - 0.0068)
    y = -h / 2 + 0.022
    g.label(f"MONITOR {n}", -w / 2 + 0.036, y, d + 0.0004, h=0.005, color="#e6e6e0")
    for i in range(5):
        button(g, f"{id}:key{i}", -0.052 + i * 0.023, y, d, f"Monitor {n} " + ("VID 1", "VID 2", "SPLIT", "ZOOM", "MENU")[i], 0.017, 0.013, "key-lit" if i == n - 1 else "plastic-grey")
    knob(g, f"{id}:brt", w / 2 - 0.052, y, d, f"Monitor {n} brightness", 0.0085, value=30)
    knob(g, f"{id}:con", w / 2 - 0.024, y, d, f"Monitor {n} contrast", 0.0085, value=-20)
    for s in (-1, 1):
        g.add(screw(0.003), s * (w / 2 - 0.01), h / 2 - 0.011, d)
    g.add(velcro(0.05, 0.02), w / 2 - 0.05, h / 2 - 0.013, d)
    return g


def control_panel(id, w=0.40, h=0.235):
    """The arm's display and control panel: rows of lit keys, guarded switches, two rate knobs."""
    g = Group("dcp")
    g.add(box(w, h, 0.045, "black", 0.004, r=0.01))
    z, ink = 0.045, "#e6e6e0"
    g.add(plate(w - 0.02, h - 0.02, 0.0015, 0.006, "black-anod", 0.0006), 0, 0, z)
    z += 0.0015
    g.label("DISPLAY AND CONTROL PANEL", 0.02, h / 2 - 0.02, z + 0.0004, h=0.0052, color=ink)
    names = ("JOG", "SINGLE", "MANUAL", "AUTO", "PAUSE", "PROC", "FOR", "POR", "CAM L", "CAM R", "TIP", "BASE", "VERN", "COARSE", "HOLD", "ACK")
    for i, t in enumerate(names):
        x, y = -w / 2 + 0.05 + (i % 4) * 0.036, h / 2 - 0.055 - (i // 4) * 0.036
        button(g, f"{id}:{t.lower().replace(' ', '')}", x, y, z, t.title(), 0.028, 0.02, "key-lit" if i in (2, 6, 9, 12) else "key-dim")
        g.label(t, x, y - 0.0145, z + 0.0004, h=0.0032, color=ink)
    for i, t in enumerate(("SAFING", "BRAKES", "ARM PWR")):
        x = 0.045 + i * 0.05
        toggle(g, f"{id}:sw{i}", x, h / 2 - 0.07, z, t.title(), guard=i != 1)
        g.label(t, x, h / 2 - 0.1, z + 0.0004, h=0.0036, color=ink)
    for i, t in enumerate(("RATE", "GRAPPLE")):
        x = 0.06 + i * 0.07
        knob(g, f"{id}:kn{i}", x, -0.045, z, t.title(), 0.016, value=-40 + i * 70)
        g.label(t, x, -0.075, z + 0.0004, h=0.0036, color=ink)
        for k in range(9):
            a = math.radians(-120 + k * 30)
            g.label("|", x + math.sin(a) * 0.0235, -0.045 + math.cos(a) * 0.0235, z + 0.0004, h=0.003, color=ink, rz=-math.degrees(a))
    for i in range(6):
        g.add(led(0.0018, "led-green" if i != 3 else "led-amber"), w / 2 - 0.016, h / 2 - 0.05 - i * 0.014, z)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(screw(0.003), sx * (w / 2 - 0.017), sy * (h / 2 - 0.017), z)
    g.add(velcro(0.06, 0.025), -w / 2 + 0.07, -h / 2 + 0.022, z)
    return g


@part(res=1.2)
def _stick():
    """Rotational hand controller: a moulded pistol grip, pivot at the origin, standing along +z."""
    rings = [(0.017, 0.021, 0.0, 0.0), (0.0165, 0.020, 0.012, 0.0), (0.0185, 0.0235, 0.03, 0.001), (0.0175, 0.022, 0.052, 0.002), (0.0195, 0.0245, 0.074, 0.003), (0.021, 0.027, 0.096, 0.006), (0.0195, 0.027, 0.112, 0.010), (0.012, 0.018, 0.122, 0.012), (0.002, 0.003, 0.1245, 0.012)]
    n, g = 20, Geo()
    a = np.linspace(0, 2 * math.pi, n + 1)
    V = np.array([[(rx * math.cos(t), ry * math.sin(t) * (1.0 if math.sin(t) > 0 else 0.9 + 0.05 * math.cos(q * 2.2)) + dy, z + 0.03) for q, (rx, ry, z, dy) in enumerate(rings)] for t in a])
    du, dv = np.gradient(V, axis=0), np.gradient(V, axis=1)
    du[0] = du[-1] = V[1] - V[-2]
    N = np.cross(du, dv)
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    skin(g, V, N, np.stack([np.repeat((a * 0.02)[:, None], len(rings), 1), V[:, :, 2]], 2), "plastic-black")
    # bellows under it, trigger, the hat switch on top
    g.add(lathe([(0.034, 0.0)] + [(0.032 - 0.0022 * k - (0.004 if k % 2 else 0), 0.004 + k * 0.0042) for k in range(7)] + [(0.017, 0.032)], "rubber", 24))
    g.add(prism(rect(0.012, 0.026, 0.004, 3), 0.007, "plastic-red", c=0.0025, back=True), place(0, 0.027, 0.105, rx=-90))
    return g.add(lathe([(0.0055, 0), (0.0045, 0.004), (0.006, 0.0065), (0.004, 0.0085), (0, 0.0088)], "plastic-grey", 12), place(0, -0.004, 0.1525))


def rot_controller(id):
    """Right hand: turns the arm's tip."""
    g = Group("rhc")
    g.add(box(0.13, 0.13, 0.055, "alu-cast", 0.004, r=0.012))
    g.add(plate(0.1, 0.1, 0.002, 0.02, "black", 0.0008), 0, 0, 0.055)
    g.control(id, "lever", _stick(), 0, 0, 0.057, axis=(1, 0, 0), range=(-20, 20), value=0, spring=0, shape="wrap", at=(0, 0.002, 0.095), out=(0, -1, 0.2), along=(0, 0, 1), radius=0.021, label="Rotational hand controller", use=id)
    g.label("RHC", -0.045, -0.057, 0.0554, h=0.006)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(cap_bolt(0.0036), sx * 0.054, sy * 0.054 * (0.8 if sy < 0 else 1), 0.055)
    part_label(g, 0.022, -0.0575, 0.0554, ("P/N 51604-1003",), 0.0014)
    return g


@part(res=1.1)
def _tee():
    """Translational hand controller's knob: a square-ish head on a short shaft."""
    g = lathe([(0.022, 0.0), (0.021, 0.006), (0.0165, 0.008), (0.019, 0.012), (0.0145, 0.016), (0.017, 0.02), (0.009, 0.024), (0.009, 0.034)], "rubber", 22)
    return g.add(prism(rect(0.047, 0.047, 0.012, 5), 0.03, "plastic-black", c=0.008, back=True), place(0, 0, 0.033))


def trans_controller(id):
    """Left hand: moves the arm's tip. The bail round it guards it from floating knees."""
    g = Group("thc")
    g.add(box(0.15, 0.14, 0.05, "alu-cast", 0.004, r=0.01))
    g.add(plate(0.09, 0.09, 0.003, 0.012, "black", 0.001), 0, 0.004, 0.05)
    g.control(id, "lever", _tee(), 0, 0.004, 0.053, axis=(0, 1, 0), range=(-12, 12), value=0, spring=0, shape="pinch", at=(0, 0, 0.05), out=(0, 0, 1), along=(1, 0, 0), radius=0.024, label="Translational hand controller", use=id)
    g.add(_bail())
    g.label("THC", 0, -0.058, 0.0504, h=0.006)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(cap_bolt(0.0036), sx * 0.066, sy * 0.032, 0.05)
    return g


@part
def _bail():
    p = [(-0.062, -0.055, 0.05), (-0.062, -0.055, 0.12), (-0.058, -0.02, 0.135), (-0.058, 0.04, 0.135), (-0.05, 0.062, 0.128)]
    return tube(p + [(-x, y, z) for x, y, z in p[::-1]], 0.0045, "steel", 10, turn=8, cap=False)


# ---------------------------------------------------------------- cloth hung in folds, clothes, shoes
@part(res=0.8)
def drape(w, h, folds=7, deep=0.03, mat="curtain", seed=0, gather=0.55):
    """A curtain on a rail along its top edge (x across, y down from 0): pleats that are tight at the rail and loosen towards the hem."""
    R = rng(seed)
    nx, ny = folds * 10 + 1, 15
    ph = [R.uniform(-0.6, 0.6) for _ in range(folds + 1)]
    u, v = np.meshgrid(np.linspace(0, 1, nx), np.linspace(0, 1, ny), indexing="ij")
    wob = np.interp(u, np.linspace(0, 1, folds + 1), ph)
    a = u * folds * 2 * math.pi + wob * (0.4 + v) + 0.5 * np.sin(v * 3 + seed)
    amp = deep * (gather + (1 - gather) * v) * (1 + 0.35 * np.sin(u * 9 + seed))
    X = (u - 0.5) * w + 0.35 * amp * np.sin(2 * a)
    Z = amp * (np.sin(a) + 0.22 * np.sin(2.3 * a + 1.7 * v)) + 0.012 * np.sin(v * 5 + u * 4 + seed)
    Y = -v * h + 0.006 * np.sin(a * 0.5) * v
    V = np.stack([X, Y, Z], 2)
    N = np.cross(np.gradient(V, axis=1), np.gradient(V, axis=0))
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    g = Geo()
    UV = np.stack([u * w * 1.6, v * h], 2)
    skin(g, V, N, UV, mat)
    skin(g, V - N * 0.0012, -N, UV, mat)
    return g


def loft(rings, mat, bands=()):
    """Skin over rings of points [(m x 3), …], each going round the same way. bands: (first ring, last ring, other material)."""
    V = np.array([[tuple(p) for p in r] + [tuple(r[0])] for r in rings], float)
    du, dv = np.gradient(V, axis=1), np.gradient(V, axis=0)
    du[:, 0] = du[:, -1] = V[:, 1] - V[:, -2]
    N = np.cross(du, dv)
    c = V[:, :-1].mean(1)[:, None]
    if (N * (V - c)).sum() < 0:
        N = -N
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    s = np.concatenate([np.zeros((len(V), 1)), np.cumsum(np.linalg.norm(np.diff(V, axis=1), axis=2), 1)], 1)
    t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c[:, 0], axis=0), axis=1))])
    g = Geo()
    UV = np.stack([s, np.repeat(t[:, None], V.shape[1], 1)], 2)
    cuts = sorted({0, len(V) - 1, *(k for a, b, _ in bands for k in (a, b))})
    for a, b in zip(cuts, cuts[1:]):
        skin(g, V[a:b + 1], N[a:b + 1], UV[a:b + 1], next((m for i, j, m in bands if i <= a and b <= j), mat))
    return g


def egg(rx, ry, n=20, k=2.0, x=0.0, y=0.0):
    """A ring: an ellipse, squarer with a larger k."""
    a = np.arange(n) / n * 2 * math.pi
    c, s = np.cos(a), np.sin(a)
    q = (np.abs(c) ** k + np.abs(s) ** k) ** (-1 / k)
    return np.stack([x + rx * c * q, y + ry * s * q], 1)


@part(res=1.1)
def shoe(a="fabric-red", b="plastic-white", left=False):
    """A running shoe, 28 cm: toe towards +y, sole on z = 0."""
    n = 26
    ys = np.array([-0.138, -0.132, -0.11, -0.07, -0.02, 0.03, 0.075, 0.11, 0.132, 0.14])
    wx = np.array([0.012, 0.026, 0.034, 0.034, 0.033, 0.04, 0.046, 0.041, 0.026, 0.008])
    cx = np.array([0, 0, 0, 0.001, 0.004, 0.006, 0.005, 0.002, -0.001, -0.002]) * (1 if left else -1)
    top = np.array([0.055, 0.082, 0.088, 0.083, 0.09, 0.082, 0.062, 0.052, 0.042, 0.03])
    def ring(i, z0, z1, k, f=1.0):
        q = egg(wx[i] * f, (z1 - z0) / 2, n, k)
        return [(cx[i] + x, ys[i] * (1 if f == 1 else 0.985), (z0 + z1) / 2 + y) for x, y in q]
    g = loft([ring(i, 0.018, top[i], 2.3, 0.94) for i in range(10)], a)
    lift = np.array([0.012, 0.004, 0, 0, 0.002, 0.001, 0.001, 0.005, 0.013, 0.02])
    g.add(loft([ring(i, lift[i], 0.027 + lift[i] * 0.6 + (0.006 if i < 4 else 0), 4.0, 1.06) for i in range(10)], b))
    # opening, tongue, laces, a flash on the side
    g.add(lathe([(0.021, 0), (0.026, 0.003), (0.024, 0.008), (0.018, 0.006), (0.016, -0.02)], "nomex-black", 18), Matrix.Translation((0, -0.075, 0.083)) @ Matrix.Diagonal((1.0, 1.7, 1, 1)))
    for k in range(5):
        y = -0.018 + k * 0.017
        z = 0.0915 - 0.0055 * k ** 1.25
        g.add(tube([(-0.021, y - 0.004, z - 0.013), (-0.011, y, z - 0.001), (0.0, y + 0.002, z + 0.002), (0.011, y, z - 0.001), (0.021, y - 0.004, z - 0.013)], 0.0021, b, 6, turn=16))
    for s in (-1, 1):
        for q in range(3):
            y = -0.045 + q * 0.024
            g.add(strap([(s * 0.0325, y, 0.03), (s * 0.034, y + 0.01, 0.048), (s * 0.029, y + 0.022, 0.066)], 0.008, (s, 0, 0.15), b, 0.0008))
    return g


def run(g, frame, u0, u1, n=3, y=-0.122, seed=0, mats=("cable-white", "cable-blue", "cable-white", "cable-black", "cable-grey")):
    """Cables clipped along a corner cover between its lamp and its rail, plugged in at both ends. frame(u): the corner's frame at u."""
    R = rng(seed + 61)
    for q in range(n):
        r = (0.0042, 0.0033, 0.005, 0.0038, 0.0045)[(q + seed) % 5]
        a, b = u0 + 0.06 * q + R.uniform(0, 0.03), u1 - 0.07 * q - R.uniform(0, 0.03)
        yy, z = y + 0.009 * (q % 2), 0.010 + 0.0085 * q
        pts = [frame(a) @ Vector((0, yy, 0.026)), frame(a) @ Vector((0, yy, 0.055))]
        d = 1 if b > a else -1
        m = max(2, int(abs(b - a) / 0.42))
        pts += [frame(a + d * 0.05) @ Vector((0, yy, 0.046))]
        for k in range(1, m):
            pts.append(frame(a + (b - a) * k / m) @ Vector((0, yy + R.uniform(-0.005, 0.005), z + (R.uniform(0.0, 0.012) if k % 2 else 0))))
        pts += [frame(b - d * 0.05) @ Vector((0, yy, 0.046)), frame(b) @ Vector((0, yy, 0.055)), frame(b) @ Vector((0, yy, 0.026))]
        g.add(cable(pts, r, mats[(q + seed) % len(mats)], 7, turn=11, tags=[f"W{R.randint(1000, 9999)} P{q + 1}"], seed=seed * 7 + q))
        for u in (a, b):
            g.add(connector(0.0115), M=frame(u) @ place(0, yy, 0, s=0.89))
    m = max(2, int(abs(u1 - u0) / 0.75))
    for k in range(1, m):
        g.add(tie_block(n), M=frame(u0 + (u1 - u0) * k / m) @ place(0, y + 0.004, 0))


@part
def tie_block(n):
    """A strap of Velcro over the bundle, on its patch."""
    h = 0.016 + 0.0085 * n
    g = prism(rect(0.022, 0.05, 0.002, 2), 0.0016, "velcro-black", c=0.0004)
    return g.add(strap([(0, -0.024, 0.001), (0, -0.017, h * 0.7), (0, 0.0, h), (0, 0.017, h * 0.7), (0, 0.024, 0.001)], 0.016, [(0, -1, 0.3), (0, -0.8, 0.8), (0, 0, 1), (0, 0.8, 0.8), (0, 1, 0.3)], "velcro-black", 0.0012))


_sewn = {}


def bag(w, h, d, mat="nomex", seed=0, tag="", contents="", web="webbing"):
    """soft.bag, but bags of one size share one sewn shape (body, webbing and zip are most of a cell's download): only the cloth's
    colour, the card and the angle differ. Two shapes a size, so that neighbours are not twins."""
    k = (w, h, d, seed % 2 if w < 0.6 else 0)
    if k not in _sewn:
        b = soft.bag(w, h, d, "nomex", k[3], tag=None)
        skin = BVHTree.FromPolygons(b.items[0][0].geo.v[0].tolist(), b.items[0][0].geo.t[0].tolist(), all_triangles=True)
        a = math.radians(90 + (28 if h > 0.2 else 16))
        o, r = Vector((0, 0, d * 0.45)), Vector((0, math.cos(a), math.sin(a)))
        hit, n, _, _ = skin.ray_cast(o + r * 2, -r)
        _sewn[k] = b, basis(hit + n * 0.0016, (1, 0, 0), Vector(n).cross(Vector((1, 0, 0))))
    b, C = _sewn[k]
    g = Group("bag")
    g.add(b, mats={"nomex": mat, "webbing": web})
    if tag:
        g.add(plate(0.105, 0.07, 0.0012, 0.003, "tape-white", 0.0004), M=C)
        g.label(tag + "\n" + contents, 0, 0, style="card", h=0.0042, w=0.1, hh=0.065, seed=seed, M=C @ place(0, 0, 0.0016))
    return g


def stuffed(id, code, seed=0):
    """A rack of soft bags under bungees, as racks.soft, from shared bags."""
    from .racks import H, IW, W as RW, frame
    R = rng(seed * 17 + 5)
    g = frame(code)
    g.add(plate(IW, H - 0.06, 0.002, 0, "nomex", 0), 0, 0, -0.17, res=0.25)
    tags = [("CTB 0.5  S/N 1033", "CLOTHING · CREW 4"), ("CTB 1.0  S/N 1147", "FOOD · DINNER"), ("CTB 1.0  S/N 1212", "TOWELS · WIPES"), ("CTB 0.5  S/N 0981", "EVA SPARES"), ("CTB 2.0  S/N 0417", "TRASH · RETURN"), ("CTB 1.0  S/N 0655", "FILTERS · HOSES")]
    rows = [(2, "nomex"), (1, "nomex"), (2, "nomex"), (1, "nomex-brown")]
    if seed % 2:
        rows = [(1, "nomex-blue"), (2, "nomex"), (2, "nomex"), (1, "nomex")]
    y, k, h = H / 2 - 0.04, 0, 0.375
    for cols, mat in rows:
        w = IW / cols
        for c in range(cols):
            t = tags[(k + seed) % len(tags)]
            g.add(bag(round(w - 0.03, 3), h - 0.03, 0.17, mat, seed + k, *t), -IW / 2 + (c + 0.5) * w + R.uniform(-0.006, 0.006), y - h / 2, -0.165, rz=R.uniform(-1.6, 1.6) + 180 * (k % 3 == 1 and cols == 1))
            k += 1
        y -= h + 0.002
    for i, (yy, sag) in enumerate(((0.36, 0.07), (-0.05, 0.075), (-0.47, 0.07))):
        g.add(soft.bungee((-RW / 2 + 0.02, yy, 0.008), (RW / 2 - 0.02, yy + 0.02 * (i - 1), 0.008), sag, mat=("webbing-blue", "webbing-black")[i % 2]))
    return g


def shoes(g, x, y, z, rz=0, mats=("fabric-red", "plastic-white"), rx=0):
    for s in (-1, 1):
        g.add(shoe(left=s < 0), M=place(x, y, z, rz=rz) @ place(s * 0.055, 0, 0, rx=rx, rz=s * -4), mats=dict(zip(("fabric-red", "plastic-white"), mats)))


# ---------------------------------------------------------------- exercise machines
TREAD_W, TREAD_L = 0.50, 1.34


@part
def _slat():
    """One rib of the running belt."""
    return prism(rect(TREAD_W, TREAD_L / 44 - 0.0025, 0.0015, 1), 0.012, "tread", c=0.002)


@part(res=0.8)
def _tread_frame():
    w, l = 1.02, 1.60
    g = prism(rect(w, l, 0.03, 5), 0.075, "white", c=0.004, holes=[rect(TREAD_W + 0.03, TREAD_L + 0.03, 0.012, 3)], hole_depth=0.05)
    for s in (-1, 1):
        g.add(prism(rect(0.05, l - 0.1, 0.008, 3), 0.018, "alu-bead", c=0.003), place(s * (TREAD_W / 2 + 0.045), 0, 0.075))
        g.add(prism(rect(0.12, 1.2, 0.01, 3), 0.003, "grip-black", c=0.001), place(s * 0.42, 0, 0.075))
    return g


@part
def _harness():
    """The runner's harness as it floats when nobody is in it: a padded belt, two shoulder straps, their pads and clips."""
    a = np.linspace(0, 2 * math.pi, 41)
    belt = [(0.17 * math.cos(t), 0.115 * math.sin(t), 0.012 * math.sin(2 * t)) for t in a]
    nn = [(math.cos(t), math.sin(t) * 1.4, 0) for t in a]
    g = strap(belt, 0.10, nn, "nomex", 0.012, smooth=False)
    g.add(strap([(x * 0.93, y * 0.93, z) for x, y, z in belt], 0.10, [(-x, -y, 0) for x, y, _ in nn], "nomex", 0.004, smooth=False))
    g.add(strap([(x * 1.09, y * 1.12, z) for x, y, z in belt], 0.045, nn, "webbing", 0.002, smooth=False))
    for s in (-1, 1):
        p = [(s * 0.075, 0.115, 0.03), (s * 0.085, 0.13, 0.17), (s * 0.095, 0.10, 0.33), (s * 0.10, 0.03, 0.42), (s * 0.095, -0.05, 0.41), (s * 0.07, -0.11, 0.30), (s * 0.03, -0.13, 0.15), (s * 0.05, -0.12, 0.03)]
        m = [(0, 1, 0), (0, 1, 0.1), (0, 0.9, 0.5), (0, 0.2, 1), (0, -0.5, 0.9), (0, -1, 0.3), (0, -1, 0), (0, -1, 0)]
        g.add(strap(p, 0.055, m, "nomex", 0.014, turn=6))
        g.add(strap([(x, y * 1.02, z + 0.004) for x, y, z in p], 0.026, m, "webbing", 0.016, turn=6))
        g.add(buckle_geo(), place(s * 0.076, 0.139, 0.08, rx=-90))
        g.add(tube([(s * 0.17, 0, 0.0), (s * 0.205, 0, -0.03), (s * 0.20, 0, -0.07), (s * 0.18, 0, -0.05), (s * 0.18, 0, -0.01)], 0.0035, "steel", 8))
    return g


def buckle_geo():
    from .soft import buckle
    return buckle().geo


@part
def _bungee_sock(L):
    """The white gathered sleeve over the treadmill's pull-down cord, along +z."""
    n = int(L / 0.012)
    prof = [(0.008, 0)] + [(0.026 + (0.007 if k % 2 else -0.003) + 0.002 * math.sin(k * 1.7), 0.01 + k * (L - 0.02) / n) for k in range(n + 1)] + [(0.008, L)]
    return lathe(prof, "nomex", 16)


def treadmill(id, seed=0):
    """The treadmill, flat on a wall in a rack's place: you stand on the wall to run. x across the belt, y along it, z the runner's up."""
    g = Group("treadmill")
    g.add(_tread_frame(), 0, 0, -0.01)
    g.add(plate(TREAD_W + 0.03, TREAD_L + 0.03, 0.002, 0, "void", 0), 0, 0, 0.012)
    for i in range(44):
        g.add(_slat(), 0, -TREAD_L / 2 + (i + 0.5) * TREAD_L / 44, 0.047)
    # hood over the motor, its louvres; the end cap over the other roller
    g.add(box(0.86, 0.12, 0.10, "white", 0.012, r=0.02), 0, 0.735, 0.0)
    g.add(grille(0.34, 0.075, "grey", "mesh"), -0.2, 0.735, 0.10)
    g.label("TREADMILL 2", 0.2, 0.752, 0.1004, h=0.018)
    g.label("CONSOLE T2-COL", 0.2, 0.718, 0.1004, h=0.008)
    g.add(box(0.86, 0.09, 0.085, "white", 0.012, r=0.02), 0, -0.745, 0.0)
    g.label("CAUTION\nMOVING BELT", 0.32, -0.745, 0.0854, style="caution", h=0.010, w=0.13, hh=0.055)
    part_label(g, -0.28, -0.745, 0.0854, ("P/N SEG46121650-301", "S/N 1002"), 0.0032)
    for s in (-1, 1):
        for q in range(8):
            g.add(lv_bolt(), s * 0.335, -0.7 + q * 0.2, 0.066)
        for y in (-0.42, 0.0, 0.42):
            g.label("← RUN", s * 0.42, y, 0.0684, h=0.014, color="#d8dad6", rz=90)
    # the two hand posts with their crossbar, and the display on it
    for s in (-1, 1):
        g.add(_post_tube(0.60), s * 0.40, 0.60, 0.06)
        g.add(_grip_foam(0.20), s * 0.40, 0.60, 0.44)
        g.handhold((s * 0.40, 0.60, 0.14), (s * 0.40, 0.60, 0.65), 0.0175, (0, -1, 0), "rail")
    g.add(bar(circle(0.0175, 16), 0.80, "steel", c=0.002), 0, 0.60, 0.40)
    g.handhold((-0.3, 0.60, 0.40), (0.3, 0.60, 0.40), 0.0175, (0, 0, 1), "rail")
    for s in (-1, 1):
        g.add(box(0.06, 0.06, 0.05, "black-anod", 0.004, r=0.01), s * 0.40, 0.60, 0.375)
    d = Group()
    d.add(box(0.30, 0.17, 0.045, "black", 0.004, r=0.012))
    d.add(plate(0.262, 0.123, 0.0003, 0.002, "glass-dark", 0), 0, 0.012, 0.0452)
    d.screen("tread", 0.256, 0.12, 0, 0.012, 0.0462)
    for i, (t, m) in enumerate((("START", "plastic-green"), ("−", "plastic-grey"), ("+", "plastic-grey"), ("STOP", "plastic-red"))):
        button(d, f"{id}:key{i}", -0.105 + i * 0.07, -0.066, 0.045, f"Treadmill {('start', 'slower', 'faster', 'stop')[i]}", 0.05, 0.018, m)
        d.label(t, -0.105 + i * 0.07, -0.066, 0.0514, h=0.0052, color="#f2f2ee")
    g.add(d, M=place(0, 0.615, 0.425) @ euler(62, 0, 0))
    # the pull-down cords, and the harness they end in
    for s in (-1, 1):
        g.add(box(0.07, 0.12, 0.035, "alu-bead", 0.004, r=0.01), s * 0.30, -0.05, 0.066)
        a, b = Vector((s * 0.30, -0.05, 0.10)), Vector((s * 0.21, -0.12, 0.36))
        dd = b - a
        M = dd.to_track_quat("Z", "Y").to_matrix().to_4x4()
        M.translation = a
        g.add(_bungee_sock(round(dd.length - 0.06, 3)), M=M)
        g.add(unique(tube([b - dd * 0.17, b - dd * 0.05, b + Vector((-s * 0.012, 0.01, 0.03))], 0.004, "webbing-black", 8), "cord", 0.4))
    g.add(_harness(), M=place(0, -0.14, 0.42, rx=-9, rz=5))
    # shoes on the hood's side, a towel through the crossbar
    shoes(g, -0.30, -0.36, 0.0665, 8, ("fabric-red", "plastic-white"))
    g.add(towel(0.22, 0.34, 1), M=place(-0.22, 0.60, 0.40) @ euler(90, 0, 0))
    g.solid(1.0, 1.6, 0.08, 0, 0, 0)
    return g


def lv_bolt():
    return cap_bolt(0.0046)


@part
def _post_tube(L):
    return lathe([(0.03, 0), (0.03, 0.02), (0.0195, 0.03), (0.0175, 0.034), (0.0175, L - 0.004), (0.014, L), (0, L)], "steel", 20)


@part
def _grip_foam(L, r=0.0235):
    return lathe([(0.0178, 0), (r - 0.002, 0.001), (r, 0.004), (r, L - 0.004), (r - 0.002, L - 0.001), (0.0178, L)], "rubber", 18)


@part(res=0.9)
def towel(w=0.24, h=0.34, seed=0, mat="towel"):
    """A towel hung over a bar (the x axis): two sides, a soft roll over the top."""
    n, m = 13, 17
    u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, m), indexing="ij")
    d = np.abs(v) * h
    side = np.sign(v) * (0.024 + 0.012 * np.sin(u * 3 + seed) * np.abs(v) + 0.008 * np.sin(u * 7 + v * 3 + seed))
    k = np.clip(np.abs(v) * h / 0.04, 0, 1)
    X = u * w / 2 * (1 - 0.1 * np.abs(v) * (1 + np.sin(seed + v)))
    V = np.stack([X, 0.026 * np.sqrt(np.maximum(0, 1 - k * k)) - np.maximum(0, d - 0.03), np.where(k < 1, np.sign(v) * 0.026 * k, side)], 2)
    N = np.cross(np.gradient(V, axis=0), np.gradient(V, axis=1))
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    if N[n // 2, m // 2][1] < 0:
        N = -N
    g = Geo()
    UV = np.stack([X, v * h], 2)
    skin(g, V, N, UV, mat)
    skin(g, V - N * 0.003, -N, UV, mat)
    for s in (-1, 1):  # woven border
        j = m - 2 if s > 0 else 1
        g.add(strap([tuple(p) for p in V[:, j] + N[:, j] * 0.0004], 0.016, [tuple(q) for q in N[:, j]], "nomex-blue", 0.0008, smooth=False))
    return g


@part
def _cyl(L, r):
    """A vacuum cylinder: polished tube between two flanged heads, along +x."""
    g = lathe([(0.02, 0), (r * 1.16, 0), (r * 1.18, 0.004), (r * 1.18, 0.024), (r, 0.03), (r, L - 0.03), (r * 1.18, L - 0.024), (r * 1.18, L - 0.004), (r * 1.16, L), (0.02, L), (0.02, L + 0.0001)], "alu", 36)
    g.add(lathe([(0.0175, L), (0.0175, L + 0.10), (0.024, L + 0.102), (0.024, L + 0.13), (0, L + 0.13)], "steel", 20))
    return g.moved(euler(0, 90, 0) @ place(0, 0, -L / 2))


@part
def _wheel_fly(r=0.12):
    g = lathe([(0.02, 0), (0.05, 0.0), (0.054, 0.008), (r * 0.78, 0.012), (r * 0.8, 0.0), (r, 0.0), (r, 0.034), (r * 0.8, 0.034), (r * 0.78, 0.022), (0.054, 0.026), (0.05, 0.04), (0, 0.04)], "alu-cast", 40)
    return g


@part(res=0.8)
def _girder(L, w=0.09, h=0.11, mat="blue-paint"):
    """A machined girder along x with lightening holes in its side."""
    H = [circle(0.03, 18, -L / 2 + (k + 0.5) * L / max(2, round(L / 0.16)), 0) for k in range(max(2, round(L / 0.16)))]
    g = prism(rect(L, h, 0.01, 3), w, mat, c=0.003, back=True, holes=H, hole_depth=w * 0.4).moved(place(0, w / 2, h / 2, rx=90))
    return g


def exerciser(id):
    """The resistive exercise machine on the deck, its bar lowered: x along the module, y across, z up. It pulls with vacuum cylinders."""
    g = Group("ared")
    # the platform you stand on, hung in its frame
    g.add(plate(0.86, 0.80, 0.022, 0.012, "grip-tan", 0.003), 0.03, 0.17, 0.09)
    for x in (-0.36, 0.42):
        for y in (-0.19, 0.53):
            g.add(cap_bolt(0.007), x, y, 0.112)
    g.label("STAND HERE", 0.03, 0.02, 0.1126, h=0.022, color="#2a2114")
    for x in (-0.15, 0.21):  # outlines of two feet
        g.add(plate(0.105, 0.27, 0.0006, 0.05, "tape-white", 0.0001), x, 0.24, 0.112)
        g.add(plate(0.095, 0.26, 0.0006, 0.046, "grip-tan", 0.0001), x, 0.24, 0.1126)
    for s in (-1, 1):
        g.add(_girder(1.0), 0.0, 0.17 + s * 0.47, 0.012)
        g.add(box(0.12, 0.08, 0.07, "alu-cast", 0.004, r=0.01), s * 0.44, 0.17, 0.02)
    # two vacuum cylinders and the flywheels at the far side
    for s in (-1, 1):
        g.add(_cyl(0.50, 0.082), s * 0.10 - 0.06, -0.52, 0.12 if s < 0 else 0.315)
        for k in range(8):
            a = k * math.pi / 4 + 0.39
            for e in (-1, 1):
                g.add(cap_bolt(0.005), s * 0.10 - 0.06 + e * 0.25, -0.52 + math.sin(a) * 0.088, (0.12 if s < 0 else 0.315) + math.cos(a) * 0.088, ry=90 * e)
        g.add(_wheel_fly(), s * 0.425, -0.50, 0.20, ry=90 * s)
    g.add(_girder(0.92, 0.10, 0.09, "white"), 0, -0.40, 0.0)
    for s in (-1, 1):
        g.add(prism(rounded([(-0.10, 0), (0.12, 0), (0.06, 0.52), (-0.05, 0.52)], 0.02, 4), 0.022, "blue-paint", c=0.003, back=True, holes=[circle(0.03, 18, 0.0, 0.15), circle(0.022, 18, 0.0, 0.28)]), M=place(s * 0.385 - 0.011, -0.48, 0.01) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
        g.add(lathe_axle(), s * 0.385, -0.475, 0.485, ry=90)
    # the arm: two beams from the axle forward over the platform to the lift bar
    arm = Group("arm")
    for s in (-1, 1):
        a, b = Vector((s * 0.33, 0, 0)), Vector((s * 0.33, 0.66, 0.13))
        M = basis((a + b) / 2, (b - a), (0, -0.2, 1))
        arm.add(_girder(round((b - a).length, 3), 0.045, 0.085, "alu-bead"), M=M @ place(0, 0, 0) @ euler(0, 0, 0) @ place(0, 0, -0.04))
    arm.add(bar(circle(0.026, 20), 0.70, "steel", c=0.003), 0, 0, 0)
    arm.add(bar(circle(0.0165, 18), 1.0, "steel", c=0.002), 0, 0.665, 0.135)
    for s in (-1, 1):
        arm.add(_grip_foam(0.26, 0.024), s * 0.2 - 0.13, 0.665, 0.135, ry=90)
        arm.add(lathe([(0.0175, 0), (0.036, 0.0), (0.038, 0.004), (0.038, 0.02), (0.036, 0.024), (0.0175, 0.024)], "alu", 24), s * 0.42 - 0.012, 0.665, 0.135, ry=90)
        arm.handhold((s * 0.08, 0.665, 0.135), (s * 0.31, 0.665, 0.135), 0.024, (0, 0.3, 1), "rail")
    # shoulder pad on the bar, as for squats
    arm.add(bar(circle(0.045, 20), 0.13, "nomex-black", c=0.01), 0, 0.665, 0.135)
    g.control(f"{id}:arm", "lever", arm, 0, -0.475, 0.485, axis=(1, 0, 0), range=(0, 48), value=0, shape="wrap", at=(0.2, 0.665, 0.135), out=(0, 0.3, 1), along=(1, 0, 0), radius=0.024, label="Lift bar", use=id)
    # load knob with its counter
    g.add(box(0.13, 0.10, 0.10, "white", 0.004, r=0.01), 0.0, -0.40, 0.09)
    knob(g, f"{id}:load", 0.0, -0.40, 0.19, "Load", 0.034, (-150, 150), None, -30)
    g.label("LOAD  lb", 0, -0.357, 0.1904, h=0.007)
    g.label("0 1 6 5", 0.045, -0.44, 0.1904, h=0.009, style="sign")
    # bench folded up at the side, blue pads
    b = Group("bench")
    b.add(box(0.27, 0.92, 0.055, "bench", 0.014, r=0.05, seg=5), 0, 0, 0.018)
    b.add(plate(0.25, 0.90, 0.016, 0.04, "black-anod", 0.002), 0, 0, 0.0)
    for y in (-0.27, 0.27):
        b.add(strap([(-0.139, y, 0.0), (-0.142, y, 0.05), (-0.12, y, 0.0755), (0, y, 0.077), (0.12, y, 0.0755), (0.142, y, 0.05), (0.139, y, 0.0)], 0.03, [(-1, 0, 0), (-1, 0, 0), (-0.6, 0, 1), (0, 0, 1), (0.6, 0, 1), (1, 0, 0), (1, 0, 0)], "webbing-black", 0.0018))
    g.add(b, M=place(0.40, 0.70, 0.16) @ euler(0, 0, 90) @ euler(0, 90, 0) @ place(0, 0, 0))
    # the cable for single exercises: pulley, rope, a handle on a carabiner
    g.add(lathe([(0.012, 0), (0.05, 0), (0.05, 0.004), (0.042, 0.009), (0.05, 0.014), (0.05, 0.018), (0.012, 0.018)], "alu", 28), 0.03, -0.22, 0.13, ry=90)
    g.add(unique(tube([(0.04, -0.17, 0.13), (0.045, -0.1, 0.20), (0.08, 0.02, 0.24), (0.15, 0.12, 0.19), (0.24, 0.10, 0.15), (0.27, 0.0, 0.135), (0.20, -0.08, 0.125)], 0.0045, "webbing", 8), "rope", 0.6))
    g.add(rope_handle(), 0.20, -0.08, 0.14, rz=35)
    g.solid(1.0, 1.15, 0.12, 0, 0.05, 0)
    return g


@part
def lathe_axle():
    return lathe([(0.05, -0.02), (0.054, -0.014), (0.054, 0.014), (0.05, 0.02), (0.03, 0.02), (0.028, 0.032), (0, 0.032)], "alu-bead", 28)


@part
def rope_handle():
    g = bar(circle(0.016, 16), 0.125, "rubber", c=0.003)
    return g.add(tube([(-0.066, 0, 0), (-0.06, 0.045, 0), (0, 0.10, 0), (0.06, 0.045, 0), (0.066, 0, 0)], 0.005, "webbing", 8, turn=8))


# ---------------------------------------------------------------- the toilet
@part
def funnel(mat="yellow-paint"):
    """The hose's funnel, opening along +z."""
    g = lathe([(0.0185, -0.06), (0.0205, -0.055), (0.0205, 0.0), (0.024, 0.012), (0.045, 0.058), (0.047, 0.062), (0.044, 0.062), (0.021, 0.014), (0.012, 0.0), (0, 0.0)], mat, 28)
    return g.add(knurl(0.024, 0.02, 16, mat), place(0, 0, -0.03))


@part(res=1.1)
def _seat():
    """A small oval seat on its can, lid beside it."""
    ring = lambda f, z: [(x, y, z) for x, y in egg(0.11 * f, 0.135 * f, 32, 2.2)]
    g = loft([ring(0.62, 0.0), ring(0.62, 0.012), ring(0.68, 0.022), ring(0.86, 0.024), ring(0.99, 0.016), ring(1.0, 0.006), ring(0.99, 0.0)], "plastic-white")
    return g.add(lathe([(0.085, -0.06), (0.066, 0.004)], "steel", 28))


def toilet(id, seed=0):
    """The toilet's cabin, standing 0.46 m out of the wall in a rack's place: a curtain drawn half back, and inside the hose with its funnel,
    the little seat, wipes, bags, a control panel, the plumbing."""
    g = Group("whc")
    W0, H0, D = 1.054, 1.62, 0.46
    IW0 = W0 - 0.09
    back = -0.30
    # cabin walls: closeouts inside and out, an aluminium edge round the door
    for s in (-1, 1):
        g.add(plate(D - back - 0.02, H0, 0.003, 0, "white", 0), s * (IW0 / 2), 0, (D + back) / 2, ry=-90 * s)
        p = panel(D, H0 - 0.02, "white", 0.004, 0.006, step=0.25)
        for q in range(4):
            stick(p, rng(seed + q + s), (-0.16, 0.16), (-0.6, 0.6), 0.004)
        if s > 0:
            # the side people pass: what the crew keeps by the door
            p.label("WASTE AND HYGIENE\nCOMPARTMENT", 0, 0.70, 0.0044, h=0.016)
            p.add(node.pouches(0.36, 0.52, "nomex-blue", seed + 6), 0, 0.36, 0.005)
            sheet(p, -0.09, -0.02, 0.0044, 0.15, 0.2, -2, "WHC CLEANING · WEEK 31", 12)
            p.add(wipes(), 0.11, 0.0, 0.006, rz=90, mats={"wipes-green": "wipes-blue"})
            p.add(bag(0.42, 0.25, 0.2, "nomex", seed + 21, tag="KTO RESUPPLY", contents="LINERS · GLOVES"), 0, -0.38, 0.006, rz=2)
            for y in (-0.62, -0.66):
                p.add(velcro(0.05, 0.025), -0.12, y, 0.004)
        else:
            # the side towards the racks: a filter, a breaker box, leads clipped on their way up
            p.add(plate(0.30, 0.30, 0.012, 0.012, "alu-bead", 0.003), 0, 0.50, 0.004)
            p.add(plate(0.25, 0.25, 0.002, 0.006, "mesh-black", 0.0005), 0, 0.50, 0.016)
            p.label("INLET FILTER  CLEAN 07/14", 0, 0.32, 0.0044, h=0.008, style="plate")
            p.add(gear_box(0.24, 0.17, 0.06, "alu-bead", "WHC PWR J-BOX"), 0.03, 0.14, 0.004)
            p.add(soft.zipbag(0.17, 0.22, seed + 1, "CREW\nGLOVES L"), -0.08, -0.16, 0.012, rz=-4)
            sheet(p, 0.11, -0.14, 0.0044, 0.12, 0.16, 3, "PWR DOWN STEPS", 15)
            p.label("PWR OFF BEFORE REMOVING PANEL", 0, -0.40, 0.0044, style="caution", h=0.008, w=0.26, hh=0.035)
        g.add(p, s * (W0 / 2), 0, D / 2, ry=90 * s)
        g.add(box(0.045, H0, 0.03, "alu", 0.002), s * (W0 / 2 - 0.022), 0, D - 0.03)
        for y in (-0.6, -0.2, 0.2, 0.6):
            g.add(quarter(), s * (W0 / 2 - 0.022), y, D)
    for s in (-1, 1):
        g.add(plate(W0, D - back, 0.003, 0, "white", 0), 0, s * (H0 / 2 - 0.004), (D + back) / 2, rx=90 * s)
        g.add(box(W0, 0.04, 0.03, "alu", 0.002), 0, s * (H0 / 2 - 0.02), D - 0.03)
        if s > 0:
            g.add(plate(W0, D, 0.003, 0, "white", 0), 0, H0 / 2, D / 2, rx=-90)
        else:
            g.add(plate(W0, D, 0.003, 0, "white", 0), 0, -H0 / 2, D / 2, rx=90)
    # back wall: white panels above, open plumbing below
    g.add(plate(W0, H0, 0.002, 0, "steel-dark", 0), 0, 0, back - 0.02, res=0.3)
    p = panel(IW0 - 0.01, 0.84, "white", 0.004, 0.006, step=0.2)
    p.label("CREW HYGIENE", -0.25, 0.35, 0.0044, h=0.011)
    p.label("CAUTION\nACID PRETREAT\nWEAR GLOVES", 0.33, 0.30, 0.0044, style="caution", h=0.0075, w=0.12, hh=0.06)
    sheet(p, -0.28, 0.14, 0.0044, 0.15, 0.2, 1, "WHC CUE CARD", 8)
    sheet(p, -0.02, 0.23, 0.0044, 0.13, 0.17, -2, "TANK LOG", 9)
    p.add(gear_box(0.20, 0.13, 0.05, "alu-bead", "PRETREAT TANK"), 0.30, 0.14, 0.004)
    g.add(p, 0, 0.392, back)
    c = Group("controls")
    c.add(box(0.26, 0.19, 0.05, "white-clean", 0.004, r=0.008))
    c.screen("whc", 0.10, 0.05, -0.06, 0.05, 0.0512)
    c.add(plate(0.108, 0.058, 0.0004, 0.002, "glass-dark", 0), -0.06, 0.05, 0.05)
    for i, t in enumerate(("PUMP SEP", "FAN", "DOSE", "FLUSH")):
        toggle(c, f"{id}:sw{i}", -0.095 + i * 0.05, -0.025, 0.05, t.title(), guard=i == 2, on=i < 2)
        c.label(t, -0.095 + i * 0.05, -0.052, 0.0504, h=0.0042)
        c.add(led(0.002, ("led-green", "led-green", "steel-dark", "led-amber")[i]), -0.095 + i * 0.05, -0.066, 0.05)
    c.label("URINE PROCESSOR FEED", 0.055, 0.075, 0.0504, h=0.0045)
    g.add(c, 0.30, 0.20, back + 0.004)
    # plumbing
    lo = Group("plumbing")
    R = rng(seed + 3)
    lo.add(plate(IW0 - 0.01, 0.78, 0.002, 0, "steel-dark", 0), 0, 0, -0.012, res=0.3)
    for k in range(6):
        y0, y1 = -0.32 + k * 0.12, -0.36 + ((k * 5) % 6) * 0.13
        lo.add(unique(tube([(-0.47, y0, 0.02), (-0.36, y0, 0.03), (-0.26 + 0.03 * k, y0 + 0.02, 0.05 + 0.008 * k), (0.0, (y0 + y1) / 2, 0.06 + 0.01 * (k % 3)), (0.22, y1, 0.045), (0.47, y1, 0.02)], (0.008, 0.012, 0.006, 0.010, 0.007, 0.012)[k], ("hose-clear", "steel", "cable-white", "hose-tan", "cable-white", "steel")[k], 10), "pipe", 0.6))
    lo.add(lathe([(0, 0), (0.115, 0), (0.12, 0.006), (0.12, 0.05), (0.108, 0.075), (0.05, 0.09), (0.02, 0.09), (0.02, 0.11), (0, 0.11)], "alu-cast", 36), -0.28, 0.17, -0.01)
    lo.add(bar(circle(0.055, 28), 0.30, "steel", c=0.012), 0.22, 0.24, 0.06)
    lo.add(gear_box(0.16, 0.12, 0.09, "black-anod", "FAN SEP 2"), 0.30, -0.02, 0.0)
    lo.add(small_valve(), -0.08, 0.10, 0.03)
    knob(lo, f"{id}:valve", -0.08, 0.10, 0.075, "Tank valve", 0.022, (0, 90), [0, 90], 0)
    g.add(lo, 0, -0.41, back)
    # the seat on its can, low in the middle
    k = Group("commode")
    k.add(lathe([(0.0, 0), (0.15, 0.0), (0.155, 0.01), (0.155, 0.24), (0.15, 0.25), (0.135, 0.255), (0.135, 0.27), (0.10, 0.275), (0.09, 0.275)], "alu", 40))
    for a in range(8):
        k.add(cap_bolt(0.005), math.cos(a * math.pi / 4) * 0.143, math.sin(a * math.pi / 4) * 0.143, 0.262)
    k.add(_seat(), 0, 0, 0.275)
    lid = Group()
    lid.add(prism(egg(0.105, 0.13, 28, 2.2), 0.012, "plastic-white", c=0.004, back=True), 0, 0.14, -0.006)
    lid.add(box(0.05, 0.02, 0.012, "plastic-white", 0.003), 0, 0.265, 0.0)
    k.add(lid, M=place(0, 0.145, 0.29) @ euler(78, 0, 0))
    k.label("ALIGN BAG · PULL STRAPS", 0, 0, h=0.007, M=basis((0, -0.156, 0.13), (1, 0, 0), (0, 0, 1)))
    g.add(k, M=place(0.06, -0.50, back + 0.03) @ euler(-28, 0, 0))
    # the hose, clipped to the wall, funnel up; a second, blue one beside it
    for q, (x, m, y) in enumerate(((-0.10, "yellow-paint", 0.04), (0.02, "plastic-blue", -0.03))):
        z = back + 0.13 + 0.03 * q
        f = place(x, y, z) @ euler(-90 + 22, 0, -8 + q * 14)
        g.add(funnel(), M=f, mats={"yellow-paint": m})
        a, d = f.translation, f.to_3x3() @ Vector((0, 0, -1))
        g.add(cable([a + d * 0.05, a + d * 0.16, Vector((x + 0.03, -0.34, z + 0.05)), Vector((x + 0.12, -0.56, z + 0.10)), Vector((x + 0.22, -0.66, z + 0.02)), Vector((x + 0.3, -0.62, back + 0.02))], 0.0165 - 0.004 * q, "hose-grey", 14, res=0.8))
        g.add(plate(0.06, 0.03, 0.012, 0.006, "alu-bead", 0.002), x, y - 0.075, back + 0.012)
    # wipes, bags, gloves within reach on the left wall
    L = place(-IW0 / 2 + 0.005, 0, 0.09, ry=90)
    for k_, (y, m) in enumerate(((0.52, "wipes-green"), (0.36, "wipes-blue"), (0.20, "wipes-green"))):
        g.add(wipes(), mats={"wipes-green": m}, M=L @ place(0.0, y, 0.0, rz=90 + (k_ - 1) * 4))
        g.add(strap([(-0.12, y, 0.0), (-0.10, y, 0.05), (0.0, y, 0.064), (0.10, y, 0.05), (0.12, y, 0.0)], 0.022, [(-1, 0, 0.6), (-0.6, 0, 1), (0, 0, 1), (0.6, 0, 1), (1, 0, 0.6)], "webbing-black", 0.0016), M=L)
    RW = place(IW0 / 2 - 0.005, 0, 0.12, ry=-90)
    g.add(handrail(0.546), M=RW @ place(-0.1, 0.32, 0.0, rz=90))
    g.add(paper_roll(), M=RW @ place(0.1, 0.12, 0.0))
    g.add(handrail(0.546, "blue-anod"), 0.0, -0.70, 0.02)
    # the air outlet over the back wall; it also hides the hull's corner, which comes lower than the ceiling here
    g.add(box(IW0 - 0.004, 0.06, 0.19, "white", 0.004), 0, H0 / 2 - 0.034, back)
    for s in (-1, 1):
        g.add(plate(0.36, 0.036, 0.002, 0.004, "mesh-black", 0.0004), s * 0.21, H0 / 2 - 0.036, back + 0.19)
    # its lamp, the rail and the curtain drawn to one side
    g.add(plate(0.42, 0.10, 0.018, 0.006, "white-clean", 0.003), 0, H0 / 2 - 0.012, 0.08, rx=90)
    g.add(plate(0.38, 0.07, 0.0005, 0.004, "lens", 0), 0, H0 / 2 - 0.0305, 0.08, rx=90)
    g.lamp(0.36, 0.06, M=place(0, H0 / 2 - 0.033, 0.08, rx=90), power=7, color=(1.0, 0.97, 0.92))
    g.add(bar(circle(0.006, 10), IW0 - 0.01, "alu", c=0.001), 0, H0 / 2 - 0.055, D - 0.06)
    g.add(drape(0.31, 1.46, 5, 0.034, "curtain", seed), -IW0 / 2 + 0.17, H0 / 2 - 0.06, D - 0.06, res=1.8)     # its folds are finer than the light's grid
    for i in range(7):
        g.add(lathe([(0.0085, -0.002), (0.0105, 0.0), (0.0085, 0.002)], "steel", 14), -IW0 / 2 + 0.03 + i * 0.048, H0 / 2 - 0.055, D - 0.06, ry=90)
    g.solid(0.05, H0, D, -W0 / 2 + 0.02, 0, 0), g.solid(0.05, H0, D, W0 / 2 - 0.02, 0, 0)
    return g


def gear_box(*a, **k):
    from .gear import small_box
    return small_box(*a, **k)


@part
def small_valve():
    g = lathe([(0.03, 0), (0.03, 0.012), (0.018, 0.02), (0.018, 0.045)], "steel", 20)
    return g.add(bar(circle(0.014, 14), 0.11, "steel", c=0.002), place(0, 0, 0.012))


@part
def wipes(mat="wipes-green"):
    """A soft pack of wet wipes with its plastic lid (no maker's name)."""
    n = 28
    ring = lambda f, z: [(x, y, z) for x, y in egg(0.098 * f, 0.056 * f, n, 5)]
    g = loft([ring(0.93, 0.0), ring(1.0, 0.012), ring(1.0, 0.034), ring(0.93, 0.046), ring(0.78, 0.051), ring(0.4, 0.052), ring(0.02, 0.052)], mat)
    for s in (-1, 1):
        g.add(prism(rect(0.014, 0.098, 0.001, 1), 0.0015, mat, c=0.0004, back=True), place(s * 0.101, 0, 0.022, ry=s * 6))
    g.add(prism(rounded([(-0.05, -0.028), (0.05, -0.028), (0.05, 0.028), (-0.05, 0.028)], 0.02, 6), 0.006, "plastic-white", c=0.002), place(0, 0, 0.0505))
    return g.add(prism(rect(0.03, 0.008, 0.003, 2), 0.0012, "plastic-white", c=0.0004), place(0, -0.02, 0.0565))


@part
def paper_roll():
    g = lathe([(0.0, 0.004), (0.021, 0.004), (0.021, 0.0), (0.055, 0.0), (0.055, 0.105), (0.021, 0.105), (0.021, 0.1), (0, 0.1)], "paper", 30)
    return g.moved(place(0, 0, 0.06, rx=90) @ place(0, 0, -0.05))


# ---------------------------------------------------------------- water and oxygen
def dark(w, h):
    """The hull behind a port or an end wall: whatever slits its frames leave show this, not space. Goes 0.3 m or so behind."""
    g = Group("hull")
    g.add(plate(w, h, 0.002, 0, "steel-dark", 0), res=0.1)
    return g


def dark_ring(w=2.0, e=0.55):
    """The same behind the frame of an open hatchway: the tunnel goes through its hole."""
    from .structure import opening
    g = Group("hull")
    g.add(prism(rect(w, w), 0.002, "steel-dark", c=0, side=False, holes=[opening(e + 0.03, 0.2)]), 0, 0, -0.13, res=0.1)
    return g


@part(res=0.2)
def backing(L):
    """Behind a corner's covers: the hull. It shuts the slits between the covers and the walls."""
    return plate(L, 0.62, 0.002, 0, "void", 0).geo.moved(place(0, 0, -0.095))


@part(res=0.2)
def sills(h=1.62, d=0.32):
    """Floor and ceiling of an open rack."""
    g = Geo()
    for s in (-1, 1):
        g.add(plate(1.05, d, 0.002, 0, "steel-dark", 0).geo, place(0, s * (h / 2 - 0.002), -d / 2 - 0.005, rx=90 * s))
    return g


@part
def ribbed(r=0.075, L=0.3, mat="alu", n=9):
    """A canister with rolled ribs and flat lids, along +z."""
    p = [(0.02, 0), (r * 0.9, 0), (r, 0.006), (r, 0.02)]
    for k in range(n):
        z = 0.02 + (k + 0.5) * (L - 0.04) / n
        d = (L - 0.04) / n
        p += [(r, z - d * 0.36), (r * 0.955, z - d * 0.16), (r * 0.955, z + d * 0.16), (r, z + d * 0.36)]
    return lathe(p + [(r, L - 0.02), (r, L - 0.006), (r * 0.9, L), (0.02, L), (0.02, L + 0.012), (0, L + 0.012)], mat, 18)


def _pipes(g, seed, n, x0, x1, y0, y1, z=0.0, mats=("steel", "hose-clear", "cable-white", "steel", "hose-tan", "cable-black")):
    """Plumbing: tubes that leave one place at the back and come back at another, each with fittings."""
    from .racks import union
    R = rng(seed)
    for k in range(n):
        a = Vector((R.uniform(x0, x1), R.uniform(y0, y1), z - 0.16))
        b = Vector((R.uniform(x0, x1), R.uniform(y0, y1), z - 0.16))
        m, r = mats[k % len(mats)], (0.0065, 0.009, 0.006, 0.011, 0.012, 0.005)[k % 6]
        o = Vector((0, 0, 0.12 + 0.022 * (k % 4)))
        g.add(unique(tube([a, a + o * 0.7, a + o + (b - a) * 0.12, (a + b) / 2 + o + Vector((R.uniform(-0.05, 0.05), R.uniform(-0.06, 0.06), 0.01)), b + o - (b - a) * 0.12, b + o * 0.7, b], r, m, 7, turn=18), "pipe", 0.6))
        for p in (a, b):
            g.add(union(round(r * 1.7, 4)), p.x, p.y, z - 0.09)


def water(id, code, seed=0):
    """Water recovery: a closed upper third with its display, and below it the works: tanks, filter canisters, valves, pipes."""
    from .racks import H, IW, frame, valve
    R = rng(seed + 5)
    g = frame(code)
    g.add(sills())
    p = panel(IW, 0.40, "white", 0.004, 0.006, step=0.17)
    p.add(plate(0.27, 0.175, 0.006, 0.006, "black", 0.0015), -0.27, 0.03, 0.004)
    p.screen("wrs", 0.24, 0.15, -0.27, 0.03, 0.0106)
    p.label("WATER RECOVERY SYSTEM", 0.12, 0.155, 0.0044, h=0.0125)
    p.label(("URINE PROCESSOR", "WATER PROCESSOR")[seed % 2], 0.12, 0.13, 0.0044, h=0.0085)
    for i, t in enumerate(("PUMP", "HEATER", "SEP", "VENT")):
        toggle(p, f"{id}:sw{i}", 0.02 + i * 0.055, 0.045, 0.004, t.title(), guard=i == 1, on=i != 3)
        p.label(t, 0.02 + i * 0.055, 0.017, 0.0044, h=0.0045)
    knob(p, f"{id}:flow", 0.31, 0.04, 0.004, "Flow", 0.019, value=20)
    p.label("FLOW", 0.31, 0.075, 0.0044, h=0.005)
    p.add(gear_grille(0.22, 0.1), 0.02, -0.10, 0.004)
    fire_hole(p, 0.22, -0.10, 0.004)
    p.label("POTABLE WATER\nDO NOT MIX SAMPLES", 0.37, -0.11, 0.0044, style="caution", h=0.0065, w=0.14, hh=0.05)
    sheet(p, -0.36, -0.13, 0.0044, 0.11, 0.085, 2, "IODINE LOG", seed, lines=5)
    for k in range(4):
        stick(p, R, (-0.2, 0.1), (-0.17, 0.0), 0.004)
    g.add(p, 0, H / 2 - 0.235, -0.004)
    q = Group("works")
    h = H - 0.49
    q.add(plate(IW, h, 0.002, 0, "steel-dark", 0), 0, 0, -0.30, res=0.4)
    for x in (-0.17, 0.17):  # shelves and uprights
        q.add(box(0.025, h, 0.03, "alu", 0.002), x, 0, -0.24)
    q.add(box(IW, 0.025, 0.22, "alu-bead", 0.002), 0, 0.02, -0.24)
    if seed % 2 == 0:
        for k in range(3):  # filter canisters across, handles in front
            q.add(ribbed(0.07, 0.30, "alu"), -0.41, 0.42 - k * 0.155, -0.12, ry=90)
            q.add(cable_strap(0.075), -0.30, 0.42 - k * 0.155, -0.12, ry=90)
            q.add(cable_strap(0.075), -0.19, 0.42 - k * 0.155, -0.12, ry=90)
            q.label(f"MF BED {k + 1}", -0.25, 0.42 - k * 0.155, -0.0485, h=0.013, style="plate")
    else:
        q.add(bar(circle(0.15, 36), 0.36, "white-clean", c=0.02), -0.28, 0.30, -0.16)
        q.label("WASTEWATER TANK", -0.28, 0.33, -0.0093, h=0.014)
        q.label("CAPACITY 45 KG", -0.28, 0.30, -0.0095, h=0.008)
        for x in (-0.40, -0.16):
            q.add(cable_strap(0.1525), x, 0.30, -0.16, ry=90)
    q.add(ribbed(0.07, 0.30, "alu"), 0.27, 0.10, -0.15, rx=-90, s=1.17, mats={"alu": "white-clean"})
    q.label("CATALYTIC\nREACTOR", 0.27, 0.28, -0.0635, h=0.011, style="plate")
    q.add(gear_box(0.2, 0.15, 0.1, "black-anod", "PUMP PKG ORU", seed=seed, conns=4), -0.02, 0.33, -0.16)
    q.add(gear_box(0.16, 0.12, 0.08, "alu-cast", "PH ADJUSTER", seed=seed + 1), -0.0, 0.14, -0.14)
    q.add(ribbed(0.07, 0.30, "alu"), -0.38, -0.42, -0.13, rx=-90, s=0.8)
    q.add(ribbed(0.07, 0.30, "alu"), -0.25, -0.42, -0.13, rx=-90, s=0.8)
    q.add(bar(circle(0.10, 32), 0.30, "steel", c=0.018), 0.25, -0.22, -0.16)
    q.label("GAS SEPARATOR", 0.25, -0.20, -0.0597, h=0.010, style="plate")
    q.add(gear_box(0.24, 0.12, 0.07, "white", "DELIVERY PUMP", seed=seed + 2, conns=4), 0.26, -0.44, -0.13)
    for k, (x, y) in enumerate(((-0.05, -0.12), (0.06, -0.34), (-0.12, -0.44))):
        q.add(valve(), x, y, -0.15, s=1.2)
        knob(q, f"{id}:v{k}", x, y, -0.085, "Valve", 0.02, (0, 90), [0, 90], 90 * (k == 1))
        q.label(f"V{k + 1}{seed % 2}", x + 0.045, y, -0.09, style="tag", h=0.009)
    _pipes(q, seed + 30, 9, -0.44, 0.44, -0.5, 0.2, -0.10)
    q.add(bundle([(-0.46, 0.5, -0.05), (-0.45, 0.1, -0.04), (-0.44, -0.2, -0.05), (-0.2, -0.31, -0.04), (0.2, -0.33, -0.05), (0.46, -0.32, -0.04)], 7, 0.014, seed))
    # a cloth screen folded down from half of it
    q.add(soft_cover(0.44, 0.34, seed), 0.24, -0.03 + 0.42, 0.004)
    g.add(q, 0, -0.225, 0)
    return g


def soft_cover(w, h, seed):
    from .soft import cover
    return cover(w, h, "nomex", seed + 3, 0.09, 0.8)


def gear_grille(w, h):
    from .parts import grille
    return grille(w, h, "white", "louvre")


@part
def cable_strap(r):
    """Metal band with its screw round a tank, about z."""
    g = lathe([(r, -0.009), (r + 0.002, -0.009), (r + 0.002, 0.009), (r, 0.009)], "steel", 32)
    return g.add(box(0.022, 0.018, 0.016, "steel", 0.002), place(r + 0.008, 0, 0))


def oxygen(id, code, seed=0):
    """The oxygen generator: a white face with a big warning, a display, a dome behind a mesh door, gas lines along the foot."""
    from .racks import H, IW, frame, valve
    R = rng(seed + 8)
    g = frame(code)
    g.add(sills())
    p = panel(IW, 0.62, "white", 0.004, 0.006, step=0.19)
    p.label("OXYGEN GENERATION SYSTEM", -0.2, 0.27, 0.0044, h=0.014)
    p.add(plate(0.27, 0.175, 0.006, 0.006, "black", 0.0015), -0.29, 0.13, 0.004)
    p.screen("ogs", 0.24, 0.15, -0.29, 0.13, 0.0106)
    p.label("WARNING\nOXYGEN · HYDROGEN\nNO IGNITION SOURCES", 0.28, 0.21, 0.0044, style="caution", h=0.0105, w=0.24, hh=0.085)
    toggle(p, f"{id}:power", -0.07, 0.14, 0.004, "OGS power", guard=True, use="ogs:power")
    p.label("OGS PWR", -0.07, 0.11, 0.0044, h=0.005)
    knob(p, f"{id}:rate", 0.03, 0.14, 0.004, "Production rate", 0.021, (-135, 135), None, 40, use="ogs:rate")
    p.label("O2 RATE  kg/day", 0.03, 0.178, 0.0044, h=0.005)
    for i in range(7):
        a = math.radians(225 - i * 45)
        p.label(str(i * 1.5)[:3], 0.03 + math.cos(a) * 0.032, 0.14 + math.sin(a) * 0.032, 0.0044, h=0.0038)
    for i, t in enumerate(("CELL STACK", "H2 SENSOR", "PUMP")):
        p.add(led(0.0026), 0.12, 0.16 - i * 0.02, 0.004)
        p.label(t, 0.128, 0.16 - i * 0.02, 0.0044, h=0.0042, align="left")
    a = Group("access")
    a.add(plate(0.40, 0.22, 0.008, 0.014, "white", 0.002))
    for s in (-1, 1):
        a.add(quarter(0.011), s * 0.17, 0.08, 0.008), a.add(quarter(0.011), s * 0.17, -0.08, 0.008)
    a.label("ACCESS · HYDROGEN DOME", 0, 0.055, 0.0084, h=0.0085)
    part_label(a, 0.0, 0.02, 0.0084)
    p.add(a, -0.23, -0.14, 0.004)
    p.add(gear_grille(0.30, 0.2), 0.22, -0.14, 0.004)
    fire_hole(p, 0.41, 0.06, 0.004)
    for k in range(5):
        stick(p, R, (0.0, 0.4), (-0.02, 0.05), 0.004)
    g.add(p, 0, H / 2 - 0.345, -0.004)
    q = Group("works")
    q.add(plate(IW, 0.88, 0.002, 0, "steel-dark", 0), 0, 0, -0.30, res=0.4)
    q.add(lathe([(0, 0.15), (0.06, 0.145), (0.12, 0.125), (0.165, 0.085), (0.185, 0.03), (0.187, 0.0), (0.21, 0.0), (0.21, -0.02), (0.187, -0.02), (0.187, -0.1)], "white-clean", 44), -0.22, 0.14, -0.17)
    for k in range(16):
        q.add(cap_bolt(0.006), -0.22 + math.cos(k * math.pi / 8) * 0.199, 0.14 + math.sin(k * math.pi / 8) * 0.199, -0.17)
    q.label("H2 DOME\nDO NOT OPEN", -0.22, 0.14, -0.0195, h=0.013, style="caution", w=0.13, hh=0.05)
    q.add(ribbed(0.07, 0.30, "alu"), 0.10, -0.04, -0.14, rx=-90)
    q.add(ribbed(0.07, 0.30, "alu"), 0.25, -0.04, -0.14, rx=-90)
    q.add(gear_box(0.13, 0.26, 0.08, "blue-paint", "CONTROLLER", seed=4, conns=4), 0.40, 0.13, -0.14)
    q.add(gear_box(0.24, 0.13, 0.09, "alu-cast", "WATER ORU", seed=6, conns=4), -0.30, -0.22, -0.14)
    for k, (x, t) in enumerate(((0.0, "N2 PURGE"), (0.16, "H2 VENT"), (0.32, "O2 OUT"))):
        q.add(valve(), x, -0.23, -0.15, s=1.3)
        knob(q, f"{id}:v{k}", x, -0.23, -0.083, t, 0.022, (0, 90), [0, 90], 90 * (k == 2))
        q.label(t, x, -0.29, -0.09, style="tag", h=0.009)
    _pipes(q, seed + 77, 7, -0.44, 0.44, -0.40, 0.10, -0.10)
    q.add(bundle([(0.46, 0.38, -0.05), (0.45, 0.1, -0.04), (0.44, -0.2, -0.05), (0.2, -0.36, -0.04), (-0.2, -0.36, -0.05), (-0.46, -0.32, -0.04)], 6, 0.013, seed + 2))
    g.add(q, 0, -0.355, 0)
    return g


# ---------------------------------------------------------------- food
@part(res=1.1)
def pouch(w=0.12, h=0.17, d=0.022, mat="food-foil", seed=0):
    """A food pouch lying on z = 0: puffed foil between crimped edges, dented where it was held down."""
    nx, ny = 14, 18
    u, v = np.meshgrid(np.linspace(-1, 1, nx + 1), np.linspace(-1, 1, ny + 1), indexing="ij")
    c = 0.88
    p = np.clip(1 - np.abs(u / c) ** 3.2, 0, 1) ** 0.6 * np.clip(1 - np.abs(v / c) ** 5, 0, 1) ** 0.6
    X, Y = u * w / 2, v * h / 2
    n = noise3(np.stack([X.ravel() * 45, Y.ravel() * 45, np.full(X.size, seed * 3.7)], 1), seed).reshape(X.shape)
    m = noise3(np.stack([X.ravel() * 120, Y.ravel() * 70, np.full(X.size, seed * 1.3)], 1), seed + 2).reshape(X.shape)
    Z = 0.0014 + d * p * (0.86 + 0.24 * n) + 0.0018 * m * p + 0.0012 * np.sin(u * 5 + seed) * (1 - p)
    V = np.stack([X, Y, Z], 2)
    N = np.cross(np.gradient(V, axis=0), np.gradient(V, axis=1))
    N /= np.linalg.norm(N, axis=2, keepdims=True)
    g = Geo()
    skin(g, V, N, np.stack([X + w / 2, Y + h / 2], 2), mat)
    g.add(prism(rect(w, h, 0.004, 2), 0.0014, mat, c=0.0003, back=True))
    for s in (-1, 1):  # the crimp
        for k in range(3):
            g.add(box(w - 0.004, 0.0012, 0.0005, mat, 0.0002), place(0, s * (h / 2 - 0.004 - k * 0.0028), 0.0015))
    return g


def food(g, kind, x, y, z=0.0, rz=0, seed=0, M=None):
    """One item of food with its label. Every pack has a white card and a patch of blue Velcro."""
    M = M if M is not None else place(x, y, z, rz=rz)
    k = Group("food")
    name, mat, how = MENU[kind]
    if how == "foil":
        k.add(pouch(0.12, 0.17, 0.024, mat, seed % 4))
        k.label(name + "\nHEAT 20 MIN", 0, 0.02, 0.0272, h=0.0062, style="plate")
        k.add(velcro(0.022, 0.022, "velcro-blue"), 0.036, -0.052, 0.0222)
    elif how == "dry":
        k.add(pouch(0.115, 0.14, 0.020, mat, seed % 4))
        k.label(name + "\nADD 120 ML HOT", 0, 0.012, 0.0232, h=0.0055, style="plate")
        k.add(box(0.03, 0.022, 0.012, "plastic-white", 0.002), 0, 0.066, 0.0)
        k.add(velcro(0.02, 0.02, "velcro-blue"), -0.03, -0.042, 0.0192)
    elif how == "drink":
        k.add(pouch(0.082, 0.165, 0.018, mat, seed % 4))
        k.label(name, 0, 0.0, 0.0208, h=0.0058, style="plate")
        k.add(drink_top())
        k.add(velcro(0.018, 0.018, "velcro-blue"), 0, -0.052, 0.0172)
    else:
        k.add(can(mat))
        # The name is on the lid and, bent round the side, a letter at a time: a flat strip would stand off the tin.
        k.add(can_paper())
        for s in (0, 180):
            wrapped(k, name, 0.0385, 0.0195, 0.0062, s)
        k.label(name, 0, 0.0, 0.0372 - 0.0025, h=0.0040, color="#23262a", w=0.05)
    g.add(k, M=M)


def wrapped(g, text, r, z, h, turn=0.0, color="#23262a"):
    """A line of print round an upright cylinder of radius r, about the side that faces −y (turn: degrees round from there)."""
    wide = {"I": 0.42, "·": 0.42, " ": 0.42, "M": 1.12, "W": 1.18}
    w = [wide.get(c, 0.86) * h for c in text]
    x = -sum(w) / 2
    for c, k in zip(text, w):
        a = turn + math.degrees((x + k / 2) / r)
        x += k
        if c != " ":
            g.label(c, 0, 0, h=h, color=color, M=euler(0, 0, a) @ place(0, -r - 0.0004, z, rx=90))


# invented dishes; no maker's names
MENU = [("BEEF STEW", "food-green", "foil"), ("LENTIL CURRY", "food-foil", "foil"), ("RICE PILAF", "zip", "dry"), ("SHRIMP COCKTAIL", "zip", "dry"), ("COFFEE · BLACK", "food-foil", "drink"), ("MANGO DRINK", "food-foil", "drink"),
        ("TUNA IN OIL", "food-gold", "can"), ("PLOV · LAMB", "food-foil", "can"), ("CHICKEN FAJITA", "food-green", "foil"), ("CRANBERRY · APPLE", "zip", "dry"), ("TEA · LEMON", "food-foil", "drink"), ("CHERRY COBBLER", "food-gold", "foil"), ("COTTAGE CHEESE", "food-foil", "can")]


@part
def drink_top():
    """Spout, folded straw and its clamp."""
    g = box(0.026, 0.016, 0.01, "plastic-white", 0.002).moved(place(0, 0.084, 0.0))
    g.add(tube([(0, 0.088, 0.005), (0.0, 0.105, 0.006), (0.006, 0.125, 0.012), (0.02, 0.142, 0.022), (0.026, 0.158, 0.03)], 0.0026, "hose-clear", 8, smooth=True))
    return g.add(box(0.016, 0.006, 0.008, "plastic-red", 0.0015), place(0.0, 0.112, 0.004, rz=-12))


@part
def can(mat="food-gold", r=0.0385, h=0.036):
    g = lathe([(r - 0.003, 0), (r, 0.0015), (r, 0.004), (r - 0.0012, 0.006), (r - 0.0012, h - 0.006), (r, h - 0.004), (r, h - 0.001), (r - 0.0015, h), (r - 0.003, h - 0.0025), (0, h - 0.0025)], mat, 32)
    ring = tube([(math.cos(a) * 0.009, 0.012 + math.sin(a) * 0.011, h - 0.0008) for a in np.linspace(0, 2 * math.pi, 14)], 0.0012, "steel", 6, smooth=False)
    return g.add(ring).add(prism(rect(0.012, 0.012, 0.003, 2, 0, 0.024), 0.0012, "steel", c=0.0003), place(0, 0, h - 0.0025))


@part
def can_paper(r=0.0385, h=0.036):
    """The paper band round a can: white, a coloured stripe near its foot."""
    r -= 0.0009
    return lathe([(r, 0.0075), (r, 0.0115)], "wipes-blue", 32).add(lathe([(r, 0.0115), (r, h - 0.0075)], "paper", 32))


@part
def bottle(mat="plastic-red", cap="plastic-white", h=0.17, r=0.03, oval=0.7):
    """A squeeze bottle lying along +y from its foot, seen from +z."""
    p = [(0, 0), (r * 0.85, 0), (r, 0.006), (r, h * 0.55), (r * 0.94, h * 0.66), (r * 0.7, h * 0.77), (r * 0.42, h * 0.80)]
    g = lathe(p, mat, 26)
    g.add(lathe([(r * 0.5, h * 0.79), (r * 0.52, h * 0.80), (r * 0.52, h * 0.88), (r * 0.44, h * 0.90), (r * 0.2, h * 0.92), (r * 0.12, h), (0, h)], cap, 22))
    return g.moved(Matrix.Diagonal((1, 1, oval, 1)) @ euler(-90, 0, 0))


def condiment(g, x, y, z, rz, name, mat, cap="plastic-white", h=0.17, r=0.03):
    k = Group("condiment")
    k.add(bottle(mat, cap, h, r), 0, 0, r * 0.7)
    k.label(name, 0, h * 0.34, r * 1.4 + 0.0006, h=0.0085, style="plate", w=r * 1.25, hh=0.024)
    g.add(k, M=place(x, y, z, rz=rz))


@part
def cutlery(kind="spoon"):
    """Spoon, fork, knife (long-handled, for pouches), scissors: along +y, flat on z = 0."""
    if kind == "scissors":
        g = Geo()
        for s in (-1, 1):
            g.add(prism(rounded([(-0.005, 0), (0.005, 0), (0.0015, 0.095), (-0.0015, 0.095)], 0.001, 2), 0.0016, "steel", c=0.0004, back=True), place(0, 0, 0.002 + 0.0016 * (s > 0), rz=s * 6))
            g.add(tube([(s * 0.018 + math.cos(a) * 0.015, -0.03 + math.sin(a) * 0.026, 0.003) for a in np.linspace(0, 2 * math.pi, 18)], 0.0034, "plastic-red", 8, smooth=False))
        return g.add(lathe([(0.004, 0), (0.004, 0.0018), (0, 0.0024)], "steel-dark", 12), place(0, 0.004, 0.0048))
    L = 0.135
    g = prism(rounded([(-0.0055, 0), (0.0055, 0), (0.0032, L), (-0.0032, L)], 0.003, 4), 0.0022, "steel", c=0.0006, back=True, z=0.001)
    if kind == "spoon":
        a = np.linspace(0, 2 * math.pi, 23)
        rr = np.linspace(1, 0, 6)
        A, B = np.meshgrid(a, rr, indexing="ij")
        V = np.stack([np.cos(A) * B * 0.0165, L + 0.022 + np.sin(A) * B * 0.027, 0.0035 - 0.007 * (1 - B ** 2)], 2)
        N = np.stack([np.cos(A) * B * -0.7, np.sin(A) * B * -0.5, np.ones_like(A)], 2)
        N /= np.linalg.norm(N, axis=2, keepdims=True)
        skin(g, V, N, V[..., :2], "steel"), skin(g, V - N * 0.0012, -N, V[..., :2], "steel")
    elif kind == "fork":
        g.add(prism(rounded([(-0.0035, L - 0.004), (0.0035, L - 0.004), (0.0115, L + 0.016), (-0.0115, L + 0.016)], 0.002, 3), 0.0018, "steel", c=0.0005, back=True, z=0.001))
        for k in range(4):
            g.add(prism(rect(0.0032, 0.034, 0.0012, 2, -0.0096 + k * 0.0064, L + 0.030), 0.0016, "steel", c=0.0004, back=True, z=0.001))
    else:
        g.add(prism(rounded([(-0.004, L - 0.003), (0.006, L - 0.003), (0.0075, L + 0.05), (0.0, L + 0.066), (-0.004, L + 0.03)], 0.003, 3), 0.0014, "steel", c=0.0004, back=True, z=0.001))
    return g


@part
def fruit(mat="orange", r=0.036, seed=0):
    p = [(math.sin(t) * r * (1 + 0.02 * math.sin(3 * t + seed)), r - math.cos(t) * r * 0.94) for t in np.linspace(0, math.pi, 15)]
    p[-1] = (0, p[-1][1] - 0.004)
    p[0] = (0, p[0][1])
    return lathe(p, mat, 24).add(tube([(0, 0, 2 * r * 0.93 - 0.005), (0.001, 0, 2 * r * 0.93 + 0.006)], 0.0014, "bag-green", 6))


@part
def flatbread(r=0.085, seed=0):
    """Two tortillas, not quite flat."""
    g = Geo()
    a = np.linspace(0, 2 * math.pi, 33)
    q = np.linspace(1, 0, 7)
    A, B = np.meshgrid(a, q, indexing="ij")
    for k in range(2):
        z = 0.003 + 0.004 * k + 0.004 * B ** 2 * np.sin(2 * A + k + seed) + 0.002 * B * np.sin(5 * A)
        V = np.stack([np.cos(A) * B * r + 0.008 * k, np.sin(A) * B * r, z], 2)
        N = np.cross(np.gradient(V, axis=1), np.gradient(V, axis=0))
        N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
        N[:, -1] = (0, 0, 1)
        N *= np.sign(N[..., 2:])
        skin(g, V, N, V[..., :2], "ru-linen")
        skin(g, V - N * 0.0018, -N, V[..., :2], "ru-linen")
    return g


@part(res=0.9)
def _table_top(w, l):
    """The dining table's top: a brown laminate leaf in an aluminium edge, two grids of finger holes to tie things to."""
    H = [circle(0.008, 10, s * (w / 2 - 0.045), -l / 2 + 0.06 + k * (l - 0.12) / 13) for s in (-1, 1) for k in range(14)]
    g = prism(rect(w, l, 0.03, 5), 0.018, "alu-bead", c=0.004, back=True, holes=[rect(w - 0.14, l - 0.05, 0.01, 3)] + H, hole_depth=0.018)
    return g.add(prism(rect(w - 0.141, l - 0.051, 0.01, 3), 0.0145, "table-top", c=0.001, back=True))


@part
def _leg(h):
    return bar(rect(0.04, 0.04, 0.006, 3), h, "alu-bead", c=0.002).moved(place(0, 0, h / 2, ry=90))


def table(id, h=0.46, w=0.66, l=1.16):
    """The dining table: what makes a module a home. Origin on the deck, x across, y along the aisle, z up."""
    g = Group("table")
    T = Group("top")
    T.add(_table_top(w, l))
    zt = 0.0148
    # webbing across it, food pushed underneath
    for y in (-0.38, -0.05, 0.27):
        T.add(strap([(-w / 2 - 0.004, y, -0.004), (-w / 2 - 0.002, y, 0.018), (-w / 2 + 0.05, y, 0.037), (-0.1, y, 0.0425), (0.1, y, 0.0425), (w / 2 - 0.05, y, 0.037), (w / 2 + 0.002, y, 0.018), (w / 2 + 0.004, y, -0.004)], 0.026,
                    [(-1, 0, 0), (-1, 0, 0.6), (-0.3, 0, 1), (0, 0, 1), (0, 0, 1), (0.3, 0, 1), (1, 0, 0.6), (1, 0, 0)], "webbing", 0.0016))
    P = [(0, -0.17, -0.385, 6), (3, -0.03, -0.40, -8), (4, 0.10, -0.385, 3), (8, 0.21, -0.37, -4), (1, -0.18, -0.06, -4), (5, -0.055, -0.075, 9), (2, 0.07, -0.07, 9), (10, 0.185, -0.03, -6), (11, -0.16, 0.27, 5), (9, -0.02, 0.265, -7), (4, 0.10, 0.28, 8), (0, 0.215, 0.26, -3)]
    for i, (k, x, y, r) in enumerate(P):
        food(T, k, x, y, zt, r, i)
    for i, (k, x, y) in enumerate(((6, -0.22, 0.44), (7, -0.13, 0.46), (12, -0.05, 0.43), (6, -0.20, 0.44))):
        if i == 3:  # one on top of another
            food(T, 7, x, y, zt + 0.038, 40, i)
        else:
            food(T, k, x, y, zt + 0.002, 20 * i, i)
    # cutlery on its Velcro strip, a tray with an open meal, bread, fruit
    T.add(velcro(0.20, 0.07, "velcro-blue"), 0.17, 0.45, zt)
    for i, (k, x) in enumerate((("spoon", 0.095), ("fork", 0.13), ("spoon", 0.165), ("knife", 0.20), ("scissors", 0.245))):
        T.add(cutlery(k), x, 0.38 + 0.03 * (k == "scissors"), zt + 0.0022, rz=(-3, 2, 4, -2, 6)[i])
    T.add(flatbread(0.078), -0.045, 0.118, zt)
    T.add(fruit("orange"), 0.115, 0.10, zt)
    T.add(fruit("red-paint", 0.034, 2), 0.19, 0.125, zt)
    T.add(fruit("orange", 0.035, 1), 0.20, 0.05, zt)
    T.add(wipes("wipes-blue"), -0.19, 0.115, zt, rz=84)
    # condiments stand in an elastic loop at one edge
    C = Group("condiments")
    C.add(box(0.34, 0.075, 0.012, "alu-bead", 0.002, r=0.006))
    for i, (n, m, c, h, r) in enumerate((("TOMATO", "red-paint", "plastic-white", 0.17, 0.030), ("MUSTARD", "yellow-paint", "plastic-red", 0.155, 0.027), ("HOT PEPPER", "ru-rust", "plastic-green", 0.14, 0.022), ("HONEY", "ru-orange", "plastic-black", 0.13, 0.026), ("SALT WATER", "zip", "plastic-blue", 0.12, 0.018), ("GARLIC", "ru-linen", "plastic-green", 0.12, 0.020))):
        x = (-0.135, -0.075, -0.022, 0.032, 0.08, 0.125)[i]
        C.add(bottle(m, c, h, r), x, 0, 0.012, rx=90)
        C.label(n, x, -0.7 * r - 0.0006, h=0.0072, style="plate", w=r * 1.3, hh=0.022, M=place(x, -0.7 * r - 0.0006, 0.012 + h * 0.34, rx=90))
    C.add(strap([(-0.17, 0.02, 0.05), (-0.172, -0.01, 0.05), (-0.15, -0.026, 0.05), (-0.05, -0.0245, 0.05), (0.05, -0.023, 0.05), (0.14, -0.02, 0.05), (0.165, -0.008, 0.05), (0.166, 0.02, 0.05)], 0.02, [(-1, 0, 0), (-1, -0.2, 0), (-0.4, -1, 0), (0, -1, 0), (0, -1, 0), (0.4, -1, 0), (1, -0.2, 0), (1, 0, 0)], "webbing-black", 0.0014))
    T.add(C, 0.0, -0.51, zt)
    g.add(T, 0, 0, h)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(_leg(round(h - 0.004, 3)), sx * (w / 2 - 0.10), sy * (l / 2 - 0.12), 0)
            g.add(box(0.09, 0.09, 0.012, "alu-cast", 0.003, r=0.01), sx * (w / 2 - 0.10), sy * (l / 2 - 0.12), 0)
        # rails under the edge, to hook the feet or a hand
        g.add(handrail(1.054, "blue-anod"), M=basis((sx * (w / 2 + 0.002), 0, h + 0.004), (0, 1, 0), (0, 0, 1)) if sx > 0 else basis((sx * (w / 2 + 0.002), 0, h + 0.004), (0, -1, 0), (0, 0, 1)))
    g.add(box(w - 0.16, 0.05, 0.03, "alu-bead", 0.003), 0, l / 2 - 0.12, h - 0.05)
    g.add(box(w - 0.16, 0.05, 0.03, "alu-bead", 0.003), 0, -l / 2 + 0.12, h - 0.05)
    g.solid(w, l, 0.06, 0, 0, h - 0.02)
    return g


# ---------------------------------------------------------------- galley
def dispenser(id):
    """The potable water dispenser: its needle, hot and ambient, the volume knob, a drink bag being filled."""
    g = Group("dispenser")
    g.add(box(0.46, 0.40, 0.07, "white-clean", 0.005, r=0.012))
    g.label("POTABLE WATER DISPENSER", -0.05, 0.17, 0.0704, h=0.0105)
    g.add(box(0.15, 0.17, 0.05, "alu-bead", 0.004, r=0.01), 0.12, 0.05, 0.07)
    g.label("RACK\nPUSH BAG ON NEEDLE", 0.12, 0.105, 0.1204, h=0.0055)
    g.add(lathe([(0.03, 0), (0.03, 0.006), (0.012, 0.01), (0.010, 0.03), (0.0025, 0.034), (0.0018, 0.05), (0, 0.052)], "steel", 24), 0.12, 0.04, 0.12)
    k = Group()
    food(k, 4, 0, 0, 0, 0, 1)
    g.add(k, M=place(0.12, 0.035, 0.143) @ euler(82, 0, 0) @ place(0, -0.082, -0.01))
    knob(g, f"{id}:volume", -0.12, 0.05, 0.07, "Water volume", 0.028, (-135, 135), [-135, -90, -45, 0, 45, 90, 135], 45)
    for i, t in enumerate(("25", "50", "75", "100", "150", "200", "250")):
        a = math.radians(225 - i * 45)
        g.label(t, -0.12 + math.cos(a) * 0.044, 0.05 + math.sin(a) * 0.044, 0.0704, h=0.0055)
    g.label("VOLUME  ml", -0.12, 0.112, 0.0704, h=0.006)
    button(g, f"{id}:hot", -0.17, -0.055, 0.07, "Hot water", 0.034, 0.034, "plastic-red")
    button(g, f"{id}:ambient", -0.10, -0.055, 0.07, "Ambient water", 0.034, 0.034, "plastic-blue")
    g.label("HOT", -0.17, -0.083, 0.0704, h=0.0065)
    g.label("AMBIENT", -0.10, -0.083, 0.0704, h=0.0065)
    g.add(led(0.003, "led-green"), -0.045, -0.045, 0.07), g.add(led(0.003, "led-amber"), -0.045, -0.063, 0.07)
    g.label("READY", -0.036, -0.045, 0.0704, h=0.005, align="left"), g.label("HEATING", -0.036, -0.063, 0.0704, h=0.005, align="left")
    g.label("CAUTION\nHOT WATER 82 °C", 0.14, -0.13, 0.0704, style="caution", h=0.0085, w=0.15, hh=0.05)
    part_label(g, -0.13, -0.15, 0.0704)
    for s in (-1, 1):
        for y in (-0.18, 0.18):
            g.add(quarter(), s * 0.21, y, 0.07)
    return g


def warmer(id):
    """The food warmer: a suitcase whose lid stands open on pouches tucked in rows."""
    g = Group("warmer")
    g.add(prism(rect(0.46, 0.34, 0.02, 4), 0.09, "alu-cast", c=0.005, holes=[rect(0.41, 0.29, 0.012, 3)], hole_depth=0.05))
    g.add(plate(0.41, 0.29, 0.002, 0.012, "black", 0.0005), 0, 0, 0.042)
    for i, (k, x) in enumerate(((0, -0.135), (8, 0.0), (1, 0.135))):
        food(g, k, x, 0.035, 0.046, (-3, 2, 4)[i], i + 3)
        g.add(strap([(x - 0.066, -0.02, 0.05), (x - 0.045, -0.02, 0.070), (x, -0.02, 0.0755), (x + 0.045, -0.02, 0.070), (x + 0.066, -0.02, 0.05)], 0.02, [(-1, 0, 1), (-0.4, 0, 1), (0, 0, 1), (0.4, 0, 1), (1, 0, 1)], "webbing-black", 0.0014))
    lid = Group()
    lid.add(prism(rect(0.46, 0.34, 0.02, 4), 0.03, "alu-cast", c=0.005, back=True, holes=[rect(0.41, 0.29, 0.012, 3)], hole_depth=0.018), 0, 0.17, 0)
    lid.label("FOOD WARMER 2", 0, 0.25, 0.0124, h=0.010)
    lid.label("30 MIN · 71 °C", 0, 0.225, 0.0124, h=0.0065)
    g.add(lid, M=place(0, 0.172, 0.085, rx=-8))
    toggle(g, f"{id}:power", -0.19, -0.155, 0.09, "Food warmer power")
    g.add(led(0.0026, "led-amber"), -0.16, -0.155, 0.09)
    return g


def galley(id, code):
    """The galley rack: water, warmer, and the pantry's drawers under them."""
    from .racks import H, IW, drawer, frame
    g = frame(code)
    g.add(sills())
    g.add(plate(IW, H - 0.06, 0.003, 0, "white", 0), 0, 0, -0.03, res=0.6)
    g.add(dispenser(f"{id}:pwd"), -0.23, 0.55, -0.03)
    g.add(warmer(f"{id}:warm"), 0.245, 0.36, -0.03)
    p = panel(0.46, 0.13, "white", 0.004, 0.006, step=0.2)
    p.label("GALLEY", -0.12, 0.02, 0.0044, h=0.02)
    toggle(p, f"{id}:pw", 0.10, 0.0, 0.004, "Galley power", guard=True)
    p.label("GALLEY PWR\nN1RS1-2", 0.17, 0.0, 0.0044, h=0.0055)
    g.add(p, -0.23, 0.265, -0.012)
    for i, t in enumerate(("BREAKFAST", "MEAT · FISH", "RICE · SOUP", "DRINKS", "SNACKS · SWEETS")):
        g.add(drawer(f"{id}:d{i}", IW, 0.177, i + 3, t), 0, 0.10 - i * 0.181, -0.004)
    return g


def pantry(g, spots, z=0.0):
    """Cloth pockets on the wall with food in them. spots: (x, y, kinds)."""
    for i, (x, y, kinds) in enumerate(spots):
        k = Group("pocket")
        w = 0.13 * len(kinds) + 0.02
        for j, q in enumerate(kinds):
            food(k, q, -w / 2 + 0.075 + j * 0.13, 0.05, 0.006, (-5, 4, 2, -3)[(i + j) % 4], i + j)
        k.add(drape(round(w, 3), 0.12, 3, 0.004, ("nomex-blue", "nomex")[i % 2], i, 0.4), 0, 0.03, 0.036)
        k.add(strap([(-w / 2, 0.03, 0.0), (-w / 2 + 0.01, 0.03, 0.03), (0, 0.03, 0.043), (w / 2 - 0.01, 0.03, 0.03), (w / 2, 0.03, 0.0)], 0.02, [(-1, 0, 0), (-0.7, 0, 1), (0, 0, 1), (0.7, 0, 1), (1, 0, 0)], "webbing-black", 0.0016))
        g.add(k, x, y, z)


def pennants(g, a, b, words="WELCOME ABOARD!", sag=0.05, seed=0):
    """Paper flags on a string between two points, a letter on each, printed on both sides (so the gap between words belongs in the middle)."""
    a, b = Vector(a), Vector(b)
    n = len(words)
    f = lambda t: a.lerp(b, t) + Vector((0, -sag * 4 * t * (1 - t), 0.012 * math.sin(t * 9 + seed)))
    g.add(unique(tube([f(t / 16) for t in range(17)], 0.0012, "webbing", 6), "string", 0.4))
    w = (b - a).length / (n + 1)
    for i, c in enumerate(words):
        if c == " ":
            continue
        p = f((i + 1) / (n + 1))
        k = Group()
        k.add(prism([(-w * 0.42, -w * 0.95), (0, -w * 0.72), (w * 0.42, -w * 0.95), (w * 0.42, 0), (-w * 0.42, 0)], 0.0005, ("wipes-blue", "salmon", "ru-lime", "ru-peach", "paper")[i % 5], c=0, back=True))
        k.label(c, 0, -w * 0.38, 0.0008, h=w * 0.42, color="#20303c")
        k.label(words[n - 1 - i], 0, 0, h=w * 0.42, color="#20303c", M=place(0, -w * 0.38, -0.0003, ry=180))     # from behind it reads too
        g.add(k, M=place(*p, rx=-6 + 9 * math.sin(i * 2.1), rz=5 * math.sin(i * 1.3)))


def warm(g, color, power=1.0):
    """Every lamp of a group in another colour."""
    g.lamps = [(w, h, p * (power if l == "lamps" else 1), color if l == "lamps" else c, l, s, M) for w, h, p, c, l, s, M in g.lamps]
    for child, *_ in g.items:
        if isinstance(child, Group):
            warm(child, color, power)
    for n in g.nodes:
        if isinstance(n[1], Group):
            warm(n[1], color, power)
    return g


# ---------------------------------------------------------------- spacesuits
def _frames(P):
    """Directions across a path of points, carried along it without twisting."""
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    a = np.cross(T[0], (0, 0, 1) if abs(T[0][2]) < 0.8 else (0, 1, 0))
    U = [a / np.linalg.norm(a)]
    for t in T[1:]:
        u = U[-1] - t * np.dot(U[-1], t)
        U.append(u / np.linalg.norm(u))
    U = np.array(U)
    return T, U, np.cross(T, U)


def stitched(P, N, w=0.011, mat="suit", lines=(0.24,), step=0.0056, th=0.0011, thread="stitch"):
    """A seam along a surface: a welt of the same cloth with lines of stitches in it (where across it, -0.5..0.5). P, N: points on the surface and its normals there."""
    P, N = np.asarray(P, float), np.asarray(N, float)
    g = strap(P, w, N, mat, th, smooth=False)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    at = lambda q, A: np.stack([np.interp(q, s, A[:, k]) for k in range(3)], 1)
    n = max(1, int(s[-1] / step))
    a = (np.arange(n) + 0.2) * s[-1] / n
    b = a + 0.62 * s[-1] / n
    for r in lines:
        ch, v = g.chart(), []
        T = at(b, P) - at(a, P)
        for q in (a, b):
            m = at(q, N)
            m /= np.linalg.norm(m, axis=1, keepdims=True)
            S = np.cross(m, T)
            S /= np.maximum(np.linalg.norm(S, axis=1, keepdims=True), 1e-9)
            for k in (-0.00055, 0.00055):
                v.append(g.verts(at(q, P) + S * (r * w + k) + m * (th + 0.0003), m, np.stack([q, np.full(n, r * w + k)], 1), ch, thread))
        i = np.arange(n)
        g.tris(np.concatenate([np.stack([v[0] + i, v[2] + i, v[3] + i], 1), np.stack([v[0] + i, v[3] + i, v[1] + i], 1)]))
    return g


def seams(g, rings, cols=(), rows=(), **k):
    """Stitched seams over a loft. cols: (point of the ring, first ring, last ring); rows: a ring all round, or (ring, first point, last point)."""
    V = np.array([[tuple(p) for p in r] for r in rings], float)
    m = V.shape[1]
    N = np.cross(np.roll(V, -1, 1) - np.roll(V, 1, 1), np.gradient(V, axis=0))
    if (N * (V - V.mean(1)[:, None])).sum() < 0:
        N = -N
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    for j, a, b in cols:
        g.add(stitched(V[a:b + 1, j % m], N[a:b + 1, j % m], **k))
    for r in rows:
        i, a, b = r if isinstance(r, tuple) else (r, 0, m)
        q = np.arange(a, b + 1) % m
        g.add(stitched(V[i, q], N[i, q], **k))
    return g


def limb(path, radii, mat="suit", bellows=(), seed=0, n=30, m=56, crease=0.05, bands=(), cols=(), rows=()):
    """A sleeve of padded cloth along a path: soft creases round it, deeper folds where it bends. bellows: (where 0..1, half width, folds).
    cols, rows: its seams (see `seams`)."""
    from .geo import catmull
    P = np.array(catmull([tuple(p) for p in path], 10), float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    t = np.linspace(0, 1, m)
    P = np.stack([np.interp(t * d[-1], d, P[:, k]) for k in range(3)], 1)
    _, U, V = _frames(P)
    r = np.interp(t, np.linspace(0, 1, len(radii)), radii)
    rings = []
    for i in range(m):
        a = np.arange(n) / n * 2 * math.pi
        O = np.cos(a)[:, None] * U[i] + np.sin(a)[:, None] * V[i]
        q = P[i] + O * r[i]
        w = crease * r[i] * (0.8 * noise3(q * np.array([16, 34, 16]) + seed * 7.1, seed) + 0.6 * noise3(q * 38 + seed * 3.3, seed + 4))
        for c, h, k in bellows:
            z = (t[i] - c) / h
            if abs(z) < 1:
                w = w + r[i] * 0.075 * (1 - z * z) * np.sin(z * math.pi * k + 0.5 * np.sin(a * 2 + seed))
        rings.append(q + O * w[:, None] * min(1, t[i] / 0.08, (1 - t[i]) / 0.10))    # smooth where a metal ring takes hold of it
    return seams(loft(rings, mat, bands), rings, cols, rows)


@part(res=1.0)
def _suit_torso(seed=0):
    """Hard upper torso under its cloth, and the waist below it."""
    H = [(-0.02, 0.165, 0.118, 2.3), (0.02, 0.185, 0.130, 2.5), (0.10, 0.200, 0.140, 2.7), (0.20, 0.212, 0.146, 2.8), (0.30, 0.215, 0.146, 2.8), (0.37, 0.200, 0.138, 2.6), (0.42, 0.165, 0.126, 2.3), (0.445, 0.125, 0.118, 2.0)]
    rings = []
    for k in range(22):
        y = -0.02 + 0.465 * k / 21
        a, b, e = (np.interp(y, [h[0] for h in H], [h[j] for h in H]) for j in (1, 2, 3))
        q = egg(a, b, 40, e)
        p = np.stack([q[:, 0], np.full(40, y), -q[:, 1]], 1)
        rings.append(p * (1 + 0.012 * noise3(p * 26 + seed * 5, seed))[:, None])
    g = seams(loft(rings, "suit"), rings, ((0, 1, 18), (20, 1, 18), (26, 2, 19), (34, 2, 19)), ((2, 0, 40), (19, 19, 41)))
    # brief: from the waist bearing down to where the legs begin
    B = [(-0.045, 0.165, 0.120), (-0.09, 0.185, 0.130), (-0.15, 0.200, 0.135), (-0.22, 0.205, 0.128), (-0.28, 0.185, 0.105), (-0.315, 0.13, 0.07), (-0.33, 0.04, 0.03)]
    rings = []
    for k in range(18):
        y = -0.045 - 0.285 * k / 17
        a, b = (np.interp(-y, [-h[0] for h in B], [h[j] for h in B]) for j in (1, 2))
        q = egg(a * (1 + 0.03 * math.sin(k * 1.9)), b * (1 + 0.03 * math.sin(k * 1.9)), 40, 2.4)
        p = np.stack([q[:, 0], np.full(40, y), -q[:, 1]], 1)
        rings.append(p * (1 + 0.03 * noise3(p * 22 + seed * 3, seed + 1))[:, None])
    g.add(seams(loft(rings, "suit"), rings, ((0, 1, 13), (20, 1, 13), (30, 1, 16), (10, 1, 16)), ((2, 0, 40), (9, 21, 39))))
    bearing = lathe([(0.170, -0.017), (0.176, -0.015), (0.179, -0.008), (0.179, 0.008), (0.176, 0.015), (0.170, 0.017)], "alu-bead", 72).moved(Matrix.Translation((0, -0.032, 0)) @ Matrix.Diagonal((1.0, 1, 0.72, 1)) @ euler(-90, 0, 0))
    return g.add(bearing)


@part(res=1.0)
def _helmet():
    """Neck ring, white shell, gold visor drawn down in its opening, the shade over it. Looks along +z; origin at the neck."""
    C = Matrix.Translation((0, 0.155, 0.01)) @ Matrix.Diagonal((1.0, 1.12, 1.08, 1))
    f, R = math.radians(64), 0.158
    out = [(math.sin(a) * R * 1.06, math.cos(a) * R * 1.06) for a in np.linspace(math.pi - 0.001, f, 22)]
    g = lathe([(0, -R * 1.06)] + out[1:] + [(math.sin(f) * R * 1.02, math.cos(f) * R * 1.02 + 0.006), (math.sin(f) * R * 0.97, math.cos(f) * R * 1.0)], "white-clean", 48).moved(C)
    g.add(lathe([(math.sin(a) * R, math.cos(a) * R) for a in np.linspace(f * 1.03, 0.0, 15)][:-1] + [(0, R)], "visor-gold", 44), C)
    g.add(lathe([(0.128, 0.0), (0.138, 0.002), (0.142, 0.009), (0.142, 0.019), (0.137, 0.029), (0.128, 0.032)], "alu-bead", 72), euler(-90, 0, 0))
    for s in (-1, 1):
        g.add(lathe([(0.026, 0), (0.026, 0.008), (0.02, 0.012), (0, 0.012)], "white-clean", 24), C @ place(s * R * 1.02, 0.0, 0.02, ry=90 * s))
        g.add(cap_bolt(0.007).geo, C @ place(s * (R * 1.02 + 0.012), 0.0, 0.02, ry=90 * s))
        # lamps and the camera's housing beside the visor
        L = place(s * 0.168, 0.215, 0.055, ry=s * 8)
        g.add(box(0.05, 0.075, 0.075, "white-clean", 0.006, r=0.012), L)
        for y in (-0.018, 0.018):
            g.add(lathe([(0.016, 0), (0.016, 0.006), (0.0135, 0.007), (0.012, 0.002)], "alu-bead", 20), L @ place(0, y, 0.075))
            g.add(prism(circle(0.0125, 18), 0.0008, "lens", c=0, side=False), L @ place(0, y, 0.077))
    g.add(box(0.07, 0.045, 0.06, "white-clean", 0.005, r=0.01), place(0, 0.325, -0.01, rx=8))
    return g


def _digit(g, path, r, palm, l, seed=0, joints=(0.30, 0.62), n=14, m=26):
    """A finger of a pressure glove on g: cloth over a bladder, pinched at the joints, a round tip in a cap of silicone and a pad on the inner
    side of each joint's bone. path runs to the middle of the tip's ball; r: radius; palm: the way its inner side looks at the root; l: where the cap begins (0..1)."""
    from .geo import catmull
    P = np.array(catmull([tuple(p) for p in path], 6), float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    t = np.linspace(0, 1, m)
    P = np.stack([np.interp(t * d[-1], d, P[:, k]) for k in range(3)], 1)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    U = np.cross(np.asarray(palm, float), T[0])
    D = np.cross(T, U)
    D /= np.linalg.norm(D, axis=1, keepdims=True)       # towards the palm
    U = np.cross(D, T)
    R = r * (1.07 - 0.23 * t)
    for j in joints:
        R = R * (1 - 0.13 * np.exp(-(((t - j) / 0.045) ** 2)) + 0.05 * np.exp(-(((t - j) / 0.12) ** 2)))
    def ring(i, a, up=0.0, k=None):
        o = np.cos(a)[:, None] * D[i] + np.sin(a)[:, None] * U[i]
        q = P[i] + o * R[i]
        w = 0.05 * R[i] * noise3(q * np.array([55, 160, 160]) + seed * 5.3, seed) * (1 - np.clip((t[i] - 0.75) / 0.1, 0, 1))
        return P[i] + o * (R[i] + w + up)[:, None]
    A = np.arange(n) / n * 2 * math.pi
    ball = [(math.sin(b), math.cos(b)) for b in np.linspace(0, math.pi / 2, 6)[1:]]
    def tip(a, up):
        o = np.cos(a)[:, None] * D[-1] + np.sin(a)[:, None] * U[-1]
        return [P[-1] + (R[-1] + up) * (s * T[-1] + max(c, 0.004) * o) for s, c in ball]
    g.add(loft([ring(i, A) for i in range(m)] + tip(A, 0.0), "suit"))
    k = int(l * m)
    cap = [ring(k, A, -0.0006), ring(k, A, 0.0008)] + [ring(i, A, 0.0011) for i in range(k + 1, m)] + tip(A, 0.0011)
    g.add(loft(cap, "silicone"))
    # the pads: raised patches with rounded ends
    ends = [0.12, *joints]
    for a, b in zip(ends, ends[1:]):
        i0, i1 = int((a + 0.045) * m) + 1, int((b - 0.045) * m)
        V = []
        for i in range(i0, i1 + 1):
            e = min(i - i0, i1 - i)
            q = np.linspace(-1, 1, 9) * (0.72 if e == 0 else 0.95)
            V.append(ring(i, q, 0.0026 * (e > 0) * np.array([0, 0.9, 1, 1, 1, 1, 1, 0.9, 0]) - 0.0012))
        _sheet(g, V, "silicone", -D[(i0 + i1) // 2])


def _sheet(g, V, mat, back):
    """A small patch through a grid of points; back: a direction it does not face."""
    V = np.array(V, float)
    N = np.cross(np.gradient(V, axis=0), np.gradient(V, axis=1))
    N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-9)
    if (N @ np.asarray(back, float)).sum() > 0:
        N = -N
    u = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(V[:, V.shape[1] // 2], axis=0), axis=1))])
    v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(V[len(V) // 2], axis=0), axis=1))])
    skin(g, V, N, np.stack(np.meshgrid(u, v, indexing="ij"), 2), mat)


@part(res=1.0)
def _glove(s=1, seed=0):
    """A pressure glove hanging half closed, as an empty one does: wrist ring at the origin, fingers along −y, palm towards +z; s: its thumb is
    on the side of −s x. White cloth, grey silicone on everything that grips, a strap over the back of the hand."""
    H = [(0.012, 0.0480, 0.0480, 2.0), (-0.008, 0.0485, 0.0475, 2.0), (-0.020, 0.0440, 0.0415, 2.0), (-0.029, 0.0455, 0.0415, 2.1), (-0.038, 0.0410, 0.0365, 2.2), (-0.047, 0.0425, 0.0355, 2.3),
         (-0.057, 0.0420, 0.0315, 2.4), (-0.075, 0.0465, 0.0290, 2.6), (-0.100, 0.0505, 0.0265, 2.8), (-0.122, 0.0510, 0.0235, 2.8), (-0.136, 0.0485, 0.0195, 2.7), (-0.145, 0.0430, 0.0135, 2.4), (-0.149, 0.0300, 0.0060, 2.2)]
    ys = np.concatenate([np.linspace(0.012, -0.057, 24), np.linspace(-0.064, -0.149, 15)])
    col = lambda y, j: float(np.interp(-y, [-h[0] for h in H], [h[j] for h in H]))
    rings = []
    for y in ys:
        q = egg(col(y, 1), col(y, 2), 36, col(y, 3))
        p = np.stack([q[:, 0], np.full(36, y), q[:, 1]], 1)
        rings.append(p * (1 + 0.03 * noise3(p * np.array([30, 90, 30]) + seed * 4.1, seed + 2) * (y < -0.02))[:, None])
    g = seams(loft(rings, "suit"), rings, ((0 if s > 0 else 18, 22, 35),), (3, 23), w=0.007, step=0.0042, lines=(-0.26, 0.26))
    face = lambda x, y, up=0.0: (x, y, col(y, 2) * (1 - min(abs(x) / col(y, 1), 0.99) ** col(y, 3)) ** (1 / col(y, 3)) + up)
    # fingers, spread a little; the little one most curled
    for k, (x, l, c) in enumerate(((-0.0372, 0.062, 1.0), (-0.0125, 0.073, 1.08), (0.0125, 0.069, 1.16), (0.0366, 0.053, 1.25))):
        x, o = x * s, 0.07 * (k - 1.4) * s
        a, p = 0.10, Vector((x, -0.128, 0.001))
        path = [tuple(p + Vector((0, 0.012, 0)))]
        for f, bend in ((0.36, 0.34), (0.34, 0.62), (0.30, 0.62)):
            for h in (0.5, 0.5):
                p = p + Vector((math.sin(o) * math.cos(a), -math.cos(a), math.sin(a))) * (l * 1.18 * f * h)
                path.append(tuple(p))
                a += bend * c / 2
        _digit(g, path, 0.0130 if k < 3 else 0.0120, (0, 0, 1), 0.80, seed + k)
    # the thumb, across the palm's edge
    T = [(-0.030 * s, -0.062, 0.006), (-0.047 * s, -0.082, 0.015), (-0.060 * s, -0.102, 0.027), (-0.063 * s, -0.122, 0.040), (-0.058 * s, -0.139, 0.051)]
    _digit(g, T, 0.0148, (0.72 * s, 0.0, 0.70), 0.74, seed + 7, (0.52,))
    # pads of the palm: a row under the fingers, the ball of the thumb, the heel of the hand
    for x0, x1, y0, y1 in ((-0.041, -0.016, -0.121, -0.106), (-0.012, 0.012, -0.123, -0.106), (0.016, 0.041, -0.121, -0.106), (-0.018, 0.042, -0.101, -0.088), (0.004, 0.040, -0.083, -0.066), (-0.036, -0.016, -0.083, -0.066)):
        c, h = (x0 + x1) / 2 * s, (x1 - x0) / 2
        _sheet(g, [[face(c + h * q * (1 if 0 < j < 5 else 0.84), y, 0.0026 * (abs(q) < 1 and 0 < j < 5) - 0.0011) for j, y in enumerate((y0, y0 + 0.0012, y0 * 0.65 + y1 * 0.35, y0 * 0.35 + y1 * 0.65, y1 - 0.0012, y1))]
                   for q in (-1, -0.9, -0.5, 0, 0.5, 0.9, 1)], "silicone", (0, 0, -1))
    # over the back of the hand: a strap with its bar, so that the palm can't balloon
    back = lambda x, y, up: (x, y, -face(x, y, up)[2])
    g.add(strap([back(x * s, -0.092, 0.0012) for x in np.linspace(-0.047, 0.047, 13)], 0.019, [(x * 9, 0, -1) for x in np.linspace(-0.047, 0.047, 13)], "webbing", 0.0016, smooth=False))
    g.add(prism(rect(0.012, 0.027, 0.002, 2), 0.003, "steel", c=0.0008, holes=[rect(0.0055, 0.0205, 0.001, 1)]), place(0.024 * s, -0.092, -face(0.024, -0.092, 0.0022)[2], ry=180))
    return g


@part(res=1.0)
def _suit_boot(seed=0):
    ys = np.array([-0.105, -0.095, -0.07, -0.02, 0.03, 0.08, 0.125, 0.155, 0.168])
    wx = np.array([0.02, 0.042, 0.050, 0.052, 0.052, 0.056, 0.055, 0.042, 0.015])
    tp = np.array([0.07, 0.12, 0.150, 0.150, 0.128, 0.105, 0.088, 0.070, 0.045])
    f = lambda i, z0, z1, k, q=1.0: [(x, (z0 + z1) / 2 + y, ys[i] * q) for x, y in egg(wx[i] * q, (z1 - z0) / 2, 22, k)]
    end = lambda i, z: [(x * 0.02, (0.016 + tp[i]) / 2 + (y - (0.016 + tp[i]) / 2) * 0.02, z) for x, y, _ in f(i, 0.016, tp[i], 2.4)]    # heel and toe closed
    g = loft([end(0, -0.110)] + [f(i, 0.016, tp[i], 2.4) for i in range(9)] + [end(8, 0.173)], "suit")
    seams(g, [f(i, 0.016, tp[i], 2.4) for i in range(9)], ((1, 1, 7), (10, 1, 7)), ((3, 0, 11), (6, 0, 11)), w=0.009)
    t = np.linspace(0, 1, 15)
    y = -0.116 + 0.294 * (1 - np.cos(t * math.pi)) / 2
    w = np.interp(y, ys, wx + 0.004) * np.minimum(1, np.sqrt(np.sin(t * math.pi) * 2.2))
    sole = [(-a, -b) for a, b in zip(w, y)] + [(a, -b) for a, b in zip(w[-2:0:-1], y[-2:0:-1])]
    return g.add(prism(sole, 0.026, "plastic-grey", c=0.004, back=True).moved(euler(-90, 0, 0)))


@part(res=1.0)
def _backpack(seed=0):
    """Life support in its cloth cover: a tall soft-edged box with flaps, seams and a tool rail each side."""
    rings = []
    for k in range(24):
        u = k / 23
        y = -0.10 + 0.80 * u
        f = min(1, min(u, 1 - u) / 0.06)
        f = 0.86 + 0.14 * math.sqrt(1 - (1 - f) ** 2)
        q = egg(0.292 * f, 0.105 * f, 56, 7)
        p = np.stack([q[:, 0], np.full(56, y), q[:, 1]], 1)
        n = noise3(p * 15 + seed * 3, seed)
        rings.append(p * (1 + 0.009 * n)[:, None])
    g = seams(loft(rings, "suit"), rings, ((35, 2, 21), (49, 2, 21), (0, 2, 21), (28, 2, 21)), (3, 20))
    for y in (0.0, 0.70 - 0.10):  # lids top and bottom
        q = egg(0.262, 0.088, 40, 7)
        g.add(prism(q, 0.012, "suit", c=0.005, back=True).moved(place(0, 0.685 if y else -0.085, 0, rx=-90 if y else 90)))
    for y in (0.16, 0.42):
        g.add(strap([(-0.297, y, -0.09), (-0.298, y, 0.0), (-0.290, y, 0.10), (-0.2, y, 0.1085), (0, y, 0.110), (0.2, y, 0.1085), (0.290, y, 0.10), (0.298, y, 0.0), (0.297, y, -0.09)], 0.035, [(-1, 0, 0), (-1, 0, 0), (-0.7, 0, 0.7), (0, 0, 1), (0, 0, 1), (0, 0, 1), (0.7, 0, 0.7), (1, 0, 0), (1, 0, 0)], "suit", 0.0022))
    return g


def chest(id):
    """The control box on the chest: display, purge and oxygen valves, dials, connectors on its underside."""
    g = Group("chest")
    g.add(box(0.30, 0.165, 0.085, "white-clean", 0.007, r=0.016))
    g.add(plate(0.13, 0.034, 0.004, 0.004, "black", 0.001), -0.045, 0.045, 0.085)
    g.add(plate(0.118, 0.022, 0.0003, 0.001, "lit-green", 0), -0.045, 0.045, 0.0892)
    g.label("O2 98%   SUIT OK", -0.045, 0.045, 0.0897, h=0.0075, color="#0b2110")
    knob(g, f"{id}:temp", 0.085, 0.035, 0.085, "Suit temperature", 0.026, value=-60)
    g.label("COOL      WARM", 0.085, 0.072, 0.0854, h=0.005)
    for i, t in enumerate(("POWER", "FAN", "PUMP", "COMM")):
        toggle(g, f"{id}:sw{i}", -0.115 + i * 0.047, -0.015, 0.085, "Suit " + t.lower(), on=i == 0)
        g.label(t, -0.115 + i * 0.047, -0.042, 0.0854, h=0.0042)
    g.add(lathe([(0.017, 0), (0.017, 0.012), (0.012, 0.016), (0.012, 0.028), (0.018, 0.03), (0.018, 0.038), (0, 0.04)], "red-paint", 22), 0.105, -0.045, 0.085)
    g.label("PURGE", 0.062, -0.058, 0.0854, h=0.0048)
    for i, (x, m) in enumerate(((-0.10, "blue-anod"), (-0.045, "alu-bead"), (0.02, "red-paint"), (0.075, "alu-bead"))):
        g.add(lathe([(0.018, 0), (0.018, 0.006), (0.0145, 0.009), (0.0145, 0.03), (0.0165, 0.032), (0.0165, 0.04), (0, 0.04)], m, 20), x, -0.0825, 0.045, rx=90)
    for s in (-1, 1):
        g.add(cap_bolt(0.006), s * 0.138, 0.068, 0.085), g.add(cap_bolt(0.006), s * 0.138, -0.068, 0.085)
    return g


@part(res=1.0)
def _suit_leg(s):
    """A leg from the hip to the ankle ring, bent a little at the knee, two bands in red round the thigh for the suit that has them."""
    return limb([(s * 0.095, -0.205, 0.0), (s * 0.112, -0.31, 0.012), (s * 0.128, -0.44, 0.045), (s * 0.135, -0.56, 0.075 + 0.02 * s), (s * 0.133, -0.69, 0.035), (s * 0.128, -0.80, -0.02 + 0.02 * s)], [0.105, 0.112, 0.102, 0.092, 0.083, 0.070], "suit",
                ((0.14, 0.13, 3), (0.6, 0.16, 5)), s + 9, bands=((12, 15, "red-paint"), (18, 21, "red-paint")), cols=((7, 2, 12), (22, 2, 12), (7, 21, 53), (22, 21, 53)), rows=(7, 48))


def suit(id, name, stripe=None, seed=0):
    """A spacesuit in its stand, facing +z; origin at the waist, on the wall. The backpack hangs on two posts; arms and legs float a little."""
    g = Group("suit")
    B = Group("body")
    B.add(_suit_torso(), 0, 0, 0)
    B.add(_backpack(), 0, 0.0, -0.225)
    B.add(_helmet(), 0, 0.44, 0.0)
    B.add(chest(f"{id}:dcm"), 0, 0.165, 0.135, rx=-6)
    B.label(name, -0.115, 0.335, h=0.013, style="plate", M=place(-0.115, 0.334, 0.1395, rx=-9, ry=-8))
    from .node import emblem
    B.add(emblem(3 + seed * 4), M=place(0.125, 0.33, 0.138, rx=-9, ry=9), s=0.85)
    R = rng(seed + 3)
    for s in (-1, 1):
        # shoulder bearing, arm, wrist ring
        b = place(s * 0.196, 0.29, 0.02, ry=90 * s, rz=0) @ euler(12, 0, 0)
        B.add(lathe([(0.088, -0.012), (0.099, -0.008), (0.099, 0.012), (0.090, 0.018)], "alu-bead", 36), M=b)
        w = Vector((s * (0.34 - 0.03 * seed), -0.10 + 0.03 * s * (1 - 2 * seed), 0.185))
        path = [(s * 0.20, 0.288, 0.02), (s * 0.275, 0.265, 0.03), (s * 0.355, 0.15, 0.045), (s * 0.385, 0.035, 0.085), (s * 0.372, -0.045, 0.130), tuple(w)]
        B.add(unique(limb(path, [0.094, 0.098, 0.086, 0.078, 0.064, 0.0525], "suit", ((0.2, 0.16, 4), (0.62, 0.17, 5)), seed * 3 + s, cols=((4, 2, 53), (19, 2, 53)), rows=(8, 50)), "sleeve", 1.0))
        d = (w - Vector(path[-2])).normalized()
        Q = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        Q.translation = w
        B.add(lathe([(0.052, -0.02), (0.057, -0.016), (0.057, 0.006), (0.051, 0.010), (0.051, 0.022), (0.047, 0.024)], "blue-anod" if seed else "alu-bead", 40), M=Q)
        H = basis(w + d * 0.022, (-d).cross(Vector((0, 0.3, 1))).normalized(), -d)
        B.add(_glove(s), M=H)
        # a mirror and a checklist on the cuffs
        c = w - d * 0.075
        N = basis(c + (Vector((s * 0.25, 0.55, 0.6)).normalized()) * (0.070 if s < 0 else 0.077), d.cross(Vector((s * 0.25, 0.55, 0.6))).normalized(), d)
        if s < 0:
            B.add(plate(0.07, 0.085, 0.010, 0.006, "paper", 0.001), M=N)
            B.label("CUFF CHECKLIST\nLOW O2: STOP\nCONNECT SCU", 0, 0.01, h=0.0048, M=N @ place(0, 0.008, 0.0104))
        else:
            B.add(plate(0.055, 0.05, 0.004, 0.008, "steel", 0.001), M=N)
        # legs
        ank = Vector((s * 0.128, -0.80, -0.02 + 0.02 * s))
        B.add(_suit_leg(s), mats={"red-paint": stripe or "suit"})
        B.add(lathe([(0.071, -0.012), (0.078, -0.008), (0.078, 0.008), (0.071, 0.012)], "alu-bead", 30), M=Matrix.Translation(ank) @ euler(-90 + 14, 0, 0))
        B.add(_suit_boot(seed), M=Matrix.Translation((s * 0.129, -0.955, -0.045 + 0.02 * s)) @ euler(9, s * 5, 0))
    # tethers at the hips: a reel, a hook on its strap
    for s in (-1, 1):
        B.add(box(0.075, 0.10, 0.04, "alu-bead", 0.006, r=0.02), M=place(s * 0.19, -0.10, 0.075, ry=s * 55))
        B.add(strap([(s * 0.21, -0.13, 0.11), (s * 0.225, -0.21, 0.135), (s * 0.21, -0.30, 0.15), (s * 0.18, -0.35, 0.155)], 0.025, [(s * 0.8, 0, 0.6)] * 4, "webbing", 0.0022))
        B.add(tether_hook(), M=place(s * 0.178, -0.375, 0.157, rz=180 + s * 12, ry=s * 20))
    g.add(B, 0, 0, 0.345)
    # the stand
    for s in (-1, 1):
        g.add(box(0.05, 1.0, 0.05, "alu-bead", 0.004, r=0.006), s * 0.20, 0.27, -0.042)
    g.add(box(0.52, 0.05, 0.03, "alu-bead", 0.004, r=0.006), 0, 0.73, 0.0)
    g.add(box(0.52, 0.05, 0.03, "alu-bead", 0.004, r=0.006), 0, -0.18, 0.0)
    g.solid(0.66, 1.55, 0.52, 0, 0.0, 0)
    return g


@part
def tether_hook():
    """A large locking hook: body, gate, eye; 13 cm, along +y."""
    g = prism(rounded([(-0.018, -0.03), (0.018, -0.03), (0.022, 0.02), (0.03, 0.06), (0.012, 0.092), (-0.016, 0.085), (-0.024, 0.06), (-0.018, 0.055), (-0.004, 0.068), (0.008, 0.066), (0.012, 0.05), (0.004, 0.02), (-0.018, 0.012)], 0.004, 3), 0.012, "alu", c=0.002, back=True, z=0.006)
    g.add(prism(rect(0.007, 0.05, 0.003, 2, -0.018, 0.036), 0.008, "steel", c=0.001, back=True, z=0.004))
    return g.add(prism(rect(0.045, 0.016, 0.005, 3, 0, -0.036), 0.01, "alu-bead", c=0.002, back=True, z=0.005, holes=[rect(0.03, 0.005, 0.002, 2, 0, -0.037)]))


# ---------------------------------------------------------------- tools for work outside
@part(res=1.1)
def _pistol():
    """The powered driver: motor housing, grip with its trigger, battery, a long socket. Barrel along +x, grip down −y."""
    X = euler(0, 90, 0)
    g = lathe([(0, -0.085), (0.026, -0.083), (0.036, -0.074), (0.038, -0.06), (0.038, 0.03), (0.034, 0.038), (0.034, 0.075), (0.026, 0.09), (0.020, 0.094), (0.020, 0.112), (0, 0.112)], "alu-cast", 36).moved(X)
    g.add(lathe([(0.0395, -0.045), (0.0415, -0.043), (0.0415, -0.020), (0.0395, -0.018)], "yellow-paint", 36), X)
    g.add(lathe([(0.0075, 0.11), (0.0075, 0.225), (0.0115, 0.228), (0.0115, 0.262), (0.007, 0.263), (0.007, 0.250), (0, 0.250)], "steel", 20), X)
    g.add(prism(rounded([(-0.052, -0.02), (0.004, -0.02), (-0.004, -0.075), (-0.018, -0.150), (-0.068, -0.140), (-0.056, -0.085)], 0.010, 4), 0.034, "black-anod", c=0.007, back=True, z=0.017))
    g.add(prism(rounded([(0.002, -0.040), (0.012, -0.042), (0.004, -0.078), (-0.006, -0.076)], 0.003, 3), 0.018, "red-paint", c=0.002, back=True, z=0.009))
    g.add(prism(rounded([(-0.080, -0.136), (0.002, -0.150), (-0.004, -0.196), (-0.086, -0.182)], 0.008, 4), 0.062, "white-clean", c=0.006, back=True, z=0.031))
    g.add(prism(rect(0.07, 0.030, 0.004, 3, -0.02, 0.045), 0.034, "black", c=0.004, back=True, z=0.017))
    return g


def pistol(g, M):
    k = Group("pistol grip tool")
    k.add(_pistol())
    k.add(plate(0.048, 0.016, 0.0004, 0.001, "lit-green", 0), -0.02, 0.046, 0.0172)
    k.label("12.0 FT-LB", -0.02, 0.046, 0.0178, h=0.0066, color="#0b2110")
    k.label("PGT 1006", -0.012, 0.004, 0.0384, h=0.0068, style="plate")
    k.label("BATTERY", -0.045, -0.165, 0.0314, h=0.0068)
    k.add(tether_ring(), -0.075, -0.115, 0.018)
    g.add(k, M=M)


@part
def tether_ring():
    return tube([(math.cos(a) * 0.012, math.sin(a) * 0.012, 0) for a in np.linspace(0, 2 * math.pi, 16)], 0.0018, "steel", 6, smooth=False)


@part
def ratchet(L=0.26):
    g = prism(rounded([(-0.011, 0), (0.011, 0), (0.009, L * 0.72), (0.018, L * 0.82), (0.022, L * 0.92), (0.012, L), (-0.012, L), (-0.022, L * 0.92), (-0.018, L * 0.82), (-0.009, L * 0.72)], 0.006, 4), 0.012, "steel", c=0.003, back=True, z=0.006)
    g.add(prism(rect(0.026, 0.11, 0.009, 4, 0, 0.055), 0.022, "rubber", c=0.005, back=True, z=0.011))
    return g.add(lathe([(0.011, 0.006), (0.011, 0.03), (0.0085, 0.031), (0.0085, 0.02), (0, 0.02)], "steel", 18), place(0, L * 0.91, 0))


@part(res=0.9)
def ball_arm(n=11):
    """Body restraint tether: a stack of balls on a cable that locks stiff, a clamp at its end."""
    P = [(0.17 * math.sin(k / n * 2.4), -0.036 * k, 0.03 + 0.02 * math.sin(k * 0.6)) for k in range(n)]
    g = Geo()
    for p in P:
        g.add(lathe([(math.sin(a) * 0.021, -math.cos(a) * 0.021) for a in np.linspace(0, math.pi, 10)], "alu-bead", 18), place(*p))
    g.add(box(0.05, 0.06, 0.05, "alu-cast", 0.005, r=0.01), place(P[0][0], P[0][1] + 0.045, P[0][2] - 0.025))
    return g.add(prism(rounded([(-0.03, 0), (0.03, 0), (0.035, -0.07), (0.012, -0.075), (0.010, -0.03), (-0.010, -0.03), (-0.012, -0.075), (-0.035, -0.07)], 0.005, 3), 0.026, "alu-bead", c=0.003, back=True, z=0.013), place(P[-1][0], P[-1][1] - 0.012, P[-1][2], rz=-25))


def tether_pile(seed=0):
    """Waist tethers hung by their hooks: tan webbing in long loops."""
    R = rng(seed + 2)
    g = Group("tethers")
    for k in range(6):
        x = -0.15 + k * 0.06
        w, h, z = R.uniform(0.035, 0.06), R.uniform(0.28, 0.42), 0.015 + 0.012 * (k % 3)
        g.add(unique(strap([(x, 0, z), (x + w * 0.6, -h * 0.3, z + 0.012), (x + w * 0.7, -h * 0.8, z + 0.008), (x + w * 0.2, -h, z + 0.004), (x - w * 0.5, -h * 0.85, z + 0.006), (x - w * 0.55, -h * 0.35, z + 0.014), (x - w * 0.1, -0.02, z + 0.008)], 0.025, [(0.15, 0, 1), (0.25, 0, 1), (0.1, 0, 1), (0, -0.2, 1), (-0.1, 0, 1), (-0.25, 0, 1), (0, 0, 1)], "webbing", 0.002, turn=7), "tether", 0.8))
        g.add(tether_hook(), x, 0.02, z + 0.004, rz=R.uniform(-8, 8))
    return g


@part
def boot_plate():
    """Foot restraint: a perforated plate with toe loops and heel cleats, on its stem."""
    H = [circle(0.012, 12, -0.12 + 0.048 * i, -0.09 + 0.045 * j) for i in range(6) for j in range(5) if not (i in (2, 3) and j == 2)]
    g = prism(rect(0.36, 0.28, 0.04, 5), 0.014, "alu-bead", c=0.003, back=True, holes=H, hole_depth=0.014)
    for s in (-1, 1):
        g.add(strap([(s * 0.03, 0.05, 0.012), (s * 0.035, 0.05, 0.05), (s * 0.09, 0.05, 0.075), (s * 0.145, 0.05, 0.05), (s * 0.15, 0.05, 0.012)], 0.05, [(-s, 0, 0), (-s, 0, 0.6), (0, 0, 1), (s, 0, 0.6), (s, 0, 0)], "alu", 0.006))
        g.add(prism(rounded([(-0.035, 0), (0.035, 0), (0.028, 0.03), (-0.028, 0.03)], 0.006, 3), 0.02, "alu-cast", c=0.003, back=True), place(s * 0.09, -0.125, 0.012))
    return g.add(lathe([(0.03, 0), (0.03, -0.02), (0.018, -0.03), (0.018, -0.14), (0.024, -0.145), (0.024, -0.17), (0, -0.17)][::-1], "steel", 24))


@part
def battery():
    """A suit battery: a white brick with a handle and its connector."""
    g = box(0.105, 0.125, 0.10, "white-clean", 0.004, r=0.006)
    g.add(tube([(-0.036, 0.02, 0.10), (-0.036, 0.02, 0.122), (-0.026, 0.02, 0.13), (0.026, 0.02, 0.13), (0.036, 0.02, 0.122), (0.036, 0.02, 0.10)], 0.004, "steel", 8, smooth=False))
    return g.add(lathe([(0.012, 0), (0.012, 0.012), (0.009, 0.014), (0, 0.014)], "alu-bead", 16), place(0.03, -0.035, 0.10))


def charger(id, code):
    """Battery rack: eight suit batteries in their bays over the charger's panel, tool lockers below."""
    from .racks import H, IW, frame, locker
    g = frame(code)
    g.add(sills())
    b = Group("bays")
    b.add(prism(rect(IW, 0.42, 0.008, 3), 0.12, "sky", c=0.004, holes=[rect(0.118, 0.138, 0.005, 2, (i - 3) * 0.132, (0.085, -0.085)[j]) for i in range(7) for j in range(2)], hole_depth=0.10))
    R = rng(2)
    for i in range(7):
        for j in range(2):
            x, y = (i - 3) * 0.132, (0.085, -0.085)[j]
            if (i, j) in ((2, 1), (5, 0)):
                b.add(plate(0.114, 0.134, 0.001, 0, "black", 0), x, y, 0.021)
                b.label("OUT\nFOR EVA", x, y, 0.0225, h=0.010, color="#d9b13c")
                continue
            b.add(battery(), x, y, 0.028)
            b.label(f"LLB {2041 + i * 3 + j}", x - 0.012, y - 0.045, 0.1284, h=0.0062, style="plate")
            b.add(led(0.0028, "led-green" if (i + j) % 4 else "led-amber"), x, y + 0.0775, 0.12)
    b.label("EMU BATTERIES", -0.35, 0.192, 0.1204, h=0.012)
    g.add(b, 0, H / 2 - 0.26, -0.11)
    p = panel(IW, 0.20, "white", 0.004, 0.006, step=0.19)
    p.label("BATTERY CHARGER ASSEMBLY", -0.22, 0.07, 0.0044, h=0.011)
    p.add(plate(0.26, 0.11, 0.005, 0.005, "black", 0.0014), 0.27, 0.0, 0.004)
    p.screen("uia", 0.24, 0.094, 0.27, 0.0, 0.0096)
    for i in range(4):
        toggle(p, f"{id}:ch{i}", -0.40 + i * 0.07, -0.01, 0.004, f"Charger channel {i + 1}", on=i != 2)
        p.label(f"CH {i + 1}", -0.40 + i * 0.07, -0.038, 0.0044, h=0.0055)
        p.add(led(0.0026, "led-green" if i != 2 else "steel-dark"), -0.40 + i * 0.07, 0.03, 0.004)
    knob(p, f"{id}:mode", -0.05, -0.01, 0.004, "Charge mode", 0.022, (-60, 60), [-60, 0, 60], 0)
    p.label("CHARGE   AUTO   DISCH", -0.05, 0.032, 0.0044, h=0.005)
    g.add(p, 0, 0.225, -0.004)
    for i in range(2):
        for j in range(3):
            g.add(locker(f"{id}:l{i}{j}", 0.476, 0.254, i * 3 + j, ("EVA TOOLS A", "TETHERS", "GLOVES · 3 PR", "SAFER", "LCVG", "REPAIR KIT")[i * 3 + j], "sky"), (i - 0.5) * 0.484, -0.02 - j * 0.262, 0.0)
    return g


def tool_board(g):
    """Cloth board with the tools for the next walk strapped on, each in its place. About 0.95 x 0.8, z out of the wall."""
    from .soft import cover
    g.add(cover(0.94, 0.78, "nomex", 11, 0.012, 0.1))
    pistol(g, place(-0.27, 0.24, 0.055, rz=-4))
    pistol(g, place(0.12, 0.25, 0.055, rz=3))
    for x, y in ((-0.30, 0.13), (0.09, 0.14)):
        g.add(strap([(x - 0.055, y, 0.006), (x - 0.05, y, 0.05), (x, y, 0.076), (x + 0.045, y, 0.05), (x + 0.05, y, 0.006)], 0.022, [(-1, 0, 0), (-0.8, 0, 0.7), (0, 0, 1), (0.8, 0, 0.7), (1, 0, 0)], "webbing-black", 0.0016))
    for i, (x, L) in enumerate(((-0.40, 0.26), (-0.335, 0.22), (-0.275, 0.30))):
        g.add(ratchet(L), x, -0.32, 0.018, rz=(2, -3, 1)[i])
    g.add(strap([(-0.44, -0.23, 0.01), (-0.42, -0.23, 0.032), (-0.335, -0.23, 0.036), (-0.25, -0.23, 0.032), (-0.23, -0.23, 0.01)], 0.024, [(-1, 0, 0.5), (-0.3, 0, 1), (0, 0, 1), (0.3, 0, 1), (1, 0, 0.5)], "webbing-black", 0.0016))
    for i in range(5):  # sockets in a strip
        g.add(lathe([(0.012, 0), (0.0125, 0.002), (0.0125, 0.045), (0.009, 0.046), (0.009, 0.03), (0, 0.03)], "steel", 18), -0.14 + i * 0.036, -0.30, 0.018)
    g.add(box(0.19, 0.05, 0.02, "blue-anod", 0.003), -0.068, -0.30, 0.006)
    g.label("7/16   1/2   5/8   3/4   1", -0.068, -0.262, 0.012, h=0.007, style="plate")
    g.add(tether_pile(1), 0.24, 0.02, 0.008)
    for i in range(2):
        g.add(coil(0.05, 4, 0.0035, ("cable-steel", "cable-orange", "cable-white")[i], i + 3, 0.06), -0.12 + i * 0.13, -0.12, 0.014)
    for x, y, t in ((-0.3, 0.355, "PGT 1006"), (0.12, 0.355, "PGT 1007"), (-0.34, -0.355, "RATCHET · TORQUE"), (0.26, -0.355, "WAIST TETHERS")):
        g.label(t, x, y, 0.012, h=0.010, style="plate")


def umbilical(pts, r=0.026):
    """A suit's umbilical: water, oxygen, power and data in one white cloth sleeve, too stiff for a sharp bend."""
    P = [np.array(tuple(p), float) for p in pts]
    for _ in range(2):      # corners cut twice
        P = [P[0], *(q for a, b in zip(P, P[1:]) for q in (a * 0.75 + b * 0.25, a * 0.25 + b * 0.75)), P[-1]]
    return tube([tuple(p) for p in P], r, "nomex", 12)
