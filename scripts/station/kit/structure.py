"""What holds a US module together: the four corner standoffs with lamps and utilities, the gaps between racks, the end bulkheads,
hatchways, hatches and the vestibules between modules. Module frames: wall(run, bay, side) gives a rack's place."""
import math
import numpy as np
from mathutils import Matrix, Vector
from .geo import Geo, bar, basis, box, circle, euler, lathe, place, prism, rect, tube
from .gear import audio_unit, fire_locker, mask_locker, outlet_panel, small_box, smoke_detector, warning_panel
from .parts import *
from .racks import _ring
from .scene import Group, part, rng, unique
from .soft import cover

W, K = 1.05, 0.24           # half width of the aisle, leg of the corner standoffs (layout.ts: Run.w, build.ts: k)
FACE = K * math.sqrt(2)     # width of a standoff's face


def wall(side, u, axis="z", c=(0, 0), w=W, h=W):
    """Frame of a wall at `u` along a run: z into the aisle, x along the module, y up on the walls and across the aisle on deck and
    overhead. side: D O L R as in layout.ts."""
    s, t = {"D": (0, -h), "O": (0, h), "L": (-w, 0), "R": (w, 0)}[side]
    A = Vector((0, 0, 1)) if axis == "z" else Vector((1, 0, 0))
    S = Vector((1, 0, 0)) if axis == "z" else Vector((0, 0, 1))
    Y = Vector((0, 1, 0))
    o = A * u + S * (c[0] + s) + Y * (c[1] + t)
    n = {"D": Y, "O": -Y, "L": S, "R": -S}[side]
    y = S if side in "DO" else Y
    return basis(o, y.cross(n), y)


def corner(k, u, axis="z", c=(0, 0), w=W, h=W):
    """Frame of a standoff's face. k: 'OL' 'OR' overhead, 'DL' 'DR' deck. x runs along the module, y towards the overhead or side."""
    st, ss = (1 if k[0] == "O" else -1), (-1 if k[1] == "L" else 1)
    A = Vector((0, 0, 1)) if axis == "z" else Vector((1, 0, 0))
    S = Vector((1, 0, 0)) if axis == "z" else Vector((0, 0, 1))
    Y = Vector((0, 1, 0))
    o = A * u + S * (c[0] + ss * (w - K / 2)) + Y * (c[1] + st * (h - K / 2))
    n = (-S * ss - Y * st).normalized()
    y = (Y - S * (ss * st)).normalized()
    return basis(o, y.cross(n), y)


# ---------------------------------------------------------------- standoffs
def standoff_over(id, L, seed=0, on=True, power=9.0):
    """Overhead standoff for one bay: the lamp, an outlet panel, an air diffuser, seat tracks along both edges, the cable run."""
    R = rng(seed + 11)
    g = Group("standoff")
    g.add(plate(L, FACE, 0.003, 0.0, "white", 0), 0, 0, -0.03, res=0.5)
    for s in (-1, 1):
        g.add(track(L), 0, s * (FACE / 2 - 0.018), -0.001, rz=90)
        g.add(box(L, 0.036, 0.03, "alu", 0.0015), 0, s * (FACE / 2 - 0.018), -0.031)
    lamp(g, f"{id}:lamp", 0.02 if seed % 2 else -0.02, 0.0, -0.027, power=power)
    x = L / 2 - 0.16
    g.add(grille(0.25, 0.2, "white", "louvre" if seed % 2 else "mesh"), x if seed % 2 else -x, 0, -0.027)
    p = outlet_panel(3, seed, id, 0.27, 0.095)
    g.add(p, -x if seed % 2 else x, 0.05, -0.027)
    q = panel(0.27, 0.095, "white", 0.004, 0.005, screw, 0.13, 0.008)
    q.label(R.choice(("STANDOFF 1 · UTILITY", "TRAY A · DATA", "TRAY B · POWER")), 0, 0.022, 0.0044, h=0.005)
    q.add(velcro(), -0.06, -0.015, 0.004)
    q.add(velcro(0.05, 0.025, "velcro-blue"), 0.05, -0.012, 0.004)
    g.add(q, -x if seed % 2 else x, -0.052, -0.027)
    return g


def standoff_deck(id, L, seed=0):
    """Deck standoff for one bay: blue closeouts with Velcro, a return-air screen, a wire tray, seat tracks."""
    R = rng(seed + 23)
    g = Group("standoff")
    g.add(plate(L, FACE, 0.003, 0.0, "steel-dark", 0), 0, 0, -0.07, res=0.5)
    for s in (-1, 1):
        g.add(track(L), 0, s * (FACE / 2 - 0.018), -0.001, rz=90)
        g.add(box(L, 0.036, 0.07, "alu", 0.0015), 0, s * (FACE / 2 - 0.018), -0.071)
    # upper half: blue panels; lower half: the open tray
    n = 2
    for i in range(n):
        w = L / n - 0.008
        x = -L / 2 + (i + 0.5) * L / n
        if i == seed % 2:
            p = panel(round(w, 4), 0.15, "blue-paint", 0.004, 0.006, step=0.2)
            for k in range(R.randint(3, 6)):
                stick(p, R, (-0.4 * w, 0.4 * w), (-0.035, 0.035), 0.004, 0.038, 0.038, turns=(-9, -3, 2, 7, 11))
            if R.random() < 0.6:
                part_label(p, w * 0.3, 0.03, 0.0044)
        else:
            p = Group()
            p.add(grille(round(w, 4), 0.15, "blue-paint", "mesh"))
            p.label("RETURN AIR", -w * 0.3, 0.066, 0.0054, h=0.0045, color="#dfe6ee")
        g.add(p, x, 0.057, -0.006)
    m = max(2, int(L / 0.3))
    for i in range(m + 1):
        g.add(tray_rib(), -L / 2 + 0.012 + i * (L - 0.024) / m, -0.085, -0.066)
    for k in range(3):
        g.add(bundle([(-L / 2, -0.125 + k * 0.034, -0.045), (-L * 0.2, -0.12 + k * 0.034 + R.uniform(-0.008, 0.008), -0.04), (L * 0.2, -0.125 + k * 0.034 + R.uniform(-0.008, 0.008), -0.043), (L / 2, -0.125 + k * 0.034, -0.045)],
                     R.randint(3, 6), 0.012, seed * 5 + k, tie=0.3), 0, 0, 0)
    return g


@part(res=0.5)
def tray_rib(mat="alu"):
    g = prism(rect(0.016, 0.13, 0.003), 0.004, mat, c=0.0008)
    for y in (-0.055, -0.018, 0.018, 0.055):
        g.add(box(0.014, 0.003, 0.05, mat, 0.0008), place(0, y, 0.003))
    return g


def gap(L, w=0.179, seed=0, kind=None):
    """The strip between two racks. kind: 'panel', 'wires' (open, bundles running through) or 'cloth'."""
    R = rng(seed + 37)
    kind = kind or R.choice(("panel", "panel", "wires", "cloth"))
    g = Group("gap")
    # its back and sides run on behind the standoffs, or one looks into nothing at both ends
    g.add(plate(w, L + 0.3, 0.002, 0, "white", 0), 0, 0, -0.13, res=0.3)
    for s in (-1, 1):
        g.add(plate(0.13, L + 0.3, 0.002, 0, "grey", 0), s * w / 2, 0, -0.065, ry=-90 * s, res=0.3)
    if kind == "panel":
        n = 2 + seed % 2
        for i in range(n):
            h = L / n - 0.006
            p = panel(w - 0.008, round(h, 4), R.choice(("white", "cream")), 0.004, 0.006, step=0.22)
            for k in range(R.randint(0, 3)):
                stick(p, R, (-0.03, 0.03), (-0.35 * h, 0.35 * h), 0.004)
            if R.random() < 0.5:
                part_label(p, 0, h * 0.3, 0.0044, h=0.0019)
            g.add(p, 0, -L / 2 + (i + 0.5) * L / n, -0.012)
    elif kind == "cloth":
        g.add(cover(w - 0.012, L - 0.02, R.choice(("nomex", "nomex", "nomex-blue")), seed % 4, 0.07, 0.35, pin=0.27), 0, 0, -0.02)
    else:
        for k in range(3):
            x = (k - 1) * 0.045
            g.add(bundle([(x, -L / 2, -0.09), (x + R.uniform(-0.02, 0.02), -L * 0.2, -0.07 + R.uniform(-0.02, 0.03)), (x + R.uniform(-0.02, 0.02), L * 0.15, -0.075), (x, L / 2, -0.09)], R.randint(3, 6), 0.013, seed * 3 + k), 0, 0, 0)
        g.add(unique(tube([(0.06, -L / 2, -0.085), (0.055, 0, -0.08), (0.06, L / 2, -0.085)], 0.0095, "cable-steel", 10), "hose", 0.6))
        for i in range(4):
            y = -L / 2 + (i + 0.5) * L / 4
            g.add(plate(w, 0.02, 0.0025, 0.002, "alu", 0.0006), 0, y, -0.05 if i % 2 else -0.045)
            for s in (-1, 1):
                g.add(screw(), s * (w / 2 - 0.01), y, -0.045)
    return g


# ---------------------------------------------------------------- bulkheads and hatchways
E = 0.55  # half size of a hatch opening


def opening(e=E, r=0.2, seg=14):
    return rect(2 * e, 2 * e, r, seg)


@part(res=0.7)
def bulkhead_plate(w=W, e=E, mat="white"):
    return prism(rect(2 * w, 2 * w), 0.004, mat, c=0, side=False, z=-0.004, holes=[opening(e + 0.1, 0.24)], hole_depth=0)


@part(res=0.5)
def hatch_ring(e=E, mat="blue-paint"):
    """The hatchway's frame: a raised blue ring, its inner lip, the sealing face and the tube through the bulkhead."""
    g = Geo()
    g.add(prism(opening(e + 0.105, 0.245), 0.05, mat, c=0.006, holes=[opening(e + 0.012, 0.206)], hole_depth=0.02))
    g.add(prism(opening(e + 0.03, 0.215), 0.03, "alu-bead", c=0.002, side=False, holes=[opening(e - 0.004, 0.2)], hole_depth=0.12))
    return g


@part
def bumper(L=0.3, mat="nomex"):
    """Padding on the hatchway's edge."""
    o = np.array([(-0.028, 0), (-0.027, 0.012), (-0.018, 0.022), (0, 0.026), (0.018, 0.022), (0.027, 0.012), (0.028, 0)])[::-1]
    return bar(o, L, mat, c=0.004)


def hatchway(to="TO NOD 2", sides=("PORT", "STBD"), e=E):
    """Frame, bumpers, bolts, seal, signs. z = 0 is the bulkhead's face."""
    g = Group("hatchway")
    g.add(hatch_ring(e))
    for i in range(4):
        a = i * 90
        for s in (-1, 1):
            M = euler(0, 0, a) @ place(s * 0.19, e + 0.06, 0.05)
            g.add(bumper(0.3), M=M)
        for k in range(5):
            M = euler(0, 0, a) @ place((k - 2) * 0.17, e + 0.093, 0.0495)
            g.add(screw(0.005), M=M)
    top = e + 0.165
    k = dict(h=0.032)
    g.label("HATCH", -0.24, top, 0.0005, **k)
    g.label("EXIT", 0.24, top, 0.0005, **k)
    g.label("OVHD", 0, top + 0.045, 0.0005, style="tag", h=0.02)
    g.label("DECK", 0.12, -top, 0.0005, style="tag", h=0.02)
    g.label(to, -0.14, -top, 0.0005, h=0.032)
    g.label(sides[0], -top, 0, 0.0005, style="tag", h=0.02, rz=90)
    g.label(sides[1], top, 0, 0.0005, style="tag", h=0.02, rz=-90)
    for a in range(4):
        M = euler(0, 0, a * 90)
        n = M.to_3x3() @ Vector((0, 1, 0))
        t = M.to_3x3() @ Vector((1, 0, 0))
        p = n * (e + 0.0)
        g.handhold(p - t * 0.32 + Vector((0, 0, 0.03)), p + t * 0.32 + Vector((0, 0, 0.03)), 0.014, -n * 0.7 + Vector((0, 0, 0.7)), "edge")
    return g


@part(res=1.2)
def _door_skin(e=E):
    """Pressure door: a dished square with rounded corners, ribs, a rim and the seal."""
    o = opening(e - 0.012, 0.19)
    g = prism(o, 0.045, "alu-cast", c=0.004, back=True)
    g.add(prism(opening(e - 0.03, 0.18), 0.012, "white", c=0.003, holes=[circle(0.115, 28)], hole_depth=0.012), place(0, 0, 0.045))
    g.add(prism(opening(e - 0.02, 0.185), 0.008, "seal", c=0.002, holes=[opening(e - 0.034, 0.18)]), place(0, 0, -0.006))
    for i in range(4):
        a = i * 90 + 45
        g.add(box(0.36, 0.03, 0.014, "white", 0.004, r=0.006), euler(0, 0, a) @ place(0.34, 0, 0.057))
    return g


@part
def _door_window():
    g = lathe([(0.118, 0), (0.118, 0.016), (0.112, 0.021), (0.1, 0.021), (0.098, 0.008)], "alu-bead", 36)
    g.add(prism(circle(0.1, 32), 0.0004, "glass-dark", c=0, side=False), place(0, 0, 0.007))
    for i in range(12):
        a = i / 12 * 2 * math.pi
        g.add(screw(0.0035).geo, place(math.cos(a) * 0.108, math.sin(a) * 0.108, 0.021))
    return g


@part
def _gearbox():
    g = prism(rect(0.16, 0.12, 0.02, 4), 0.035, "alu-cast", c=0.004)
    return g.add(lathe([(0.04, 0.035), (0.04, 0.05), (0.034, 0.054), (0.016, 0.054), (0.016, 0.066), (0, 0.066)], "alu-bead", 24))


@part
def _crank():
    """Folding hatch crank: pivot at the origin, arm along +x, grip at its end."""
    g = prism(rect(0.19, 0.03, 0.012, 4, 0.075, 0), 0.012, "blue-anod", c=0.0025, back=True)
    g.add(lathe([(0.022, 0), (0.022, 0.018), (0.016, 0.022), (0, 0.022)], "alu-bead", 20))
    g.add(lathe([(0.008, 0.012), (0.008, 0.02), (0.0145, 0.022), (0.016, 0.06), (0.0145, 0.098), (0.011, 0.102), (0, 0.102)], "plastic-black", 18), place(0.155, 0, 0))
    return g


@part
def _rod(L):
    return bar(circle(0.007, 10), L, "steel", c=0.0008)


def door(id, label, e=E):
    """The hatch itself, closed in its frame, seen from its own side (z towards you). Its node is `hatch:<id>`: interior.ts slides it along its
    tracks to lie against the overhead. The crank is a control of its own."""
    g = Group("door")
    g.add(_door_skin(e), 0, 0, -0.045, res=0.6)
    g.add(_door_window(), 0, 0, 0.004)
    g.add(_gearbox(), 0, -0.24, 0.012)
    for i in range(8):
        a = math.radians(i * 45 + 22.5)
        r = e - 0.06
        x, y = math.cos(a), math.sin(a)
        k = (r - 0.02) / max(abs(x), abs(y))
        k = min(k, r * 1.16)
        g.add(roller(), x * k, y * k, 0.012, rz=math.degrees(a))
    for s in (-1, 1):
        g.add(_rod(0.30), s * 0.24, -0.24, 0.035)
        g.add(_rod(0.62), s * 0.40, 0.05, 0.035, rz=90)
    g.control(f"{id}:crank", "crank", _crank(), 0, -0.24, 0.066, axis=(0, 0, -1), range=(0, 360), value=0, shape="wrap", at=(0.155, 0, 0.06), out=(0, 0, 1), along=(0, 0, 1), radius=0.0155, label=f"{label} hatch crank", use=id)
    g.label("↻ CLOSE     OPEN ↺", 0, -0.335, 0.0128, h=0.012)
    g.label("ROTATE CRANK 360° · CHECK ΔP < 0.01 psi FIRST", 0, -0.355, 0.0128, h=0.0055)
    g.add(_mpev(), 0.3, 0.27, 0.012)
    knob(g, f"{id}:mpev", 0.3, 0.27, 0.05, "Equalisation valve", 0.024, (0, 90), [0, 90], 0)
    g.label("MPEV", 0.3, 0.215, 0.0128, h=0.012)
    g.add(pull(0.15, 0.045, 0.007, "blue-anod"), -0.3, 0.27, 0.012)
    g.add(pull(0.15, 0.045, 0.007, "blue-anod"), 0.0, 0.42, 0.012)
    g.label("CAUTION\nKEEP SEAL AREA CLEAR", 0, 0.32, 0.0128, style="caution", h=0.009, w=0.2, hh=0.055)
    part_label(g, -0.28, -0.4, 0.0128, ("HATCH ASSY  683-13500-2", "S/N 000006"), 0.004)
    return g


@part
def _mpev():
    return lathe([(0.045, 0), (0.045, 0.012), (0.034, 0.018), (0.03, 0.038), (0, 0.038)], "alu-bead", 24)


@part
def roller():
    g = box(0.05, 0.04, 0.026, "alu-cast", 0.003, r=0.006)
    return g.add(bar(circle(0.012, 14), 0.02, "steel", c=0.002), place(0.026, 0, 0.018, rz=90))


def hatch_open(M, e=E, y=0.875):
    """Where a hatch hangs when it is open: flat under the overhead, on its two rails (M: its closed place). The way there is
    `hatchPose` in src/station/kit/module.ts."""
    return M @ place(0, y, e + 0.17, rx=90)


def hatch_tracks(L=1.15, e=E):
    """The two rails along the overhead that the open hatch hangs from (z along the module, y down)."""
    g = Group("tracks")
    for s in (-1, 1):
        g.add(bar_c(L), s * (e + 0.03), 0, 0)
    return g


@part
def bar_c(L):
    o = np.array([(0, 0), (0.03, 0), (0.03, 0.004), (0.004, 0.004), (0.004, 0.026), (0.03, 0.026), (0.03, 0.03), (0, 0.03)])
    return bar(o, L, "alu-bead", c=0.0006).moved(euler(0, 90, 0))


def bulkhead(id, to, seed=0, w=W, e=E):
    """A whole end wall with its hatchway: masks and extinguisher, caution panel, audio unit, light switches, smoke detector, air duct."""
    R = rng(seed + 47)
    g = Group("bulkhead")
    g.add(bulkhead_plate(w, e))
    g.add(hatchway(to, ("STBD", "PORT") if seed % 2 else ("PORT", "STBD"), e))
    x = 0.852
    g.add(fire_locker(0.24, 0.52, f"{id}:pfe"), -x, -0.02, 0)
    g.add(mask_locker(0.24, 0.52, f"{id}:pba"), x, -0.02, 0)
    g.add(warning_panel(id), -0.60, 0.86, 0.001)
    lt = panel(0.17, 0.1, "white-clean", 0.004, 0.006, screw, 0.15, 0.009)
    lt.label("GENERAL\nLIGHTING", -0.04, 0.026, 0.0044, h=0.0065)
    toggle(lt, f"{id}:lights", 0.0, -0.012, 0.004, "General lighting", use="lights")
    toggle(lt, f"{id}:lights-emer", 0.045, -0.012, 0.004, "Emergency lighting", guard=True)
    lt.label("ON", 0.0, 0.012, 0.0044, h=0.0045)
    lt.label("EMER", 0.045, 0.012, 0.0044, h=0.0045)
    g.add(lt, 0.44, 0.87, 0.001)
    g.add(emergency_lamp(), 0.62, 0.88, 0.0)
    g.lamp(0.105, 0.03, 0.62, 0.88, 0.022, power=70, color=(1.0, 0.86, 0.6), layer="emergency")
    g.label("EMERGENCY EGRESS", 0.62, 0.845, 0.0005, h=0.0075, color="#a01810")
    g.add(smoke_detector(), 0.3, -0.92, 0)
    a = outlet_panel(4, seed + 3, id, 0.34, 0.095)
    g.add(a, -0.34, -0.93, 0)
    g.wire = [(-0.34 + p[0], -0.93 + p[1], 0.03) for p in a.points_free]
    return g


# ---------------------------------------------------------------- between modules
def vestibule(L, seed=0, e=E):
    """The short tunnel between two hatchways: white closeouts, the berthing ring with its bolts, cables and a duct dragged through.
    x across, y up, z along it from this module (0) to the next (L)."""
    R = rng(seed + 59)
    g = Group("vestibule")
    for i in range(4):
        M = euler(0, 0, i * 90)
        for k in range(2):
            l = L / 2 - 0.06
            p = panel(2 * e - 0.32, round(l, 4), "white", 0.004, 0.01, step=0.2)
            for q in range(R.randint(1, 4)):
                stick(p, R, (-0.3, 0.3), (-0.35 * l, 0.35 * l), 0.004)
            if k == 0:
                p.label(("DECK", "STBD", "OVHD", "PORT")[i], 0, l * 0.3, 0.0044, style="tag", h=0.018)
            g.add(p, M=M @ place(0, -e, (0.03 + l / 2) if k == 0 else (L - 0.03 - l / 2), rx=-90))
        g.add(_corner(round(L, 4), e), M=M @ place(0, 0, 0))
        for k in range(4):
            g.add(cbm_bolt(), M=M @ place((k - 1.5) * 0.2, -e + 0.004, L / 2, rx=-90))
    g.add(cbm_ring(e), 0, 0, L / 2 - 0.05)
    return g


@part(res=0.7)
def _corner(L, e):
    """Rounded corner of the tunnel."""
    r = 0.2
    a = np.linspace(-math.pi / 2, 0, 9)
    x, y = e - r + r * np.cos(a), -e + r + r * np.sin(a)
    z = np.linspace(0, L, 5)
    V = np.stack([np.repeat(x[:, None], 5, 1), np.repeat(y[:, None], 5, 1), np.repeat(z[None], 9, 0)], 2)
    N = np.stack([np.repeat(-np.cos(a)[:, None], 5, 1), np.repeat(-np.sin(a)[:, None], 5, 1), np.zeros((9, 5))], 2)
    UV = np.stack([np.repeat((a * r)[:, None], 5, 1), np.repeat(z[None], 9, 0)], 2)
    g = Geo()
    g.grid(V, N, UV, "white", flip=True)
    return g


@part(res=0.5)
def cbm_ring(e=E):
    g = prism(opening(e + 0.02, 0.21), 0.1, "alu-cast", c=0.003, side=False, holes=[opening(e - 0.012, 0.195)], hole_depth=0.1)
    return g.add(prism(opening(e + 0.02, 0.21), 0.1, "alu-cast", c=0.003, side=False, holes=[opening(e - 0.012, 0.195)], hole_depth=0).moved(place(0, 0, 0.1) @ euler(180)))


@part
def cbm_bolt():
    g = prism(rect(0.05, 0.085, 0.006), 0.012, "alu-bead", c=0.002)
    return g.add(prism(circle(0.011, 6), 0.01, "steel", c=0.0015), place(0, 0, 0.012))
