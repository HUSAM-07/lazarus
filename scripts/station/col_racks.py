"""Columbus' racks, each by its real one's character: life sciences with a glovebox and an incubator, fluid physics on an optical bench,
human physiology, drawers, a metal printer, power. Marks and makers are invented. Origin at the middle of the front, z out."""
import math
import numpy as np
from mathutils import Matrix, Vector
from col_parts import *
from col_parts import _glove_box
from kit import gear, racks, soft
from kit.geo import Geo, box, circle, euler, lathe, place, prism, rect, rects, tube
from kit.parts import *
from kit.scene import Group, part, rng, unique

L_, R_ = -0.2435, 0.2435          # middles of a rack's two columns
CW = 0.478                        # and their width


def head(g, id, name, code, y, h=0.10, seed=0):
    """The strip along a rack's top: its name, main switch, lights, a fire port."""
    p = slab(IW, h, step=0.5)
    p.label(name, -0.22, 0.013, 0.0054, h=0.018)
    p.label(code, -0.22, -0.021, 0.0054, h=0.0068)
    toggle(p, f"{id}:main", 0.16, 0.0, 0.005, f"{name.split(' · ')[0].capitalize()} power", guard=True)
    p.label("RACK\nPOWER", 0.115, 0.0, 0.0054, h=0.0048)
    for i, t in enumerate(("PWR", "DATA", "H2O", "SMK")):
        p.add(dot(0.0024, "led-green" if i != (seed % 4) else "led-amber"), 0.225 + i * 0.032, 0.008, 0.005)
        p.label(t, 0.225 + i * 0.032, -0.010, 0.0054, h=0.0042)
    fire_hole(p, 0.385, -0.002, 0.005)
    g.add(p, 0, y, -0.004)


def foot(g, id, y, h=0.24, seed=0, name="POWER SERVICE PANEL"):
    """The strip along its foot: sockets, the red-hatched rack switch, an air screen."""
    p = slab(IW, h, "white", step=0.5)
    strip(p, name, -0.36, h / 2 - 0.02, 0.005)
    p.label("DANGER\nRACK POWER\nOFF BEFORE MATING", -0.37, -0.02, 0.0054, style="danger", h=0.0062, w=0.115, hh=0.075)
    for i in range(4):
        p.add((plug, lid, jack, plug)[(i + seed) % 4](0.0145), -0.25 + i * 0.062, -0.018, 0.005)
        p.label(f"J{i + 1:02d}", -0.25 + i * 0.062, -0.048, 0.0054, h=0.0045)
    p.add(grille(0.34, round(h - 0.10, 3), "white", "mesh"), 0.24, -0.018, 0.005)
    p.label("AIR RETURN · KEEP CLEAR", 0.24, h / 2 - 0.022, 0.0054, h=0.0048)
    g.add(p, 0, y, -0.004)
    return [(-0.25 + i * 0.062, y - 0.018, 0.034) for i in range(4) if (plug, lid, jack, plug)[(i + seed) % 4] is plug]


# ---------------------------------------------------------------- life sciences
@part
def _rotor(r=0.085):
    """A slow centrifuge with a ring of sample boxes."""
    g = lathe([(r, 0), (r, 0.006), (r * 0.3, 0.008), (r * 0.28, 0.03), (0, 0.032)], "alu-bead", 28)
    for k in range(6):
        a = k / 6 * 2 * math.pi
        g.add(prism(rect(0.036, 0.03, 0.003, 2), 0.026, ("plastic-white", "plastic-grey", "blue-anod")[k % 3], c=0.002), euler(0, 0, math.degrees(a)) @ place(r * 0.68, 0, 0.006))
    return g


@part
def _dish(r=0.03):
    g = lathe([(r, 0), (r, 0.012), (r * 0.94, 0.013), (r * 0.94, 0.003)], "hose-clear", 20)
    return g.add(prism(circle(r * 0.93, 18), 0.006, "seal", c=0, side=False))


@part
def _spoon():
    """The long swinging latch between two round doors."""
    P = [(-0.013, -0.075), (0.013, -0.075), (0.017, -0.03), (0.026, 0.045), (0.0, 0.082), (-0.026, 0.045), (-0.017, -0.03)]
    g = prism(lv.rounded(P, 0.011, 4), 0.012, "black-anod", c=0.0035, back=True)
    return g.add(lathe([(0.017, 0.012), (0.016, 0.018), (0.009, 0.019), (0, 0.019)], "steel", 16), place(0, -0.052, 0))


def biolab(id, code):
    g = shell(code)
    head(g, id, "LIFE SCIENCES LABORATORY", "BIOLAB · CELLS, TISSUES, SMALL PLANTS", 0.731, 0.1, 1)
    # left: the glovebox
    d0, y0 = 0.085, 0.37
    b = Group()
    b.add(_box(), 0, 0, 0)
    ww, wh, wy = 0.37, 0.21, 0.145
    b.add(plate(ww + 0.02, 0.27, 0.001, 0, "steel", 0), 0, wy, -0.21)
    for s in (-1, 1):
        b.add(plate(0.24, 0.27, 0.001, 0, "white-clean", 0), s * (ww / 2 + 0.008), wy, -0.09, ry=-90 * s)
        b.add(plate(ww + 0.02, 0.24, 0.001, 0, "steel" if s < 0 else "white-clean", 0), 0, wy + s * 0.13, -0.09, rx=90 * s)
    b.add(plate(0.26, 0.05, 0.003, 0.004, "lens", 0.0005), 0, wy + 0.128, -0.07, rx=90)
    b.lamp(0.24, 0.05, M=place(0, wy + 0.12, -0.07, rx=90), power=4, color=(1, 0.98, 0.95))
    for i, (x, z) in enumerate(((-0.1, -0.09), (-0.03, -0.13), (0.045, -0.08))):
        b.add(_dish(), x, wy - 0.128, z, rx=-90)
    b.add(gear.small_box(0.09, 0.07, 0.05, "blue-anod-dark", "CAM 2", 5, 2), 0.12, wy - 0.05, -0.2)
    b.add(plate(ww + 0.05, wh + 0.05, 0.005, 0.03, "alu-bead", 0.0014, holes=(("r", 0, 0, ww - 0.01, wh - 0.01, 0.028),)), 0, wy, d0)
    for k in range(12):
        a, c = ((k % 4) / 3 - 0.5) * (ww + 0.02), (-1 if k < 4 else 1) * (wh / 2 + 0.017)
        if k < 8:
            b.add(pin(0.0042), a, wy + c, d0 + 0.005)
        else:
            b.add(pin(0.0042), (-1 if k % 2 else 1) * (ww / 2 + 0.017), wy + (k // 2 - 4.5) * 0.09, d0 + 0.005)
    b.glass(rect(ww - 0.012, wh - 0.012), 0, wy, d0 + 0.001)
    for s in (-1, 1):
        glove_port(b, f"{id}:glove{'L' if s < 0 else 'R'}", s * 0.114, -0.15, d0, 0.078, f"{'Left' if s < 0 else 'Right'} glove port")
    b.label("GLOVEBOX", 0, 0.293, d0 + 0.0004, h=0.0115)
    b.label("CHECK −1.2 mbar BEFORE USE", 0, -0.012, d0 + 0.0004, h=0.0052)
    b.label("CAUTION\nUV LAMP INSIDE", 0.0, -0.285, d0 + 0.0004, style="caution", h=0.0058, w=0.13, hh=0.038)
    g.add(b, L_, y0, 0)
    # right: the incubator behind its door
    di = Group()
    di.add(plate(0.462, 0.602, 0.018, 0.012, "white-clean", 0.003), -0.231, 0, 0)
    for s in (-1, 1):
        di.add(pod_ring(0.095), -0.231 + s * 0.112, 0.13, 0.018)
        di.add(pod(0.095, "steel", True), -0.231 + s * 0.112, 0.13, 0.018)
    di.add(_spoon(), -0.231, 0.13, 0.018)
    di.add(display("biolab", 0.17, 0.064, "INCUBATOR  +18 TO +40 °C"), -0.231, -0.075, 0.018)
    di.add(pull(0.16, 0.04, 0.006, "blue-anod"), -0.42, -0.12, 0.018, rz=90)
    di.label("ROTOR A", -0.343, 0.252, 0.0184, h=0.007)
    di.label("ROTOR B", -0.119, 0.252, 0.0184, h=0.007)
    di.label("CAUTION\nROTORS COAST 40 s", -0.13, -0.2, 0.0184, style="caution", h=0.0058, w=0.12, hh=0.042)
    part_label(di, -0.28, -0.205, 0.0184, ("P/N 114-27085", "S/N 002"), 0.0028)
    dress(di, rng(5), 0.0, 0.0, 0.018, 0)
    di.add(tape(0.07, 0.02, "tape-white"), -0.05, 0.27, 0.018, rz=4)
    R2 = g.inside(f"{id}:incubator")
    R2.add(tray(0.46, 0.60, 0.26, "white-clean"), R_, y0, 0)
    for s in (-1, 1):
        R2.add(_rotor(), R_ + s * 0.112, y0 + 0.13, -0.2)
    R2.add(gear.small_box(0.2, 0.14, 0.1, "alu-cast", "SAMPLE CHANGER", 8, 3), R_, y0 - 0.16, -0.25)
    g.control(f"{id}:incubator", "door", di, R_ + 0.231, y0, 0.0, axis=(0, 1, 0), range=(0, 110), detents=[0, 110], shape="wrap", at=(-0.42, -0.12, 0.058), out=(0, 0, 1), along=(0, 1, 0), radius=0.006, label="Incubator door")
    # middle: microscope, spectrometer, cooled stores
    q = pull_out(f"{id}:scope", CW - 0.004, 0.15, "MICROSCOPE", 3, grip="cup", what=2)
    g.add(q, L_, -0.026, 0)
    g.add(pull_out(f"{id}:spectro", CW - 0.004, 0.15, "SPECTROMETER", 4, grip="cup", what=3), L_, -0.18, 0)
    p = slab(CW - 0.004, 0.304, step=0.24)
    for s in (-1, 1):
        round_door(p, f"{id}:cold{1 if s < 0 else 2}", s * 0.115, 0.018, 0.005, 0.088, f"Cooled store {1 if s < 0 else 2}")
        p.label(("+4 °C", "−20 °C")[s > 0], s * 0.115, -0.105, 0.0054, h=0.0085)
    strip(p, "THERMAL CONTROL UNITS", -0.14, 0.138, 0.005)
    knob(p, f"{id}:tcu", 0.0, -0.118, 0.005, "Store temperature", 0.0125, value=40)
    g.add(p, R_, -0.103, -0.004)
    # below: ambient store, sockets, foot
    g.add(pull_out(f"{id}:store", CW - 0.004, 0.25, "AMBIENT STORE", 5, depth=0.28), L_, -0.384, 0)
    c = sockets(CW - 0.004, 0.25, "SERVICE CONNECTORS", 6, 2, 6)
    g.add(c, R_, -0.384, -0.004)
    w = foot(g, id, -0.648, 0.268, 1)
    g.wire = [(R_ + x, -0.384 + y, z) for x, y, z in c.free] + w
    return g


def _box():
    return _glove_box(CW - 0.006, 0.612, 0.085, 0.37, 0.21, 0.145)


# ---------------------------------------------------------------- fluid physics
@part(res=0.9)
def bench(w=0.60, h=0.46, d=0.15):
    """The optical bench pulled half out of its rack: a machined frame of ribs with rounded pockets, a second one behind it."""
    g = Geo()
    o = lv.rounded([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2 - 0.09), (w / 2 - 0.09, h / 2), (-w / 2 + 0.09, h / 2), (-w / 2, h / 2 - 0.09)], 0.02, 3)
    cells = [rect(w / 3 - 0.036, h / 2 - 0.040, 0.02, 3, (i - 1) * (w / 3 - 0.012), s * (h / 4 - 0.005)) for i in (0, 1, 2) for s in (-1, 1)]
    cells = [c for c in cells if abs(c[:, 0]).max() < w / 2 - 0.012]
    g.add(prism(o, 0.016, "steel-dark", c=0.003, holes=cells, back=True), place(0, 0, d))
    g.add(prism(o, 0.012, "steel-dark", c=0.002, holes=cells, back=True), place(0, 0, 0.0))
    for sx in (-1, 1):
        for sy in (-1, 0, 1):
            g.add(prism(rect(0.022, 0.022, 0.004, 2), d, "alu-cast", c=0.002, side=True), place(sx * (w / 2 - 0.022), sy * (h / 2 - 0.105 if sy > 0 else h / 2 - 0.022), 0.006))
    return g


@part
def _barrel(r=0.035, L=0.11, mat="black-anod"):
    """A lens tube."""
    g = lathe([(r, 0), (r, L * 0.3), (r * 1.12, L * 0.32), (r * 1.12, L * 0.55), (r, L * 0.57), (r, L), (r * 0.86, L), (r * 0.82, L * 0.9)], mat, 24)
    return g.add(lathe([(r * 0.84, L * 0.9), (r * 0.4, L * 0.95), (0, L * 0.96)], "coated-glass", 20))


@part(res=0.6)
def _board(w=0.15, h=0.11):
    """A circuit card with its chips."""
    g = prism(rect(w, h), 0.002, "green", c=0)
    for i in range(3):
        for j in range(2):
            g.add(box(0.024, 0.018, 0.004, "plastic-black", 0.0008), place((i - 1) * 0.045, (j - 0.5) * 0.05, 0.002))
    return g


def fluid(id, code):
    g = shell(code)
    head(g, id, "FLUID SCIENCE LABORATORY", "TWO CELLS · INTERFEROMETERS A, B, C", 0.731, 0.1, 2)
    p = slab(IW, 0.20, "black", step=0.5)
    p.add(display("fluid", 0.215, 0.134), -0.335, -0.004, 0.005)
    p.add(display("plot", 0.18, 0.112), -0.085, -0.006, 0.005)
    for i, t in enumerate(("CELL 1", "CELL 2", "LAMP", "FRINGE", "REC")):
        button(p, f"{id}:key{i}", 0.065 + i * 0.042, 0.045, 0.005, t.capitalize(), 0.03, 0.022, "key-lit" if i in (1, 4) else "key-dim")
        p.label(t, 0.065 + i * 0.042, 0.068, 0.0054, h=0.0048, color="#e8e8e4")
    for i, t in enumerate(("FOCUS", "GAIN", "HEAT")):
        knob(p, f"{id}:kn{i}", 0.075 + i * 0.07, -0.025, 0.005, f"Fluid lab {t.lower()}", 0.017, value=-60 + i * 45)
        p.label(t, 0.075 + i * 0.07, -0.058, 0.0054, h=0.005, color="#e8e8e4")
    for i in range(3):
        p.add(jack(0.0135), 0.32 + i * 0.052, -0.03, 0.005)
        p.label(f"VIDEO {i + 1}", 0.32 + i * 0.052, -0.062, 0.0054, h=0.0042, color="#e8e8e4")
    p.label("VIDEO MANAGEMENT", 0.33, 0.045, 0.0054, h=0.0068, color="#e8e8e4")
    g.add(p, 0, 0.575, -0.004)
    # the upper cell stands open on its bench
    X = 0.165
    o = Group()
    o.add(plate(0.64, 0.50, 0.002, 0, "steel-dark", 0), 0, 0, -0.2, res=0.6)
    o.lamp(0.50, 0.03, M=place(0, 0.235, -0.09, rx=90), power=5, color=(0.92, 0.96, 1.0))
    o.add(plate(0.52, 0.045, 0.004, 0.004, "lens", 0.0005), 0, 0.243, -0.09, rx=90)
    for x, y, r, L in ((-0.17, 0.09, 0.04, 0.15), (0.0, 0.12, 0.028, 0.18), (0.18, 0.08, 0.036, 0.13), (0.02, -0.12, 0.05, 0.14)):
        o.add(_barrel(r, L), x, y, -0.19)
    o.add(_board(), -0.19, -0.13, -0.17)
    o.add(_board(), 0.2, -0.12, -0.18, rz=90)
    o.add(gear.small_box(0.12, 0.09, 0.08, "alu-cast", "LASER 3B", 4, 2), -0.05, -0.02, -0.195)
    o.add(bundle([(-0.28, 0.2, -0.08), (-0.1, 0.02, -0.06), (0.08, -0.03, -0.03), (0.27, -0.2, -0.08)], 5, 0.012, 4))
    o.add(bench(0.62, 0.47, 0.13), 0, 0, -0.05)
    o.label("LASER CLASS 3B\nDO NOT LOOK INTO BEAM", -0.0, -0.215, 0.0972, style="caution", h=0.0055, w=0.13, hh=0.032)
    for s in (-1, 1):
        latch(o, f"{id}:bench{'L' if s < 0 else 'R'}", s * 0.288, -0.05, 0.096, 0, "Bench latch")
    g.add(o, X, 0.212, 0)
    d = pull_out(f"{id}:cell2", 0.632, 0.36, "FLUID CELL 2", 7, "grey", 0.3, "wire", what=1)
    g.add(d, X, -0.226, 0)
    # beside them: a column of small units
    x = -0.327
    g.add(pull_out(f"{id}:ctl", 0.316, 0.13, "MASTER CONTROL", 8, grip="cup"), x, 0.396, 0)
    c = sockets(0.316, 0.24, "FLUID LAB · POWER", 4, 3, 9)
    g.add(c, x, 0.206, -0.004)
    q = slab(0.316, 0.21, "alu-bead", step=0.3)
    q.add(grille(0.24, 0.10, "grey", "louvre"), 0, 0.035, 0.005)
    toggle(q, f"{id}:fan", -0.08, -0.06, 0.005, "Fluid lab fan")
    q.label("FAN", -0.08, -0.085, 0.0054, h=0.005)
    q.label("HOT EXHAUST", 0.05, -0.06, 0.0054, style="caution", h=0.0062, w=0.1, hh=0.035)
    g.add(q, x, -0.024, -0.004)
    g.add(pull_out(f"{id}:tapes", 0.316, 0.132, "CELL TOOLS", 10, grip="cup", what=3), x, -0.2, 0)
    g.add(pull_out(f"{id}:lenses", 0.316, 0.132, "LENSES · FILTERS", 11, grip="cup", what=6), x, -0.337, 0)
    w = foot(g, id, -0.60, 0.36, 2, "UTILITY PANEL")
    g.wire = [(x + a, 0.206 + b, z) for a, b, z in c.free] + w
    return g


# ---------------------------------------------------------------- human physiology
def physio(id, code):
    g = shell(code)
    head(g, id, "HUMAN PHYSIOLOGY MODULES", "HEART · MUSCLE · BRAIN", 0.731, 0.1, 3)
    # right: instruments
    p = slab(CW - 0.004, 0.27, step=0.3)
    strip(p, "CARDIO LAB", -0.19, 0.118, 0.005)
    p.add(display("pulse", 0.22, 0.083), -0.095, 0.045, 0.005)
    knob(p, f"{id}:cuff", 0.09, 0.045, 0.005, "Arm cuff pressure", 0.019, value=20)
    p.label("CUFF", 0.09, 0.083, 0.0054, h=0.0052)
    button(p, f"{id}:start", 0.155, 0.045, 0.005, "Start heart trace", 0.03, 0.03, "key-lit")
    p.label("TRACE", 0.155, 0.083, 0.0054, h=0.0052)
    for i, m in enumerate(("cable-black", "plastic-red", "plastic-green", "yellow-paint", "plastic-white", "plastic-blue")):
        p.add(jack(0.0095, "alu-bead"), -0.18 + i * 0.045, -0.055, 0.005)
        p.add(lathe([(0.013, 0), (0.0155, 0.0008), (0.0155, 0)], m, 14), -0.18 + i * 0.045, -0.055, 0.0052)
        p.label(("RA", "LA", "LL", "V1", "V2", "V3")[i], -0.18 + i * 0.045, -0.079, 0.0054, h=0.0045)
    p.add(plug(0.0145), 0.12, -0.05, 0.005)
    p.add(plug(0.0145), 0.175, -0.05, 0.005)
    p.label("LEG · ARM CUFF", 0.148, -0.082, 0.0054, h=0.0045)
    g.add(p, R_, 0.543, -0.004)
    c = sockets(CW - 0.004, 0.24, "SENSOR INTERFACE", 7, 3, 12)
    g.add(c, R_, 0.286, -0.004)
    k = slab(CW - 0.004, 0.17, "sky", step=0.3)
    strip(k, "BRAIN ACTIVITY MODULE", -0.14, 0.066, 0.005)
    for i in range(12):
        k.add(jack(0.0075), -0.19 + (i % 6) * 0.034, 0.025 - (i // 6) * 0.045, 0.005)
    for i in range(3):
        toggle(k, f"{id}:ch{i}", 0.06 + i * 0.05, 0.015, 0.005, f"Channel bank {i + 1}", on=i != 2)
        k.label(f"BANK {i + 1}", 0.06 + i * 0.05, -0.012, 0.0054, h=0.0042)
    part_label(k, 0.11, -0.05, 0.0054)
    g.add(k, R_, 0.079, -0.004)
    g.add(pull_out(f"{id}:blood", CW - 0.004, 0.16, "BLOOD · SALIVA KITS", 13, grip="cup", what=8), R_, -0.089, 0)
    g.add(pull_out(f"{id}:cuffs", CW - 0.004, 0.35, "STOWAGE CONTAINER 4", 14, depth=0.28, what=2), R_, -0.348, 0)
    # left: containers, no two the same height
    y = 0.679
    for i, (h, t, gr, m) in enumerate(((0.215, "SLEEP · WRIST MONITORS", "wire", "white-clean"), (0.30, "STOWAGE CONTAINER 1", "wire", "white-clean"), (0.155, "ELECTRODES · GEL", "cup", "cream"), (0.365, "STOWAGE CONTAINER 2", "wire", "white-clean"), (0.165, "BONE SCANNER HEEL REST", "cup", "white-clean"))):
        g.add(pull_out(f"{id}:box{i}", CW - 0.004, h - 0.005, t, 20 + i, m, 0.28, gr, what=(4, 2, 6, 2, 1)[i]), L_, y - h / 2, 0)
        y -= h
    w = foot(g, id, -0.654, 0.255, 3)
    g.wire = [(R_ + a, 0.286 + b, z) for a, b, z in c.free] + w
    return g


# ---------------------------------------------------------------- drawers
def cubes(id, w, h):
    """A box of little experiments, ten centimetres a side, each with its light."""
    g = slab(w, h, "black", step=0.5)
    n, m = 4, 2
    for i in range(n):
        for j in range(m):
            x, y = (i - (n - 1) / 2) * 0.108, (j - 0.5) * 0.108 - 0.018
            if (i, j) == (2, 0):
                g.add(plate(0.098, 0.098, 0.001, 0.004, "void", 0), x, y, 0.0052)
                g.add(jack(0.009), x, y, 0.0055)
                continue
            g.add(box(0.098, 0.098, 0.018, ("alu-bead", "blue-anod", "alu-bead", "black-anod", "alu-cast", "red-paint", "alu-bead", "blue-anod-dark")[i * m + j], 0.003, r=0.005), x, y, 0.005)
            g.add(dot(0.0022, ("led-blue", "led-green", "led-green", "led-amber")[(i + j) % 4]), x + 0.034, y + 0.034, 0.023)
            g.label(f"CUBE {i * m + j + 1:02d}", x - 0.01, y + 0.034, 0.0234, h=0.0052, color="#f0f0ea" if (i * m + j) in (1, 3, 5, 7) else "#15171a")
            for s in (-1, 1):
                g.add(screw(0.0028), x + s * 0.04, y - 0.04, 0.023)
    g.label("CUBE LAB  ·  10 cm EACH", -0.08, h / 2 - 0.022, 0.0054, h=0.0085, color="#e8e8e4")
    toggle(g, f"{id}:cubes", w / 2 - 0.035, h / 2 - 0.03, 0.005, "Cube lab power")
    return g


def drawers(id, code):
    g = shell(code)
    head(g, id, "DRAWER RACK 1", "EIGHT PLACES · 28 V, WATER, VACUUM", 0.731, 0.1, 0)
    y, h = 0.679, 0.305
    P = lambda k, t, m, pg: racks.payload(f"{id}:u{k}", CW - 0.004, h - 0.005, 40 + k, t, m, pg)
    cells = [
        (P(1, "PROTEIN CRYSTALS", "white-clean", "temps"), cubes(id, CW - 0.004, h - 0.005)),
        (pull_out(f"{id}:u3", CW - 0.004, h - 0.005, "GRANULES IN MOTION", 31, "alu-bead", 0.28, "wire", what=2), P(4, "FOAM COARSENING", "blue-anod-dark", "plot")),
        (pull_out(f"{id}:u5", CW - 0.004, h - 0.005, "SAMPLES · WARM", 32, "white-clean", 0.28, "bar", what=6), pull_out(f"{id}:u6", CW - 0.004, h - 0.005, "SPARE FANS · FILTERS", 33, "white-clean", 0.28, "wire", what=2)),
    ]
    for r, (a, b) in enumerate(cells):
        g.add(a, L_, y - h * (r + 0.5), 0 if r else -0.0)
        g.add(b, R_, y - h * (r + 0.5), -0.004 if r == 0 else 0)
    y -= 3 * h
    q = slab(IW, 0.29, step=0.33)
    c = sockets(0.44, 0.22, "FLUID · GAS · VACUUM", 5, 2, 34, names="U")
    for i in range(4):
        knob(q, f"{id}:v{i}", 0.09 + i * 0.09, 0.02, 0.005, ("Water supply valve", "Water return valve", "Vacuum valve", "Nitrogen valve")[i], 0.024, (0, 90), [0, 90], 90 if i < 2 else 0)
        q.label(("WATER IN", "WATER OUT", "VACUUM", "N2")[i], 0.09 + i * 0.09, -0.028, 0.0054, h=0.0055)
    q.label("CAUTION\nCLOSE VALVE BEFORE DEMATING", 0.22, -0.085, 0.0054, style="caution", h=0.0068, w=0.22, hh=0.045)
    q.add(c, -0.25, 0, 0.004)
    g.add(q, 0, y - 0.155, -0.004)
    g.wire = [(-0.25 + a, y - 0.155 + b, z) for a, b, z in c.free] + foot(g, id, -0.656, 0.248, 2)
    return g


# ---------------------------------------------------------------- the metal printer and what is under it
def printer(id, code):
    g = shell(code)
    head(g, id, "DRAWER RACK 2", "PRINTER · MUSCLE LAB ELECTRONICS", 0.731, 0.1, 1)
    b = Group()
    b.add(plate(IW - 0.004, 0.60, 0.016, 0.012, "grey-dark", 0.003))
    z = 0.016
    d = Group()     # the round door of the sealed chamber
    d.add(pod_ring(0.150, "steel"), 0.176, 0, 0)
    d.add(pod(0.150, "steel", True), 0.176, 0, 0.004)
    d.add(pull(0.11, 0.04, 0.006, "blue-anod"), 0.31, 0, 0.012, rz=90)
    d.add(plate(0.05, 0.10, 0.012, 0.006, "steel", 0.002), 0.0, 0, 0)
    b.control(f"{id}:chamber", "door", d, -0.38, 0.06, z, axis=(0, -1, 0), range=(0, 105), detents=[0, 105], shape="wrap", at=(0.31, 0, 0.052), out=(0, 0, 1), along=(0, 1, 0), radius=0.006, label="Printer door")
    q = b.inside(f"{id}:chamber")
    q.add(plate(0.27, 0.27, 0.0004, 0.13, "steel-dark", 0), -0.204, 0.06, z + 0.0004)
    q.add(prism(circle(0.075, 28), 0.012, "alu-cast", c=0.002), -0.204, 0.06, z + 0.0008)
    q.add(prism(rect(0.04, 0.026, 0.004, 2), 0.028, "steel", c=0.001), -0.204, 0.065, z + 0.012)
    b.label("METAL PRINTER", 0.2, 0.255, z + 0.0004, h=0.016, color="#e8e8e4")
    b.label("STAINLESS WIRE · 1200 °C MELT POOL", 0.2, 0.226, z + 0.0004, h=0.0062, color="#e8e8e4")
    b.add(display("temps", 0.19, 0.118), 0.13, 0.13, z)
    b.add(prism(rect(0.10, 0.10, 0.008, 3), 0.002, "yellow-paint", c=0.0006), 0.36, 0.13, z)
    b.control(f"{id}:stop", "button", _mushroom(), 0.36, 0.13, z + 0.002, axis=(0, 0, -1), range=(0, 0.005), value=0, spring=0, motion="slide", shape="press", at=(0, 0, 0.034), out=(0, 0, 1), label="Printer stop")
    b.label("STOP", 0.36, 0.172, z + 0.0024, h=0.0085)
    for i, t in enumerate(("ARGON", "VENT", "WIRE")):
        toggle(b, f"{id}:p{i}", 0.06 + i * 0.06, 0.02, z, f"Printer {t.lower()}", guard=i == 1, on=i != 1)
        b.label(t, 0.06 + i * 0.06, -0.008, z + 0.0004, h=0.0052, color="#e8e8e4")
    b.add(grille(0.36, 0.15, "grey-dark", "louvre"), 0.21, -0.12, z)
    b.label("CAUTION\nHOT SURFACE INSIDE\nWAIT 30 min", -0.22, -0.205, z + 0.0004, style="caution", h=0.0078, w=0.17, hh=0.062)
    for x in (-1, 1):
        for y in (-1, 0, 1):
            b.add(pin(0.007), x * (IW / 2 - 0.02), y * 0.275, z)
    g.add(b, 0, 0.375, -0.004)
    y = 0.072
    for i, (h, t, gr) in enumerate(((0.16, "WIRE SPOOLS · BUILD PLATES", "bar"), (0.13, "MUSCLE LAB · DRIVE ELECTRONICS", "wire"), (0.215, "MUSCLE LAB · PADS AND STRAPS", "wire"))):
        g.add(pull_out(f"{id}:d{i}", IW - 0.004, h - 0.005, t, 50 + i, ("white-clean", "grey", "white-clean")[i], 0.28, gr, what=(5, 1, 3)[i]), 0, y - h / 2, 0)
        y -= h
    g.wire = foot(g, id, -0.609, 0.345, 0, "MUSCLE LAB INTERFACE")
    return g


@part
def _mushroom():
    return lathe([(0.012, 0), (0.012, 0.016), (0.024, 0.018), (0.026, 0.024), (0.022, 0.032), (0.012, 0.035), (0, 0.0355)], "plastic-red", 24)


# ---------------------------------------------------------------- power, systems
LOADS = ["CABIN LAMPS A", "CABIN LAMPS B", "BIOLAB", "FLUID LAB", "PHYSIOLOGY", "DRAWERS 1", "DRAWERS 2", "FAN 1", "FAN 2", "PUMP A", "PUMP B", "VIDEO", "HATCH HTR", "SHELL HTR 1", "SHELL HTR 2", "SMOKE DET", "LAPTOPS", "PLATFORM A", "PLATFORM B", "PLATFORM C", "MUSCLE LAB", "SPARE", "UTILITY 1", "UTILITY 2"]


def power(id, code):
    """Columbus' own power rack: three rows of breakers under one display, its two big feeders, a voltmeter."""
    g = shell(code)
    head(g, id, "POWER DISTRIBUTION UNIT", "120 V IN · 28 V OUT", 0.731, 0.1, 2)
    p = slab(IW, 0.22, "white", step=0.5)
    p.add(display("eps", 0.25, 0.156), -0.32, 0, 0.005)
    for i in range(2):
        x = -0.06 + i * 0.12
        p.add(plate(0.10, 0.17, 0.004, 0.006, "alu-bead", 0.001), x, 0, 0.005)
        g_ = Group()
        g_.add(_feeder())
        p.control(f"{id}:feed{i + 1}", "lever", g_, x, -0.012, 0.009, axis=(0, 0, -1), range=(0, 90), detents=[0, 90], value=0, shape="wrap", at=(0, 0.028, 0.024), out=(0, 0, 1), along=(0, 1, 0), radius=0.009, label=f"Feeder {i + 1}")
        p.label(f"FEEDER {i + 1}", x, 0.068, 0.0094, h=0.0068)
        p.label("ON", x, 0.05, 0.0094, h=0.0052)
        p.label("OFF", x + 0.037, -0.012, 0.0094, h=0.0045)
    p.label("DANGER\nHIGH VOLTAGE\n120 VDC", 0.26, 0.02, 0.0054, style="danger", h=0.0088, w=0.13, hh=0.09)
    fire_hole(p, 0.38, 0.045, 0.005)
    part_label(p, 0.39, -0.05, 0.0054)
    g.add(p, 0, 0.565, -0.004)
    y = 0.35
    for m in range(3):
        h = 0.205
        q = Group()
        q.add(plate(IW, h - 0.006, 0.006, 0.005, "alu-cast", 0.0014))
        q.add(plate(IW - 0.05, h - 0.04, 0.0015, 0.005, "grey" if m != 1 else "cream", 0.0006), 0, 0, 0.006)
        z = 0.0075
        q.label(f"PDU ROW {'ABC'[m]}", -IW / 2 + 0.10, h / 2 - 0.036, z + 0.0004, h=0.0085)
        for k in range(8):
            t = LOADS[m * 8 + k]
            x = -0.385 + k * 0.11
            breaker(q, f"{id}:{'abc'[m]}{k + 1}", x, -0.004, z, t.capitalize(), on=t != "SPARE")
            q.add(dot(0.002, "led-green" if t != "SPARE" else "steel-dark"), x, 0.030, z)
            q.label(t.replace(" ", "\n", 1) if len(t) > 9 else t, x, -0.046, z + 0.0004, h=0.0048)
            q.label("5 A" if k % 3 else "10 A", x + 0.027, -0.004, z + 0.0004, h=0.0036)
        for s in (-1, 1):
            q.add(pull(0.08, 0.03), s * (IW / 2 - 0.014), 0, 0.006, rz=90)
        g.add(q, 0, y, -0.004)
        y -= h
    c = sockets(IW, 0.24, "OUTPUT CONNECTORS · LOCK OUT BEFORE DEMATING", 13, 2, 35)
    g.add(c, 0, -0.29, -0.004)
    w = foot(g, id, -0.60, 0.36, 1, "FEEDER INPUT")
    g.wire = [(a, -0.29 + b, z) for a, b, z in c.free] + w
    return g


@part
def _feeder():
    """A big rotary switch: a disc with a moulded bar."""
    g = lathe([(0.032, 0), (0.032, 0.006), (0.028, 0.009), (0, 0.009)], "plastic-black", 24)
    return g.add(prism(rect(0.019, 0.074, 0.009, 4, 0, 0.010), 0.024, "plastic-black", c=0.004, back=True), place(0, 0, 0.007))


def systems(id, code, seed=0):
    """An overhead systems rack: big smooth doors, a return-air screen, pumps' valves behind a window of their own."""
    R = rng(seed + 71)
    g = shell(code)
    for i, (y, h, t) in enumerate(((0.56, 0.44, ("WATER PUMP ASSEMBLY", "CABIN AIR · CONDENSER")[seed % 2]), (-0.223, 1.114, ""))):
        if t:
            p = slab(IW, h, step=0.33)
            strip(p, t, -0.28, h / 2 - 0.025, 0.005, 0.0085)
            p.add(grille(0.40, 0.24, "white", "mesh"), 0.2, -0.02, 0.005)
            for k in range(2):
                knob(p, f"{id}:v{k}", -0.33 + k * 0.12, -0.02, 0.005, ("Pump valve", "Bypass valve", "Condenser valve", "Drain valve")[k + 2 * (seed % 2)], 0.026, (0, 90), [0, 90], 90 * k)
                p.label(("OPEN →", "BYPASS →")[k], -0.33 + k * 0.12, -0.066, 0.0054, h=0.0055)
            dress(p, R, IW * 0.5, h * 0.5, 0.005, 2)
            g.add(p, 0, y, -0.004)
        else:
            for s in (-1, 1):
                d = Group()
                w = IW / 2 - 0.004
                d.add(plate(w, h, 0.012, 0.01, "white-clean", 0.002), s * -w / 2, 0, 0)
                d.add(paddle(), s * -(w - 0.05), 0.0, 0.012, rz=90)
                strip(d, ("ACCESS A", "ACCESS B")[s > 0], s * -w / 2, h / 2 - 0.04, 0.012, 0.0085)
                part_label(d, s * -w / 2, -0.1, 0.0124, h=0.003)
                q = Group()
                dress(d, R, 0, 0, 0.012, 0)
                d.add(velcro(0.05, 0.05), s * -w * 0.4, 0.18, 0.012, rz=3)
                g.control(f"{id}:door{'AB'[s > 0]}", "door", d, s * (IW / 2 - 0.002), y, -0.004, axis=(0, s, 0), range=(0, 100), detents=[0, 100], shape="pinch", at=(s * -(w - 0.05), 0, 0.016), out=(0, 0, 1), along=(1, 0, 0), radius=0.01, label=("Pump access door", "Filter access door")[s > 0])
    n = g.inside(f"{id}:doorA")
    n.add(plate(IW, 1.11, 0.001, 0, "alu", 0), 0, -0.223, -0.16, res=0.3)
    for k in range(3):
        n.add(racks.valve(), -0.32 + k * 0.32, -0.25 - (k % 2) * 0.2, -0.16, s=1.3)
        n.add(tube([(-0.48, -0.12 - k * 0.2, -0.10), (-0.1, -0.12 - k * 0.2, -0.08), (0.05, -0.2 - k * 0.18, -0.08), (0.48, -0.2 - k * 0.18, -0.1)], 0.012, "steel", 9))
    return g
