"""Kibo's far end: two round windows over the airlock's drum, in a wall of white cloth with a printed grid. Also the ball that flies."""
import math
import numpy as np
from mathutils import Matrix, Vector
from col_parts import *
from col_parts import _cloth
from jpm_racks import dial, handwheel
from kit import gear, living as lv, node, soft
from kit.geo import Geo, bar, box, circle, euler, lathe, place, prism, rect, strap, tube
from kit.parts import *
from kit.scene import Group, part, rng, unique

WINDOWS = ((-0.56, 0.52), (0.56, 0.52))
RW_, LOCK, RL = 0.245, (0.0, -0.36), 0.50     # radius of the view; the airlock's middle, its clear radius


@part(res=0.7)
def _wall(w=2.1):
    return prism(rect(w, w), 0.004, "white-clean", c=0, side=False, z=-0.004, holes=[circle(RW_ + 0.045, 40, *p) for p in WINDOWS] + [circle(RL + 0.02, 56, *LOCK)], hole_depth=0.05)


@part(res=0.3)
def _skin(w=2.6):
    """The hull behind it, open only where the glass is and where the drum passes."""
    return prism(rect(w, w), 0.002, "steel-dark", c=0, side=False, holes=[circle(RW_ + 0.02, 40, *p) for p in WINDOWS] + [circle(RL + 0.06, 56, *LOCK)])


@part(res=0.8)
def _sheet(seed=2, w=2.06):
    """The cloth: one sheet with three round cut-outs, thin grey lines printed on it every 20 cm."""
    n = 75
    s = np.linspace(-w / 2, w / 2, n)
    X, Y = np.meshgrid(s, s, indexing="ij")
    P, N = np.stack([X, Y, np.full_like(X, 0.004)], 2), np.zeros((n, n, 3)) + [0, 0, 1.0]
    far = np.min([np.hypot(X - x, Y - y) - (RW_ + 0.075) for x, y in WINDOWS] + [np.hypot(X - LOCK[0], Y - LOCK[1]) - (RL + 0.09)], 0)
    rim = np.minimum(w / 2 - np.abs(X), w / 2 - np.abs(Y))
    h = Geo()
    V = _cloth(h, P, N, np.stack([X, Y], 2), "nomex", seed, 0.007, np.clip(np.minimum(far, rim) / 0.07, 0, 1))
    h.packed()
    ok = (far > 0).ravel()
    h.t = [h.t[0][ok[h.t[0]].all(1)]]
    g = Geo()
    g.add(h)
    good = far > 0.02
    for k in range(1, 10):
        i = round(k * (n - 1) / 10)
        for A, G in ((V[i], good[i]), (V[:, i], good[:, i])):
            run = []
            for q in range(0, n, 2):
                if G[q]:
                    run.append(tuple(A[q] + [0, 0, 0.0009]))
                if (not G[q] or q >= n - 2) and run:
                    if len(run) > 1:
                        g.add(strap(run, 0.0016, (0, 0, 1), "print-light", 0.0002, turn=40))
                    run = []
    return g


# ---------------------------------------------------------------- windows
@part(res=0.9)
def _tube(r0, r1, z0, z1, mat, seg=48):
    """The inside of a round opening, its normals to the axis."""
    return lathe([(r1, z1), (r0, z0)], mat, seg)


@part(res=1.0)
def _window_ring(r=RW_):
    """Two bolted rings, one on the other: brown primer below, steel above."""
    g = lathe([(r + 0.105, 0), (r + 0.105, 0.012), (r + 0.100, 0.016), (r + 0.055, 0.016), (r + 0.055, 0.030), (r + 0.050, 0.034), (r + 0.012, 0.034), (r + 0.004, 0.028), (r, -0.02)], "alu-cast", 64)
    return g


def window(id, n):
    g = Group("window")
    g.add(_window_ring())
    r = RW_
    for ring, m, z in ((r + 0.078, 28, 0.016), (r + 0.033, 24, 0.034)):
        for k in range(m):
            a = (k + 0.5) / m * 2 * math.pi
            g.add(bolt(), math.cos(a) * ring, math.sin(a) * ring, z, rz=math.degrees(a))
    # the well: two panes, a seal at each, black between
    g.add(_tube(r - 0.012, r, -0.045, -0.018, "seal-dark"))
    g.add(_tube(r - 0.018, r - 0.012, -0.13, -0.045, "matt-black"))
    g.add(_tube(r - 0.024, r - 0.018, -0.20, -0.13, "alu"))
    g.glass(circle(r - 0.013, 40), 0, 0, -0.047)
    g.glass(circle(r - 0.019, 40), 0, 0, -0.132)
    g.lamp(0.42, 0.42, 0, 0, -0.205, power=3.4, color=(0.66, 0.82, 1.0), layer="day")
    g.label(f"WINDOW {n}", 0, r + 0.118, 0.0136, h=0.011)
    # the cover, swung aside on its hinge
    c = Group()
    R = r + 0.045
    c.add(cover(R), R + 0.02, 0, 0)
    c.label("WINDOW COVER\nKEEP CLOSED WHEN NOT IN USE", R + 0.02, 0.10, 0.0125, h=0.009)
    c.add(pull(0.10, 0.03, 0.005, "blue-anod"), R + 0.02 + (R - 0.05), 0, 0.012, rz=90)
    return g, c, R


@part
def bolt(r=0.0075):
    """Hexagon head on a washer."""
    g = lathe([(r * 1.35, 0), (r * 1.35, 0.0016), (r, 0.0016)], "steel", 10)
    return g.add(prism(circle(r, 6), 0.0062, "steel", c=0.001), place(0, 0, 0.0016))


@part
def cover(R):
    g = lathe([(R, 0), (R, 0.007), (R * 0.96, 0.010), (R * 0.90, 0.010), (R * 0.88, 0.006), (R * 0.55, 0.006), (R * 0.52, 0.009), (0, 0.012)], "white-clean", 44)
    return g.add(lathe([(0, -0.004), (R * 0.50, -0.004), (R * 0.53, -0.001), (R * 0.80, -0.001), (R * 0.82, -0.006), (R * 0.88, -0.006), (R * 0.90, -0.001), (R, 0)], "white-clean", 44)).add(lathe([(R * 0.82, -0.0062), (R * 0.835, -0.0085), (R * 0.865, -0.0085), (R * 0.88, -0.0062)], "seal-dark", 40))


# ---------------------------------------------------------------- the airlock
@part(res=1.0)
def _lock_ring(r=RL):
    """The wide white ring round the airlock's mouth."""
    g = lathe([(r + 0.125, 0), (r + 0.125, 0.030), (r + 0.118, 0.040), (r + 0.050, 0.040), (r + 0.046, 0.052), (r + 0.040, 0.056), (r + 0.012, 0.056), (r, 0.046), (r, -0.02)], "white", 80)
    return g.add(lathe([(r + 0.034, 0.0566), (r + 0.030, 0.0596), (r + 0.024, 0.0566)], "seal", 72))


@part(res=1.0)
def _lock_door(r=RL + 0.03):
    """The inner hatch: a dished white disc with ribs, a dark ring round a small port."""
    g = lathe([(r, 0), (r, 0.024), (r * 0.985, 0.030), (r * 0.86, 0.030), (r * 0.84, 0.040), (r * 0.62, 0.052), (r * 0.30, 0.060), (0, 0.062)], "white", 72)
    # its far side: a skin of ribs round a boss, the seal's land at the rim
    g.add(lathe([(0, -0.030), (r * 0.16, -0.030), (r * 0.18, -0.012), (r * 0.80, -0.006), (r * 0.82, -0.018), (r * 0.86, -0.018), (r * 0.88, 0), (r, 0)], "alu-cast", 60))
    for k in range(12):
        g.add(prism(rect(r * 0.62, 0.012, 0.002, 1, r * 0.49, 0), 0.020, "alu-cast", c=0.002, back=True), euler(0, 180, 0) @ euler(0, 0, k * 30) @ place(0, 0, 0.004))
    for k in (0, 3, 4, 5, 6, 7):     # none under the port
        a = k * 45 + 22.5
        g.add(prism(rect(r * 0.42, 0.026, 0.006, 2, r * 0.60, 0), 0.030, "white", c=0.004, back=True), euler(0, 0, a) @ place(0, 0, 0.030))
    return g


@part
def _porthole(r=0.075):
    g = lathe([(r * 1.35, 0), (r * 1.35, 0.022), (r * 1.28, 0.028), (r * 1.04, 0.028), (r, 0.022), (r, 0.016)], "black-anod", 48)
    g.add(prism(circle(r * 1.01, 32), 0.0004, "glass-dark", c=0, side=False), place(0, 0, 0.018))
    for k in range(10):
        a = k / 10 * 2 * math.pi
        g.add(pin(0.0052).geo, place(math.cos(a) * r * 1.17, math.sin(a) * r * 1.17, 0.028))
    return g


@part
def _crank():
    """The latch crank: a hub, an arm, a grip that folds."""
    g = lathe([(0.038, 0), (0.038, 0.022), (0.034, 0.028), (0.016, 0.028), (0.014, 0.034), (0, 0.034)], "alu-bead", 28)
    g.add(prism(lv.rounded([(-0.022, -0.02), (0.022, -0.02), (0.015, 0.23), (-0.015, 0.23)], 0.012, 4), 0.014, "alu-bead", c=0.003, back=True), place(0, 0, 0.026))
    return g.add(lathe([(0.008, 0.0), (0.008, 0.012), (0.0165, 0.014), (0.0175, 0.05), (0.0165, 0.098), (0.010, 0.104), (0, 0.104)], "plastic-black", 18), place(0, 0.212, 0.038))


@part
def _dog():
    """One of the latches round the door, on its rod."""
    g = box(0.06, 0.042, 0.030, "steel", 0.004, r=0.006)
    return g.add(lathe([(0.012, 0.03), (0.012, 0.038), (0, 0.038)], "steel-dark", 12))


@part(res=0.7)
def _drum(r=RL - 0.01, L=0.92):
    """The chamber, seen from its mouth: ribs of grey metal, normals to the axis."""
    P = [(0, -L), (r * 0.97, -L)]
    n = 11
    for k in range(n):
        z0, z1 = -L + 0.03 + k * (L - 0.05) / n, -L + 0.03 + (k + 0.72) * (L - 0.05) / n
        P += [(r, z0), (r, z1), (r - 0.014, z1 + 0.005), (r - 0.014, z0 + (L - 0.05) / n - 0.005)]
    P += [(r, -0.012), (r + 0.01, 0.0)]
    P = P[::-1]
    return lathe(P, "alu-cast", 64)


@part(res=0.8)
def _table(w=0.56, L=0.72):
    """The slide table: a perforated plate on two rails."""
    H = [circle(0.009, 7, (i - 3) * 0.072, (j - 4) * 0.075) for i in range(7) for j in range(9)]
    g = prism(rect(w, L, 0.012, 3), 0.014, "alu-bead", c=0.002, holes=H, hole_depth=0.013)
    for s in (-1, 1):
        g.add(box(0.036, L + 0.12, 0.030, "steel", 0.003), place(s * (w / 2 - 0.05), -0.03, -0.032))
    return g


def airlock(id):
    """Frame: the end wall's, moved to the airlock's middle. The door swings into the module on the hinge at the left."""
    g = Group("airlock")
    g.add(_lock_ring())
    n = 36
    for k in range(n):
        a = (k + 0.5) / n * 2 * math.pi
        g.add(bolt(), math.cos(a) * (RL + 0.088), math.sin(a) * (RL + 0.088), 0.040)
    for k, a in enumerate((52, 128, 236, 304)):
        t = math.radians(a)
        g.label(("CAUTION\nKEEP SEAL CLEAN", "CAUTION\nPINCH POINT")[k % 2], math.cos(t) * (RL + 0.088), math.sin(t) * (RL + 0.088), 0.0482, style="caution", h=0.0075, w=0.13, hh=0.05, rz=a - 90 if a < 180 else a + 90)
    door = f"{id}:door"
    q = g.inside(door)
    q.add(_drum(), 0, 0, 0)
    q.add(_table(), 0, -0.14, -0.42, rx=-90)
    q.add(gear.small_box(0.20, 0.16, 0.13, "alu-cast", "SMALL SATELLITES", 5, 2), -0.13, -0.12, -0.32, rx=-90)
    q.add(gear.small_box(0.16, 0.20, 0.10, "gold", "MATERIAL SAMPLES", 6, 1), 0.12, -0.12, -0.42, rx=-90)
    q.add(lathe([(0.32, 0), (0.32, 0.03), (0.29, 0.04), (0.10, 0.05), (0, 0.052)], "white", 40), 0, 0, -0.90)
    q.label("OUTER HATCH", 0, 0.18, -0.854, h=0.03)
    # the door
    R = RL + 0.03
    d = Group()
    d.add(_lock_door(), R + 0.03, 0, 0)
    c = R + 0.03
    d.add(_porthole(), c - 0.02, 0.27, 0.044)
    for k in range(8):
        a = math.radians(k * 45)
        d.add(_dog(), c + math.cos(a) * (R - 0.045), math.sin(a) * (R - 0.045), 0.026, rz=math.degrees(a))
        r0, r1 = 0.034, R - 0.075
        if k != 2:
            d.add(rod(round(r1 - r0, 3)), M=place(c, 0, 0.074) @ euler(0, 0, math.degrees(a)) @ place((r0 + r1) / 2, 0, 0))
    d.control(f"{id}:crank", "crank", _crank(), c, 0, 0.062, rz=128, axis=(0, 0, -1), range=(0, 720), value=0, shape="wrap", at=(0, 0.212, 0.09), out=(0, 0, 1), along=(0, 0, 1), radius=0.0175, label="Airlock latch crank")
    for s, t, u in ((-1, "INNER", "LATCH ↻ 8 TURNS"), (1, "HATCH", "CHECK ΔP = 0")):
        d.label(t, c + s * 0.062, -0.135, 0.0608, h=0.0165)
        d.label(u, c + s * 0.062, -0.165, 0.0604, h=0.0062)
    d.add(handrail(0.216, "blue-anod"), c + 0.32, -0.16, 0.036, rz=65)
    for y in (-0.10, 0.10):
        d.add(box(0.13, 0.05, 0.03, "alu-bead", 0.004, r=0.008), 0.04, y, 0.012)
    g.add(lathe([(0.016, -0.15), (0.016, 0.15), (0, 0.15)], "steel", 16), -c, 0, 0.072, rx=-90)
    for y in (-0.16, 0.16):
        g.add(box(0.06, 0.05, 0.055, "alu-bead", 0.004, r=0.008), -c - 0.012, y, 0.034)
    g.control(door, "door", d, -c, 0, 0.060, axis=(0, -1, 0), range=(0, 112), detents=[0, 112], value=0, shape="wrap", at=(c + 0.32, -0.16, 0.09), out=(0, 0, 1), along=(0.4, 0.9, 0), radius=0.012, label="Airlock inner hatch")
    return g


@part
def rod(L):
    return bar(circle(0.0075, 10), L, "steel", c=0.001)


def lock_panel(id):
    """The airlock's own panel: pressure, the vent and fill valves, the table's switches."""
    g = slab(0.30, 0.50, "white-clean", step=0.4)
    z = 0.005
    g.label("AIRLOCK CONTROL", 0, 0.225, z + 0.0004, h=0.011)
    g.add(display("airlock", 0.22, 0.1375), 0, 0.125, z)
    for i, t in enumerate(("PUMP", "TABLE", "HEATER")):
        toggle(g, f"{id}:sw{i}", -0.08 + i * 0.08, 0.005, z, f"Airlock {t.lower()}", guard=i == 0, on=i == 2)
        g.label(t, -0.08 + i * 0.08, -0.025, z + 0.0004, h=0.0055)
    g.add(dial(110), -0.085, -0.085, z, s=0.9)
    g.label("ΔP", -0.085, -0.13, z + 0.0004, h=0.007)
    for i, t in enumerate(("FILL", "VENT")):
        g.control(f"{id}:v{i}", "knob", handwheel(), 0.0 + i * 0.09, -0.085, z, axis=(0, 0, -1), range=(0, 270), detents=[0, 90, 180, 270], value=0, shape="wrap", at=(0.028, 0, 0.034), out=(0, 0, 1), along=(0, 1, 0), radius=0.008, label=("Airlock fill valve", "Airlock vent valve")[i])
        g.label(t, 0.0 + i * 0.09, -0.13, z + 0.0004, h=0.006)
    h = Group()
    h.add(plate(0.036, 0.17, 0.012, 0.012, "red-paint", 0.003), 0, 0.065, 0.012)
    h.add(lathe([(0.026, 0), (0.026, 0.012), (0.02, 0.026), (0, 0.027)], "steel", 20))
    h.label("LOCK", 0, 0.10, 0.0244, h=0.010, color="#f2f2ee", rz=90)
    g.control(f"{id}:lock", "lever", h, -0.055, -0.20, z, axis=(0, 0, -1), range=(-80, 80), detents=[-80, 80], value=80, shape="wrap", at=(0, 0.12, 0.026), out=(0, 0, 1), along=(0, 1, 0), radius=0.012, label="Airlock lock lever")
    g.label("LOCK →", 0.075, -0.175, z + 0.0004, h=0.0085)
    g.label("← FREE", -0.115, -0.225, z + 0.0004, h=0.0065)
    return g


def far_wall(id="jpm:alk"):
    g = Group("far end")
    g.add(_wall())
    g.add(_sheet(), 0, 0, 0)
    g.add(_skin(), 0, 0, -0.10)
    for n, (x, y) in enumerate(WINDOWS):
        w, c, R = window(f"jpm:win{n + 1}", n + 1)
        g.add(w, x, y, 0.004)
        s = -1 if n == 0 else 1          # hinged on the outer side
        M = place(x + s * (R + 0.02), y, 0.052) @ (euler(0, 0, 180) if s > 0 else Matrix.Identity(4)) @ euler(0, -96, 0)      # built standing open
        g.add(box(0.05, 0.12, 0.045, "alu-bead", 0.004, r=0.008), x + s * (R + 0.045), y, 0.004)
        if n == 0:      # taken off: standing open it would hide the arm console's second monitor
            g.label("COVER 1 REMOVED\nSTOWED IN HUB", x + s * (R + 0.045), y - 0.085, 0.0125, style="card", h=0.0055, w=0.075, hh=0.036, seed=4)
            continue
        g.control(f"jpm:win{n + 1}:cover", "door", c, M=M, axis=(0, 1, 0), range=(0, 96), detents=[0, 96], value=0, shape="wrap", at=(2 * R - 0.03, 0, 0.042), out=(0, 0, 1), along=(0, 1, 0), radius=0.005, label=f"Window {n + 1} cover")
    g.add(airlock(id), *LOCK, 0.004)
    g.add(lock_panel(id), 0.86, -0.36, 0.018)
    return g


# ---------------------------------------------------------------- the ball that flies
@part(res=1.1)
def _ball(r=0.078):
    """A white ball with two round eyes and small fan openings."""
    n, m = 40, 21
    a, b = np.meshgrid(np.linspace(0, 2 * math.pi, n), np.linspace(-math.pi / 2, math.pi / 2, m), indexing="ij")
    N = np.stack([np.cos(b) * np.cos(a), np.cos(b) * np.sin(a), np.sin(b)], 2)
    groove = np.exp(-((b / 0.05) ** 2)) * 0.0012
    g = Geo()
    g.grid(N * (r - groove)[..., None], N, np.stack([a * r, b * r], 2), "white-clean")
    F = lambda x, y: euler(-y, x, 0) @ place(0, 0, r - 0.002)
    g.add(prism(rect(0.092, 0.05, 0.022, 5), 0.0035, "black-gloss", c=0.0015), F(0, 8))
    for s in (-1, 1):
        g.add(lathe([(0.0155, 0.0), (0.0155, 0.0034), (0.010, 0.0034), (0.010, 0.0028)], "led-blue", 20), F(s * 15, 8) @ place(0, 0, 0.0035))
        for q in (-1, 1):
            g.add(lathe([(0.013, 0), (0.013, 0.002), (0.0105, 0.002), (0.0100, 0.0008), (0, 0.0008)], "grey-dark", 16), F(s * 70, q * 34))
    return g.add(lathe([(0.0075, 0), (0.0075, 0.002), (0.004, 0.002), (0, 0.0016)], "lens", 14), F(0, -18))


def camera_ball(id):
    """The free-flying camera in its dock."""
    g = Group("ball")
    g.add(plate(0.20, 0.24, 0.012, 0.014, "white-clean", 0.003))
    g.add(lathe([(0.072, 0), (0.072, 0.018), (0.062, 0.026), (0.052, 0.022), (0.03, 0.014), (0, 0.014)], "plastic-grey", 32), 0, 0.025, 0.012)
    for s in (-1, 1):
        g.add(strap([(s * 0.070, 0.025, 0.014), (s * 0.090, 0.025, 0.060), (s * 0.088, 0.025, 0.105), (s * 0.074, 0.025, 0.118)], 0.022, [(s, 0, 0), (s, 0, 0), (s, 0, 0.2), (s, 0, 1)], "alu", 0.0016))
    g.add(_ball(), 0, 0.025, 0.104, rx=6, ry=-10)
    button(g, f"{id}:wake", -0.04, -0.090, 0.012, "Wake the camera ball", 0.034, 0.02, "key-lit")
    g.label("WAKE", -0.04, -0.108, 0.0124, h=0.005)
    g.label("CAMERA BALL · DOCK", 0, 0.108, 0.0124, h=0.0065)
    g.add(dot(0.003, "led-green"), 0.035, -0.09, 0.012)
    g.label("CHARGED", 0.062, -0.09, 0.0124, h=0.0045)
    return g
