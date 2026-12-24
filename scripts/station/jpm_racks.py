"""Kibo's racks: cell biology with its clean bench, fluid physics, the furnace, a work bench, the robot arm's console.
White, flush, a thin green line under each name. Marks are invented. Origin at the middle of the front, z out."""
import math
import numpy as np
from mathutils import Matrix, Vector
from col_parts import *
from col_parts import _glove_box
from kit import gear, living as lv, soft
from kit.geo import Geo, box, circle, euler, lathe, place, prism, rect, strap, tube
from kit.parts import *
from kit.scene import Group, part, rng, unique
from kit.structure import E, FACE

IWK = 0.97


def head(g, id, name, sub, y=0.731, h=0.10, seed=0, mat="white-clean"):
    p = slab(IWK, h, mat, step=0.5)
    p.label(name, -0.20, 0.014, 0.0054, h=0.0165)
    p.label(sub, -0.20, -0.026, 0.0054, h=0.0062)
    p.add(plate(0.50, 0.0022, 0.0003, 0, "plastic-green", 0), -0.20, -0.008, 0.005)
    toggle(p, f"{id}:main", 0.15, 0.0, 0.005, f"{name.capitalize()} power", guard=True)
    p.label("MAIN", 0.15, -0.030, 0.0054, h=0.0052)
    for i in range(3):
        p.add(plate(0.036, 0.022, 0.003, 0.003, ("lit-green", "lit-white", "key-dim")[(i + seed) % 3], 0.0006), 0.215 + i * 0.044, 0.004, 0.005)
        p.label(("RUN", "COMM", "WARN")[(i + seed) % 3], 0.215 + i * 0.044, -0.020, 0.0054, h=0.0042)
    fire_hole(p, 0.40, 0.0, 0.005)
    g.add(p, 0, y, -0.004)


def foot(g, id, y, h, seed=0):
    """Shut-off valves, sockets under a flap, an air screen."""
    p = slab(IWK, h, step=0.5)
    n = 2 + seed % 2
    for i in range(n):
        knob(p, f"{id}:sv{i}", -0.41 + i * 0.075, 0.0, 0.005, ("Cooling water valve", "Vacuum valve", "Nitrogen valve")[i], 0.021, (0, 90), [0, 90], 90 if i == 0 else 0)
        p.label(("WATER", "VACUUM", "N2")[i], -0.41 + i * 0.075, 0.034, 0.0054, h=0.0055)
    for i in range(4):
        p.add((lid, plug, jack, plug)[(i + seed) % 4](0.0135), -0.16 + i * 0.056, 0.0, 0.005)
        p.label(f"J{i + 11}", -0.16 + i * 0.056, -0.03, 0.0054, h=0.0045)
    p.add(grille(0.34, round(min(0.16, h - 0.07), 3), "white-clean", "louvre"), 0.27, -0.004, 0.005)
    p.label("COOLING AIR", 0.27, h / 2 - 0.018, 0.0054, h=0.0052)
    g.add(p, 0, y, -0.004)


# ---------------------------------------------------------------- cell biology
def biology(id, code):
    g = shell(code)
    head(g, id, "CELL BIOLOGY FACILITY", "CLEAN BENCH · INCUBATOR 1 G / MICRO-G", seed=0)
    # the clean bench across the whole rack
    d0, y0, H, ww, wh, wy = 0.095, 0.405, 0.546, 0.60, 0.225, 0.112
    b = Group()
    b.add(_glove_box(IWK - 0.006, H, d0, ww, wh, wy))
    b.add(plate(ww + 0.02, wh + 0.07, 0.001, 0, "white-clean", 0), 0, wy, -0.22)
    for s in (-1, 1):
        b.add(plate(0.25, wh + 0.07, 0.001, 0, "white-clean", 0), s * (ww / 2 + 0.008), wy, -0.10, ry=-90 * s)
        b.add(plate(ww + 0.02, 0.25, 0.001, 0, "steel" if s < 0 else "white-clean", 0), 0, wy + s * (wh / 2 + 0.02), -0.10, rx=90 * s)
    b.add(plate(0.44, 0.05, 0.003, 0.004, "lens", 0.0005), 0, wy + wh / 2 + 0.017, -0.08, rx=90)
    b.lamp(0.42, 0.05, M=place(0, wy + wh / 2 + 0.010, -0.08, rx=90), power=4, color=(1, 0.98, 0.95))
    # inside: a microscope, flasks, a rack of pipettes
    b.add(gear.small_box(0.13, 0.15, 0.09, "white-clean", "MICROSCOPE", 5, 1), 0.14, wy - 0.05, -0.21)
    b.add(lathe([(0.03, 0), (0.03, 0.05), (0.022, 0.06), (0.022, 0.10), (0.012, 0.105), (0.01, 0.125), (0, 0.125)], "steel", 20), 0.14, wy + 0.05, -0.07, rx=90)
    for i in range(4):
        b.add(lathe([(0.017, 0), (0.017, 0.045), (0.008, 0.055), (0.008, 0.07), (0, 0.07)], ("hose-clear", "plastic-white")[i % 2], 14), -0.19 + i * 0.045, wy - wh / 2 - 0.016, -0.12 - (i % 2) * 0.03, rx=-90)
    for i in range(3):
        b.add(lathe([(0.0035, 0), (0.0035, 0.1), (0.006, 0.105), (0.006, 0.13), (0, 0.13)], ("plastic-blue", "plastic-white", "plastic-green")[i], 8), 0.0 + i * 0.02, wy - wh / 2 - 0.014, -0.18, rx=-90 + i * 2)
    b.add(plate(ww + 0.06, wh + 0.06, 0.006, 0.03, "alu-bead", 0.0016, holes=(("r", 0, 0, ww - 0.01, wh - 0.01, 0.026),)), 0, wy, d0)
    for k in range(6):
        for s in (-1, 1):
            b.add(pin(0.0048), (k / 5 - 0.5) * (ww + 0.02), wy + s * (wh / 2 + 0.019), d0 + 0.006)
    b.glass(rect(ww - 0.012, wh - 0.012), 0, wy, d0 + 0.001)
    for s in (-1, 1):
        glove_port(b, f"{id}:glove{'L' if s < 0 else 'R'}", s * 0.155 + 0.02, -0.142, d0, 0.080, f"{'Left' if s < 0 else 'Right'} glove port")
    b.add(display("cells", 0.17, 0.064), -0.345, -0.10, d0)
    for i, t in enumerate(("FAN", "LIGHT", "UV")):
        toggle(b, f"{id}:cb{i}", -0.40 + i * 0.055, -0.195, d0, f"Clean bench {t.lower() if t != 'UV' else 'UV lamp'}", guard=i == 2, on=i < 2)
        b.label(t, -0.40 + i * 0.055, -0.222, d0 + 0.0004, h=0.0052)
    b.label("CLEAN BENCH", 0.375, -0.055, d0 + 0.0004, h=0.012)
    b.label("CAUTION\nUV LAMP\nCLOSE COVERS FIRST", 0.385, -0.12, d0 + 0.0004, style="caution", h=0.006, w=0.12, hh=0.062)
    part_label(b, 0.385, -0.20, d0 + 0.0004, ("P/N CBF-31002-1", "S/N 003"), 0.003)
    g.add(b, 0, y0, 0)
    # two incubators side by side
    for s in (-1, 1):
        nm = ("MICRO-G SECTION", "1 G SECTION")[s > 0]
        d = Group()
        w, h = 0.482, 0.36
        d.add(plate(w - 0.004, h, 0.02, 0.016, "white-clean", 0.004), s * -w / 2, 0, 0)
        d.add(plate(0.20, 0.13, 0.004, 0.012, "alu-bead", 0.001, holes=(("r", 0, 0, 0.17, 0.10, 0.01),)), s * -w / 2, 0.055, 0.02)
        d.add(plate(0.172, 0.102, 0.0005, 0.01, "coated-glass", 0), s * -w / 2, 0.055, 0.0205)
        d.add(pull(0.13, 0.04, 0.006, "alu"), s * -(w - 0.05), 0.0, 0.02, rz=90)
        d.label(nm, s * -w / 2, 0.145, 0.0204, h=0.010)
        d.label(("GAS 5 % CO2  37 °C", "ROTOR 30 cm  37 °C")[s > 0], s * -w / 2, -0.035, 0.0204, h=0.0065)
        d.add(velcro(0.05, 0.05), s * -w * 0.42, -0.11, 0.02, rz=3 * s)
        d.add(tape(0.08, 0.02, "tape-white"), s * -w * 0.62, -0.105, 0.02, rz=-3)
        d.label("RUN 7 / 24", s * -w * 0.62, -0.105, 0.0212, h=0.006, color="#1d2f86")
        g.control(f"{id}:inc{1 if s < 0 else 2}", "door", d, s * (w + 0.002), -0.058, -0.004, axis=(0, s, 0), range=(0, 105), detents=[0, 105], shape="wrap", at=(s * -(w - 0.05), 0, 0.06), out=(0, 0, 1), along=(0, 1, 0), radius=0.006, label="Incubator door")
        q = g.inside(f"{id}:inc{1 if s < 0 else 2}")
        q.add(tray(w - 0.03, h - 0.03, 0.26, "steel"), s * w / 2, -0.058, -0.006)
        for k in range(6):
            q.add(gear.small_box(0.115, 0.13, 0.12, "alu-bead", f"CELL {k + 1}", k % 2, 1), s * w / 2 + (k % 3 - 1) * 0.135, -0.058 + (k // 3 - 0.5) * 0.15, -0.25)
    g.add(pull_out(f"{id}:kits", 0.48, 0.20, "CULTURE CHAMBERS", 61, grip="bar", what=6), -0.2435, -0.344, 0)
    g.add(pull_out(f"{id}:gas", 0.48, 0.20, "GAS BOTTLES CO2", 62, grip="cup", what=3), 0.2435, -0.344, 0)
    foot(g, id, -0.614, 0.33, 0)
    return g


# ---------------------------------------------------------------- fluid physics
@part
def _telescope(r=0.075, L=0.12):
    """The observing port: a flanged barrel with a dark lens."""
    g = lathe([(r * 1.5, 0), (r * 1.5, 0.012), (r * 1.4, 0.016), (r * 1.1, 0.016), (r * 1.08, 0.04), (r, 0.044), (r, L - 0.02), (r * 1.1, L - 0.018), (r * 1.1, L), (r * 0.9, L), (r * 0.85, L - 0.02)], "black-anod", 40)
    g.add(lathe([(r * 0.86, L - 0.02), (r * 0.5, L - 0.012), (0, L - 0.009)], "coated-glass", 28))
    for k in range(8):
        a = k * math.pi / 4
        g.add(pin(0.006).geo, place(math.cos(a) * r * 1.45 * 0.94, math.sin(a) * r * 1.45 * 0.94, 0.014))
    return g


def fluids(id, code):
    g = shell(code)
    head(g, id, "FLUID PHYSICS FACILITY", "LIQUID BRIDGE · HEAT FLOW", seed=1)
    # the big door of the chamber, its telescope through it
    w, h = 0.60, 0.72
    x, y = -0.183, 0.318
    d = Group()
    d.add(plate(w - 0.004, h, 0.018, 0.02, "white-clean", 0.004), w / 2, 0, 0)
    d.add(_telescope(), w / 2, 0.09, 0.018)
    for i, (a, b) in enumerate(((0.10, -0.24), (0.50, -0.24), (0.10, 0.30), (0.50, 0.30))):
        d.add(paddle(), a, b, 0.018)
    d.add(pull(0.18, 0.04, 0.0065, "alu"), w - 0.05, 0.02, 0.018, rz=90)
    d.label("TEST SECTION", w / 2, 0.31, 0.0184, h=0.0125)
    d.label("CAUTION\nHOT DISC 90 °C\nSILICONE OIL", w / 2, -0.15, 0.0184, style="caution", h=0.0075, w=0.17, hh=0.066)
    d.label("OPEN ONLY WITH LASER KEY OUT", w / 2, -0.30, 0.0184, h=0.0062)
    d.add(velcro(0.10, 0.05), 0.12, -0.10, 0.018)
    g.control(f"{id}:chamber", "door", d, x - w / 2, y, -0.004, axis=(0, -1, 0), range=(0, 100), detents=[0, 100], shape="wrap", at=(w - 0.05, 0.02, 0.058), out=(0, 0, 1), along=(0, 1, 0), radius=0.0065, label="Test section door")
    q = g.inside(f"{id}:chamber")
    q.add(tray(w - 0.04, h - 0.04, 0.28, "black-anod"), x, y, -0.006)
    for s in (-1, 1):
        q.add(lathe([(0.04, 0), (0.04, 0.05), (0.025, 0.06), (0.025, 0.16), (0, 0.16)], "steel", 24), x, y + 0.09 + s * 0.21, -0.15, rx=90 * s)
    q.add(lathe([(0.024, -0.05), (0.020, 0), (0.024, 0.05)], "hose-clear", 24), x, y + 0.09, -0.15, rx=90)
    q.add(bundle([(x - 0.25, y - 0.3, -0.12), (x - 0.1, y - 0.1, -0.2), (x + 0.1, y - 0.2, -0.2), (x + 0.25, y - 0.32, -0.1)], 5, 0.012, 9))
    # image processing beside it
    p = slab(0.362, 0.34, "grey-dark", step=0.36)
    p.add(display("fluid", 0.27, 0.168), 0, 0.05, 0.005)
    for i, t in enumerate(("REC", "STOP", "CAM 1", "CAM 2", "IR")):
        button(p, f"{id}:im{i}", -0.12 + i * 0.06, -0.075, 0.005, f"Image {t.lower()}", 0.036, 0.022, "key-lit" if i in (0, 3) else "key-dim")
        p.label(t, -0.12 + i * 0.06, -0.096, 0.0054, h=0.0048, color="#e8e8e4")
    p.label("IMAGE PROCESSING UNIT", 0, 0.152, 0.0054, h=0.008, color="#e8e8e4")
    knob(p, f"{id}:focus", -0.09, -0.133, 0.005, "Telescope focus", 0.015, value=30)
    knob(p, f"{id}:heat", 0.0, -0.133, 0.005, "Disc heat", 0.015, value=-50)
    for i in range(3):
        p.add(jack(0.010), 0.06 + i * 0.035, -0.133, 0.005)
    g.add(p, 0.302, 0.508, -0.004)
    g.add(pull_out(f"{id}:tapes", 0.362, 0.18, "VIDEO CASSETTES · DISKS", 63, grip="cup", what=8), 0.302, 0.245, 0)
    g.add(pull_out(f"{id}:cassette", 0.362, 0.19, "FLUID CASSETTES", 64, "sky", grip="bar", what=4), 0.302, 0.057, 0)
    c = sockets(0.60, 0.25, "FLUID FACILITY · DATA AND POWER", 9, 2, 14, names="K")
    g.add(c, -0.183, -0.172, -0.004)
    u = slab(0.362, 0.25, "alu-bead", step=0.36)
    u.add(grille(0.28, 0.14, "white", "mesh"), 0, 0.02, 0.005)
    toggle(u, f"{id}:pump", -0.1, -0.085, 0.005, "Oil pump")
    u.label("PUMP", -0.06, -0.085, 0.0054, h=0.006)
    g.add(u, 0.302, -0.168, -0.004)
    g.add(pull_out(f"{id}:samples", IWK, 0.21, "SPECIMEN DISCS · SILICONE OIL · WIPES", 65, depth=0.28, what=5), 0, -0.402, 0)
    foot(g, id, -0.644, 0.268, 1)
    g.wire = [(-0.183 + a, -0.172 + b, z) for a, b, z in c.free]
    return g


# ---------------------------------------------------------------- the furnace
@part
def _vessel(r=0.215):
    """End of the furnace's vacuum chamber: a domed lid, a clamp ring of eyebolts, feedthroughs in a circle."""
    g = lathe([(r * 1.16, -0.10), (r * 1.16, 0.022), (r * 1.13, 0.028), (r * 1.0, 0.028), (r * 0.99, 0.036), (r * 0.9, 0.058), (r * 0.6, 0.082), (r * 0.36, 0.09), (r * 0.35, 0.096), (0, 0.096)], "steel", 56)
    for k in range(12):
        a = (k + 0.5) / 12 * 2 * math.pi
        M = place(math.cos(a) * r * 1.07, math.sin(a) * r * 1.07, 0.028)
        g.add(prism(circle(0.012, 6), 0.012, "alu-bead", c=0.0018), M)
        g.add(lathe([(0.0055, 0.012), (0.005, 0.03), (0, 0.031)], "steel-dark", 8), M)
    return g


def furnace(id, code):
    g = shell(code)
    head(g, id, "GRADIENT FURNACE", "THREE HEATED ZONES · 1600 °C", seed=2)
    x, y = -0.18, 0.38
    # an open frame, the vessel in it
    g.add(plate(IWK, 0.62, 0.002, 0, "steel-dark", 0), 0, y, -0.29, res=0.3)
    g.add(prism(rect(0.61, 0.596, 0.01, 3), 0.008, "alu-bead", c=0.0015, holes=[circle(0.262, 60)], hole_depth=0.008), x, y, -0.012)
    v = Group()
    v.add(_vessel())
    for k in range(6):
        a = math.radians(30 + k * 60)
        v.add((connector(0.017, 0.04) if k % 2 else plug(0.015)), math.cos(a) * 0.135, math.sin(a) * 0.135, 0.066, rx=-math.sin(a) * 16, ry=math.cos(a) * 16)
    v.label("NO STEP", 0.0, -0.035, 0.0965, h=0.008)
    v.label("FURNACE 2", 0.0, 0.0, 0.0965, h=0.013)
    g.add(v, x, y, 0.004)
    for i, (a, q) in enumerate(((30, "hose-red"), (90, "steel"), (150, "cable-black"), (330, "steel"))):
        t = math.radians(a)
        p0 = Vector((x + math.cos(t) * 0.135, y + math.sin(t) * 0.135, 0.10))
        s = 1 if math.cos(t) >= -0.01 else -1
        g.add(cable([p0, p0 + Vector((math.cos(t) * 0.02, math.sin(t) * 0.02, 0.055)), (x + s * 0.24, y + math.sin(t) * 0.20, 0.09), (x + s * 0.285, y - 0.06 + i * 0.05, 0.02), (x + s * 0.29, y - 0.12 + i * 0.05, -0.05)], 0.0075, q, 9, tags=[f"GF{i + 1}"] if i % 2 else None, seed=i))
        g.add(lathe([(0.017, 0), (0.016, 0.006), (0.0085, 0.010), (0.0075, 0.010)], "seal-dark", 16), x + s * 0.2865, y - 0.0905 + i * 0.05, -0.004)
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(pin(0.007), x + sx * 0.285, y + sy * 0.278, -0.004)
    g.label("DANGER\nVACUUM CHAMBER\nHOT INSIDE\nCOOL 6 h", x - 0.225, y + 0.235, -0.0035, style="danger", h=0.0075, w=0.12, hh=0.09)
    # its electronics
    p = slab(0.352, 0.30, "white-clean", step=0.36)
    p.add(display("temps", 0.21, 0.13), -0.045, 0.045, 0.005)
    for i, t in enumerate(("ZONE 1", "ZONE 2", "ZONE 3")):
        knob(p, f"{id}:z{i}", -0.12 + i * 0.075, -0.085, 0.005, f"Heater {t.lower()}", 0.019, value=-70 + i * 55)
        p.label(t, -0.12 + i * 0.075, -0.122, 0.0054, h=0.0055)
    toggle(p, f"{id}:arm", 0.125, 0.07, 0.005, "Heaters armed", guard=True, on=False)
    p.label("ARM", 0.125, 0.035, 0.0054, h=0.006)
    button(p, f"{id}:abort", 0.125, -0.085, 0.005, "Furnace off", 0.044, 0.034, "plastic-red")
    p.label("OFF", 0.125, -0.122, 0.0054, h=0.006)
    g.add(p, 0.306, 0.53, -0.004)
    g.add(pull_out(f"{id}:carts", 0.352, 0.29, "SAMPLE CARTRIDGES", 66, "grey", 0.28, "wire", what=6), 0.306, 0.228, 0)
    # gas: a gauge, two valves, a flask behind bars
    q = slab(IWK, 0.22, "grey", step=0.4)
    q.add(dial(45), -0.38, 0.01, 0.005)
    q.add(dial(-30), -0.25, 0.01, 0.005)
    q.label("ARGON  bar", -0.38, -0.062, 0.0054, h=0.006)
    q.label("CHAMBER  Pa", -0.25, -0.062, 0.0054, h=0.006)
    for i in range(3):
        q.control(f"{id}:gv{i}", "knob", handwheel(), -0.11 + i * 0.105, 0.01, 0.005, axis=(0, 0, -1), range=(0, 270), detents=[0, 90, 180, 270], value=(270, 0, 0)[i], shape="wrap", at=(0.028, 0, 0.034), out=(0, 0, 1), along=(0, 1, 0), radius=0.008, label=("Argon valve", "Vent valve", "Pump valve")[i])
        q.label(("ARGON", "VENT", "PUMP")[i], -0.11 + i * 0.105, -0.055, 0.0054, h=0.006)
    q.add(tube([(0.19, 0.01, 0.0), (0.19, 0.01, 0.03), (0.24, 0.01, 0.04), (0.30, 0.03, 0.04), (0.38, 0.03, 0.04), (0.42, 0.03, 0.03), (0.42, 0.03, 0)], 0.0065, "steel", 9), res=0.7)
    q.add(tube([(0.19, -0.03, 0.0), (0.19, -0.03, 0.03), (0.24, -0.03, 0.04), (0.36, -0.03, 0.04), (0.42, -0.03, 0.03), (0.42, -0.03, 0)], 0.0065, "steel", 9), res=0.7)
    q.label("GAS SUPPLY PANEL", 0.30, 0.075, 0.0054, h=0.008)
    g.add(q, 0, -0.04, -0.004)
    g.add(pull_out(f"{id}:tools", IWK, 0.17, "FURNACE TOOLS · SEALS · GLOVES", 67, depth=0.28, grip="bar", what=7), 0, -0.237, 0)
    g.add(pull_out(f"{id}:spare", IWK, 0.20, "SPARE HEATER UNIT  9.4 kg", 68, "alu-bead", 0.28, "wire", what=1), 0, -0.424, 0)
    foot(g, id, -0.655, 0.246, 2)
    return g


@part
def handwheel(r=0.032):
    """A small valve wheel with five lobes."""
    a = np.arange(40) / 40 * 2 * math.pi
    q = r * (1 - 0.13 * (0.5 - 0.5 * np.cos(a * 5)))
    g = prism(np.stack([q * np.cos(a), q * np.sin(a)], 1), 0.013, "blue-anod", c=0.003, back=True).moved(place(0, 0, 0.022))
    g.add(lathe([(0.008, 0), (0.008, 0.022)], "steel", 12))
    return g.add(lathe([(0.006, 0.035), (0.005, 0.039), (0, 0.039)], "steel", 6))


@part
def _dial(r=0.036):
    g = lathe([(r, 0), (r, 0.02), (r * 0.96, 0.024), (r * 0.88, 0.024), (r * 0.86, 0.016)], "steel", 32)
    g.add(prism(circle(r * 0.88, 28), 0.0002, "plastic-white", c=0, side=False), place(0, 0, 0.016))
    for k in range(11):
        t = math.radians(-135 + k * 27)
        g.add(prism(rect(0.0012, 0.006), 0.0002, "print-dark", c=0, side=False), place(math.sin(t) * r * 0.72, math.cos(t) * r * 0.72, 0.0163, rz=-math.degrees(t)))
    return g


@part(res=0.6)
def _needle():
    return prism(np.array([(-0.0013, -0.007), (0.0013, -0.007), (0.0004, 0.024), (-0.0004, 0.024)]), 0.0006, "plastic-black", c=0)


def dial(deg=0):
    """A round pressure gauge, its needle at deg."""
    g = Group("dial")
    g.add(_dial())
    g.add(_needle(), 0, 0, 0.0175, rz=-deg)
    return g


# ---------------------------------------------------------------- a bench to work at
def bench(id, code):
    """Work bench: a folding table with straps, tools on Velcro, a lamp on a stalk, drawers."""
    g = shell(code)
    head(g, id, "MULTI-PURPOSE RACK", "SMALL SATELLITES · CREW EXPERIMENTS", seed=1)
    p = slab(IWK, 0.52, "sky", step=0.5)
    p.add(node_pouch(), -0.30, 0.02, 0.006)
    p.add(gear.tablet("proc", "black", "WORK CARD"), 0.06, 0.10, 0.02, rz=1.5)
    sheet(p, 0.28, 0.07, 0.0054, 0.14, 0.19, -2, "SATELLITE DEPLOYER", 5)
    p.add(cubesat(), 0.06, -0.13, 0.012, rz=-7)
    p.add(cubesat(), 0.21, -0.15, 0.012, rz=4)
    p.add(strap([(-0.04, -0.14, 0.004), (-0.03, -0.14, 0.09), (0.0, -0.14, 0.116), (0.27, -0.155, 0.116), (0.30, -0.155, 0.09), (0.31, -0.155, 0.004)], 0.03, [(-1, 0, 0.2), (-1, 0, 0.4), (-0.3, 0, 1), (0.3, 0, 1), (1, 0, 0.4), (1, 0, 0.2)], "webbing-blue", 0.002))
    p.add(gear.arm([(0, 0, 0), (0.03, 0.03, 0.10), (-0.02, -0.02, 0.17)]), 0.42, 0.19, 0.006)
    p.add(lathe([(0.03, 0), (0.034, 0.012), (0.03, 0.05), (0.012, 0.06), (0, 0.06)], "alu-bead", 22), 0.40, 0.16, 0.17, ry=-150, rx=30)
    dress(p, rng(4), IWK, 0.5, 0.005, 6)
    g.add(p, 0, 0.419, -0.004)
    # the table, folded down a hand's width
    t = Group()
    t.add(plate(0.80, 0.50, 0.018, 0.03, "alu-bead", 0.004), 0, 0.25, -0.009)
    t.add(plate(0.76, 0.46, 0.001, 0.02, "grey", 0.0003), 0, 0.25, 0.009)
    for s in (-1, 1):
        t.add(slim_track(0.4), s * 0.30, 0.25, 0.010)
    t.add(pull(0.16, 0.035, 0.006, "blue-anod"), 0, 0.45, 0.010)
    t.label("PULL TO UNFOLD · 5 kg MAX", 0, 0.38, 0.0104, h=0.009)
    g.control(f"{id}:table", "door", t, 0, -0.36, 0.014, axis=(1, 0, 0), range=(0, 80), detents=[0, 80], value=0, shape="wrap", at=(0, 0.45, 0.045), out=(0, 0, 1), along=(1, 0, 0), radius=0.006, label="Folding table")
    g.add(plate(IWK, 0.52, 0.002, 0, "grey", 0), 0, -0.10, -0.03, res=0.3)
    g.add(slab(0.075, 0.515, step=0.6), -0.445, -0.10, -0.004)
    g.add(slab(0.075, 0.515, step=0.6), 0.445, -0.10, -0.004)
    g.add(pull_out(f"{id}:d1", 0.48, 0.16, "SCREWDRIVERS · METRIC", 69, grip="cup", what=7), -0.2435, -0.45, 0)
    g.add(pull_out(f"{id}:d2", 0.48, 0.16, "TAPE · TIES · TAGS", 70, grip="cup", what=5), 0.2435, -0.45, 0)
    foot(g, id, -0.655, 0.246, 0)
    return g


def node_pouch():
    from kit import node
    return node.pouches(0.30, 0.44, "nomex-green", 5)


@part
def cubesat():
    """A small satellite, ten centimetres a side: rails, solar cells, folded aerials."""
    g = box(0.094, 0.094, 0.094, "coated-glass", 0.001).moved(place(0, 0, 0.004))
    for sx in (-1, 1):
        for sy in (-1, 1):
            g.add(box(0.009, 0.009, 0.102, "alu-bead", 0.001), place(sx * 0.0455, sy * 0.0455, 0))
    for i in range(2):
        for j in range(2):
            g.add(prism(rect(0.038, 0.038, 0.004, 1), 0.0008, "glass-dark", c=0), place((i - 0.5) * 0.041, (j - 0.5) * 0.041, 0.098))
    g.add(prism(rect(0.082, 0.0016), 0.001, "gold", c=0), place(0, 0, 0.098))
    return g


# ---------------------------------------------------------------- stowage
def bags(id, code, seed, blue=0):
    """Soft bags on shelves behind two white belts."""
    g = shell(code)
    g.add(lv.sills())
    g.add(plate(IWK, RH - 0.05, 0.002, 0, "nomex", 0), 0, 0, -0.24, res=0.25)
    rows = [((0.42, 0.42, "JEM CTB 1.0  041", "CAMERA BODIES"), (0.42, 0.42, "JEM CTB 1.0  044", "FILTERS · FANS")), ((0.84, 0.50, "JEM M-01  012", "EXPERIMENT RETURN"),),
            ((0.42, 0.25, "JEM CTB 0.5  102", "GLOVES · WIPES"), (0.42, 0.25, "JEM CTB 0.5  107", "CLOTHING")), ((0.42, 0.25, "JEM CTB 0.5  110", "TOOLS · METRIC"), (0.42, 0.25, "JEM CTB 0.5  113", "SAMPLE BAGS"))]
    if seed % 2:
        rows = rows[2:] + rows[:2]
    y = 0.79
    for r, row in enumerate(rows):
        h = row[0][1]
        for c, (w, h, t, what) in enumerate(row):
            g.add(bag(w, h, 0.24, "nomex-blue" if r * 2 + c == blue else "nomex", seed + r + c, tag=t, contents=what), 0 if len(row) == 1 else (c - 0.5) * 0.47, y - h / 2 - 0.006, -0.235, rz=((r * 5 + c * 7 + seed) % 5 - 2) * 0.8)
        y -= h + 0.045
    for x in (-0.24, 0.24):
        g.add(unique(strap([(x, 0.79, -0.02), (x + 0.004, 0.60, 0.028), (x, 0.30, 0.036), (x - 0.005, -0.05, 0.034), (x, -0.42, 0.036), (x + 0.003, -0.70, 0.03), (x, -0.79, -0.02)], 0.025, (0, 0, 1), "webbing", 0.0018), "belt", 0.6))
        g.add(clip(), x, 0.12 if x < 0 else -0.24, 0.036)
    return g


# ---------------------------------------------------------------- the arm's console
def console(id, code):
    """Where Kibo's arm is flown from: two monitors, its panel, a laptop's page, two hand controllers on a shelf."""
    g = shell(code)
    p = slab(IWK, 0.10, step=0.5)
    p.label("REMOTE MANIPULATOR CONSOLE", -0.18, 0.012, 0.0054, h=0.0165)
    p.add(plate(0.50, 0.0022, 0.0003, 0, "plastic-green", 0), -0.18, -0.010, 0.005)
    p.label("ARM 1  MAIN 10 m    ARM 2  FINE 2 m", -0.18, -0.027, 0.0054, h=0.0062)
    for i, t in enumerate(("ARM", "TV", "LIGHT")):
        toggle(p, f"{id}:pw{i}", 0.17 + i * 0.055, 0.004, 0.005, ("Arm power", "Camera power", "Arm lights")[i], guard=i == 0)
        p.label(t, 0.17 + i * 0.055, -0.026, 0.0054, h=0.0052)
    fire_hole(p, 0.42, 0.0, 0.005)
    g.add(p, 0, 0.731, -0.004)
    k = slab(IWK, 0.40, "grey", step=0.5)
    k.add(lv.monitor(f"{id}:m1", "rws1", 1, 0.40, 0.32, 0.065), -0.23, 0.005, 0.005)
    k.add(lv.monitor(f"{id}:m2", "platform", 2, 0.40, 0.32, 0.065), 0.23, 0.005, 0.005)
    g.add(k, 0, 0.479, -0.004)
    q = slab(IWK, 0.30, "grey", step=0.5)
    q.add(display("rms", 0.30, 0.1875, "ARM STATUS"), -0.29, 0.0, 0.005)
    q.add(lv.control_panel(f"{id}:dcp", 0.40, 0.235), 0.09, 0.0, 0.005)
    q.control(f"{id}:stop", "button", mushroom(), 0.395, 0.07, 0.005, axis=(0, 0, -1), range=(0, 0.005), value=0, spring=0, motion="slide", shape="press", at=(0, 0, 0.034), out=(0, 0, 1), label="Arm stop")
    q.label("ARM STOP", 0.395, 0.115, 0.0054, h=0.0085)
    q.add(lid(0.014), 0.395, -0.06, 0.005)
    q.label("KEY", 0.395, -0.09, 0.0054, h=0.006)
    g.add(q, 0, 0.125, -0.004)
    # the shelf with the hand controllers
    s = Group("shelf")
    s.add(plate(0.90, 0.24, 0.014, 0.02, "alu-bead", 0.003), 0, 0, -0.014)
    for x in (-0.33, 0.33):
        s.add(prism(np.array([(0, 0), (0.18, 0), (0.0, -0.13)]), 0.010, "alu-bead", c=0.0015, back=True), M=place(x, 0.11, -0.014) @ Matrix(((0, 0, 1, 0), (-1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
    s.add(lv.trans_controller(f"{id}:thc"), -0.26, -0.01, 0)
    s.add(lv.rot_controller(f"{id}:rhc"), 0.26, -0.01, 0)
    s.add(velcro(0.12, 0.05), 0, 0.03, 0)
    s.add(plate(0.13, 0.18, 0.012, 0.004, "paper", 0.001), 0.0, -0.01, 0.001, rz=2)
    s.label("ARM CUE CARDS", 0.0, 0.05, 0.0136, h=0.009, rz=2)
    g.add(s, 0, -0.17, 0.118, rx=-90)      # z of the shelf is up, its far edge at the rack
    r = slab(IWK, 0.30, "white-clean", step=0.5)
    r.label("STOW CONTROLLERS BEFORE CLOSING", 0, -0.12, 0.0054, h=0.0065)
    g.add(r, 0, -0.178, -0.004)
    g.add(pull_out(f"{id}:d1", 0.48, 0.17, "CUE CARDS · HEADSETS", 71, grip="cup", what=2), -0.2435, -0.416, 0)
    g.add(pull_out(f"{id}:d2", 0.48, 0.17, "CAMERA SPARES", 72, grip="cup", what=4), 0.2435, -0.416, 0)
    foot(g, id, -0.642, 0.272, 1)
    g.solid(0.9, 0.12, 0.23, 0, -0.17, 0)
    return g


@part
def mushroom():
    g = prism(rect(0.07, 0.07, 0.006, 3), 0.002, "yellow-paint", c=0.0006)
    return g.add(lathe([(0.012, 0.002), (0.012, 0.016), (0.024, 0.018), (0.026, 0.024), (0.022, 0.032), (0.012, 0.035), (0, 0.0355)], "plastic-red", 24))
